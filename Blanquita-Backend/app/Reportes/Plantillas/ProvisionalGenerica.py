"""Plantilla Provisional Genérica para Documentos Firmables.

Genera un documento PDF corporativo estándar con ReportLab y layout de firmas configurable:
- PlantillaVersion = "0.1.0-provisional"
- Pie de página institucional: "Formato provisional. Sistema ERP Papelera Blanquita."
- Renderiza metadatos, tabla de parámetros/resumen y detalle tabular proveniente del snapshot.
- Prepara los campos AcroForm de firma digital PAdES (pyHanko).
"""
import io
import logging
from typing import List, Dict, Any, Tuple
from decimal import Decimal
from datetime import datetime, timezone

from pyhanko.pdf_utils.reader import PdfFileReader
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

from app.Reportes.reporte import Reporte
from app.Reportes.LayoutFirmas import SlotFirma, layout_hoja_firmas, layout_pie_documento_corto
from app.Services.Firma.PdfFirmaService import PdfFirmaService

logger = logging.getLogger(__name__)

PLANTILLA_VERSION = "0.1.0-provisional"


class ProvisionalGenericaService:
    """Servicio de generación de PDF con formato provisional estándar."""

    PLANTILLA_VERSION = PLANTILLA_VERSION

    @classmethod
    def generar_pdf(
        cls,
        tipo_reporte: str,
        titulo: str,
        parametros: Dict[str, Any],
        snapshot: Dict[str, Any],
        codigo_verificacion: str,
        slots: List[SlotFirma],
        layout_tipo: str = "HOJA_FIRMAS",
    ) -> Tuple[bytes, List[SlotFirma]]:
        """Genera el PDF con encabezado formal, datos de snapshot y slots preparados."""
        rep = Reporte(
            titulo=f"Papelera Blanquita S.R.L. – {titulo}",
            subtitulo=f"Tipo: {tipo_reporte} | Versión de formato: {PLANTILLA_VERSION}",
            filtros={
                "Código de Verificación": codigo_verificacion,
                "Fecha de Emisión": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "Estado Formato": "Provisional (pendiente de maquetación definitiva)",
            },
            layout_tipo=layout_tipo,
        )

        rep.titulo_seccion("1. Resumen y Parámetros del Documento")

        # Construir tabla de metadatos/resumen desde snapshot o parámetros
        resumen_datos = snapshot.get("resumen") or {}
        filas_resumen = []
        if resumen_datos:
            for k, v in resumen_datos.items():
                filas_resumen.append({"clave": str(k).replace("_", " ").title(), "valor": str(v)})
        else:
            for k, v in parametros.items():
                filas_resumen.append({"clave": str(k).replace("_", " ").title(), "valor": str(v)})

        if not filas_resumen:
            filas_resumen = [{"clave": "Estado", "valor": "Documento emitido sin parámetros adicionales"}]

        cols_resumen = [
            ("Concepto / Parámetro", "clave"),
            ("Detalle Registrado", "valor"),
        ]
        rep.tabla(cols_resumen, filas_resumen)

        # Si el snapshot contiene tablas de ítems/registros
        tablas_snapshot = snapshot.get("tablas") or []
        for idx, t in enumerate(tablas_snapshot, 2):
            nom_tabla = t.get("nombre", f"Detalle de Operaciones #{idx-1}")
            rep.titulo_seccion(f"{idx}. {nom_tabla}")
            columnas_raw = t.get("columnas", [("Descripción", "descripcion"), ("Valor", "valor")])
            filas_raw = t.get("filas", [{"descripcion": "Sin registros específicos", "valor": "-"}])
            rep.tabla(columnas_raw, filas_raw)

        # Pie de página institucional y advertencia provisional
        rep.parrafo(
            "<b>Aviso de Trazabilidad:</b> Este documento cuenta con firma y sello electrónico interno. "
            "Su integridad y autenticidad pueden ser verificadas mediante el código QR impreso o ingresando "
            "al verificador oficial del sistema. Formato provisional."
        )

        # Adjuntar Hoja de Firmas o Pie de Firmas
        rep.con_firmas(
            layout_tipo=layout_tipo,
            slots=slots,
            codigo_verificacion=codigo_verificacion,
        )

        pdf_base = rep.a_pdf()

        # Determinar número total de páginas
        reader = PdfFileReader(io.BytesIO(pdf_base))
        total_paginas = int(reader.root["/Pages"]["/Count"])

        # Calibrar los slots para que apunten a la página correcta
        pag_firmas = total_paginas if layout_tipo in ("HOJA_FIRMAS", "HOJA_FINAL") else 1
        slots_calibrados: List[SlotFirma] = []
        for s in slots:
            slot_calibrado = SlotFirma(
                clave=s.clave,
                orden=s.orden,
                etiqueta=s.etiqueta,
                pagina=pag_firmas,
                x=s.x,
                y=s.y,
                ancho=s.ancho,
                alto=s.alto,
                obligatorio=s.obligatorio,
                roles_permitidos=s.roles_permitidos,
            )
            slots_calibrados.append(slot_calibrado)

        # Retornar el PDF base compilado con ReportLab y los slots calibrados
        # (DocumentosFirmablesRouter o el llamador se encarga de ejecutar PdfFirmaService.preparar_campos)
        return pdf_base, slots_calibrados
