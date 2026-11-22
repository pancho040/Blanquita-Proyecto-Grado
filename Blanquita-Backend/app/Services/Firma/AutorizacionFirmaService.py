"""Servicio Unificado de Autorización de Firmas Digitales y Gestión de Permisos.

Implementa la política de autorización en tres niveles (B2):
1. Overrides explícitos en PermisoFirmaUsuario:
   - Si existe un permiso activo con Efecto = 'DENEGAR' -> RECHAZADO (403).
   - Si existe un permiso activo con Efecto = 'PERMITIR' -> AUTORIZADO (BaseAutorizacion = 'PERMISO:{id}').
2. Si no hay override explícito:
   - Verifica si el rol del usuario (IdRol) está contenido en IdRolesPermitidos del slot.
     - Si coincide y el slot exige RequiereAdmin y el usuario no es Admin -> RECHAZADO.
     - Si coincide -> AUTORIZADO (BaseAutorizacion = 'ROL:{id_rol}').
3. Si ninguna regla coincide -> RECHAZADO (403).
"""
import logging
from typing import Dict, Any, Tuple, Optional, List
from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status

logger = logging.getLogger(__name__)


class AutorizacionFirmaException(HTTPException):
    """Excepción específica cuando un usuario no está autorizado para firmar un slot."""
    def __init__(self, detalle: str, status_code: int = status.HTTP_403_FORBIDDEN):
        super().__init__(status_code=status_code, detail=detalle)


class AutorizacionFirmaService:
    """Validador y orquestador de permisos y autorizaciones para firmas."""

    @classmethod
    def validar_autorizacion_firma(
        cls,
        db: Session,
        id_usuario: int,
        tipo_reporte: str,
        clave_slot: str,
        id_rol: int,
        is_admin: bool = False,
        tipo_firmante: str = "USUARIO"
    ) -> Tuple[bool, str]:
        """Evalúa las reglas de autorización y retorna (True, BaseAutorizacion).

        Si no está autorizado, lanza AutorizacionFirmaException (403).
        """
        # Caso especial: firmante EXTERNO (clientes sin cuenta ERP)
        if tipo_firmante == "EXTERNO":
            return True, "DISPOSITIVO:MOVIL_EXTERNO"

        # 1. Consultar overrides explícitos en PermisoFirmaUsuario (activos: FechaRevocado IS NULL)
        sql_permisos = text("""
            SELECT "IdPermiso", "Accion", "Efecto", "TipoReporte", "ClaveSlot"
            FROM public."PermisoFirmaUsuario"
            WHERE "IdUsuario" = :id_usr
              AND "Accion" = 'FIRMAR'
              AND "FechaRevocado" IS NULL
              AND ("TipoReporte" IS NULL OR "TipoReporte" = :tipo)
              AND ("ClaveSlot" IS NULL OR "ClaveSlot" = :slot)
            ORDER BY 
                CASE WHEN "ClaveSlot" IS NOT NULL AND "TipoReporte" IS NOT NULL THEN 1
                     WHEN "ClaveSlot" IS NOT NULL THEN 2
                     WHEN "TipoReporte" IS NOT NULL THEN 3
                     ELSE 4 END ASC;
        """)
        permisos = db.execute(sql_permisos, {
            "id_usr": id_usuario,
            "tipo": tipo_reporte,
            "slot": clave_slot
        }).mappings().fetchall()

        # Si hay un DENEGAR explícito, rechazar de inmediato
        for p in permisos:
            if p["Efecto"] == "DENEGAR":
                motivo = f"Firma denegada: El usuario {id_usuario} tiene revocación explícita (Permiso #{p['IdPermiso']}) para el slot '{clave_slot}'."
                logger.warning(motivo)
                raise AutorizacionFirmaException(motivo)

        # Si hay un PERMITIR explícito, autorizar
        for p in permisos:
            if p["Efecto"] == "PERMITIR":
                base = f"PERMISO:{p['IdPermiso']}"
                logger.info(f"Usuario {id_usuario} autorizado por override granular: {base}")
                return True, base

        # 2. Sin override: consultar la configuración del slot en ReporteTipoFirmante
        sql_slot = text("""
            SELECT "IdRolesPermitidos", "RequiereAdmin", "TipoFirmante"
            FROM public."ReporteTipoFirmante"
            WHERE "TipoReporte" = :tipo AND "ClaveSlot" = :slot;
        """)
        slot_conf = db.execute(sql_slot, {
            "tipo": tipo_reporte,
            "slot": clave_slot
        }).mappings().first()

        if not slot_conf:
            # Slot no registrado en la matriz
            raise AutorizacionFirmaException(f"El slot '{clave_slot}' no existe en la configuración de '{tipo_reporte}'.")

        roles_permitidos = slot_conf["IdRolesPermitidos"] or []
        requiere_admin = slot_conf.get("RequiereAdmin", False)

        if id_rol in roles_permitidos:
            if requiere_admin and not is_admin:
                raise AutorizacionFirmaException(f"El slot '{clave_slot}' requiere privilegios de Administrador (IsAdmin=True).")
            base = f"ROL:{id_rol}"
            return True, base

        # Si el usuario es Admin global pero su rol específico no está en roles_permitidos
        if is_admin and 3 in roles_permitidos:
            return True, f"ROL:3"

        # 3. Ninguna regla autorizó la firma
        raise AutorizacionFirmaException(
            f"El usuario con rol {id_rol} no está autorizado para firmar el slot '{clave_slot}' del reporte '{tipo_reporte}'. Roles permitidos: {roles_permitidos}."
        )

    @classmethod
    def otorgar_permiso(
        cls,
        db: Session,
        id_usuario: int,
        tipo_reporte: Optional[str],
        clave_slot: Optional[str],
        accion: str,
        efecto: str,
        otorgado_por: int,
        motivo: Optional[str] = None
    ) -> Dict[str, Any]:
        """Crea un permiso granular en PermisoFirmaUsuario."""
        if id_usuario == otorgado_por:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Segregación de funciones: Un administrador no puede auto-otorgarse permisos de firma."
            )

        if accion not in ("CREAR", "FIRMAR", "VER"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Acción inválida: {accion}")
        if efecto not in ("PERMITIR", "DENEGAR"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Efecto inválido: {efecto}")

        sql = text("""
            INSERT INTO public."PermisoFirmaUsuario" (
                "IdUsuario", "TipoReporte", "ClaveSlot", "Accion", "Efecto", "OtorgadoPor", "Motivo"
            )
            VALUES (
                :id_usr, :tipo, :slot, :accion, :efecto, :admin, :motivo
            )
            RETURNING "IdPermiso", "FechaOtorgado";
        """)
        row = db.execute(sql, {
            "id_usr": id_usuario,
            "tipo": tipo_reporte,
            "slot": clave_slot,
            "accion": accion,
            "efecto": efecto,
            "admin": otorgado_por,
            "motivo": motivo
        }).mappings().first()
        db.commit()

        return {
            "id_permiso": row["IdPermiso"],
            "id_usuario": id_usuario,
            "tipo_reporte": tipo_reporte,
            "clave_slot": clave_slot,
            "accion": accion,
            "efecto": efecto,
            "otorgado_por": otorgado_por,
            "fecha_otorgado": row["FechaOtorgado"],
            "motivo": motivo
        }

    @classmethod
    def revocar_permiso(
        cls,
        db: Session,
        id_permiso: int,
        revocado_por: int,
        motivo: Optional[str] = None
    ) -> bool:
        """Revoca un permiso granular previamente otorgado."""
        sql = text("""
            UPDATE public."PermisoFirmaUsuario"
            SET "RevocadoPor" = :admin,
                "FechaRevocado" = timezone('utc', now()),
                "Motivo" = COALESCE(:motivo, "Motivo")
            WHERE "IdPermiso" = :id_p AND "FechaRevocado" IS NULL
            RETURNING "IdPermiso", "IdUsuario";
        """)
        row = db.execute(sql, {
            "id_p": id_permiso,
            "admin": revocado_por,
            "motivo": motivo
        }).mappings().first()

        if not row:
            return False

        if row["IdUsuario"] == revocado_por:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Segregación de funciones: Un administrador no puede auto-revocarse permisos directamente."
            )

        db.commit()
        return True

    @classmethod
    def listar_permisos(
        cls,
        db: Session,
        id_usuario: Optional[int] = None,
        incluir_revocados: bool = False
    ) -> List[Dict[str, Any]]:
        """Lista los permisos granulares registrados."""
        condiciones = []
        params = {}
        if id_usuario:
            condiciones.append('"IdUsuario" = :id_usr')
            params["id_usr"] = id_usuario
        if not incluir_revocados:
            condiciones.append('"FechaRevocado" IS NULL')

        where_clause = ("WHERE " + " AND ".join(condiciones)) if condiciones else ""

        sql = text(f"""
            SELECT 
                p."IdPermiso",
                p."IdUsuario",
                (u."PrimerNombre" || ' ' || u."ApellidoPaterno") as "NombreUsuario",
                p."TipoReporte",
                p."ClaveSlot",
                p."Accion",
                p."Efecto",
                p."OtorgadoPor",
                p."FechaOtorgado",
                p."RevocadoPor",
                p."FechaRevocado",
                p."Motivo"
            FROM public."PermisoFirmaUsuario" p
            JOIN public."Usuario" u ON p."IdUsuario" = u."IdUsuario"
            {where_clause}
            ORDER BY p."IdPermiso" DESC;
        """)
        rows = db.execute(sql, params).mappings().fetchall()
        return [dict(r) for r in rows]
