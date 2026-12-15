from datetime import date
from typing import Optional, List
from fastapi import APIRouter, Depends, Query, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal, resolver_alcance_usuario
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR, ROL_DISTRIBUIDOR
from app.core.cache import memory_cache, aplicar_headers_cache
from app.Services.Distribuidor.DistribuidorService import DistribuidorService
from app.Models.Distribuidor.DistribuidorModel import (
    DistribuidorResponse, PedidoDistribuidorCrear,
    AjustePedidoKevinRequest, SubirBoletaPagoRequest
)

DistribuidorRouter = APIRouter(prefix="/distribuidores", tags=["Distribuidores Mayoristas"])

PERMISOS_INTERNOS = [ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR]
PERMISOS_PORTAL = [ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR, ROL_DISTRIBUIDOR]


class PedidoDistribuidorCrearPayload(PedidoDistribuidorCrear):
    tipo_pago: str = Field("CONTADO", description="CONTADO o CUOTAS")
    numero_cuotas: int = Field(1, ge=1)


class PagoDistribuidorCrearPayload(BaseModel):
    monto: float = Field(..., gt=0)
    metodo_pago: str = Field("QR / Transferencia", max_length=40)
    numero_referencia: Optional[str] = None
    id_comprobante_archivo: Optional[int] = None
    observacion: Optional[str] = None


def _invalidar_cache_distribuidores() -> None:
    memory_cache.invalidate_prefix("distribuidores:")


@DistribuidorRouter.get("/portal-resumen")
def obtener_portal_resumen(
    response: Response,
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_INTERNOS)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Endpoint consolidado y cacheado para cargar en 1 sola petición distribuidores, catálogo en planta y pedidos."""
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: El portal de distribuidores mayoristas es de alcance corporativo y requiere permisos multisede."
        )
    cache_key = "distribuidores:portal-resumen"
    if not force_refresh:
        cached = memory_cache.get(cache_key)
        if cached is not None:
            aplicar_headers_cache(response, True, 30)
            return cached

    servicio = DistribuidorService(db)
    resultado = {
        "distribuidores": servicio.ListarDistribuidores(True),
        "catalogo": servicio.ConsultarStockDisponibleMayorista(),
        "pedidos": servicio.ListarPedidos(),
    }
    memory_cache.set(cache_key, resultado, ttl=30)
    aplicar_headers_cache(response, False, 30)
    return resultado


@DistribuidorRouter.get("/catalogo-stock")
def consultar_catalogo_stock_disponible(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    """Consulta de solo lectura sobre el stock real de producto terminado disponible en planta."""
    cache_key = "distribuidores:catalogo-stock"
    cached = memory_cache.get(cache_key)
    if cached is not None:
        return cached
    res = DistribuidorService(db).ConsultarStockDisponibleMayorista()
    memory_cache.set(cache_key, res, ttl=30)
    return res


@DistribuidorRouter.get("", response_model=List[DistribuidorResponse])
def listar_distribuidores(
    activo: Optional[bool] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_INTERNOS)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: El catálogo de distribuidores mayoristas es de alcance corporativo y requiere permisos multisede."
        )
    return DistribuidorService(db).ListarDistribuidores(activo)


@DistribuidorRouter.get("/pedidos")
def listar_pedidos_distribuidores(
    distribuidor_id: Optional[int] = Query(None),
    estado: Optional[str] = Query(None),
    tipo_pago: Optional[str] = Query(None, description="Filtrar por CONTADO o CUOTAS"),
    fecha_desde: Optional[date] = Query(None, description="Fecha inicial (YYYY-MM-DD)"),
    fecha_hasta: Optional[date] = Query(None, description="Fecha final (YYYY-MM-DD)"),
    busqueda: Optional[str] = Query(None, description="Buscar por código, distribuidor, ciudad u observación"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    # Aislamiento estricto: Si el usuario es un distribuidor externo, solo ve sus propios pedidos
    if usuario.get("IdRol") == ROL_DISTRIBUIDOR:
        dist = DistribuidorService(db).repo.ObtenerDistribuidorPorUsuarioId(usuario["IdUsuario"])
        if not dist:
            return []  # Fallo cerrado: distribuidor sin ficha vinculada no ve pedidos de nadie
        distribuidor_id = dist["id"]
    else:
        # Usuario interno (Gerente, Contador, etc.): debe ser multisede corporativo
        alcance = resolver_alcance_usuario(id_usuario=usuario["IdUsuario"], db=db)
        if not alcance.puede_ver_todas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso restringido: La gestión de pedidos de distribuidores mayoristas es de alcance corporativo y requiere permisos multisede."
            )

    return DistribuidorService(db).ListarPedidos(
        distribuidor_id=distribuidor_id,
        estado=estado,
        tipo_pago=tipo_pago,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        busqueda=busqueda,
    )


@DistribuidorRouter.get("/pedidos/{pedido_id}")
def obtener_pedido_detalle(
    pedido_id: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    if usuario.get("IdRol") == ROL_DISTRIBUIDOR:
        dist = DistribuidorService(db).repo.ObtenerDistribuidorPorUsuarioId(usuario["IdUsuario"])
        if not dist:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        p = DistribuidorService(db).ObtenerPedidoDetalle(pedido_id)
        if not p or p.get("distribuidor_id") != dist["id"]:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        return p
    else:
        alcance = resolver_alcance_usuario(id_usuario=usuario["IdUsuario"], db=db)
        if not alcance.puede_ver_todas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso restringido: La gestión de pedidos de distribuidores mayoristas es de alcance corporativo y requiere permisos multisede."
            )
        return DistribuidorService(db).ObtenerPedidoDetalle(pedido_id)


@DistribuidorRouter.get("/pedidos/{pedido_id}/pagos")
def listar_pagos_pedido(
    pedido_id: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    """Lista los pagos y cuotas registradas para un pedido de distribuidor."""
    servicio = DistribuidorService(db)
    if usuario.get("IdRol") == ROL_DISTRIBUIDOR:
        dist = servicio.repo.ObtenerDistribuidorPorUsuarioId(usuario["IdUsuario"])
        if not dist:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        p = servicio.ObtenerPedidoDetalle(pedido_id)
        if not p or p.get("distribuidor_id") != dist["id"]:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        return p.get("pagos", [])

    alcance = resolver_alcance_usuario(id_usuario=usuario["IdUsuario"], db=db)
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: La gestión de pagos de distribuidores es de alcance corporativo."
        )
    return servicio.ListarPagosPedido(pedido_id)


@DistribuidorRouter.post("/pedidos/{pedido_id}/pagos", status_code=status.HTTP_201_CREATED)
def registrar_pago_pedido(
    pedido_id: int,
    dto: PagoDistribuidorCrearPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_INTERNOS))
):
    """Registra un pago al contado o cuota de distribuidor, actualiza saldos e impacta MovimientoCaja con auditoría."""
    alcance = resolver_alcance_usuario(id_usuario=usuario["IdUsuario"], db=db)
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: Solo personal corporativo autorizado puede registrar pagos de distribuidores."
        )
    res = DistribuidorService(db).RegistrarPagoPedido(pedido_id, dto, usuario["IdUsuario"])
    _invalidar_cache_distribuidores()
    return res


@DistribuidorRouter.post("/pedidos")
def crear_pedido_distribuidor(
    dto: PedidoDistribuidorCrearPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    """Crea un pedido mayorista con validación obligatoria contra existencias reales en planta."""
    res = DistribuidorService(db).CrearPedidoDistribuidor(dto, usuario["IdUsuario"])
    _invalidar_cache_distribuidores()
    return res


@DistribuidorRouter.put("/pedidos/{pedido_id}/ajuste-kevin")
def ajustar_pedido_kevin(
    pedido_id: int,
    dto: AjustePedidoKevinRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_INTERNOS))
):
    """Supervisión revisa y ajusta cantidades pactadas en la proforma."""
    res = DistribuidorService(db).AjustarPedidoKevin(pedido_id, dto, usuario["IdUsuario"])
    _invalidar_cache_distribuidores()
    return res


@DistribuidorRouter.post("/pedidos/{pedido_id}/comprobante")
def subir_boleta_deposito(
    pedido_id: int,
    dto: SubirBoletaPagoRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_PORTAL))
):
    """El distribuidor adjunta la boleta de pago o transferencia bancaria."""
    res = DistribuidorService(db).AdjuntarBoletaPagoDistribuidor(
        pedido_id,
        dto,
        usuario["IdUsuario"],
        id_rol=usuario.get("IdRol"),
        es_admin=bool(usuario.get("IsAdmin")),
    )
    _invalidar_cache_distribuidores()
    return res


@DistribuidorRouter.put("/pedidos/{pedido_id}/aprobar-despacho")
def aprobar_despacho_kevin(
    pedido_id: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_INTERNOS))
):
    """Supervisión confirma el depósito bancario y autoriza el despacho mayorista."""
    obs = dto.get("observacion")
    res = DistribuidorService(db).AprobarDespachoKevin(pedido_id, usuario["IdUsuario"], obs)
    _invalidar_cache_distribuidores()
    return res
