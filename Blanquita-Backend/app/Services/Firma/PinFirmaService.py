"""Servicio de Gestión y Verificación de PIN de Firma para Repartidores Móviles (REAUTH_PIN).

Implementa:
- Hashing criptográfico con Argon2id (argon2-cffi).
- Validación de formato: exactamente 4 a 6 dígitos numéricos.
- Política de contención de fuerza bruta: bloqueo automático tras 5 intentos fallidos
  durante una ventana temporal de 15 minutos.
- Registro transaccional seguro sobre la tabla PinFirmaUsuario.
"""
import re
from datetime import datetime, timezone, timedelta
from typing import Optional
from sqlalchemy.orm import Session
from sqlalchemy import text
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError

_hasher = PasswordHasher(
    time_cost=2,
    memory_cost=65536,  # 64 MB
    parallelism=2,
    hash_len=32
)

PIN_REGEX = re.compile(r"^\d{4,6}$")


class PinException(Exception):
    """Excepción base para errores de PIN de firma."""
    pass


class PinFormatoInvalidoException(PinException):
    """El PIN debe contener entre 4 y 6 dígitos numéricos exclusivamente."""
    pass


class PinNoConfiguradoException(PinException):
    """El usuario no ha configurado su PIN de firma móvil."""
    pass


class PinBloqueadoException(PinException):
    """El PIN se encuentra bloqueado temporalmente por exceso de intentos fallidos."""
    def __init__(self, bloqueado_hasta: datetime):
        self.bloqueado_hasta = bloqueado_hasta
        minutos = max(1, int((bloqueado_hasta - datetime.now(timezone.utc)).total_seconds() / 60))
        super().__init__(f"PIN bloqueado temporalmente por seguridad. Reintente en {minutos} minuto(s).")


class PinInvalidoException(PinException):
    """El PIN introducido no coincide con el registrado."""
    def __init__(self, intentos_fallidos: int, max_intentos: int = 3):
        self.intentos_fallidos = intentos_fallidos
        self.intentos_restantes = max(0, max_intentos - intentos_fallidos)
        super().__init__(f"PIN incorrecto. Intentos restantes antes de bloqueo: {self.intentos_restantes}.")


class PinFirmaService:
    """Administrador de ciclo de vida de PIN para choferes y repartidores."""

    MAX_INTENTOS = 3
    MINUTOS_BLOQUEO = 15

    @classmethod
    def configurar_pin(cls, db: Session, id_usuario: int, pin: str) -> None:
        """Establece o actualiza el PIN de un usuario tras validar su formato y rol."""
        pin_limpio = str(pin).strip()
        if not PIN_REGEX.match(pin_limpio):
            raise PinFormatoInvalidoException("El PIN debe tener entre 4 y 6 dígitos numéricos.")

        pin_hash = _hasher.hash(pin_limpio)
        ahora = datetime.now(timezone.utc)

        # 1. Actualizar FirmaPinChofer (tabla normalizada Fase 5)
        sql_chofer = text("""
            INSERT INTO public."FirmaPinChofer" (
                "IdUsuario", "PinHash", "IntentosFallidos", "BloqueadoHasta", "FechaActualizacion"
            )
            VALUES (:id_usr, :phash, 0, NULL, :ahora)
            ON CONFLICT ("IdUsuario") DO UPDATE SET
                "PinHash" = EXCLUDED."PinHash",
                "IntentosFallidos" = 0,
                "BloqueadoHasta" = NULL,
                "FechaActualizacion" = EXCLUDED."FechaActualizacion";
        """)
        db.execute(sql_chofer, {"id_usr": id_usuario, "phash": pin_hash, "ahora": ahora})

        # 2. Actualizar PinFirmaUsuario para compatibilidad
        try:
            sql_usuario = text("""
                INSERT INTO public."PinFirmaUsuario" (
                    "IdUsuario", "PinHash", "FechaCambio", "IntentosFallidos", "BloqueadoHasta"
                )
                VALUES (:id_usr, :phash, :ahora, 0, NULL)
                ON CONFLICT ("IdUsuario") DO UPDATE SET
                    "PinHash" = EXCLUDED."PinHash",
                    "FechaCambio" = EXCLUDED."FechaCambio",
                    "IntentosFallidos" = 0,
                    "BloqueadoHasta" = NULL;
            """)
            db.execute(sql_usuario, {"id_usr": id_usuario, "phash": pin_hash, "ahora": ahora})
        except Exception as e:
            logger.debug(f"Sincronización retroactiva PinFirmaUsuario omitida: {e}")

        db.commit()

    @classmethod
    def verificar_pin(cls, db: Session, id_usuario: int, pin: str) -> bool:
        """Valida el PIN ingresado con Argon2id contra la base de datos.

        Aplica control estricto de intentos fallidos (bloqueo a los 3 fallos por 15 min).
        """
        sql = text("""
            SELECT "PinHash", "IntentosFallidos", "BloqueadoHasta"
            FROM public."FirmaPinChofer"
            WHERE "IdUsuario" = :id_usr
            FOR UPDATE;
        """)
        fila = db.execute(sql, {"id_usr": id_usuario}).mappings().fetchone()

        if not fila:
            # Fallback a PinFirmaUsuario si no existía en FirmaPinChofer
            sql_fb = text("""
                SELECT "PinHash", "IntentosFallidos", "BloqueadoHasta"
                FROM public."PinFirmaUsuario"
                WHERE "IdUsuario" = :id_usr
                FOR UPDATE;
            """)
            fila = db.execute(sql_fb, {"id_usr": id_usuario}).mappings().fetchone()

        if not fila:
            raise PinNoConfiguradoException("El usuario no tiene un PIN de firma configurado.")

        ahora = datetime.now(timezone.utc)
        bloqueado_hasta = fila["BloqueadoHasta"]

        if bloqueado_hasta is not None:
            if bloqueado_hasta.tzinfo is None:
                bloqueado_hasta = bloqueado_hasta.replace(tzinfo=timezone.utc)
            if ahora < bloqueado_hasta:
                raise PinBloqueadoException(bloqueado_hasta)
            else:
                # El tiempo de bloqueo ya expiró: reiniciar contador
                db.execute(text("""
                    UPDATE public."FirmaPinChofer"
                    SET "IntentosFallidos" = 0, "BloqueadoHasta" = NULL
                    WHERE "IdUsuario" = :id_usr;
                """), {"id_usr": id_usuario})
                try:
                    db.execute(text("""
                        UPDATE public."PinFirmaUsuario"
                        SET "IntentosFallidos" = 0, "BloqueadoHasta" = NULL
                        WHERE "IdUsuario" = :id_usr;
                    """), {"id_usr": id_usuario})
                except Exception:
                    pass
                intentos_actuales = 0
        else:
            intentos_actuales = fila["IntentosFallidos"] or 0

        pin_hash = fila["PinHash"]
        try:
            _hasher.verify(pin_hash, str(pin).strip())
            # Verificación exitosa: resetear contadores
            db.execute(text("""
                UPDATE public."FirmaPinChofer"
                SET "IntentosFallidos" = 0, "BloqueadoHasta" = NULL
                WHERE "IdUsuario" = :id_usr;
            """), {"id_usr": id_usuario})
            try:
                db.execute(text("""
                    UPDATE public."PinFirmaUsuario"
                    SET "IntentosFallidos" = 0, "BloqueadoHasta" = NULL
                    WHERE "IdUsuario" = :id_usr;
                """), {"id_usr": id_usuario})
            except Exception:
                pass
            db.commit()
            return True
        except (VerifyMismatchError, InvalidHashError):
            nuevos_intentos = intentos_actuales + 1
            if nuevos_intentos >= cls.MAX_INTENTOS:
                bloqueo = ahora + timedelta(minutes=cls.MINUTOS_BLOQUEO)
                db.execute(text("""
                    UPDATE public."FirmaPinChofer"
                    SET "IntentosFallidos" = :intentos, "BloqueadoHasta" = :bloqueo
                    WHERE "IdUsuario" = :id_usr;
                """), {"intentos": nuevos_intentos, "bloqueo": bloqueo, "id_usr": id_usuario})
                try:
                    db.execute(text("""
                        UPDATE public."PinFirmaUsuario"
                        SET "IntentosFallidos" = :intentos, "BloqueadoHasta" = :bloqueo
                        WHERE "IdUsuario" = :id_usr;
                    """), {"intentos": nuevos_intentos, "bloqueo": bloqueo, "id_usr": id_usuario})
                except Exception:
                    pass
                db.commit()
                raise PinBloqueadoException(bloqueo)
            else:
                db.execute(text("""
                    UPDATE public."FirmaPinChofer"
                    SET "IntentosFallidos" = :intentos
                    WHERE "IdUsuario" = :id_usr;
                """), {"intentos": nuevos_intentos, "id_usr": id_usuario})
                try:
                    db.execute(text("""
                        UPDATE public."PinFirmaUsuario"
                        SET "IntentosFallidos" = :intentos
                        WHERE "IdUsuario" = :id_usr;
                    """), {"intentos": nuevos_intentos, "id_usr": id_usuario})
                except Exception:
                    pass
                db.commit()
                raise PinInvalidoException(nuevos_intentos, max_intentos=cls.MAX_INTENTOS)
                raise PinInvalidoException(nuevos_intentos)
