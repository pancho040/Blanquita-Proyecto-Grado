from app.Config.supabase import get_db
from sqlalchemy import text

db = next(get_db())

consultas = {
    "NotaVenta": 'SELECT "IdNotaVenta" FROM public."NotaVenta" ORDER BY "IdNotaVenta" DESC LIMIT 1',
    "SolicitudCarga": 'SELECT "id_solicitud" FROM public.solicitud_carga_camion ORDER BY "id_solicitud" DESC LIMIT 1',
    "Abono": 'SELECT "IdAbonoCuentaCobrar" FROM public."AbonoCuentaCobrar" ORDER BY "IdAbonoCuentaCobrar" DESC LIMIT 1',
    "AsignacionRuta": 'SELECT "IdAsignacionRuta" FROM public."AsignacionRuta" ORDER BY "IdAsignacionRuta" DESC LIMIT 1',
    "PlanillaAprobada": 'SELECT "IdPlanilla" FROM public."Planilla" WHERE "Aprobada" = true ORDER BY "IdPlanilla" DESC LIMIT 1',
    "PlanillaConDetalle": 'SELECT "IdPlanilla" FROM public."DetallePlanilla" LIMIT 1',
    "FlujoCajaFechas": 'SELECT MIN(DATE("FechaMovimiento")) as inicio, MAX(DATE("FechaMovimiento")) as fin FROM public."MovimientoCaja"',
    "CajaChica": 'SELECT "IdSolicitudCajaChica" FROM public."SolicitudCajaChica" ORDER BY "IdSolicitudCajaChica" DESC LIMIT 1',
    "PagoTesoreria": 'SELECT "IdMovimientoCaja" FROM public."MovimientoCaja" ORDER BY "IdMovimientoCaja" DESC LIMIT 1',
    "AperturaCaja": 'SELECT "IdAperturaCierreCaja" FROM public."AperturaCierreCaja" ORDER BY "IdAperturaCierreCaja" DESC LIMIT 1',
    "CuentaBancaria": 'SELECT "IdCuentaBancaria" FROM public."CuentaBancariaEmpresa" ORDER BY "IdCuentaBancaria" DESC LIMIT 1',
    "CuentaPagar": 'SELECT "IdCuentaPagar" FROM public."CuentaPagarProveedor" ORDER BY "IdCuentaPagar" DESC LIMIT 1',
}

print("=== IDS REALES ENCONTRADOS ===")
for k, q in consultas.items():
    try:
        r = db.execute(text(q)).mappings().first()
        print(f"{k:<20}: {dict(r) if r else 'VACÍO'}")
    except Exception as e:
        db.rollback()
        print(f"{k:<20}: ERROR: {e}")
