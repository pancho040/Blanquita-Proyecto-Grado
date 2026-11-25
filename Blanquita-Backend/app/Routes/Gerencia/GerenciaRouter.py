import os
import logging
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status, Header
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import require_role, get_current_user
from app.Constants.Roles import ROL_GERENTE_GENERAL, ROL_CONTADOR
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Services.Gerencia.GerenciaService import GerenciaService
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException
from app.Models.Gerencia.GerenciaModel import (
    BuscadorGlobalResponse,
    KPIsEjecutivosResponse,
    RegistrarFirmaSelloRequest,
    FirmaSelloResponse,
    ConciliarBancoRequest,
    ReporteConsolidadoPlantaResponse
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/gerencia",
    tags=["Gerencia General"],
    dependencies=[Depends(require_role([ROL_GERENTE_GENERAL, ROL_CONTADOR]))]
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
    db: Session = Depends(get_db),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Panel de Control Ejecutivo de Gerencia.
    Consolida en tiempo real ventas del día, mora de clientes, vales de caja chica por autorizar y saldos bancarios.
    """
    service = GerenciaService(db)
    return service.ObtenerKPIsEjecutivos(alcance.sucursal_efectiva)


@router.get("/admin-resumen")
def obtener_admin_dashboard_resumen(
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
        except Exception:
            bancos = []

    try:
        caja = tesoreria.ObtenerEstadoCajaActual(obtener_caja_para_alcance(alcance, sid or 1))
    except Exception:
        caja = None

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
                kpis_cxp = {
                    "TotalDeuda": float(res_cxp.get("TotalDeuda", 0.0)),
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

    return {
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
    return service.RegistrarFirmaGerencial(id_gerente, datos)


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
    return service.ConciliarBancoReferencial(id_cuenta, datos, id_usuario)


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
