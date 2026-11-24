import pytest
from unittest.mock import MagicMock
from app.Reportes.Snapshots.GeneradorSnapshot import snapshot_cierre_ruta
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError


def test_cierre_ruta_acepta_estados_case_insensitive():
    """Verifica que snapshot_cierre_ruta acepta 'FINALIZADA', 'Finalizada' y 'LIQUIDADA'."""
    db_mock = MagicMock()
    
    for estado in ["FINALIZADA", "Finalizada", "LIQUIDADA", "liquidada"]:
        db_mock.execute.return_value.mappings.return_value.first.return_value = {
            "IdAsignacionRuta": 10,
            "FechaAsignacion": "2026-11-20",
            "Estado": estado,
            "ChoferNombre": "Marcos Condori",
            "TotalEfectivo": 150.0,
            "TotalQR": 50.0,
            "TotalCobrado": 200.0,
            "Diferencia": 0.0,
        }
        res = snapshot_cierre_ruta(db_mock, {"id_asignacion": 10})
        assert res["titulo"] == "Acta de Rendición y Cierre de Ruta"
        assert res["resumen"]["Total Recaudado"] == "Bs. 200.00"

    # Y rechaza estados no finales
    for estado_invalido in ["En Ruta", "Pendiente", "ASIGNADA"]:
        db_mock.execute.return_value.mappings.return_value.first.return_value = {
            "IdAsignacionRuta": 10,
            "FechaAsignacion": "2026-11-20",
            "Estado": estado_invalido,
            "ChoferNombre": "Marcos Condori",
            "TotalEfectivo": 150.0,
            "TotalQR": 50.0,
            "TotalCobrado": 200.0,
            "Diferencia": 0.0,
        }
        with pytest.raises(DatosFaltantesError, match="Solo se puede emitir acta de rendición sobre rutas en estado FINALIZADA"):
            snapshot_cierre_ruta(db_mock, {"id_asignacion": 10})
