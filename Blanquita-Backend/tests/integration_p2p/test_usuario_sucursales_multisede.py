import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Auth.Dependencies import require_admin_db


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
