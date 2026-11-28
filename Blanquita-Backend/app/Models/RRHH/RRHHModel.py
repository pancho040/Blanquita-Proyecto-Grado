from pydantic import BaseModel, Field, ConfigDict, model_validator
from datetime import date, time, datetime
from decimal import Decimal
from typing import Optional, List, Any

# =============================================================================
# MODELOS EMPLEADOS Y DATOS LABORALES
# =============================================================================
class EmpleadoActualizar(BaseModel):
    PrimerNombre: Optional[str] = None
    SegundoNombre: Optional[str] = None
    ApellidoPaterno: Optional[str] = None
    ApellidoMaterno: Optional[str] = None
    Celular: Optional[str] = None
    Cargo: Optional[str] = None
    Area: Optional[str] = None
    SueldoBasico: Optional[Decimal] = None
    FechaIngreso: Optional[date] = None
    FechaRetiro: Optional[date] = None
    PorcentajeComisionDefault: Optional[Decimal] = None
    CuentaBancaria: Optional[str] = None
    Banco: Optional[str] = None
    Activo: Optional[bool] = None
    EsAsegurado: Optional[bool] = None
    IdSucursal: Optional[int] = None

class EmpleadoResponse(BaseModel):
    IdUsuario: int
    Ci: str
    PrimerNombre: str
    SegundoNombre: Optional[str] = None
    ApellidoPaterno: str
    ApellidoMaterno: Optional[str] = None
    NombreCompleto: str
    Celular: Optional[str] = None
    IdRol: int
    NombreRol: Optional[str] = None
    Cargo: Optional[str] = None
    Area: Optional[str] = "Rebobinado"
    SueldoBasico: Decimal = Decimal("0.00")
    FechaIngreso: Optional[date] = None
    FechaRetiro: Optional[date] = None
    PorcentajeComisionDefault: Decimal = Decimal("0.00")
    CuentaBancaria: Optional[str] = None
    Banco: Optional[str] = None
    Activo: bool = True
    IsAdmin: bool = False
    EsAsegurado: bool = True
    IdSucursal: Optional[int] = 1

from app.Constants.Branding import BRAND_PRIMARY

# =============================================================================
# MODELOS TURNOS Y HORARIOS
# =============================================================================
class TurnoCrear(BaseModel):
    NombreTurno: str = Field(..., min_length=2, max_length=100)
    HoraInicio: str = Field(..., description="Formato HH:MM:SS o HH:MM")
    HoraFin: str = Field(..., description="Formato HH:MM:SS o HH:MM")
    Area: Optional[str] = "General"
    Color: Optional[str] = BRAND_PRIMARY
    DescripcionTurno: Optional[str] = None

class TurnoActualizar(BaseModel):
    NombreTurno: Optional[str] = None
    HoraInicio: Optional[str] = None
    HoraFin: Optional[str] = None
    Area: Optional[str] = None
    Color: Optional[str] = None
    DescripcionTurno: Optional[str] = None

class TurnoResponse(BaseModel):
    IdTurno: int
    NombreTurno: str
    HoraInicio: str
    HoraFin: str
    Area: Optional[str] = "General"
    Color: Optional[str] = BRAND_PRIMARY
    DescripcionTurno: Optional[str] = None

# =============================================================================
# CRONOGRAMA DE TURNOS (ASIGNACIÓN)
# =============================================================================
class AsignacionTurnoCrear(BaseModel):
    IdUsuario: int
    IdTurno: int
    Fecha: date
    Area: Optional[str] = None
    Observacion: Optional[str] = None

class AsignacionTurnoBatch(BaseModel):
    Asignaciones: List[AsignacionTurnoCrear]

# =============================================================================
# MARCAS BIOMÉTRICAS Y ASISTENCIA
# =============================================================================
class MarcaBiometricaCrear(BaseModel):
    IdUsuario: int
    FechaHoraMarca: datetime
    TipoMarca: str = Field(..., pattern="^(Entrada|Salida)$")
    OrigenDatos: Optional[str] = "Manual"
    IdDispositivo: Optional[str] = "NG-ECO-01"

class ImportacionBiometricoItem(BaseModel):
    CodigoUsuario: Optional[str] = Field(None, description="AC-No, UserID o CI del biometrico")
    Identificador: Optional[str] = Field(None, description="Alias para CodigoUsuario")
    FechaHora: str = Field(..., description="YYYY-MM-DD HH:MM:SS")
    Estado: Optional[str] = Field("Auto", description="Entrada, Salida o Auto")
    Tipo: Optional[str] = Field(None, description="Alias para Estado")
    Dispositivo: Optional[str] = "NG-ECO-01"
    IdDispositivo: Optional[str] = Field(None, description="Alias para Dispositivo")

class ImportacionBiometricoRequest(BaseModel):
    Marcas: List[ImportacionBiometricoItem]

class AsistenciaDiariaActualizar(BaseModel):
    IdTurno: Optional[int] = None
    HoraEntrada: Optional[str] = None
    HoraSalida: Optional[str] = None
    MinutosAtraso: Optional[int] = None
    HorasExtraTrabajadas: Optional[Decimal] = None
    EsFalta: Optional[bool] = None
    FaltaJustificada: Optional[bool] = None
    Observacion: Optional[str] = None

# =============================================================================
# CONFIGURACIÓN LABORAL
# =============================================================================
class ConfiguracionLaboralActualizar(BaseModel):
    Valor: Decimal
    Descripcion: Optional[str] = None

class ConfiguracionLaboralResponse(BaseModel):
    IdConfiguracionLaboral: int
    Parametro: str
    Valor: Decimal
    Descripcion: Optional[str] = None
    FechaActualizacion: datetime

# =============================================================================
# PLANILLAS DE SUELDOS Y PAGOS
# =============================================================================
class PeriodoNominaCrear(BaseModel):
    Mes: int = Field(..., ge=1, le=12)
    Anio: int = Field(..., ge=2020, le=2100)
    FechaInicio: date
    FechaFin: date

class PeriodoNominaResponse(BaseModel):
    IdPeriodoNomina: int
    Mes: int
    Anio: int
    FechaInicio: date
    FechaFin: date
    Cerrado: bool
    NombrePeriodo: str

class PlanillaGenerarRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="allow")
    IdPeriodoNomina: Optional[int] = Field(None, alias="id_periodo_nomina")
    TipoPlanilla: str = Field("INTERNA", alias="tipo_planilla", description="'OFICIAL' o 'INTERNA'")
    IdSucursal: Optional[int] = Field(None, alias="id_sucursal")

    @model_validator(mode="before")
    @classmethod
    def resolver_campos(cls, data: Any):
        if isinstance(data, dict):
            if "IdPeriodoNomina" not in data and "id_periodo_nomina" not in data:
                if "id_periodo" in data:
                    data["IdPeriodoNomina"] = data["id_periodo"]
                elif "IdPeriodo" in data:
                    data["IdPeriodoNomina"] = data["IdPeriodo"]
            if "IdSucursal" not in data and "id_sucursal" not in data:
                if "sucursal" in data:
                    data["IdSucursal"] = data["sucursal"]
        return data

class DetallePlanillaActualizar(BaseModel):
    model_config = ConfigDict(extra="allow")

    SueldoBasico: Optional[Decimal] = None
    HaberBasico: Optional[Decimal] = None
    MontoHorasExtra: Optional[Decimal] = None
    HorasExtrasMonto: Optional[Decimal] = None
    HorasExtrasTotal: Optional[Decimal] = None
    MontoComisiones: Optional[Decimal] = None
    TotalBonos: Optional[Decimal] = None
    BonoAntiguedad: Optional[Decimal] = None
    OtrosBonos: Optional[Decimal] = None
    DescuentoAtrasos: Optional[Decimal] = None
    HorasAtraso: Optional[Decimal] = None
    DescuentoFaltas: Optional[Decimal] = None
    DiasFalta: Optional[int] = None
    DiasTrabajados: Optional[int] = None
    DescuentoNoVenta: Optional[Decimal] = None
    HorasTrabajadasAJ: Optional[Decimal] = None
    ValorHora: Optional[Decimal] = None
    AporteAFP: Optional[Decimal] = None
    DescuentoAFP: Optional[Decimal] = None
    Anticipos: Optional[Decimal] = None
    FaltantesVentas: Optional[Decimal] = None
    OtrasDeducciones: Optional[Decimal] = None
    OtrosDescuentos: Optional[Decimal] = None
    AporteNacionalSolidario: Optional[Decimal] = None
    RCIVA: Optional[Decimal] = None
    TotalGanado: Optional[Decimal] = None
    TotalDescuento: Optional[Decimal] = None
    TotalDescuentos: Optional[Decimal] = None
    LiquidoPagable: Optional[Decimal] = None
    Observacion: Optional[str] = None
    Observaciones: Optional[str] = None
    MetodoPago: Optional[str] = None
    Banco: Optional[str] = None
    NroCuenta: Optional[str] = None
    EsAsegurado: Optional[bool] = None
    DetalleHorasJson: Optional[dict] = None

class RegistroHorasExtrasItem(BaseModel):
    IdUsuario: int
    HorasExtrasTotal: Decimal = Decimal("0.00")
    HorasAtraso: Optional[Decimal] = Decimal("0.00")
    DetalleDias: Optional[dict] = None

class RegistroHorasExtrasBatch(BaseModel):
    Items: List[RegistroHorasExtrasItem]

class RegistroDescuentosItem(BaseModel):
    IdUsuario: int
    DiasFalta: Optional[int] = 0
    Anticipos: Optional[Decimal] = Decimal("0.00")
    FaltantesVentas: Optional[Decimal] = Decimal("0.00")
    OtrasDeducciones: Optional[Decimal] = Decimal("0.00")

class RegistroDescuentosBatch(BaseModel):
    Items: List[RegistroDescuentosItem]

class PlanillaAprobarRequest(BaseModel):
    Observacion: Optional[str] = None


# =============================================================================
# FINIQUITOS LABORALES (MINISTERIO DE TRABAJO)
# =============================================================================
class FiniquitoCalcularRequest(BaseModel):
    IdUsuario: int
    FechaRetiro: date
    MotivoRetiro: Optional[str] = "Retiro Voluntario"
    Sueldo1: Optional[Decimal] = None
    Sueldo2: Optional[Decimal] = None
    Sueldo3: Optional[Decimal] = None
    IncluirAguinaldoDuodecimas: bool = True
    IncluirVacacionDuodecimas: bool = False
    Deducciones: Optional[Decimal] = Decimal("0.00")

class FiniquitoResponse(BaseModel):
    IdFiniquito: Optional[int] = None
    IdUsuario: int
    NombreCompleto: str
    Ci: str
    Cargo: Optional[str] = None
    FechaIngreso: date
    FechaRetiro: date
    MotivoRetiro: str
    Anios: int
    Meses: int
    Dias: int
    Sueldo1: Decimal
    Sueldo2: Decimal
    Sueldo3: Decimal
    SueldoPromedio: Decimal
    MontoIndemnizacion: Decimal
    AguinaldoDuodecimas: Decimal
    VacacionDuodecimas: Decimal
    Desahucios: Decimal
    Deducciones: Decimal
    MontoTotal: Decimal
    MontoTotalLiteral: str
    AprobadoPorGerencia: bool
    FechaCalculo: datetime


# =============================================================================
# DEDUCCIONES COMPARTIDAS POR NO VENTA Y FALTANTES
# =============================================================================
class RegistrarNoVentaRequest(BaseModel):
    Concepto: str = Field(..., min_length=3, max_length=255)
    MontoTotal: Decimal = Field(..., gt=0)
    ResponsablesIds: List[int] = Field(..., min_length=1)
    FechaIncidente: Optional[date] = None
    IdSucursal: Optional[int] = None

class DetalleNoVentaItem(BaseModel):
    IdUsuario: int
    NombreCompleto: str
    CuotaDescuento: Decimal
    Aplicado: bool

class NoVentaResponse(BaseModel):
    Id: int
    Concepto: str
    MontoTotal: Decimal
    NumResponsables: int
    CuotaIndividual: Decimal
    FechaIncidente: date
    Estado: str
    Detalles: List[DetalleNoVentaItem]


# =============================================================================
# IMPORTACIÓN EXCEL ASISTENCIA DON OSVALDO
# =============================================================================
class ImportacionExcelOsvaldoResponse(BaseModel):
    TotalFilasProcesadas: int
    TotalEmpleadosAfectados: int
    TotalHorasComputadas: Decimal
    TotalDiasFaltados: int
    DetallePorEmpleado: List[dict]
