from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from datetime import date

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL
from app.Services.Contabilidad.CuentasPagarService import CuentasPagarService
from app.Models.Contabilidad.CuentasPagarModel import (
    CuentaPagarCrear, CuentaPagarResponse,
    PagoCuentaPagarCrear, PagoCuentaPagarResponse,
    DevolucionProveedorCrear, DevolucionProveedorResponse
)

def require_cxp_multisede(
    usuario: dict = Depends(require_role([ROL_CONTADOR, ROL_GERENTE_GENERAL])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
) -> tuple[dict, AlcanceUsuario]:
    """Cuentas por Pagar es un módulo global corporativo restringido a roles multisede."""
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: Cuentas por Pagar es de alcance corporativo y requiere permisos multisede."
        )
    return usuario, alcance

CuentasPagarRouter = APIRouter(
    prefix="/cxp",
    tags=["Contabilidad - Cuentas por Pagar a Proveedores"],
    dependencies=[Depends(require_cxp_multisede)]
)

PERMISOS_CXP = [ROL_CONTADOR, ROL_GERENTE_GENERAL]


# --- Proveedores ---
@CuentasPagarRouter.get("/proveedores")
def listar_proveedores(
    solo_activos: bool = Query(True),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    provs = CuentasPagarService(db).ListarProveedores()
    for p in provs:
        p["NombreEmpresa"] = p.get("NombreProveedor") or p.get("RazonSocial")
        p["Rubro"] = "Materias Primas e Insumos"
    return provs

@CuentasPagarRouter.get("/proveedores/simple")
def listar_proveedores_simple(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    """Listado ultra ligero de proveedores para selectores de compras y CxP."""
    sql = """
        SELECT 
            p."IdProveedor",
            p."NombreProveedor",
            COALESCE(p."CelularProveedor", '') as "Telefono",
            COALESCE(p."CorreoProveedor", '') as "Correo"
        FROM "Proveedor" p
        WHERE COALESCE(p."Activo", true) = true
        ORDER BY p."NombreProveedor" ASC;
    """
    return CuentasPagarService(db).repo.caller.LlamarFuncion(sql)

@CuentasPagarRouter.post("/proveedores")
def crear_proveedor_contabilidad(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    sql = """
        INSERT INTO "Proveedor" ("NombreProveedor", "NIT", "Telefono", "Ciudad", "Direccion")
        VALUES (:nombre, :nit, :telefono, :ciudad, :direccion)
        RETURNING *;
    """
    return CuentasPagarService(db).repo.caller.LlamarUnRegistro(sql, {
        "nombre": dto.get("nombre") or dto.get("NombreProveedor"),
        "nit": dto.get("nit"),
        "telefono": dto.get("telefono"),
        "ciudad": dto.get("ciudad", "Sucre"),
        "direccion": dto.get("direccion")
    })


# --- KPIs y Resumen CxP para Cards Superiores ---
@CuentasPagarRouter.get("/kpis-resumen")
def obtener_kpis_cxp(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    repo = CuentasPagarService(db).repo
    sql = """
        SELECT 
            COALESCE(SUM("SaldoPendiente"), 0) as "TotalDeuda",
            COUNT(*) as "TotalCuentas",
            COUNT(CASE WHEN "SaldoPendiente" > 0 THEN 1 END) as "FacturasPendientes",
            COUNT(CASE WHEN "SaldoPendiente" > 0 AND "FechaRecepcion" < CURRENT_DATE - INTERVAL '30 days' THEN 1 END) as "FacturasVencidas",
            COUNT(DISTINCT CASE WHEN "SaldoPendiente" > 0 THEN "IdProveedor" END) as "ProveedoresConDeuda",
            (SELECT COUNT(*) FROM "Proveedor") as "TotalProveedores"
        FROM "CuentaPagarProveedor";
    """
    res = repo.caller.LlamarUnRegistro(sql)
    return {
        "TotalDeuda": float(res.get("TotalDeuda", 0.0)) if res else 0.0,
        "TotalCuentas": int(res.get("TotalCuentas", 0)) if res else 0,
        "FacturasPendientes": int(res.get("FacturasPendientes", 0)) if res else 0,
        "FacturasVencidas": int(res.get("FacturasVencidas", 0)) if res else 0,
        "ProveedoresConDeuda": int(res.get("ProveedoresConDeuda", 0)) if res else 0,
        "TotalProveedores": int(res.get("TotalProveedores", 0)) if res else 0,
    }


# --- Cuentas por Pagar ---
@CuentasPagarRouter.get("/cuentas")
def listar_cuentas_pagar(
    id_proveedor: Optional[int] = Query(None),
    estado: Optional[str] = Query(None),
    fecha_desde: Optional[date] = Query(None),
    fecha_hasta: Optional[date] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_usuario: Optional[int] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    busqueda: Optional[str] = Query(None),
    solo_vencidas: bool = Query(False),
    limit: int = Query(25),
    offset: int = Query(0),
    page: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    if page is not None and page > 0:
        offset = (page - 1) * limit

    f_ini = fecha_desde or fecha_inicio
    f_fin = fecha_hasta or fecha_fin

    cuentas = CuentasPagarService(db).ListarCuentasPagar(
        id_proveedor=id_proveedor,
        estado=estado,
        fecha_inicio=f_ini,
        fecha_fin=f_fin,
        id_usuario=id_usuario,
        id_sucursal=id_sucursal,
        busqueda=busqueda,
    )
    
    hoy = date.today()
    resultado = []
    for c in cuentas:
        monto_total = float(c.get("PrecioFacturado") or c.get("TotalNeto") or c.get("MontoTotal") or 0.0)
        saldo_pendiente = float(c.get("SaldoPendiente") or 0.0)
        total_pagado = float(c.get("TotalPagado") or 0.0)
        est_raw = str(c.get("Estado") or "").strip().upper()
        if est_raw in ("ANULADO", "ANULADA"):
            est = "Anulada"
        elif saldo_pendiente <= 0.01:
            est = "Pagada"
        elif total_pagado > 0.01 or saldo_pendiente < (monto_total - 0.01):
            est = "Parcial"
        else:
            est = "Pendiente"

        # Cálculo real de EsVencida (SaldoPendiente > 0 y fecha vencida)
        es_vencida = bool(c.get("EsVencidaCalc", False))
        if not es_vencida and saldo_pendiente > 0.01 and est != "Anulada":
            f_venc = c.get("FechaVencimiento")
            f_rec = c.get("FechaRecepcion")
            if isinstance(f_venc, date):
                es_vencida = f_venc < hoy
            elif isinstance(f_rec, date):
                es_vencida = (hoy - f_rec).days > 30

        c["MontoTotal"] = monto_total
        c["PrecioFacturado"] = monto_total
        c["SaldoPendiente"] = saldo_pendiente
        c["TotalPagado"] = total_pagado
        c["Concepto"] = c.get("ConceptoMaterial", "Compra de Insumos")
        c["FechaEmision"] = c.get("FechaRecepcion")
        c["EsVencida"] = es_vencida
        c["Estado"] = est

        if solo_vencidas and not c["EsVencida"]:
            continue

        resultado.append(c)

    total_registros = len(resultado)
    paginados = resultado[offset : offset + limit]

    return {
        "items": paginados,
        "total": total_registros,
        "limit": limit,
        "offset": offset,
        "page": (offset // limit) + 1 if limit > 0 else 1,
        "total_paginas": (total_registros + limit - 1) // limit if limit > 0 else 1
    }

@CuentasPagarRouter.get("/cuentas/{id_cxp}")
def obtener_cuenta_pagar(
    id_cxp: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    c = CuentasPagarService(db).ObtenerCuentaPagarDetalle(id_cxp)
    if c:
        alcance.validar_recurso(c.get("IdSucursal"), responder_404=True)
        c["Concepto"] = c.get("ConceptoMaterial", "Compra de Insumos")
        c["Proveedor"] = {"NombreEmpresa": c.get("NombreProveedor"), "NIT": "-"}
        for p in c.get("Pagos", []):
            p["IdPago"] = p.get("IdPagoCuentaPagar")
            p["MontoPago"] = p.get("MontoPagado")
            p["NumeroChequeTransferencia"] = p.get("NumeroTransaccion")
            p["MetodoPago"] = "Transferencia" if not p.get("EsCompensacion") else "Compensación"
    return c

@CuentasPagarRouter.post("/cuentas")
def crear_cuenta_pagar(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    precio_facturado = float(
        dto.get("precio_facturado")
        or dto.get("PrecioFacturado")
        or dto.get("monto_total")
        or dto.get("TotalNeto")
        or 0.0
    )
    c_dto = CuentaPagarCrear(
        IdProveedor=int(dto.get("id_proveedor") or dto.get("IdProveedor")),
        NumeroFactura=dto.get("numero_factura") or dto.get("NumeroFactura"),
        NumeroNota=dto.get("numero_nota") or dto.get("NumeroNota"),
        ConceptoMaterial=dto.get("concepto") or dto.get("ConceptoMaterial") or "Compra de Insumos",
        PrecioFacturado=precio_facturado,
        BancoPago=dto.get("banco_pago") or dto.get("BancoPago"),
        Observacion=dto.get("observacion") or dto.get("observaciones") or dto.get("Observacion"),
    )
    return CuentasPagarService(db).CrearCuentaPagar(c_dto, usuario["IdUsuario"])

@CuentasPagarRouter.post("/pagos")
def registrar_pago_proveedor(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    id_cxp = int(dto.get("id_cuenta_pagar") or dto.get("IdCuentaPagar"))
    tipo_pago = dto.get("tipo_pago") or dto.get("TipoPago") or ("CONTADO" if dto.get("pagar_total") else None)
    srv = CuentasPagarService(db)
    cxp_actual = srv.repo.ObtenerCuentaPagarPorId(id_cxp)
    if not cxp_actual:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por pagar no encontrada")

    monto_raw = dto.get("monto_pago") if dto.get("monto_pago") is not None else dto.get("MontoPagado")
    if (monto_raw is None or float(monto_raw or 0) <= 0) and str(tipo_pago or "").upper() in ("CONTADO", "TOTAL", "LIQUIDACION"):
        monto_val = float(cxp_actual.get("SaldoPendiente") or 0.0)
    else:
        monto_val = float(monto_raw or 0.0)

    metodo_pago = dto.get("metodo_pago") or dto.get("MetodoPago")
    p_dto = PagoCuentaPagarCrear(
        IdCuentaPagar=id_cxp,
        MontoPagado=monto_val,
        IdCuentaBancaria=dto.get("id_cuenta_bancaria") or dto.get("IdCuentaBancaria"),
        BancoSigla=dto.get("banco_sigla") or dto.get("BancoSigla"),
        NumeroTransaccion=dto.get("numero_cheque_transferencia") or dto.get("numero_referencia") or dto.get("NumeroTransaccion"),
        EsCompensacion=(str(metodo_pago or "").lower() in ("compensación", "compensacion") or bool(dto.get("es_compensacion"))),
        DetalleCompensacion=dto.get("detalle_compensacion") or dto.get("DetalleCompensacion"),
        Observacion=dto.get("observaciones") or dto.get("observacion") or dto.get("Observacion"),
    )
    nombre_aprobador = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    id_suc = dto.get("id_sucursal") or dto.get("IdSucursal") or alcance.sucursal_efectiva or 1
    id_comp = dto.get("id_comprobante_archivo") or dto.get("IdComprobanteArchivo")
    return srv.RegistrarPagoProveedor(
        p_dto,
        id_usuario=usuario["IdUsuario"],
        metodo_pago=metodo_pago,
        tipo_pago=tipo_pago,
        id_sucursal=int(id_suc) if id_suc else 1,
        usuario_nombre=nombre_aprobador,
        id_comprobante_archivo=int(id_comp) if id_comp else None,
    )

@CuentasPagarRouter.get("/devoluciones")
def listar_devoluciones(
    id_proveedor: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    return CuentasPagarService(db).ListarDevoluciones(id_proveedor)

@CuentasPagarRouter.post("/devoluciones")
def registrar_devolucion(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    d_dto = DevolucionProveedorCrear(
        IdCuentaPagar=int(dto.get("id_cuenta_pagar") or dto.get("IdCuentaPagar")),
        MontoCompensado=float(dto.get("monto_compensado") or dto.get("MontoCompensado")),
        MotivoDevolucion=dto.get("motivo") or dto.get("MotivoDevolucion", "Devolución"),
        NumeroNotaCredito=dto.get("numero_nota_credito") or dto.get("NumeroNotaCredito")
    )
    return CuentasPagarService(db).RegistrarDevolucion(d_dto)

@CuentasPagarRouter.get("/balance-proveedores")
def obtener_balance_proveedores(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXP))
):
    sql = """
        SELECT p."IdProveedor", p."NombreProveedor",
               COALESCE(SUM(cp."PrecioFacturado"), 0) as "TotalCompras",
               COALESCE(SUM(cp."SaldoPendiente"), 0) as "SaldoPendiente"
        FROM "Proveedor" p
        LEFT JOIN "CuentaPagarProveedor" cp ON p."IdProveedor" = cp."IdProveedor"
        GROUP BY p."IdProveedor", p."NombreProveedor"
        HAVING COALESCE(SUM(cp."PrecioFacturado"), 0) > 0
        ORDER BY "SaldoPendiente" DESC;
    """
    return CuentasPagarService(db).repo.caller.LlamarFuncion(sql)
