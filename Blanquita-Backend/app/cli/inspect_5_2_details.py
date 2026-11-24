from sqlalchemy import text
from app.Config.supabase import SessionLocal

db = SessionLocal()

# 1. Check PinFirma
pfu = db.execute(text("""
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name ILIKE '%PinFirma%';
""")).fetchall()
print('Tablas PinFirma:', pfu)

# 2. Check fn_trg_exigir_version_hash_v3
src = db.execute(text("""
    SELECT pg_get_functiondef(p.oid)
    FROM pg_proc p
    WHERE proname = 'fn_trg_exigir_version_hash_v3';
""")).scalar()
print('fn_trg_exigir_version_hash_v3 definition:\n', src)

# 3. Check FirmaReporteAuditoria rows
filas = db.execute(text("""
    SELECT count(*), "TipoEvento", count("Ip"), count("HuellaCertificado"), count("TextoConsentimiento"), count("VersionConsentimiento"), count("IdFirmaUsuario")
    FROM public."FirmaReporteAuditoria"
    GROUP BY "TipoEvento";
""")).fetchall()
print('FirmaReporteAuditoria agrupada:\n', filas)

# 4. Check all rows in FirmaReporteAuditoria
all_audits = db.execute(text("""
    SELECT id, "TipoEvento", "TipoFirmante", "IdUsuario", "IdFirmaUsuario", "HuellaCertificado", "Ip", "UserAgent", "TextoConsentimiento", "VersionConsentimiento"
    FROM public."FirmaReporteAuditoria";
""")).fetchall()
print(f'Total filas en FirmaReporteAuditoria: {len(all_audits)}')
for a in all_audits:
    print('  Audit:', a)

# 5. Check ReporteFirmable Sha256Contenido vs ReporteFirmableVersion v1
rep_check = db.execute(text("""
    SELECT rf.id, rf."Sha256Contenido", rfv."Sha256" as sha_v1
    FROM public."ReporteFirmable" rf
    LEFT JOIN public."ReporteFirmableVersion" rfv ON rfv."IdReporteFirmable" = rf.id AND rfv."Version" = 1;
""")).fetchall()
print(f'Reportes firmables ({len(rep_check)}):')
for r in rep_check:
    print('  ', r)
