import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.Auth.Dependencies import get_current_user


def test_get_mi_firma_200():
    """Verifica que GET /firma/mi-firma responde 200 sin NameError con estado del certificado."""
    def mock_user():
        return {
            "IdUsuario": 1,
            "IdRol": 4,
            "PrimerNombre": "Contador",
            "ApellidoPaterno": "Blanquita",
            "Ci": "123456",
            "Correo": "contador@blanquita.com"
        }

    app.dependency_overrides[get_current_user] = mock_user
    try:
        client = TestClient(app)
        res = client.get("/firma/mi-firma")
        assert res.status_code == 200
        data = res.json()
        assert "tiene_firma" in data
        assert "estado_certificado" in data
        assert data["requiere_mfa"] is True
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_post_step_up_sin_mfa_responde_403_mfa_requerido():
    """Verifica que POST /firma/step-up sin código TOTP responde 403 con código MFA_REQUERIDO, no 422."""
    client = TestClient(app)
    # Sin código TOTP
    res = client.post("/firma/step-up", json={
        "correo": "contador@blanquita.com",
        "contrasena": "mypassword"
    })
    assert res.status_code == 403
    data = res.json()
    assert data.get("codigo") == "MFA_REQUERIDO"


def test_post_step_up_sin_password_responde_400():
    """Verifica que POST /firma/step-up sin password responde 400 claro, no 422."""
    client = TestClient(app)
    res = client.post("/firma/step-up", json={
        "correo": "contador@blanquita.com",
        "codigo_totp": "123456"
    })
    assert res.status_code == 400
    data = res.json()
    assert data.get("codigo") == "PASSWORD_REQUERIDO"
