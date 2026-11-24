import sys
from sqlalchemy import text
from app.Config.supabase import SessionLocal

db = SessionLocal()
tables = [
    'FirmaReporteAuditoria', 'ReporteFirmable', 'ReporteFirmableVersion', 'FirmaTicket',
    'FirmaPinChofer', 'StepUpIntento', 'PermisoFirmaUsuario', 'ReporteTipo', 'ReporteTipoFirmante'
]

for t in tables:
    print('='*70)
    print(f'TABLA: public."{t}"')
    print('='*70)
    # Columnas
    cols = db.execute(text('''
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = :t
        ORDER BY ordinal_position;
    '''), {'t': t}).fetchall()
    print('--- COLUMNAS ---')
    for c in cols:
        print(f'  {c[0]}: {c[1]} | Nullable: {c[2]} | Default: {c[3]}')
    
    # Constraints
    constrs = db.execute(text('''
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class cl ON cl.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = :t
        ORDER BY conname;
    '''), {'t': t}).fetchall()
    print('--- CONSTRAINTS ---')
    for c in constrs:
        print(f'  {c[0]}: {c[1]}')
        
    # Indices
    idxs = db.execute(text('''
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = :t
        ORDER BY indexname;
    '''), {'t': t}).fetchall()
    print('--- INDICES ---')
    for i in idxs:
        print(f'  {i[0]}: {i[1]}')

    # Triggers
    trgs = db.execute(text('''
        SELECT trigger_name, event_manipulation, action_timing, action_statement
        FROM information_schema.triggers
        WHERE event_object_schema = 'public' AND event_object_table = :t
        ORDER BY trigger_name;
    '''), {'t': t}).fetchall()
    print('--- TRIGGERS ---')
    for tr in trgs:
        print(f'  {tr[0]}: {tr[2]} {tr[1]} -> {tr[3]}')
    print()
