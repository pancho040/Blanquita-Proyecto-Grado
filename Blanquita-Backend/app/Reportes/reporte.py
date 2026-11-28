import io
from collections.abc import Callable
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.Constants.Branding import (
    BRAND_PRIMARY,
    BRAND_PRIMARY_DARK,
    BRAND_TINT_TOTAL,
    RAZON_SOCIAL,
    SLATE_200,
    SLATE_50,
    SLATE_600,
    SLATE_900,
)
from app.utils.dates import date_formatter
Columna = tuple[str, str | Callable]

RUTA_LOGO = Path(__file__).with_name("LogoBlanquita.webp")

_logo_cache: ImageReader | None = None
_logo_cargado = False


def _obtener_logo() -> ImageReader | None:
    """Carga el logo una sola vez. Si no existe o falla, el reporte sale sin él."""
    global _logo_cache, _logo_cargado
    if not _logo_cargado:
        _logo_cargado = True
        try:
            if RUTA_LOGO.exists():
                _logo_cache = ImageReader(str(RUTA_LOGO))
        except Exception:
            _logo_cache = None
    return _logo_cache


class Reporte:
    EMPRESA = RAZON_SOCIAL
    MARGEN = 2 * cm
    ALTO_ENCABEZADO = 2.6 * cm
    ALTO_LOGO = 1.5 * cm

    COLOR_PRIMARIO = colors.HexColor(BRAND_PRIMARY)
    COLOR_PRIMARIO_OSCURO = colors.HexColor(BRAND_PRIMARY_DARK)
    COLOR_FILA_ALTERNA = colors.HexColor(SLATE_50)
    COLOR_TOTAL = colors.HexColor(BRAND_TINT_TOTAL)
    COLOR_BORDE = colors.HexColor(SLATE_200)
    COLOR_TEXTO = colors.HexColor(SLATE_900)
    COLOR_MUTED = colors.HexColor(SLATE_600)

    def __init__(
        self,
        titulo: str,
        subtitulo: str | None = None,
        filtros: dict[str, str] | None = None,
        generado_en: datetime | None = None,
        tamanio_hoja=letter,
        layout_tipo: str = "HOJA_FIRMAS",
    ):
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.filtros = filtros or {}
        self.generado_en = generado_en or datetime.now()
        self.tamanio_hoja = tamanio_hoja
        self.layout_tipo = layout_tipo
        if layout_tipo == "PIE_CORTO":
            self.MARGEN = 1.2 * cm
            self.ALTO_ENCABEZADO = 2.0 * cm
            self.ALTO_LOGO = 1.2 * cm

        estilos = getSampleStyleSheet()
        self._estilo_seccion = ParagraphStyle(
            "ReporteSeccion",
            parent=estilos["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=11,
            textColor=self.COLOR_PRIMARIO,
            spaceBefore=10,
            spaceAfter=4,
        )
        self._estilo_parrafo = ParagraphStyle(
            "ReporteParrafo", parent=estilos["Normal"], fontSize=9, leading=12
        )
        self._estilo_celda = ParagraphStyle(
            "ReporteCelda", fontName="Helvetica", fontSize=8, leading=10
        )
        self._estilo_celda_numero = ParagraphStyle(
            "ReporteCeldaNumero", parent=self._estilo_celda, alignment=TA_RIGHT
        )
        self._estilo_celda_encabezado = ParagraphStyle(
            "ReporteCeldaEncabezado",
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=10,
            textColor=colors.white,
        )

        self._contenido: list = []
    def titulo_seccion(self, texto: str) -> "Reporte":
        self._contenido.append(Paragraph(escape(texto), self._estilo_seccion))
        return self

    def parrafo(self, texto: str) -> "Reporte":
        self._contenido.append(Paragraph(escape(texto), self._estilo_parrafo))
        return self

    def salto(self, alto: float = 0.4 * cm) -> "Reporte":
        self._contenido.append(Spacer(1, alto))
        return self

    def celda_multilinea(self, lineas: list[str]) -> Paragraph:
        """Arma una celda de tabla con varias líneas (una por elemento de
        `lineas`, vacíos se omiten), para usar como valor de retorno de un
        accessor callable en `tabla()`."""
        texto = "<br/>".join(escape(str(linea)) for linea in lineas if linea)
        return Paragraph(texto, self._estilo_celda)

    def tabla(
        self,
        columnas: list[Columna],
        filas: list,
        fila_total: list | None = None,
        anchos: list[float] | None = None,
    ) -> "Reporte":
        encabezados = [
            Paragraph(escape(str(titulo)), self._estilo_celda_encabezado)
            for titulo, _ in columnas
        ]
        datos: list[list] = [encabezados]

        for fila in filas:
            datos.append(
                [self._celda(self._valor(fila, accessor)) for _, accessor in columnas]
            )

        if fila_total is not None:
            datos.append([self._celda(valor) for valor in fila_total])

        tabla = Table(datos, colWidths=anchos, repeatRows=1, hAlign="LEFT")
        estilo = [
            ("BACKGROUND", (0, 0), (-1, 0), self.COLOR_PRIMARIO),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("GRID", (0, 0), (-1, -1), 0.4, self.COLOR_BORDE),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, self.COLOR_FILA_ALTERNA]),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]
        if fila_total is not None:
            estilo.append(("BACKGROUND", (0, -1), (-1, -1), self.COLOR_TOTAL))
            estilo.append(("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"))
        tabla.setStyle(TableStyle(estilo))

        self._contenido.append(tabla)
        return self
    def con_firmas(
        self,
        layout_tipo: str,
        slots: list,
        codigo_verificacion: str,
        verificador_url_base: str | None = None,
    ) -> "Reporte":
        """Adjunta al final del reporte la hoja anexa de firmas con código QR de verificación.

        Cumple con:
        - Inclusión de PageBreak() para aislar la hoja de firmas del cuerpo del reporte.
        - Generación del código QR en memoria vía `segno` con enlace al verificador web.
        - Resumen de integridad y metadatos de validación pública.
        - Zero side-effects sobre reportes que no invoquen este método.
        """
        import os
        import segno
        from reportlab.platypus import PageBreak, Image as RLImage

        url_base = (
            verificador_url_base
            or os.getenv("VERIFICADOR_URL_BASE", "https://blanquita-proyecto-grado.vercel.app")
        ).rstrip("/")
        url_verificacion = f"{url_base}/v/{codigo_verificacion}"

        leyenda_sello_interno = (
            f"Sello electrónico interno de {RAZON_SOCIAL} Registro de trazabilidad interna. "
            "Para efectos legales o tributarios, este documento debe imprimirse y firmarse manualmente."
        )

        if layout_tipo == "PIE_CORTO":
            # Para PIE_CORTO el QR y datos de integridad van compactos en la misma página
            # sin PageBreak, dejando libre la franja inferior para los slots de firma.
            qr = segno.make_qr(url_verificacion)
            qr_buffer = io.BytesIO()
            qr.save(qr_buffer, kind="png", scale=3, border=1)
            qr_buffer.seek(0)

            qr_img = RLImage(qr_buffer, width=1.8 * cm, height=1.8 * cm)

            info_verificacion = [
                Paragraph("<b>SELLO ELECTRÓNICO INTERNO</b>", self._estilo_celda),
                Paragraph(f"<b>Cód:</b> <font name='Helvetica-Bold' color='{BRAND_PRIMARY_DARK}'>{codigo_verificacion}</font> | <b>Validador:</b> {url_verificacion}", self._estilo_celda),
                Paragraph(f"<b>Firmas Requeridas:</b> {len(slots)} en secuencia legal (Chofer, Cliente, Contabilidad)", self._estilo_celda),
                Paragraph(f"<font size='6' color='{SLATE_600}'><b>Aviso:</b> {leyenda_sello_interno}</font>", self._estilo_celda),
            ]

            tabla_qr = Table(
                [[qr_img, info_verificacion]],
                colWidths=[2.2 * cm, self.tamanio_hoja[0] - 2 * self.MARGEN - 2.4 * cm],
                hAlign="LEFT"
            )
            tabla_qr.setStyle(TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("BOX", (0, 0), (-1, -1), 0.5, self.COLOR_BORDE),
                ("BACKGROUND", (0, 0), (-1, -1), self.COLOR_FILA_ALTERNA),
            ]))
            self._contenido.append(tabla_qr)
            return self

        # 1. Salto de página a la hoja de firmas
        self._contenido.append(PageBreak())

        # 2. Encabezado de la hoja de firmas
        self.titulo_seccion("HOJA DE FIRMAS Y REGISTRO DE TRAZABILIDAD")
        self.parrafo(
            f"Sello electrónico interno de {RAZON_SOCIAL} Registro de trazabilidad interna. "
            "Para efectos legales o tributarios, este documento debe imprimirse y firmarse manualmente. "
            "Para verificar la secuencia de firmantes y la trazabilidad de este reporte, escanee el código QR adjunto "
            "o ingrese el código de verificación en el portal institucional."
        )
        self.salto(0.3 * cm)

        # 3. Generación de QR en memoria con segno
        qr = segno.make_qr(url_verificacion)
        qr_buffer = io.BytesIO()
        qr.save(qr_buffer, kind="png", scale=4, border=1)
        qr_buffer.seek(0)

        qr_img = RLImage(qr_buffer, width=2.8 * cm, height=2.8 * cm)

        # 4. Tabla de información de verificación (QR a la izquierda, detalles a la derecha)
        info_verificacion = [
            Paragraph("<b>SELLO ELECTRÓNICO INTERNO</b>", self._estilo_parrafo),
            Paragraph(f"<b>Código de Verificación:</b> <font name='Helvetica-Bold' color='{BRAND_PRIMARY_DARK}'>{codigo_verificacion}</font>", self._estilo_parrafo),
            Paragraph(f"<b>Portal de Validación:</b> {url_verificacion}", self._estilo_parrafo),
            Paragraph(f"<b>Fecha de Emisión:</b> {date_formatter(self.generado_en)}", self._estilo_parrafo),
            Paragraph(f"<b>Firmas Requeridas:</b> {len(slots)} firma(s) en secuencia", self._estilo_parrafo),
            Paragraph(f"<font size='7' color='{SLATE_600}'><b>Aviso:</b> {leyenda_sello_interno}</font>", self._estilo_parrafo),
        ]

        tabla_qr = Table(
            [[qr_img, info_verificacion]],
            colWidths=[3.2 * cm, self.tamanio_hoja[0] - 2 * self.MARGEN - 3.4 * cm],
            hAlign="LEFT"
        )
        tabla_qr.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 6),
            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
            ("BOX", (0, 0), (-1, -1), 0.5, self.COLOR_BORDE),
            ("BACKGROUND", (0, 0), (-1, -1), self.COLOR_FILA_ALTERNA),
        ]))
        self._contenido.append(tabla_qr)
        self.salto(0.5 * cm)

        return self

    def a_pdf(self) -> bytes:
        buffer = io.BytesIO()
        margen_inferior = 3.6 * cm if getattr(self, "layout_tipo", "HOJA_FIRMAS") == "PIE_CORTO" else self.MARGEN
        doc = SimpleDocTemplate(
            buffer,
            pagesize=self.tamanio_hoja,
            leftMargin=self.MARGEN,
            rightMargin=self.MARGEN,
            topMargin=self.MARGEN + self.ALTO_ENCABEZADO,
            bottomMargin=margen_inferior,
            title=self.titulo,
            author=self.EMPRESA,
        )

        reporte = self

        class _CanvasNumerado(canvas.Canvas):
            """Difiere el guardado de cada página para conocer el total y pintar
            el encabezado/pie con 'Página N de M'."""

            def __init__(self, *args, **kwargs):
                super().__init__(*args, **kwargs)
                self._paginas: list[dict] = []

            def showPage(self):
                self._paginas.append(dict(self.__dict__))
                self._startPage()

            def save(self):
                total = len(self._paginas)
                for numero, estado in enumerate(self._paginas, start=1):
                    self.__dict__.update(estado)
                    reporte._dibujar_encabezado_pie(self, numero, total)
                    super().showPage()
                super().save()

        doc.build(self._contenido or [Spacer(1, 1)], canvasmaker=_CanvasNumerado)
        return buffer.getvalue()
    def _dibujar_encabezado_pie(self, lienzo, numero_pagina: int, total_paginas: int) -> None:
        ancho, alto = self.tamanio_hoja
        tope = alto - self.MARGEN
        lienzo.saveState()

        x_texto = self.MARGEN
        logo = _obtener_logo()
        if logo is not None:
            ancho_logo, alto_logo = logo.getSize()
            ancho_dibujo = self.ALTO_LOGO * (ancho_logo / alto_logo)
            lienzo.drawImage(
                logo,
                self.MARGEN,
                tope - self.ALTO_LOGO,
                width=ancho_dibujo,
                height=self.ALTO_LOGO,
                mask="auto",
                preserveAspectRatio=True,
            )
            x_texto = self.MARGEN + ancho_dibujo + 0.35 * cm

        texto_generado = f"Generado: {date_formatter(self.generado_en)}"
        texto_filtros = (
            "   |   ".join(f"{k}: {v}" for k, v in self.filtros.items())
            if self.filtros
            else ""
        )

        ancho_columna_derecha = max(
            lienzo.stringWidth(texto_generado, "Helvetica", 9),
            lienzo.stringWidth(texto_filtros, "Helvetica", 9) if texto_filtros else 0,
        )
        ancho_disponible_titulo = (
            ancho - self.MARGEN - ancho_columna_derecha - 0.5 * cm
        ) - x_texto

        fuente_titulo = 14
        while (
            fuente_titulo > 9
            and lienzo.stringWidth(self.titulo, "Helvetica-Bold", fuente_titulo)
            > ancho_disponible_titulo
        ):
            fuente_titulo -= 0.5

        lienzo.setFillColor(self.COLOR_PRIMARIO)
        lienzo.setFont("Helvetica-Bold", fuente_titulo)
        lienzo.drawString(x_texto, tope - 0.4 * cm, self.titulo)

        lienzo.setFillColor(colors.black)
        lienzo.setFont("Helvetica", 9)
        lienzo.drawString(x_texto, tope - 1.0 * cm, self.EMPRESA)
        if self.subtitulo:
            lienzo.drawString(x_texto, tope - 1.45 * cm, self.subtitulo)

        lienzo.setFont("Helvetica", 9)
        lienzo.drawRightString(ancho - self.MARGEN, tope - 0.4 * cm, texto_generado)
        if texto_filtros:
            lienzo.drawRightString(ancho - self.MARGEN, tope - 1.0 * cm, texto_filtros)

        linea_y = alto - self.MARGEN - self.ALTO_ENCABEZADO + 0.35 * cm
        lienzo.setStrokeColor(self.COLOR_BORDE)
        lienzo.line(self.MARGEN, linea_y, ancho - self.MARGEN, linea_y)

        lienzo.setFillColor(colors.black)
        lienzo.setFont("Helvetica", 8)
        lienzo.drawRightString(
            ancho - self.MARGEN,
            self.MARGEN - 0.6 * cm,
            f"Página {numero_pagina} de {total_paginas}",
        )

        lienzo.restoreState()

    def _valor(self, fila, accessor):
        if callable(accessor):
            return accessor(fila)
        if isinstance(fila, dict):
            return fila.get(accessor)
        return getattr(fila, accessor, None)

    def _celda(self, valor) -> Paragraph:
        if isinstance(valor, Paragraph):
            return valor
        texto, es_numero = self._formatear(valor)
        estilo = self._estilo_celda_numero if es_numero else self._estilo_celda
        return Paragraph(escape(texto), estilo)

    @staticmethod
    def _formatear(valor) -> tuple[str, bool]:
        if valor is None or valor == "":
            return "—", False
        if isinstance(valor, bool):
            return ("Sí" if valor else "No"), False
        if isinstance(valor, (Decimal, float)):
            formateado = f"{float(valor):,.2f}"
            return formateado.replace(",", "X").replace(".", ",").replace("X", "."), True
        if isinstance(valor, int):
            return f"{valor:,}".replace(",", "."), True
        if isinstance(valor, datetime):
            return date_formatter(valor), False
        if isinstance(valor, date):
            return valor.strftime("%d/%m/%Y"), False
        return str(valor), False
