"""Inventario de datos de muestras de los 14 tipos de reporte y tamaño mayor de snapshot."""
import os
import sys
import json
from pathlib import Path
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")

db_url = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")
if not db_url:
    print("ERROR: No se encontró DATABASE_URL_ADMIN en .env")
    sys.exit(1)

engine = create_engine(db_url)

with engine.connect() as conn:
    # 1. Mayor snapshot en ReporteFirmable (ParametrosJson o SlotsSnapshot)
    sql_max_rf = text("""
        SELECT 
            "id",
            "TipoReporte",
            pg_column_size("ParametrosJson") as bytes_params,
            pg_column_size("SlotsSnapshot") as bytes_slots,
            length("ParametrosJson"::text) as chars_params,
            length("SlotsSnapshot"::text) as chars_slots
        FROM public."ReporteFirmable"
        ORDER BY pg_column_size("ParametrosJson") DESC NULLS LAST
        LIMIT 5;
    """)
    rows_rf = conn.execute(sql_max_rf).fetchall()

    print("=== TOP MAYORES SNAPSHOTS EN ReporteFirmable ===")
    for r in rows_rf:
        print(f"ID: {r[0]} | Tipo: {r[1]} | Params: {r[2]} bytes ({r[4]} chars) | Slots: {r[3]} bytes ({r[5]} chars)")

    # 2. Mayor snapshot en ReporteFirmableVersion (MetadataFirma o similar)
    cols_ver = [c[0] for c in conn.execute(text("""
        SELECT column_name FROM information_schema.columns WHERE table_name = 'ReporteFirmableVersion';
    """)).fetchall()]
    
    col_ver = '"Version"' if 'Version' in cols_ver else ('"NumeroVersion"' if 'NumeroVersion' in cols_ver else 'id')
    col_tam = '"TamanoBytes"' if 'TamanoBytes' in cols_ver else ('"SizeBytes"' if 'SizeBytes' in cols_ver else 'NULL')

    sql_max_ver = text(f"""
        SELECT 
            id,
            "IdReporteFirmable",
            {col_ver},
            {col_tam}
        FROM public."ReporteFirmableVersion"
        ORDER BY id DESC
        LIMIT 5;
    """)
    rows_ver = conn.execute(sql_max_ver).fetchall()

    print("\n=== TOP MAYORES VERSIONES / ARCHIVOS PDF ===")
    for r in rows_ver:
        print(f"Version ID: {r[0]} | Reporte ID: {r[1]} | Ver: {r[2]} | Tam: {r[3]}")

    # 3. Muestras generadas en storage o registradas en BD por tipo de reporte
    sql_tipos_docs = text("""
        SELECT 
            "TipoReporte",
            COUNT(*) as total_docs,
            MAX(pg_column_size("ParametrosJson")) as max_params_bytes,
            AVG(pg_column_size("ParametrosJson"))::int as avg_params_bytes
        FROM public."ReporteFirmable"
        GROUP BY "TipoReporte"
        ORDER BY "TipoReporte";
    """)
    rows_td = conn.execute(sql_tipos_docs).fetchall()

    print("\n=== INVENTARIO DE REPORTES POR TIPO EN BD ===")
    print(f"{'TipoReporte':<30} | {'Total Docs':<10} | {'Max Params Bytes':<16} | {'Avg Params Bytes':<16}")
    print("-" * 78)
    for r in rows_td:
        print(f"{r[0]:<30} | {r[1]:<10} | {r[2] or 0:<16} | {r[3] or 0:<16}")
