import sys
import os
from pathlib import Path
from dotenv import load_dotenv
from sqlalchemy import create_engine, text

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

eng = create_engine(os.getenv("DATABASE_URL_ADMIN"))
with eng.connect() as conn:
    sql_tipos = text('SELECT * FROM public."ReporteTipo" ORDER BY "TipoReporte";')
    tipos = conn.execute(sql_tipos).mappings().fetchall()
    print("=== REPORTE TIPO ===")
    for t in tipos:
        print(dict(t))

    cols = conn.execute(text("""
        SELECT column_name, data_type FROM information_schema.columns 
        WHERE table_name = 'ReporteTipoFirmante' ORDER BY ordinal_position;
    """)).fetchall()
    print("=== COLUMNAS ReporteTipoFirmante ===")
    for c in cols:
        print(f"{c[0]}: {c[1]}")

    sql_slots = text('SELECT * FROM public."ReporteTipoFirmante" ORDER BY "TipoReporte", "GrupoOrden";')
    slots = conn.execute(sql_slots).mappings().fetchall()
    print("=== SLOTS POR TIPO ===")
    for s in slots:
        print(dict(s))
