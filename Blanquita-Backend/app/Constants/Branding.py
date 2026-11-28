"""Fuente única de verdad de marca, colores y tokens visuales del Backend.

Alineado estrictamente con DESIGN.md (Papelera Blanquita ERP Design System)
para garantizar coherencia entre Web, Móvil, PDFs y vistas HTML públicas.
"""
from typing import Dict, Tuple

# =============================================================================
# IDENTIDAD CORPORATIVA
# =============================================================================
RAZON_SOCIAL = "Papelera Blanquita S.R.L."
NOMBRE_CORTO = "Papelera Blanquita"
NOMBRE_SISTEMA = "Papelera Blanquita ERP"

# =============================================================================
# ACENTOS INSTITUCIONALES (DESIGN.md)
# =============================================================================
BRAND_PRIMARY = "#1C96C5"
BRAND_PRIMARY_DARK = "#157A9E"
BRAND_DARK_TEXT = "#38BDF8"
BRAND_SUBTLE_BG = "#F0F9FF"
BRAND_TINT_TOTAL = "#E0F2FE"

# =============================================================================
# ESCALA NEUTRA SLATE — MODO CLARO (DESIGN.md)
# =============================================================================
SLATE_900 = "#0F172A"
SLATE_700 = "#334155"
SLATE_600 = "#475569"
SLATE_400 = "#94A3B8"
SLATE_200 = "#E2E8F0"
SLATE_100 = "#F1F5F9"
SLATE_50 = "#F8FAFC"
WHITE = "#FFFFFF"

TEXT_PRIMARY = SLATE_900
TEXT_SECONDARY = SLATE_700
TEXT_MUTED = SLATE_600
BORDER_STRONG = SLATE_400
BORDER_DEFAULT = SLATE_200
BG_SUBTLE = SLATE_100
BG_APP = SLATE_50
BG_SURFACE = WHITE

# =============================================================================
# ESCALA NEUTRA SLATE — MODO OSCURO (DESIGN.md)
# =============================================================================
DARK_BG_APP = "#020617"
DARK_BG_SURFACE = "#0F172A"
DARK_BG_SUBTLE = "#1E293B"
DARK_BORDER_DEFAULT = "#1E293B"
DARK_BORDER_STRONG = "#475569"
DARK_TEXT_PRIMARY = "#F8FAFC"
DARK_TEXT_SECONDARY = "#CBD5E1"
DARK_TEXT_MUTED = "#94A3B8"

# =============================================================================
# ESTADOS SEMÁNTICOS WCAG AA (DESIGN.md)
# =============================================================================
SUCCESS = "#15803D"
SUCCESS_BG = "#F0FDF4"
SUCCESS_BORDER = "#86EFAC"

WARNING = "#B45309"
WARNING_BG = "#FFFBEB"
WARNING_BORDER = "#FDE68A"

DANGER = "#B91C1C"
DANGER_BG = "#FEF2F2"
DANGER_BORDER = "#FCA5A5"

INFO = "#0369A1"
INFO_BG = "#F0F9FF"
INFO_BORDER = "#BAE6FD"

PALETA_ESTADOS: Dict[str, Dict[str, str]] = {
    "success": {"text": SUCCESS, "bg": SUCCESS_BG, "border": SUCCESS_BORDER},
    "warning": {"text": WARNING, "bg": WARNING_BG, "border": WARNING_BORDER},
    "danger": {"text": DANGER, "bg": DANGER_BG, "border": DANGER_BORDER},
    "info": {"text": INFO, "bg": INFO_BG, "border": INFO_BORDER},
    "neutral": {"text": SLATE_700, "bg": SLATE_100, "border": SLATE_200},
}


def hex_to_rgba(hex_color: str, alpha: int = 255) -> Tuple[int, int, int, int]:
    """Convierte un color hexadecimal (#RRGGBB) a tupla RGBA para Pillow/ReportLab."""
    limpio = hex_color.lstrip("#").strip()
    if len(limpio) != 6:
        raise ValueError(f"Color hexadecimal inválido: '{hex_color}'")
    r = int(limpio[0:2], 16)
    g = int(limpio[2:4], 16)
    b = int(limpio[4:6], 16)
    return (r, g, b, alpha)
