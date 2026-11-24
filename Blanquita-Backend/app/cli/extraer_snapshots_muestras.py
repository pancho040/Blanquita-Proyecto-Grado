import os
import sys
import json
from pathlib import Path

backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, backend_dir)

from app.Config.supabase import SessionLocal
from app.Reportes.Registro import REGISTRO_REPORTES
from app.Reportes.Snapshots.GeneradorSnapshot import obtener_constructor_snapshot

MUETRAS_DIR = Path(".temp/muestras")

params_base = {
    "id_nota_venta": 1,
    "id_asignacion": 1,
    "id_pedido": 1,
    "id_solicitud": 1,
    "id_caja": 1,
    "id_abono": 1,
    "id_cxc": 1,
    "id_sucursal": 1,
    "fecha": "2026-01-15",
    "fecha_inicio": "2026-01-01",
    "fecha_fin": "2026-01-31",
    "fecha_corte": "2026-01-31",
    "fecha_cierre": "2026-01-15",
    "periodo": "Enero 2026",
    "gestion": 2026,
    "mes": 1,
    "anio": 2026,
    "monto": 1500.0,
    "metodo_pago": "EFECTIVO",
    "cliente": "Papelera Blanquita Cliente Muestra",
    "chofer": "Repartidor de Prueba",
    "supervisor": "Supervisor de Almacén",
    "contador": "Contador General",
    "gerente": "Gerente General"
}

def main():
    db = SessionLocal()
    try:
        archivos = sorted(list(MUETRAS_DIR.glob("*.pdf")))
        print(f"Total PDFs encontrados en .temp/muestras: {len(archivos)}\n")
        for arc in archivos:
            tipo = arc.stem
            tam = arc.stat().st_size
            fn_snap = obtener_constructor_snapshot(tipo)
            snap_data = fn_snap(db, params_base) if fn_snap else {"error": "Sin constructor de snapshot registrado"}
            print(f"==================================================")
            print(f"ARCHIVO: {arc.name} ({tam:,} bytes)")
            print(f"TIPO REPORTE: {tipo}")
            print(f"DATOS SNAPSHOT (ParametrosJson / Snapshot):")
            print(json.dumps(snap_data, indent=2, ensure_ascii=False))
            print()
    finally:
        db.close()

if __name__ == "__main__":
    main()
