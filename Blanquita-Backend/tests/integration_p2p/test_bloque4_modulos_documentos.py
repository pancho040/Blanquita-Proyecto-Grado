"""Pruebas de integración Bloque 4: matriz rol x módulo x (ve/crea/firma) con aislamiento estricto (200/403)."""

from fastapi.testclient import TestClient
from sqlalchemy import text
from app.main import app
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user

client = TestClient(app)


def _cargar_usuario_real(db, id_rol: int, is_admin: bool = False):
    sql = text(
        'SELECT "IdUsuario", "IdRol", "IsAdmin", "IdSucursal" '
        'FROM public."Usuario" '
        'WHERE "IdRol" = :rol AND "IdEstadoUsuario" = 1 '
        'ORDER BY "IdUsuario" ASC LIMIT 1'
    )
    row = db.execute(sql, {"rol": id_rol}).mappings().first()
    if row:
        return {
            "IdUsuario": row["IdUsuario"],
            "IdRol": row["IdRol"],
            "IsAdmin": is_admin,
            "IdSucursal": row["IdSucursal"] or 1,
            "Correo": f"rol{id_rol}@blanquita.com",
        }
    return {
        "IdUsuario": 12,
        "IdRol": id_rol,
        "IsAdmin": is_admin,
        "IdSucursal": 1,
        "Correo": f"rol{id_rol}@blanquita.com",
    }


def test_matriz_rol_modulo_lectura_y_pendientes(db_session_rollback):
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    casos = [
        # (id_rol, is_admin, modulo, status_esperado)
        (4, False, "Contabilidad", 200),
        (4, False, "Logistica", 403),
        (4, False, "RRHH", 200),  # Contador firma PLANILLA en RRHH
        (5, False, "Logistica", 200),
        (5, False, "Contabilidad", 403),
        (5, False, "RRHH", 403),
        (1, False, "RRHH", 200),
        (1, False, "Contabilidad", 403),
        (1, False, "Logistica", 403),
        (3, True, "Contabilidad", 200),
        (3, True, "Logistica", 200),
        (3, True, "RRHH", 200),
    ]
    try:
        for id_rol, is_admin, modulo, esperado in casos:
            usr = _cargar_usuario_real(db_session_rollback, id_rol, is_admin)
            app.dependency_overrides[get_current_user] = lambda u=usr: u
            resp = client.get(f"/documentos-firmables?modulo={modulo}&solo_pendientes_mi_firma=true")
            assert resp.status_code == esperado, f"rol={id_rol}, modulo={modulo} -> {resp.status_code} ({resp.text})"
            if esperado == 200:
                assert isinstance(resp.json(), list)
    finally:
        app.dependency_overrides.clear()


def test_matriz_rol_modulo_creacion_rechaza_modulo_ajeno_403(db_session_rollback):
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    try:
        # Supervisor (rol 5) intentando crear documento de Contabilidad (FLUJO_CAJA) -> 403
        u5 = _cargar_usuario_real(db_session_rollback, 5, False)
        app.dependency_overrides[get_current_user] = lambda: u5
        r1 = client.post(
            "/documentos-firmables",
            json={"tipo_reporte": "FLUJO_CAJA", "parametros": {"id_sucursal": u5["IdSucursal"]}},
        )
        assert r1.status_code == 403

        # Operador RRHH (rol 1) intentando crear documento de Contabilidad (FLUJO_CAJA) -> 403
        u1 = _cargar_usuario_real(db_session_rollback, 1, False)
        app.dependency_overrides[get_current_user] = lambda: u1
        r2 = client.post(
            "/documentos-firmables",
            json={"tipo_reporte": "FLUJO_CAJA", "parametros": {"id_sucursal": u1["IdSucursal"]}},
        )
        assert r2.status_code == 403

        # Supervisor (rol 5) intentando crear documento de RRHH (REPORTE_RRHH) -> 403
        app.dependency_overrides[get_current_user] = lambda: u5
        r3 = client.post(
            "/documentos-firmables",
            json={"tipo_reporte": "REPORTE_RRHH", "parametros": {"id_sucursal": u5["IdSucursal"]}},
        )
        assert r3.status_code == 403
    finally:
        app.dependency_overrides.clear()
