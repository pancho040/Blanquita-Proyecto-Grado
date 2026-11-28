"""Catálogo canónico de estados operativos y clasificación semántica.

Unifica las variantes históricas en género/mayúsculas/espacios hacia códigos
canónicos en UPPER_SNAKE_CASE y su categoría visual (success, warning, danger,
info, neutral) alineada con DESIGN.md.
"""
import re
import unicodedata
from enum import Enum
from typing import Dict, Optional


class EstadoOperativo(str, Enum):
    """Estados operativos canónicos en formato UPPER_SNAKE_CASE."""

    PAGADO = "PAGADO"
    APROBADO = "APROBADO"
    RECHAZADO = "RECHAZADO"
    CANCELADO = "CANCELADO"
    ANULADO = "ANULADO"
    OBSERVADO = "OBSERVADO"
    RENDIDO = "RENDIDO"
    FIRMADO = "FIRMADO"
    PENDIENTE = "PENDIENTE"
    PENDIENTE_APROBACION = "PENDIENTE_APROBACION"
    PENDIENTE_FIRMA = "PENDIENTE_FIRMA"
    PENDIENTE_CARGA = "PENDIENTE_CARGA"
    EN_RUTA = "EN_RUTA"
    EN_TRANSITO = "EN_TRANSITO"
    PARCIAL = "PARCIAL"
    VENCIDO = "VENCIDO"
    ACTIVO = "ACTIVO"
    INACTIVO = "INACTIVO"
    ENTREGADO = "ENTREGADO"
    COMPLETADO = "COMPLETADO"
    CERRADO = "CERRADO"
    ABIERTO = "ABIERTO"
    CONSOLIDADO = "CONSOLIDADO"
    BORRADOR = "BORRADOR"
    FALTANTE = "FALTANTE"
    BANDEO = "BANDEO"
    HISTORIAL = "HISTORIAL"
    VISITA_COMERCIAL = "VISITA_COMERCIAL"


_MAPA_ALIAS_ESTADOS: Dict[str, str] = {
    # Pagos
    "PAGADO": EstadoOperativo.PAGADO.value,
    "PAGADA": EstadoOperativo.PAGADO.value,
    "COBRADO": EstadoOperativo.PAGADO.value,
    "COBRADA": EstadoOperativo.PAGADO.value,
    # Aprobaciones
    "APROBADO": EstadoOperativo.APROBADO.value,
    "APROBADA": EstadoOperativo.APROBADO.value,
    # Rechazos
    "RECHAZADO": EstadoOperativo.RECHAZADO.value,
    "RECHAZADA": EstadoOperativo.RECHAZADO.value,
    "CARGA_RECHAZADA": EstadoOperativo.RECHAZADO.value,
    # Cancelaciones
    "CANCELADO": EstadoOperativo.CANCELADO.value,
    "CANCELADA": EstadoOperativo.CANCELADO.value,
    # Anulaciones
    "ANULADO": EstadoOperativo.ANULADO.value,
    "ANULADA": EstadoOperativo.ANULADO.value,
    # Observaciones
    "OBSERVADO": EstadoOperativo.OBSERVADO.value,
    "OBSERVADA": EstadoOperativo.OBSERVADO.value,
    "CARGA_OBSERVADA": EstadoOperativo.OBSERVADO.value,
    # Rendiciones
    "RENDIDO": EstadoOperativo.RENDIDO.value,
    "RENDIDA": EstadoOperativo.RENDIDO.value,
    # Firmas
    "FIRMADO": EstadoOperativo.FIRMADO.value,
    "FIRMADA": EstadoOperativo.FIRMADO.value,
    "FIRMADO_Y_VALIDO": EstadoOperativo.FIRMADO.value,
    # Pendientes
    "PENDIENTE": EstadoOperativo.PENDIENTE.value,
    "PENDIENTE_APROBACION": EstadoOperativo.PENDIENTE_APROBACION.value,
    "PENDIENTE_DE_APROBACION": EstadoOperativo.PENDIENTE_APROBACION.value,
    "POR_APROBAR": EstadoOperativo.PENDIENTE_APROBACION.value,
    "PENDIENTE_FIRMA": EstadoOperativo.PENDIENTE_FIRMA.value,
    "PENDIENTE_DE_FIRMA": EstadoOperativo.PENDIENTE_FIRMA.value,
    "EN_PROCESO_DE_FIRMA": EstadoOperativo.PENDIENTE_FIRMA.value,
    "PENDIENTE_CARGA": EstadoOperativo.PENDIENTE_CARGA.value,
    "CARGA_SOLICITADA": EstadoOperativo.PENDIENTE_APROBACION.value,
    # En ruta / tránsito
    "EN_RUTA": EstadoOperativo.EN_RUTA.value,
    "EN_CAMINO": EstadoOperativo.EN_RUTA.value,
    "EN_PROCESO": EstadoOperativo.EN_RUTA.value,
    "APROBADA_EN_RUTA": EstadoOperativo.EN_RUTA.value,
    "EN_TRANSITO": EstadoOperativo.EN_TRANSITO.value,
    # Parcial
    "PARCIAL": EstadoOperativo.PARCIAL.value,
    "PAGO_PARCIAL": EstadoOperativo.PARCIAL.value,
    "PARCIALMENTE_PAGADO": EstadoOperativo.PARCIAL.value,
    "PARCIALMENTE_PAGADA": EstadoOperativo.PARCIAL.value,
    "ENTREGA_PARCIAL": EstadoOperativo.PARCIAL.value,
    # Vencido
    "VENCIDO": EstadoOperativo.VENCIDO.value,
    "VENCIDA": EstadoOperativo.VENCIDO.value,
    "MOROSO": EstadoOperativo.VENCIDO.value,
    "MOROSA": EstadoOperativo.VENCIDO.value,
    # Activo / Inactivo
    "ACTIVO": EstadoOperativo.ACTIVO.value,
    "ACTIVA": EstadoOperativo.ACTIVO.value,
    "INACTIVO": EstadoOperativo.INACTIVO.value,
    "INACTIVA": EstadoOperativo.INACTIVO.value,
    # Entregado / Completado / Finalizada
    "ENTREGADO": EstadoOperativo.ENTREGADO.value,
    "ENTREGADA": EstadoOperativo.ENTREGADO.value,
    "COMPLETADO": EstadoOperativo.COMPLETADO.value,
    "COMPLETADA": EstadoOperativo.COMPLETADO.value,
    "FINALIZADO": EstadoOperativo.COMPLETADO.value,
    "FINALIZADA": EstadoOperativo.COMPLETADO.value,
    "LIQUIDADO": EstadoOperativo.COMPLETADO.value,
    "LIQUIDADA": EstadoOperativo.COMPLETADO.value,
    # Cierre / Apertura / Consolidación
    "CERRADO": EstadoOperativo.CERRADO.value,
    "CERRADA": EstadoOperativo.CERRADO.value,
    "ABIERTO": EstadoOperativo.ABIERTO.value,
    "ABIERTA": EstadoOperativo.ABIERTO.value,
    "CONSOLIDADO": EstadoOperativo.CONSOLIDADO.value,
    "CONSOLIDADA": EstadoOperativo.CONSOLIDADO.value,
    "BORRADOR": EstadoOperativo.BORRADOR.value,
    # Operativos adicionales
    "FALTANTE": EstadoOperativo.FALTANTE.value,
    "MERMA": EstadoOperativo.FALTANTE.value,
    "BANDEO": EstadoOperativo.BANDEO.value,
    "HISTORIAL": EstadoOperativo.HISTORIAL.value,
    "VISITA_COMERCIAL": EstadoOperativo.VISITA_COMERCIAL.value,
}

_ESTADOS_SUCCESS = {
    EstadoOperativo.APROBADO.value,
    EstadoOperativo.PAGADO.value,
    EstadoOperativo.RENDIDO.value,
    EstadoOperativo.COMPLETADO.value,
    EstadoOperativo.ENTREGADO.value,
    EstadoOperativo.CERRADO.value,
    EstadoOperativo.CONSOLIDADO.value,
}

_ESTADOS_WARNING = {
    EstadoOperativo.PENDIENTE.value,
    EstadoOperativo.PENDIENTE_APROBACION.value,
    EstadoOperativo.PENDIENTE_FIRMA.value,
    EstadoOperativo.PENDIENTE_CARGA.value,
    EstadoOperativo.EN_RUTA.value,
    EstadoOperativo.EN_TRANSITO.value,
    EstadoOperativo.OBSERVADO.value,
    EstadoOperativo.PARCIAL.value,
    EstadoOperativo.ABIERTO.value,
    EstadoOperativo.BORRADOR.value,
}

_ESTADOS_DANGER = {
    EstadoOperativo.RECHAZADO.value,
    EstadoOperativo.ANULADO.value,
    EstadoOperativo.CANCELADO.value,
    EstadoOperativo.VENCIDO.value,
    EstadoOperativo.FALTANTE.value,
    "NO_ENTREGADO",
    "NO_ENTREGADA",
    "ERROR",
}

_ESTADOS_INFO = {
    EstadoOperativo.BANDEO.value,
    EstadoOperativo.FIRMADO.value,
    EstadoOperativo.HISTORIAL.value,
    EstadoOperativo.ACTIVO.value,
    EstadoOperativo.VISITA_COMERCIAL.value,
}


def _limpiar_clave(valor: str) -> str:
    sin_acentos = "".join(
        c for c in unicodedata.normalize("NFKD", valor.strip())
        if not unicodedata.combining(c)
    )
    clave = re.sub(r"[\s\-]+", "_", sin_acentos.upper())
    clave = re.sub(r"_+", "_", clave).strip("_")
    return clave


def normalizar_estado(valor: Optional[str]) -> str:
    """Normaliza cualquier variante de estado operativo a su código canónico UPPER_SNAKE_CASE."""
    if valor is None:
        return ""
    if isinstance(valor, Enum):
        valor = str(valor.value)
    texto = str(valor).strip()
    if not texto:
        return ""
    clave = _limpiar_clave(texto)
    return _MAPA_ALIAS_ESTADOS.get(clave, clave)


def categoria_semantica_estado(valor: Optional[str]) -> str:
    """Clasifica un estado operativo en la categoría semántica de DESIGN.md.

    Retorna uno de: 'success', 'warning', 'danger', 'info', 'neutral'.
    """
    canonico = normalizar_estado(valor)
    if not canonico:
        return "neutral"
    if canonico in _ESTADOS_SUCCESS:
        return "success"
    if canonico in _ESTADOS_WARNING:
        return "warning"
    if canonico in _ESTADOS_DANGER:
        return "danger"
    if canonico in _ESTADOS_INFO:
        return "info"
    return "neutral"
