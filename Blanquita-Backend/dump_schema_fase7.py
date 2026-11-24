import os
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

load_dotenv()
db_url = os.getenv("DATABASE_URL")
engine = create_engine(db_url)

tablas = [
    "ReporteTipo",
    "ReporteTipoFirmante",
    "ReporteFirmable",
    "ReporteFirmableVersion",
    "FirmaReporteAuditoria",
    "FirmaTicket",
    "FirmaPinChofer",
    "StepUpIntento",
    "PermisoFirmaUsuario"
]

with engine.connect() as conn:
    for tabla in tablas:
        print(f"\n========================================================")
        print(f"TABLA: public.{tabla}")
        print(f"========================================================")
        
        # 1. Columnas
        print("--- COLUMNAS ---")
        cols = conn.execute(text("""
            SELECT column_name, data_type, is_nullable, column_default
            FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = :t
            ORDER BY ordinal_position;
        """), {"t": tabla}).fetchall()
        for c in cols:
            print(f"  {c[0]}: {c[1]} | Nullable: {c[2]} | Default: {c[3]}")
            
        # 2. Constraints
        print("--- CONSTRAINTS ---")
        cons = conn.execute(text("""
            SELECT conname, pg_get_constraintdef(c.oid) as def
            FROM pg_constraint c
            JOIN pg_namespace n ON n.oid = c.connamespace
            JOIN pg_class cl ON cl.oid = c.conrelid
            WHERE n.nspname = 'public' AND cl.relname = :t;
        """), {"t": tabla}).fetchall()
        for con in cons:
            print(f"  {con[0]}: {con[1]}")
            
        # 3. Indices
        print("--- ÍNDICES ---")
        idxs = conn.execute(text("""
            SELECT indexname, indexdef
            FROM pg_indexes
            WHERE schemaname = 'public' AND tablename = :t;
        """), {"t": tabla}).fetchall()
        for idx in idxs:
            print(f"  {idx[0]}: {idx[1]}")
            
        # 4. Triggers
        print("--- TRIGGERS ---")
        trgs = conn.execute(text("""
            SELECT tgname, pg_get_triggerdef(t.oid)
            FROM pg_trigger t
            JOIN pg_class cl ON cl.oid = t.tgrelid
            JOIN pg_namespace n ON n.oid = cl.relnamespace
            WHERE n.nspname = 'public' AND cl.relname = :t AND NOT t.tgisinternal;
        """), {"t": tabla}).fetchall()
        for trg in trgs:
            print(f"  {trg[0]}: {trg[1]}")
