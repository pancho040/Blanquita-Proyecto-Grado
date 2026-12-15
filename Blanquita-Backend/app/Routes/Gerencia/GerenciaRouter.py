import os
import logging
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, Request, status, Header, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import require_role, get_current_user
from app.Auth.PermisosUsuario import obtener_permisos_usuario, tiene_permiso_ruta_backend
from app.Constants.Roles import ROL_GERENTE_GENERAL, ROL_CONTADOR
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.core.cache import memory_cache, aplicar_headers_cache
from app.Services.Gerencia.GerenciaService import GerenciaService
from app.Services.Gerencia.GerenciaAnalyticsService import GerenciaAnalyticsService
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException
from app.Models.Gerencia.GerenciaModel import (
    BuscadorGlobalResponse,
    KPIsEjecutivosResponse,
    DashboardEjecutivoResponse,
    RegistrarFirmaSelloRequest,
    FirmaSelloResponse,
    ConciliarBancoRequest,
    ReporteConsolidadoPlantaResponse
)

logger = logging.getLogger(__name__)

def require_gerencia_acceso(
    request: Request,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Permite acceso a Gerencia General, Contabilidad, Administradores (IsAdmin) o permiso personalizado."""
    if usuario_actual.get("IsAdmin") or usuario_actual.get("IdRol") in (ROL_GERENTE_GENERAL, ROL_CONTADOR):
        return usuario_actual
    permisos_data = obtener_permisos_usuario(usuario_actual["IdUsuario"], db)
    if tiene_permiso_ruta_backend(permisos_data, request.url.path):
        return usuario_actual
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="No tienes permisos para realizar esta acción",
    )


router = APIRouter(
    prefix="/gerencia",
    tags=["Gerencia General"],
    dependencies=[Depends(require_gerencia_acceso)]
)


@router.get("/buscar-reporte", response_model=BuscadorGlobalResponse)
def buscar_reporte_global(
    codigo: str = Query(..., description="Código numérico o identificador de documento"),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Buscador Global Rápido por Código.
    Localiza al instante el documento exacto (nota de venta, vale de caja chica, abono de cliente o pedido mayorista).
    """
    service = GerenciaService(db)
    return service.BuscarReporteOGlobal(codigo, alcance.sucursal_efectiva)


@router.get("/kpis-ejecutivos", response_model=KPIsEjecutivosResponse)
def obtener_kpis_ejecutivos(
    response: Response,
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Panel de Control Ejecutivo de Gerencia.
    Consolida en tiempo real ventas del día, mora de clientes, vales de caja chica por autorizar y saldos bancarios.
    """
    service = GerenciaService(db)
    res = service.ObtenerKPIsEjecutivos(alcance.sucursal_efectiva, force_refresh=force_refresh)
    aplicar_headers_cache(response, service.last_cache_hit, 45)
    return res


@router.get("/dashboard-ejecutivo", response_model=DashboardEjecutivoResponse)
def obtener_dashboard_ejecutivo(
    response: Response,
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal (solo alcance multisede)"),
    dias: int = Query(7, ge=7, le=30, description="Días de histórico para serie diaria y flujo"),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Endpoint consolidado de Gerencia General (1 sola petición).
    Entrega métricas de ventas, serie diaria, liquidez bancaria BOB/USD, caja física,
    CxC/morosidad, CxP, logística diaria, RRHH, comparativo entre sucursales, alertas y firmas.
    """
    sid = (
        alcance.sucursal_efectiva
        if alcance.sucursal_efectiva is not None
        else (id_sucursal if alcance.puede_ver_todas else None)
    )
    service = GerenciaService(db)
    res = service.ObtenerDashboardEjecutivo(id_sucursal=sid, dias=dias, force_refresh=force_refresh)
    aplicar_headers_cache(response, res.meta_cache.hit, 60)
    return res


@router.get("/admin-resumen")
def obtener_admin_dashboard_resumen(
    response: Response,
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consolida los 9 bloques del Dashboard Gerencial/Admin en 1 sola petición."""
    from sqlalchemy import text
    from app.Auth.AlcanceSucursal import obtener_caja_para_alcance
    from app.Services.Contabilidad.TesoreriaService import TesoreriaService
    from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
    from app.Services.Contabilidad.CuentasPagarService import CuentasPagarService
    from app.Services.RRHH.RRHHService import RRHHService
    from app.Services.Logistica.RutaService import RutaService
    from app.utils.fechas import fecha_actual_bolivia

    sid = alcance.sucursal_efectiva
    cache_key = f"gerencia:admin_resumen:{sid or 'todas'}"
    if not force_refresh:
        cached = memory_cache.get(cache_key)
        if cached is not None:
            aplicar_headers_cache(response, True, 45)
            return cached

    tesoreria = TesoreriaService(db)

    filtro_cxc = 'AND "IdSucursal" = :id_s' if sid else ""
    params = {"id_s": sid} if sid else {}
    sql_kpis = f"""
        SELECT 
            COALESCE(SUM(CASE WHEN "Moneda" = 'BOB' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosBOB",
            COALESCE(SUM(CASE WHEN "Moneda" = 'USD' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosUSD",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaPagarProveedor" WHERE "SaldoPendiente" > 0) as "TotalCuentasPagar",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaCobrar" WHERE "SaldoPendiente" > 0 {filtro_cxc}) as "TotalCuentasCobrar"
        FROM "CuentaBancariaEmpresa";
    """
    row = tesoreria.repo.caller.LlamarUnRegistro(sql_kpis, params) or {}
    kpis_tesoreria = {
        "TotalBancosBOB": float(row.get("TotalBancosBOB", 0.0)),
        "TotalBancosUSD": float(row.get("TotalBancosUSD", 0.0)),
        "TotalCuentasPagar": float(row.get("TotalCuentasPagar", 0.0)),
        "TotalCuentasCobrar": float(row.get("TotalCuentasCobrar", 0.0)),
    }

    bancos = []
    if alcance.puede_ver_todas:
        try:
            bancos = [c for c in tesoreria.ListarCuentasBancarias() if c.get("Activa", True)]
            for b in bancos:
                b.setdefault("TipoMoneda", b.get("Moneda", "BOB"))
                if not b.get("TipoMoneda"):
                    b["TipoMoneda"] = b.get("Moneda") or "BOB"
        except Exception:
            bancos = []

    try:
        if sid is not None:
            id_caja_eff = obtener_caja_para_alcance(db, alcance)["IdCaja"]
        else:
            id_caja_eff = 1
        caja = tesoreria.ObtenerEstadoCajaActual(id_caja_eff)
    except Exception:
        caja = None

    if isinstance(caja, dict):
        detalle_caja = caja.get("Detalle") or {}
        caja_abierta = bool(caja.get("CajaAbierta", False))
        saldo_teorico = float(detalle_caja.get("SaldoTeorico") or 0.0) if isinstance(detalle_caja, dict) else 0.0
        caja.setdefault("SaldoActual", saldo_teorico)
        caja.setdefault("Cerrado", not caja_abierta)
    else:
        caja = {
            "CajaAbierta": False,
            "Detalle": None,
            "SaldoActual": 0.0,
            "Cerrado": True,
        }

    try:
        cartera = CuentasCobrarService(db).ObtenerResumenCartera(sid)
    except Exception:
        cartera = None

    kpis_cxp = None
    if alcance.puede_ver_todas:
        try:
            sql_cxp = """
                SELECT 
                    COALESCE(SUM("SaldoPendiente"), 0) as "TotalDeuda",
                    COUNT(*) as "TotalCuentas",
                    COUNT(CASE WHEN "SaldoPendiente" > 0 THEN 1 END) as "FacturasPendientes",
                    COUNT(CASE WHEN "SaldoPendiente" > 0 AND "FechaRecepcion" < CURRENT_DATE - INTERVAL '30 days' THEN 1 END) as "FacturasVencidas",
                    COUNT(DISTINCT CASE WHEN "SaldoPendiente" > 0 THEN "IdProveedor" END) as "ProveedoresConDeuda",
                    (SELECT COUNT(*) FROM "Proveedor") as "TotalProveedores"
                FROM "CuentaPagarProveedor";
            """
            res_cxp = CuentasPagarService(db).repo.caller.LlamarUnRegistro(sql_cxp)
            if res_cxp:
                total_deuda = float(res_cxp.get("TotalDeuda", 0.0))
                kpis_cxp = {
                    "TotalDeuda": total_deuda,
                    "TotalSaldoPendiente": total_deuda,
                    "TotalPorPagar": total_deuda,
                    "TotalCuentas": int(res_cxp.get("TotalCuentas", 0)),
                    "FacturasPendientes": int(res_cxp.get("FacturasPendientes", 0)),
                    "FacturasVencidas": int(res_cxp.get("FacturasVencidas", 0)),
                    "ProveedoresConDeuda": int(res_cxp.get("ProveedoresConDeuda", 0)),
                    "TotalProveedores": int(res_cxp.get("TotalProveedores", 0)),
                }
        except Exception:
            kpis_cxp = None

    try:
        rrhh = RRHHService(db).ObtenerResumenKPIs(sid)
    except Exception:
        rrhh = None

    ruta_srv = RutaService(db)
    try:
        asignaciones = ruta_srv.ListarAsignaciones(fecha=fecha_actual_bolivia(), id_sucursal=sid) or []
    except Exception:
        asignaciones = []

    try:
        repartidores = ruta_srv.ListarRepartidores(id_sucursal=sid) or []
    except Exception:
        repartidores = []

    auditorias = []
    try:
        where_sql = 'WHERE u."IdSucursal" = :id_s' if sid else ""
        sql_audit = f"""
            SELECT a."IdAuditLog", a."TablaAfectada", a."Accion", a."FechaHora", a."Detalle",
                   u."NombreUsuario", u."NombreCompleto"
            FROM public."AuditLog" a
            LEFT JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario"
            {where_sql}
            ORDER BY a."FechaHora" DESC
            LIMIT 6
        """
        rows_a = db.execute(text(sql_audit), params).mappings().all()
        auditorias = [dict(r) for r in rows_a]
    except Exception:
        auditorias = []

    resultado = {
        "kpis_tesoreria": kpis_tesoreria,
        "bancos": bancos,
        "caja": caja,
        "cartera": cartera,
        "kpis_cxp": kpis_cxp,
        "rrhh": rrhh,
        "asignaciones": asignaciones,
        "repartidores": repartidores,
        "auditorias": auditorias,
    }
    memory_cache.set(cache_key, resultado, ttl=45)
    aplicar_headers_cache(response, False, 45)
    return resultado


REQUIRE_STEPUP_GERENCIA = os.getenv("REQUIRE_STEPUP_GERENCIA", "false").lower() == "true"


@router.post("/firmar-documento", response_model=FirmaSelloResponse)
def firmar_documento_gerencial(
    datos: RegistrarFirmaSelloRequest,
    x_firma_ticket: Optional[str] = Header(None, alias="X-Firma-Ticket"),
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Registro de Firma y Sello Digital de Gerencia.
    Identidad obligatoria extraída del token verificado (usuario_actual).
    Permite autorizaciones ejecutivas con o sin comprobante fotográfico.
    """
    if REQUIRE_STEPUP_GERENCIA:
        token_a_validar = x_firma_ticket if isinstance(x_firma_ticket, str) else None
        if not token_a_validar or not token_a_validar.strip():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "codigo": "STEPUP_REQUERIDO",
                    "mensaje": "Se requiere re-autenticación y MFA para firmar este documento",
                    "detail": "Se requiere re-autenticación y MFA para firmar este documento"
                }
            )

    id_gerente = usuario_actual["IdUsuario"]
    service = GerenciaService(db)
    res = service.RegistrarFirmaGerencial(id_gerente, datos)
    memory_cache.invalidate_prefix("gerencia:")
    memory_cache.invalidate_prefix("dashboard:tesoreria:")
    return res


@router.get("/firmas-historial")
def listar_firmas_historial(
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db)
):
    """
    Historial de firmas y autorizaciones emitidas por Gerencia.
    """
    service = GerenciaService(db)
    return service.ListarFirmasHistorial(limit)


@router.get("/bancos-referenciales")
def listar_bancos_referenciales(
    db: Session = Depends(get_db)
):
    """
    Listado y estado de conciliación de las cuentas bancarias de la empresa.
    """
    service = GerenciaService(db)
    kpis = service.ObtenerKPIsEjecutivos()
    return kpis.bancos


@router.post("/bancos-referenciales/{id_cuenta}/conciliar")
def conciliar_banco_referencial(
    id_cuenta: int,
    datos: ConciliarBancoRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Registro de conciliación manual de saldo en una cuenta bancaria.
    Identidad obligatoria extraída del token verificado.
    """
    id_usuario = usuario_actual["IdUsuario"]
    service = GerenciaService(db)
    res = service.ConciliarBancoReferencial(id_cuenta, datos, id_usuario)
    memory_cache.invalidate_prefix("gerencia:")
    memory_cache.invalidate_prefix("dashboard:tesoreria:")
    return res


@router.get("/reporte-consolidado-planta", response_model=ReporteConsolidadoPlantaResponse)
def obtener_reporte_consolidado_planta(
    db: Session = Depends(get_db)
):
    """
    Reporte Financiero Consolidado de Planta.
    Valoriza en solo lectura el stock de bobinas, rodelas y producto terminado en Sucre sin emitir escritura en planta.
    """
    service = GerenciaService(db)
    return service.ObtenerReporteConsolidadoPlanta()


# =============================================================================
# ANALITICA GERENCIAL CONSOLIDADA SOBRE VISTAS SQL (vw_*)
# =============================================================================

def _resolver_sucursal_analitica(alcance: AlcanceUsuario, id_sucursal: Optional[int]) -> Optional[int]:
    if alcance.sucursal_efectiva is not None:
        return alcance.sucursal_efectiva
    return id_sucursal if alcance.puede_ver_todas else None


@router.get("/analitica/resumen")
def obtener_analitica_resumen(
    response: Response,
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    sid = _resolver_sucursal_analitica(alcance, id_sucursal)
    srv = GerenciaAnalyticsService(db)
    data = srv.obtener_resumen(fecha_inicio, fecha_fin, sid, force_refresh=force_refresh)
    aplicar_headers_cache(response, srv.last_cache_hit, srv.TTL_SEGUNDOS)
    return data


@router.get("/analitica/comercial")
def obtener_analitica_comercial(
    response: Response,
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    sid = _resolver_sucursal_analitica(alcance, id_sucursal)
    srv = GerenciaAnalyticsService(db)
    data = srv.obtener_comercial(fecha_inicio, fecha_fin, sid, force_refresh=force_refresh)
    aplicar_headers_cache(response, srv.last_cache_hit, srv.TTL_SEGUNDOS)
    return data


@router.get("/analitica/tesoreria")
def obtener_analitica_tesoreria(
    response: Response,
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    sid = _resolver_sucursal_analitica(alcance, id_sucursal)
    srv = GerenciaAnalyticsService(db)
    data = srv.obtener_tesoreria(fecha_inicio, fecha_fin, sid, force_refresh=force_refresh)
    aplicar_headers_cache(response, srv.last_cache_hit, srv.TTL_SEGUNDOS)
    return data


@router.get("/analitica/operaciones")
def obtener_analitica_operaciones(
    response: Response,
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    sid = _resolver_sucursal_analitica(alcance, id_sucursal)
    srv = GerenciaAnalyticsService(db)
    data = srv.obtener_operaciones(fecha_inicio, fecha_fin, sid, force_refresh=force_refresh)
    aplicar_headers_cache(response, srv.last_cache_hit, srv.TTL_SEGUNDOS)
    return data


@router.get("/analitica/exportar")
def exportar_analitica_csv(
    tipo: str = Query("ventas", description="ventas|productos|cartera|flujo_caja|logistica|rrhh|cxp"),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    sid = _resolver_sucursal_analitica(alcance, id_sucursal)
    srv = GerenciaAnalyticsService(db)
    filename, content = srv.exportar_csv(tipo, fecha_inicio, fecha_fin, sid)
    return StreamingResponse(
        iter([content.encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
