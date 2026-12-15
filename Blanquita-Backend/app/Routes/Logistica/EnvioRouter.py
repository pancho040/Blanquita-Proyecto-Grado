from datetime import date
from decimal import Decimal
from typing import List, Optional, Any
from fastapi import APIRouter, Depends, Query, Body, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR
from app.Services.Logistica.EnviosService import EnviosService
from app.Models.Logistica.EnvioInventarioModel import (
    DetalleEnvioItem,
    EnvioRecepcionarDTO,
)

EnvioRouter = APIRouter(prefix="/logistica/envios", tags=["Logística - Envíos y Traslados"])

PERMISOS_LOGISTICA = [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR]


class DetalleEnvioCrearPayload(DetalleEnvioItem):
    precio_salida_unitario: Optional[Decimal] = None


class EnvioCrearPayload(BaseModel):
    numero_guia: str
    origen_tipo: str  # 'PLANTA' | 'SUCURSAL'
    origen_id: int
    destino_tipo: str  # 'PLANTA' | 'SUCURSAL'
    destino_id: int
    chofer_nombre: Optional[str] = None
    camion_placa: Optional[str] = None
    observaciones: Optional[str] = None
    precio_salida_total: Optional[Decimal] = None
    receptor_esperado_id: Optional[int] = None
    receptor_esperado_nombre: Optional[str] = None
    detalles: List[DetalleEnvioCrearPayload]


def _es_envio_visible_para_sucursal(e: Any, id_sucursal: int) -> bool:
    orig_tipo = e.get("origen_tipo") if isinstance(e, dict) else getattr(e, "origen_tipo", None)
    orig_id = e.get("origen_id") if isinstance(e, dict) else getattr(e, "origen_id", None)
    dest_tipo = e.get("destino_tipo") if isinstance(e, dict) else getattr(e, "destino_tipo", None)
    dest_id = e.get("destino_id") if isinstance(e, dict) else getattr(e, "destino_id", None)

    if orig_tipo == "SUCURSAL" and orig_id == id_sucursal:
        return True
    if dest_tipo == "SUCURSAL" and dest_id == id_sucursal:
        return True
    return False


def _verificar_acceso_envio(e: Any, alcance: AlcanceUsuario) -> bool:
    if alcance.puede_ver_todas:
        return True
    return any(_es_envio_visible_para_sucursal(e, s_id) for s_id in alcance.sucursales_permitidas)


@EnvioRouter.get("")
def listar_envios(
    estado: Optional[str] = Query(None, description="Filtrar por estado: PENDIENTE, EN_TRANSITO, RECEPCIONADO, ANULADO"),
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal origen o destino"),
    busqueda: Optional[str] = Query(None, description="Buscar por guía, chofer, placa, receptor o sucursal"),
    fecha_desde: Optional[date] = Query(None, description="Fecha inicial (YYYY-MM-DD)"),
    fecha_hasta: Optional[date] = Query(None, description="Fecha final (YYYY-MM-DD)"),
    id_usuario: Optional[int] = Query(None, description="Filtrar por usuario de despacho, recepción o aprobación"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consulta la lista de traslados/envíos de inventario entre planta y sucursales con filtros."""
    sid_filtro = None
    if id_sucursal is not None:
        alcance.validar_recurso(id_sucursal, nombre_recurso="sucursal")
        sid_filtro = id_sucursal
    elif alcance.sucursal_efectiva is not None:
        sid_filtro = alcance.sucursal_efectiva

    envios = EnviosService(db).listar_envios(
        estado=estado,
        id_sucursal=sid_filtro,
        busqueda=busqueda,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        id_usuario=id_usuario,
    )
    if sid_filtro is None and not alcance.puede_ver_todas:
        envios = [e for e in envios if _verificar_acceso_envio(e, alcance)]
    return envios


@EnvioRouter.get("/{envio_id}")
def obtener_envio(
    envio_id: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Obtiene los detalles y mermas de un envío específico con validación IDOR 404."""
    e = EnviosService(db).obtener_envio(envio_id)
    if not e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    if not _verificar_acceso_envio(e, alcance):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    return e


@EnvioRouter.post("", status_code=status.HTTP_201_CREATED)
def crear_envio(
    dto: EnvioCrearPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Registra una nueva remisión/guía de traslado en estado PENDIENTE validando sede origen."""
    if dto.origen_tipo == "SUCURSAL":
        dto.origen_id = alcance.validar_escritura(dto.origen_id)
    elif not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo usuarios corporativos o administradores pueden iniciar envíos desde Planta."
        )
    return EnviosService(db).crear_envio(dto, usuario["IdUsuario"])


@EnvioRouter.post("/{envio_id}/despachar")
def despachar_envio(
    envio_id: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Despacha el camión (pasa a EN_TRANSITO). Descuenta atómicamente de inventario de planta
    o sucursal origen mediante transacción atómica indivisible.
    """
    e = EnviosService(db).obtener_envio(envio_id)
    if not e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    
    orig_tipo = e.get("origen_tipo") if isinstance(e, dict) else getattr(e, "origen_tipo", None)
    orig_id = e.get("origen_id") if isinstance(e, dict) else getattr(e, "origen_id", None)
    
    if not alcance.puede_ver_todas:
        if orig_tipo == "SUCURSAL" and orig_id not in alcance.sucursales_permitidas:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
        elif orig_tipo == "PLANTA":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No autorizado para despachar envíos de Planta.")

    return EnviosService(db).despachar_envio(envio_id, usuario["IdUsuario"])


@EnvioRouter.post("/{envio_id}/recepcionar")
def recepcionar_envio(
    envio_id: int,
    dto: EnvioRecepcionarDTO,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Recepciona el camión en destino (pasa a RECEPCIONADO). Incrementa stock en sucursal
    y registra mermas si la cantidad recibida es inferior a la enviada.
    """
    e = EnviosService(db).obtener_envio(envio_id)
    if not e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    
    dest_tipo = e.get("destino_tipo") if isinstance(e, dict) else getattr(e, "destino_tipo", None)
    dest_id = e.get("destino_id") if isinstance(e, dict) else getattr(e, "destino_id", None)

    if not alcance.puede_ver_todas:
        if dest_tipo == "SUCURSAL" and dest_id not in alcance.sucursales_permitidas:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")

    return EnviosService(db).recepcionar_envio(envio_id, dto, usuario["IdUsuario"])


@EnvioRouter.post("/{envio_id}/anular")
def anular_envio(
    envio_id: int,
    motivo: str = Body(..., embed=True),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Anula un envío. Si estaba en tránsito, reintegra automáticamente el stock físico
    a la planta Sucre o sucursal correspondiente.
    """
    e = EnviosService(db).obtener_envio(envio_id)
    if not e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    if not _verificar_acceso_envio(e, alcance):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Envío no encontrado")
    return EnviosService(db).anular_envio(envio_id, usuario["IdUsuario"], motivo)
