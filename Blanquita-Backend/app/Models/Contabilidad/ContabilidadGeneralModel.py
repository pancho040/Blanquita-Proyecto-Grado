from datetime import date, datetime
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator


TipoEjercicioFiscal = Literal["INDUSTRIAL_ABR_MAR", "COMERCIAL_ENE_DIC", "PERSONALIZADO"]
TipoCuentaEnum = Literal["ACTIVO", "PASIVO", "PATRIMONIO", "INGRESO", "COSTO", "GASTO"]
NaturalezaEnum = Literal["DEUDORA", "ACREEDORA"]
TipoComprobanteEnum = Literal["INGRESO", "EGRESO", "TRASPASO", "APERTURA", "AJUSTE", "CIERRE", "REVERSION"]
TipoTerceroEnum = Literal["CLIENTE", "PROVEEDOR", "EMPLEADO", "NINGUNO"]


class GestionContableCrear(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    Nombre: str = Field(..., min_length=3, max_length=120)
    TipoEjercicio: TipoEjercicioFiscal = "INDUSTRIAL_ABR_MAR"
    AnioInicio: Optional[int] = Field(None, ge=2020, le=2100)
    FechaInicio: Optional[date] = None
    FechaFin: Optional[date] = None
    EsPorDefecto: bool = False
    GenerarPeriodosMensuales: bool = True

    @model_validator(mode="after")
    def validar_fechas_o_anio(self):
        if self.TipoEjercicio == "PERSONALIZADO":
            if not self.FechaInicio or not self.FechaFin:
                raise ValueError("Para ejercicio PERSONALIZADO debe indicar FechaInicio y FechaFin.")
            if self.FechaFin <= self.FechaInicio:
                raise ValueError("FechaFin debe ser posterior a FechaInicio.")
        elif self.FechaInicio and self.FechaFin:
            if self.FechaFin <= self.FechaInicio:
                raise ValueError("FechaFin debe ser posterior a FechaInicio.")
        elif not self.AnioInicio:
            raise ValueError("Indique AnioInicio o el rango FechaInicio y FechaFin.")
        return self


class PlanCuentaCrear(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    Codigo: str = Field(..., min_length=1, max_length=30)
    Nombre: str = Field(..., min_length=2, max_length=180)
    TipoCuenta: TipoCuentaEnum
    Naturaleza: Optional[NaturalezaEnum] = None
    Nivel: Optional[int] = Field(None, ge=1, le=6)
    IdCuentaPadre: Optional[int] = None
    PermiteMovimiento: bool = True
    Activa: bool = True


class PlanCuentaActualizar(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    Nombre: Optional[str] = Field(None, min_length=2, max_length=180)
    PermiteMovimiento: Optional[bool] = None
    Activa: Optional[bool] = None


class ConfiguracionCuentaActualizar(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    IdCuentaContable: int = Field(..., gt=0)


class DetalleAsientoInput(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    IdCuentaContable: int = Field(..., gt=0)
    GlosaLinea: Optional[str] = Field(None, max_length=260)
    Debe: float = Field(0.0, ge=0.0, le=1_000_000_000.0)
    Haber: float = Field(0.0, ge=0.0, le=1_000_000_000.0)
    TipoTercero: TipoTerceroEnum = "NINGUNO"
    IdTercero: Optional[int] = None
    ReferenciaDoc: Optional[str] = Field(None, max_length=80)

    @model_validator(mode="after")
    def validar_monto_exclusivo(self):
        d = round(float(self.Debe or 0.0), 2)
        h = round(float(self.Haber or 0.0), 2)
        if (d > 0 and h > 0) or (d == 0 and h == 0):
            raise ValueError("Cada línea del asiento debe tener monto exclusivamente en Debe o en Haber (> 0).")
        self.Debe = d
        self.Haber = h
        return self


class AsientoManualCrear(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    IdSucursal: int = Field(1, gt=0)
    TipoComprobante: TipoComprobanteEnum = "TRASPASO"
    FechaAsiento: date
    Glosa: str = Field(..., min_length=3, max_length=600)
    ConFactura: bool = False
    NumeroFactura: Optional[str] = Field(None, max_length=60)
    NitContraparte: Optional[str] = Field(None, max_length=40)
    RazonSocialContraparte: Optional[str] = Field(None, max_length=200)
    ContabilizarInmediato: bool = True
    Detalles: List[DetalleAsientoInput] = Field(..., min_length=2)

    @model_validator(mode="after")
    def validar_partida_doble(self):
        if self.ContabilizarInmediato:
            total_debe = round(sum(d.Debe for d in self.Detalles), 2)
            total_haber = round(sum(d.Haber for d in self.Detalles), 2)
            if total_debe <= 0 or abs(total_debe - total_haber) > 0.001:
                raise ValueError(
                    f"El asiento no cuadra: Debe ({total_debe:.2f}) debe ser igual a Haber ({total_haber:.2f}) y mayor a 0."
                )
        return self


class RevertirAsientoRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    Motivo: str = Field(..., min_length=3, max_length=400)
    FechaReversion: Optional[date] = None


class GenerarHistoricosRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    IdSucursal: Optional[int] = None


class CierreGestionRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="ignore")

    IdSucursal: int = Field(1, gt=0)
    FechaCierre: Optional[date] = None
    Observacion: Optional[str] = None
