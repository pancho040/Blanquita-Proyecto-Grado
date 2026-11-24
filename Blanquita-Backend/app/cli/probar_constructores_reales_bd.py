import json
from app.Config.supabase import get_db
from sqlalchemy import text
from app.Reportes.Snapshots.GeneradorSnapshot import MAPA_SNAPSHOTS, obtener_constructor_snapshot

db = next(get_db())

tipos = db.execute(text('SELECT * FROM public."ReporteTipo" ORDER BY 1')).mappings().all()

print("=== 14 TIPOS ACTIVOS EN ReporteTipo ===")
activos = [t for t in tipos if t.get("Activo")]
print(f"Total activos en BD: {len(activos)}")
for t in activos:
    print(f"- Tipo: {t.get('TipoReporte')}, Descripcion: {t.get('Descripcion')}")

# Buscar entidades reales de muestra en la base de datos para cada tipo
def obtener_primer_id(tabla, columna):
    try:
        r = db.execute(text(f'SELECT "{columna}" FROM public."{tabla}" ORDER BY 1 DESC LIMIT 1')).fetchone()
        return r[0] if r else 1
    except Exception as e:
        return 1

id_nv = obtener_primer_id("NotaVenta", "IdNotaVenta")
id_ab = obtener_primer_id("AbonoCuentaCobrar", "IdAbono")

id_sc = 1
try:
    r = db.execute(text('SELECT "id_solicitud" FROM public.solicitud_carga_camion LIMIT 1')).fetchone()
    if r:
        id_sc = r[0]
except Exception:
    pass

id_asig = obtener_primer_id("AsignacionRuta", "IdAsignacion")
id_plan = obtener_primer_id("Planilla", "IdPlanilla")

params_map = {
    "VENTA_ENTREGA": {"id_nota_venta": id_nv, "id_venta": id_nv},
    "SALIDA_CARGA": {"id_solicitud": id_sc, "id_solicitud_carga": id_sc},
    "COBRO": {"id_abono": id_ab},
    "CIERRE_RUTA": {"id_asignacion": id_asig},
    "SOLICITUD_DESPACHO": {"id_solicitud": id_sc},
    "FLUJO_CAJA": {"id_sucursal": 1, "fecha_inicio": "2026-11-01", "fecha_fin": "2026-11-23"},
    "CAJA_CHICA": {"id_sucursal": 1, "mes": 11, "anio": 2026},
    "PAGO_TESORERIA": {"id_pago": 1},
    "ARQUEO_CAJA": {"id_caja": 1, "id_sucursal": 1},
    "CONCILIACION_BANCARIA": {"id_banco": 1, "mes": 11, "anio": 2026},
    "CxC": {"id_sucursal": 1},
    "CxP": {"id_proveedor": 1},
    "PLANILLA": {"id_planilla": id_plan, "mes": 11, "anio": 2026},
    "REPORTE_RRHH": {"id_sucursal": 1, "fecha_inicio": "2026-11-01", "fecha_fin": "2026-11-23"},
}

print("\n" + "="*80)
print("EVALUACIÓN DE SNAPSHOTS CON CONSTRUCTORES REALES SOBRE BD DE DESARROLLO")
print("="*80)

for t in activos:
    tipo = t["TipoReporte"]
    fn = obtener_constructor_snapshot(tipo)
    if not fn:
        print(f"\n[!] {tipo}: NO TIENE CONSTRUCTOR EN MAPA_SNAPSHOTS")
        continue

    params = params_map.get(tipo, {})
    try:
        snap = fn(db, params)
        resumen = snap.get("resumen")
        if resumen is None:
            # Estructura directa especializada (p.ej. VENTA_ENTREGA)
            resumen = {k: v for k, v in snap.items() if k not in ("titulo", "tablas", "items")}

        tablas = snap.get("tablas", [])
        if not tablas and "items" in snap:
            tablas = [{"nombre": "Items", "filas": snap.get("items", [])}]

        num_filas = sum(len(tb.get("filas", [])) for tb in tablas)

        # Detectar campos fijos, nulos o en cero
        fijos_o_cero = []

        def analizar_valor(prefijo, v):
            if isinstance(v, dict):
                for sub_k, sub_v in v.items():
                    analizar_valor(f"{prefijo}.{sub_k}", sub_v)
                return
            s_val = str(v).strip()
            if s_val in ("0", "0.0", "0.00", "Bs. 0.00", "0%", "0.0 hrs", "0 casos", "N/A", "S/N", "None", ""):
                fijos_o_cero.append(f"{prefijo} = {v}")
            elif any(w in s_val.lower() for w in ["estándar", "asignado en ruta", "nómina completa", "pln-2026-11"]):
                fijos_o_cero.append(f"{prefijo} = '{v}' (hardcoded/fallback)")

        for k, v in resumen.items():
            analizar_valor(k, v)

        for tb in tablas:
            for f in tb.get("filas", []):
                for fk, fv in f.items():
                    s_fv = str(fv).strip()
                    if any(w in s_fv.lower() for w in ["estándar", "sin movimientos", "14500.00", "6200.00"]):
                        fijos_o_cero.append(f"tabla.{fk} = '{fv}' (hardcoded/fallback)")

        print(f"\n--- {tipo} ---")
        print(f"Título: {snap.get('titulo')}")
        print(f"Campos Resumen / Claves ({len(resumen)}): {list(resumen.keys())}")
        print(f"Muestra: {json.dumps(resumen, ensure_ascii=False)[:300]}...")
        print(f"Tablas/Colecciones: {len(tablas)}, Total Registros/Filas: {num_filas}")
        if fijos_o_cero:
            print(f"Campos fijos, en cero o fallback ({len(fijos_o_cero)}):")
            for fc in fijos_o_cero:
                print(f"   * {fc}")
        else:
            print("Campos fijos o en cero: Ninguno (todos con datos dinámicos)")

    except Exception as e:
        print(f"\n[ERROR] {tipo}: {e}")
