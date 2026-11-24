import io
from dotenv import load_dotenv
load_dotenv()

from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService
from app.Reportes.LayoutFirmas import SlotFirma
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter

buf = io.BytesIO()
c = canvas.Canvas(buf, pagesize=letter)
c.drawString(100, 700, 'Test 3 firmas')
c.save()

slots = [
    SlotFirma(clave='S1', orden=1, etiqueta='Slot 1', pagina=1, x=50, y=100, ancho=150, alto=50),
    SlotFirma(clave='S2', orden=2, etiqueta='Slot 2', pagina=1, x=220, y=100, ancho=150, alto=50),
    SlotFirma(clave='S3', orden=3, etiqueta='Slot 3', pagina=1, x=390, y=100, ancho=150, alto=50),
]
pdf_prep = PdfFirmaService.preparar_campos(buf.getvalue(), slots)
cert_s = CertificadoService.get_instance()

pdf_f1, _ = PdfFirmaService.firmar_incremental(pdf_prep, slots[0], None, {'nombre': 'F1'}, cert_s)
pdf_f2, _ = PdfFirmaService.firmar_incremental(pdf_f1, slots[1], None, {'nombre': 'F2'}, cert_s)
pdf_f3, _ = PdfFirmaService.firmar_incremental(pdf_f2, slots[2], None, {'nombre': 'F3'}, cert_s)

rep = PdfFirmaService.verificar_pdf(pdf_f3)
for i, r in enumerate(rep):
    print(f"Firma {i+1}: campo={r.get('campo')}, cobertura={r.get('cobertura')}, intacto={r.get('intacto')}")
