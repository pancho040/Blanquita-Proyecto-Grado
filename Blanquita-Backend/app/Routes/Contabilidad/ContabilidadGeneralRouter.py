import io
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Auth.Dependencies import require_role
from app.Config.supabase import get_db
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL
from app.Models.Contabilidad.ContabilidadGeneralModel import (
    AsientoManualCrear,
    CierreGestionRequest,
    ConfiguracionCuentaActualizar,
    GenerarHistoricosRequest,
    GestionContableCrear,
    PlanCuentaActualizar,
    PlanCuentaCrear,
    RevertirAsientoRequest,
)
from app.Services.Contabilidad.ContabilidadGeneralService import (
    ContabilidadGeneralService,
    ContabilidadNotFoundError,
    ContabilidadValidationError,
)
from app.Services.Contabilidad.ContabilidadReportesExportService import ContabilidadReportesExportService

ContabilidadGeneralRouter = APIRouter(
    prefix="/contabilidad-general",
    tags=["Contabilidad General"],
)

PERMISOS_CONTABILIDAD_GENERAL = [ROL_CONTADOR, ROL_GERENTE_GENERAL]


def _uid(usuario: dict) -> int:
    return int(usuario.get("IdUsuario") or usuario.get("id_usuario") or usuario.get("sub") or 1)


def _handle_domain_error(exc: Exception) -> None:
    if isinstance(exc, ContabilidadNotFoundError):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, ContabilidadValidationError):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    raise exc


# =========================================================
# GESTIONES FISCALES Y PERIODOS CONTABLES
# =========================================================
@ContabilidadGeneralRouter.get("/gestiones")
def listar_gestiones(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    return ContabilidadGeneralService(db).ListarGestiones()


@ContabilidadGeneralRouter.post("/gestiones", status_code=status.HTTP_201_CREATED)
def crear_gestion(
    payload: GestionContableCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).CrearGestion(payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/gestiones/{id_gestion}/activar-defecto")
def activar_gestion_por_defecto(
    id_gestion: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).ActivarGestionPorDefecto(id_gestion, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/gestiones/{id_gestion}/cierre")
def cerrar_gestion(
    id_gestion: int,
    payload: CierreGestionRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    suc_aut = alcance.validar_escritura(payload.IdSucursal, "cierre de gestión")
    payload.IdSucursal = suc_aut
    try:
        return ContabilidadGeneralService(db).CerrarGestion(id_gestion, payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.patch("/periodos/{id_periodo}/estado")
def cambiar_estado_periodo(
    id_periodo: int,
    estado: str = Query(..., description="ABIERTO o CERRADO"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).CambiarEstadoPeriodo(id_periodo, estado.upper(), _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


# =========================================================
# PLAN DE CUENTAS Y CONFIGURACIÓN DE CUENTAS AUTOMÁTICAS
# =========================================================
@ContabilidadGeneralRouter.get("/plan-cuentas")
def listar_plan_cuentas(
    solo_activas: bool = Query(False),
    solo_movimiento: bool = Query(False),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    return ContabilidadGeneralService(db).ListarPlanCuentas(
        solo_activas=solo_activas, solo_movimiento=solo_movimiento
    )


@ContabilidadGeneralRouter.post("/plan-cuentas", status_code=status.HTTP_201_CREATED)
def crear_cuenta_contable(
    payload: PlanCuentaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).CrearCuenta(payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.put("/plan-cuentas/{id_cuenta}")
def actualizar_cuenta_contable(
    id_cuenta: int,
    payload: PlanCuentaActualizar,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).ActualizarCuenta(id_cuenta, payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.get("/configuracion-cuentas")
def listar_configuracion_cuentas(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    return ContabilidadGeneralService(db).ListarConfiguracionCuentas()


@ContabilidadGeneralRouter.put("/configuracion-cuentas/{clave}")
def actualizar_configuracion_cuenta(
    clave: str,
    payload: ConfiguracionCuentaActualizar,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
):
    try:
        return ContabilidadGeneralService(db).ActualizarConfiguracionCuenta(
            clave, payload.IdCuentaContable, _uid(usuario)
        )
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


# =========================================================
# ASIENTOS CONTABLES Y LIBRO DIARIO
# =========================================================
@ContabilidadGeneralRouter.get("/asientos")
def listar_asientos(
    id_gestion: Optional[int] = Query(None),
    id_periodo: Optional[int] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    tipo_comprobante: Optional[str] = Query(None),
    estado: Optional[str] = Query(None),
    origen_modulo: Optional[str] = Query(None),
    busqueda: Optional[str] = Query(None),
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    return ContabilidadGeneralService(db).ListarAsientos(
        id_gestion=id_gestion,
        id_periodo=id_periodo,
        id_sucursal=alcance.sucursal_efectiva,
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        tipo_comprobante=tipo_comprobante,
        estado=estado,
        origen_modulo=origen_modulo,
        busqueda=busqueda,
        limit=limit,
        offset=offset,
    )


@ContabilidadGeneralRouter.get("/asientos/{id_asiento}")
def obtener_asiento(
    id_asiento: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    try:
        asiento = ContabilidadGeneralService(db).ObtenerAsientoPorId(id_asiento)
        alcance.validar_recurso(asiento.get("IdSucursal"), "asiento contable", responder_404=False, db=db)
        return asiento
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/asientos", status_code=status.HTTP_201_CREATED)
def crear_asiento_manual(
    payload: AsientoManualCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    payload.IdSucursal = alcance.validar_escritura(payload.IdSucursal, "asiento contable")
    try:
        return ContabilidadGeneralService(db).CrearAsientoManual(payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/asientos/{id_asiento}/contabilizar")
def contabilizar_borrador(
    id_asiento: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    svc = ContabilidadGeneralService(db)
    try:
        actual = svc.ObtenerAsientoPorId(id_asiento)
        alcance.validar_recurso(actual.get("IdSucursal"), "asiento contable", db=db)
        return svc.ContabilizarBorrador(id_asiento, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/asientos/{id_asiento}/revertir")
def revertir_asiento(
    id_asiento: int,
    payload: RevertirAsientoRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    svc = ContabilidadGeneralService(db)
    try:
        actual = svc.ObtenerAsientoPorId(id_asiento)
        alcance.validar_recurso(actual.get("IdSucursal"), "asiento contable", db=db)
        return svc.RevertirAsiento(id_asiento, payload, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.post("/asientos/generar-historicos")
def generar_asientos_historicos(
    payload: Optional[GenerarHistoricosRequest] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    id_suc = payload.IdSucursal if payload and payload.IdSucursal is not None else alcance.sucursal_efectiva
    if id_suc is not None:
        id_suc = alcance.validar_escritura(id_suc, "contabilización histórica")
    try:
        return ContabilidadGeneralService(db).GenerarAsientosHistoricos(id_suc, _uid(usuario))
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


# =========================================================
# LIBROS CONTABLES, ESTADOS FINANCIEROS Y AUXILIAR RCV
# =========================================================
@ContabilidadGeneralRouter.get("/libro-mayor")
def consultar_libro_mayor(
    id_cuenta: int = Query(..., gt=0),
    id_gestion: Optional[int] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    try:
        return ContabilidadGeneralService(db).ObtenerLibroMayor(
            id_cuenta=id_cuenta,
            id_gestion=id_gestion,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            id_sucursal=alcance.sucursal_efectiva,
        )
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)


@ContabilidadGeneralRouter.get("/sumas-saldos")
def consultar_sumas_y_saldos(
    id_gestion: Optional[int] = Query(None),
    id_periodo: Optional[int] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    return ContabilidadGeneralService(db).ObtenerSumasYSaldos(
        id_gestion=id_gestion,
        id_periodo=id_periodo,
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        id_sucursal=alcance.sucursal_efectiva,
    )


@ContabilidadGeneralRouter.get("/estados-financieros")
def consultar_estados_financieros(
    id_gestion: Optional[int] = Query(None),
    id_periodo: Optional[int] = Query(None),
    fecha_corte: Optional[date] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    return ContabilidadGeneralService(db).ObtenerEstadosFinancieros(
        id_gestion=id_gestion,
        id_periodo=id_periodo,
        fecha_corte=fecha_corte,
        fecha_inicio=fecha_inicio,
        id_sucursal=alcance.sucursal_efectiva,
    )


@ContabilidadGeneralRouter.get("/auxiliar-rcv")
def consultar_auxiliar_rcv(
    tipo: str = Query("VENTAS", description="VENTAS o COMPRAS"),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    return ContabilidadGeneralService(db).ObtenerAuxiliarRCV(
        tipo=tipo,
        fecha_inicio=fecha_inicio,
        fecha_fin=fecha_fin,
        id_sucursal=alcance.sucursal_efectiva,
    )


# =========================================================
# EXPORTACIÓN OFICIAL (PDF PARA EMPASTE/NOTARÍA Y EXCEL)
# =========================================================
@ContabilidadGeneralRouter.get("/exportar/{tipo_reporte}")
def exportar_reporte_contable(
    tipo_reporte: str,
    formato: str = Query("pdf", description="pdf o xlsx"),
    id_gestion: Optional[int] = Query(None),
    id_periodo: Optional[int] = Query(None),
    id_cuenta: Optional[int] = Query(None),
    id_asiento: Optional[int] = Query(None),
    tipo_rcv: str = Query("VENTAS"),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    fecha_corte: Optional[date] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD_GENERAL)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    svc = ContabilidadGeneralService(db)
    exp = ContabilidadReportesExportService()
    tr = tipo_reporte.lower()
    fmt = formato.lower()
    suc = alcance.sucursal_efectiva
    sub_suc = f"Sucursal #{suc}" if suc is not None else "Consolidado Multisede"
    sub_fec = f"{fecha_inicio or ''} a {fecha_fin or fecha_corte or 'Corte Vigente'}".strip()
    subtitulo = f"{sub_suc} | {sub_fec}"

    try:
        if tr == "comprobante":
            if not id_asiento:
                raise ContabilidadValidationError("Indique id_asiento para exportar el comprobante.")
            data = svc.ObtenerAsientoPorId(id_asiento)
            alcance.validar_recurso(data.get("IdSucursal"), "comprobante contable", db=db)
            contenido = exp.ExportarComprobantePDF(data) if fmt == "pdf" else exp.ExportarExcel("comprobante", data, subtitulo)
        elif tr == "diario":
            data = svc.ListarAsientos(
                id_gestion=id_gestion, id_periodo=id_periodo, id_sucursal=suc,
                fecha_inicio=fecha_inicio, fecha_fin=fecha_fin, estado="CONTABILIZADO", limit=500, offset=0
            )
            contenido = exp.ExportarLibroDiarioPDF(data, subtitulo) if fmt == "pdf" else exp.ExportarExcel("diario", data, subtitulo)
        elif tr == "mayor":
            if not id_cuenta:
                raise ContabilidadValidationError("Indique id_cuenta para exportar el Libro Mayor.")
            data = svc.ObtenerLibroMayor(id_cuenta, id_gestion, fecha_inicio, fecha_fin, suc)
            contenido = exp.ExportarLibroMayorPDF(data, subtitulo) if fmt == "pdf" else exp.ExportarExcel("mayor", data, subtitulo)
        elif tr == "sumas-saldos":
            data = svc.ObtenerSumasYSaldos(id_gestion, id_periodo, fecha_inicio, fecha_fin, suc)
            contenido = exp.ExportarSumasYSaldosPDF(data, subtitulo) if fmt == "pdf" else exp.ExportarExcel("sumas-saldos", data, subtitulo)
        elif tr in ("resultados", "balance-general"):
            data = svc.ObtenerEstadosFinancieros(id_gestion, id_periodo, fecha_corte, fecha_inicio, suc)
            contenido = exp.ExportarEstadosFinancierosPDF(data, tr, subtitulo) if fmt == "pdf" else exp.ExportarExcel(tr, data, subtitulo)
        elif tr == "rcv":
            data = svc.ObtenerAuxiliarRCV(tipo_rcv, fecha_inicio, fecha_fin, suc)
            contenido = exp.ExportarRCVPDF(data, subtitulo) if fmt == "pdf" else exp.ExportarExcel("rcv", data, subtitulo)
        else:
            raise ContabilidadValidationError(f"Tipo de reporte '{tipo_reporte}' no soportado.")
    except (ContabilidadValidationError, ContabilidadNotFoundError) as exc:
        _handle_domain_error(exc)

    ext = "pdf" if fmt == "pdf" else "xlsx"
    media = "application/pdf" if ext == "pdf" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return StreamingResponse(
        io.BytesIO(contenido),
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="blanquita_{tr}_{date.today().isoformat()}.{ext}"'},
    )
