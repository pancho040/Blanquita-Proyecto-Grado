import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from app.main import app
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError
from app.Reportes.Snapshots.GeneradorSnapshot import (
    obtener_constructor_snapshot,
    snapshot_reporte_rrhh
)
from app.Config.supabase import get_db
from sqlalchemy import text


def test_value_error_ajeno_retorna_500():
    """Verifica que tras eliminar el handler global, un ValueError ordinario ajeno a snapshots retorna 500."""
    client = TestClient(app, raise_server_exceptions=False)

    @app.get("/test-value-error-ajeno-endpoint")
    def ruta_con_error_ajeno():
        raise ValueError("Error genérico o bug interno ajeno a snapshots")

    res = client.get("/test-value-error-ajeno-endpoint")
    assert res.status_code == 500


def test_constructor_snapshot_lanza_datos_faltantes_error_subclase_value_error():
    """Verifica que el generador de snapshot lanza DatosFaltantesError (que es subclase de ValueError)."""
    db = next(get_db())
    try:
        fn = obtener_constructor_snapshot("SALIDA_CARGA")
        with pytest.raises(DatosFaltantesError) as excinfo:
            fn(db, {"id_solicitud": 9999999})
        assert "No se encontró la solicitud de carga #9999999" in str(excinfo.value)
        assert isinstance(excinfo.value, ValueError)
        assert excinfo.value.codigo == "DATOS_FALTANTES"
    finally:
        db.rollback()
        db.close()


def test_reporte_rrhh_puntualidad_nunca_supera_100():
    """Verifica que la puntualidad se calcula como puntuales / laborables registrados y nunca supera 100%."""
    db = next(get_db())
    try:
        fn_rrhh = obtener_constructor_snapshot("REPORTE_RRHH")
        snap = fn_rrhh(db, {"fecha_inicio": "2026-11-01", "fecha_fin": "2026-11-23", "id_sucursal": 1})
        tablas = snap.get("tablas", [])
        assert len(tablas) > 0
        filas = tablas[0].get("filas", [])
        fila_punt = next((f for f in filas if "Puntualidad" in f.get("indicador", "")), None)
        assert fila_punt is not None
        val_str = fila_punt["valor"].replace("%", "").strip()
        val_num = float(val_str)
        assert val_num <= 100.0, f"La puntualidad observada ({val_num}%) superó el 100% permitido"
    finally:
        db.rollback()
        db.close()


def test_reglas_estado_final_rechaza_entidades_no_finalizadas():
    """Verifica que los constructores y validaciones rechazan entidades fuera de su estado final."""
    db = next(get_db())
    try:
        # 1. CIERRE_RUTA rechaza si no está FINALIZADA
        fn_cierre = obtener_constructor_snapshot("CIERRE_RUTA")
        with pytest.raises(DatosFaltantesError) as exc_cierre:
            # Asignacion 1 está en estado Incompleta o similar si no está Finalizada, o probar con entidad fuera de estado
            row_no_fin = db.execute(text('SELECT "IdAsignacionRuta", "Estado" FROM public."AsignacionRuta" WHERE "Estado" != \'Finalizada\' LIMIT 1')).mappings().first()
            if row_no_fin:
                fn_cierre(db, {"id_asignacion": row_no_fin["IdAsignacionRuta"]})
                pytest.fail("Debió rechazar ruta no finalizada")
            else:
                pass

        # 2. SALIDA_CARGA rechaza si no está APROBADA
        fn_salida = obtener_constructor_snapshot("SALIDA_CARGA")
        row_sc_no_aprob = db.execute(text('SELECT "id_solicitud", "estado" FROM public.solicitud_carga_camion WHERE "estado" != \'APROBADA\' AND "estado" != \'APROBADO\' LIMIT 1')).mappings().first()
        if row_sc_no_aprob:
            with pytest.raises(DatosFaltantesError) as exc_sc:
                fn_salida(db, {"id_solicitud": row_sc_no_aprob["id_solicitud"]})
            assert "Solo se puede emitir acta de salida sobre solicitudes en estado APROBADA" in str(exc_sc.value)

        # 3. ARQUEO_CAJA rechaza si la caja está abierta
        fn_arqueo = obtener_constructor_snapshot("ARQUEO_CAJA")
        row_caja_abierta = db.execute(text('SELECT "IdAperturaCierreCaja" FROM public."AperturaCierreCaja" WHERE "FechaCierre" IS NULL OR "IdEstadoAperturaCaja" = 1 LIMIT 1')).mappings().first()
        if row_caja_abierta:
            with pytest.raises(DatosFaltantesError) as exc_arq:
                fn_arqueo(db, {"id_apertura": row_caja_abierta["IdAperturaCierreCaja"]})
            assert "Solo se puede emitir acta de arqueo sobre cajas en estado CERRADA" in str(exc_arq.value)
    finally:
        db.rollback()
        db.close()
