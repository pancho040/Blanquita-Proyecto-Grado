import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from app.main import app
from app.Reportes.Snapshots.GeneradorSnapshot import obtener_constructor_snapshot
from app.Config.supabase import get_db


def test_endpoint_retorna_400_con_mensaje_claro_ante_value_error():
    """Verifica que el exception handler de ValueError transforma la excepción en 400 Bad Request."""
    client = TestClient(app, raise_server_exceptions=False)

    @app.get("/test-value-error-trigger")
    def ruta_que_lanza_value_error():
        raise ValueError("No se encontró el registro de planilla #9999999 en la base de datos.")

    res = client.get("/test-value-error-trigger")
    assert res.status_code == 400
    data = res.json()
    assert "No se encontró el registro de planilla #9999999" in data["detail"]
    assert data["codigo"] == "DATOS_FALTANTES_O_INVALIDOS"
    assert data["mensaje"] == "No se encontró el registro de planilla #9999999 en la base de datos."


def test_constructor_snapshot_lanza_value_error_ante_entidad_inexistente():
    """Verifica que el generador de snapshot rechaza con ValueError detallado."""
    db = next(get_db())
    try:
        fn = obtener_constructor_snapshot("SALIDA_CARGA")
        with pytest.raises(ValueError) as excinfo:
            fn(db, {"id_solicitud": 9999999})
        assert "No se encontró la solicitud de carga #9999999" in str(excinfo.value)
    finally:
        db.rollback()
        db.close()
