"""Modelos Pydantic reutilizables para respuestas paginadas y errores estandarizados."""
from typing import Any, Dict, Generic, List, Optional, TypeVar
from pydantic import BaseModel, Field

T = TypeVar("T")


class PaginatedResponse(BaseModel, Generic[T]):
    """Sobre estándar de respuesta paginada para tablas y listados."""

    items: List[T] = Field(default_factory=list)
    total: int = Field(0, ge=0)
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1)
    total_paginas: int = Field(1, ge=1)

    @classmethod
    def construir(
        cls,
        items: List[T],
        total: int,
        page: int = 1,
        limit: int = 20,
    ) -> "PaginatedResponse[T]":
        total_seguro = max(0, int(total))
        limit_seguro = max(1, int(limit))
        page_segura = max(1, int(page))
        total_paginas = max(1, (total_seguro + limit_seguro - 1) // limit_seguro)
        return cls(
            items=items,
            total=total_seguro,
            page=page_segura,
            limit=limit_seguro,
            total_paginas=total_paginas,
        )


class ErrorFieldDetail(BaseModel):
    """Detalle estructurado de un error de validación por campo."""

    campo: str
    mensaje: str
    tipo: Optional[str] = None


class ErrorResponse(BaseModel):
    """Sobre uniforme de error HTTP (4xx / 5xx) compartido por Web y Móvil."""

    codigo: str = Field("ERROR", description="Código máquina del error")
    mensaje: str = Field(..., description="Descripción legible en español")
    detail: str = Field(..., description="Alias compatible con FastAPI para el mensaje")
    errores_campo: Optional[Dict[str, str]] = Field(
        None, description="Mapa campo -> mensaje legible en errores de validación"
    )
    errores: Optional[List[Dict[str, Any]]] = Field(
        None, description="Lista detallada de errores de validación"
    )
