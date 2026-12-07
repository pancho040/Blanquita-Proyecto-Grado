from datetime import date
from pydantic import BaseModel, Field


class EmpaqueBolsaItem(BaseModel):
    IdTipoEmpaqueBolsa: int = Field(..., gt=0)
    CantidadMovimiento: int = Field(..., gt=0, le=1_000_000)
    Observacion: str | None = None


class IngresoEmpaqueBolsaRequest(BaseModel):
    IdProveedor: int = Field(..., gt=0)
    CantidadToneladasPedida: float | None = Field(default=None, ge=0, le=100_000)
    EmpaquesBolsa: list[EmpaqueBolsaItem]


class IngresoEmpaqueBolsaResponse(BaseModel):
    FechaRecepcion: date
    IdTipoEmpaqueBolsa: int
    NombreEmpaqueBolsa: str
    CantidadIngresada: int
    CantidadActual: int



class DescontarEmpaqueBolsaItem(BaseModel):
    IdTipoEmpaqueBolsa: int = Field(..., gt=0)
    CantidadMovimiento: int = Field(..., gt=0, le=1_000_000)
    Observacion: str | None = None


class DescontarEmpaqueBolsaRequest(BaseModel):
    EmpaquesBolsa: list[DescontarEmpaqueBolsaItem]


class DescontarEmpaqueBolsaResponse(BaseModel):
    IdTipoEmpaqueBolsa: int
    NombreEmpaqueBolsa: str
    CantidadDescontada: int
    CantidadActual: int



class ReingresarEmpaqueBolsaRequest(BaseModel):
    IdTipoEmpaqueBolsa: int = Field(..., gt=0)
    CantidadMovimiento: int = Field(..., gt=0, le=1_000_000)
    Observacion: str | None = None


class ReingresarEmpaqueBolsaResponse(BaseModel):
    IdTipoEmpaqueBolsa: int
    NombreEmpaqueBolsa: str
    CantidadReingresada: int
    CantidadActual: int



class CatalogoEmpaqueBolsaResponse(BaseModel):
    IdTipoEmpaqueBolsa: int
    NombreEmpaqueBolsa: str
    DescripcionEmpaqueBolsa: str | None = None
    CantidadActual: int