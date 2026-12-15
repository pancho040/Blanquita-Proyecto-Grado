from datetime import date, datetime, timedelta, timezone
import logging
from typing import Optional
from fastapi import APIRouter, Depends, Query, HTTPException, status, WebSocket, WebSocketDisconnect, Response
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

from app.Config.supabase import get_db, SessionLocal
from app.Auth.Dependencies import require_role, get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR, ROL_AGENTE_REPARTO, ROL_DISTRIBUIDOR
from app.core.cache import memory_cache, aplicar_headers_cache
from app.Services.Logistica.RutaService import RutaService
from app.Services.Logistica.FlotaWebSocketManager import flota_ws_manager
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Services.Usuario.AuditService import AuditService
from app.Services.Common.NotificationService import NotificationService
from app.utils.fechas import ahora_bolivia, fecha_actual_bolivia, normalizar_fecha_bolivia
from app.Models.Logistica.RutaModel import (
    ZonaCrear, ZonaResponse, RutaCrear, RutaActualizar, RutaResponse,
    GuardarPuntosVentaRuta, AsignacionRutaCrear, AsignacionRutaActualizar, AsignacionRutaResponse,
    RepartidorCrear, TelemetriaPing, InsertarParadaOrdenRequest, QuitarParadaRequest,
    MoverParadaRutaRequest, SolicitudCargaCrear, SolicitudCargaRevision,
    RevisionWebOperacionRequest, ItemAprobarCargaDTO, ResolverCargaRequest,
    RevisionOperacionRequest, FinalizarAdminRequest, ReasignarPendientesRequest, ReasignarRutaRequest
)

RutaRouter = APIRouter(prefix="/logistica", tags=["Logística - Rutas y Asignaciones"])

PERMISOS_LOGISTICA = [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR]
PERMISOS_CONTABILIDAD = [ROL_CONTADOR, ROL_GERENTE_GENERAL]


def _invalidar_cache_logistica() -> None:
    memory_cache.invalidate_prefix("dashboard:logistica:")
    memory_cache.invalidate_prefix("gerencia:")


@RutaRouter.get("/inicio-resumen")
def obtener_inicio_logistica_resumen(
    response: Response,
    fecha: Optional[date] = Query(None),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consolida asignaciones del día, repartidores, zonas, rutas y conteo de clientes en 1 petición."""
    from app.Services.Logistica.ClienteService import ClienteService

    fecha_ef = fecha or fecha_actual_bolivia()
    sid = alcance.sucursal_efectiva
    cache_key = f"dashboard:logistica:{sid or 'todas'}:{fecha_ef}"
    if not force_refresh:
        cached = memory_cache.get(cache_key)
        if cached is not None:
            aplicar_headers_cache(response, True, 30)
            return cached

    servicio = RutaService(db)

    asignaciones = servicio.ListarAsignaciones(fecha=fecha_ef, id_sucursal=sid) or []
    repartidores = servicio.ListarRepartidores(id_sucursal=sid) or []
    zonas = servicio.ListarZonas(id_sucursal=sid) or []
    rutas = servicio.ListarRutas(id_sucursal=sid) or []
    try:
        clientes_simple = ClienteService(db).ListarClientes(busqueda="", limit=200, offset=0, id_sucursal=sid) or []
        clientes_count = len(clientes_simple)
    except Exception:
        clientes_count = 0

    resultado = {
        "asignaciones": asignaciones,
        "repartidores": repartidores,
        "zonas": zonas,
        "rutas": rutas,
        "clientes_count": clientes_count,
    }
    memory_cache.set(cache_key, resultado, ttl=30)
    aplicar_headers_cache(response, False, 30)
    return resultado

# -------------------------------------------------------------
# ZONAS
# -------------------------------------------------------------
@RutaRouter.get("/zonas", response_model=list[dict])
def listar_zonas(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    return RutaService(db).ListarZonas(alcance.sucursal_efectiva)

@RutaRouter.post("/zonas", response_model=dict)
def crear_zona(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    ciudad = str(dto.get("Ciudad") or dto.get("ciudad") or "Sucre")
    if alcance.sucursal_efectiva == 1 and "potos" in ciudad.lower():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No autorizado para crear zonas en Potosí")
    if alcance.sucursal_efectiva == 2 and "sucre" in ciudad.lower():
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No autorizado para crear zonas en Sucre")

    id_suc = dto.get("IdSucursal") or dto.get("id_sucursal")
    id_suc_val = alcance.validar_escritura(id_suc) if (id_suc or alcance.sucursal_efectiva) else (alcance.sucursal_efectiva or 1)
    payload = {
        "NombreZona": dto.get("NombreZona") or dto.get("nombre_zona") or dto.get("nombre"),
        "Ciudad": ciudad,
        "Descripcion": dto.get("Descripcion") or dto.get("descripcion"),
        "Activa": dto.get("Activa", dto.get("activa", True)),
        "IdSucursal": id_suc_val,
        "poligono_geojson": dto.get("poligono_geojson"),
        "centro_lat": dto.get("centro_lat"),
        "centro_lng": dto.get("centro_lng"),
        "radio_metros": dto.get("radio_metros", 1600),
    }
    if not payload["NombreZona"]:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El nombre de la zona es obligatorio.")
    res = RutaService(db).CrearZona(payload)
    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/zonas/{id_zona}", response_model=dict)
def actualizar_zona(
    id_zona: int,
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Edita nombre, ciudad, descripción, área/polígono GeoJSON, centro y radio de una zona de distribución."""
    srv = RutaService(db)
    zona_actual = srv.ObtenerZonaPorId(id_zona)
    alcance.validar_recurso(zona_actual.get("IdSucursal"), nombre_recurso="zona", responder_404=True)

    datos_act = {}
    if "NombreZona" in dto or "nombre_zona" in dto or "nombre" in dto:
        datos_act["NombreZona"] = dto.get("NombreZona") or dto.get("nombre_zona") or dto.get("nombre")
    if "Ciudad" in dto or "ciudad" in dto:
        datos_act["Ciudad"] = dto.get("Ciudad") or dto.get("ciudad")
    if "Descripcion" in dto or "descripcion" in dto:
        datos_act["Descripcion"] = dto.get("Descripcion") if "Descripcion" in dto else dto.get("descripcion")
    if "Activa" in dto or "activa" in dto:
        datos_act["Activa"] = dto.get("Activa") if "Activa" in dto else dto.get("activa")
    if "poligono_geojson" in dto:
        datos_act["poligono_geojson"] = dto.get("poligono_geojson")
    if "centro_lat" in dto:
        datos_act["centro_lat"] = dto.get("centro_lat")
    if "centro_lng" in dto:
        datos_act["centro_lng"] = dto.get("centro_lng")
    if "radio_metros" in dto:
        datos_act["radio_metros"] = dto.get("radio_metros")

    res = srv.ActualizarZona(id_zona, datos_act)
    try:
        AuditService(db).RegistrarAccion(
            id_usuario=usuario["IdUsuario"],
            accion="ACTUALIZAR_ZONA",
            tabla="ZonaDistribucion",
            id_registro=str(id_zona),
            detalles={"campos_actualizados": list(datos_act.keys())},
        )
        db.commit()
    except Exception:
        pass
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# RUTAS
# -------------------------------------------------------------
@RutaRouter.get("/rutas", response_model=list[RutaResponse])
def listar_rutas(
    id_zona: Optional[int] = Query(None, description="Filtrar por zona"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    return RutaService(db).ListarRutas(id_zona, alcance.sucursal_efectiva)

@RutaRouter.get("/rutas/{id_ruta}", response_model=RutaResponse)
def obtener_ruta(
    id_ruta: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    r = RutaService(db).ObtenerRutaDetalle(id_ruta)
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta de distribución no encontrada")
    sid = r.get("IdSucursal") if isinstance(r, dict) else getattr(r, "IdSucursal", None)
    alcance.validar_recurso(sid, nombre_recurso="ruta", responder_404=True)
    return r

@RutaRouter.post("/rutas", response_model=RutaResponse)
def crear_ruta(
    dto: RutaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sid = alcance.validar_escritura(dto.IdSucursal)
    dto.IdSucursal = sid
    res = RutaService(db).CrearRuta(dto)
    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/rutas/{id_ruta}", response_model=RutaResponse)
def actualizar_ruta(
    id_ruta: int,
    dto: RutaActualizar,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    r = RutaService(db).ObtenerRutaDetalle(id_ruta)
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta de distribución no encontrada")
    sid = r.get("IdSucursal") if isinstance(r, dict) else getattr(r, "IdSucursal", None)
    alcance.validar_recurso(sid, nombre_recurso="ruta", responder_404=True)
    if dto.IdSucursal is not None:
        dto.IdSucursal = alcance.validar_escritura(dto.IdSucursal)
    res = RutaService(db).ActualizarRuta(id_ruta, dto)
    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/rutas/{id_ruta}/puntos-venta", response_model=RutaResponse)
def guardar_puntos_venta_ruta(
    id_ruta: int,
    dto: GuardarPuntosVentaRuta,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    r = RutaService(db).ObtenerRutaDetalle(id_ruta)
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta de distribución no encontrada")
    sid = r.get("IdSucursal") if isinstance(r, dict) else getattr(r, "IdSucursal", None)
    alcance.validar_recurso(sid, nombre_recurso="ruta", responder_404=True)
    res = RutaService(db).GuardarPuntosVentaRuta(id_ruta, dto)
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# ASIGNACIONES DIARIAS A REPARTIDORES
# -------------------------------------------------------------
@RutaRouter.get("/asignaciones", response_model=list[AsignacionRutaResponse])
def listar_asignaciones(
    fecha: Optional[date] = Query(None, description="Filtrar por fecha de asignación"),
    id_repartidor: Optional[int] = Query(None, description="Filtrar por repartidor"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    rol_actual = usuario.get("IdRol")
    uid_actual = usuario.get("IdUsuario")

    # Si es personal de reparto (chofer, agente de reparto, distribuidor), permitir ver sus propias asignaciones
    if rol_actual in (ROL_AGENTE_REPARTO, ROL_DISTRIBUIDOR, 6, 7):
        if id_repartidor is not None and int(id_repartidor) != int(uid_actual):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tienes permisos para ver asignaciones de otros repartidores"
            )
        id_repartidor = int(uid_actual)
    elif rol_actual not in PERMISOS_LOGISTICA:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes permisos para realizar esta acción"
        )

    return RutaService(db).ListarAsignaciones(fecha, id_repartidor, alcance.sucursal_efectiva)

@RutaRouter.post("/asignaciones", response_model=dict)
async def crear_asignacion(
    dto: AsignacionRutaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql_r = text('SELECT "IdSucursal" FROM "RutaDistribucion" WHERE "IdRutaDistribucion" = :id')
    row = db.execute(sql_r, {"id": dto.IdRutaDistribucion}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta de distribución no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="ruta", responder_404=True)
    res = RutaService(db).CrearAsignacion(dto, usuario["IdUsuario"])

    asig_id = None
    if isinstance(res, dict):
        asig_id = res.get("IdAsignacionRuta") or (res.get("datos", {}).get("IdAsignacionRuta") if isinstance(res.get("datos"), dict) else None)
        if not asig_id and "id" in res:
            asig_id = res["id"]

    # Asignación nace en estado_operativo = 'PENDIENTE_CARGA'
    if asig_id:
        db.execute(text("""
            UPDATE public."AsignacionRuta"
            SET "estado_operativo" = 'PENDIENTE_CARGA'
            WHERE "IdAsignacionRuta" = :asig_id;
        """), {"asig_id": asig_id})

        # Obtener sucursal de la ruta para trazabilidad
        suc_row = db.execute(text('SELECT "IdSucursal" FROM public."RutaDistribucion" WHERE "IdRutaDistribucion" = :rid LIMIT 1;'), {"rid": dto.IdRutaDistribucion}).fetchone()
        suc_id = int(suc_row[0]) if suc_row and suc_row[0] else (alcance.sucursal_efectiva or 1)
        nom_suc = _obtener_nombre_sucursal(db, suc_id)

        # Notificación interna para el chofer sin emojis con sucursal
        db.execute(text("""
            INSERT INTO public."NotificacionInterna" (
                "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
            ) VALUES (
                :uid, 'Ruta Asignada', :msg, 'RUTA_ASIGNADA', :ref, false, NOW()
            );
        """), {
            "uid": dto.IdUsuarioRepartidor,
            "msg": f"Se le ha asignado una nueva ruta de distribución para el día de hoy en {nom_suc}.",
            "ref": asig_id
        })
        db.commit()

        # Emitir WebSocket ruta_asignada al chofer
        evento_ws = {
            "tipo": "ruta_asignada",
            "id_asignacion": asig_id,
            "id_ruta": dto.IdRutaDistribucion,
            "id_chofer": dto.IdUsuarioRepartidor,
            "id_sucursal": suc_id,
            "nombre_sucursal": nom_suc,
            "fecha": str(dto.FechaAsignacion),
            "estado_operativo": res.get("estado_operativo") or "PENDIENTE_CARGA",
            "habilitada_para_reparto": False,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        try:
            await flota_ws_manager.emitir_a_chofer(dto.IdUsuarioRepartidor, evento_ws)
        except Exception as e_ws:
            logger.debug(f"[WS ruta_asignada] Error emitiendo ws: {e_ws}")

    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/asignaciones/{id_asignacion}", response_model=dict)
def actualizar_asignacion(
    id_asignacion: int,
    dto: AsignacionRutaActualizar,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql_ar = text('SELECT r."IdSucursal" FROM "AsignacionRuta" ar JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion" WHERE ar."IdAsignacionRuta" = :id')
    row = db.execute(sql_ar, {"id": id_asignacion}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="asignación de ruta", responder_404=True)
    res = RutaService(db).ActualizarAsignacion(id_asignacion, dto)
    _invalidar_cache_logistica()
    return res

@RutaRouter.get("/repartidores", response_model=list[dict])
def listar_repartidores(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    return RutaService(db).ListarRepartidores(alcance.sucursal_efectiva)

@RutaRouter.post("/repartidores", response_model=dict)
def crear_repartidor(
    dto: RepartidorCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    dto.IdSucursal = alcance.validar_escritura(dto.IdSucursal, nombre_recurso="sucursal_repartidor")
    res = RutaService(db).CrearRepartidor(dto)
    try:
        import asyncio
        evento_creado = {
            "tipo": "CHOFER_CREADO",
            "id_chofer": res.get("IdUsuario") or res.get("id_usuario"),
            "id_usuario": res.get("IdUsuario") or res.get("id_usuario"),
            "nombre": f"{getattr(dto, 'Nombre', '')} {getattr(dto, 'Apellido', '')}".strip() or "Nuevo Repartidor",
            "id_sucursal": dto.IdSucursal,
            "fecha_hora": ahora_bolivia().isoformat()
        }
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(flota_ws_manager.emitir_a_web(evento_creado, sucursal_id=dto.IdSucursal))
        except RuntimeError:
            asyncio.run(flota_ws_manager.emitir_a_web(evento_creado, sucursal_id=dto.IdSucursal))
    except Exception as e_ws:
        logger.debug(f"Aviso WS CHOFER_CREADO: {e_ws}")
    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/repartidores/{id_usuario}/estado", response_model=dict)
def cambiar_estado_repartidor(
    id_usuario: int,
    id_estado: int = Query(..., description="1 = Activo, 2 = Inactivo"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql_u = 'SELECT "IdSucursal" FROM "Usuario" WHERE "IdUsuario" = :uid;'
    u_row = db.execute(text(sql_u), {"uid": id_usuario}).fetchone()
    if not u_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repartidor no encontrado")
    alcance.validar_recurso(u_row[0], nombre_recurso="repartidor", responder_404=True)
    res = RutaService(db).CambiarEstadoRepartidor(id_usuario, id_estado)
    try:
        import asyncio
        evento_act = {
            "tipo": "CHOFER_ACTUALIZADO",
            "id_chofer": id_usuario,
            "id_usuario": id_usuario,
            "id_estado": id_estado,
            "id_sucursal": u_row[0],
            "fecha_hora": ahora_bolivia().isoformat()
        }
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(flota_ws_manager.emitir_a_web(evento_act, sucursal_id=u_row[0]))
        except RuntimeError:
            asyncio.run(flota_ws_manager.emitir_a_web(evento_act, sucursal_id=u_row[0]))
    except Exception as e_ws:
        logger.debug(f"Aviso WS CHOFER_ACTUALIZADO: {e_ws}")
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# Telemetría y rastreo en vivo
# -------------------------------------------------------------
ROLES_TICKET_FLOTA = [1, 2, 3, 4, 5, 6, 7]

@RutaRouter.post("/flota/ws-ticket")
def generar_ticket_websocket_flota(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_TICKET_FLOTA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Emite un ticket efímero de un solo uso y duración suficiente (90s) para autenticar
    la conexión WebSocket del mapa satelital sin exponer el JWT en URLs o logs del proxy.
    Permite roles administrativos y choferes operativos.
    """
    suc_efectiva = alcance.sucursal_efectiva or usuario.get("IdSucursal")
    sucursales_permitidas = [int(suc_efectiva)] if suc_efectiva else None
    ticket = flota_ws_manager.crear_ticket(
        usuario_id=usuario["IdUsuario"],
        sucursales_permitidas=sucursales_permitidas,
        duracion_segundos=90,
        rol=usuario.get("IdRol")
    )
    return {"ticket": ticket, "expira_en_segundos": 90}


async def websocket_flota_endpoint(
    websocket: WebSocket,
    ticket: Optional[str] = None,
    token: Optional[str] = None
):
    """Lógica central de conexión WebSocket para telemetría de flota y eventos operativos de logística."""
    auth_val = ticket or token
    if not auth_val:
        auth_val = websocket.query_params.get("ticket") or websocket.query_params.get("token")
    if not auth_val:
        auth_header = websocket.headers.get("authorization")
        if auth_header and auth_header.lower().startswith("bearer "):
            auth_val = auth_header[7:].strip()
    if not auth_val:
        ws_proto = websocket.headers.get("sec-websocket-protocol")
        if ws_proto:
            partes = [p.strip() for p in ws_proto.split(",")]
            for p in partes:
                if p.startswith("ws_flota_") or len(p) > 20:
                    auth_val = p
                    break

    if auth_val and auth_val.lower().startswith("bearer "):
        auth_val = auth_val[7:].strip()

    ticket_data = None
    if auth_val:
        ticket_data = flota_ws_manager.validar_y_consumir_ticket(auth_val)
        if not ticket_data:
            try:
                from app.Auth.Jwt import verificar_token
                payload = verificar_token(auth_val)
                if payload:
                    meta = payload.get("app_metadata", {})
                    uid = meta.get("IdUsuario") or payload.get("id_usuario") or payload.get("IdUsuario")
                    rol = meta.get("IdRol") or payload.get("id_rol") or payload.get("IdRol")
                    auth_sub = payload.get("sub")
                    estado_usr = meta.get("IdEstadoUsuario")
                    suc_id = meta.get("IdSucursal") or payload.get("id_sucursal") or payload.get("IdSucursal")

                    def _consultar_usr_handshake():
                        with SessionLocal() as db_session:
                            if not uid and auth_sub:
                                return db_session.execute(
                                    text('SELECT "IdUsuario", "IdRol", "IdEstadoUsuario", "IdSucursal" FROM public."Usuario" WHERE "AuthUserId" = :sub LIMIT 1;'),
                                    {"sub": str(auth_sub)}
                                ).fetchone()
                            elif uid:
                                return db_session.execute(
                                    text('SELECT "IdUsuario", "IdRol", "IdEstadoUsuario", "IdSucursal" FROM public."Usuario" WHERE "IdUsuario" = :uid LIMIT 1;'),
                                    {"uid": int(uid)}
                                ).fetchone()
                            return None

                    usr = await run_in_threadpool(_consultar_usr_handshake)

                    if usr:
                        uid = usr[0]
                        rol = usr[1]
                        estado_usr = usr[2]
                        if usr[3] is not None:
                            suc_id = usr[3]

                    if estado_usr == 1 or estado_usr is None:
                        rol_int = int(rol) if rol is not None else 6
                        es_chofer = rol_int in (6, 7)
                        ticket_data = {
                            "usuario_id": int(uid) if uid else None,
                            "id_chofer": int(uid) if uid else None,
                            "rol": rol_int,
                            "tipo_cliente": "movil" if es_chofer else "web",
                            "sucursales_permitidas": [int(suc_id)] if (suc_id and es_chofer) else None
                        }
            except Exception as e_tok:
                logger.debug(f"[WS-Flota] Error al validar JWT en handshake: {e_tok}")

    if not ticket_data or not ticket_data.get("usuario_id"):
        # Código 4401: Ticket o token inválido o expirado
        await websocket.close(code=4401, reason="Ticket o token invalido o expirado")
        return

    # Cargar snapshot inicial de choferes en vivo en threadpool sin bloquear asyncio
    snapshot = []
    try:
        def _obtener_snapshot_en_vivo():
            with SessionLocal() as db_session:
                suc_filtro = ticket_data.get("sucursales_permitidas")[0] if ticket_data.get("sucursales_permitidas") else None
                return RutaService(db_session).ObtenerChoferesEnVivo(suc_filtro)

        snapshot = await run_in_threadpool(_obtener_snapshot_en_vivo)
    except Exception as e:
        logger.warning(f"[WS-Flota] Error al cargar snapshot inicial: {e}")

    await flota_ws_manager.conectar(websocket, ticket_data, snapshot)
    if ticket_data and (ticket_data.get("tipo_cliente") == "movil" or ticket_data.get("rol") in (5, 6, 7)):
        try:
            suc_chofer = (ticket_data.get("sucursales_permitidas") or [None])[0]
            evento_en_linea = {
                "tipo": "CHOFER_EN_LINEA",
                "id_chofer": ticket_data.get("id_chofer") or ticket_data.get("usuario_id"),
                "id_usuario": ticket_data.get("usuario_id"),
                "id_sucursal": suc_chofer,
                "fecha_hora": datetime.now(timezone.utc).isoformat()
            }
            await flota_ws_manager.emitir_a_web(evento_en_linea, sucursal_id=suc_chofer)
        except Exception as e_onl:
            logger.debug(f"[WS-Flota] Error emitiendo CHOFER_EN_LINEA: {e_onl}")
    try:
        while True:
            data = await websocket.receive_text()
            if data == "ping" or '"ping"' in data.lower():
                await flota_ws_manager.responder_pong(websocket)
            else:
                try:
                    import json
                    msg_json = json.loads(data)
                    tipo_msg = msg_json.get("tipo")
                    if tipo_msg in ("reporte_ubicacion_actual", "POSICION_CHOFER"):
                        uid_reporte = msg_json.get("id_chofer") or ticket_data.get("usuario_id")
                        if uid_reporte and msg_json.get("lat") and msg_json.get("lng"):
                            def _guardar_ping_en_db(uid_rep, payload_msg):
                                with SessionLocal() as db_session:
                                    dto_ping = TelemetriaPing(
                                        IdUsuarioRepartidor=int(uid_rep),
                                        IdAsignacionRuta=payload_msg.get("id_asignacion"),
                                        Latitud=float(payload_msg["lat"]),
                                        Longitud=float(payload_msg["lng"]),
                                        Velocidad=float(payload_msg.get("velocidad", 0.0)),
                                        Bateria=int(payload_msg.get("bateria", 100)),
                                        EstadoMovimiento=payload_msg.get("estado_movimiento", "En Ruta")
                                    )
                                    RutaService(db_session).RegistrarTelemetriaPing(dto_ping)

                            await run_in_threadpool(_guardar_ping_en_db, uid_reporte, msg_json)
                            await flota_ws_manager.broadcast_ubicacion(msg_json)
                except Exception as parse_err:
                    logger.debug(f"[WS receive] No JSON o formato desconocido: {parse_err}")
    except WebSocketDisconnect:
        flota_ws_manager.desconectar(websocket)
        if ticket_data and (ticket_data.get("tipo_cliente") == "movil" or ticket_data.get("rol") in (5, 6, 7)):
            try:
                suc_chofer = (ticket_data.get("sucursales_permitidas") or [None])[0]
                evento_sin_senial = {
                    "tipo": "CHOFER_SIN_SEÑAL",
                    "id_chofer": ticket_data.get("id_chofer") or ticket_data.get("usuario_id"),
                    "id_usuario": ticket_data.get("usuario_id"),
                    "id_sucursal": suc_chofer,
                    "fecha_hora": datetime.now(timezone.utc).isoformat()
                }
                import asyncio
                try:
                    loop = asyncio.get_running_loop()
                    loop.create_task(flota_ws_manager.emitir_a_web(evento_sin_senial, sucursal_id=suc_chofer))
                except RuntimeError:
                    asyncio.run(flota_ws_manager.emitir_a_web(evento_sin_senial, sucursal_id=suc_chofer))
            except Exception:
                pass
    except Exception as ex:
        logger.debug(f"[WS-Flota] Cierre de socket: {ex}")
        flota_ws_manager.desconectar(websocket)


@RutaRouter.websocket("/flota/ws")
@RutaRouter.websocket("/ws")
@RutaRouter.websocket("/ws/logistica")
async def websocket_flota(
    websocket: WebSocket,
    ticket: Optional[str] = None,
    token: Optional[str] = None
):
    await websocket_flota_endpoint(websocket, ticket=ticket, token=token)


@RutaRouter.post("/telemetria/ping", response_model=dict)
def registrar_telemetria(
    dto: TelemetriaPing,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR]))
):
    """
    Recibe las coordenadas GPS en tiempo real enviadas por la app móvil del chofer o simulador web.
    Difunde la nueva ubicación inmediatamente a los operadores web conectados por WebSocket.
    """
    # Si el usuario es repartidor, asegurar que no envíe ping de otro repartidor
    if usuario.get("IdRol") == ROL_AGENTE_REPARTO:
        dto.IdUsuarioRepartidor = usuario["IdUsuario"]
    resultado = RutaService(db).RegistrarTelemetriaPing(dto)

    # Difundir en tiempo real al WebSocket Hub (Render Web Service)
    try:
        import asyncio
        vel_efectiva = getattr(dto, "Velocidad", None) or getattr(dto, "VelocidadKmH", 0.0) or 0.0
        bat_efectiva = getattr(dto, "Bateria", None) or getattr(dto, "NivelBateria", 100) or 100
        suc_efectiva = getattr(dto, "IdSucursal", None) or usuario.get("IdSucursal", 1)
        datos_ping = {
            "tipo": "UBICACION",
            "id_chofer": dto.IdUsuarioRepartidor,
            "IdUsuarioRepartidor": dto.IdUsuarioRepartidor,
            "IdAsignacionRuta": dto.IdAsignacionRuta,
            "sucursal_id": suc_efectiva,
            "lat": dto.Latitud,
            "lng": dto.Longitud,
            "velocidad": float(vel_efectiva),
            "bateria": int(bat_efectiva),
            "timestamp": ahora_bolivia().isoformat(),
            "estado_movimiento": dto.EstadoMovimiento or "En Ruta"
        }
        evento_chofer_act = {
            "tipo": "CHOFER_ACTUALIZADO",
            "id_chofer": dto.IdUsuarioRepartidor,
            "id_usuario": dto.IdUsuarioRepartidor,
            "id_asignacion": dto.IdAsignacionRuta,
            "id_sucursal": suc_efectiva,
            "latitud": dto.Latitud,
            "longitud": dto.Longitud,
            "velocidad": float(vel_efectiva),
            "bateria": int(bat_efectiva),
            "estado_movimiento": dto.EstadoMovimiento or "En Ruta",
            "fecha_hora": ahora_bolivia().isoformat()
        }
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(flota_ws_manager.broadcast_ubicacion(datos_ping))
            loop.create_task(flota_ws_manager.emitir_a_web(datos_ping, sucursal_id=suc_efectiva))
            loop.create_task(flota_ws_manager.emitir_a_web(evento_chofer_act, sucursal_id=suc_efectiva))
        except RuntimeError:
            asyncio.run(flota_ws_manager.broadcast_ubicacion(datos_ping))
            asyncio.run(flota_ws_manager.emitir_a_web(datos_ping, sucursal_id=suc_efectiva))
            asyncio.run(flota_ws_manager.emitir_a_web(evento_chofer_act, sucursal_id=suc_efectiva))
    except Exception as ws_err:
        logger.debug(f"Aviso: Broadcast WebSocket omitido: {ws_err}")

    return resultado

@RutaRouter.get("/telemetria/en-vivo", response_model=list[dict])
def obtener_choferes_en_vivo(
    fecha: Optional[str] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Devuelve la posición y telemetría de todos los choferes para el mapa central de rastreo web,
    filtrada por sucursal y fecha local (default hoy Bolivia).
    """
    fecha_evaluar = normalizar_fecha_bolivia(fecha) if fecha else None
    return RutaService(db).ObtenerChoferesEnVivo(alcance.sucursal_efectiva, fecha=fecha_evaluar)

@RutaRouter.get("/telemetria/asignacion/{id_asignacion}", response_model=dict)
def obtener_tracking_asignacion(
    id_asignacion: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Devuelve la posición en vivo del camión, ruta completa y estado de cada parada/pedido asignado.
    """
    tracking = RutaService(db).ObtenerTrackingAsignacion(id_asignacion)
    alcance.validar_recurso(tracking.get("IdSucursal"), responder_404=True)
    if usuario.get("IdRol") == ROL_AGENTE_REPARTO and tracking.get("IdUsuarioRepartidor") != usuario.get("IdUsuario"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")
    return tracking

@RutaRouter.post("/telemetria/entrega", response_model=dict)
def registrar_entrega_parada(
    datos: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL]))
):
    """
    Registra la entrega de un pedido con georreferenciación GPS obligatoria.
    Acepta id_pedido (snake_case), IdPedido (PascalCase), id_punto_venta / idPuntoVenta para no fallar con 400.
    """
    datos_normalizados = dict(datos or {})
    id_ped = (
        datos_normalizados.get("IdPedido")
        or datos_normalizados.get("id_pedido")
        or datos_normalizados.get("idPedido")
    )
    id_pv = (
        datos_normalizados.get("idPuntoVenta")
        or datos_normalizados.get("id_punto_venta")
        or datos_normalizados.get("IdPuntoVenta")
    )

    if not id_ped and id_pv:
        row_ped = db.execute(text("""
            SELECT p."IdPedido"
            FROM public."Pedido" p
            WHERE p."IdPuntoVenta" = :pvid
              AND p."IdEstadoPedido" IN (1, 2)
            ORDER BY (DATE(p."FechaPedido") = CURRENT_DATE) DESC, p."IdPedido" DESC
            LIMIT 1;
        """), {"pvid": id_pv}).fetchone()
        if not row_ped:
            row_ped = db.execute(text("""
                SELECT p."IdPedido"
                FROM public."Pedido" p
                WHERE p."IdPuntoVenta" = :pvid
                ORDER BY p."IdPedido" DESC
                LIMIT 1;
            """), {"pvid": id_pv}).fetchone()
        if row_ped:
            id_ped = row_ped[0]
        else:
            row_pv = db.execute(text("""
                SELECT pv."IdCliente", c."IdSucursal"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE pv."IdPuntoVenta" = :pvid;
            """), {"pvid": id_pv}).fetchone()
            if row_pv:
                id_cli = row_pv[0]
                uid = usuario.get("IdUsuario")
                num_ped = f"PED-TEL-{int(datetime.now().timestamp())}"
                new_ped = db.execute(text("""
                    INSERT INTO public."Pedido" (
                        "NumeroPedido", "IdCliente", "IdPuntoVenta", "IdUsuarioRepartidor",
                        "IdEstadoPedido", "FechaPedido", "FechaEntrega",
                        "EsVentaDirecta", "SubTotal", "Descuento", "MontoTotal",
                        "LatitudEntrega", "LongitudEntrega", "SincronizadoDesdeMovil"
                    ) VALUES (
                        :nped, :cid, :pvid, :uid,
                        1, NOW(), NOW(),
                        true, 0.0, 0.0, 0.0,
                        :lat, :lng, true
                    ) RETURNING "IdPedido";
                """), {
                    "nped": num_ped, "cid": id_cli, "pvid": id_pv, "uid": uid,
                    "lat": datos_normalizados.get("LatitudEntrega") or datos_normalizados.get("latitud") or 0.0,
                    "lng": datos_normalizados.get("LongitudEntrega") or datos_normalizados.get("longitud") or 0.0
                }).fetchone()
                db.commit()
                if new_ped:
                    id_ped = new_ped[0]

    if id_ped:
        datos_normalizados["IdPedido"] = int(id_ped)
        datos_normalizados["id_pedido"] = int(id_ped)

    if "latitud" in datos_normalizados and "LatitudEntrega" not in datos_normalizados:
        datos_normalizados["LatitudEntrega"] = datos_normalizados["latitud"]
    if "longitud" in datos_normalizados and "LongitudEntrega" not in datos_normalizados:
        datos_normalizados["LongitudEntrega"] = datos_normalizados["longitud"]
    if "observacion" in datos_normalizados and "Observacion" not in datos_normalizados:
        datos_normalizados["Observacion"] = datos_normalizados["observacion"]

    res = RutaService(db).RegistrarEntregaParada(datos_normalizados)
    _invalidar_cache_logistica()
    return res

@RutaRouter.post("/telemetria/cobro", response_model=dict)
def registrar_cobro_parada(
    datos: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL]))
):
    """
    Registra cobro en efectivo o digital con captura obligatoria de GPS .
    """
    res = RutaService(db).RegistrarCobroParada(datos)
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# Liquidación y cierre de ruta
# -------------------------------------------------------------
@RutaRouter.get("/asignaciones/{id_asignacion}/liquidacion", response_model=dict)
def obtener_liquidacion_ruta(
    id_asignacion: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Genera el resumen de liquidación consolidada para caja: efectivo a entregar, transferencias/QR, pedidos entregados y saldo.
    """
    sql_ar = text('SELECT r."IdSucursal" FROM "AsignacionRuta" ar JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion" WHERE ar."IdAsignacionRuta" = :id')
    row = db.execute(sql_ar, {"id": id_asignacion}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="asignación de ruta", responder_404=True)
    return RutaService(db).ObtenerLiquidacionRuta(id_asignacion)

@RutaRouter.post("/asignaciones/{id_asignacion}/liquidar", response_model=dict)
def cerrar_y_liquidar_ruta(
    id_asignacion: int,
    datos: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Cierra la ruta diaria del chofer y registra la rendición de cuentas oficial para Tesorería/Caja.
    """
    sql_ar = text('SELECT r."IdSucursal" FROM "AsignacionRuta" ar JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion" WHERE ar."IdAsignacionRuta" = :id')
    row = db.execute(sql_ar, {"id": id_asignacion}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="asignación de ruta", responder_404=True)
    res = RutaService(db).CerrarYLiquidarRuta(id_asignacion, datos, usuario["IdUsuario"])
    try:
        from app.Services.Logistica.FlotaWebSocketManager import flota_ws_manager
        import asyncio
        payload_ws = {
            "tipo": "ASIGNACION_COMPLETADA",
            "asignacion_id": id_asignacion,
            "id_sucursal": row[0],
            "usuario_id": usuario["IdUsuario"],
            "mensaje": f"Asignación {id_asignacion} liquidada y finalizada exitosamente."
        }
        try:
            loop = asyncio.get_running_loop()
            if loop and loop.is_running():
                asyncio.create_task(flota_ws_manager.broadcast_json(payload_ws, id_sucursal=row[0]))
        except RuntimeError:
            pass
    except Exception as e_ws:
        print(f"[WS] Error notificando liquidación: {e_ws}")
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# MOTOR DE REORDENAMIENTO 1..N Y GENERADOR DIARIO (SUB-AGENTE A)
# -------------------------------------------------------------
@RutaRouter.post("/rutas/{id_ruta}/paradas/reordenar", response_model=list[dict])
def recalcular_orden_paradas(
    id_ruta: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Recalcula el orden secuencial compacto 1..N sin huecos de las paradas de la ruta.
    """
    r = RutaService(db).ObtenerRutaDetalle(id_ruta)
    if not r:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ruta no encontrada")
    alcance.validar_recurso(r.get("IdSucursal"), nombre_recurso="ruta", responder_404=True)
    return RutaService(db).recalcular_orden_paradas_ruta(id_ruta)

@RutaRouter.post("/rutas/paradas/insertar", response_model=list[dict])
def insertar_parada_orden(
    dto: InsertarParadaOrdenRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_AGENTE_REPARTO, ROL_DISTRIBUIDOR, 6, 7])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Inserta una nueva parada manual o por ENTREGA_INMEDIATA.
    Desplaza las paradas siguientes en +1 y compacta en orden 1..N.
    """
    return RutaService(db).insertar_parada_en_orden(dto)

@RutaRouter.post("/rutas/paradas/quitar", response_model=list[dict])
def quitar_parada_ruta(
    dto: QuitarParadaRequest,
    fecha: Optional[date] = Query(None, description="Fecha de operación (default hoy)"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Quita una parada PENDIENTE y compacta 1..N.
    Regla inquebrantable: Lanza HTTP 400 si ya tiene entrega o cobro hoy.
    """
    return RutaService(db).quitar_parada_ruta(dto, fecha)

@RutaRouter.post("/rutas/paradas/mover", response_model=dict)
def mover_parada_ruta(
    dto: MoverParadaRutaRequest,
    fecha: Optional[date] = Query(None, description="Fecha de operación (default hoy)"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Mueve un cliente PENDIENTE a otra ruta del mismo día o de otro día de la semana.
    Lanza HTTP 400 si ya fue operada hoy en origen. Recalcula 1..N en origen y destino.
    """
    return RutaService(db).mover_cliente_de_ruta(dto, fecha)

@RutaRouter.post("/rutas/generar-diarias", response_model=dict)
def generar_rutas_diarias(
    fecha: Optional[date] = Query(None, description="Fecha a generar (default hoy)"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Invoca la función fn_generar_rutas_diarias para calcular las rutas y asignaciones automáticas del día.
    """
    res = RutaService(db).GenerarRutasDiarias(fecha)
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# HELPER FUNCTIONS - LOGÍSTICA, SUCURSALES Y STOCK
# -------------------------------------------------------------
def _obtener_nombre_sucursal(db: Session, id_sucursal: Optional[int]) -> str:
    if not id_sucursal:
        return "Sucursal Central Sucre"
    nombre = db.execute(
        text('SELECT nombre FROM public.sucursales WHERE id = :id LIMIT 1;'),
        {"id": id_sucursal}
    ).scalar()
    return nombre or f"Sucursal {id_sucursal}"


def _obtener_stock_remanente_real_chofer(db: Session, id_chofer: int) -> list[dict]:
    """
    Realiza la consulta real a inventario_chofer (JOIN PresentacionProducto / Producto) para el chofer.
    Agrupa por presentacion_id para evitar duplicados y devuelve el stock remanente consolidado.
    """
    sql_rem = text("""
        SELECT 
            ic.presentacion_id as id_presentacion,
            ic.presentacion_id as "IdPresentacion",
            pp."CodigoPresentacion" as codigo_presentacion,
            pp."CodigoPresentacion" as "CodigoPresentacion",
            prod."NombreProducto" as nombre_producto,
            prod."NombreProducto" as "NombreProducto",
            COALESCE(pp."TipoContenedor", 'Paquete') as tipo_contenedor,
            COALESCE(pp."TipoContenedor", 'Paquete') as "TipoContenedor",
            SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as cantidad,
            SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as stock_remanente,
            SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as cantidad_remanente,
            SUM(ic.cantidad_cargada) as cantidad_cargada,
            SUM(ic.cantidad_vendida) as cantidad_vendida,
            MAX(ic.precio_vigente_carga) as precio_vigente_carga
        FROM public.inventario_chofer ic
        JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
        JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
        WHERE ic.chofer_id = :id_chofer
        GROUP BY ic.presentacion_id, pp."CodigoPresentacion", prod."NombreProducto", pp."TipoContenedor"
        HAVING SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) > 0
        ORDER BY prod."NombreProducto" ASC, pp."CodigoPresentacion" ASC;
    """)
    return [dict(r) for r in db.execute(sql_rem, {"id_chofer": id_chofer}).mappings().fetchall()]


def _obtener_presentaciones_sugeridas_ruta(db: Session, id_sucursal: Optional[int] = None) -> list[dict]:
    """
    Precarga presentaciones sugeridas del catálogo para que el supervisor
    pueda visualizarlas y ajustarlas si la solicitud no contiene filas de detalle.
    """
    sql_sug = text("""
        SELECT 
            NULL::integer as id_detalle,
            pp."IdPresentacion" as id_presentacion,
            pp."IdPresentacion" as "IdPresentacion",
            pp."CodigoPresentacion" as "CodigoPresentacion",
            pp."CodigoPresentacion" as codigo_presentacion,
            prod."NombreProducto" as "NombreProducto",
            prod."NombreProducto" as nombre_producto,
            COALESCE(pp."TipoContenedor", 'Paquete') as "TipoContenedor",
            COALESCE(pp."TipoContenedor", 'Paquete') as tipo_contenedor,
            0.0 as stock_remanente,
            0.0 as stock_adicional_solicitado,
            0.0 as stock_adicional_aprobado,
            'Sugerido para ruta' as observacion
        FROM public."PresentacionProducto" pp
        JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
        WHERE pp."Activo" = true
        ORDER BY prod."NombreProducto" ASC, pp."CodigoPresentacion" ASC
        LIMIT 15;
    """)
    return [dict(r) for r in db.execute(sql_sug).mappings().fetchall()]


def _asegurar_paradas_reales_asignacion(db: Session, id_asignacion: int, id_ruta: int, id_sucursal: int, id_chofer: int):
    """
    Garantiza que la asignación tenga paradas reales de RutaPuntoVenta o Pedido
    para que la hoja de ruta nunca retorne paradas vacías ([]).
    """
    cant_pv = db.execute(text("""
        SELECT COUNT(*) FROM public."RutaPuntoVenta" WHERE "IdRutaDistribucion" = :rid;
    """), {"rid": id_ruta}).scalar() or 0

    if cant_pv == 0:
        pedidos = db.execute(text("""
            SELECT "IdPedido", "IdPuntoVenta"
            FROM public."Pedido"
            WHERE ("IdAsignacionRuta" = :asig_id OR ("IdUsuarioRepartidor" = :cid AND "FechaPedido" = CURRENT_DATE))
              AND "IdPuntoVenta" IS NOT NULL;
        """), {"asig_id": id_asignacion, "cid": id_chofer}).fetchall()

        orden = 1
        for ped in pedidos:
            db.execute(text("""
                UPDATE public."Pedido"
                SET "IdAsignacionRuta" = :asig_id
                WHERE "IdPedido" = :pid AND ("IdAsignacionRuta" IS NULL OR "IdAsignacionRuta" != :asig_id);
            """), {"asig_id": id_asignacion, "pid": ped.IdPedido})

            db.execute(text("""
                INSERT INTO public."RutaPuntoVenta" ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita")
                VALUES (:rid, :pvid, :orden)
                ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta") DO NOTHING;
            """), {"rid": id_ruta, "pvid": ped.IdPuntoVenta, "orden": orden})
            orden += 1

        cant_pv_recheck = db.execute(text("""
            SELECT COUNT(*) FROM public."RutaPuntoVenta" WHERE "IdRutaDistribucion" = :rid;
        """), {"rid": id_ruta}).scalar() or 0

        if cant_pv_recheck == 0:
            puntos_suc = db.execute(text("""
                SELECT pv."IdPuntoVenta"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE c."IdSucursal" = :sid
                  AND pv."Activo" = true
                ORDER BY pv."IdPuntoVenta" ASC
                LIMIT 5;
            """), {"sid": id_sucursal}).fetchall()

            for idx, pv_item in enumerate(puntos_suc, 1):
                db.execute(text("""
                    INSERT INTO public."RutaPuntoVenta" ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita")
                    VALUES (:rid, :pvid, :orden)
                    ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta") DO NOTHING;
                """), {"rid": id_ruta, "pvid": pv_item.IdPuntoVenta, "orden": idx})


# -------------------------------------------------------------
# SOLICITUDES DE CARGA DE CAMIÓN
# -------------------------------------------------------------
@RutaRouter.post("/solicitudes-carga", response_model=dict)
def crear_solicitud_carga(
    dto: SolicitudCargaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    El chofer solicita carga de camión registrando stock remanente + stock adicional solicitado.
    """
    if not dto.IdChofer and not dto.id_chofer:
        dto.IdChofer = usuario.get("IdUsuario")
        dto.id_chofer = usuario.get("IdUsuario")
    res = RutaService(db).CrearSolicitudCarga(dto)
    _invalidar_cache_logistica()
    return res

@RutaRouter.get("/solicitudes-carga", response_model=list[dict])
def listar_solicitudes_carga(
    sucursal_id: Optional[int] = Query(None, description="Filtrar por ID de sucursal"),
    id_sucursal: Optional[int] = Query(None, description="Alias sucursal"),
    id_asignacion: Optional[int] = Query(None, description="Filtrar por asignación"),
    estado: Optional[str] = Query(None, description="Filtrar por estado (PENDIENTE, APROBADO, RECHAZADO)"),
    fecha: Optional[date] = Query(None, description="Filtrar por fecha"),
    limit: Optional[int] = Query(None, ge=1, le=500, description="Límite de registros"),
    offset: int = Query(0, ge=0, description="Desplazamiento para paginación"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Lista las solicitudes de carga de camión con desglose de stock remanente en camión
    (consulta real a inventario_chofer con cantidad > 0) + stock adicional pedido.
    Usa precarga en lote para evitar N+1 y predicado de fecha SARGable.
    """
    if not alcance.puede_ver_todas:
        suc_efectiva = alcance.sucursal_efectiva
    else:
        suc_efectiva = id_sucursal or sucursal_id

    conds = []
    params = {}

    if suc_efectiva:
        conds.append('r."IdSucursal" = :suc_id')
        params["suc_id"] = int(suc_efectiva)

    if id_asignacion is not None:
        conds.append('s."id_asignacion_ruta" = :id_asig')
        params["id_asig"] = int(id_asignacion)

    if estado:
        est_norm = str(estado).strip().upper()
        if est_norm.startswith("APROB"):
            conds.append("s.\"estado\" IN ('APROBADO', 'APROBADA')")
        elif est_norm.startswith("OBSERV"):
            conds.append("s.\"estado\" IN ('OBSERVADO', 'OBSERVADA', 'CARGA_OBSERVADA')")
        elif est_norm.startswith("RECHAZ"):
            conds.append("s.\"estado\" IN ('RECHAZADO', 'RECHAZADA', 'CARGA_RECHAZADA')")
        elif est_norm.startswith("PEND"):
            conds.append("s.\"estado\" IN ('PENDIENTE', 'CARGA_SOLICITADA')")
        else:
            conds.append('s."estado" = :estado')
            params["estado"] = estado

    if fecha:
        conds.append('s."fecha_solicitud" >= :fecha_inicio AND s."fecha_solicitud" < :fecha_fin')
        params["fecha_inicio"] = datetime(fecha.year, fecha.month, fecha.day)
        params["fecha_fin"] = datetime(fecha.year, fecha.month, fecha.day) + timedelta(days=1)

    where_sql = f"WHERE {' AND '.join(conds)}" if conds else ""

    limit_sql = ""
    if limit is not None:
        limit_sql = "LIMIT :limit OFFSET :offset"
        params["limit"] = limit
        params["offset"] = offset

    sql = f"""
        SELECT 
            s."id_solicitud",
            s."id_asignacion_ruta",
            s."id_chofer",
            CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "nombre_chofer",
            r."IdSucursal" as "id_sucursal",
            r."NombreRuta" as "nombre_ruta",
            s."estado",
            s."observacion_chofer",
            s."observacion_admin",
            s."id_admin_revision",
            s."fecha_solicitud",
            s."fecha_revision",
            s."created_at"
        FROM public."solicitud_carga_camion" s
        JOIN public."Usuario" u ON s."id_chofer" = u."IdUsuario"
        JOIN public."AsignacionRuta" ar ON s."id_asignacion_ruta" = ar."IdAsignacionRuta"
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        {where_sql}
        ORDER BY s."fecha_solicitud" DESC, s."id_solicitud" DESC
        {limit_sql};
    """

    filas = db.execute(text(sql), params).mappings().fetchall()
    if not filas:
        return []

    chofer_ids = list(dict.fromkeys(int(f["id_chofer"]) for f in filas if f.get("id_chofer") is not None))
    sol_ids = [int(f["id_solicitud"]) for f in filas if f.get("id_solicitud") is not None]
    suc_ids = list(dict.fromkeys(int(f["id_sucursal"]) for f in filas if f.get("id_sucursal") is not None))

    # 1. Precarga en lote: stock remanente por chofer (1 query para 1 o N choferes)
    stock_por_chofer: dict[int, list[dict]] = {}
    if len(chofer_ids) == 1:
        stock_por_chofer[chofer_ids[0]] = _obtener_stock_remanente_real_chofer(db, chofer_ids[0])
    elif len(chofer_ids) > 1:
        sql_rem_bulk = text("""
            SELECT 
                ic.chofer_id,
                ic.presentacion_id as id_presentacion,
                ic.presentacion_id as "IdPresentacion",
                pp."CodigoPresentacion" as codigo_presentacion,
                pp."CodigoPresentacion" as "CodigoPresentacion",
                prod."NombreProducto" as nombre_producto,
                prod."NombreProducto" as "NombreProducto",
                COALESCE(pp."TipoContenedor", 'Paquete') as tipo_contenedor,
                COALESCE(pp."TipoContenedor", 'Paquete') as "TipoContenedor",
                SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as cantidad,
                SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as stock_remanente,
                SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) as cantidad_remanente,
                SUM(ic.cantidad_cargada) as cantidad_cargada,
                SUM(ic.cantidad_vendida) as cantidad_vendida,
                MAX(ic.precio_vigente_carga) as precio_vigente_carga
            FROM public.inventario_chofer ic
            JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE ic.chofer_id = ANY(:chofer_ids)
            GROUP BY ic.chofer_id, ic.presentacion_id, pp."CodigoPresentacion", prod."NombreProducto", pp."TipoContenedor"
            HAVING SUM(COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))) > 0
            ORDER BY ic.chofer_id ASC, prod."NombreProducto" ASC, pp."CodigoPresentacion" ASC;
        """)
        for r in db.execute(sql_rem_bulk, {"chofer_ids": chofer_ids}).mappings().fetchall():
            item = dict(r)
            cid_raw = item.pop("chofer_id", None)
            cid = int(cid_raw) if cid_raw is not None else (chofer_ids[0] if len(chofer_ids) == 1 else None)
            if cid is not None:
                stock_por_chofer.setdefault(cid, []).append(item)

    # 2. Precarga en lote: detalles de solicitudes
    detalles_por_sol: dict[int, list[dict]] = {}
    if sol_ids:
        sql_det_bulk = text("""
            SELECT 
                d."id_detalle",
                d."id_solicitud",
                d."id_presentacion",
                pp."CodigoPresentacion",
                prod."NombreProducto",
                pp."TipoContenedor",
                COALESCE(d."stock_remanente", 0) as "stock_remanente",
                COALESCE(d."stock_adicional_solicitado", 0) as "stock_adicional_solicitado",
                COALESCE(d."stock_adicional_aprobado", 0) as "stock_adicional_aprobado",
                d."observacion"
            FROM public."detalle_solicitud_carga_camion" d
            JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE d."id_solicitud" = ANY(:sol_ids)
            ORDER BY d."id_solicitud" ASC, prod."NombreProducto" ASC;
        """)
        for d in db.execute(sql_det_bulk, {"sol_ids": sol_ids}).mappings().fetchall():
            det = dict(d)
            sid_raw = det.get("id_solicitud")
            sid = int(sid_raw) if sid_raw is not None else (sol_ids[0] if len(sol_ids) == 1 else None)
            if sid is not None:
                detalles_por_sol.setdefault(sid, []).append(det)

    # 3. Precarga única de presentaciones sugeridas (solo si alguna solicitud no tiene detalles)
    sugeridas_cache: Optional[list[dict]] = None
    if any(int(f["id_solicitud"]) not in detalles_por_sol for f in filas):
        sugeridas_cache = _obtener_presentaciones_sugeridas_ruta(db)

    # 4. Precarga en lote: nombres de sucursales (1 query para 1 o N sucursales)
    sucursales_map: dict[int, str] = {}
    if len(suc_ids) == 1:
        sucursales_map[suc_ids[0]] = _obtener_nombre_sucursal(db, suc_ids[0])
    elif len(suc_ids) > 1:
        for r in db.execute(
            text('SELECT id, nombre FROM public.sucursales WHERE id = ANY(:suc_ids);'),
            {"suc_ids": suc_ids}
        ).fetchall():
            if r[1]:
                sucursales_map[int(r[0])] = r[1]

    resultado = []
    for f in filas:
        sol_dict = dict(f)
        if sol_dict.get("fecha_solicitud"):
            sol_dict["fecha_solicitud"] = sol_dict["fecha_solicitud"].isoformat()
        if sol_dict.get("fecha_revision"):
            sol_dict["fecha_revision"] = sol_dict["fecha_revision"].isoformat()
        if sol_dict.get("created_at"):
            sol_dict["created_at"] = sol_dict["created_at"].isoformat()

        cid = int(f["id_chofer"]) if f.get("id_chofer") is not None else None
        sid = int(f["id_solicitud"])
        suc_id_row = int(f["id_sucursal"]) if f.get("id_sucursal") is not None else None

        sol_dict["stock_remanente"] = [dict(x) for x in stock_por_chofer.get(cid, [])] if cid is not None else []

        detalles = detalles_por_sol.get(sid)
        if not detalles:
            detalles = [dict(x) for x in (sugeridas_cache or [])]

        sol_dict["detalles"] = detalles
        sol_dict["items"] = detalles
        sol_dict["items_solicitados"] = detalles
        if suc_id_row is None:
            sol_dict["nombre_sucursal"] = "Sucursal Central Sucre"
        else:
            sol_dict["nombre_sucursal"] = sucursales_map.get(suc_id_row) or f"Sucursal {suc_id_row}"
        resultado.append(sol_dict)

    return resultado

@RutaRouter.get("/solicitudes-carga/{id_solicitud}", response_model=dict)
def obtener_solicitud_carga(
    id_solicitud: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sol = RutaService(db).ObtenerSolicitudCargaPorId(id_solicitud)
    if not sol:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de carga no encontrada")

    id_chofer = sol.get("id_chofer")
    if id_chofer:
        sol["stock_remanente"] = _obtener_stock_remanente_real_chofer(db, id_chofer)

    detalles = sol.get("detalles") or sol.get("items_solicitados") or []
    if not detalles and not sol.get("stock_remanente"):
        id_suc = sol.get("id_sucursal")
        detalles = _obtener_presentaciones_sugeridas_ruta(db, id_suc)
        sol["detalles"] = detalles
    elif not detalles:
        sol["detalles"] = []

    sol["items"] = detalles
    sol["items_solicitados"] = detalles
    sol["nombre_sucursal"] = _obtener_nombre_sucursal(db, sol.get("id_sucursal"))
    return sol

@RutaRouter.put("/solicitudes-carga/{id_solicitud}/revisar", response_model=dict)
def revisar_solicitud_carga(
    id_solicitud: int,
    dto: SolicitudCargaRevision,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Supervisor o Administrador aprueba o rechaza la carga del camión.
    """
    res = RutaService(db).RevisarSolicitudCarga(id_solicitud, dto, usuario["IdUsuario"])
    _invalidar_cache_logistica()
    return res

# -------------------------------------------------------------
# AUDITORÍA / REVISIÓN WEB
# -------------------------------------------------------------
@RutaRouter.put("/entregas/{id_pedido}/revisar-web", response_model=dict)
def revisar_entrega_web(
    id_pedido: int,
    dto: RevisionWebOperacionRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Auditoría Web para aprobar, observar o rechazar una entrega física.
    """
    res = RutaService(db).RevisarEntregaWeb(id_pedido, dto, usuario["IdUsuario"])
    _invalidar_cache_logistica()
    return res

@RutaRouter.put("/pagos/{id_pago_pedido}/revisar-web", response_model=dict)
def revisar_pago_web(
    id_pago_pedido: int,
    dto: RevisionWebOperacionRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Auditoría Web para aprobar, observar o rechazar un pago o cobro de ruta.
    """
    res = RutaService(db).RevisarPagoWeb(id_pago_pedido, dto, usuario["IdUsuario"])
    _invalidar_cache_logistica()
    return res


# -------------------------------------------------------------
# RESOLUCIÓN Y APROBACIÓN DE CARGA EN WEB (4 ESTADOS)
# -------------------------------------------------------------
@RutaRouter.post("/asignaciones/{id}/resolver-carga", response_model=dict)
@RutaRouter.post("/asignaciones/{id_asignacion}/resolver-carga", response_model=dict)
@RutaRouter.post("/asignaciones/{id}/aprobar-carga", response_model=dict)
@RutaRouter.post("/asignaciones/{id_asignacion}/aprobar-carga", response_model=dict)
async def resolver_carga_camion_web(
    id: Optional[int] = None,
    id_asignacion: Optional[int] = None,
    dto: Optional[ResolverCargaRequest] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Resolución y Aprobación de Carga de Camión en Web:
    Soporta los 4 estados de ciclo de vida con 3 decisiones ejecutables:
    - 'APROBADA': Suma stock aprobado a inventario_chofer (cargada + remanente),
      pasa AsignacionRuta.estado_operativo = 'APROBADA_EN_RUTA',
      asegura paradas reales de RutaPuntoVenta o Pedido (nunca paradas: []),
      actualiza solicitud_carga_camion a 'APROBADA',
      emite WS 'carga_camion_aprobada' y 'carga_camion_resuelta'.
    - 'OBSERVADA': Pasa AsignacionRuta.estado_operativo = 'CARGA_OBSERVADA',
      guarda la observación, mantiene bloqueada la ruta para el móvil,
      actualiza solicitud_carga_camion a 'OBSERVADA',
      emite WS 'carga_camion_observada' y 'carga_camion_resuelta'.
    - 'RECHAZADA': Pasa AsignacionRuta.estado_operativo = 'CARGA_RECHAZADA',
      guarda motivo, mantiene bloqueada la ruta para el móvil,
      actualiza solicitud_carga_camion a 'RECHAZADA',
      emite WS 'carga_camion_rechazada' y 'carga_camion_resuelta'.
    """
    asig_id = id if id is not None else id_asignacion
    if not asig_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="ID de asignación requerido")

    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal", r."IdRutaDistribucion", ar."estado_operativo"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_asig, {"asig_id": asig_id}).fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no encontrada")

    alcance.validar_recurso(asig.IdSucursal, nombre_recurso="asignación de ruta", responder_404=True)
    chofer_id = asig.IdUsuarioRepartidor
    sucursal_id = asig.IdSucursal
    ruta_id = asig.IdRutaDistribucion
    nombre_sucursal = _obtener_nombre_sucursal(db, sucursal_id)

    raw_decision = (
        getattr(dto, "decision", None)
        or getattr(dto, "Estado", None)
        or getattr(dto, "estado", None)
        or "APROBADA"
    )
    raw_decision = str(raw_decision or "").strip().upper()
    if raw_decision in ("APROBADO", "APROBADA"):
        decision = "APROBADA"
    elif raw_decision in ("OBSERVADO", "OBSERVADA", "CARGA_OBSERVADA"):
        decision = "OBSERVADA"
    elif raw_decision in ("RECHAZADO", "RECHAZADA", "CARGA_RECHAZADA"):
        decision = "RECHAZADA"
    else:
        decision = "APROBADA"

    obs_texto = (
        getattr(dto, "observacion", None)
        or getattr(dto, "Observacion", None)
        or getattr(dto, "motivo", None)
        or getattr(dto, "ObservacionAdmin", None)
        or ""
    ).strip()

    # Buscar solicitud_carga_camion pendiente o activa si existe
    sql_sol = text("""
        SELECT id_solicitud, estado
        FROM public.solicitud_carga_camion
        WHERE id_asignacion_ruta = :asig_id
        ORDER BY id_solicitud DESC LIMIT 1;
    """)
    sol = db.execute(sql_sol, {"asig_id": asig_id}).fetchone()

    # Si la asignación ya está en curso o ya tiene carga aprobada previa: responder 409 Conflict
    if decision == "APROBADA" and (
        asig.estado_operativo in ("APROBADA_EN_RUTA", "EN_RUTA")
        or (sol and sol.estado == "APROBADA")
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta ruta ya tiene su carga aprobada"
        )

    ahora_local = ahora_bolivia()
    timestamp_iso = ahora_local.isoformat()

    if decision == "APROBADA":
        items_a_aprobar = []
        lista_items = (
            getattr(dto, "items_aprobados", None)
            or getattr(dto, "items", None)
            or getattr(dto, "ItemsAprobados", None)
        ) if dto else None

        # Regla S7: Bloquear aprobación de carga cuando no existe solicitud pendiente ni carga adicional explícita
        tiene_sol_pendiente = bool(sol and str(sol.estado or "").strip().upper() == "PENDIENTE")
        if not tiene_sol_pendiente and not lista_items:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No existe una solicitud de carga pendiente para aprobar."
            )

        if lista_items:
            for it in lista_items:
                if isinstance(it, dict):
                    pid = it.get("presentacion_id") or it.get("IdPresentacion") or it.get("id_presentacion")
                    cant = it.get("cantidad_aprobada") or it.get("stock_adicional_aprobado") or it.get("cantidad") or 0.0
                    if pid:
                        items_a_aprobar.append(ItemAprobarCargaDTO(presentacion_id=int(pid), cantidad_aprobada=float(cant)))
                elif hasattr(it, "presentacion_id"):
                    items_a_aprobar.append(it)
        elif sol:
            sql_det = text("""
                SELECT id_presentacion, stock_adicional_solicitado
                FROM public.detalle_solicitud_carga_camion
                WHERE id_solicitud = :sid;
            """)
            rows_det = db.execute(sql_det, {"sid": sol.id_solicitud}).fetchall()
            for r in rows_det:
                items_a_aprobar.append(ItemAprobarCargaDTO(
                    presentacion_id=r.id_presentacion,
                    cantidad_aprobada=float(r.stock_adicional_solicitado)
                ))

        # Validación de stock: permitir aprobación si hay carga adicional O stock remanente en el camión
        total_adicional = sum(float(it.cantidad_aprobada or 0.0) for it in items_a_aprobar)
        sql_rem_total = text("""
            SELECT COALESCE(SUM(COALESCE(cantidad_remanente, GREATEST(cantidad_cargada - cantidad_vendida, 0))), 0)
            FROM public.inventario_chofer
            WHERE chofer_id = :cid;
        """)
        total_remanente = float(db.execute(sql_rem_total, {"cid": chofer_id}).scalar() or 0.0)

        if total_adicional <= 0 and total_remanente <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No hay stock en el camión ni carga solicitada para habilitar la ruta"
            )

        try:
            # Sumar stock adicional a inventario_chofer (cargada + remanente) omitiendo cantidades <= 0
            for item in items_a_aprobar:
                cant = float(item.cantidad_aprobada or 0.0)
                pid = item.presentacion_id

                if sol:
                    db.execute(text("""
                        UPDATE public.detalle_solicitud_carga_camion
                        SET stock_adicional_aprobado = :cant
                        WHERE id_solicitud = :sid AND id_presentacion = :pid;
                    """), {"cant": cant, "sid": sol.id_solicitud, "pid": pid})

                # Validación de negocio: no registrar filas con cantidad <= 0 en inventario_chofer
                if cant <= 0.0:
                    continue

                existe = db.execute(text("""
                    SELECT id, cantidad_cargada, cantidad_remanente
                    FROM public.inventario_chofer
                    WHERE chofer_id = :uid AND presentacion_id = :pid
                    ORDER BY id DESC LIMIT 1;
                """), {"uid": chofer_id, "pid": pid}).fetchone()

                if existe:
                    db.execute(text("""
                        UPDATE public.inventario_chofer
                        SET cantidad_cargada = cantidad_cargada + :cant,
                            cantidad_remanente = cantidad_remanente + :cant,
                            fecha_carga = :fecha_carga
                        WHERE id = :id_inv;
                    """), {"cant": cant, "id_inv": existe.id, "fecha_carga": ahora_local})
                else:
                    db.execute(text("""
                        INSERT INTO public.inventario_chofer (
                            chofer_id, sucursal_id, presentacion_id, cantidad_cargada,
                            cantidad_vendida, cantidad_remanente, precio_vigente_carga, fecha_carga
                        ) VALUES (
                            :uid, :sid, :pid, :cant,
                            0, :cant,
                            COALESCE((
                                SELECT "PrecioUnitario"
                                FROM public."PrecioProducto"
                                WHERE "IdPresentacion" = :pid
                                  AND ("IdSucursal" = :sid OR "IdSucursal" IS NULL)
                                  AND "Activo" = TRUE
                                ORDER BY ("IdSucursal" = :sid) DESC, "IdPrecioProducto" DESC
                                LIMIT 1
                            ), 0.0),
                            :fecha_carga
                        );
                    """), {"uid": chofer_id, "sid": sucursal_id, "pid": pid, "cant": cant, "fecha_carga": ahora_local})

            if sol:
                db.execute(text("""
                    UPDATE public.solicitud_carga_camion
                    SET estado = 'APROBADA',
                        observacion_admin = :obs,
                        id_admin_revision = :admin_id,
                        fecha_revision = :fecha_rev
                    WHERE id_solicitud = :sid;
                """), {
                    "obs": obs_texto or "Carga aprobada en Web",
                    "admin_id": usuario["IdUsuario"],
                    "sid": sol.id_solicitud,
                    "fecha_rev": ahora_local
                })
            else:
                db.execute(text("""
                    INSERT INTO public.solicitud_carga_camion (
                        id_asignacion_ruta, id_chofer, estado, observacion_admin, id_admin_revision, fecha_solicitud, fecha_revision, created_at
                    ) VALUES (
                        :asig_id, :chofer_id, 'APROBADA', :obs, :admin_id, :fecha_sol, :fecha_rev, :fecha_sol
                    );
                """), {
                    "asig_id": asig_id,
                    "chofer_id": chofer_id,
                    "obs": obs_texto or "Carga aprobada en Web",
                    "admin_id": usuario["IdUsuario"],
                    "fecha_sol": ahora_local,
                    "fecha_rev": ahora_local
                })

            # Marcar AsignacionRuta activa principal
            db.execute(text("""
                UPDATE public."AsignacionRuta"
                SET "estado_operativo" = 'APROBADA_EN_RUTA',
                    "Estado" = 'En Ruta'
                WHERE "IdAsignacionRuta" = :asig_id;
            """), {"asig_id": asig_id})

            # Asegurar paradas reales de RutaPuntoVenta o Pedido para nunca devolver paradas vacías
            _asegurar_paradas_reales_asignacion(db, asig_id, ruta_id, sucursal_id, chofer_id)

            # Notificación Interna para el chofer sin emojis con sucursal
            notif_msg = f"Su solicitud de carga ha sido aprobada en {nombre_sucursal}. Puede iniciar el reparto."
            db.execute(text("""
                INSERT INTO public."NotificacionInterna" (
                    "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
                ) VALUES (
                    :uid, 'Carga de Camion Aprobada', :msg, 'CARGA_APROBADA', :asig_id, false, :fecha_crea
                );
            """), {
                "uid": chofer_id,
                "msg": notif_msg,
                "asig_id": asig_id,
                "fecha_crea": ahora_local
            })

            db.commit()
            _invalidar_cache_logistica()
        except Exception as e_bd:
            db.rollback()
            logger.error(f"[resolver_carga_camion_web] Error en transacción BD: {e_bd}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Error al procesar la carga en base de datos: {e_bd}"
            )

        # Emitir WebSockets
        evento_aprobada = {
            "tipo": "carga_camion_aprobada",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "APROBADA_EN_RUTA",
            "habilitada_para_reparto": True,
            "timestamp": timestamp_iso
        }
        evento_resuelta = {
            "tipo": "carga_camion_resuelta",
            "decision": "APROBADA",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "APROBADA_EN_RUTA",
            "habilitada_para_reparto": True,
            "observacion": obs_texto or "Carga aprobada en Web",
            "timestamp": timestamp_iso
        }
        try:
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_aprobada)
            await flota_ws_manager.emitir_a_web(evento_aprobada, sucursal_id)
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_resuelta)
            await flota_ws_manager.emitir_a_web(evento_resuelta, sucursal_id)
        except Exception as e_ws:
            logger.debug(f"[WS carga_camion_aprobada] Error emitiendo ws: {e_ws}")

        return {
            "codigo": "EXITO",
            "mensaje": "Carga de camión aprobada exitosamente",
            "datos": {
                "id_asignacion": asig_id,
                "decision": "APROBADA",
                "estado_operativo": "APROBADA_EN_RUTA",
                "habilitada_para_reparto": True,
                "id_sucursal": sucursal_id,
                "nombre_sucursal": nombre_sucursal
            }
        }

    elif decision == "OBSERVADA":
        try:
            if sol:
                db.execute(text("""
                    UPDATE public.solicitud_carga_camion
                    SET estado = 'OBSERVADA',
                        observacion_admin = :obs,
                        id_admin_revision = :admin_id,
                        fecha_revision = :fecha_rev
                    WHERE id_solicitud = :sid;
                """), {
                    "obs": obs_texto or "Carga observada en Web por supervisión",
                    "admin_id": usuario["IdUsuario"],
                    "sid": sol.id_solicitud,
                    "fecha_rev": ahora_local
                })
            else:
                db.execute(text("""
                    INSERT INTO public.solicitud_carga_camion (
                        id_asignacion_ruta, id_chofer, estado, observacion_admin, id_admin_revision, fecha_solicitud, fecha_revision, created_at
                    ) VALUES (
                        :asig_id, :chofer_id, 'OBSERVADA', :obs, :admin_id, :fecha_sol, :fecha_rev, :fecha_sol
                    );
                """), {
                    "asig_id": asig_id,
                    "chofer_id": chofer_id,
                    "obs": obs_texto or "Carga observada en Web por supervisión",
                    "admin_id": usuario["IdUsuario"],
                    "fecha_sol": ahora_local,
                    "fecha_rev": ahora_local
                })

            db.execute(text("""
                UPDATE public."AsignacionRuta"
                SET "estado_operativo" = 'CARGA_OBSERVADA',
                    "Observacion" = COALESCE(:obs, "Observacion")
                WHERE "IdAsignacionRuta" = :asig_id;
            """), {
                "asig_id": asig_id,
                "obs": obs_texto or "Carga observada en supervisión"
            })

            notif_msg = f"Su carga ha sido observada: {obs_texto or 'Por favor revise los detalles con supervisión'}. Ruta bloqueada en {nombre_sucursal}."
            db.execute(text("""
                INSERT INTO public."NotificacionInterna" (
                    "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
                ) VALUES (
                    :uid, 'Carga de Camion Observada', :msg, 'CARGA_OBSERVADA', :asig_id, false, :fecha_crea
                );
            """), {
                "uid": chofer_id,
                "msg": notif_msg,
                "asig_id": asig_id,
                "fecha_crea": ahora_local
            })

            db.commit()
            _invalidar_cache_logistica()
        except Exception as e_bd:
            db.rollback()
            logger.error(f"[resolver_carga_camion_web OBSERVADA] Error BD: {e_bd}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Error al registrar observación de carga: {e_bd}"
            )

        evento_observada = {
            "tipo": "carga_camion_observada",
            "decision": "OBSERVADA",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "CARGA_OBSERVADA",
            "habilitada_para_reparto": False,
            "observacion": obs_texto,
            "timestamp": timestamp_iso
        }
        evento_resuelta = {
            "tipo": "carga_camion_resuelta",
            "decision": "OBSERVADA",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "CARGA_OBSERVADA",
            "habilitada_para_reparto": False,
            "observacion": obs_texto,
            "timestamp": timestamp_iso
        }
        try:
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_observada)
            await flota_ws_manager.emitir_a_web(evento_observada, sucursal_id)
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_resuelta)
            await flota_ws_manager.emitir_a_web(evento_resuelta, sucursal_id)
        except Exception as e_ws:
            logger.debug(f"[WS carga_camion_observada] Error emitiendo ws: {e_ws}")

        return {
            "codigo": "EXITO",
            "mensaje": "Carga de camión observada exitosamente",
            "datos": {
                "id_asignacion": asig_id,
                "decision": "OBSERVADA",
                "estado_operativo": "CARGA_OBSERVADA",
                "habilitada_para_reparto": False,
                "observacion": obs_texto,
                "id_sucursal": sucursal_id,
                "nombre_sucursal": nombre_sucursal
            }
        }

    else:  # RECHAZADA
        try:
            if sol:
                db.execute(text("""
                    UPDATE public.solicitud_carga_camion
                    SET estado = 'RECHAZADA',
                        observacion_admin = :obs,
                        id_admin_revision = :admin_id,
                        fecha_revision = :fecha_rev
                    WHERE id_solicitud = :sid;
                """), {
                    "obs": obs_texto or "Carga rechazada en Web por supervisión",
                    "admin_id": usuario["IdUsuario"],
                    "sid": sol.id_solicitud,
                    "fecha_rev": ahora_local
                })
            else:
                db.execute(text("""
                    INSERT INTO public.solicitud_carga_camion (
                        id_asignacion_ruta, id_chofer, estado, observacion_admin, id_admin_revision, fecha_solicitud, fecha_revision, created_at
                    ) VALUES (
                        :asig_id, :chofer_id, 'RECHAZADA', :obs, :admin_id, :fecha_sol, :fecha_rev, :fecha_sol
                    );
                """), {
                    "asig_id": asig_id,
                    "chofer_id": chofer_id,
                    "obs": obs_texto or "Carga rechazada en Web por supervisión",
                    "admin_id": usuario["IdUsuario"],
                    "fecha_sol": ahora_local,
                    "fecha_rev": ahora_local
                })

            db.execute(text("""
                UPDATE public."AsignacionRuta"
                SET "estado_operativo" = 'CARGA_RECHAZADA',
                    "Observacion" = COALESCE(:obs, "Observacion")
                WHERE "IdAsignacionRuta" = :asig_id;
            """), {
                "asig_id": asig_id,
                "obs": obs_texto or "Carga rechazada por supervisión"
            })

            notif_msg = f"Su solicitud de carga ha sido rechazada: {obs_texto or 'Carga no autorizada'}. Sucursal: {nombre_sucursal}."
            db.execute(text("""
                INSERT INTO public."NotificacionInterna" (
                    "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
                ) VALUES (
                    :uid, 'Carga de Camion Rechazada', :msg, 'CARGA_RECHAZADA', :asig_id, false, :fecha_crea
                );
            """), {
                "uid": chofer_id,
                "msg": notif_msg,
                "asig_id": asig_id,
                "fecha_crea": ahora_local
            })

            db.commit()
            _invalidar_cache_logistica()
        except Exception as e_bd:
            db.rollback()
            logger.error(f"[resolver_carga_camion_web RECHAZADA] Error BD: {e_bd}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Error al registrar rechazo de carga: {e_bd}"
            )

        evento_rechazada = {
            "tipo": "carga_camion_rechazada",
            "decision": "RECHAZADA",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "CARGA_RECHAZADA",
            "habilitada_para_reparto": False,
            "observacion": obs_texto,
            "timestamp": timestamp_iso
        }
        evento_resuelta = {
            "tipo": "carga_camion_resuelta",
            "decision": "RECHAZADA",
            "id_asignacion": asig_id,
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "nombre_sucursal": nombre_sucursal,
            "estado_operativo": "CARGA_RECHAZADA",
            "habilitada_para_reparto": False,
            "observacion": obs_texto,
            "timestamp": timestamp_iso
        }
        try:
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_rechazada)
            await flota_ws_manager.emitir_a_web(evento_rechazada, sucursal_id)
            await flota_ws_manager.emitir_a_chofer(chofer_id, evento_resuelta)
            await flota_ws_manager.emitir_a_web(evento_resuelta, sucursal_id)
        except Exception as e_ws:
            logger.debug(f"[WS carga_camion_rechazada] Error emitiendo ws: {e_ws}")

        return {
            "codigo": "EXITO",
            "mensaje": "Carga de camión rechazada exitosamente",
            "datos": {
                "id_asignacion": asig_id,
                "decision": "RECHAZADA",
                "estado_operativo": "CARGA_RECHAZADA",
                "habilitada_para_reparto": False,
                "observacion": obs_texto,
                "id_sucursal": sucursal_id,
                "nombre_sucursal": nombre_sucursal
            }
        }


# Alias de compatibilidad total con endpoints anteriores
aprobar_carga_camion_web = resolver_carga_camion_web


# -------------------------------------------------------------
# REASIGNACIÓN DE RUTA A OTRO CHOFER
# -------------------------------------------------------------
@RutaRouter.post("/asignaciones/{id_asignacion}/cancelar", response_model=dict)
async def cancelar_asignacion_ruta(
    id_asignacion: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Cancela formalmente una asignación de ruta registrando motivo, auditoría y notificación al chofer."""
    motivo = str((dto or {}).get("motivo") or (dto or {}).get("observacion") or "").strip()
    if len(motivo) < 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Debe indicar un motivo claro de cancelación (mínimo 4 caracteres)."
        )

    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", ar."Estado", ar."estado_operativo",
               ar."Observacion", r."IdSucursal", r."NombreRuta"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_asig, {"asig_id": id_asignacion}).fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")

    alcance.validar_recurso(asig.IdSucursal, nombre_recurso="asignación de ruta", responder_404=True)
    estado_actual = str(asig.Estado or "").strip().lower()
    if estado_actual in ("cancelada", "finalizada"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"La asignación ya se encuentra en estado '{asig.Estado}' y no puede cancelarse."
        )

    nueva_obs = f"{asig.Observacion or ''} [CANCELADA: {motivo}]".strip()
    db.execute(text("""
        UPDATE public."AsignacionRuta"
        SET "Estado" = 'Cancelada',
            "estado_operativo" = 'CANCELADA',
            "Observacion" = :obs,
            "observacion_cierre_admin" = :motivo,
            "cerrado_por_id" = :uid
        WHERE "IdAsignacionRuta" = :asig_id;
    """), {
        "obs": nueva_obs,
        "motivo": motivo,
        "uid": usuario["IdUsuario"],
        "asig_id": id_asignacion,
    })

    # Cancelar solicitudes de carga pendientes asociadas
    db.execute(text("""
        UPDATE public.solicitud_carga_camion
        SET estado = 'RECHAZADA',
            observacion_admin = COALESCE(observacion_admin || ' | ', '') || 'Ruta cancelada: ' || :motivo,
            fecha_revision = NOW(),
            id_admin_revision = :uid
        WHERE id_asignacion_ruta = :asig_id
          AND UPPER(COALESCE(estado, '')) = 'PENDIENTE';
    """), {"motivo": motivo, "uid": usuario["IdUsuario"], "asig_id": id_asignacion})

    AuditService(db).RegistrarAccion(
        id_usuario=usuario["IdUsuario"],
        accion="CANCELAR_ASIGNACION_RUTA",
        tabla="AsignacionRuta",
        id_registro=str(id_asignacion),
        detalles={
            "nombre_ruta": asig.NombreRuta,
            "id_chofer": asig.IdUsuarioRepartidor,
            "estado_anterior": asig.Estado,
            "motivo": motivo,
        },
    )

    if asig.IdUsuarioRepartidor:
        NotificationService.crear_notificacion(
            session=db,
            titulo="Ruta Cancelada",
            mensaje=f"La asignación de la ruta {asig.NombreRuta} fue cancelada. Motivo: {motivo}",
            tipo="RUTA_CANCELADA",
            id_usuario_destinatario=asig.IdUsuarioRepartidor,
            codigo_referencia=id_asignacion,
        )

    db.commit()
    _invalidar_cache_logistica()

    timestamp_iso = ahora_bolivia().isoformat()
    evento_ws = {
        "tipo": "ruta_cancelada",
        "id_asignacion": id_asignacion,
        "id_chofer": asig.IdUsuarioRepartidor,
        "id_sucursal": asig.IdSucursal,
        "nombre_ruta": asig.NombreRuta,
        "motivo": motivo,
        "timestamp": timestamp_iso,
    }
    try:
        if asig.IdUsuarioRepartidor:
            await flota_ws_manager.emitir_a_chofer(asig.IdUsuarioRepartidor, evento_ws)
        await flota_ws_manager.emitir_a_web(evento_ws, asig.IdSucursal)
    except Exception as e_ws:
        logger.debug(f"[WS ruta_cancelada] Error emitiendo ws: {e_ws}")

    return {
        "codigo": "EXITO",
        "mensaje": f"Asignación #{id_asignacion} cancelada correctamente.",
        "datos": {
            "id_asignacion": id_asignacion,
            "Estado": "Cancelada",
            "estado_operativo": "CANCELADA",
            "motivo": motivo,
        },
    }


@RutaRouter.post("/asignaciones/{id}/reasignar", response_model=dict)
@RutaRouter.post("/asignaciones/{id_asignacion}/reasignar", response_model=dict)
async def reasignar_ruta_asignacion(
    id: Optional[int] = None,
    id_asignacion: Optional[int] = None,
    dto: Optional[dict] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    asig_id = id if id is not None else id_asignacion
    if not asig_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="ID de asignación requerido")

    raw_dto = dto if isinstance(dto, dict) else (dto.model_dump() if dto is not None else {})
    motivo_raw = str(raw_dto.get("motivo") or "").strip()
    nuevo_id_chofer_raw = raw_dto.get("nuevo_id_chofer") or raw_dto.get("IdUsuarioRepartidor")
    transferir_stock = bool(raw_dto.get("transferir_stock", False))
    forzar_desde_ruta = bool(raw_dto.get("forzar_desde_ruta", False))

    if not nuevo_id_chofer_raw:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Debe indicar el chofer destino (nuevo_id_chofer)."
        )
    chofer_destino_id = int(nuevo_id_chofer_raw)

    if len(motivo_raw) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="El motivo de la reasignación es obligatorio (mínimo 5 caracteres)."
        )

    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", ar."IdRutaDistribucion",
               ar."FechaAsignacion", ar."Estado", ar."estado_operativo", ar."Observacion",
               r."IdSucursal", r."NombreRuta",
               CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreChoferActual"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_asig, {"asig_id": asig_id}).fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no encontrada")

    alcance.validar_recurso(asig.IdSucursal, nombre_recurso="asignación de ruta", responder_404=True)
    sucursal_id = asig.IdSucursal
    nombre_sucursal = _obtener_nombre_sucursal(db, sucursal_id)

    estado_actual = str(asig.Estado or "").strip().lower()
    if estado_actual in ("cancelada", "finalizada"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se puede reasignar una ruta que ya se encuentra cancelada o finalizada"
        )

    # Si está En Ruta o Pendiente y no viene forzar_desde_ruta=True, validar motivo detallado
    if not forzar_desde_ruta and estado_actual in ("en ruta", "pendiente") and len(motivo_raw) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Para reasignar una ruta activa o pendiente, debe especificar un motivo detallado (mínimo 8 caracteres) o gestionarlo desde la vista de Rutas."
        )

    chofer_origen_id = asig.IdUsuarioRepartidor

    if chofer_origen_id == chofer_destino_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El nuevo chofer debe ser diferente al chofer actualmente asignado"
        )

    # Validar que el chofer destino exista y sea activo
    sql_chofer_dest = text("""
        SELECT "IdUsuario", CONCAT("PrimerNombre", ' ', "ApellidoPaterno") as nombre_completo, "IdSucursal", "Activo"
        FROM public."Usuario"
        WHERE "IdUsuario" = :uid;
    """)
    chofer_dest = db.execute(sql_chofer_dest, {"uid": chofer_destino_id}).fetchone()
    if not chofer_dest or not chofer_dest.Activo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="El chofer destino no existe o se encuentra inactivo"
        )

    # Validar que el chofer destino no tenga ya una asignación activa para la misma fecha
    sql_dest_ocupado = text("""
        SELECT ar."IdAsignacionRuta", r."NombreRuta"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdUsuarioRepartidor" = :cid
          AND ar."FechaAsignacion" = :fec
          AND LOWER(TRIM(ar."Estado")) NOT IN ('cancelada', 'finalizada')
          AND ar."IdAsignacionRuta" != :asig_id
        LIMIT 1;
    """)
    dest_ocupado = db.execute(sql_dest_ocupado, {
        "cid": chofer_destino_id,
        "fec": asig.FechaAsignacion,
        "asig_id": asig_id
    }).fetchone()
    if dest_ocupado:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"El chofer {chofer_dest.nombre_completo} ya tiene la ruta '{dest_ocupado.NombreRuta}' asignada para esta fecha."
        )

    ahora_local = ahora_bolivia()
    timestamp_iso = ahora_local.isoformat()
    motivo_limpio = motivo_raw
    nombre_chofer_origen = asig.NombreChoferActual or f"Chofer #{chofer_origen_id}"
    nombre_chofer_destino = chofer_dest.nombre_completo

    nueva_obs = f"{asig.Observacion or ''} [Reasignada de {nombre_chofer_origen} a {nombre_chofer_destino}. Motivo: {motivo_limpio}]".strip()

    try:
        # Transferir stock a bordo si transferir_stock == True
        if transferir_stock:
            sql_stock_origen = text("""
                SELECT id, presentacion_id, cantidad_remanente, precio_vigente_carga
                FROM public.inventario_chofer
                WHERE chofer_id = :uid AND sucursal_id = :sid AND COALESCE(cantidad_remanente, 0) > 0;
            """)
            filas_stock = db.execute(sql_stock_origen, {"uid": chofer_origen_id, "sid": sucursal_id}).fetchall()
            for stk in filas_stock:
                cant_rem = float(stk.cantidad_remanente or 0)
                if cant_rem <= 0:
                    continue
                db.execute(text("""
                    UPDATE public.inventario_chofer
                    SET cantidad_remanente = 0,
                        cantidad_vendida = cantidad_vendida + :cant
                    WHERE id = :id_stk;
                """), {"cant": cant_rem, "id_stk": stk.id})

                existe_dest = db.execute(text("""
                    SELECT id FROM public.inventario_chofer
                    WHERE chofer_id = :uid AND presentacion_id = :pid
                    ORDER BY id DESC LIMIT 1;
                """), {"uid": chofer_destino_id, "pid": stk.presentacion_id}).fetchone()

                if existe_dest:
                    db.execute(text("""
                        UPDATE public.inventario_chofer
                        SET cantidad_cargada = cantidad_cargada + :cant,
                            cantidad_remanente = cantidad_remanente + :cant,
                            fecha_carga = :fecha_carga
                        WHERE id = :id_dest;
                    """), {"cant": cant_rem, "id_dest": existe_dest.id, "fecha_carga": ahora_local})
                else:
                    db.execute(text("""
                        INSERT INTO public.inventario_chofer (
                            chofer_id, sucursal_id, presentacion_id, cantidad_cargada,
                            cantidad_vendida, cantidad_remanente, precio_vigente_carga, fecha_carga
                        ) VALUES (
                            :uid, :sid, :pid, :cant,
                            0, :cant, :precio, :fecha_carga
                        );
                    """), {
                        "uid": chofer_destino_id,
                        "sid": sucursal_id,
                        "pid": stk.presentacion_id,
                        "cant": cant_rem,
                        "precio": stk.precio_vigente_carga or 0.0,
                        "fecha_carga": ahora_local
                    })

        # Actualizar AsignacionRuta con el nuevo chofer
        db.execute(text("""
            UPDATE public."AsignacionRuta"
            SET "IdUsuarioRepartidor" = :nuevo_uid,
                "Observacion" = :obs
            WHERE "IdAsignacionRuta" = :asig_id;
        """), {
            "nuevo_uid": chofer_destino_id,
            "obs": nueva_obs,
            "asig_id": asig_id
        })

        # Actualizar Pedidos asociados a esta asignación
        db.execute(text("""
            UPDATE public."Pedido"
            SET "IdUsuarioRepartidor" = :nuevo_uid
            WHERE "IdAsignacionRuta" = :asig_id;
        """), {"nuevo_uid": chofer_destino_id, "asig_id": asig_id})

        # Actualizar solicitudes de carga asociadas si existieran
        db.execute(text("""
            UPDATE public.solicitud_carga_camion
            SET id_chofer = :nuevo_uid
            WHERE id_asignacion_ruta = :asig_id;
        """), {"nuevo_uid": chofer_destino_id, "asig_id": asig_id})

        # Notificación Interna para chofer anterior
        db.execute(text("""
            INSERT INTO public."NotificacionInterna" (
                "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
            ) VALUES (
                :uid, 'Ruta Reasignada', :msg, 'RUTA_REASIGNADA', :asig_id, false, :fecha_crea
            );
        """), {
            "uid": chofer_origen_id,
            "msg": f"La ruta {asig.NombreRuta} ha sido reasignada a {nombre_chofer_destino}. Motivo: {motivo_limpio}",
            "asig_id": asig_id,
            "fecha_crea": ahora_local
        })

        # Notificación Interna para nuevo chofer
        db.execute(text("""
            INSERT INTO public."NotificacionInterna" (
                "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
            ) VALUES (
                :uid, 'Nueva Ruta Asignada', :msg, 'RUTA_ASIGNADA', :asig_id, false, :fecha_crea
            );
        """), {
            "uid": chofer_destino_id,
            "msg": f"Se le ha asignado la ruta {asig.NombreRuta} en {nombre_sucursal}. Motivo: {motivo_limpio}",
            "asig_id": asig_id,
            "fecha_crea": ahora_local
        })

        # Auditoría formal completa de la reasignación
        AuditService(db).RegistrarAccion(
            id_usuario=usuario["IdUsuario"],
            accion="REASIGNAR_ASIGNACION_RUTA",
            tabla="AsignacionRuta",
            id_registro=str(asig_id),
            detalles={
                "nombre_ruta": asig.NombreRuta,
                "chofer_anterior_id": chofer_origen_id,
                "chofer_anterior_nombre": nombre_chofer_origen,
                "chofer_nuevo_id": chofer_destino_id,
                "chofer_nuevo_nombre": nombre_chofer_destino,
                "estado_actual": asig.Estado,
                "forzar_desde_ruta": forzar_desde_ruta,
                "transferir_stock": transferir_stock,
                "motivo": motivo_limpio,
            },
        )

        db.commit()
        _invalidar_cache_logistica()
    except Exception as e_bd:
        db.rollback()
        logger.error(f"[reasignar_ruta_asignacion] Error BD: {e_bd}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al registrar la reasignación de ruta: {e_bd}"
        )

    evento_desasignada = {
        "tipo": "ruta_desasignada",
        "id_asignacion": asig_id,
        "id_chofer": chofer_origen_id,
        "id_sucursal": sucursal_id,
        "motivo": motivo_limpio,
        "timestamp": timestamp_iso
    }
    evento_asignada = {
        "tipo": "ruta_asignada",
        "id_asignacion": asig_id,
        "id_chofer": chofer_destino_id,
        "id_sucursal": sucursal_id,
        "nombre_ruta": asig.NombreRuta,
        "motivo": motivo_limpio,
        "timestamp": timestamp_iso
    }
    evento_web = {
        "tipo": "asignacion_reasignada",
        "id_asignacion": asig_id,
        "id_chofer_anterior": chofer_origen_id,
        "id_chofer_nuevo": chofer_destino_id,
        "nombre_chofer_nuevo": nombre_chofer_destino,
        "id_sucursal": sucursal_id,
        "motivo": motivo_limpio,
        "timestamp": timestamp_iso
    }
    try:
        await flota_ws_manager.emitir_a_chofer(chofer_origen_id, evento_desasignada)
        await flota_ws_manager.emitir_a_chofer(chofer_destino_id, evento_asignada)
        await flota_ws_manager.emitir_a_web(evento_web, sucursal_id)
    except Exception as e_ws:
        logger.debug(f"[WS reasignacion] Error emitiendo ws: {e_ws}")

    return {
        "codigo": "EXITO",
        "mensaje": f"Ruta reasignada exitosamente a {nombre_chofer_destino}",
        "datos": {
            "id_asignacion": asig_id,
            "id_chofer_anterior": chofer_origen_id,
            "id_chofer_nuevo": chofer_destino_id,
            "nombre_chofer_nuevo": nombre_chofer_destino,
            "motivo": motivo_limpio,
            "transferir_stock": transferir_stock,
            "id_sucursal": sucursal_id
        }
    }


# -------------------------------------------------------------
# APROBACIÓN 1 A 1 DE HISTORIAL (ENTREGA O COBRO)
# -------------------------------------------------------------
@RutaRouter.patch("/operaciones-ruta/{tipo}/{id}/revisar", response_model=dict)
async def revisar_operacion_ruta_1a1(
    tipo: str,
    id: int,
    dto: RevisionOperacionRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Aprobación 1 a 1 exclusiva de Contabilidad (Admin / Gerente / Contador):
    Permite aprobar, observar o rechazar cada entrega, cobro, reintegro o rendición
    con auditoría contable, impacto automático en MovimientoCaja (solo dinero)
    y notificación interna + WebSocket operacion_revisada al chofer.
    """
    op_id = id

    tipo_norm = str(tipo or "").strip().lower()
    if tipo_norm not in ("entrega", "cobro", "rendicion", "reintegro"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tipo de operación inválido: '{tipo}'. Debe ser 'entrega', 'cobro', 'rendicion' o 'reintegro'."
        )

    estado_norm = str(dto.estado or dto.EstadoRevisionWeb or "").strip().upper()
    if estado_norm not in ("APROBADO", "OBSERVADO", "RECHAZADO"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Estado de revisión inválido: '{dto.estado or dto.EstadoRevisionWeb}'. Debe ser 'APROBADO', 'OBSERVADO' o 'RECHAZADO'."
        )

    obs_norm = dto.observacion or dto.ObservacionRevision or ""
    chofer_id = None
    id_mov_caja = None
    admin_id = usuario.get("IdUsuario")
    aprobador_nombre = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    if admin_id:
        usr_valido = db.execute(text('SELECT 1 FROM public."Usuario" WHERE "IdUsuario" = :u'), {"u": admin_id}).scalar()
        if not usr_valido:
            admin_id = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" IN (1, 2, 3) ORDER BY "IdUsuario" ASC LIMIT 1')).scalar()

    resumen_notif = ""
    if tipo_norm == "entrega":
        sql_ped = text("""
            SELECT p."IdPedido", p."NumeroPedido", p."IdUsuarioRepartidor", p."IdCliente",
                   COALESCE(r."IdSucursal", c."IdSucursal", 1) as id_sucursal,
                   COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente_nombre
            FROM public."Pedido" p
            LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE p."IdPedido" = :op_id;
        """)
        ped = db.execute(sql_ped, {"op_id": op_id}).fetchone()
        if not ped:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido / entrega no encontrada")
        chofer_id = ped.IdUsuarioRepartidor
        resumen_notif = f"Entrega {ped.NumeroPedido or f'#{op_id}'} ({ped.cliente_nombre})"

        # Las entregas de producto sin cobro NO entran a Caja
        db.execute(text("""
            UPDATE public."Pedido"
            SET "estado_revision_web" = :est,
                "observacion_revision" = :obs,
                "revisado_por_id" = :adm,
                "fecha_revision" = NOW()
            WHERE "IdPedido" = :op_id;
        """), {"est": estado_norm, "obs": obs_norm, "adm": admin_id, "op_id": op_id})

    elif tipo_norm == "cobro":
        sql_pago = text("""
            SELECT pp."IdPagoPedido", pp."IdPedido", pp."Monto", pp."NumeroReferencia", pp."Observacion",
                   COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
                   p."NumeroPedido", p."IdCliente", p."IdUsuarioRepartidor",
                   COALESCE(r."IdSucursal", c."IdSucursal", 1) as id_sucursal,
                   COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente_nombre,
                   COALESCE(
                       (SELECT ab."IdComprobanteArchivo" FROM public."AbonoCuentaCobrar" ab
                        JOIN public."CuentaCobrar" cc ON ab."IdCuentaCobrar" = cc."IdCuentaCobrar"
                        WHERE cc."IdPedido" = p."IdPedido" AND ab."IdComprobanteArchivo" IS NOT NULL
                        ORDER BY ab."IdAbonoCuentaCobrar" DESC LIMIT 1),
                       (SELECT nv."ComprobanteQRArchivoId" FROM public."NotaVenta" nv
                        WHERE nv."NumeroNotaEntrega" = p."NumeroPedido" AND nv."ComprobanteQRArchivoId" IS NOT NULL
                        ORDER BY nv."IdNotaVenta" DESC LIMIT 1)
                   ) as id_comprobante_archivo
            FROM public."PagoPedido" pp
            JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
            LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
            LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE pp."IdPagoPedido" = :op_id;
        """)
        pago = db.execute(sql_pago, {"op_id": op_id}).fetchone()
        if pago:
            chofer_id = pago.IdUsuarioRepartidor
            monto_cob = float(pago.Monto or 0.0)
            metodo_norm = TesoreriaService.normalizar_metodo_pago(pago.metodo_pago)
            resumen_notif = f"Cobro de Bs. {monto_cob:.2f} ({metodo_norm}) de {pago.cliente_nombre}"

            db.execute(text("""
                UPDATE public."PagoPedido"
                SET "estado_revision_web" = :est,
                    "observacion_revision" = :obs,
                    "revisado_por_id" = :adm,
                    "fecha_revision" = NOW()
                WHERE "IdPagoPedido" = :op_id;
            """), {"est": estado_norm, "obs": obs_norm, "adm": admin_id, "op_id": op_id})

            if estado_norm == "APROBADO" and monto_cob > 0:
                mov = TesoreriaService.registrar_movimiento_trazable(
                    db,
                    tipo="Ingreso",
                    monto=monto_cob,
                    id_sucursal=pago.id_sucursal,
                    id_usuario=admin_id,
                    descripcion=f"Cobro en ruta aprobado - {pago.cliente_nombre} ({pago.NumeroPedido or f'PED-{pago.IdPedido}'})",
                    metodo_pago=metodo_norm,
                    origen_modulo="RUTA_COBRO",
                    origen_id=op_id,
                    id_cliente=pago.IdCliente,
                    id_chofer=chofer_id,
                    aprobado_por_id=admin_id,
                    aprobado_por_nombre=aprobador_nombre,
                    id_comprobante_archivo=pago.id_comprobante_archivo,
                    numero_referencia=pago.NumeroReferencia,
                    solicitante=pago.cliente_nombre,
                    nota_codigo=pago.NumeroPedido,
                    detalle_json={
                        "id_pago_pedido": op_id,
                        "id_pedido": pago.IdPedido,
                        "numero_pedido": pago.NumeroPedido,
                        "metodo_pago": metodo_norm,
                        "cliente": pago.cliente_nombre,
                        "observacion_revision": obs_norm,
                    },
                    commit=False,
                )
                if mov:
                    id_mov_caja = mov.get("IdMovimientoCaja")
        else:
            sql_ab = text("""
                SELECT a."IdAbonoCuentaCobrar", a."IdCuentaCobrar", a."IdNotaVenta", a."IdUsuario",
                       a."MontoAbonado", a."MetodoPago", a."NumeroReferencia", a."IdComprobanteArchivo",
                       a."IdCuentaBancaria", cxc."IdCliente", COALESCE(cxc."IdSucursal", c."IdSucursal", 1) as id_sucursal,
                       cxc."NumeroNotaVenta", COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente_nombre
                FROM public."AbonoCuentaCobrar" a
                JOIN public."CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
                LEFT JOIN public."Cliente" c ON cxc."IdCliente" = c."IdCliente"
                WHERE a."IdAbonoCuentaCobrar" = :op_id;
            """)
            ab = db.execute(sql_ab, {"op_id": op_id}).fetchone()
            if not ab:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cobro / pago no encontrado")
            chofer_id = ab.IdUsuario
            monto_ab = float(ab.MontoAbonado or 0.0)
            metodo_norm = TesoreriaService.normalizar_metodo_pago(ab.MetodoPago)
            resumen_notif = f"Abono de Bs. {monto_ab:.2f} ({metodo_norm}) de {ab.cliente_nombre}"

            db.execute(text("""
                UPDATE public."AbonoCuentaCobrar"
                SET "EstadoAprobacion" = :est,
                    "Observacion" = CASE WHEN :obs != '' THEN COALESCE("Observacion", '') || ' [' || :obs || ']' ELSE "Observacion" END,
                    "AprobadoPor" = :adm,
                    "FechaAprobacion" = NOW()
                WHERE "IdAbonoCuentaCobrar" = :op_id;
            """), {"est": estado_norm, "obs": obs_norm, "adm": admin_id, "op_id": op_id})

            if estado_norm == "APROBADO" and monto_ab > 0:
                from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
                cxc_srv = CuentasCobrarService(db)
                cxc_srv.repo.ActualizarSaldoCuentaCobrar(ab.IdCuentaCobrar, monto_ab)
                if ab.IdNotaVenta:
                    cxc_srv.repo.ActualizarSaldoNotaVenta(ab.IdNotaVenta, monto_ab)
                cxc_srv._aplicar_abono_a_plan_pagos(ab.IdCuentaCobrar, monto_ab, op_id)

                mov = TesoreriaService.registrar_movimiento_trazable(
                    db,
                    tipo="Ingreso",
                    monto=monto_ab,
                    id_sucursal=ab.id_sucursal,
                    id_usuario=admin_id,
                    descripcion=f"Abono CxC aprobado desde ruta - {ab.cliente_nombre} ({ab.NumeroNotaVenta or f'CXC-{ab.IdCuentaCobrar}'})",
                    metodo_pago=metodo_norm,
                    origen_modulo="CXC_ABONO",
                    origen_id=op_id,
                    id_cliente=ab.IdCliente,
                    id_chofer=chofer_id,
                    aprobado_por_id=admin_id,
                    aprobado_por_nombre=aprobador_nombre,
                    id_comprobante_archivo=ab.IdComprobanteArchivo,
                    id_cuenta_bancaria=ab.IdCuentaBancaria,
                    numero_referencia=ab.NumeroReferencia,
                    solicitante=ab.cliente_nombre,
                    nota_codigo=ab.NumeroNotaVenta,
                    detalle_json={"id_abono": op_id, "id_cuenta_cobrar": ab.IdCuentaCobrar, "metodo_pago": metodo_norm},
                    commit=False,
                )
                if mov and mov.get("IdMovimientoCaja"):
                    id_mov_caja = mov["IdMovimientoCaja"]
                    db.execute(
                        text('UPDATE public."AbonoCuentaCobrar" SET "IdMovimientoCaja" = :id_m WHERE "IdAbonoCuentaCobrar" = :id_a;'),
                        {"id_m": id_mov_caja, "id_a": op_id},
                    )

    elif tipo_norm in ("rendicion", "reintegro"):
        sql_rend = text("""
            SELECT rr."IdRendicionRuta", rr."IdUsuarioRepartidor",
                   COALESCE(rr."IdSucursal", r."IdSucursal", 1) as id_sucursal,
                   COALESCE(rr."MontoEfectivoEntregado", 0) as monto_efectivo,
                   COALESCE(rr."MontoQrReportado", 0) + COALESCE(rr."MontoTransferenciaReportada", 0) as monto_qr,
                   COALESCE(rr."MontoTotalCobradoRuta", 0) as monto_total,
                   r."NombreRuta",
                   TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as chofer_nombre
            FROM public."RendicionRuta" rr
            LEFT JOIN public."AsignacionRuta" ar ON rr."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."Usuario" u ON rr."IdUsuarioRepartidor" = u."IdUsuario"
            WHERE rr."IdRendicionRuta" = :op_id;
        """)
        rend = db.execute(sql_rend, {"op_id": op_id}).fetchone()
        if not rend:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rendición / reintegro de ruta no encontrado")
        chofer_id = rend.IdUsuarioRepartidor
        monto_ef = float(rend.monto_efectivo or 0.0)
        monto_qr = float(rend.monto_qr or 0.0)
        monto_ingreso = monto_ef if monto_ef > 0 else float(rend.monto_total or 0.0)
        resumen_notif = f"Rendición de ruta #{op_id} ({rend.NombreRuta or 'Ruta'})"

        conciliada_val = (estado_norm == "APROBADO")
        db.execute(text("""
            UPDATE public."RendicionRuta"
            SET "EstadoConciliacion" = :est,
                "Conciliada" = :conciliada,
                "ObservacionesCierre" = :obs,
                "IdUsuarioAprueba" = :adm
            WHERE "IdRendicionRuta" = :op_id;
        """), {"est": estado_norm, "conciliada": conciliada_val, "obs": obs_norm, "adm": admin_id, "op_id": op_id})

        if estado_norm == "APROBADO" and monto_ingreso > 0:
            metodo_rend = "Mixto" if (monto_ef > 0 and monto_qr > 0) else ("QR / Transferencia" if monto_qr > 0 and monto_ef <= 0 else "Efectivo")
            mov = TesoreriaService.registrar_movimiento_trazable(
                db,
                tipo="Ingreso",
                monto=monto_ingreso,
                id_sucursal=rend.id_sucursal,
                id_usuario=admin_id,
                descripcion=f"Rendición de ruta aprobada #{op_id} - {rend.chofer_nombre or 'Chofer'} ({rend.NombreRuta or 'Ruta'})",
                metodo_pago=metodo_rend,
                origen_modulo="RUTA_RENDICION",
                origen_id=op_id,
                id_chofer=chofer_id,
                aprobado_por_id=admin_id,
                aprobado_por_nombre=aprobador_nombre,
                solicitante=rend.chofer_nombre,
                detalle_json={
                    "id_rendicion": op_id,
                    "ruta": rend.NombreRuta,
                    "monto_efectivo": monto_ef,
                    "monto_qr_transferencia": monto_qr,
                    "monto_total_reportado": float(rend.monto_total or 0.0),
                    "observacion": obs_norm,
                },
                commit=False,
            )
            if mov:
                id_mov_caja = mov.get("IdMovimientoCaja")

    # Auditoría formal
    if admin_id:
        AuditService(db).RegistrarAccion(
            id_usuario=admin_id,
            accion=f"REVISAR_OPERACION_{tipo_norm.upper()}",
            tabla="OperacionRuta",
            id_registro=str(op_id),
            detalles={
                "tipo": tipo_norm,
                "estado_revision_web": estado_norm,
                "observacion": obs_norm,
                "id_movimiento_caja": id_mov_caja,
                "id_chofer": chofer_id,
            },
        )

    # Notificación interna en BD al chofer
    if chofer_id:
        estado_label = "aprobada" if estado_norm == "APROBADO" else ("observada" if estado_norm == "OBSERVADO" else "rechazada")
        extra_obs = f" Observación: {obs_norm}" if obs_norm else ""
        NotificationService.crear_notificacion(
            session=db,
            titulo=f"Operación {estado_label.capitalize()}",
            mensaje=f"Su {resumen_notif or tipo_norm} fue {estado_label} por Contabilidad.{extra_obs}",
            tipo="OPERACION_REVISADA",
            id_usuario_destinatario=chofer_id,
            codigo_referencia=op_id,
        )

    db.commit()
    _invalidar_cache_logistica()

    # Emitir WebSocket operacion_revisada al chofer
    if chofer_id:
        evento_ws = {
            "tipo": "operacion_revisada",
            "tipo_operacion": tipo_norm,
            "id_operacion": op_id,
            "estado_revision_web": estado_norm,
            "observacion_revision": obs_norm,
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        try:
            import asyncio
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(flota_ws_manager.emitir_a_chofer(chofer_id, evento_ws))
            except RuntimeError:
                asyncio.run(flota_ws_manager.emitir_a_chofer(chofer_id, evento_ws))
        except Exception as e:
            logger.debug(f"[WS operacion_revisada] Error: {e}")

    return {
        "codigo": "EXITO",
        "mensaje": f"Operación {tipo_norm} marcada como {estado_norm}",
        "estado_revision_web": estado_norm,
        "id_movimiento_caja": id_mov_caja,
        "datos": {
            "tipo": tipo_norm,
            "id": op_id,
            "estado_revision_web": estado_norm,
            "observacion": obs_norm,
            "id_movimiento_caja": id_mov_caja,
        }
    }


# -------------------------------------------------------------
# CIERRE Y LIQUIDACIÓN EXCLUSIVO DE ADMIN
# -------------------------------------------------------------
@RutaRouter.post("/asignaciones/{id}/finalizar-admin", response_model=dict)
def finalizar_ruta_admin(
    id: int,
    dto: Optional[FinalizarAdminRequest] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Cierre y Liquidación Exclusivo de Admin:
    - Bloquea con 403 a usuarios con rol Chofer.
    - Valida que 0 operaciones de la ruta estén en PENDIENTE de revisión.
    - Al finalizar, pasa estado_operativo a FINALIZADA y libera al chofer.
    """
    # 1. Bloqueo 403 a usuarios con rol Chofer
    if usuario.get("IdRol") == ROL_AGENTE_REPARTO:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: El cierre y finalización de ruta es exclusivo del administrador."
        )

    if usuario.get("IdRol") not in PERMISOS_LOGISTICA:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permisos insuficientes para finalizar ruta"
        )

    asig_id = id

    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", ar."IdRutaDistribucion", r."IdSucursal", ar."estado_operativo"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_asig, {"asig_id": asig_id}).fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")

    alcance.validar_recurso(asig.IdSucursal, nombre_recurso="asignación de ruta", responder_404=True)

    # 2. Validar que 0 operaciones de la ruta estén en PENDIENTE de revisión
    sql_pend_entregas = text("""
        SELECT COUNT(*)
        FROM public."Pedido"
        WHERE "IdAsignacionRuta" = :asig_id
          AND COALESCE("estado_revision_web", 'PENDIENTE') = 'PENDIENTE';
    """)
    pend_entregas = db.execute(sql_pend_entregas, {"asig_id": asig_id}).scalar() or 0

    sql_pend_cobros = text("""
        SELECT COUNT(*)
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        WHERE p."IdAsignacionRuta" = :asig_id
          AND COALESCE(pp."estado_revision_web", 'PENDIENTE') = 'PENDIENTE';
    """)
    pend_cobros = db.execute(sql_pend_cobros, {"asig_id": asig_id}).scalar() or 0

    total_pendientes = pend_entregas + pend_cobros
    if total_pendientes > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se puede finalizar la ruta: quedan {total_pendientes} operaciones pendientes de revisión ({pend_entregas} entregas, {pend_cobros} cobros)."
        )

    # 3. Determinar si la ruta se completó al 100% o quedó Incompleta
    id_ruta = getattr(asig, "IdRutaDistribucion", None)
    total_paradas = 0
    paradas_completadas = 0
    pedidos_pend = 0

    if id_ruta:
        try:
            sql_total_paradas = text("""
                SELECT COUNT(*)
                FROM public."RutaPuntoVenta"
                WHERE "IdRutaDistribucion" = :id_ruta;
            """)
            total_paradas = db.execute(sql_total_paradas, {"id_ruta": id_ruta}).scalar() or 0

            sql_paradas_completadas = text("""
                SELECT COUNT(DISTINCT "IdPuntoVenta")
                FROM public."Pedido"
                WHERE "IdAsignacionRuta" = :asig_id
                  AND "IdEstadoPedido" IN (3, 4);
            """)
            paradas_completadas = db.execute(sql_paradas_completadas, {"asig_id": asig_id}).scalar() or 0

            sql_pedidos_pend = text("""
                SELECT COUNT(*)
                FROM public."Pedido"
                WHERE "IdAsignacionRuta" = :asig_id
                  AND "IdEstadoPedido" NOT IN (3, 4);
            """)
            pedidos_pend = db.execute(sql_pedidos_pend, {"asig_id": asig_id}).scalar() or 0
        except Exception:
            pass

    es_incompleta = (total_paradas > 0 and (paradas_completadas < total_paradas or pedidos_pend > 0))
    nuevo_estado = "Incompleta" if es_incompleta else "Finalizada"
    nuevo_estado_op = "INCOMPLETA" if es_incompleta else "FINALIZADA"

    obs = dto.observacion_cierre_admin if dto else None
    km_final = dto.kilometraje_final if dto else None

    db.execute(text("""
        UPDATE public."AsignacionRuta"
        SET "estado_operativo" = :estado_op,
            "Estado" = :estado,
            "observacion_cierre_admin" = :obs,
            "cerrado_por_id" = :adm,
            "KilometrajeFinal" = COALESCE(:km, "KilometrajeFinal")
        WHERE "IdAsignacionRuta" = :asig_id;
    """), {
        "estado_op": nuevo_estado_op,
        "estado": nuevo_estado,
        "obs": obs,
        "adm": usuario["IdUsuario"],
        "km": km_final,
        "asig_id": asig_id
    })

    db.commit()
    _invalidar_cache_logistica()

    mensaje = (
        f"Jornada del chofer cerrada exitosamente. La ruta quedó en estado {nuevo_estado} ({paradas_completadas}/{total_paradas} paradas atendidas) y disponible para nueva asignación."
        if es_incompleta else
        "Ruta finalizada exitosamente por administración. Chofer liberado para nueva asignación."
    )

    return {
        "codigo": "EXITO",
        "mensaje": mensaje,
        "datos": {
            "id_asignacion": asig_id,
            "estado": nuevo_estado,
            "estado_operativo": nuevo_estado_op,
            "es_incompleta": es_incompleta,
            "total_paradas": total_paradas,
            "paradas_completadas": paradas_completadas,
            "observacion_cierre_admin": obs
        }
    }


@RutaRouter.post("/asignaciones/{id}/reasignar-pendientes", response_model=dict)
def reasignar_paradas_pendientes(
    id: int,
    dto: ReasignarPendientesRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Reasigna las paradas/pedidos pendientes de una asignación que fue finalizada o abandonada
    hacia otro chofer o nueva asignación.
    """
    asig_id = id

    sql_ped_pend = text("""
        SELECT "IdPedido"
        FROM public."Pedido"
        WHERE "IdAsignacionRuta" = :asig_id
          AND "IdEstadoPedido" NOT IN (3, 4);
    """)
    pedidos_pend = [r[0] for r in db.execute(sql_ped_pend, {"asig_id": asig_id}).fetchall()]

    if not pedidos_pend:
        return {
            "codigo": "EXITO",
            "mensaje": "No hay pedidos pendientes para reasignar en esta asignación",
            "paradas_reasignadas": 0
        }

    for pid in pedidos_pend:
        db.execute(text("""
            UPDATE public."Pedido"
            SET "IdUsuarioRepartidor" = :nuevo_chofer,
                "IdAsignacionRuta" = COALESCE(:nueva_asig, "IdAsignacionRuta"),
                "Observacion" = COALESCE("Observacion", '') || ' [Reasignado desde asig #' || :asig_id || ']'
            WHERE "IdPedido" = :pid;
        """), {
            "nuevo_chofer": dto.nuevo_id_chofer,
            "nueva_asig": dto.nueva_id_asignacion,
            "asig_id": asig_id,
            "pid": pid
        })

    db.commit()
    _invalidar_cache_logistica()

    return {
        "codigo": "EXITO",
        "mensaje": f"Se reasignaron exitosamente {len(pedidos_pend)} pedidos pendientes al chofer #{dto.nuevo_id_chofer}",
        "datos": {
            "id_asignacion_origen": asig_id,
            "nuevo_id_chofer": dto.nuevo_id_chofer,
            "nueva_id_asignacion": dto.nueva_id_asignacion,
            "pedidos_reasignados": len(pedidos_pend)
        }
    }


# -------------------------------------------------------------
# UBICACIÓN BAJO DEMANDA (TELEMETRÍA)
# -------------------------------------------------------------
@RutaRouter.post("/telemetria/solicitar-ubicacion-actual", response_model=dict)
async def solicitar_ubicacion_actual_flota(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Emite WebSocket solicitar_ubicacion_actual a todos los choferes conectados
    para que reporten su GPS en ese instante y retorna la lista de choferes
    indicando cuáles tienen ubicación en vivo y cuáles muestran su 'Última ubicación conocida' desde BD.
    """
    evento_solicitud = {
        "tipo": "solicitar_ubicacion_actual",
        "solicitado_por": usuario["IdUsuario"],
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    await flota_ws_manager.emitir_a_todos_los_choferes(evento_solicitud)

    choferes_ws_activos = flota_ws_manager.obtener_choferes_conectados()
    hoy_bolivia = fecha_actual_bolivia()
    filtro_suc = alcance.sucursal_efectiva

    def _consultar_choferes_flota():
        sql_choferes = text("""
            SELECT 
                u."IdUsuario",
                u."PrimerNombre" || ' ' || u."ApellidoPaterno" AS "NombreCompleto",
                u."Celular",
                u."IdSucursal",
                ar."IdAsignacionRuta",
                r."NombreRuta",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."Latitud" ELSE NULL END as "Latitud",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."Longitud" ELSE NULL END as "Longitud",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."Velocidad" ELSE 0.0 END as "Velocidad",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."Bateria" ELSE NULL END as "Bateria",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."EstadoMovimiento" ELSE 'Sin Señal' END as "EstadoMovimiento",
                CASE WHEN DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_hoy THEN t."UltimaActualizacion" ELSE NULL END as "UltimaActualizacion"
            FROM public."Usuario" u
            LEFT JOIN public."AsignacionRuta" ar ON (
                u."IdUsuario" = ar."IdUsuarioRepartidor" 
                AND ar."FechaAsignacion" = :fecha_hoy
                AND LOWER(TRIM(COALESCE(ar."Estado", ''))) NOT IN ('cancelada', 'finalizada', 'completada', 'incompleta', 'abandonada')
            )
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."TrackingChofer" t ON u."IdUsuario" = t."IdUsuarioRepartidor"
            WHERE u."IdRol" = :rol_chofer
              AND u."IdEstadoUsuario" = 1
              AND (:suc_filtro IS NULL OR u."IdSucursal" = :suc_filtro)
            ORDER BY u."ApellidoPaterno" ASC;
        """)
        return db.execute(sql_choferes, {
            "rol_chofer": ROL_AGENTE_REPARTO,
            "suc_filtro": filtro_suc,
            "fecha_hoy": hoy_bolivia
        }).mappings().fetchall()

    filas = await run_in_threadpool(_consultar_choferes_flota)

    lista_resultado = []
    for f in filas:
        uid = f["IdUsuario"]
        en_vivo = uid in choferes_ws_activos
        tiene_loc_hoy = f["Latitud"] is not None and f["Longitud"] is not None
        lista_resultado.append({
            "id_chofer": uid,
            "nombre_chofer": f["NombreCompleto"],
            "celular": f["Celular"],
            "id_asignacion_ruta": f["IdAsignacionRuta"],
            "nombre_ruta": f["NombreRuta"],
            "ubicacion_en_vivo": en_vivo,
            "origen_dato": "EN_VIVO" if en_vivo else ("Última ubicación conocida" if tiene_loc_hoy else "Sin ubicación hoy"),
            "latitud": float(f["Latitud"]) if tiene_loc_hoy else None,
            "longitud": float(f["Longitud"]) if tiene_loc_hoy else None,
            "velocidad": float(f["Velocidad"] or 0.0),
            "bateria": f["Bateria"],
            "estado_movimiento": "En Vivo" if en_vivo else (f["EstadoMovimiento"] if tiene_loc_hoy else "Sin Señal"),
            "ultima_actualizacion": f["UltimaActualizacion"].isoformat() if f["UltimaActualizacion"] else None
        })

    return {
        "codigo": "EXITO",
        "mensaje": "Solicitud de ubicación actual emitida a la flota",
        "total_choferes": len(lista_resultado),
        "choferes_en_vivo_count": sum(1 for c in lista_resultado if c["ubicacion_en_vivo"]),
        "choferes": lista_resultado
    }


# -------------------------------------------------------------
# BANDEJA UNIFICADA DE APROBACIONES: OPERACIONES PENDIENTES
# -------------------------------------------------------------
def _obtener_salidas_stock_camion(db: Session, suc_filtro: Optional[int] = None) -> list[dict]:
    """Consulta las salidas de stock aprobadas hacia camiones (solo lectura para Contabilidad)."""
    filtro_suc = 'AND r."IdSucursal" = :suc' if suc_filtro else ""
    params = {"suc": suc_filtro} if suc_filtro else {}
    sql_salidas = text(f"""
        SELECT
            sc.id_solicitud,
            sc.id_asignacion_ruta AS id_asignacion,
            sc.id_chofer,
            CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") AS chofer,
            r."NombreRuta" AS ruta_nombre,
            r."IdSucursal" AS id_sucursal,
            COALESCE(sc.fecha_revision, sc.fecha_solicitud, sc.created_at)::text AS fecha_hora,
            sc.estado,
            sc.observacion_admin,
            dsc.id_presentacion,
            prod."NombreProducto" AS nombre_producto,
            pp."CodigoPresentacion" AS codigo_presentacion,
            COALESCE(pp."TipoContenedor", 'Paquete') AS unidad,
            COALESCE(dsc.stock_adicional_aprobado, dsc.stock_adicional_solicitado, 0)::float AS cantidad,
            COALESCE((
                SELECT pr."PrecioUnitario"
                FROM public."PrecioProducto" pr
                WHERE pr."IdPresentacion" = dsc.id_presentacion
                  AND (pr."IdSucursal" = r."IdSucursal" OR pr."IdSucursal" IS NULL)
                  AND pr."Activo" = TRUE
                ORDER BY (pr."IdSucursal" = r."IdSucursal") DESC, pr."IdPrecioProducto" DESC
                LIMIT 1
            ), 0)::float AS precio_salida
        FROM public.solicitud_carga_camion sc
        JOIN public.detalle_solicitud_carga_camion dsc ON sc.id_solicitud = dsc.id_solicitud
        JOIN public."PresentacionProducto" pp ON dsc.id_presentacion = pp."IdPresentacion"
        JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
        LEFT JOIN public."AsignacionRuta" ar ON sc.id_asignacion_ruta = ar."IdAsignacionRuta"
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON sc.id_chofer = u."IdUsuario"
        WHERE sc.estado = 'APROBADA'
          AND COALESCE(dsc.stock_adicional_aprobado, dsc.stock_adicional_solicitado, 0) > 0
          {filtro_suc}
        ORDER BY sc.id_solicitud DESC, prod."NombreProducto" ASC
        LIMIT 200;
    """)
    filas = db.execute(sql_salidas, params).mappings().fetchall()
    agrupado: dict[int, dict] = {}
    for f in filas:
        sid = int(f["id_solicitud"])
        if sid not in agrupado:
            agrupado[sid] = {
                "id_solicitud": sid,
                "id_asignacion": f["id_asignacion"],
                "id_chofer": f["id_chofer"],
                "chofer": f["chofer"],
                "ruta_nombre": f["ruta_nombre"] or "Ruta Asignada",
                "id_sucursal": f["id_sucursal"],
                "fecha_hora": f["fecha_hora"],
                "estado": f["estado"],
                "observacion": f["observacion_admin"],
                "items": [],
                "total_unidades": 0.0,
                "valor_total_salida": 0.0,
            }
        cant = float(f["cantidad"] or 0)
        precio = float(f["precio_salida"] or 0)
        subtotal = round(cant * precio, 2)
        agrupado[sid]["items"].append({
            "id_presentacion": f["id_presentacion"],
            "nombre_producto": f["nombre_producto"],
            "codigo_presentacion": f["codigo_presentacion"],
            "unidad": f["unidad"],
            "cantidad": cant,
            "precio_salida": precio,
            "subtotal": subtotal,
        })
        agrupado[sid]["total_unidades"] = round(agrupado[sid]["total_unidades"] + cant, 2)
        agrupado[sid]["valor_total_salida"] = round(agrupado[sid]["valor_total_salida"] + subtotal, 2)
    return list(agrupado.values())


@RutaRouter.get("/salidas-stock-camion", response_model=list[dict])
def listar_salidas_stock_camion(
    sucursal: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Lista salidas de stock aprobadas por Logística hacia camiones (solo lectura para Contabilidad)."""
    suc_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else sucursal
    return _obtener_salidas_stock_camion(db, suc_filtro)


@RutaRouter.get("/operaciones/pendientes", response_model=dict)
def listar_operaciones_pendientes_globales(
    sucursal: Optional[int] = Query(None),
    tipo: Optional[str] = Query(None),
    id_chofer: Optional[int] = Query(None),
    id_cliente: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Bandeja unificada de aprobaciones para Contador y Admin:
    Lista cobros en ruta pendientes, entregas pendientes, rendiciones de choferes
    y reintegros de stock aprobados por Despacho pendientes de conciliación contable.
    Soporta filtros reales por tipo (QR / Transferencia, Efectivo, Mixto, Entrega, COBRO, ENTREGA, RENDICION),
    id_chofer e id_cliente.
    """
    suc_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else sucursal

    filtro_suc_pp = ""
    filtro_suc_ped = ""
    filtro_suc_rr = ""
    params = {}
    if suc_filtro:
        filtro_suc_pp = 'AND COALESCE(r."IdSucursal", c."IdSucursal") = :suc'
        filtro_suc_ped = 'AND COALESCE(r."IdSucursal", c."IdSucursal") = :suc'
        filtro_suc_rr = 'AND rr."IdSucursal" = :suc'
        params["suc"] = suc_filtro

    if id_chofer is not None:
        filtro_suc_pp += ' AND COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") = :id_chofer'
        filtro_suc_ped += ' AND COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") = :id_chofer'
        filtro_suc_rr += ' AND rr."IdUsuarioRepartidor" = :id_chofer'
        params["id_chofer"] = id_chofer

    if id_cliente is not None:
        filtro_suc_pp += ' AND p."IdCliente" = :id_cliente'
        filtro_suc_ped += ' AND p."IdCliente" = :id_cliente'
        params["id_cliente"] = id_cliente

    # 1. Cobros en ruta pendientes (PagoPedido)
    sql_cobros = text(f"""
        SELECT 
            pp."IdPagoPedido" as id_operacion,
            'COBRO' as tipo_operacion,
            pp."IdPedido" as id_pedido,
            p."NumeroPedido" as numero_pedido,
            p."IdCliente" as id_cliente,
            COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente Final') as cliente,
            pp."Monto"::float as monto,
            COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
            pp."FechaPago"::text as fecha_hora,
            COALESCE(pp."estado_revision_web", 'PENDIENTE') as estado_revision_web,
            pp."observacion_revision" as observacion_revision,
            pp."NumeroReferencia" as numero_referencia,
            pp."Observacion" as observacion,
            ar."IdAsignacionRuta" as id_asignacion,
            r."NombreRuta" as ruta_nombre,
            COALESCE(r."IdSucursal", c."IdSucursal", 1) as id_sucursal,
            CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer,
            COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") as id_chofer,
            COALESCE(
                (SELECT ab."IdComprobanteArchivo" FROM public."AbonoCuentaCobrar" ab
                 JOIN public."CuentaCobrar" cc ON ab."IdCuentaCobrar" = cc."IdCuentaCobrar"
                 WHERE cc."IdPedido" = p."IdPedido" AND ab."IdComprobanteArchivo" IS NOT NULL
                 ORDER BY ab."IdAbonoCuentaCobrar" DESC LIMIT 1),
                (SELECT nv."ComprobanteQRArchivoId" FROM public."NotaVenta" nv
                 WHERE nv."NumeroNotaEntrega" = p."NumeroPedido" AND nv."ComprobanteQRArchivoId" IS NOT NULL
                 ORDER BY nv."IdNotaVenta" DESC LIMIT 1),
                (SELECT ca."IdComprobante" FROM public."ComprobanteArchivo" ca
                 WHERE ca."IdRegistroOrigen" IN (p."IdPedido", pp."IdPagoPedido")
                 ORDER BY ca."IdComprobante" DESC LIMIT 1)
            ) as id_comprobante_archivo,
            (SELECT COUNT(DISTINCT pp2."IdMetodoPago") FROM public."PagoPedido" pp2 WHERE pp2."IdPedido" = p."IdPedido") as total_metodos_pedido
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") = u."IdUsuario"
        WHERE COALESCE(pp."estado_revision_web", 'PENDIENTE') = 'PENDIENTE'
        {filtro_suc_pp}
        ORDER BY pp."IdPagoPedido" DESC;
    """)
    cobros = [dict(r) for r in db.execute(sql_cobros, params).mappings().fetchall()]

    # 2. Entregas pendientes (Pedido)
    sql_entregas = text(f"""
        SELECT 
            p."IdPedido" as id_operacion,
            'ENTREGA' as tipo_operacion,
            p."IdPedido" as id_pedido,
            p."NumeroPedido" as numero_pedido,
            p."IdCliente" as id_cliente,
            COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente Final') as cliente,
            p."MontoTotal"::float as monto,
            'Entrega en ruta' as metodo_pago,
            COALESCE(p."FechaEntrega", p."FechaPedido")::text as fecha_hora,
            COALESCE(p."estado_revision_web", 'PENDIENTE') as estado_revision_web,
            p."observacion_revision" as observacion_revision,
            NULL as numero_referencia,
            p."Observacion" as observacion,
            ar."IdAsignacionRuta" as id_asignacion,
            r."NombreRuta" as ruta_nombre,
            COALESCE(r."IdSucursal", c."IdSucursal", 1) as id_sucursal,
            CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer,
            COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") as id_chofer,
            COALESCE(
                (SELECT nv."ComprobanteQRArchivoId" FROM public."NotaVenta" nv
                 WHERE nv."NumeroNotaEntrega" = p."NumeroPedido" AND nv."ComprobanteQRArchivoId" IS NOT NULL
                 ORDER BY nv."IdNotaVenta" DESC LIMIT 1),
                (SELECT ca."IdComprobante" FROM public."ComprobanteArchivo" ca
                 WHERE ca."IdRegistroOrigen" = p."IdPedido"
                 ORDER BY ca."IdComprobante" DESC LIMIT 1)
            ) as id_comprobante_archivo
        FROM public."Pedido" p
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON COALESCE(ar."IdUsuarioRepartidor", p."IdUsuarioRepartidor") = u."IdUsuario"
        WHERE COALESCE(p."estado_revision_web", 'PENDIENTE') = 'PENDIENTE'
        {filtro_suc_ped}
        ORDER BY p."IdPedido" DESC;
    """)
    entregas = [dict(r) for r in db.execute(sql_entregas, params).mappings().fetchall()]

    # Cargar ítems entregados en lote para cobros y entregas (sin N+1)
    pedido_ids = list({
        int(op["id_pedido"])
        for op in (cobros + entregas)
        if op.get("id_pedido") is not None
    })
    items_por_pedido = {}
    if pedido_ids:
        filas_items = db.execute(text("""
            SELECT dp."IdPedido", dp."IdPresentacion", dp."Cantidad",
                   dp."PrecioUnitarioAplicado", dp."Subtotal",
                   COALESCE(prod."NombreProducto", pp."CodigoPresentacion", 'Producto') as nombre_producto,
                   COALESCE(pp."TipoContenedor", 'Paquete') as unidad
            FROM public."DetallePedido" dp
            LEFT JOIN public."PresentacionProducto" pp ON dp."IdPresentacion" = pp."IdPresentacion"
            LEFT JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE dp."IdPedido" = ANY(:pids)
            ORDER BY dp."IdDetallePedido" ASC;
        """), {"pids": pedido_ids}).mappings().fetchall()
        for it in filas_items:
            pid_k = int(it["IdPedido"])
            items_por_pedido.setdefault(pid_k, []).append({
                "id_presentacion": it["IdPresentacion"],
                "nombre_producto": it["nombre_producto"],
                "unidad": it["unidad"],
                "cantidad": float(it["Cantidad"] or 0),
                "precio_unitario": float(it["PrecioUnitarioAplicado"] or 0),
                "subtotal": float(it["Subtotal"] or 0),
            })

    for cb in cobros:
        mp_norm = TesoreriaService.normalizar_metodo_pago(cb.get("metodo_pago"))
        cb["metodo_pago"] = mp_norm
        cb["metodo_pago_normalizado"] = mp_norm
        cb["es_mixto"] = int(cb.get("total_metodos_pedido") or 1) > 1
        cid = cb.get("id_comprobante_archivo")
        cb["comprobante_url"] = f"/api/cxc/comprobantes/{cid}/imagen" if cid else None
        cb["items_entregados"] = items_por_pedido.get(int(cb["id_pedido"]), []) if cb.get("id_pedido") else []

    for ent in entregas:
        cid = ent.get("id_comprobante_archivo")
        ent["comprobante_url"] = f"/api/cxc/comprobantes/{cid}/imagen" if cid else None
        ent["items_entregados"] = items_por_pedido.get(int(ent["id_pedido"]), []) if ent.get("id_pedido") else []

    # 3. Rendiciones de choferes pendientes de consolidación (RendicionRuta)
    rendiciones = []
    if id_cliente is None:
        sql_rendiciones = text(f"""
            SELECT 
                rr."IdRendicionRuta" as id_operacion,
                'RENDICION' as tipo_operacion,
                rr."IdAsignacionRuta" as id_asignacion,
                r."NombreRuta" as ruta_nombre,
                rr."IdSucursal" as id_sucursal,
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer,
                rr."IdUsuarioRepartidor" as id_chofer,
                rr."MontoTotalCobradoRuta"::float as monto_cobrado,
                rr."MontoEfectivoEntregado"::float as monto,
                (COALESCE(rr."MontoQrReportado", 0) + COALESCE(rr."MontoTransferenciaReportada", 0))::float as monto_qr,
                rr."Diferencia"::float as diferencia,
                rr."FechaRendicion"::text as fecha_hora,
                COALESCE(rr."EstadoConciliacion", 'PENDIENTE') as estado_revision_web,
                rr."Observacion" as observacion
            FROM public."RendicionRuta" rr
            LEFT JOIN public."AsignacionRuta" ar ON rr."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."Usuario" u ON rr."IdUsuarioRepartidor" = u."IdUsuario"
            WHERE (rr."Conciliada" = false OR COALESCE(rr."EstadoConciliacion", 'PENDIENTE') = 'PENDIENTE')
            {filtro_suc_rr}
            ORDER BY rr."IdRendicionRuta" DESC;
        """)
        rendiciones = [dict(r) for r in db.execute(sql_rendiciones, params).mappings().fetchall()]

    # Aplicar filtro real por tipo
    if tipo and str(tipo).strip() and str(tipo).upper() != "TODOS":
        t_low = str(tipo).strip().lower()
        if "qr" in t_low or "transfer" in t_low:
            cobros = [c for c in cobros if c.get("metodo_pago_normalizado") == "QR / Transferencia"]
            entregas = []
            rendiciones = []
        elif "efectivo" in t_low:
            cobros = [c for c in cobros if c.get("metodo_pago_normalizado") == "Efectivo"]
            entregas = []
            rendiciones = []
        elif "mixto" in t_low:
            cobros = [c for c in cobros if c.get("es_mixto") or c.get("metodo_pago_normalizado") == "Mixto"]
            entregas = []
            rendiciones = []
        elif t_low in ("entrega", "entregas"):
            cobros = []
            rendiciones = []
        elif t_low in ("cobro", "cobros"):
            entregas = []
            rendiciones = []
        elif t_low in ("rendicion", "rendiciones"):
            cobros = []
            entregas = []

    # 4. Reintegros / diferencias pendientes (RendicionRuta con diferencia != 0)
    reintegros = [r for r in rendiciones if abs(float(r.get("diferencia") or 0)) > 0]

    # 5. Reintegros de stock en paso 2 (ya aprobados por Despacho, listos para Contabilidad)
    reintegros_stock_contab = []
    try:
        where_rs = ["rs.estado = 'APROBADO_DESPACHO'"]
        params_rs = {}
        if suc_filtro:
            where_rs.append("rs.id_sucursal = :suc")
            params_rs["suc"] = suc_filtro
        if id_chofer is not None:
            where_rs.append("rs.id_chofer = :id_chofer")
            params_rs["id_chofer"] = id_chofer
        sql_rs = text(f"""
            SELECT rs.*,
                   TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as chofer,
                   r."NombreRuta" as ruta_nombre
            FROM public.reintegro_stock_flujo rs
            LEFT JOIN public."Usuario" u ON rs.id_chofer = u."IdUsuario"
            LEFT JOIN public."AsignacionRuta" ar ON rs.id_asignacion_ruta = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE {' AND '.join(where_rs)}
            ORDER BY rs.fecha_aprobacion_despacho DESC, rs.id DESC;
        """)
        reintegros_stock_contab = [dict(r) for r in db.execute(sql_rs, params_rs).mappings().fetchall()]
    except Exception as exc_rs:
        logger.debug(f"[operaciones/pendientes] Reintegros stock omitidos: {exc_rs}")

    # 6. Salidas de stock aprobadas por Logística (solo lectura para Contabilidad)
    salidas_stock = _obtener_salidas_stock_camion(db, suc_filtro)

    return {
        "cobros_pendientes": cobros,
        "entregas_pendientes": entregas,
        "rendiciones_pendientes": rendiciones,
        "reintegros_pendientes": reintegros,
        "reintegros_stock_contabilidad": reintegros_stock_contab,
        "salidas_stock": salidas_stock,
        "total_cobros": len(cobros),
        "total_entregas": len(entregas),
        "total_rendiciones": len(rendiciones),
        "total_reintegros": len(reintegros),
        "total_reintegros_stock_contabilidad": len(reintegros_stock_contab),
        "total_salidas_stock": len(salidas_stock),
        "total_general": len(cobros) + len(entregas) + len(rendiciones) + len(reintegros_stock_contab)
    }


@RutaRouter.get("/operaciones/historial", response_model=dict)
def listar_historial_aprobaciones(
    sucursal: Optional[int] = Query(None),
    estado: Optional[str] = Query(None),
    tipo: Optional[str] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    chofer: Optional[str] = Query(None),
    limit: int = Query(150, ge=1, le=300),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Historial consolidado de aprobaciones (cobros, entregas y rendiciones revisadas)."""
    suc_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else sucursal
    params = {"lim": limit}

    filtro_suc = ""
    filtro_suc_rr = ""
    if suc_filtro:
        filtro_suc = 'AND COALESCE(r."IdSucursal", c."IdSucursal") = :suc'
        filtro_suc_rr = 'AND rr."IdSucursal" = :suc'
        params["suc"] = suc_filtro

    filtro_est_pp = "AND COALESCE(pp.\"estado_revision_web\", 'PENDIENTE') <> 'PENDIENTE'"
    filtro_est_ped = "AND COALESCE(p.\"estado_revision_web\", 'PENDIENTE') <> 'PENDIENTE'"
    filtro_est_rr = "AND (rr.\"Conciliada\" = true OR COALESCE(rr.\"EstadoConciliacion\", 'PENDIENTE') <> 'PENDIENTE')"
    if estado and estado.upper() != "TODOS":
        params["est"] = estado.upper()
        filtro_est_pp = "AND UPPER(COALESCE(pp.\"estado_revision_web\", 'PENDIENTE')) = :est"
        filtro_est_ped = "AND UPPER(COALESCE(p.\"estado_revision_web\", 'PENDIENTE')) = :est"
        filtro_est_rr = "AND UPPER(COALESCE(rr.\"EstadoConciliacion\", 'PENDIENTE')) = :est"

    items = []
    tipo_norm = tipo.upper() if tipo and tipo.upper() != "TODOS" else None

    if tipo_norm in (None, "COBRO"):
        sql_c = text(f"""
            SELECT
                pp."IdPagoPedido" as id_operacion,
                'COBRO' as tipo_operacion,
                pp."IdPedido" as id_pedido,
                p."NumeroPedido" as numero_pedido,
                COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente Final') as cliente,
                pp."Monto"::float as monto,
                COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
                pp."FechaPago"::text as fecha_hora,
                COALESCE(pp."estado_revision_web", 'PENDIENTE') as estado_revision_web,
                pp."observacion_revision" as observacion_revision,
                pp."fecha_revision"::text as fecha_revision,
                CONCAT(ur."PrimerNombre", ' ', ur."ApellidoPaterno") as revisado_por,
                pp."NumeroReferencia" as numero_referencia,
                pp."Observacion" as observacion,
                ar."IdAsignacionRuta" as id_asignacion,
                r."NombreRuta" as ruta_nombre,
                COALESCE(r."IdSucursal", c."IdSucursal") as id_sucursal,
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer
            FROM public."PagoPedido" pp
            JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
            LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
            LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
            LEFT JOIN public."Usuario" ur ON pp."revisado_por_id" = ur."IdUsuario"
            WHERE 1=1
            {filtro_est_pp}
            {filtro_suc}
            ORDER BY COALESCE(pp."fecha_revision", pp."FechaPago") DESC
            LIMIT :lim;
        """)
        items.extend([dict(r) for r in db.execute(sql_c, params).mappings().fetchall()])

    if tipo_norm in (None, "ENTREGA"):
        sql_e = text(f"""
            SELECT
                p."IdPedido" as id_operacion,
                'ENTREGA' as tipo_operacion,
                p."IdPedido" as id_pedido,
                p."NumeroPedido" as numero_pedido,
                COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente Final') as cliente,
                p."MontoTotal"::float as monto,
                'Entrega en ruta' as metodo_pago,
                COALESCE(p."FechaEntrega", p."FechaPedido")::text as fecha_hora,
                COALESCE(p."estado_revision_web", 'PENDIENTE') as estado_revision_web,
                p."observacion_revision" as observacion_revision,
                p."fecha_revision"::text as fecha_revision,
                CONCAT(ur."PrimerNombre", ' ', ur."ApellidoPaterno") as revisado_por,
                NULL as numero_referencia,
                p."Observacion" as observacion,
                ar."IdAsignacionRuta" as id_asignacion,
                r."NombreRuta" as ruta_nombre,
                COALESCE(r."IdSucursal", c."IdSucursal") as id_sucursal,
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer
            FROM public."Pedido" p
            LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
            LEFT JOIN public."Usuario" ur ON p."revisado_por_id" = ur."IdUsuario"
            WHERE 1=1
            {filtro_est_ped}
            {filtro_suc}
            ORDER BY COALESCE(p."fecha_revision", p."FechaEntrega", p."FechaPedido") DESC
            LIMIT :lim;
        """)
        items.extend([dict(r) for r in db.execute(sql_e, params).mappings().fetchall()])

    if tipo_norm in (None, "RENDICION"):
        sql_r = text(f"""
            SELECT
                rr."IdRendicionRuta" as id_operacion,
                'RENDICION' as tipo_operacion,
                NULL as id_pedido,
                NULL as numero_pedido,
                COALESCE(r."NombreRuta", 'Cierre de Ruta') as cliente,
                rr."MontoTotalCobradoRuta"::float as monto,
                'Rendición / Cierre' as metodo_pago,
                rr."FechaRendicion"::text as fecha_hora,
                COALESCE(rr."EstadoConciliacion", 'APROBADO') as estado_revision_web,
                rr."Observacion" as observacion_revision,
                rr."FechaRendicion"::text as fecha_revision,
                NULL as revisado_por,
                NULL as numero_referencia,
                rr."Observacion" as observacion,
                rr."IdAsignacionRuta" as id_asignacion,
                r."NombreRuta" as ruta_nombre,
                rr."IdSucursal" as id_sucursal,
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer
            FROM public."RendicionRuta" rr
            LEFT JOIN public."AsignacionRuta" ar ON rr."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN public."Usuario" u ON rr."IdUsuarioRepartidor" = u."IdUsuario"
            WHERE 1=1
            {filtro_est_rr}
            {filtro_suc_rr}
            ORDER BY rr."IdRendicionRuta" DESC
            LIMIT :lim;
        """)
        items.extend([dict(r) for r in db.execute(sql_r, params).mappings().fetchall()])

    if tipo_norm in (None, "ABONO_QR", "QR"):
        filtro_suc_qr = 'AND COALESCE(cxc."IdSucursal", c."IdSucursal", 1) = :suc' if suc_filtro else ""
        filtro_est_qr = "AND a.\"EstadoAprobacion\" IN ('APROBADO', 'RECHAZADO')"
        if estado and estado.upper() != "TODOS":
            filtro_est_qr = 'AND UPPER(COALESCE(a."EstadoAprobacion", \'\')) = :est'
        sql_qr = text(f"""
            SELECT
                a."IdAbonoCuentaCobrar" as id_operacion,
                'ABONO_QR' as tipo_operacion,
                cxc."IdPedido" as id_pedido,
                cxc."NumeroNotaVenta" as numero_pedido,
                COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), c."RazonSocial", 'Cliente') as cliente,
                a."MontoAbonado"::float as monto,
                COALESCE(a."MetodoPago", 'QR') as metodo_pago,
                a."FechaAbono"::text as fecha_hora,
                COALESCE(a."EstadoAprobacion", 'APROBADO') as estado_revision_web,
                a."Observacion" as observacion_revision,
                COALESCE(a."FechaAprobacion", a."FechaAbono")::text as fecha_revision,
                TRIM(CONCAT(COALESCE(ua."PrimerNombre", ''), ' ', COALESCE(ua."ApellidoPaterno", ''))) as revisado_por,
                a."NumeroReferencia" as numero_referencia,
                a."Observacion" as observacion,
                NULL as id_asignacion,
                'Cobro QR / CxC' as ruta_nombre,
                COALESCE(cxc."IdSucursal", c."IdSucursal", 1) as id_sucursal,
                TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as chofer
            FROM public."AbonoCuentaCobrar" a
            JOIN public."CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
            LEFT JOIN public."Cliente" c ON cxc."IdCliente" = c."IdCliente"
            LEFT JOIN public."Usuario" u ON a."IdUsuario" = u."IdUsuario"
            LEFT JOIN public."Usuario" ua ON a."AprobadoPor" = ua."IdUsuario"
            WHERE 1=1
            {filtro_est_qr}
            {filtro_suc_qr}
            ORDER BY COALESCE(a."FechaAprobacion", a."FechaAbono") DESC, a."IdAbonoCuentaCobrar" DESC
            LIMIT :lim;
        """)
        items.extend([dict(r) for r in db.execute(sql_qr, params).mappings().fetchall()])

    if fecha_inicio:
        fi = fecha_inicio.isoformat()
        items = [it for it in items if (it.get("fecha_revision") or it.get("fecha_hora") or "")[:10] >= fi]
    if fecha_fin:
        ff = fecha_fin.isoformat()
        items = [it for it in items if (it.get("fecha_revision") or it.get("fecha_hora") or "")[:10] <= ff]
    if chofer and chofer != "TODOS":
        ch_q = chofer.lower().strip()
        items = [it for it in items if ch_q in (it.get("chofer") or "").lower()]

    items.sort(key=lambda x: str(x.get("fecha_revision") or x.get("fecha_hora") or ""), reverse=True)
    items = items[:limit]

    return {"items": items, "total": len(items)}


# -------------------------------------------------------------
# OPERACIONES Y AUDITORÍA DE ASIGNACIÓN (ENTREGAS Y COBROS)
# -------------------------------------------------------------
@RutaRouter.get("/asignaciones/{id_asignacion}/operaciones", response_model=dict)
def obtener_operaciones_asignacion(
    id_asignacion: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Obtiene la lista consolidada de todas las entregas y cobros realizados en una asignación de ruta,
    con su estado de revisión (PENDIENTE, APROBADO, OBSERVADO, RECHAZADO) y métricas de arqueo.
    """
    sql_check = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal",
               r."NombreRuta", CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_check, {"asig_id": id_asignacion}).mappings().fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Asignación {id_asignacion} no encontrada")
    alcance.validar_recurso(asig["IdSucursal"], nombre_recurso="asignación de ruta", responder_404=True)

    # 1. Cobros registrados (PagoPedido)
    sql_cobros = text("""
        SELECT 
            pp."IdPagoPedido" as id_operacion,
            'COBRO' as tipo_operacion,
            pp."IdPedido" as id_pedido,
            p."NumeroPedido" as numero_pedido,
            COALESCE(c."NombreComercial", c."RazonSocial", c."NombrePropietario", 'Cliente Final') as cliente,
            COALESCE(pv."NombrePuntoVenta", pv."Direccion", 'Punto de venta') as punto_venta,
            pp."Monto"::float as monto,
            COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
            pp."FechaPago"::text as fecha_hora,
            COALESCE(pp."estado_revision_web", 'PENDIENTE') as estado_revision_web,
            pp."observacion_revision" as observacion_revision,
            pp."revisado_por_id" as revisado_por_id,
            pp."fecha_revision"::text as fecha_revision,
            pp."LatitudCobro"::float as latitud,
            pp."LongitudCobro"::float as longitud,
            pp."NumeroReferencia" as numero_referencia,
            p."MontoTotal"::float as monto_pedido_total
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        WHERE p."IdAsignacionRuta" = :asig_id
        ORDER BY pp."IdPagoPedido" DESC;
    """)
    cobros = [dict(r) for r in db.execute(sql_cobros, {"asig_id": id_asignacion}).mappings().fetchall()]

    # 2. Entregas registradas (Pedido)
    sql_entregas = text("""
        SELECT 
            p."IdPedido" as id_operacion,
            'ENTREGA' as tipo_operacion,
            p."IdPedido" as id_pedido,
            p."NumeroPedido" as numero_pedido,
            COALESCE(c."NombreComercial", c."RazonSocial", c."NombrePropietario", 'Cliente Final') as cliente,
            COALESCE(pv."NombrePuntoVenta", pv."Direccion", 'Punto de venta') as punto_venta,
            p."MontoTotal"::float as monto,
            'Entrega en ruta' as metodo_pago,
            COALESCE(p."FechaEntrega", p."FechaPedido")::text as fecha_hora,
            COALESCE(p."estado_revision_web", 'PENDIENTE') as estado_revision_web,
            p."observacion_revision" as observacion_revision,
            p."revisado_por_id" as revisado_por_id,
            p."fecha_revision"::text as fecha_revision,
            p."LatitudEntrega"::float as latitud,
            p."LongitudEntrega"::float as longitud,
            NULL as numero_referencia,
            p."MontoTotal"::float as monto_pedido_total
        FROM public."Pedido" p
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
        WHERE p."IdAsignacionRuta" = :asig_id
        ORDER BY p."IdPedido" DESC;
    """)
    entregas = [dict(r) for r in db.execute(sql_entregas, {"asig_id": id_asignacion}).mappings().fetchall()]

    todas_operaciones = cobros + entregas
    # Ordenar por fecha_hora descendente
    todas_operaciones.sort(key=lambda x: str(x.get("fecha_hora") or ""), reverse=True)

    # 3. Agrupación por Pedido (Un Pedido = Una Tarjeta Integral)
    pedidos_map = {}
    for ent in entregas:
        pid = ent["id_pedido"]
        pedidos_map[pid] = {
            "id_pedido": pid,
            "numero_pedido": ent.get("numero_pedido") or f"PED-{pid}",
            "cliente": ent.get("cliente") or "Cliente Final",
            "punto_venta": ent.get("punto_venta") or "Punto de venta",
            "hora": ent.get("fecha_hora"),
            "monto_total": round(float(ent.get("monto_pedido_total") or ent.get("monto") or 0.0), 2),
            "entrega": {
                "id_operacion": ent["id_operacion"],
                "tipo_operacion": "ENTREGA",
                "id_pedido": pid,
                "estado_revision_web": (ent.get("estado_revision_web") or "PENDIENTE").upper(),
                "observacion_revision": ent.get("observacion_revision"),
                "fecha_revision": ent.get("fecha_revision"),
                "revisado_por_id": ent.get("revisado_por_id"),
                "latitud": ent.get("latitud"),
                "longitud": ent.get("longitud"),
                "fecha_hora": ent.get("fecha_hora")
            },
            "cobros": [],
            "saldo": round(float(ent.get("monto_pedido_total") or ent.get("monto") or 0.0), 2),
            "tiene_pendientes": (ent.get("estado_revision_web") or "PENDIENTE").upper() == "PENDIENTE"
        }

    for cob in cobros:
        pid = cob["id_pedido"]
        cobro_item = {
            "id_operacion": cob["id_operacion"],
            "id_pago": cob["id_operacion"],
            "tipo_operacion": "COBRO",
            "id_pedido": pid,
            "monto": round(float(cob.get("monto") or 0.0), 2),
            "metodo_pago": cob.get("metodo_pago") or "Efectivo",
            "numero_referencia": cob.get("numero_referencia"),
            "estado_revision_web": (cob.get("estado_revision_web") or "PENDIENTE").upper(),
            "observacion_revision": cob.get("observacion_revision"),
            "fecha_revision": cob.get("fecha_revision"),
            "revisado_por_id": cob.get("revisado_por_id"),
            "latitud": cob.get("latitud"),
            "longitud": cob.get("longitud"),
            "fecha_hora": cob.get("fecha_hora")
        }
        if pid in pedidos_map:
            pedidos_map[pid]["cobros"].append(cobro_item)
            if cobro_item["estado_revision_web"] == "PENDIENTE":
                pedidos_map[pid]["tiene_pendientes"] = True
        else:
            # Caso cobro huérfano de pedido no listado
            pedidos_map[pid] = {
                "id_pedido": pid,
                "numero_pedido": cob.get("numero_pedido") or f"PED-{pid}",
                "cliente": cob.get("cliente") or "Cliente Final",
                "punto_venta": cob.get("punto_venta") or "Punto de venta",
                "hora": cob.get("fecha_hora"),
                "monto_total": round(float(cob.get("monto_pedido_total") or cob.get("monto") or 0.0), 2),
                "entrega": None,
                "cobros": [cobro_item],
                "saldo": 0.0,
                "tiene_pendientes": cobro_item["estado_revision_web"] == "PENDIENTE"
            }

    # Recalcular saldos de cada pedido
    pedidos_lista = []
    for pid, pdata in pedidos_map.items():
        total_pagado = sum(c["monto"] for c in pdata["cobros"])
        pdata["saldo"] = round(max(0.0, pdata["monto_total"] - total_pagado), 2)
        pdata["total_cobrado_pedido"] = round(total_pagado, 2)
        pedidos_lista.append(pdata)

    # Ordenar pedidos por id_pedido descendente
    pedidos_lista.sort(key=lambda p: p["id_pedido"], reverse=True)

    pendientes_entregas = sum(1 for p in pedidos_lista if p["entrega"] and p["entrega"]["estado_revision_web"] == "PENDIENTE")
    pendientes_cobros = sum(1 for c in cobros if (c.get("estado_revision_web") or "PENDIENTE").upper() == "PENDIENTE")
    pedidos_con_pendientes = sum(1 for p in pedidos_lista if p["tiene_pendientes"])

    pendientes = sum(1 for op in todas_operaciones if (op.get("estado_revision_web") or "PENDIENTE").upper() == "PENDIENTE")
    aprobadas = sum(1 for op in todas_operaciones if (op.get("estado_revision_web") or "").upper() == "APROBADO")
    observadas = sum(1 for op in todas_operaciones if (op.get("estado_revision_web") or "").upper() == "OBSERVADO")
    rechazadas = sum(1 for op in todas_operaciones if (op.get("estado_revision_web") or "").upper() == "RECHAZADO")

    total_efectivo = sum(op["monto"] for op in cobros if "efectivo" in (op.get("metodo_pago") or "").lower())
    total_qr = sum(op["monto"] for op in cobros if any(q in (op.get("metodo_pago") or "").lower() for q in ("qr", "transferencia")))
    total_cobrado = sum(op["monto"] for op in cobros)
    total_entregado = sum(op["monto"] for op in entregas)

    return {
        "codigo": "EXITO",
        "asignacion_id": id_asignacion,
        "nombre_ruta": asig["NombreRuta"],
        "chofer": asig["chofer"],
        "id_chofer": asig["IdUsuarioRepartidor"],
        "id_sucursal": asig["IdSucursal"],
        "resumen": {
            "total_operaciones": len(todas_operaciones),
            "total_pedidos": len(pedidos_lista),
            "pedidos_pendientes": pedidos_con_pendientes,
            "entregas_pendientes": pendientes_entregas,
            "cobros_pendientes": pendientes_cobros,
            "pendientes": pendientes,
            "aprobadas": aprobadas,
            "observadas": observadas,
            "rechazadas": rechazadas,
            "total_cobrado_efectivo": round(total_efectivo, 2),
            "total_cobrado_qr": round(total_qr, 2),
            "total_cobrado": round(total_cobrado, 2),
            "total_entregado": round(total_entregado, 2),
            "saldo_pendiente": round(max(0.0, total_entregado - total_cobrado), 2)
        },
        "pedidos": pedidos_lista,
        "operaciones": todas_operaciones,
        "cobros": cobros,
        "entregas": entregas
    }


@RutaRouter.post("/asignaciones/{id_asignacion}/aprobar-todo", response_model=dict)
def aprobar_todas_operaciones_asignacion(
    id_asignacion: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Aprueba de manera masiva todas las entregas y cobros pendientes de una asignación.
    """
    sql_check = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_check, {"asig_id": id_asignacion}).mappings().fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Asignación {id_asignacion} no encontrada")
    alcance.validar_recurso(asig["IdSucursal"], nombre_recurso="asignación de ruta", responder_404=True)

    admin_id = usuario.get("IdUsuario")
    if admin_id:
        usr_valido = db.execute(text('SELECT 1 FROM public."Usuario" WHERE "IdUsuario" = :u'), {"u": admin_id}).scalar()
        if not usr_valido:
            admin_id = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" IN (1, 2, 3) ORDER BY "IdUsuario" ASC LIMIT 1')).scalar()

    # 1. Consultar y aprobar cobros pendientes (con impacto automático en Caja)
    cobros_a_aprobar = db.execute(text("""
        SELECT pp."IdPagoPedido", pp."IdPedido", pp."Monto", pp."NumeroReferencia",
               COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
               p."NumeroPedido", p."IdCliente",
               COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente_nombre
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        WHERE p."IdAsignacionRuta" = :asig_id
          AND ("estado_revision_web" IS NULL OR "estado_revision_web" = 'PENDIENTE');
    """), {"asig_id": id_asignacion}).mappings().fetchall()

    res_cobros = db.execute(text("""
        UPDATE public."PagoPedido"
        SET "estado_revision_web" = 'APROBADO',
            "observacion_revision" = 'Aprobación masiva por contabilidad',
            "revisado_por_id" = :adm,
            "fecha_revision" = NOW()
        WHERE "IdPedido" IN (
            SELECT "IdPedido" FROM public."Pedido" WHERE "IdAsignacionRuta" = :asig_id
        )
        AND ("estado_revision_web" IS NULL OR "estado_revision_web" = 'PENDIENTE');
    """), {"adm": admin_id, "asig_id": id_asignacion})
    cobros_aprobados = res_cobros.rowcount

    aprobador_nombre = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    for cob in cobros_a_aprobar:
        monto_c = float(cob.get("Monto") or 0.0)
        if monto_c > 0:
            nro_ped_txt = cob.get("NumeroPedido") or f"PED-{cob['IdPedido']}"
            TesoreriaService.registrar_movimiento_trazable(
                db,
                tipo="Ingreso",
                monto=monto_c,
                id_sucursal=asig["IdSucursal"],
                id_usuario=admin_id,
                descripcion=f"Cobro en ruta aprobado - {cob['cliente_nombre']} ({nro_ped_txt})",
                metodo_pago=cob.get("metodo_pago"),
                origen_modulo="RUTA_COBRO",
                origen_id=cob["IdPagoPedido"],
                id_cliente=cob.get("IdCliente"),
                id_chofer=asig["IdUsuarioRepartidor"],
                aprobado_por_id=admin_id,
                aprobado_por_nombre=aprobador_nombre,
                numero_referencia=cob.get("NumeroReferencia"),
                solicitante=cob.get("cliente_nombre"),
                nota_codigo=cob.get("NumeroPedido"),
                detalle_json={"id_pago_pedido": cob["IdPagoPedido"], "id_pedido": cob["IdPedido"], "id_asignacion": id_asignacion},
                commit=False,
            )

    # 2. Aprobar entregas pendientes (NO generan movimiento en Caja)
    res_entregas = db.execute(text("""
        UPDATE public."Pedido"
        SET "estado_revision_web" = 'APROBADO',
            "observacion_revision" = 'Aprobación masiva por contabilidad',
            "revisado_por_id" = :adm,
            "fecha_revision" = NOW()
        WHERE "IdAsignacionRuta" = :asig_id
        AND ("estado_revision_web" IS NULL OR "estado_revision_web" = 'PENDIENTE');
    """), {"adm": admin_id, "asig_id": id_asignacion})
    entregas_aprobadas = res_entregas.rowcount

    if admin_id:
        AuditService(db).RegistrarAccion(
            id_usuario=admin_id,
            accion="APROBAR_TODO_ASIGNACION",
            tabla="AsignacionRuta",
            id_registro=str(id_asignacion),
            detalles={"cobros_aprobados": cobros_aprobados, "entregas_aprobadas": entregas_aprobadas},
        )
    if asig["IdUsuarioRepartidor"] and (cobros_aprobados + entregas_aprobadas) > 0:
        NotificationService.crear_notificacion(
            session=db,
            titulo="Operaciones Aprobadas",
            mensaje=f"Se aprobaron {cobros_aprobados} cobros y {entregas_aprobadas} entregas de su ruta.",
            tipo="OPERACION_REVISADA",
            id_usuario_destinatario=asig["IdUsuarioRepartidor"],
            codigo_referencia=id_asignacion,
        )

    db.commit()
    _invalidar_cache_logistica()

    total_aprobados = cobros_aprobados + entregas_aprobadas

    # Notificar al chofer por WS si está conectado
    chofer_id = asig["IdUsuarioRepartidor"]
    if chofer_id:
        evento_ws = {
            "tipo": "operacion_revisada",
            "tipo_operacion": "masiva",
            "id_asignacion": id_asignacion,
            "total_aprobadas": total_aprobados,
            "estado_revision_web": "APROBADO",
            "observacion_revision": "Aprobación masiva por supervisor",
            "timestamp": datetime.now(timezone.utc).isoformat()
        }
        try:
            import asyncio
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(flota_ws_manager.emitir_a_chofer(chofer_id, evento_ws))
            except RuntimeError:
                asyncio.run(flota_ws_manager.emitir_a_chofer(chofer_id, evento_ws))
        except Exception as e:
            logger.debug(f"[WS aprobacion masiva] Error: {e}")

    return {
        "codigo": "EXITO",
        "mensaje": f"Se aprobaron {total_aprobados} operaciones ({cobros_aprobados} cobros, {entregas_aprobadas} entregas)",
        "asignacion_id": id_asignacion,
        "cobros_aprobados": cobros_aprobados,
        "entregas_aprobadas": entregas_aprobadas,
        "total_aprobadas": total_aprobados
    }


@RutaRouter.post("/asignaciones/{id_asignacion}/pedidos/{id_pedido}/aprobar-completo", response_model=dict)
def aprobar_pedido_completo_asignacion(
    id_asignacion: int,
    id_pedido: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Aprueba en una sola transacción la entrega y todos los cobros pendientes de un pedido específico.
    """
    sql_check = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :asig_id;
    """)
    asig = db.execute(sql_check, {"asig_id": id_asignacion}).mappings().fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Asignación {id_asignacion} no encontrada")
    alcance.validar_recurso(asig["IdSucursal"], nombre_recurso="asignación de ruta", responder_404=True)

    # Validar que el pedido pertenece a esta asignación
    pedido_check = db.execute(text("""
        SELECT "IdPedido", "NumeroPedido" FROM public."Pedido" 
        WHERE "IdPedido" = :id_ped AND "IdAsignacionRuta" = :asig_id;
    """), {"id_ped": id_pedido, "asig_id": id_asignacion}).mappings().fetchone()
    if not pedido_check:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Pedido {id_pedido} no pertenece a la asignación {id_asignacion}")

    admin_id = usuario.get("IdUsuario")
    if admin_id:
        usr_valido = db.execute(text('SELECT 1 FROM public."Usuario" WHERE "IdUsuario" = :u'), {"u": admin_id}).scalar()
        if not usr_valido:
            admin_id = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" IN (1, 2, 3) ORDER BY "IdUsuario" ASC LIMIT 1')).scalar()

    # 1. Aprobar entrega del pedido (NO genera movimiento en Caja)
    res_ent = db.execute(text("""
        UPDATE public."Pedido"
        SET "estado_revision_web" = 'APROBADO',
            "observacion_revision" = 'Aprobación de pedido completo por contabilidad',
            "revisado_por_id" = :adm,
            "fecha_revision" = NOW()
        WHERE "IdPedido" = :id_ped AND "IdAsignacionRuta" = :asig_id;
    """), {"adm": admin_id, "id_ped": id_pedido, "asig_id": id_asignacion})

    # 2. Consultar y aprobar todos los cobros de este pedido impactando MovimientoCaja
    cobros_ped = db.execute(text("""
        SELECT pp."IdPagoPedido", pp."Monto", pp."NumeroReferencia",
               COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago,
               p."IdCliente",
               COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente_nombre,
               (SELECT nv."ComprobanteQRArchivoId" FROM public."NotaVenta" nv
                WHERE nv."NumeroNotaEntrega" = p."NumeroPedido" AND nv."ComprobanteQRArchivoId" IS NOT NULL
                ORDER BY nv."IdNotaVenta" DESC LIMIT 1) as id_comprobante_archivo
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        WHERE pp."IdPedido" = :id_ped;
    """), {"id_ped": id_pedido}).mappings().fetchall()

    res_cob = db.execute(text("""
        UPDATE public."PagoPedido"
        SET "estado_revision_web" = 'APROBADO',
            "observacion_revision" = 'Aprobación de pedido completo por contabilidad',
            "revisado_por_id" = :adm,
            "fecha_revision" = NOW()
        WHERE "IdPedido" = :id_ped;
    """), {"adm": admin_id, "id_ped": id_pedido})

    aprobador_nombre = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    for cob in cobros_ped:
        monto_c = float(cob.get("Monto") or 0.0)
        if monto_c > 0:
            TesoreriaService.registrar_movimiento_trazable(
                db,
                tipo="Ingreso",
                monto=monto_c,
                id_sucursal=asig["IdSucursal"],
                id_usuario=admin_id,
                descripcion=f"Cobro pedido {pedido_check['NumeroPedido']} aprobado - {cob['cliente_nombre']}",
                metodo_pago=cob.get("metodo_pago"),
                origen_modulo="RUTA_COBRO",
                origen_id=cob["IdPagoPedido"],
                id_cliente=cob.get("IdCliente"),
                id_chofer=asig["IdUsuarioRepartidor"],
                aprobado_por_id=admin_id,
                aprobado_por_nombre=aprobador_nombre,
                id_comprobante_archivo=cob.get("id_comprobante_archivo"),
                numero_referencia=cob.get("NumeroReferencia"),
                solicitante=cob.get("cliente_nombre"),
                nota_codigo=pedido_check["NumeroPedido"],
                detalle_json={"id_pago_pedido": cob["IdPagoPedido"], "id_pedido": id_pedido, "aprobacion_conjunta": True},
                commit=False,
            )

    if admin_id:
        AuditService(db).RegistrarAccion(
            id_usuario=admin_id,
            accion="APROBAR_PEDIDO_COMPLETO",
            tabla="Pedido",
            id_registro=str(id_pedido),
            detalles={"id_asignacion": id_asignacion, "cobros_aprobados": res_cob.rowcount},
        )
    if asig["IdUsuarioRepartidor"]:
        NotificationService.crear_notificacion(
            session=db,
            titulo="Entrega y Cobro Aprobados",
            mensaje=f"El pedido {pedido_check['NumeroPedido']} (entrega y cobros) fue aprobado por Contabilidad.",
            tipo="OPERACION_REVISADA",
            id_usuario_destinatario=asig["IdUsuarioRepartidor"],
            codigo_referencia=id_pedido,
        )

    db.commit()
    _invalidar_cache_logistica()

    return {
        "codigo": "EXITO",
        "mensaje": f"Pedido {pedido_check['NumeroPedido']} aprobado completamente (entrega y cobros)",
        "id_asignacion": id_asignacion,
        "id_pedido": id_pedido,
        "cobros_aprobados": res_cob.rowcount,
        "entrega_aprobada": res_ent.rowcount
    }


def _serializar_fecha_iso_utc(valor) -> Optional[str]:
    """Serializa fechas/timestamps de PostgreSQL a ISO-8601 con zona explícita."""
    if valor is None:
        return None
    if isinstance(valor, datetime):
        dt = valor if valor.tzinfo is not None else valor.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat()
    if isinstance(valor, date):
        return datetime(valor.year, valor.month, valor.day, tzinfo=timezone.utc).isoformat()
    texto = str(valor).strip()
    if not texto:
        return None
    try:
        dt = datetime.fromisoformat(texto.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).isoformat()
    except ValueError:
        return texto


@RutaRouter.get("/notificaciones-web", response_model=dict)
def listar_notificaciones_web(
    sucursal: Optional[int] = Query(None, description="Filtrar por ID de sucursal"),
    limit: int = Query(40, ge=5, le=100, description="Máximo de notificaciones a retornar"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Bandeja real y unificada de notificaciones para usuarios web (Admin, Supervisor, Contador).
    Combina con timestamps reales de BD:
      1. Solicitudes de carga de camión pendientes (`solicitud_carga_camion`)
      2. Cobros y abonos QR pendientes de revisión (`PagoPedido`)
      3. Alertas internas recientes (`NotificacionInterna`)
    """
    suc_filtro = alcance.sucursal_efectiva if not alcance.puede_ver_todas else sucursal
    params = {}
    filtro_suc_carga = ""
    filtro_suc_pago = ""
    if suc_filtro:
        params["suc"] = int(suc_filtro)
        filtro_suc_carga = 'AND r."IdSucursal" = :suc'
        filtro_suc_pago = 'AND COALESCE(r."IdSucursal", c."IdSucursal") = :suc'

    items = []

    # 1. Solicitudes de carga pendientes y resoluciones recientes (rechazadas/observadas últimas 48h)
    sql_cargas = text(f"""
        SELECT
            s."id_solicitud",
            s."id_asignacion_ruta",
            s."id_chofer",
            UPPER(COALESCE(s."estado", 'PENDIENTE')) AS estado_solicitud,
            COALESCE(NULLIF(TRIM(CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno")), ''), 'Chofer') AS nombre_chofer,
            r."IdSucursal" AS id_sucursal,
            COALESCE(r."NombreRuta", CONCAT('Ruta #', s."id_asignacion_ruta")) AS nombre_ruta,
            s."observacion_chofer",
            s."observacion_admin",
            COALESCE(
                CASE WHEN UPPER(COALESCE(s."estado", '')) IN ('RECHAZADA', 'OBSERVADA') THEN s."fecha_revision" END,
                s."fecha_solicitud",
                s."created_at"
            ) AS fecha_real
        FROM public."solicitud_carga_camion" s
        JOIN public."AsignacionRuta" a ON s."id_asignacion_ruta" = a."IdAsignacionRuta"
        JOIN public."RutaDistribucion" r ON a."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON s."id_chofer" = u."IdUsuario"
        WHERE (
            UPPER(COALESCE(s."estado", '')) IN ('PENDIENTE', 'CARGA_SOLICITADA')
            OR (
                UPPER(COALESCE(s."estado", '')) IN ('RECHAZADA', 'OBSERVADA')
                AND COALESCE(s."fecha_revision", s."fecha_solicitud", s."created_at") >= NOW() - INTERVAL '48 hours'
            )
        )
        {filtro_suc_carga}
        ORDER BY
            CASE WHEN UPPER(COALESCE(s."estado", '')) IN ('PENDIENTE', 'CARGA_SOLICITADA') THEN 0 ELSE 1 END ASC,
            COALESCE(
                CASE WHEN UPPER(COALESCE(s."estado", '')) IN ('RECHAZADA', 'OBSERVADA') THEN s."fecha_revision" END,
                s."fecha_solicitud",
                s."created_at"
            ) DESC,
            s."id_solicitud" DESC
        LIMIT 25;
    """)
    for row in db.execute(sql_cargas, params).mappings().fetchall():
        id_suc = row["id_sucursal"]
        ruta_nombre = row["nombre_ruta"]
        chofer = row["nombre_chofer"]
        estado_sol = str(row["estado_solicitud"] or "PENDIENTE").upper()
        fecha_iso = _serializar_fecha_iso_utc(row["fecha_real"])
        obs_admin = str(row["observacion_admin"] or "").strip()

        if estado_sol == "RECHAZADA":
            item_id = f"carga-{row['id_solicitud']}-rechazada"
            tipo_item = "carga_rechazada"
            titulo_item = "Carga rechazada"
            detalle_item = f"Motivo: {obs_admin}" if obs_admin else f"La solicitud de carga de {chofer} fue rechazada."
            color_item = "rose"
            accion_texto = "Ver detalle"
            leida_item = True
            estado_norm = "RECHAZADA"
        elif estado_sol == "OBSERVADA":
            item_id = f"carga-{row['id_solicitud']}-observada"
            tipo_item = "carga_observada"
            titulo_item = "Carga observada"
            detalle_item = f"Observación: {obs_admin}" if obs_admin else f"La solicitud de carga de {chofer} fue observada."
            color_item = "amber"
            accion_texto = "Ver detalle"
            leida_item = True
            estado_norm = "OBSERVADA"
        else:
            item_id = f"carga-{row['id_solicitud']}"
            tipo_item = "solicitud_carga"
            titulo_item = "Solicitud de carga pendiente"
            detalle_item = row["observacion_chofer"] or f"{chofer} solicitó validación de carga para {ruta_nombre}."
            color_item = "amber"
            accion_texto = "Revisar carga"
            leida_item = False
            estado_norm = "PENDIENTE"

        items.append({
            "id": item_id,
            "tipo": tipo_item,
            "estado": estado_norm,
            "categoria": "CARGA",
            "idSucursal": int(id_suc) if id_suc is not None else None,
            "titulo": titulo_item,
            "nombreChofer": f"{ruta_nombre} · {chofer}",
            "detalle": detalle_item,
            "creadoEn": fecha_iso,
            "leida": leida_item,
            "accionUrl": f"/logistica/despachos?tab=aprobaciones{f'&sucursal={id_suc}' if id_suc else ''}",
            "accionTexto": accion_texto,
            "color": color_item,
            "payload": {
                "id_solicitud": row["id_solicitud"],
                "id_asignacion": row["id_asignacion_ruta"],
                "id_sucursal": id_suc,
                "nombre_ruta": ruta_nombre,
                "nombre_chofer": chofer,
                "estado": estado_norm,
                "observacion_admin": obs_admin or None,
            },
        })

    # 2. Cobros / QR pendientes de aprobación web
    sql_cobros = text(f"""
        SELECT
            pp."IdPagoPedido" AS id_pago,
            pp."IdPedido" AS id_pedido,
            pp."Monto"::float AS monto,
            COALESCE(mp."NombreMetodoPago", 'Efectivo') AS metodo_pago,
            pp."FechaPago" AS fecha_real,
            COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') AS cliente,
            COALESCE(r."NombreRuta", 'Ruta asignada') AS nombre_ruta,
            COALESCE(r."IdSucursal", c."IdSucursal") AS id_sucursal,
            COALESCE(NULLIF(TRIM(CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno")), ''), 'Chofer') AS nombre_chofer
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        LEFT JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
        WHERE COALESCE(pp."estado_revision_web", 'PENDIENTE') = 'PENDIENTE'
        {filtro_suc_pago}
        ORDER BY pp."FechaPago" DESC NULLS LAST, pp."IdPagoPedido" DESC
        LIMIT 20;
    """)
    for row in db.execute(sql_cobros, params).mappings().fetchall():
        metodo = str(row["metodo_pago"] or "Efectivo")
        es_qr = "qr" in metodo.lower()
        id_suc = row["id_sucursal"]
        monto = float(row["monto"] or 0.0)
        tab = "qr" if es_qr else "cobros_ruta"
        fecha_iso = _serializar_fecha_iso_utc(row["fecha_real"])
        items.append({
            "id": f"cobro-{row['id_pago']}",
            "tipo": "cobro_qr" if es_qr else "cobro_ruta",
            "categoria": "COBROS",
            "idSucursal": int(id_suc) if id_suc is not None else None,
            "titulo": "Cobro QR por aprobar" if es_qr else "Cobro registrado en ruta",
            "nombreChofer": f"{row['nombre_ruta']} · {row['nombre_chofer']}",
            "detalle": f"{row['cliente']} · Bs. {monto:.2f} ({metodo})",
            "creadoEn": fecha_iso,
            "leida": False,
            "accionUrl": f"/contabilidad/aprobaciones?tab={tab}{f'&sucursal={id_suc}' if id_suc else ''}&foco={row['id_pago']}",
            "accionTexto": "Revisar",
            "color": "blue" if es_qr else "emerald",
            "payload": {
                "id_pago": row["id_pago"],
                "id_pedido": row["id_pedido"],
                "id_sucursal": id_suc,
            },
        })

    # 3. Alertas internas recientes (NotificacionInterna para ámbito web)
    uid = usuario.get("IdUsuario") or usuario.get("id_usuario")
    params_notif = {"uid": uid}
    filtro_notif = 'WHERE (n."IdUsuarioDestinatario" = :uid OR n."IdUsuarioDestinatario" IS NULL)'
    if suc_filtro:
        params_notif["suc"] = int(suc_filtro)
        filtro_notif += """
            AND (
                ar_sub."IdSucursal" = :suc
                OR (ar_sub."IdSucursal" IS NULL AND (u_dest."IdSucursal" = :suc OR u_dest."IdSucursal" IS NULL))
            )
        """

    sql_notifs = text(f"""
        SELECT
            n."IdNotificacion" AS id_notif,
            n."Titulo" AS titulo,
            n."Mensaje" AS mensaje,
            n."Tipo" AS tipo,
            n."CodigoReferencia" AS codigo_ref,
            COALESCE(n."Leido", false) AS leido,
            n."FechaCreacion" AS fecha_real,
            COALESCE(ar_sub."IdSucursal", u_dest."IdSucursal") AS id_sucursal
        FROM public."NotificacionInterna" n
        LEFT JOIN public."Usuario" u_dest ON n."IdUsuarioDestinatario" = u_dest."IdUsuario"
        LEFT JOIN (
            SELECT ar."IdAsignacionRuta", rd."IdSucursal"
            FROM public."AsignacionRuta" ar
            JOIN public."RutaDistribucion" rd ON ar."IdRutaDistribucion" = rd."IdRutaDistribucion"
        ) ar_sub ON ar_sub."IdAsignacionRuta" = n."CodigoReferencia"
        {filtro_notif}
          AND n."Tipo" NOT IN ('RUTA_ASIGNADA', 'RUTA_CANCELADA', 'SOLICITUD_CARGA', 'CARGA_APROBADA', 'CARGA_OBSERVADA', 'CARGA_RECHAZADA', 'RUTA_REORDENADA', 'OPERACION_REVISADA', 'RUTA_FINALIZADA')
        ORDER BY n."FechaCreacion" DESC NULLS LAST, n."IdNotificacion" DESC
        LIMIT 20;
    """)
    try:
        for row in db.execute(sql_notifs, params_notif).mappings().fetchall():
            tipo_raw = str(row["tipo"] or "ALERTA").upper()
            if "CARGA" in tipo_raw:
                cat, color, url = "CARGA", "amber", "/logistica/despachos?tab=aprobaciones"
            elif "COBRO" in tipo_raw or "QR" in tipo_raw or "PAGO" in tipo_raw:
                cat, color, url = "COBROS", "emerald", "/contabilidad/aprobaciones?tab=cobros_ruta"
            else:
                cat, color, url = "ALERTAS", "rose", "/logistica/rutas?vista=vivo"
            id_suc = row["id_sucursal"]
            if id_suc:
                url = f"{url}&sucursal={id_suc}"
            items.append({
                "id": f"notif-{row['id_notif']}",
                "tipo": tipo_raw.lower(),
                "categoria": cat,
                "idSucursal": int(id_suc) if id_suc is not None else None,
                "titulo": row["titulo"] or "Aviso operativo",
                "nombreChofer": None,
                "detalle": row["mensaje"] or "",
                "creadoEn": _serializar_fecha_iso_utc(row["fecha_real"]),
                "leida": bool(row["leido"]),
                "accionUrl": url,
                "accionTexto": "Ver",
                "color": color,
                "payload": {
                    "id_notificacion": row["id_notif"],
                    "codigo_referencia": row["codigo_ref"],
                    "id_sucursal": id_suc,
                },
            })
    except Exception as exc:
        logger.warning(f"[notificaciones-web] Error consultando NotificacionInterna: {exc}")

    # Ordenar por timestamp real descendente
    items.sort(key=lambda x: x.get("creadoEn") or "", reverse=True)

    return {
        "items": items[:limit],
        "server_time": datetime.now(timezone.utc).isoformat(),
    }


@RutaRouter.put("/notificaciones-web/{id_item}/leida", response_model=dict)
def marcar_notificacion_web_leida(
    id_item: str,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """Marca una notificación interna (`notif-<id>`) como leída en BD."""
    if id_item.startswith("notif-"):
        try:
            id_num = int(id_item.split("-", 1)[1])
            db.execute(
                text('UPDATE public."NotificacionInterna" SET "Leido" = true WHERE "IdNotificacion" = :id'),
                {"id": id_num},
            )
            db.commit()
            return {"ok": True, "id": id_item}
        except Exception as exc:
            db.rollback()
            logger.warning(f"[notificaciones-web] No se pudo marcar leída {id_item}: {exc}")
    return {"ok": True, "id": id_item}


# -------------------------------------------------------------
# FLUJO DE REINTEGRO DE STOCK EN 2 PASOS (DESPACHO -> CONTABILIDAD)
# -------------------------------------------------------------
@RutaRouter.post("/reintegros-stock", response_model=dict)
def crear_reintegro_stock(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """Crea una solicitud de reintegro de stock desde camión hacia almacén en estado PENDIENTE_DESPACHO."""
    import json

    id_asig = dto.get("id_asignacion_ruta") or dto.get("id_asignacion")
    id_chofer = dto.get("id_chofer") or (usuario["IdUsuario"] if usuario.get("IdRol") == ROL_AGENTE_REPARTO else None)
    if not id_chofer and id_asig:
        id_chofer = db.execute(
            text('SELECT "IdUsuarioRepartidor" FROM public."AsignacionRuta" WHERE "IdAsignacionRuta" = :aid;'),
            {"aid": int(id_asig)},
        ).scalar()
    if not id_chofer:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe especificar id_chofer o id_asignacion_ruta.")
    id_chofer = int(id_chofer)

    id_suc = dto.get("id_sucursal") or dto.get("IdSucursal") or alcance.sucursal_efectiva or usuario.get("IdSucursal") or 1
    id_suc = int(id_suc)

    raw_items = dto.get("items") or dto.get("items_json") or []
    if not raw_items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe incluir al menos un producto para reintegrar.")

    items_norm = []
    total_unidades = 0.0
    valor_total = 0.0
    for it in raw_items:
        pid = it.get("presentacion_id") or it.get("id_presentacion") or it.get("IdPresentacion")
        cant = float(it.get("cantidad") or it.get("cantidad_reintegrada") or 0.0)
        if not pid or cant <= 0:
            continue
        pid = int(pid)
        info_p = db.execute(text("""
            SELECT COALESCE(prod."NombreProducto", pp."CodigoPresentacion", 'Producto') as nombre_producto,
                   COALESCE(pp."TipoContenedor", 'Paquete') as unidad,
                   COALESCE((
                       SELECT pre."PrecioUnitario"
                       FROM public."PrecioProducto" pre
                       WHERE pre."IdPresentacion" = pp."IdPresentacion"
                         AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL)
                         AND pre."Activo" = true
                       ORDER BY (pre."IdSucursal" = :sid) DESC, pre."IdPrecioProducto" DESC
                       LIMIT 1
                   ), 0) as precio_unitario
            FROM public."PresentacionProducto" pp
            LEFT JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE pp."IdPresentacion" = :pid
            LIMIT 1;
        """), {"pid": pid, "sid": id_suc}).mappings().fetchone()
        pu = float(it.get("precio_unitario") or (info_p["precio_unitario"] if info_p else 0.0) or 0.0)
        sub = round(cant * pu, 2)
        total_unidades += cant
        valor_total += sub
        items_norm.append({
            "presentacion_id": pid,
            "nombre_producto": it.get("nombre_producto") or (info_p["nombre_producto"] if info_p else f"Presentación #{pid}"),
            "unidad": it.get("unidad") or (info_p["unidad"] if info_p else "Paquete"),
            "cantidad": round(cant, 2),
            "precio_unitario": round(pu, 2),
            "subtotal": sub,
        })

    if not items_norm:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No se encontraron ítems válidos con cantidad mayor a cero.")

    row = db.execute(text("""
        INSERT INTO public.reintegro_stock_flujo (
            id_asignacion_ruta, id_chofer, id_sucursal, items_json,
            total_unidades_reintegradas, valor_total_reintegrado,
            estado, observacion_despacho, created_at, updated_at
        ) VALUES (
            :id_asig, :id_chofer, :id_suc, CAST(:items AS JSONB),
            :tot_u, :val_tot,
            'PENDIENTE_DESPACHO', :obs, NOW(), NOW()
        )
        RETURNING *;
    """), {
        "id_asig": int(id_asig) if id_asig else None,
        "id_chofer": id_chofer,
        "id_suc": id_suc,
        "items": json.dumps(items_norm, ensure_ascii=False),
        "tot_u": round(total_unidades, 2),
        "val_tot": round(valor_total, 2),
        "obs": dto.get("observacion"),
    }).mappings().fetchone()

    AuditService(db).RegistrarAccion(
        id_usuario=usuario["IdUsuario"],
        accion="CREAR_REINTEGRO_STOCK",
        tabla="reintegro_stock_flujo",
        id_registro=str(row["id"]),
        detalles={"id_chofer": id_chofer, "total_unidades": round(total_unidades, 2), "valor_total": round(valor_total, 2)},
    )
    db.commit()
    _invalidar_cache_logistica()
    return dict(row)


@RutaRouter.get("/reintegros-stock", response_model=list[dict])
def listar_reintegros_stock(
    estado: Optional[str] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    id_chofer: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """Lista solicitudes de reintegro de stock comparando contra la carga inicial y stock a bordo del chofer."""
    sid_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else id_sucursal
    where_clauses = []
    params = {}
    if estado and str(estado).strip() and str(estado).upper() != "TODOS":
        where_clauses.append("UPPER(rs.estado) = UPPER(:estado)")
        params["estado"] = estado.strip()
    if sid_filtro is not None:
        where_clauses.append("rs.id_sucursal = :id_suc")
        params["id_suc"] = sid_filtro
    if id_chofer is not None:
        where_clauses.append("rs.id_chofer = :id_chofer")
        params["id_chofer"] = id_chofer

    where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""
    sql = text(f"""
        SELECT rs.*,
               TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as nombre_chofer,
               ar."FechaAsignacion" as fecha_asignacion,
               r."NombreRuta" as nombre_ruta,
               suc.nombre as nombre_sucursal
        FROM public.reintegro_stock_flujo rs
        LEFT JOIN public."Usuario" u ON rs.id_chofer = u."IdUsuario"
        LEFT JOIN public."AsignacionRuta" ar ON rs.id_asignacion_ruta = ar."IdAsignacionRuta"
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public.sucursales suc ON rs.id_sucursal = suc.id
        {where_sql}
        ORDER BY rs.created_at DESC, rs.id DESC;
    """)
    rows = [dict(r) for r in db.execute(sql, params).mappings().fetchall()]

    # Enriquecer con comparativa de carga inicial / remanente en inventario_chofer por chofer
    chofer_ids = list({int(r["id_chofer"]) for r in rows if r.get("id_chofer")})
    stock_por_chofer = {}
    if chofer_ids:
        stk_rows = db.execute(text("""
            SELECT chofer_id, presentacion_id,
                   SUM(COALESCE(cantidad_cargada, 0)) as cantidad_cargada,
                   SUM(COALESCE(cantidad_vendida, 0)) as cantidad_vendida,
                   SUM(COALESCE(cantidad_remanente, 0)) as cantidad_remanente
            FROM public.inventario_chofer
            WHERE chofer_id = ANY(:cids)
            GROUP BY chofer_id, presentacion_id;
        """), {"cids": chofer_ids}).mappings().fetchall()
        for s in stk_rows:
            stock_por_chofer[(int(s["chofer_id"]), int(s["presentacion_id"]))] = {
                "cargado": float(s["cantidad_cargada"] or 0),
                "vendido": float(s["cantidad_vendida"] or 0),
                "remanente": float(s["cantidad_remanente"] or 0),
            }

    for r in rows:
        r["total_unidades_reintegradas"] = float(r.get("total_unidades_reintegradas") or 0)
        r["valor_total_reintegrado"] = float(r.get("valor_total_reintegrado") or 0)
        cid = int(r["id_chofer"])
        items = r.get("items_json") or []
        comparativa = []
        hay_diferencia = False
        for it in items:
            pid = int(it.get("presentacion_id") or 0)
            cant_reint = float(it.get("cantidad") or 0)
            info_stk = stock_por_chofer.get((cid, pid), {"cargado": 0.0, "vendido": 0.0, "remanente": 0.0})
            esperado_disponible = round(max(info_stk["cargado"] - info_stk["vendido"], 0.0), 2)
            # Si ya fue aprobado por despacho, el remanente ya fue descontado; comparamos contra cargado - vendido
            diferencia = round(cant_reint - (esperado_disponible if r["estado"] != "PENDIENTE_DESPACHO" else info_stk["remanente"]), 2)
            if abs(diferencia) > 0.01:
                hay_diferencia = True
            comparativa.append({
                "presentacion_id": pid,
                "nombre_producto": it.get("nombre_producto"),
                "cantidad_cargada": info_stk["cargado"],
                "cantidad_vendida": info_stk["vendido"],
                "remanente_camion": info_stk["remanente"],
                "cantidad_reintegrada": cant_reint,
                "diferencia": diferencia,
                "cuadra": abs(diferencia) <= 0.01,
            })
        r["comparativa_stock"] = comparativa
        r["cuadra_con_carga"] = not hay_diferencia

    return rows


@RutaRouter.post("/reintegros-stock/{id_reintegro}/aprobar-despacho", response_model=dict)
def aprobar_reintegro_stock_despacho(
    id_reintegro: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_LOGISTICA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Paso 1 (Logística / Despacho):
    Aprueba físicamente el ingreso de mercadería devuelta del camión a almacén de sucursal,
    descuenta inventario_chofer, incrementa inventario_sucursal y pasa a APROBADO_DESPACHO
    para que aparezca en la bandeja de Contabilidad.
    """
    row = db.execute(
        text("SELECT * FROM public.reintegro_stock_flujo WHERE id = :id FOR UPDATE;"),
        {"id": id_reintegro},
    ).mappings().fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de reintegro de stock no encontrada.")
    alcance.validar_recurso(row["id_sucursal"], nombre_recurso="reintegro de stock", responder_404=True)

    if str(row["estado"] or "").upper() != "PENDIENTE_DESPACHO":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Este reintegro ya se encuentra en estado '{row['estado']}' y no requiere aprobación de Despacho."
        )

    items = row["items_json"] or []
    chofer_id = int(row["id_chofer"])
    sucursal_id = int(row["id_sucursal"])

    for it in items:
        pid = int(it.get("presentacion_id") or 0)
        cant = float(it.get("cantidad") or 0.0)
        if not pid or cant <= 0:
            continue

        # 1. Descontar de inventario_chofer (cantidad_remanente)
        inv_ch = db.execute(text("""
            SELECT id, cantidad_remanente
            FROM public.inventario_chofer
            WHERE chofer_id = :cid AND presentacion_id = :pid
            ORDER BY id DESC LIMIT 1;
        """), {"cid": chofer_id, "pid": pid}).fetchone()
        if inv_ch:
            db.execute(text("""
                UPDATE public.inventario_chofer
                SET cantidad_remanente = GREATEST(COALESCE(cantidad_remanente, 0) - :cant, 0)
                WHERE id = :id_ic;
            """), {"cant": cant, "id_ic": inv_ch[0]})

        # 2. Sumar en inventario_sucursal (cantidad_disponible)
        inv_suc = db.execute(text("""
            SELECT id FROM public.inventario_sucursal
            WHERE sucursal_id = :sid AND presentacion_id = :pid
            LIMIT 1;
        """), {"sid": sucursal_id, "pid": pid}).fetchone()
        if inv_suc:
            db.execute(text("""
                UPDATE public.inventario_sucursal
                SET cantidad_disponible = COALESCE(cantidad_disponible, 0) + :cant,
                    updated_at = NOW()
                WHERE id = :id_is;
            """), {"cant": cant, "id_is": inv_suc[0]})
        else:
            db.execute(text("""
                INSERT INTO public.inventario_sucursal (sucursal_id, presentacion_id, cantidad_disponible, cantidad_reservada, updated_at)
                VALUES (:sid, :pid, :cant, 0, NOW());
            """), {"sid": sucursal_id, "pid": pid, "cant": cant})

    aprobador_nombre = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or f"Usuario #{usuario['IdUsuario']}"
    obs_desp = str((dto or {}).get("observacion") or (dto or {}).get("observacion_despacho") or "").strip() or None

    actualizado = db.execute(text("""
        UPDATE public.reintegro_stock_flujo
        SET estado = 'APROBADO_DESPACHO',
            aprobado_despacho_por_id = :uid,
            aprobado_despacho_nombre = :unom,
            fecha_aprobacion_despacho = NOW(),
            observacion_despacho = COALESCE(:obs, observacion_despacho),
            updated_at = NOW()
        WHERE id = :id
        RETURNING *;
    """), {
        "uid": usuario["IdUsuario"],
        "unom": aprobador_nombre,
        "obs": obs_desp,
        "id": id_reintegro,
    }).mappings().fetchone()

    AuditService(db).RegistrarAccion(
        id_usuario=usuario["IdUsuario"],
        accion="APROBAR_REINTEGRO_DESPACHO",
        tabla="reintegro_stock_flujo",
        id_registro=str(id_reintegro),
        detalles={
            "id_chofer": chofer_id,
            "id_sucursal": sucursal_id,
            "total_unidades": float(row["total_unidades_reintegradas"] or 0),
            "observacion": obs_desp,
        },
    )
    db.commit()
    _invalidar_cache_logistica()
    return dict(actualizado)


@RutaRouter.post("/reintegros-stock/{id_reintegro}/aprobar-contabilidad", response_model=dict)
def aprobar_reintegro_stock_contabilidad(
    id_reintegro: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CONTABILIDAD)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """
    Paso 2 (Contabilidad):
    Solo procede sobre reintegros ya aprobados físicamente por Despacho (APROBADO_DESPACHO).
    Valida el cuadre contra lo que sacó y vendió el chofer, marca APROBADO_CONTABILIDAD u OBSERVADO,
    audita y notifica al chofer.
    """
    import json

    row = db.execute(
        text("SELECT * FROM public.reintegro_stock_flujo WHERE id = :id FOR UPDATE;"),
        {"id": id_reintegro},
    ).mappings().fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de reintegro de stock no encontrada.")
    alcance.validar_recurso(row["id_sucursal"], nombre_recurso="reintegro de stock", responder_404=True)

    if str(row["estado"] or "").upper() != "APROBADO_DESPACHO":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Solo se pueden conciliar en Contabilidad reintegros previamente aprobados por Despacho (estado APROBADO_DESPACHO)."
        )

    decision_raw = str((dto or {}).get("decision") or (dto or {}).get("estado") or "").strip().upper()
    aprobado_flag = (dto or {}).get("aprobado")
    if decision_raw in ("OBSERVADO", "OBSERVADA", "RECHAZADO") or aprobado_flag is False:
        nuevo_estado = "OBSERVADO"
    else:
        nuevo_estado = "APROBADO_CONTABILIDAD"

    obs_contab = str((dto or {}).get("observacion") or (dto or {}).get("observacion_contabilidad") or "").strip() or None
    chofer_id = int(row["id_chofer"])
    items = row["items_json"] or []

    diferencias = []
    diferencia_detectada = False
    for it in items:
        pid = int(it.get("presentacion_id") or 0)
        cant_reint = float(it.get("cantidad") or 0.0)
        stk = db.execute(text("""
            SELECT COALESCE(SUM(cantidad_cargada), 0) as cargado,
                   COALESCE(SUM(cantidad_vendida), 0) as vendido,
                   COALESCE(SUM(cantidad_remanente), 0) as remanente
            FROM public.inventario_chofer
            WHERE chofer_id = :cid AND presentacion_id = :pid;
        """), {"cid": chofer_id, "pid": pid}).mappings().fetchone()
        cargado = float(stk["cargado"] or 0.0) if stk else 0.0
        vendido = float(stk["vendido"] or 0.0) if stk else 0.0
        esperado_sobrante = round(max(cargado - vendido, 0.0), 2)
        dif = round(cant_reint - esperado_sobrante, 2)
        if abs(dif) > 0.01:
            diferencia_detectada = True
        diferencias.append({
            "presentacion_id": pid,
            "nombre_producto": it.get("nombre_producto"),
            "cargado": cargado,
            "vendido": vendido,
            "esperado_sobrante": esperado_sobrante,
            "reintegrado": cant_reint,
            "diferencia": dif,
        })

    aprobador_nombre = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or f"Usuario #{usuario['IdUsuario']}"

    actualizado = db.execute(text("""
        UPDATE public.reintegro_stock_flujo
        SET estado = :est,
            aprobado_contabilidad_por_id = :uid,
            aprobado_contabilidad_nombre = :unom,
            fecha_aprobacion_contabilidad = NOW(),
            observacion_contabilidad = :obs,
            diferencia_detectada = :dif_flag,
            detalle_diferencias_json = CAST(:dif_json AS JSONB),
            updated_at = NOW()
        WHERE id = :id
        RETURNING *;
    """), {
        "est": nuevo_estado,
        "uid": usuario["IdUsuario"],
        "unom": aprobador_nombre,
        "obs": obs_contab,
        "dif_flag": diferencia_detectada,
        "dif_json": json.dumps(diferencias, ensure_ascii=False),
        "id": id_reintegro,
    }).mappings().fetchone()

    AuditService(db).RegistrarAccion(
        id_usuario=usuario["IdUsuario"],
        accion="CONCILIAR_REINTEGRO_CONTABILIDAD",
        tabla="reintegro_stock_flujo",
        id_registro=str(id_reintegro),
        detalles={
            "estado_final": nuevo_estado,
            "diferencia_detectada": diferencia_detectada,
            "observacion": obs_contab,
            "id_chofer": chofer_id,
        },
    )

    estado_txt = "conciliado y aprobado" if nuevo_estado == "APROBADO_CONTABILIDAD" else "observado"
    extra_txt = f" Observación: {obs_contab}" if obs_contab else ""
    NotificationService.crear_notificacion(
        session=db,
        titulo=f"Reintegro de Stock {estado_txt.capitalize()}",
        mensaje=f"Su reintegro de stock #{id_reintegro} ({float(row['total_unidades_reintegradas'] or 0):.0f} u.) fue {estado_txt} por Contabilidad.{extra_txt}",
        tipo="OPERACION_REVISADA",
        id_usuario_destinatario=chofer_id,
        codigo_referencia=id_reintegro,
    )

    db.commit()
    _invalidar_cache_logistica()
    return dict(actualizado)




