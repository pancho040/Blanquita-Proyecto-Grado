"""Modelos comunes de contratos de respuesta del API."""
from app.Models.Common.ResponseModels import (
    ErrorFieldDetail,
    ErrorResponse,
    PaginatedResponse,
)

__all__ = ["PaginatedResponse", "ErrorResponse", "ErrorFieldDetail"]
