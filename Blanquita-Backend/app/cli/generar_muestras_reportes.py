"""Script CLI para generar muestras PDF de todos los tipos de reporte activos.

Fase 9.0 — ERP Papelera Blanquita.
Guarda los PDFs generados en `.temp/muestras/{tipo}.pdf`.
"""
import os
import sys
import uuid
import hashlib
from typing import Dict, Any
from dotenv import load_dotenv

backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, backend_dir)
load_dotenv(os.path.join(backend_dir, ".env"))

from sqlalchemy import text
from app.Config.supabase import SessionLocal
from app.Reportes.Registro import (
    REGISTRO_REPORTES,
    resolver_slots_dinamicos,
    construir_slots_geometria
)
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Auth.AlcanceSucursal import AlcanceUsuario


def generar_todas_las_muestras(directorio_salida: str = ".temp/muestras"):
    os.makedirs(directorio_salida, exist_ok=True)
    db = SessionLocal()
    alcance = AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    print(f"{'TIPO REPORTE':<26} | {'ESTADO':<8} | {'PÁGINAS/SLOTS':<14} | {'TAMAÑO':<10} | {'ARCHIVO'}")
    print("-" * 90)

    sql_activos = text('SELECT "TipoReporte", "Descripcion" FROM public."ReporteTipo" WHERE "Activo" = true ORDER BY "TipoReporte";')
    tipos_activos = db.execute(sql_activos).fetchall()

    exitos = 0
    fallos = 0

    for fila in tipos_activos:
        tipo = fila[0]
        desc = fila[1]
        conf = REGISTRO_REPORTES.get(tipo)
        if not conf:
            conf = next((v for k, v in REGISTRO_REPORTES.items() if k.upper() == tipo.upper()), None)

        if not conf:
            print(f"{tipo:<26} | SKIP     | Sin registro en REGISTRO_REPORTES")
            continue

        generador = conf.get("generador")
        if not generador:
            print(f"{tipo:<26} | FALLA    | Sin función generadora")
            fallos += 1
            continue

        codigo_verif = uuid.uuid4().hex[:16].upper()
        ruta_pdf = os.path.join(directorio_salida, f"{tipo}.pdf")

        try:
            # 1. Resolver slots dinámicos
            slots_db = resolver_slots_dinamicos(db, tipo)
            layout_tipo = conf.get("layout_tipo", "HOJA_FIRMAS")
            slots_geo = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)

            # 2. Parámetros de muestra
            params_muestra = {
                "id_nota_venta": 1,
                "id_asignacion": 1,
                "id_pedido": 1,
                "id_sucursal": 1,
                "fecha_inicio": "2026-01-01",
                "fecha_fin": "2026-01-31",
                "gestion": 2026,
                "mes": 1,
                "monto": 1500.0,
                "metodo_pago": "EFECTIVO",
                "cliente": "Papelera Blanquita Cliente Muestra",
                "chofer": "Repartidor de Prueba",
                "supervisor": "Supervisor de Almacén",
                "contador": "Contador General",
                "gerente": "Gerente General"
            }

            # 3. Generar PDF
            pdf_bytes, slots_calibrados = generador(
                db=db,
                parametros=params_muestra,
                alcance=alcance,
                codigo_verificacion=codigo_verif,
                slots=slots_geo
            )

            # 4. Preparar campos de firma pyHanko
            pdf_preparado = PdfFirmaService.preparar_campos(pdf_bytes, slots_calibrados)

            with open(ruta_pdf, "wb") as f_out:
                f_out.write(pdf_preparado)

            tam_kb = len(pdf_preparado) / 1024
            info_slots = f"{len(slots_calibrados)} slots"
            print(f"{tipo:<26} | OK       | {info_slots:<14} | {tam_kb:>7.1f} KB | {ruta_pdf}")
            exitos += 1

        except Exception as e:
            print(f"{tipo:<26} | FALLA    | Error: {str(e)[:40]}")
            fallos += 1

    db.close()
    print("-" * 90)
    print(f"Total generados con éxito: {exitos} | Fallos: {fallos}")
    return exitos, fallos


if __name__ == "__main__":
    exitos, fallos = generar_todas_las_muestras()
    if fallos > 0:
        sys.exit(1)
