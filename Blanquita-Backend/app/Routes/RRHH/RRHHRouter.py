from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from datetime import date
from typing import Optional

from app.Config.supabase import get_db
from app.Auth.Dependencies import require_admin_db
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.core.cache import memory_cache, aplicar_headers_cache
from app.Services.RRHH.RRHHService import RRHHService
from app.Models.RRHH.RRHHModel import (
    EmpleadoActualizar,
    TurnoCrear,
    TurnoActualizar,
    AsignacionTurnoCrear,
    AsignacionTurnoBatch,
    MarcaBiometricaCrear,
    ImportacionBiometricoRequest,
    AsistenciaDiariaActualizar,
    ConfiguracionLaboralActualizar,
    PeriodoNominaCrear,
    PlanillaGenerarRequest,
    DetallePlanillaActualizar,
    PlanillaAprobarRequest,
    FiniquitoCalcularRequest,
    RegistrarNoVentaRequest,
    RegistroHorasExtrasBatch,
    RegistroDescuentosBatch
)

RRHHRouter = APIRouter(
    prefix="/rrhh",
    tags=["Recursos Humanos & Biométrico"],
    dependencies=[Depends(require_admin_db)]
)


def _invalidar_cache_rrhh() -> None:
    memory_cache.invalidate_prefix("dashboard:rrhh:")
    memory_cache.invalidate_prefix("gerencia:")


# =============================================================================
# DASHBOARD RESUMEN
# =============================================================================
@RRHHRouter.get("/resumen")
def ObtenerResumen(
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ObtenerResumenKPIs(alcance.sucursal_efectiva)


@RRHHRouter.get("/inicio-resumen")
def ObtenerInicioRRHHResumen(
    response: Response,
    fecha: Optional[date] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consolida KPIs RRHH, empleados activos, asistencia del día y turnos en 1 petición."""
    from app.utils.fechas import fecha_actual_bolivia

    sid = alcance.sucursal_efectiva
    hoy = fecha or fecha_actual_bolivia()
    cache_key = f"dashboard:rrhh:{sid or 'todas'}:{hoy}"
    if not force_refresh:
        cached = memory_cache.get(cache_key)
        if cached is not None:
            aplicar_headers_cache(response, True, 60)
            return cached

    service = RRHHService(db)
    resultado = {
        "resumen": service.ObtenerResumenKPIs(sid),
        "empleados": service.ListarEmpleados("", "TODAS", True, None, sid),
        "asistencia_hoy": service.ListarAsistencias(fecha_inicio=hoy, fecha_fin=hoy, id_sucursal=sid),
        "turnos": service.ListarTurnos(),
    }
    memory_cache.set(cache_key, resultado, ttl=60)
    aplicar_headers_cache(response, False, 60)
    return resultado

# =============================================================================
# EMPLEADOS & DATOS LABORALES
# =============================================================================
@RRHHRouter.get("/empleados")
def ListarEmpleados(
    busqueda: str = "",
    area: str = "",
    activo: Optional[bool] = None,
    es_asegurado: Optional[bool] = None,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ListarEmpleados(busqueda, area, activo, es_asegurado, alcance.sucursal_efectiva)

@RRHHRouter.get("/empleados/simple")
def ListarEmpleadosSimple(
    area: str = "",
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ListarEmpleadosSimple(area, alcance.sucursal_efectiva)

@RRHHRouter.get("/empleados/{id_usuario}")
def ObtenerEmpleado(
    id_usuario: int,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    emp = service.ObtenerEmpleado(id_usuario)
    alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    return emp

@RRHHRouter.put("/empleados/{id_usuario}")
def ActualizarEmpleado(
    id_usuario: int,
    datos: EmpleadoActualizar,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    emp = service.ObtenerEmpleado(id_usuario)
    alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    if datos.IdSucursal is not None:
        alcance.validar_escritura(datos.IdSucursal, nombre_recurso="sucursal_empleado")
    res = service.ActualizarEmpleado(id_usuario, datos.dict(exclude_unset=True))
    _invalidar_cache_rrhh()
    return res

# =============================================================================
# TURNOS & HORARIOS
# =============================================================================
@RRHHRouter.get("/turnos")
def ListarTurnos(area: str = "", db: Session = Depends(get_db)):
    service = RRHHService(db)
    return service.ListarTurnos(area)

@RRHHRouter.post("/turnos", status_code=status.HTTP_201_CREATED)
def CrearTurno(datos: TurnoCrear, db: Session = Depends(get_db)):
    service = RRHHService(db)
    res = service.CrearTurno(datos.dict())
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.put("/turnos/{id_turno}")
def ActualizarTurno(id_turno: int, datos: TurnoActualizar, db: Session = Depends(get_db)):
    service = RRHHService(db)
    res = service.ActualizarTurno(id_turno, datos.dict(exclude_unset=True))
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.delete("/turnos/{id_turno}")
def EliminarTurno(id_turno: int, db: Session = Depends(get_db)):
    service = RRHHService(db)
    service.EliminarTurno(id_turno)
    _invalidar_cache_rrhh()
    return {"mensaje": "Turno eliminado correctamente"}

# =============================================================================
# CRONOGRAMA DE TURNOS (MATRIZ SEMANAL)
# =============================================================================
@RRHHRouter.get("/cronograma")
def ObtenerCronograma(
    fecha_inicio: date,
    fecha_fin: date,
    area: str = "",
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ObtenerCronograma(fecha_inicio, fecha_fin, area, alcance.sucursal_efectiva)

@RRHHRouter.post("/cronograma/asignar")
def AsignarTurno(
    datos: AsignacionTurnoCrear,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    emp = service.ObtenerEmpleado(datos.IdUsuario)
    alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    res = service.AsignarTurno(
        id_usuario=datos.IdUsuario,
        id_turno=datos.IdTurno,
        fecha=datos.Fecha,
        area=datos.Area or "",
        observacion=datos.Observacion or ""
    )
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.post("/cronograma/asignar-batch")
def AsignarTurnosBatch(
    datos: AsignacionTurnoBatch,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    for item in datos.Asignaciones:
        emp = service.ObtenerEmpleado(item.IdUsuario)
        alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    res = service.AsignarTurnosBatch([item.dict() for item in datos.Asignaciones])
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.delete("/cronograma/desasignar")
def DesasignarTurno(
    id_usuario: int,
    fecha: date,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    emp = service.ObtenerEmpleado(id_usuario)
    alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    service.DesasignarTurno(id_usuario, fecha)
    _invalidar_cache_rrhh()
    return {"mensaje": "Turno desasignado correctamente"}

# =============================================================================
# CONTROL DE ASISTENCIA & BIOMÉTRICO
# =============================================================================
@RRHHRouter.get("/asistencia")
def ListarAsistencias(
    fecha_inicio: Optional[date] = None,
    fecha_fin: Optional[date] = None,
    id_usuario: Optional[int] = None,
    area: str = "",
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ListarAsistencias(fecha_inicio, fecha_fin, id_usuario, area, alcance.sucursal_efectiva)

@RRHHRouter.put("/asistencia/{id_asistencia}")
def ActualizarAsistencia(
    id_asistencia: int,
    datos: AsistenciaDiariaActualizar,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.ActualizarAsistencia(id_asistencia, datos.dict(exclude_unset=True))
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.post("/asistencia/marca-manual")
def RegistrarMarcaManual(datos: MarcaBiometricaCrear, db: Session = Depends(get_db)):
    service = RRHHService(db)
    res = service.RegistrarMarcaManual(
        id_usuario=datos.IdUsuario,
        fecha_hora=datos.FechaHoraMarca,
        tipo_marca=datos.TipoMarca,
        origen=datos.OrigenDatos or "Manual",
        id_disp=datos.IdDispositivo or "WEB-ADMIN"
    )
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.post("/biometrico/importar")
def ImportarBiometrico(datos: ImportacionBiometricoRequest, db: Session = Depends(get_db)):
    service = RRHHService(db)
    res = service.ImportarMarcacionesBiometrico([item.dict() for item in datos.Marcas])
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.get("/biometrico/marcas")
def ListarMarcasBiometricas(
    fecha_inicio: date,
    fecha_fin: date,
    id_usuario: Optional[int] = None,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    return service.repository.ListarMarcasBiometricas(fecha_inicio, fecha_fin, id_usuario)

class FormulaPlanillaCrearPayload(BaseModel):
    codigo: str = Field(..., min_length=1, max_length=60)
    nombre: str = Field(..., min_length=1, max_length=140)
    tipo_personal: str = Field("AMBOS", max_length=20)
    categoria: str = Field("CALCULO", max_length=30)
    expresion: str = Field(..., min_length=1)
    descripcion: Optional[str] = None
    activa: bool = True
    orden: int = 10


class FormulaPlanillaActualizarPayload(BaseModel):
    codigo: Optional[str] = Field(None, min_length=1, max_length=60)
    nombre: Optional[str] = Field(None, min_length=1, max_length=140)
    tipo_personal: Optional[str] = Field(None, max_length=20)
    categoria: Optional[str] = Field(None, max_length=30)
    expresion: Optional[str] = Field(None, min_length=1)
    descripcion: Optional[str] = None
    activa: Optional[bool] = None
    orden: Optional[int] = None


# =============================================================================
# CONFIGURACIÓN LABORAL
# =============================================================================
@RRHHRouter.get("/configuracion")
def ListarConfiguracion(db: Session = Depends(get_db)):
    service = RRHHService(db)
    return service.ListarConfiguracion()

@RRHHRouter.put("/configuracion/lote")
def ActualizarConfiguracionLote(
    payload: dict,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    parametros = payload.get("parametros") if isinstance(payload, dict) else []
    res = service.ActualizarConfiguracionLote(parametros or [])
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.put("/configuracion/{id_config}")
def ActualizarConfiguracion(
    id_config: int,
    datos: ConfiguracionLaboralActualizar,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.ActualizarConfiguracion(id_config, datos.Valor, datos.Descripcion)
    _invalidar_cache_rrhh()
    return res


# =============================================================================
# FÓRMULAS EDITABLES DE PLANILLA
# =============================================================================
@RRHHRouter.get("/formulas")
def ListarFormulasPlanilla(
    tipo_personal: Optional[str] = Query(None, description="Filtrar por INTERNO, EXTERNO o AMBOS"),
    solo_activas: Optional[bool] = Query(None, description="Si es true, retorna solo fórmulas activas"),
    db: Session = Depends(get_db),
):
    service = RRHHService(db)
    return service.ListarFormulasPlanilla(tipo_personal=tipo_personal, solo_activas=solo_activas)


@RRHHRouter.post("/formulas", status_code=status.HTTP_201_CREATED)
def CrearFormulaPlanilla(
    datos: FormulaPlanillaCrearPayload,
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    service = RRHHService(db)
    res = service.CrearFormulaPlanilla(datos.model_dump(), usuario_actual["IdUsuario"])
    _invalidar_cache_rrhh()
    return res


@RRHHRouter.put("/formulas/{id_formula}")
def ActualizarFormulaPlanilla(
    id_formula: int,
    datos: FormulaPlanillaActualizarPayload,
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    service = RRHHService(db)
    res = service.ActualizarFormulaPlanilla(id_formula, datos.model_dump(exclude_unset=True), usuario_actual["IdUsuario"])
    _invalidar_cache_rrhh()
    return res


@RRHHRouter.delete("/formulas/{id_formula}")
def EliminarFormulaPlanilla(
    id_formula: int,
    solo_desactivar: bool = Query(False, description="Si es true, solo marca la fórmula como inactiva"),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    service = RRHHService(db)
    res = service.EliminarFormulaPlanilla(id_formula, usuario_actual["IdUsuario"], solo_desactivar=solo_desactivar)
    _invalidar_cache_rrhh()
    return res

# =============================================================================
# PERIODOS DE NÓMINA & PLANILLAS DE SUELDOS
# =============================================================================
@RRHHRouter.get("/periodos")
def ListarPeriodos(db: Session = Depends(get_db)):
    service = RRHHService(db)
    return service.ListarPeriodos()

@RRHHRouter.post("/periodos", status_code=status.HTTP_201_CREATED)
def CrearPeriodo(datos: PeriodoNominaCrear, db: Session = Depends(get_db)):
    service = RRHHService(db)
    return service.CrearPeriodo(datos.Mes, datos.Anio, datos.FechaInicio, datos.FechaFin)

@RRHHRouter.get("/planillas/{id_periodo}")
def ObtenerPlanilla(
    id_periodo: int,
    tipo_planilla: Optional[str] = None,
    id_sucursal: Optional[int] = None,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if id_sucursal:
        alcance.validar_recurso(id_sucursal, nombre_recurso="planilla")
        id_suc = id_sucursal
    else:
        id_suc = alcance.sucursal_efectiva
    service = RRHHService(db)
    pl = service.ObtenerPlanillaPeriodo(id_periodo, tipo_planilla, id_suc)
    if not pl:
        return {"mensaje": "No se ha generado planilla para este periodo aún", "generada": False}
    return pl

@RRHHRouter.post("/planillas/generar")
def GenerarPlanilla(
    datos: PlanillaGenerarRequest,
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if not datos.IdPeriodoNomina:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="IdPeriodoNomina es obligatorio para generar la planilla"
        )
    datos.IdSucursal = alcance.validar_escritura(datos.IdSucursal, nombre_recurso="sucursal_planilla")
    service = RRHHService(db)
    res = service.GenerarPlanilla(
        datos.IdPeriodoNomina,
        usuario_actual["IdUsuario"],
        datos.TipoPlanilla,
        datos.IdSucursal
    )
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.put("/planillas/detalle/{id_detalle}")
def EditarDetallePlanilla(
    id_detalle: int,
    datos: DetallePlanillaActualizar,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.EditarDetallePlanilla(id_detalle, datos.dict(exclude_unset=True))
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.post("/planillas/{id_planilla}/aprobar")
def AprobarPlanilla(
    id_planilla: int,
    datos: PlanillaAprobarRequest,
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.AprobarPlanilla(id_planilla, usuario_actual["IdUsuario"], datos.Observacion or "")
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.get("/planillas/boleta/{id_detalle}")
def ObtenerBoletaPago(
    id_detalle: int,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    boleta = service.GenerarBoletaPago(id_detalle)
    if boleta and "IdUsuario" in boleta:
        emp = service.repository.ObtenerEmpleadoPorId(boleta["IdUsuario"])
        alcance.validar_recurso(emp.get("IdSucursal") if emp else None, nombre_recurso="boleta_pago", responder_404=True)
    return boleta

@RRHHRouter.get("/planillas/boleta/{id_detalle}/doble")
def ObtenerBoletaPagoDoble(
    id_detalle: int,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    boleta = service.GenerarPapeletaPagoDoble(id_detalle)
    if boleta and "IdUsuario" in boleta:
        emp = service.repository.ObtenerEmpleadoPorId(boleta["IdUsuario"])
        alcance.validar_recurso(emp.get("IdSucursal") if emp else None, nombre_recurso="boleta_pago", responder_404=True)
    return boleta

@RRHHRouter.get("/planillas/{id_planilla}/boletas")
def ObtenerTodasLasBoletasPlanilla(
    id_planilla: int,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    return service.GenerarBoletasPlanilla(id_planilla)

@RRHHRouter.get("/planillas/{id_planilla}/resumen-bancos")
def ObtenerResumenBancosPlanilla(
    id_planilla: int,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    return service.ObtenerResumenBancario(id_planilla)

@RRHHRouter.post("/planillas/{id_planilla}/horas-extras-lote")
def ActualizarHorasExtrasLote(
    id_planilla: int,
    datos: RegistroHorasExtrasBatch,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.ActualizarHorasExtrasBatch(id_planilla, [item.dict() for item in datos.Items])
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.post("/planillas/{id_planilla}/descuentos-lote")
def ActualizarDescuentosLote(
    id_planilla: int,
    datos: RegistroDescuentosBatch,
    db: Session = Depends(get_db)
):
    service = RRHHService(db)
    res = service.ActualizarDescuentosBatch(id_planilla, [item.dict() for item in datos.Items])
    _invalidar_cache_rrhh()
    return res



# =============================================================================
# FINIQUITOS LABORALES (MINISTERIO DE TRABAJO)
# =============================================================================
@RRHHRouter.post("/finiquitos/calcular")
def CalcularFiniquito(
    datos: FiniquitoCalcularRequest,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    emp = service.ObtenerEmpleado(datos.IdUsuario)
    alcance.validar_recurso(emp.get("IdSucursal"), nombre_recurso="empleado", responder_404=True)
    res = service.CalcularYRegistrarFiniquito(datos)
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.get("/finiquitos")
def ListarFiniquitos(
    id_usuario: Optional[int] = None,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    return service.ListarFiniquitos(id_usuario, alcance.sucursal_efectiva)

@RRHHRouter.get("/finiquitos/{id_finiquito}")
def ObtenerFiniquito(
    id_finiquito: int,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    service = RRHHService(db)
    fin = service.ObtenerFiniquito(id_finiquito)
    if not fin:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Finiquito no encontrado")
    emp = service.repository.ObtenerEmpleadoPorId(fin.get("IdUsuario"))
    alcance.validar_recurso(emp.get("IdSucursal") if emp else None, nombre_recurso="finiquito", responder_404=True)
    return fin


# =============================================================================
# DEDUCCIONES COMPARTIDAS POR NO VENTA Y FALTANTES
# =============================================================================
@RRHHRouter.post("/no-venta")
def RegistrarNoVenta(
    datos: RegistrarNoVentaRequest,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    datos.IdSucursal = alcance.validar_escritura(datos.IdSucursal, nombre_recurso="sucursal_no_venta")
    service = RRHHService(db)
    res = service.RegistrarNoVenta(datos)
    _invalidar_cache_rrhh()
    return res

@RRHHRouter.get("/no-venta")
def ListarNoVenta(
    id_sucursal: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sid = None
    if id_sucursal is not None and str(id_sucursal).strip().lower() not in ("todas", "all", "null", ""):
        try:
            sid = int(id_sucursal)
            alcance.validar_recurso(sid, nombre_recurso="sucursal_no_venta")
        except ValueError:
            sid = alcance.sucursal_efectiva
    else:
        sid = alcance.sucursal_efectiva

    service = RRHHService(db)
    return service.ListarDeudasNoVenta(sid)


# =============================================================================
# IMPORTACIÓN EXCEL ASISTENCIA MENSUAL
# =============================================================================
@RRHHRouter.post("/asistencias/importar-excel")
@RRHHRouter.post("/asistencias/importar-excel-osvaldo")
async def ImportarExcelOsvaldo(
    file: UploadFile = File(...),
    mes: int = Query(..., ge=1, le=12),
    anio: int = Query(..., ge=2020, le=2100),
    id_sucursal: Optional[int] = None,
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    id_suc = alcance.validar_escritura(id_sucursal, nombre_recurso="importar_asistencia")
    service = RRHHService(db)
    contenido = await file.read()
    res = service.ImportarAsistenciaExcelOsvaldo(contenido, mes, anio, id_suc)
    _invalidar_cache_rrhh()
    return res


@RRHHRouter.get("/asistencias/plantilla-excel-osvaldo")
def DescargarPlantillaExcelOsvaldo(
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """Genera una plantilla .xlsx con CIs reales de empleados para demostrar la importación mensual de asistencia."""
    import io
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    from fastapi.responses import Response

    service = RRHHService(db)
    empleados = service.repository.ListarEmpleados(activo=True, id_sucursal=alcance.sucursal_efectiva)[:6]
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Asistencia_Mensual_Demo"

    headers = ["CI", "Empleado", "Area", "HORAS TRABAJADAS"]
    ws.append(headers)
    fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    font = Font(color="FFFFFF", bold=True, size=10)
    for col_idx in range(1, len(headers) + 1):
        c = ws.cell(row=1, column=col_idx)
        c.fill = fill
        c.font = font

    valores_demo = [192, 184, -2, 200, 176, -1]
    if empleados:
        for idx, emp in enumerate(empleados):
            ws.append([
                str(emp.get("Ci") or ""),
                emp.get("NombreCompleto") or f"{emp.get('PrimerNombre', '')} {emp.get('ApellidoPaterno', '')}".strip(),
                emp.get("AreaTrabajo") or "Planta",
                valores_demo[idx % len(valores_demo)],
            ])
    else:
        ws.append(["8001010", "Mateo Morales Ramos", "Rebobinado", 192])
        ws.append(["8003010", "Roberto Flores Terán", "Servilletas", -2])

    for col in ws.columns:
        max_len = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 34)

    buf = io.BytesIO()
    wb.save(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="plantilla_demo_asistencia_osvaldo.xlsx"'},
    )
