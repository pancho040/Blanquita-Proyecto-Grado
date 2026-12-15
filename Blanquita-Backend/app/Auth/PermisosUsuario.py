import json
from typing import Any, Dict, Optional
from sqlalchemy import text
from sqlalchemy.orm import Session

TABLA_PERMISOS_AUDIT = "UsuarioPermisosModulo"
ACCION_PERMISOS_AUDIT = "ACTUALIZAR_PERMISOS_MODULO"


def _parse_datos(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except Exception:
            return {}
    return {}


def obtener_permisos_usuario(id_usuario: int, db: Session) -> Dict[str, Any]:
    """Retorna {personalizado, permisos} vigentes en BD (AuditLog) para un usuario."""
    try:
        row = db.execute(
            text("""
                SELECT "DatosNuevos"
                FROM public."AuditLog"
                WHERE "TablaAfectada" = :tabla
                  AND "Accion" = :accion
                  AND "IdRegistroAfectado" = :uid
                ORDER BY "IdAuditLog" DESC
                LIMIT 1
            """),
            {
                "tabla": TABLA_PERMISOS_AUDIT,
                "accion": ACCION_PERMISOS_AUDIT,
                "uid": str(int(id_usuario)),
            },
        ).fetchone()
        if row and row[0] is not None:
            datos = _parse_datos(row[0])
            pers = bool(datos.get("personalizado", False))
            perms = datos.get("permisos") if isinstance(datos.get("permisos"), dict) else {}
            return {"personalizado": pers, "permisos": perms if pers else {}}
    except Exception:
        pass
    return {"personalizado": False, "permisos": {}}


def obtener_mapa_permisos_usuarios(db: Session) -> Dict[int, Dict[str, Any]]:
    """Retorna un mapa {id_usuario: {personalizado, permisos}} vigente en BD."""
    mapa: Dict[int, Dict[str, Any]] = {}
    try:
        rows = db.execute(
            text("""
                SELECT DISTINCT ON ("IdRegistroAfectado")
                    "IdRegistroAfectado",
                    "DatosNuevos"
                FROM public."AuditLog"
                WHERE "TablaAfectada" = :tabla
                  AND "Accion" = :accion
                ORDER BY "IdRegistroAfectado", "IdAuditLog" DESC
            """),
            {"tabla": TABLA_PERMISOS_AUDIT, "accion": ACCION_PERMISOS_AUDIT},
        ).fetchall()
        for uid_str, raw_datos in rows:
            try:
                uid = int(uid_str)
            except (TypeError, ValueError):
                continue
            datos = _parse_datos(raw_datos)
            pers = bool(datos.get("personalizado", False))
            perms = datos.get("permisos") if isinstance(datos.get("permisos"), dict) else {}
            mapa[uid] = {"personalizado": pers, "permisos": perms if pers else {}}
    except Exception:
        pass
    return mapa


def guardar_permisos_usuario(
    id_usuario: int,
    personalizado: bool,
    permisos: Optional[Dict[str, Any]],
    admin_id: Optional[int],
    db: Session,
) -> Dict[str, Any]:
    """Persiste en BD (AuditLog) los permisos personalizados de un usuario."""
    anteriores = obtener_permisos_usuario(id_usuario, db)
    nuevo_estado = {
        "personalizado": bool(personalizado),
        "permisos": (permisos or {}) if personalizado else {},
    }
    db.execute(
        text("""
            INSERT INTO public."AuditLog" (
                "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado",
                "DatosAnteriores", "DatosNuevos", "FechaHora", "Detalle"
            )
            VALUES (
                :admin_id, :accion, :tabla, :uid_str,
                CAST(:anteriores AS jsonb), CAST(:nuevos AS jsonb), now(), :detalle
            )
        """),
        {
            "admin_id": int(admin_id) if admin_id else None,
            "accion": ACCION_PERMISOS_AUDIT,
            "tabla": TABLA_PERMISOS_AUDIT,
            "uid_str": str(int(id_usuario)),
            "anteriores": json.dumps(anteriores),
            "nuevos": json.dumps(nuevo_estado),
            "detalle": f"Actualización de permisos personalizados (personalizado={bool(personalizado)}) para usuario {id_usuario}",
        },
    )
    db.commit()
    return {
        "id_usuario": int(id_usuario),
        "personalizado": nuevo_estado["personalizado"],
        "permisos": nuevo_estado["permisos"],
    }


def _tiene_parte_o_modulo(mod_cfg: Optional[Dict[str, Any]], partes_validas: list[str]) -> bool:
    if not isinstance(mod_cfg, dict):
        return False
    if mod_cfg.get("accesoTotal"):
        return True
    partes = mod_cfg.get("partes") or {}
    if isinstance(partes, dict):
        if any(bool(partes.get(p)) for p in partes_validas):
            return True
        if not partes_validas and any(bool(v) for v in partes.values()):
            return True
    return False


def tiene_permiso_ruta_backend(permisos_data: Dict[str, Any], path: str) -> bool:
    """Evalúa si un usuario con personalizado=True tiene acceso al endpoint backend."""
    if not permisos_data or not permisos_data.get("personalizado"):
        return False
    perms = permisos_data.get("permisos") or {}
    p = (path or "").lower()

    # Administración / Gerencia
    if p.startswith("/gerencia") or p.startswith("/api/gerencia"):
        return _tiene_parte_o_modulo(perms.get("administracion"), ["gerencia/inicio"])

    # Contabilidad
    if p.startswith("/tesoreria/caja-chica"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["caja-chica", "aprobaciones", "caja"])
    if p.startswith("/tesoreria"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["caja", "aprobaciones", "inicio", "reportes"])
    if p.startswith("/cxc"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["cuentas-cobrar", "aprobaciones", "notas-venta", "reportes"])
    if p.startswith("/cxp"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["cuentas-pagar", "reportes"])
    if p.startswith("/bancos") or p.startswith("/api/bancos"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["bancos", "reportes"])
    if p.startswith("/contabilidad-general") or p.startswith("/api/contabilidad-general"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), ["contabilidad-general", "reportes"])
    if p.startswith("/contabilidad"):
        return _tiene_parte_o_modulo(perms.get("contabilidad"), [])

    # Logística
    if p.startswith("/distribuidores"):
        return _tiene_parte_o_modulo(perms.get("logistica"), ["distribuidores", "inicio"])
    if p.startswith("/rutas") or p.startswith("/logistica/rutas"):
        return _tiene_parte_o_modulo(perms.get("logistica"), ["rutas", "asignaciones", "inicio"])
    if p.startswith("/clientes") or p.startswith("/logistica/clientes"):
        return _tiene_parte_o_modulo(perms.get("logistica"), ["clientes", "rutas", "inicio"])
    if p.startswith("/precios") or p.startswith("/inventario") or p.startswith("/logistica"):
        return _tiene_parte_o_modulo(perms.get("logistica"), []) or _tiene_parte_o_modulo(perms.get("contabilidad"), ["inventario-precios", "aprobaciones"])

    # RRHH
    if p.startswith("/rrhh") or p.startswith("/empleados") or p.startswith("/asistencia") or p.startswith("/planillas"):
        return _tiene_parte_o_modulo(perms.get("rrhh"), [])

    # Producción
    if p.startswith("/bobina") or p.startswith("/rodela") or p.startswith("/empaque") or p.startswith("/producto") or p.startswith("/planta"):
        return _tiene_parte_o_modulo(perms.get("produccion"), [])

    return False
