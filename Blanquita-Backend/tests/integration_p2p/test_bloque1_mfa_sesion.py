"""Pruebas de integración Bloque 1: MFA estado por Admin API y manejo de session_not_found -> 401 SESION_INVALIDA."""

from unittest.mock import MagicMock, patch
import httpx
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user

client = TestClient(app)


def test_mfa_estado_usa_admin_api_para_usuario_12(db_session_rollback):
    row = db_session_rollback.execute(
        text('SELECT "IdUsuario", "IdRol", "AuthUserId", "IdSucursal" FROM public."Usuario" WHERE "IdUsuario" = 12')
    ).mappings().first()
    assert row is not None, "Usuario 12 debe existir en BD de desarrollo"

    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": row["IdUsuario"],
        "IdRol": row["IdRol"],
        "AuthUserId": str(row["AuthUserId"]),
        "IdSucursal": row["IdSucursal"],
        "Correo": "admin@blanquita.com",
    }
    try:
        resp = client.get("/mfa/estado", headers={"Authorization": "Bearer dummy-jwt"})
        assert resp.status_code == 200
        body = resp.json()
        assert body["estado"] in ("ACTIVO", "INACTIVO", "NO_VERIFICABLE")
        if body["estado"] == "ACTIVO":
            assert body["activo"] is True
            assert len(body["factores"]) >= 1
    finally:
        app.dependency_overrides.clear()


def test_mfa_estado_retorna_no_verificable_si_supabase_falla(db_session_rollback):
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 12,
        "IdRol": 3,
        "AuthUserId": "5073d89b-0116-4230-9229-9ca0b986f8ac",
        "IdSucursal": 1,
    }
    try:
        with patch("app.Services.Firma.TotpAuthService.httpx.Client") as mock_client_cls:
            mock_client = MagicMock()
            mock_client.get.side_effect = httpx.RequestError("timeout")
            mock_client_cls.return_value.__enter__.return_value = mock_client

            resp = client.get("/mfa/estado", headers={"Authorization": "Bearer dummy-jwt"})
            assert resp.status_code == 200
            body = resp.json()
            assert body["estado"] == "NO_VERIFICABLE"
            assert body["activo"] is None
    finally:
        app.dependency_overrides.clear()


def test_mfa_inscribir_session_not_found_retorna_401_sesion_invalida(db_session_rollback):
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 12,
        "IdRol": 3,
        "AuthUserId": "5073d89b-0116-4230-9229-9ca0b986f8ac",
        "IdSucursal": 1,
    }
    try:
        with patch("app.Services.Firma.TotpAuthService.httpx.Client") as mock_client_cls:
            mock_client = MagicMock()
            mock_client.get.return_value = httpx.Response(200, json={"factors": []})
            mock_client.post.return_value = httpx.Response(
                403,
                json={"code": 403, "error_code": "session_not_found", "msg": "Session from session_id claim in JWT does not exist"}
            )
            mock_client_cls.return_value.__enter__.return_value = mock_client

            resp = client.post("/mfa/inscribir", headers={"Authorization": "Bearer stale-jwt"})
            assert resp.status_code == 401
            assert resp.json()["codigo"] == "SESION_INVALIDA"
    finally:
        app.dependency_overrides.clear()
