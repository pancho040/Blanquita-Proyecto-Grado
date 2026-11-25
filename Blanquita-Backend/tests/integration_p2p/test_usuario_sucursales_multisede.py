import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Auth.Dependencies import get_current_user, require_admin_db
from app.Constants.Roles import ROL_SUPERVISOR


def test_actualizar_sucursal_multisede_persiste_varias_sucursales(db_session_rollback, user_admin):
    """Verifica que PUT /Usuario/{id}/sucursal?sucursales_ids=1&sucursales_ids=2&puede_ver_todas=false
    persiste ambas sucursales en usuario_sucursal_permiso dentro de la transacción de prueba.
    """
    row = db_session_rollback.execute(
        text('SELECT "IdUsuario" FROM "Usuario" WHERE "IdUsuario" != :admin_id ORDER BY "IdUsuario" LIMIT 1'),
        {"admin_id": user_admin["IdUsuario"]},
    ).fetchone()
    assert row is not None, "Se requiere al menos un usuario distinto del admin en la BD de desarrollo"
    target_id = int(row[0])

    app.dependency_overrides[require_admin_db] = lambda: user_admin
    try:
        client = TestClient(app)
        resp = client.put(
            f"/Usuario/{target_id}/sucursal?sucursales_ids=1&sucursales_ids=2&puede_ver_todas=false"
        )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert int(data.get("IdUsuario")) == target_id

        filas = db_session_rollback.execute(
            text(
                'SELECT id_sucursal, puede_ver_todas FROM usuario_sucursal_permiso '
                'WHERE id_usuario = :uid ORDER BY id_sucursal'
            ),
            {"uid": target_id},
        ).fetchall()
        assert [(int(r[0]), bool(r[1])) for r in filas] == [(1, False), (2, False)]

        resp_list = client.get("/Usuario/listar")
        assert resp_list.status_code == 200, resp_list.text
        encontrado = next((u for u in resp_list.json() if int(u.get("IdUsuario")) == target_id), None)
        assert encontrado is not None
        assert encontrado["puede_ver_todas"] is False
        assert encontrado["sucursales_permitidas"] == [1, 2]
    finally:
        app.dependency_overrides.pop(require_admin_db, None)


def test_permisos_personalizados_en_bd_habilitan_endpoint_y_bloquean_no_autorizado(db_session_rollback, user_admin):
    """Verifica persistencia real de permisos en BD y autorización granular en require_role."""
    row = db_session_rollback.execute(
        text('SELECT "IdUsuario", "IdSucursal" FROM "Usuario" WHERE "IdRol" = :rol ORDER BY "IdUsuario" LIMIT 1'),
        {"rol": ROL_SUPERVISOR},
    ).fetchone()
    assert row is not None, "Se requiere un usuario Supervisor en la BD de desarrollo"
    sup_id = int(row[0])
    sup_suc = int(row[1] or 1)

    app.dependency_overrides[require_admin_db] = lambda: user_admin
    try:
        client = TestClient(app)
        payload = {
            "personalizado": True,
            "permisos": {
                "contabilidad": {
                    "ver": True,
                    "accesoTotal": False,
                    "partes": {"aprobaciones": True, "bancos": False},
                }
            },
        }
        resp_put = client.put(f"/Usuario/{sup_id}/permisos", json=payload)
        assert resp_put.status_code == 200, resp_put.text
        assert resp_put.json()["personalizado"] is True

        resp_list = client.get("/Usuario/listar")
        assert resp_list.status_code == 200
        sup_item = next((u for u in resp_list.json() if int(u.get("IdUsuario")) == sup_id), None)
        assert sup_item is not None
        assert sup_item["personalizado"] is True
        assert sup_item["permisos_personalizados"]["contabilidad"]["partes"]["aprobaciones"] is True
    finally:
        app.dependency_overrides.pop(require_admin_db, None)

    sup_user = {
        "IdUsuario": sup_id,
        "IdRol": ROL_SUPERVISOR,
        "IsAdmin": False,
        "IdSucursal": sup_suc,
        "IdEstadoUsuario": 1,
    }
    app.dependency_overrides[get_current_user] = lambda: sup_user
    try:
        client = TestClient(app)
        resp_ok = client.get("/cxc/abonos/pendientes")
        assert resp_ok.status_code != 403, f"No debería dar 403 con permiso personalizado: {resp_ok.text}"

        resp_cxp = client.get("/cxp/proveedores")
        assert resp_cxp.status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_user, None)
