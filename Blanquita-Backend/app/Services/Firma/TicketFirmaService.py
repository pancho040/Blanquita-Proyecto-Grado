"""Servicio de Emisión, Validación y Consumo Atómico de Tickets de Firma (FirmaTicket).

Garantiza:
1. Emisión de tickets de un solo uso con token criptográficamente seguro (secrets.token_hex(32)).
2. Almacenamiento exclusivo del hash SHA-256 del ticket en la base de datos (TokenHash).
3. Enlace estricto al documento exacto (IdReporteFirmable) y su huella SHA-256 en ese momento.
4. Ventanas temporales estrictas de vigencia:
   - 10 minutos para firmas de oficina y choferes (STEP_UP).
   - 5 minutos para firmas de terceros capturadas en pantalla móvil (EXTERNO).
5. Consumo atómico con SELECT ... FOR UPDATE para prevenir ataques de carrera concurrente.
"""
import hashlib
import secrets
from datetime import datetime, timezone, timedelta
from typing import Dict, Any, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text


class TicketException(Exception):
    """Excepción base para errores de tickets de firma."""
    pass


class TicketInvalidoException(TicketException):
    """El ticket no existe, ya fue consumido o no coincide con el documento/slot."""
    pass


class TicketExpiradoException(TicketException):
    """El ticket ha superado su tiempo máximo de vigencia."""
    pass


class TicketFirmaService:
    """Gestor transaccional de tickets temporales para firmas digitales."""

    @classmethod
    def emitir_ticket(
        cls,
        db: Session,
        id_reporte: str,
        sha256_esperado: str,
        id_usuario: Optional[int],
        clave_slot: Optional[str] = None,
        tipo_ticket: str = "USUARIO",
        id_usuario_emisor: Optional[int] = None,
        id_dispositivo: Optional[str] = None,
        duracion_minutos: int = 10
    ) -> Dict[str, Any]:
        """Genera un ticket de un solo uso y persiste su hash en la base de datos."""
        raw_token = secrets.token_hex(32)
        token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
        ahora = datetime.now(timezone.utc)
        expira = ahora + timedelta(minutes=duracion_minutos)
        tipo_final = "USUARIO" if tipo_ticket.upper() == "STEP_UP" else tipo_ticket.upper().strip()

        sql = text("""
            INSERT INTO public."FirmaTicket" (
                "IdUsuario", "IdReporteFirmable", "Sha256Esperado",
                "TokenHash", "Expira", "Usado", "ClaveSlot",
                "TipoTicket", "IdUsuarioEmisor", "IdDispositivo"
            )
            VALUES (
                :id_usr, :id_rep, :sha_esp,
                :thash, :expira, FALSE, :slot,
                :tipo, :id_emisor, :disp
            )
            RETURNING id;
        """)

        db.execute(sql, {
            "id_usr": id_usuario,
            "id_rep": id_reporte,
            "sha_esp": sha256_esperado.lower().strip(),
            "thash": token_hash,
            "expira": expira,
            "slot": clave_slot.upper().strip() if clave_slot else None,
            "tipo": tipo_final,
            "id_emisor": id_usuario_emisor,
            "disp": id_dispositivo
        })
        db.commit()

        return {
            "ticket": raw_token,
            "expira_en": expira.isoformat(),
            "tipo_ticket": tipo_final,
            "clave_slot": clave_slot
        }

    @classmethod
    def validar_y_consumir_ticket(
        cls,
        db: Session,
        raw_token: str,
        id_reporte: str,
        sha256_actual: str,
        clave_slot: Optional[str] = None,
        id_usuario_firmante: Optional[int] = None
    ) -> Dict[str, Any]:
        """Verifica la validez del ticket y lo marca como consumido atómicamente."""
        if not raw_token or not raw_token.strip():
            raise TicketInvalidoException("Token de firma requerido.")

        token_hash = hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()
        ahora = datetime.now(timezone.utc)

        sql = text("""
            SELECT
                id, "IdUsuario", "IdReporteFirmable", "Sha256Esperado",
                "Expira", "Usado", "ClaveSlot", "TipoTicket", "IdUsuarioEmisor"
            FROM public."FirmaTicket"
            WHERE "TokenHash" = :thash
            FOR UPDATE;
        """)

        fila = db.execute(sql, {"thash": token_hash}).mappings().fetchone()

        if not fila:
            raise TicketInvalidoException("Ticket de firma inválido o inexistente.")

        if fila["Usado"]:
            raise TicketInvalidoException("El ticket de firma ya ha sido utilizado.")

        expira_dt = fila["Expira"]
        if expira_dt.tzinfo is None:
            expira_dt = expira_dt.replace(tzinfo=timezone.utc)

        if ahora > expira_dt:
            raise TicketExpiradoException("El ticket de firma ha expirado.")

        if str(fila["IdReporteFirmable"]).lower() != str(id_reporte).lower():
            raise TicketInvalidoException("El ticket no corresponde al reporte solicitado.")

        if fila["Sha256Esperado"].lower() != sha256_actual.lower():
            raise TicketInvalidoException(
                "La versión del documento ha cambiado desde que se emitió el ticket. Vuelva a solicitar step-up."
            )

        if clave_slot and fila["ClaveSlot"]:
            if fila["ClaveSlot"].upper() != clave_slot.upper():
                raise TicketInvalidoException(
                    f"El ticket fue emitido para el slot '{fila['ClaveSlot']}', no para '{clave_slot}'."
                )

        # Si el ticket es STEP_UP o USUARIO, debe coincidir con el usuario firmante
        if fila["TipoTicket"] in ("STEP_UP", "USUARIO") and fila["IdUsuario"] is not None:
            if id_usuario_firmante is not None and fila["IdUsuario"] != id_usuario_firmante:
                raise TicketInvalidoException("El ticket pertenece a otro usuario.")

        # Consumir atómicamente
        db.execute(text("""
            UPDATE public."FirmaTicket"
            SET "Usado" = TRUE
            WHERE id = :id_tck;
        """), {"id_tck": fila["id"]})
        db.commit()

        return dict(fila)
