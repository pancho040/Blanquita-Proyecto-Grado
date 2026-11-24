import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.Auth.Dependencies import get_current_user


def test_get_documentos_firmables_200_sin_500():
    def mock_user():
        return {"IdUsuario": 1, "IdRol": 4, "IdSucursal": 1, "PrimerNombre": "Contador", "IsAdmin": False}

    app.dependency_overrides[get_current_user] = mock_user
    try:
        client = TestClient(app)
        res = client.get("/documentos-firmables")
        assert res.status_code == 200
        data = res.json()
        assert isinstance(data, list)
        if len(data) > 0:
            doc = data[0]
            assert "total_firmas" in doc
            assert "firmas_completadas" in doc
            assert isinstance(doc["total_firmas"], int)
            assert isinstance(doc["firmas_completadas"], int)

        # Control de entregas endpoint
        res_ctrl = client.get("/documentos-firmables/control-entregas")
        assert res_ctrl.status_code == 200
        ctrl_data = res_ctrl.json()
        assert "total_sin_documento" in ctrl_data
        assert "total_con_negativa" in ctrl_data
        assert "total_g2_pendientes" in ctrl_data
    finally:
        app.dependency_overrides.pop(get_current_user, None)
