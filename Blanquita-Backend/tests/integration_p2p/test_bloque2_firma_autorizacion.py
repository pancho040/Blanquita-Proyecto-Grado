"""Pruebas de integración Bloque 2: flujo step-up -> firmar sobre PLANILLA real y NO_AUTORIZADO_PARA_FIRMAR (403)."""

from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user

client = TestClient(app)

DOC_PLANILLA_ID = "e848a03b-3c93-4c1d-b588-a7598f7b7628"


def test_planilla_real_rechaza_rol_no_autorizado_con_403_estable(db_session_rollback):
    doc = db_session_rollback.execute(
        text('SELECT id, "Sha256Actual", "Sha256Contenido", "IdSucursal" FROM public."ReporteFirmable" WHERE id = :id'),
        {"id": DOC_PLANILLA_ID},
    ).mappings().first()
    assert doc is not None, "Documento PLANILLA de prueba debe existir en BD"

    # Rol 3 (Gerente General) no puede firmar el slot CONTABILIDAD (roles_permitidos=[4])
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 12,
        "IdRol": 3,
        "IsAdmin": True,
        "IdSucursal": 1,
        "Correo": "admin@blanquita.com",
    }
    try:
        det = client.get(f"/documentos-firmables/{DOC_PLANILLA_ID}")
        assert det.status_code == 200
        slots = {s["clave_slot"]: s for s in det.json()["slots"]}
        assert slots["CONTABILIDAD"]["puede_firmar_usuario"] is False
        assert slots["GERENCIA_GENERAL"]["puede_firmar_usuario"] is False

        with patch("app.Routes.Firma.FirmaRouter.TotpAuthService.reautenticar_y_verificar_mfa") as mock_mfa:
            mock_mfa.return_value = {
                "access_token": "fake-aal2",
                "aal": "aal2",
                "usuario_auth_id": "5073d89b-0116-4230-9229-9ca0b986f8ac",
                "correo": "admin@blanquita.com",
            }
            resp = client.post(
                "/firma/step-up",
                json={
                    "correo": "admin@blanquita.com",
                    "contrasena": "secret",
                    "codigo_totp": "123456",
                    "id_reporte": DOC_PLANILLA_ID,
                    "sha256_esperado": doc["Sha256Actual"],
                    "clave_slot": "CONTABILIDAD",
                },
            )
            assert resp.status_code == 403
            assert resp.json()["codigo"] == "NO_AUTORIZADO_PARA_FIRMAR"
    finally:
        app.dependency_overrides.clear()


def test_planilla_real_step_up_y_firma_slot_contabilidad(db_session_rollback):
    doc = db_session_rollback.execute(
        text('SELECT id, "Sha256Actual", "Sha256Contenido", "IdSucursal" FROM public."ReporteFirmable" WHERE id = :id'),
        {"id": DOC_PLANILLA_ID},
    ).mappings().first()
    assert doc is not None

    contador = db_session_rollback.execute(
        text('SELECT "IdUsuario", "IdRol", "AuthUserId", "IdSucursal" FROM public."Usuario" WHERE "IdRol" = 4 AND "IdEstadoUsuario" = 1 AND ("IdSucursal" = :suc OR "IsAdmin" = TRUE) LIMIT 1'),
        {"suc": doc["IdSucursal"]},
    ).mappings().first()
    assert contador is not None, "Debe existir un usuario Contador activo en BD"

    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": contador["IdUsuario"],
        "IdRol": contador["IdRol"],
        "IsAdmin": False,
        "IdSucursal": contador["IdSucursal"],
        "Correo": "contador@blanquita.com",
    }
    try:
        det = client.get(f"/documentos-firmables/{DOC_PLANILLA_ID}")
        assert det.status_code == 200
        slots = {s["clave_slot"]: s for s in det.json()["slots"]}
        assert slots["CONTABILIDAD"]["puede_firmar_usuario"] is True

        with patch("app.Routes.Firma.FirmaRouter.TotpAuthService.reautenticar_y_verificar_mfa") as mock_mfa:
            mock_mfa.return_value = {
                "access_token": "fake-aal2",
                "aal": "aal2",
                "usuario_auth_id": str(contador["AuthUserId"]),
                "correo": "contador@blanquita.com",
            }
            step_resp = client.post(
                "/firma/step-up",
                json={
                    "correo": "contador@blanquita.com",
                    "contrasena": "secret",
                    "codigo_totp": "123456",
                    "id_reporte": DOC_PLANILLA_ID,
                    "sha256_esperado": doc["Sha256Actual"],
                    "clave_slot": "CONTABILIDAD",
                },
            )
            assert step_resp.status_code == 200
            ticket = step_resp.json()["ticket"]
            assert ticket
    finally:
        app.dependency_overrides.clear()
