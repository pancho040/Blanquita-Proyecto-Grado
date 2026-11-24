from dotenv import load_dotenv; load_dotenv()
from sqlalchemy import text
from app.Config.supabase import get_db

db = next(get_db())
rows = db.execute(text('''
    SELECT t."TipoReporte", t."Activo", f."ClaveSlot", f."GrupoOrden", f."IdRolesPermitidos", f."NivelAutenticacion", f."RequierePermisoExplicito"
    FROM public."ReporteTipo" t
    LEFT JOIN public."ReporteTipoFirmante" f ON t."TipoReporte" = f."TipoReporte"
    ORDER BY t."TipoReporte", f."GrupoOrden", f."ClaveSlot";
''')).mappings().all()

print(f"Total registros: {len(rows)}")
for r in rows:
    slot = r["ClaveSlot"] or "SIN_SLOT"
    print(f"{r['TipoReporte']:<24} | Activo={str(r['Activo']):<5} | {slot:<22} | G={r['GrupoOrden']} | Roles={r['IdRolesPermitidos']} | Nivel={r['NivelAutenticacion']} | PermisoExp={r['RequierePermisoExplicito']}")
