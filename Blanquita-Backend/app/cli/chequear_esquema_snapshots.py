from app.Config.supabase import get_db
from sqlalchemy import text

db = next(get_db())

tablas = [
    "Planilla", "DetallePlanilla", "PeriodoNomina",
    "MovimientoCaja", "CategoriaMovimientoCaja", "AperturaCierreCaja", "Caja", "ArqueoCajaDetalle",
    "SolicitudCajaChica", "DetalleGastoCajaChica",
    "CuentaBancaria", "CuentaPagar", "Proveedor",
    "NotaVenta", "DetalleNotaVenta", "AbonoCuentaCobrar", "Cliente",
    "solicitud_carga_camion", "detalle_solicitud_carga_camion",
    "AsignacionRuta", "RendicionRuta",
    "Empleado", "Asistencia", "Usuario"
]

print("=== VERIFICACIÓN DE TABLAS Y REGISTROS ===")
for t in tablas:
    try:
        cant = db.execute(text(f'SELECT count(*) FROM public."{t}"')).scalar()
        cols = db.execute(text(f"SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='{t}' LIMIT 5")).scalars().all()
        print(f"OK: {t:<28} | Filas: {cant:<6} | Cols: {cols}")
    except Exception as e:
        print(f"NO EXISTE O ERROR: {t:<20} | {e}")
