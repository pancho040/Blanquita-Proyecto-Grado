"""
Perfilado detallado con cProfile de una firma incremental en PDF de 1 página.
Papelera Blanquita S.R.L. - Fase 8 Rendimiento (E1)
"""

import cProfile
import pstats
import io
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService
from app.Reportes.LayoutFirmas import SlotFirma
from app.cli.generar_certificado_interno import generar_certificado_interno
from PIL import Image


def generar_pdf_1_pagina() -> tuple[bytes, SlotFirma]:
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    c.drawString(100, 750, "Nota de Venta y Entrega - Papelera Blanquita S.R.L.")
    c.drawString(100, 720, "Documento de muestra para perfilado de rendimiento cProfile.")
    for y in range(650, 200, -30):
        c.drawString(100, y, "Producto: Bobina Kraft 120g - Cantidad: 5 unidades - Importe: 2500 Bs")
    c.showPage()
    c.save()
    pdf_base = buf.getvalue()
    slot = SlotFirma(clave="CHOFER", orden=1, etiqueta="Entregado por Chofer", pagina=1, x=100, y=80, ancho=180, alto=60)
    pdf_con_campos = PdfFirmaService.preparar_campos(pdf_base, [slot])
    return pdf_con_campos, slot


def main():
    cert_data = generar_certificado_interno(".temp/certs_perf")
    cert_service = CertificadoService(
        p12_b64=cert_data["p12_b64"],
        password=cert_data["password"],
        environment="development"
    )

    pdf_bytes, slot = generar_pdf_1_pagina()

    img_buf = io.BytesIO()
    img = Image.new("RGBA", (140, 50), (255, 255, 255, 0))
    img.save(img_buf, format="PNG")
    img_bytes = img_buf.getvalue()

    datos = {
        "nombre": "Carlos Mamani",
        "ci": "4892011 LP",
        "rol": "Agente de Reparto",
        "tipo_firmante": "USUARIO",
        "codigo_verificacion": "PERFILADO-E1-MUESTRA"
    }

    # Pre-calentamiento
    PdfFirmaService.firmar_incremental(pdf_bytes, slot, img_bytes, datos, cert_service)

    # Perfilado con cProfile
    profiler = cProfile.Profile()
    profiler.enable()

    for _ in range(5):
        PdfFirmaService.firmar_incremental(pdf_bytes, slot, img_bytes, datos, cert_service)

    profiler.disable()

    print("=" * 80)
    print("TOP 15 FUNCIONES POR TIEMPO ACUMULADO (cumtime) EN FIRMA INCREMENTAL")
    print("=" * 80)
    stats = pstats.Stats(profiler)
    stats.strip_dirs()
    stats.sort_stats("cumulative")
    stats.print_stats(15)


if __name__ == "__main__":
    main()
