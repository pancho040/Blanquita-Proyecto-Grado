import json
import logging
from typing import Optional, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

# Caché por proceso para las columnas JSON disponibles en public."AuditLog"
_AUDIT_JSON_COLUMNS: Optional[tuple[Optional[str], Optional[str]]] = None


def _resolver_columnas_json_audit(session: Session) -> tuple[Optional[str], Optional[str]]:
    global _AUDIT_JSON_COLUMNS
    if _AUDIT_JSON_COLUMNS is not None:
        return _AUDIT_JSON_COLUMNS
    try:
        rows = session.execute(
            text("""
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'AuditLog';
            """)
        ).fetchall()
        cols = {r[0] for r in rows}
        col_ant = "DatosAnteriores" if "DatosAnteriores" in cols else ("datos_anteriores" if "datos_anteriores" in cols else None)
        col_nvo = "DatosNuevos" if "DatosNuevos" in cols else ("datos_nuevos" if "datos_nuevos" in cols else None)
        _AUDIT_JSON_COLUMNS = (col_ant, col_nvo)
    except Exception as exc:
        logger.warning("No se pudieron inspeccionar columnas JSON de AuditLog: %s", exc)
        return (None, None)
    return _AUDIT_JSON_COLUMNS


class AuditService:
    """
    Servicio transversal para auditoría forense de operaciones sensibles
    (cambios de precios vigentes, revalorización de choferes, ediciones de notas y caja).
    """

    def __init__(self, session: Optional[Session] = None):
        self.session = session

    def RegistrarAccion(
        self,
        id_usuario: int,
        accion: str,
        tabla: str,
        id_registro: Any,
        detalles: Optional[Dict[str, Any]] = None,
        detalle: Optional[Any] = None,
        datos_anteriores: Optional[Dict[str, Any]] = None,
        **kwargs
    ) -> int:
        datos_detalle = detalles if detalles is not None else detalle
        if isinstance(datos_detalle, dict):
            detalle_json = json.dumps(datos_detalle, default=str)
            datos_dict = datos_detalle
        elif isinstance(datos_detalle, str):
            detalle_json = datos_detalle
            datos_dict = {"detalle": datos_detalle}
        else:
            detalle_json = json.dumps(datos_detalle or {}, default=str)
            datos_dict = datos_detalle if isinstance(datos_detalle, dict) else None

        usuario_nombre = kwargs.get("usuario_nombre") or "Usuario Sistema"
        rol = kwargs.get("rol") or "Operador"

        if self.session:
            return self.registrar_evento(
                session=self.session,
                id_usuario=id_usuario,
                usuario_nombre=usuario_nombre,
                rol=rol,
                modulo_tabla=tabla,
                accion=accion,
                id_registro=str(id_registro),
                detalle=detalle_json,
                datos_anteriores=datos_anteriores,
                datos_nuevos=datos_dict
            )
        else:
            from app.Config.supabase import SessionLocal
            with SessionLocal() as s:
                res = self.registrar_evento(
                    session=s,
                    id_usuario=id_usuario,
                    usuario_nombre=usuario_nombre,
                    rol=rol,
                    modulo_tabla=tabla,
                    accion=accion,
                    id_registro=str(id_registro),
                    detalle=detalle_json,
                    datos_anteriores=datos_anteriores,
                    datos_nuevos=datos_dict
                )
                s.commit()
                return res

    RegistrarAuditoria = RegistrarAccion

    @staticmethod
    def registrar_evento(
        session: Session,
        id_usuario: int,
        usuario_nombre: str,
        rol: str,
        modulo_tabla: str,
        accion: str,
        id_registro: str,
        detalle: str,
        datos_anteriores: Optional[Dict[str, Any]] = None,
        datos_nuevos: Optional[Dict[str, Any]] = None
    ) -> int:
        try:
            with session.begin_nested():
                col_ant, col_nvo = _resolver_columnas_json_audit(session)

                columnas = [
                    '"FechaHora"',
                    '"IdUsuario"',
                    '"Accion"',
                    '"TablaAfectada"',
                    '"IdRegistroAfectado"',
                    '"Detalle"',
                ]
                valores = [
                    "NOW()",
                    ":uid",
                    ":accion",
                    ":tabla",
                    ":id_reg",
                    ":detalle",
                ]
                params: Dict[str, Any] = {
                    "uid": id_usuario,
                    "accion": accion,
                    "tabla": modulo_tabla,
                    "id_reg": str(id_registro),
                    "detalle": detalle,
                }

                if col_ant:
                    columnas.append(f'"{col_ant}"')
                    valores.append("CAST(:datos_ant AS jsonb)")
                    params["datos_ant"] = (
                        json.dumps(datos_anteriores, default=str)
                        if datos_anteriores is not None
                        else None
                    )

                if col_nvo:
                    columnas.append(f'"{col_nvo}"')
                    valores.append("CAST(:datos_nvo AS jsonb)")
                    datos_nvo_payload = datos_nuevos
                    if datos_nvo_payload is None and (usuario_nombre or rol):
                        datos_nvo_payload = {"usuario_nombre": usuario_nombre, "rol": rol}
                    params["datos_nvo"] = (
                        json.dumps(datos_nvo_payload, default=str)
                        if datos_nvo_payload is not None
                        else None
                    )

                stmt = text(f"""
                    INSERT INTO public."AuditLog" (
                        {", ".join(columnas)}
                    ) VALUES (
                        {", ".join(valores)}
                    ) RETURNING "IdAuditLog";
                """)

                row = session.execute(stmt, params).fetchone()
                return int(row[0]) if row else 0
        except Exception as exc:
            logger.warning(
                "Error al registrar evento de auditoría (%s.%s #%s): %s",
                modulo_tabla,
                accion,
                id_registro,
                exc,
            )
            return 0
