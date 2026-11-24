"""Script de consulta SQL para la matriz de firmantes por tipo de reporte (B1)."""
import os
import sys
from pathlib import Path
from sqlalchemy import create_engine, text
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")

db_url = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")
if not db_url:
    print("ERROR: No se encontró DATABASE_URL_ADMIN ni DATABASE_URL en .env")
    sys.exit(1)

engine = create_engine(db_url)

sql = text("""
SELECT 
    rt."TipoReporte",
    rt."Activo" AS "ReporteActivo",
    rtf."ClaveSlot",
    rtf."TipoFirmante",
    rtf."RolRequerido",
    rtf."OrdenFirma",
    rtf."Obligatorio",
    rtf."RequierePermisoExplicito"
FROM public."ReporteTipo" rt
LEFT JOIN public."ReporteTipoFirmante" rtf ON rt."TipoReporte" = rtf."TipoReporte"
ORDER BY rt."TipoReporte", rtf."OrdenFirma", rtf."ClaveSlot";
""")

sql = text("""
SELECT 
    rt."TipoReporte",
    rt."Activo" AS "ReporteActivo",
    rtf."ClaveSlot",
    rtf."Etiqueta",
    rtf."TipoFirmante",
    rtf."NivelAutenticacion",
    rtf."GrupoOrden",
    rtf."IdRolesPermitidos",
    rtf."RequiereAdmin",
    rtf."Obligatorio",
    rtf."Orden",
    rtf."RequierePermisoExplicito"
FROM public."ReporteTipo" rt
LEFT JOIN public."ReporteTipoFirmante" rtf ON rt."TipoReporte" = rtf."TipoReporte"
ORDER BY rt."TipoReporte", rtf."GrupoOrden", rtf."Orden", rtf."ClaveSlot";
""")

with engine.connect() as conn:
    rows = conn.execute(sql).fetchall()
    print(f"TOTAL FILAS REGISTRADAS EN LA MATRIZ: {len(rows)}")
    header = f"{'TipoReporte':<28} | {'Activo':<6} | {'ClaveSlot':<22} | {'Tipo':<8} | {'Nivel':<15} | {'Grp':<3} | {'Ord':<3} | {'Roles':<10} | {'Admin':<5} | {'Oblig':<5} | {'ReqPerm':<7}"
    print(header)
    print("=" * len(header))
    for r in rows:
        tipo_rep = r[0] or "N/A"
        activo = str(r[1])
        slot = r[2] or "N/A"
        etiqueta = r[3] or "N/A"
        tipo_fir = r[4] or "N/A"
        nivel = r[5] or "N/A"
        grp = str(r[6]) if r[6] is not None else "-"
        roles = str(r[7]) if r[7] is not None else "[]"
        req_admin = str(r[8]) if r[8] is not None else "-"
        oblig = str(r[9]) if r[9] is not None else "-"
        ord_n = str(r[10]) if r[10] is not None else "-"
        req_perm = str(r[11]) if r[11] is not None else "-"
        print(f"{tipo_rep:<28} | {activo:<6} | {slot:<22} | {tipo_fir:<8} | {nivel:<15} | {grp:<3} | {ord_n:<3} | {roles:<10} | {req_admin:<5} | {oblig:<5} | {req_perm:<7}")
