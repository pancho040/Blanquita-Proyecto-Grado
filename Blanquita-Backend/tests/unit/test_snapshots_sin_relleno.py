import json
import pytest
from decimal import Decimal
from sqlalchemy import text
from app.Config.supabase import get_db
from app.Reportes.Snapshots.GeneradorSnapshot import (
    TEXTOS_PROHIBIDOS,
    obtener_constructor_snapshot,
    MAPA_SNAPSHOTS
)


@pytest.fixture
def db_session():
    db = next(get_db())
    try:
        yield db
    finally:
        db.rollback()
        db.close()


def buscar_texto_prohibido_en_objeto(obj, textos_prohibidos):
    """Recorre recursivamente un objeto JSON y retorna cualquier coincidencia de texto prohibido."""
    hallazgos = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            hallazgos.extend(buscar_texto_prohibido_en_objeto(k, textos_prohibidos))
            hallazgos.extend(buscar_texto_prohibido_en_objeto(v, textos_prohibidos))
    elif isinstance(obj, list):
        for item in obj:
            hallazgos.extend(buscar_texto_prohibido_en_objeto(item, textos_prohibidos))
    elif isinstance(obj, str):
        for prohibido in textos_prohibidos:
            if prohibido.lower() in obj.lower():
                hallazgos.append(f"Texto prohibido '{prohibido}' encontrado en: '{obj}'")
    return hallazgos


def test_ningun_texto_prohibido_en_snapshots_activos(db_session):
    """Verifica que ningún snapshot activo contenga cadenas de relleno de la lista negra."""
    db = db_session

    params_por_tipo = {
        "VENTA_ENTREGA": {"id_nota_venta": 421},
        "SALIDA_CARGA": {"id_solicitud": 35},
        "COBRO": {"id_abono": 457},
        "CIERRE_RUTA": {"id_asignacion": 368},
        "SOLICITUD_DESPACHO": {"id_solicitud": 35},
        "FLUJO_CAJA": {"fecha_inicio": "2026-10-10", "fecha_fin": "2026-11-10", "id_sucursal": 1},
        "CAJA_CHICA": {"id_solicitud": 102},
        "PAGO_TESORERIA": {"id_pago": 352},
        "ARQUEO_CAJA": {"id_caja": 1},
        "CONCILIACION_BANCARIA": {"id_banco": 5},
        "CXC": {"id_sucursal": 1},
        "CxC": {"id_sucursal": 1},
        "CXP": {},
        "CxP": {},
        "PLANILLA": {"id_planilla": 2},
        "REPORTE_RRHH": {"id_sucursal": 1, "fecha_inicio": "2026-10-01", "fecha_fin": "2026-11-20"}
    }

    tipos_activos = db.execute(text('SELECT "TipoReporte" FROM public."ReporteTipo" WHERE "Activo" = true;')).scalars().all()
    assert len(tipos_activos) > 0, "Debe haber tipos de reporte activos en la BD"

    for tipo in tipos_activos:
        fn_constructor = obtener_constructor_snapshot(tipo)
        assert fn_constructor is not None, f"El tipo activo {tipo} debe tener constructor registrado"

        params = params_por_tipo.get(tipo, {})
        snapshot = fn_constructor(db, params)
        assert isinstance(snapshot, dict), f"Snapshot de {tipo} debe ser un diccionario"

        hallazgos = buscar_texto_prohibido_en_objeto(snapshot, TEXTOS_PROHIBIDOS)
        assert len(hallazgos) == 0, f"Se encontraron textos de relleno prohibidos en {tipo}: {hallazgos}"


def test_rechazo_cuando_dato_no_existe_en_bd(db_session):
    """Verifica que si la entidad no existe en BD, el snapshot rechace con ValueError claro."""
    db = db_session

    try:
        with pytest.raises(ValueError, match="No se encontró"):
            obtener_constructor_snapshot("PLANILLA")(db, {"id_planilla": 9999999})
    finally:
        db.rollback()

    try:
        with pytest.raises(ValueError, match="No se encontró"):
            obtener_constructor_snapshot("SALIDA_CARGA")(db, {"id_solicitud": 9999999})
    finally:
        db.rollback()

    try:
        with pytest.raises(ValueError, match="No se encontró"):
            obtener_constructor_snapshot("COBRO")(db, {"id_abono": 9999999})
    finally:
        db.rollback()

    try:
        with pytest.raises(ValueError, match="No se encontró"):
            obtener_constructor_snapshot("PAGO_TESORERIA")(db, {"id_pago": 9999999})
    finally:
        db.rollback()

    try:
        with pytest.raises(ValueError, match="No se encontró"):
            obtener_constructor_snapshot("CONCILIACION_BANCARIA")(db, {"id_banco": 9999999})
    finally:
        db.rollback()


def test_coincidencia_exacta_sql_planilla(db_session):
    """Demuestra que los montos del snapshot PLANILLA coinciden exactamente con la BD."""
    db = db_session
    id_plan = 2

    q_sql = text("""
        SELECT "TotalSueldoBruto", "TotalDeducciones", "TotalLiquido"
        FROM public."Planilla"
        WHERE "IdPlanilla" = :id;
    """)
    fila_bd = db.execute(q_sql, {"id": id_plan}).mappings().first()
    assert fila_bd is not None

    snap = obtener_constructor_snapshot("PLANILLA")(db, {"id_planilla": id_plan})
    resumen = snap["resumen"]

    total_ganado_snap = float(resumen["Total Ganado"].replace("Bs.", "").strip())
    total_descuentos_snap = float(resumen["Total Descuentos Ley (AFP/Caja)"].replace("Bs.", "").strip())
    liquido_pagable_snap = float(resumen["Líquido Pagable"].replace("Bs.", "").strip())

    assert total_ganado_snap == float(fila_bd["TotalSueldoBruto"])
    assert total_descuentos_snap == float(fila_bd["TotalDeducciones"])
    assert liquido_pagable_snap == float(fila_bd["TotalLiquido"])


def test_coincidencia_exacta_sql_flujo_caja(db_session):
    """Demuestra que los montos del snapshot FLUJO_CAJA coinciden exactamente con la BD."""
    db = db_session
    fecha_ini = "2026-10-10"
    fecha_fin = "2026-11-10"

    q_sql = text("""
        SELECT c."TipoMovimiento", SUM(m."Monto") as total
        FROM public."MovimientoCaja" m
        JOIN public."CategoriaMovimientoCaja" c ON m."IdCategoriaMovimientoCaja" = c."IdCategoriaMovimientoCaja"
        WHERE m."Anulado" = false
          AND DATE(m."FechaMovimiento") >= :f_ini
          AND DATE(m."FechaMovimiento") <= :f_fin
        GROUP BY c."TipoMovimiento";
    """)
    filas_bd = db.execute(q_sql, {"f_ini": fecha_ini, "f_fin": fecha_fin}).mappings().all()

    ingresos_sql = Decimal("0.00")
    egresos_sql = Decimal("0.00")
    for f in filas_bd:
        if f["TipoMovimiento"] == "Ingreso":
            ingresos_sql = Decimal(str(f["total"]))
        elif f["TipoMovimiento"] == "Egreso":
            egresos_sql = Decimal(str(f["total"]))
    neto_sql = ingresos_sql - egresos_sql

    snap = obtener_constructor_snapshot("FLUJO_CAJA")(db, {
        "fecha_inicio": fecha_ini,
        "fecha_fin": fecha_fin
    })
    resumen = snap["resumen"]

    ingresos_snap = Decimal(resumen["Total Ingresos"].replace("Bs.", "").strip())
    egresos_snap = Decimal(resumen["Total Egresos"].replace("Bs.", "").strip())
    neto_snap = Decimal(resumen["Flujo Neto del Periodo"].replace("Bs.", "").strip())

    assert ingresos_snap == ingresos_sql
    assert egresos_snap == egresos_sql
    assert neto_snap == neto_sql
