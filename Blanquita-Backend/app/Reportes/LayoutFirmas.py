"""Diseño determinista de disposición espacial (Layout) de firmas para reportes PDF.

Define:
1. SlotFirma: Especificación geométrica y de negocio de cada espacio de firma.
2. layout_hoja_firmas: Distribución en cuadrícula (2 o 3 columnas) para hojas anexas o de firmas completas.
3. layout_pie_documento_corto: Distribución horizontal en una sola fila para pie de página de documentos breves.
4. Serialización y deserialización a JSON para persistencia en ReporteFirmableVersion.
5. Helper para generación de PDFs sintéticos (ReportLab) con marcos visuales para pruebas y calibración.
"""
import re
import json
import io
from dataclasses import dataclass, field, asdict
from typing import List, Dict, Any, Tuple

from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.pdfgen import canvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle

from app.Constants.Branding import (
    BRAND_PRIMARY,
    DANGER,
    INFO,
    RAZON_SOCIAL,
    SLATE_200,
    SLATE_50,
    SLATE_600,
    SLATE_900,
    SUCCESS,
    WARNING,
)


CLAVE_REGEX = re.compile(r"^[A-Z0-9_]{1,32}$")


class LayoutError(Exception):
    """Excepción para errores de validación de slots o layout."""
    pass


@dataclass
class SlotFirma:
    """Espacio asignado para una firma digital en el documento PDF."""
    clave: str
    orden: int
    etiqueta: str
    pagina: int
    x: float
    y: float
    ancho: float
    alto: float
    obligatorio: bool = True
    roles_permitidos: List[int] = field(default_factory=list)

    def __post_init__(self):
        if not CLAVE_REGEX.match(self.clave):
            raise LayoutError(
                f"La clave de slot '{self.clave}' es inválida. "
                "Debe contener solo letras mayúsculas, dígitos o guiones bajos y tener entre 1 y 32 caracteres (^[A-Z0-9_]{1,32}$)."
            )
        if self.ancho <= 0 or self.alto <= 0:
            raise LayoutError(f"Dimensiones de slot inválidas: ancho={self.ancho}, alto={self.alto}")
        if self.pagina < 1:
            raise LayoutError(f"El número de página debe ser >= 1, recibido: {self.pagina}")
        if self.x < 0 or self.y < 0:
            raise LayoutError(f"Coordenadas negativas no permitidas: x={self.x}, y={self.y}")

    @property
    def nombre_campo(self) -> str:
        """Nombre del campo AcroForm en el PDF."""
        return f"Firma_{self.clave}"

    def to_pyhanko_box(self) -> Tuple[float, float, float, float]:
        """Retorna la caja en coordenadas pyHanko (x1, y1, x2, y2)."""
        return (float(self.x), float(self.y), float(self.x + self.ancho), float(self.y + self.alto))

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "SlotFirma":
        return cls(**data)


def layout_hoja_firmas(
    firmantes: List[Dict[str, Any]],
    ancho_pagina: float = 612.0,  # Letter por defecto
    alto_pagina: float = 792.0,
    pagina: int = 1,
    margen_x: float = 40.0,
    margen_inferior: float = 50.0,
    alto_util_max: float = 300.0,
    espacio_entre_columnas: float = 20.0,
    espacio_entre_filas: float = 25.0,
    alto_slot: float = 85.0
) -> List[SlotFirma]:
    """Distribuye las firmas en una cuadrícula determinista.

    - Si firmantes <= 4: 2 columnas.
    - Si firmantes > 4: 3 columnas.
    """
    if not firmantes:
        return []

    num_firmantes = len(firmantes)
    num_columnas = 2 if num_firmantes <= 4 else 3
    num_filas = (num_firmantes + num_columnas - 1) // num_columnas

    ancho_util = ancho_pagina - (2 * margen_x)
    ancho_slot = (ancho_util - ((num_columnas - 1) * espacio_entre_columnas)) / num_columnas

    slots: List[SlotFirma] = []
    # Posicionar desde la parte superior del área asignada hacia abajo
    y_base_superior = margen_inferior + (num_filas * (alto_slot + espacio_entre_filas))

    for idx, f in enumerate(firmantes):
        fila = idx // num_columnas
        col = idx % num_columnas

        x_pos = margen_x + col * (ancho_slot + espacio_entre_columnas)
        y_pos = y_base_superior - (fila + 1) * (alto_slot + espacio_entre_filas)

        slot = SlotFirma(
            clave=f.get("clave", f"FIRMA_{idx+1}").upper(),
            orden=f.get("orden", idx + 1),
            etiqueta=f.get("etiqueta", f"Firmante {idx+1}"),
            pagina=pagina,
            x=round(x_pos, 2),
            y=round(y_pos, 2),
            ancho=round(ancho_slot, 2),
            alto=round(alto_slot, 2),
            obligatorio=f.get("obligatorio", True),
            roles_permitidos=f.get("roles_permitidos", [])
        )
        slots.append(slot)

    return slots


def layout_pie_documento_corto(
    firmantes: List[Dict[str, Any]],
    ancho_pagina: float = 612.0,
    alto_pagina: float = 792.0,
    pagina: int = 1,
    margen_x: float = 40.0,
    y_pie: float = 45.0,
    alto_slot: float = 80.0,
    espacio_horizontal: float = 20.0
) -> List[SlotFirma]:
    """Distribuye horizontalmente las firmas en una sola fila en el pie de página."""
    if not firmantes:
        return []

    n = len(firmantes)
    ancho_util = ancho_pagina - (2 * margen_x)
    ancho_slot = (ancho_util - ((n - 1) * espacio_horizontal)) / n

    slots: List[SlotFirma] = []
    for idx, f in enumerate(firmantes):
        x_pos = margen_x + idx * (ancho_slot + espacio_horizontal)

        slot = SlotFirma(
            clave=f.get("clave", f"FIRMA_{idx+1}").upper(),
            orden=f.get("orden", idx + 1),
            etiqueta=f.get("etiqueta", f"Firmante {idx+1}"),
            pagina=pagina,
            x=round(x_pos, 2),
            y=round(y_pie, 2),
            ancho=round(ancho_slot, 2),
            alto=round(alto_slot, 2),
            obligatorio=f.get("obligatorio", True),
            roles_permitidos=f.get("roles_permitidos", [])
        )
        slots.append(slot)

    return slots


def serializar_slots(slots: List[SlotFirma]) -> str:
    """Serializa la lista de slots a cadena JSON indentada."""
    return json.dumps([s.to_dict() for s in slots], indent=2, ensure_ascii=False)


def deserializar_slots(json_str: str) -> List[SlotFirma]:
    """Reconstruye la lista de SlotFirma a partir de JSON."""
    raw = json.loads(json_str)
    return [SlotFirma.from_dict(item) for item in raw]


# ==============================================================================
# HELPER PARA GENERACIÓN DE PDFS SINTÉTICOS DE PRUEBA
# ==============================================================================

def generar_pdf_sintetico_con_marcos(
    paginas: int = 10,
    slots: List[SlotFirma] | None = None,
    titulo: str = "REPORTE CORPORATIVO DE PRUEBA",
    codigo_reporte: str = "REP-PILOTO-001"
) -> bytes:
    """Genera en memoria (io.BytesIO) un PDF sintético con ReportLab.

    Dibuja los marcos rectangulares en las páginas y coordenadas correspondientes
    a cada slot para verificar la alineación visual de las firmas.
    """
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=letter)
    ancho, alto = letter

    colores_marco = [
        colors.HexColor(BRAND_PRIMARY),  # Azul institucional Blanquita
        colors.HexColor(SUCCESS),        # Verde AA
        colors.HexColor(DANGER),         # Rojo AA
        colors.HexColor(WARNING),        # Ámbar AA
        colors.HexColor(INFO),           # Azul informativo AA
    ]

    slots_por_pagina: Dict[int, List[SlotFirma]] = {}
    if slots:
        for s in slots:
            slots_por_pagina.setdefault(s.pagina, []).append(s)

    for p in range(1, paginas + 1):
        # 1. Cabecera
        c.setFillColor(colors.HexColor(BRAND_PRIMARY))
        c.setFont("Helvetica-Bold", 14)
        c.drawString(40, alto - 45, RAZON_SOCIAL.upper())
        c.setFillColor(colors.HexColor(SLATE_900))
        c.setFont("Helvetica", 9)
        c.drawString(40, alto - 58, "Sistema Integral de Gestión ERP — Módulo de Reportes Oficiales")
        c.drawRightString(ancho - 40, alto - 45, f"Código: {codigo_reporte}")
        c.drawRightString(ancho - 40, alto - 58, f"Página {p} de {paginas}")

        # Línea divisoria cabecera
        c.setStrokeColor(colors.HexColor(SLATE_200))
        c.setLineWidth(1)
        c.line(40, alto - 66, ancho - 40, alto - 66)

        # 2. Contenido simulado de la página
        c.setFillColor(colors.HexColor(SLATE_900))
        c.setFont("Helvetica-Bold", 12)
        c.drawString(40, alto - 90, f"{titulo} (Sección {p})")

        c.setFont("Helvetica", 9)
        y_texto = alto - 110
        for i in range(1, 15):
            c.drawString(40, y_texto, f"Línea de datos {i}: Detalle de operaciones, saldos de producción e inventario auditado.")
            y_texto -= 14
            if y_texto < 380:
                break

        # 3. Dibujar marcos de firma si corresponde a esta página
        slots_esta_pag = slots_por_pagina.get(p, [])
        for idx, slot in enumerate(slots_esta_pag):
            color = colores_marco[idx % len(colores_marco)]
            c.setStrokeColor(color)
            c.setFillColor(colors.HexColor(SLATE_50))
            c.setLineWidth(1.2)
            # Dibujar fondo sutil y marco
            c.roundRect(slot.x, slot.y, slot.ancho, slot.alto, radius=4, stroke=1, fill=1)

            # Etiqueta guía
            c.setFillColor(color)
            c.setFont("Helvetica-Bold", 8)
            c.drawString(slot.x + 8, slot.y + slot.alto - 14, f"[{slot.orden}] {slot.etiqueta.upper()}")
            c.setFillColor(colors.HexColor(SLATE_600))
            c.setFont("Helvetica", 7)
            c.drawString(slot.x + 8, slot.y + 8, f"Campo: {slot.nombre_campo}")

        # 4. Pie de página estándar
        c.setStrokeColor(colors.HexColor(SLATE_200))
        c.line(40, 30, ancho - 40, 30)
        c.setFont("Helvetica", 7)
        c.setFillColor(colors.HexColor(SLATE_600))
        c.drawString(40, 20, "Documento digital con validez probatoria conforme a la Ley N° 164 de Bolivia.")
        c.drawRightString(ancho - 40, 20, f"{RAZON_SOCIAL} — Hash SHA-256 verificado")

        c.showPage()

    c.save()
    buffer.seek(0)
    return buffer.getvalue()
