import os
import re
import psycopg2
from dotenv import load_dotenv

load_dotenv('Blanquita-Backend/.env')
db_url = os.getenv('DATABASE_URL')
conn = psycopg2.connect(db_url)
cur = conn.cursor()

print("--- 1. Alembic version ---")
cur.execute("SELECT version_num FROM alembic_version")
print("Alembic version:", cur.fetchall())

print("\n--- 2. AuditLog columns ---")
cur.execute("""
    SELECT column_name, data_type, is_nullable, column_default 
    FROM information_schema.columns 
    WHERE table_name = 'AuditLog'
    ORDER BY ordinal_position
""")
for row in cur.fetchall():
    print(" ", row)

print("\n--- 3. AuditLog triggers/rules ---")
cur.execute("""
    SELECT trigger_name, event_manipulation, action_statement
    FROM information_schema.triggers
    WHERE event_object_table = 'AuditLog'
""")
print("Triggers:", cur.fetchall())

print("\n--- 4. FirmaReporteAuditoria columns & defaults ---")
cur.execute("""
    SELECT column_name, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'FirmaReporteAuditoria'
      AND column_name IN ('MetodoAuth', 'Aal', 'NivelAutenticacion', 'TipoFirmante')
""")
print("FirmaReporteAuditoria defaults:", cur.fetchall())

print("\n--- 5. ReporteFirmable.IdSucursal default ---")
cur.execute("""
    SELECT column_name, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'ReporteFirmable' AND column_name = 'IdSucursal'
""")
print("ReporteFirmable.IdSucursal:", cur.fetchall())

print("\n--- 6. FirmaTicket.TipoTicket default & ClaveSlot nullable ---")
cur.execute("""
    SELECT column_name, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_name = 'FirmaTicket' AND column_name IN ('TipoTicket', 'ClaveSlot')
""")
print("FirmaTicket:", cur.fetchall())

print("\n--- 7. TokenHash indexes on FirmaTicket ---")
cur.execute("""
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE tablename = 'FirmaTicket' AND indexdef LIKE '%TokenHash%'
""")
print("TokenHash indexes:", cur.fetchall())

print("\n--- 8. Existing MetodoAuth / Aal values in FirmaReporteAuditoria ---")
cur.execute("""
    SELECT "NivelAutenticacion", "MetodoAuth", "Aal", "TipoFirmante", "TipoEvento", count(*)
    FROM "FirmaReporteAuditoria"
    GROUP BY "NivelAutenticacion", "MetodoAuth", "Aal", "TipoFirmante", "TipoEvento"
""")
print("Existing rows:", cur.fetchall())

print("\n--- 9. Roles table inspection ---")
cur.execute("""
    SELECT column_name FROM information_schema.columns WHERE table_name = 'Usuario'
""")
usuario_cols = [c[0] for c in cur.fetchall()]
print("Usuario columns:", usuario_cols)

activo_col = '"Activo"' if 'Activo' in usuario_cols else ('"Estado"' if 'Estado' in usuario_cols else 'NULL')
cur.execute(f"""
    SELECT r."IdRol", r."NombreRol", count(u."IdUsuario") as total_usuarios,
           count(CASE WHEN {activo_col} = TRUE OR {activo_col} = 'ACTIVO' THEN 1 END) as activos
    FROM "Rol" r
    LEFT JOIN "Usuario" u ON u."IdRol" = r."IdRol"
    GROUP BY r."IdRol", r."NombreRol"
    ORDER BY r."IdRol"
""")
for r in cur.fetchall():
    print(" ", r)

print("\n--- 10. Admin role vs IsAdmin ---")
cur.execute("""
    SELECT "IdUsuario", "PrimerNombre", "ApellidoPaterno", "IdRol", "IsAdmin", "IdEstadoUsuario"
    FROM "Usuario"
    WHERE "IsAdmin" = TRUE OR "IdRol" = 1
""")
for u in cur.fetchall():
    print(" ", u)

print("\n--- 13. Constraints dump ---")
tables = ['FirmaReporteAuditoria', 'ReporteFirmable', 'ReporteFirmableVersion', 'PermisoFirmaUsuario', 'FirmaTicket', 'AuditLog']
for t in tables:
    print(f'=== Constraints on {t} ===')
    cur.execute(f'''
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_namespace n ON n.oid = c.connamespace
        WHERE conrelid = 'public."{t}"'::regclass
    ''')
    for row in cur.fetchall():
        print(' ', row[0], ':', row[1])

conn.close()
