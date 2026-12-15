from typing import Optional, Any
from fastapi import APIRouter, Depends, Query, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR, ROL_AGENTE_REPARTO
from app.Services.Logistica.ClienteService import ClienteService
from app.Models.Logistica.ClienteModel import (
    ClienteCrear, ClienteActualizar, PuntoVentaCrear,
)

ClienteRouter = APIRouter(prefix="/logistica/clientes", tags=["Logística - Clientes"])

# Roles permitidos para gestionar clientes: Supervisor, Gerente, Contador y Chofer en Campo
PERMISOS_LOGISTICA = [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR, ROL_AGENTE_REPARTO]
PERMISOS_APROBACION_WEB = [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR]


class ClienteCrearPayload(ClienteCrear):
    LimiteCreditoBs: Optional[float] = 0.0
    DiasCredito: Optional[int] = 0
    id_zona_detectada: Optional[int] = None
    rutas_sugeridas_json: Optional[Any] = None
    estado_aprobacion_web: Optional[str] = "APROBADO"


class ClienteActualizarPayload(ClienteActualizar):
    id_zona_detectada: Optional[int] = None
    rutas_sugeridas_json: Optional[Any] = None
    estado_aprobacion_web: Optional[str] = None


class AprobarAsignarRutaPayload(BaseModel):
    id_ruta_distribucion: Optional[int] = None
    IdRutaDistribucion: Optional[int] = None
    observacion: Optional[str] = None


@ClienteRouter.get("")
def listar_clientes(
    busqueda: str = Query("", description="Búsqueda por razón social, nombre comercial o NIT/CI"),
    id_estado: Optional[int] = Query(None, description="Filtrar por estado del cliente"),
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal"),
    solo_pendientes_aprobacion: Optional[bool] = Query(None, description="Filtrar solo clientes pendientes de aprobación web"),
    limit: Optional[int] = Query(None, description="Límite de registros para paginación"),
    offset: Optional[int] = Query(None, description="Desplazamiento para paginación"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if id_sucursal is not None:
        alcance.validar_recurso(id_sucursal, nombre_recurso="sucursal")
        sid = id_sucursal
    else:
        sid = alcance.sucursal_efectiva
    return ClienteService(db).ListarClientes(
        busqueda,
        id_estado,
        limit,
        offset,
        sid,
        solo_pendientes_aprobacion=solo_pendientes_aprobacion,
    )


@ClienteRouter.get("/sugerir-rutas")
def sugerir_rutas_por_coordenadas(
    lat: float = Query(..., description="Latitud del cliente"),
    lng: float = Query(..., description="Longitud del cliente"),
    id_sucursal: Optional[int] = Query(None, description="Sucursal para acotar zonas y rutas"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Detecta la zona geográfica (polígono o cercanía) y sugiere rutas activas asociadas."""
    if id_sucursal is not None:
        alcance.validar_recurso(id_sucursal, nombre_recurso="sucursal")
        sid = id_sucursal
    else:
        sid = alcance.sucursal_efectiva
    return ClienteService(db).detectar_zona_y_rutas_sugeridas(lat, lng, sid)


@ClienteRouter.get("/simple", response_model=list[dict])
def listar_clientes_simple(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Devuelve listado ligero de clientes para selectores rápidos sin sobrecarga."""
    clientes = ClienteService(db).ListarClientes(busqueda="", limit=200, offset=0, id_sucursal=alcance.sucursal_efectiva)
    return [{"IdCliente": c["IdCliente"], "RazonSocial": c["RazonSocial"], "NIT": c.get("NitCi", "")} for c in clientes]


@ClienteRouter.get("/puntos-venta/todos", response_model=list[dict])
def listar_todos_puntos_venta(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Devuelve todos los puntos de venta con coordenadas para pintar el mapa general filtrado por sucursal."""
    return ClienteService(db).ListarTodosPuntosVentaActivos(id_sucursal=alcance.sucursal_efectiva)


@ClienteRouter.get("/{id_cliente}")
def obtener_cliente(
    id_cliente: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    c = ClienteService(db).ObtenerClienteDetalle(id_cliente)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cliente", responder_404=True)
    return c


@ClienteRouter.post("")
def crear_cliente(
    dto: ClienteCrearPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    # Regla de Oro / Decisión: Una sola sucursal por cliente con fallo cerrado
    sid = alcance.validar_escritura(dto.IdSucursal)
    dto.IdSucursal = sid
    return ClienteService(db).CrearCliente(dto, usuario["IdUsuario"])


@ClienteRouter.put("/{id_cliente}")
def actualizar_cliente(
    id_cliente: int,
    dto: ClienteActualizarPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    c = ClienteService(db).ObtenerClienteDetalle(id_cliente)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cliente", responder_404=True)
    if dto.IdSucursal is not None:
        dto.IdSucursal = alcance.validar_escritura(dto.IdSucursal)
    return ClienteService(db).ActualizarCliente(id_cliente, dto)


@ClienteRouter.post("/{id_cliente}/aprobar-y-asignar-ruta")
def aprobar_y_asignar_ruta(
    id_cliente: int,
    dto: AprobarAsignarRutaPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_APROBACION_WEB)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Aprueba un cliente en web y opcionalmente lo incorpora a una ruta de distribución."""
    c = ClienteService(db).ObtenerClienteDetalle(id_cliente)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cliente", responder_404=True)
    id_ruta = dto.id_ruta_distribucion if dto.id_ruta_distribucion is not None else dto.IdRutaDistribucion
    return ClienteService(db).AprobarYAsignarRuta(
        id_cliente=id_cliente,
        id_usuario=usuario["IdUsuario"],
        id_ruta_distribucion=id_ruta,
        observacion=dto.observacion,
    )


@ClienteRouter.post("/{id_cliente}/puntos-venta")
def agregar_punto_venta(
    id_cliente: int,
    dto: PuntoVentaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    c = ClienteService(db).ObtenerClienteDetalle(id_cliente)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cliente", responder_404=True)
    return ClienteService(db).AgregarPuntoVenta(id_cliente, dto)
