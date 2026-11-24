import os
import psycopg2
from dotenv import load_dotenv

load_dotenv()

DB_URL = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")

tables = [
    "FirmaReporteAuditoria",
    "ReporteFirmable",
    "ReporteFirmableVersion",
    "PermisoFirmaUsuario",
    "ReporteTipo",
    "ReporteTipoFirmante",
    "AuditLog",
    "StepUpIntento",
    "FirmaTicket",
    "FirmaPinChofer",
    "FirmaUsuario",
]

def dump_table_details():
    conn = psycopg2.connect(DB_URL)
    cur = conn.cursor()

    for table in tables:
        print(f"\n========================================================")
        print(f"TABLA: {table}")
        print(f"========================================================")

        # 1. Columnas, tipos, nullability, defaults
        cur.execute("""
            SELECT 
                column_name, 
                data_type, 
                is_nullable, 
                column_default
            FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = %s
            ORDER BY ordinal_position;
        """, (table,))
        cols = cur.fetchall()
        print("\n--- COLUMNAS ---")
        for col in cols:
            print(f"  {col[0]:<30} | {col[1]:<20} | Nullable: {col[2]:<3} | Default: {col[3]}")

        # 2. Constraints
        cur.execute("""
            SELECT 
                conname, 
                contype, 
                pg_get_constraintdef(oid)
            FROM pg_constraint
            WHERE conrelid = %s::regclass
            ORDER BY contype, conname;
        """, (f'public."{table}"',))
        constrs = cur.fetchall()
        print("\n--- CONSTRAINTS ---")
        for c in constrs:
            tipo = {'p': 'PRIMARY KEY', 'u': 'UNIQUE', 'c': 'CHECK', 'f': 'FOREIGN KEY'}.get(c[1], c[1])
            print(f"  [{tipo}] {c[0]}: {c[2]}")

        # 3. Triggers
        cur.execute("""
            SELECT 
                tgname, 
                pg_get_triggerdef(oid)
            FROM pg_trigger
            WHERE tgrelid = %s::regclass AND NOT tgisinternal
            ORDER BY tgname;
        """, (f'public."{table}"',))
        trigs = cur.fetchall()
        print("\n--- TRIGGERS ---")
        if not trigs:
            print("  (Ninguno)")
        for t in trigs:
            print(f"  {t[0]}: {t[1]}")

        # 4. Indices
        cur.execute("""
            SELECT 
                indexname, 
                indexdef
            FROM pg_indexes
            WHERE schemaname = 'public' AND tablename = %s
            ORDER BY indexname;
        """, (table,))
        idxs = cur.fetchall()
        print("\n--- ÍNDICES ---")
        for idx in idxs:
            print(f"  {idx[0]}: {idx[1]}")

    cur.close()
    conn.close()

if __name__ == "__main__":
    dump_table_details()
