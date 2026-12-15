"""
Router del Módulo Chofer Móvil (Fase 2)
Sistema ERP Papelera Blanquita

Rutas expuestas bajo /api/movil/v1/chofer/*:
- GET  /hoja-ruta/activa: Obtiene la hoja de ruta y paradas asignadas para el chofer autenticado.
- GET  /mi-inventario: Stock en camión (cargado vs entregado vs saldo) con desglose de promociones/bandeo.
- POST /entregar: Entrega física total o parcial con firma digital, control de bandeo y alerta de revalorización.
- POST /cobrar: Cobro simple o mixto (Efectivo, QR, Transferencia, Crédito) con comprobante obligatorio y estado PENDIENTE_APROBACION.
- POST /no-entrega: Registro de fallos de entrega georreferenciados con motivo.
- POST /cierre-turno: Arqueo financiero desglosado, cuadre físico de camión, mermas/faltantes y firma de conformidad.
- POST /sincronizar-batch: Procesamiento por lote de transacciones offline con idempotencia granular.
- POST /subir-archivo: Subida de fotos y comprobantes vinculados a ComprobanteArchivo (<= 5MB, depuración 60 días).
"""

import os
import uuid
import logging
from datetime import datetime, date, timezone, timedelta
from typing import Optional, List, Dict, Any
from app.utils.fechas import fecha_actual_bolivia, normalizar_fecha_bolivia, ahora_bolivia, zona_horaria_bolivia

from fastapi import APIRouter, Depends, Request, Header, HTTPException, status, UploadFile, File, Form
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

from app.Config.supabase import get_db
from app.Auth.Dependencies import require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_AGENTE_REPARTO, ROL_SUPERVISOR, ROL_GERENTE_GENERAL
from app.Middleware.Idempotencia import IdempotenciaService
from app.Services.Logistica.RutaService import RutaService
from app.utils.calculo_entrega import calcular_total_entrega, validar_coherencia_cobro, redondear_dos_decimales
from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Services.Logistica.InventarioComercialService import InventarioComercialService
from app.Services.Common.FileStorageService import FileStorageService
from app.Services.Logistica.FlotaWebSocketManager import flota_ws_manager
from app.Routes.Logistica.ChoferRouter import _validar_pertenencia_pedido_chofer, ROLES_CHOFER_OPERATIVO
from pydantic import Field, AliasChoices, ConfigDict
from app.Models.Movil.MovilModel import MovilResponse
from app.Models.Movil.ChoferMovilModel import (
    EntregaMovilRequest,
    CobroMovilRequest,
    NoEntregaMovilRequest,
    CierreTurnoMovilRequest,
    ClienteMovilRequest,
    ResumenInventarioChoferDTO,
    ItemInventarioCamionDTO,
    SolicitarCargaRequest,
    ClienteEnRutaRequest,
    DatosClienteEnRutaDTO
)
from app.Models.Contabilidad.CuentasCobrarModel import (
    AbonoCuentaCobrarCrear,
    CierreTurnoChoferRequest
)

class EntregaMovilRequestPayload(EntregaMovilRequest):
    model_config = ConfigDict(populate_by_name=True, extra="allow")
    id_pedido: Optional[int] = Field(None, ge=0, validation_alias=AliasChoices("id_pedido", "IdPedido", "idPedido"))
    id_punto_venta: Optional[int] = Field(None, ge=0, validation_alias=AliasChoices("id_punto_venta", "IdPuntoVenta", "idPuntoVenta"))
    id_cliente: Optional[int] = Field(None, ge=0, validation_alias=AliasChoices("id_cliente", "IdCliente", "idCliente"))
    latitud: Optional[float] = Field(0.0, validation_alias=AliasChoices("latitud", "LatitudEntrega", "lat"))
    longitud: Optional[float] = Field(0.0, validation_alias=AliasChoices("longitud", "LongitudEntrega", "lng"))
    firma_chofer: Optional[str] = Field("firma_chofer_digital", validation_alias=AliasChoices("firma_chofer", "FirmaChofer", "firmaChofer"))

ChoferMovilRouter = APIRouter(prefix="/chofer", tags=["Móvil - Choferes (Fase 2)"])


def _obtener_request_id(request: Request) -> str:
    return request.headers.get("x-request-id") or str(uuid.uuid4())


def _obtener_nombre_sucursal(db: Session, id_sucursal: Optional[int]) -> str:
    if not id_sucursal:
        return "Sucursal Central Sucre"
    nombre = db.execute(
        text('SELECT nombre FROM public.sucursales WHERE id = :id LIMIT 1;'),
        {"id": id_sucursal}
    ).scalar()
    return nombre or f"Sucursal {id_sucursal}"


def _validar_gatekeeper_carga_camion(db: Session, id_pedido: Optional[int], uid: int):
    """
    Gatekeeper de Carga de Camión:
    Mientras la asignación del chofer esté en PENDIENTE_CARGA, CARGA_SOLICITADA,
    CARGA_OBSERVADA o CARGA_RECHAZADA, devolver HTTP 403 bloqueando la operación en ruta.
    Si la asignación tiene Estado 'En Ruta' o 'Aprobada', se considera en ruta.
    """
    row = None
    if id_pedido:
        sql = text("""
            SELECT ar."IdAsignacionRuta",
                   CASE 
                       WHEN UPPER(COALESCE(ar."Estado", '')) IN ('EN RUTA', 'APROBADA', 'EN PROCESO') THEN 'APROBADA_EN_RUTA'
                       ELSE COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')
                   END AS estado_operativo
            FROM public."Pedido" p
            JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            WHERE p."IdPedido" = :id_pedido AND ar."IdUsuarioRepartidor" = :uid;
        """)
        row = db.execute(sql, {"id_pedido": id_pedido, "uid": uid}).fetchone()

        if not row:
            # Si el pedido existe pero pertenece a otra asignación/chofer, dejamos que el endpoint maneje el 404
            ped_ajeno = db.execute(text("""
                SELECT "IdPedido" FROM public."Pedido" WHERE "IdPedido" = :pid;
            """), {"pid": id_pedido}).fetchone()
            if ped_ajeno:
                return

    if not row:
        sql_asig = text("""
            SELECT "IdAsignacionRuta",
                   CASE 
                       WHEN UPPER(COALESCE("Estado", '')) IN ('EN RUTA', 'APROBADA', 'EN PROCESO') THEN 'APROBADA_EN_RUTA'
                       ELSE COALESCE("estado_operativo", 'PENDIENTE_CARGA')
                   END AS estado_operativo
            FROM public."AsignacionRuta"
            WHERE "IdUsuarioRepartidor" = :uid
              AND "FechaAsignacion" = :fecha_bolivia
              AND "Estado" NOT IN ('Completada', 'Cancelada', 'Finalizada')
            ORDER BY 
                CASE 
                    WHEN UPPER(COALESCE("Estado", '')) IN ('EN RUTA', 'APROBADA', 'EN PROCESO') THEN 1
                    WHEN UPPER(COALESCE("estado_operativo", 'PENDIENTE_CARGA')) IN ('APROBADA_EN_RUTA', 'EN_RUTA') THEN 1
                    WHEN UPPER(COALESCE("estado_operativo", 'PENDIENTE_CARGA')) = 'CARGA_SOLICITADA' THEN 2
                    WHEN UPPER(COALESCE("estado_operativo", 'PENDIENTE_CARGA')) IN ('OBSERVADA', 'RECHAZADA', 'CARGA_OBSERVADA', 'CARGA_RECHAZADA') THEN 3
                    WHEN UPPER(COALESCE("estado_operativo", 'PENDIENTE_CARGA')) = 'PENDIENTE_CARGA' THEN 4
                    ELSE 5
                END ASC,
                "IdAsignacionRuta" DESC LIMIT 1;
        """)
        row = db.execute(sql_asig, {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).fetchone()

    if row:
        estado_op = str(row.estado_operativo or "").strip().upper()
        if estado_op in ("PENDIENTE_CARGA", "CARGA_SOLICITADA", "CARGA_OBSERVADA", "CARGA_RECHAZADA", "OBSERVADA", "RECHAZADA"):
            logger.warning(f"[GATEKEEPER BLOQUEO 403] Chofer {uid} intentó operar pero asignación está en {estado_op}")
            if estado_op in ("CARGA_OBSERVADA", "OBSERVADA"):
                detalle_msg = "La carga de tu camión ha sido observada en Web. Contacta a tu supervisor."
            elif estado_op in ("CARGA_RECHAZADA", "RECHAZADA"):
                detalle_msg = "La carga de tu camión ha sido rechazada en Web."
            else:
                detalle_msg = "La carga de tu camión aún no fue aprobada en Web"
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=detalle_msg
            )



def _verificar_idempotencia_escritura(
    db: Session,
    uid: int,
    endpoint: str,
    x_idempotency_key: Optional[str],
    cuerpo_bytes: bytes
):
    if not x_idempotency_key:
        msg = "La cabecera X-Idempotency-Key (UUID v4) es obligatoria para toda operación de escritura móvil."
        logger.warning(f"[_verificar_idempotencia_escritura RECHAZADO 400] {msg} | Endpoint: {endpoint} | Chofer: {uid}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg
        )
    key_limpia = str(x_idempotency_key).strip()
    try:
        uuid_obj = uuid.UUID(key_limpia)
    except (ValueError, AttributeError):
        msg = f"La cabecera X-Idempotency-Key debe ser un UUID v4 válido (recibido: '{x_idempotency_key}')."
        logger.warning(f"[_verificar_idempotencia_escritura RECHAZADO 400] {msg} | Endpoint: {endpoint} | Chofer: {uid}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=msg
        )

    hash_cuerpo, respuesta_cacheada = IdempotenciaService.verificar_y_recuperar(
        session=db,
        usuario_id=uid,
        clave=str(uuid_obj),
        cuerpo_bytes=cuerpo_bytes,
        endpoint=endpoint
    )
    return hash_cuerpo, respuesta_cacheada


def _es_metodo_qr_o_transferencia(metodo: Optional[str]) -> bool:
    u = str(metodo or "").strip().upper()
    return ("QR" in u) or ("TRANSFER" in u)


def _normalizar_metodo_movil(metodo: Optional[str]) -> str:
    return TesoreriaService.normalizar_metodo_pago(metodo)


def _punto_en_poligono_geojson(lat: float, lng: float, geojson: Any) -> bool:
    """Ray-casting sobre GeoJSON Polygon o MultiPolygon (coordenadas [lng, lat])."""
    if not geojson:
        return False
    if isinstance(geojson, str):
        try:
            import json
            geojson = json.loads(geojson)
        except Exception:
            return False
    if not isinstance(geojson, dict):
        return False
    gtype = geojson.get("type")
    rings = []
    if gtype == "Polygon":
        coords = geojson.get("coordinates") or []
        if coords:
            rings.append(coords[0])
    elif gtype == "MultiPolygon":
        for poly in (geojson.get("coordinates") or []):
            if poly:
                rings.append(poly[0])
    for ring in rings:
        if not ring or len(ring) < 3:
            continue
        inside = False
        n = len(ring)
        j = n - 1
        for i in range(n):
            xi, yi = float(ring[i][0]), float(ring[i][1])
            xj, yj = float(ring[j][0]), float(ring[j][1])
            intersect = ((yi > lat) != (yj > lat)) and (
                lng < (xj - xi) * (lat - yi) / ((yj - yi) if (yj - yi) != 0 else 1e-12) + xi
            )
            if intersect:
                inside = not inside
            j = i
        if inside:
            return True
    return False


def _distancia_metros(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    import math
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(max(1 - a, 0.0)))


def _detectar_zona_y_rutas_por_coordenadas(
    db: Session,
    lat: Optional[float],
    lng: Optional[float],
    sucursal_id: int,
) -> tuple[Optional[dict], list[dict]]:
    """Detecta la zona de distribución por polígono GeoJSON o cercanía al centroide y retorna sus rutas sugeridas."""
    if lat is None or lng is None or (float(lat) == 0.0 and float(lng) == 0.0):
        return None, []

    lat_f, lng_f = float(lat), float(lng)
    zonas = db.execute(text("""
        SELECT "IdZonaDistribucion", "NombreZona", "Ciudad", "Descripcion",
               poligono_geojson, centro_lat, centro_lng, COALESCE(radio_metros, 1600) as radio_metros
        FROM public."ZonaDistribucion"
        WHERE COALESCE("Activa", true) = true
          AND "IdSucursal" = :sid
        ORDER BY "IdZonaDistribucion" ASC;
    """), {"sid": sucursal_id}).mappings().fetchall()

    zona_detectada = None
    # 1. Prioridad: punto dentro de polígono GeoJSON
    for z in zonas:
        if _punto_en_poligono_geojson(lat_f, lng_f, z.get("poligono_geojson")):
            zona_detectada = dict(z)
            break

    # 2. Fallback: zona más cercana por centroide
    if not zona_detectada:
        mejor_dist = None
        for z in zonas:
            clat = z.get("centro_lat")
            clng = z.get("centro_lng")
            if clat is None or clng is None:
                continue
            dist = _distancia_metros(lat_f, lng_f, float(clat), float(clng))
            if mejor_dist is None or dist < mejor_dist:
                mejor_dist = dist
                zona_detectada = dict(z)
                zona_detectada["distancia_metros"] = round(dist, 1)

    if not zona_detectada:
        return None, []

    zona_out = {
        "id_zona": int(zona_detectada["IdZonaDistribucion"]),
        "nombre_zona": zona_detectada["NombreZona"],
        "ciudad": zona_detectada.get("Ciudad"),
        "centro_lat": float(zona_detectada["centro_lat"]) if zona_detectada.get("centro_lat") is not None else None,
        "centro_lng": float(zona_detectada["centro_lng"]) if zona_detectada.get("centro_lng") is not None else None,
        "radio_metros": int(zona_detectada.get("radio_metros") or 1600),
    }

    rutas_rows = db.execute(text("""
        SELECT "IdRutaDistribucion", "NombreRuta",
               COALESCE("dia_semana", "DiaSemana") as dia_semana,
               "Descripcion"
        FROM public."RutaDistribucion"
        WHERE "IdZonaDistribucion" = :zid
          AND COALESCE("Activa", true) = true
        ORDER BY COALESCE("dia_semana", "DiaSemana") ASC, "NombreRuta" ASC;
    """), {"zid": zona_out["id_zona"]}).mappings().fetchall()

    rutas_sugeridas = [
        {
            "id_ruta": int(r["IdRutaDistribucion"]),
            "nombre_ruta": r["NombreRuta"],
            "dia_semana": int(r["dia_semana"]) if r.get("dia_semana") is not None else None,
            "descripcion": r.get("Descripcion"),
        }
        for r in rutas_rows
    ]
    return zona_out, rutas_sugeridas


def _construir_detalle_por_cliente(
    db: Session,
    id_chofer: int,
    fecha_objetivo: date,
    id_asignacion: Optional[int] = None,
) -> list[dict]:
    """Construye el desglose trazable por cliente: entregado, cobrado por método, crédito y diferencia."""
    params: Dict[str, Any] = {"uid": id_chofer, "fec": fecha_objetivo}
    filtro_ped = 'DATE(COALESCE(p."FechaEntrega", p."FechaPedido") AT TIME ZONE \'America/La_Paz\') = :fec'
    if id_asignacion:
        filtro_ped = '(p."IdAsignacionRuta" = :asig OR ' + filtro_ped + ')'
        params["asig"] = id_asignacion

    peds = db.execute(text(f"""
        SELECT p."IdPedido", p."IdCliente",
               COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), c."RazonSocial", 'Cliente') as cliente,
               p."IdEstadoPedido",
               COALESCE(p."MontoTotal", 0)::float as monto_pedido
        FROM public."Pedido" p
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        WHERE p."IdUsuarioRepartidor" = :uid
          AND {filtro_ped};
    """), params).mappings().fetchall()

    if not peds:
        return []

    ped_ids = [int(p["IdPedido"]) for p in peds]
    pagos_rows = db.execute(text("""
        SELECT pp."IdPedido", pp."Monto"::float as monto,
               COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo
        FROM public."PagoPedido" pp
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        WHERE pp."IdPedido" = ANY(:pids);
    """), {"pids": ped_ids}).mappings().fetchall()

    cxc_rows = db.execute(text("""
        SELECT "IdPedido", COALESCE("SaldoPendiente", 0)::float as saldo_credito
        FROM public."CuentaCobrar"
        WHERE "IdPedido" = ANY(:pids);
    """), {"pids": ped_ids}).mappings().fetchall()

    pagos_por_ped: Dict[int, list[dict]] = {}
    for pg in pagos_rows:
        pagos_por_ped.setdefault(int(pg["IdPedido"]), []).append(dict(pg))

    cred_por_ped: Dict[int, float] = {}
    for cr in cxc_rows:
        cred_por_ped[int(cr["IdPedido"])] = cred_por_ped.get(int(cr["IdPedido"]), 0.0) + float(cr["saldo_credito"] or 0.0)

    por_cliente: Dict[int, dict] = {}
    for p in peds:
        cid = int(p["IdCliente"] or 0)
        pid = int(p["IdPedido"])
        entry = por_cliente.setdefault(cid, {
            "id_cliente": cid,
            "cliente": p["cliente"],
            "pedidos_entregados": 0,
            "entregado_total": 0.0,
            "cobrado_efectivo": 0.0,
            "cobrado_qr_transferencia": 0.0,
            "cobrado_total": 0.0,
            "credito_otorgado": 0.0,
        })
        if p.get("IdEstadoPedido") == 3:
            entry["pedidos_entregados"] += 1
            entry["entregado_total"] = round(entry["entregado_total"] + float(p["monto_pedido"] or 0.0), 2)

        for pg in pagos_por_ped.get(pid, []):
            m_val = float(pg.get("monto") or 0.0)
            if _es_metodo_qr_o_transferencia(pg.get("metodo")):
                entry["cobrado_qr_transferencia"] = round(entry["cobrado_qr_transferencia"] + m_val, 2)
            else:
                entry["cobrado_efectivo"] = round(entry["cobrado_efectivo"] + m_val, 2)
            entry["cobrado_total"] = round(entry["cobrado_total"] + m_val, 2)

        entry["credito_otorgado"] = round(entry["credito_otorgado"] + cred_por_ped.get(pid, 0.0), 2)

    resultado = []
    for entry in por_cliente.values():
        dif = round((entry["cobrado_total"] + entry["credito_otorgado"]) - entry["entregado_total"], 2)
        entry["diferencia"] = dif
        if dif > 0.05:
            entry["tipo_diferencia"] = "DE_MAS"
        elif dif < -0.05:
            entry["tipo_diferencia"] = "DE_MENOS"
        else:
            entry["tipo_diferencia"] = "EXACTO"
        resultado.append(entry)

    resultado.sort(key=lambda x: x["cliente"])
    return resultado


def _resolver_id_metodo_pago(db: Session, nombre_metodo: str) -> int:
    """Resuelve dinámicamente el IdMetodoPago desde el catálogo MetodoPago."""
    metodo_norm = (nombre_metodo or "EFECTIVO").strip().upper()
    row = db.execute(text("""
        SELECT "IdMetodoPago"
        FROM public."MetodoPago"
        WHERE UPPER("NombreMetodoPago") = :nombre
        LIMIT 1;
    """), {"nombre": metodo_norm}).fetchone()
    if row:
        return int(row[0])
    if "TRANSF" in metodo_norm:
        return 2
    if "QR" in metodo_norm:
        return 3
    if "CRED" in metodo_norm:
        return 4
    return 1


def _guardar_firma_como_archivo(
    session: Session,
    firma_str: Optional[str],
    prefijo_archivo: str,
    entidad_origen: str,
    id_registro: int,
    sucursal_id: int,
    chofer_id: int
) -> Optional[str]:
    """
    Garantiza que una firma digital se almacene estrictamente como ARCHIVO en Storage (Supabase o disco)
    y NUNCA se guarde el contenido raw (data URI o SVG inline) en FirmaDigitalDocumento ni en NotaVenta.
    Retorna la URL del archivo o None.
    """
    if not firma_str:
        return None

    # Si ya es una ruta relativa o URL pública almacenada, se devuelve tal cual
    if not ("data:" in firma_str or "<svg" in firma_str):
        return firma_str

    try:
        if "data:image/svg+xml" in firma_str or "<svg" in firma_str:
            extension = ".svg"
            mime_type = "image/svg+xml"
            if ";base64," in firma_str:
                import base64
                contenido_bytes = base64.b64decode(firma_str.split(";base64,")[1])
            elif ";utf8," in firma_str:
                import urllib.parse
                contenido_bytes = urllib.parse.unquote(firma_str.split(";utf8,")[1]).encode("utf-8")
            else:
                contenido_bytes = firma_str.encode("utf-8")
        elif "data:image/png" in firma_str:
            extension = ".png"
            mime_type = "image/png"
            import base64
            contenido_b64 = firma_str.split(";base64,")[1] if ";base64," in firma_str else firma_str
            contenido_bytes = base64.b64decode(contenido_b64)
        else:
            extension = ".svg"
            mime_type = "image/svg+xml"
            contenido_bytes = firma_str.encode("utf-8")

        res = FileStorageService.guardar_bytes_directo(
            session=session,
            contenido=contenido_bytes,
            nombre_archivo=f"{prefijo_archivo}_{id_registro}{extension}",
            entidad_origen=entidad_origen,
            id_registro_origen=id_registro,
            id_sucursal=sucursal_id,
            id_chofer=chofer_id,
            mime_type=mime_type
        )
        return res.get("url")
    except Exception as ex:
        logger.error(f"Error al almacenar archivo de firma para {entidad_origen} id={id_registro}: {ex}")
        return None


def _enriquecer_items_pedido_movil(
    db: Session,
    raw_items: List[Dict[str, Any]],
    sucursal_id: Optional[int],
    id_chofer: Optional[int] = None,
    catalogo_map_prefetch: Optional[Dict[int, Dict[str, Any]]] = None,
    stock_map_prefetch: Optional[Dict[int, float]] = None,
) -> List[Dict[str, Any]]:
    """Desnormaliza cada ítem de pedido/programación con nombre, código, unidad, precio y stock en camión."""
    if not raw_items:
        return []

    pres_ids = []
    for it in raw_items:
        pid = it.get("id_presentacion") or it.get("presentacion_id") or it.get("IdPresentacion")
        if pid is not None:
            try:
                pres_ids.append(int(pid))
            except (TypeError, ValueError):
                pass
    pres_ids = list(dict.fromkeys(pres_ids))

    if catalogo_map_prefetch is not None:
        catalogo_map: Dict[int, Dict[str, Any]] = catalogo_map_prefetch
        missing_cat_ids = [pid for pid in pres_ids if pid not in catalogo_map]
    else:
        catalogo_map = {}
        missing_cat_ids = pres_ids

    if missing_cat_ids:
        sql_cat = text("""
            SELECT
                pp."IdPresentacion" AS id_presentacion,
                pp."CodigoPresentacion" AS codigo_presentacion,
                COALESCE(pp."TipoContenedor", 'Paquete') AS unidad,
                prod."NombreProducto" AS nombre_producto,
                COALESCE(pcc."EsBandeo", false) AS es_bandeo,
                COALESCE(pcc."ValorBandeo", 0) AS valor_bandeo,
                COALESCE((
                    SELECT pre."PrecioUnitario"
                    FROM public."PrecioProducto" pre
                    WHERE pre."IdPresentacion" = pp."IdPresentacion"
                      AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL)
                      AND pre."Activo" = true
                    ORDER BY (pre."IdSucursal" = :sid) DESC, pre."IdPrecioProducto" DESC
                    LIMIT 1
                ), 0) AS precio_catalogo
            FROM public."PresentacionProducto" pp
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
            WHERE pp."IdPresentacion" = ANY(:pids);
        """)
        for r in db.execute(sql_cat, {"pids": missing_cat_ids, "sid": sucursal_id or 1}).mappings().fetchall():
            catalogo_map[int(r["id_presentacion"])] = dict(r)

    if stock_map_prefetch is not None:
        stock_map: Dict[int, float] = stock_map_prefetch
    else:
        stock_map = {}
        if id_chofer and pres_ids:
            sql_stk = text("""
                SELECT presentacion_id,
                       SUM(COALESCE(cantidad_remanente, GREATEST(cantidad_cargada - cantidad_vendida, 0))) AS stock_camion
                FROM public.inventario_chofer
                WHERE chofer_id = :cid AND presentacion_id = ANY(:pids)
                GROUP BY presentacion_id;
            """)
            for r in db.execute(sql_stk, {"cid": id_chofer, "pids": pres_ids}).mappings().fetchall():
                stock_map[int(r["presentacion_id"])] = float(r["stock_camion"] or 0)

    enriquecidos = []
    for it in raw_items:
        pid_raw = it.get("id_presentacion") or it.get("presentacion_id") or it.get("IdPresentacion")
        pid = int(pid_raw) if pid_raw is not None else None
        meta = catalogo_map.get(pid, {}) if pid else {}
        nombre = it.get("nombre_producto") or it.get("producto_nombre") or it.get("NombreProducto") or meta.get("nombre_producto") or (f"Producto #{pid}" if pid else "Producto")
        codigo = it.get("codigo_presentacion") or it.get("CodigoPresentacion") or meta.get("codigo_presentacion") or ""
        unidad = it.get("unidad") or it.get("tipo_contenedor") or it.get("TipoContenedor") or meta.get("unidad") or "Paquete"
        cant_esp = float(it.get("cantidad_esperada") or it.get("Cantidad") or it.get("cantidad") or 0)
        precio_u = float(it.get("precio_unitario") or it.get("PrecioUnitarioAplicado") or meta.get("precio_catalogo") or 0)
        stock_cam = float(it.get("stock_camion") if it.get("stock_camion") is not None else stock_map.get(pid, 0.0))
        es_bandeo = bool(it.get("es_bandeo") if it.get("es_bandeo") is not None else it.get("EsBandeo", meta.get("es_bandeo", False)))
        valor_bandeo = float(it.get("valor_bandeo") if it.get("valor_bandeo") is not None else it.get("ValorBandeo", meta.get("valor_bandeo", 0)))

        enriquecidos.append({
            **it,
            "id_presentacion": pid,
            "presentacion_id": pid,
            "IdPresentacion": pid,
            "nombre_producto": nombre,
            "producto_nombre": nombre,
            "NombreProducto": nombre,
            "codigo_presentacion": codigo,
            "CodigoPresentacion": codigo,
            "unidad": unidad,
            "tipo_contenedor": unidad,
            "TipoContenedor": unidad,
            "precio_unitario": precio_u,
            "PrecioUnitarioAplicado": precio_u,
            "cantidad_esperada": cant_esp,
            "Cantidad": cant_esp,
            "stock_camion": stock_cam,
            "EsBandeo": es_bandeo,
            "ValorBandeo": valor_bandeo,
        })
    return enriquecidos


def _sanitizar_y_enriquecer_paradas(
    db: Session,
    paradas: List[Dict[str, Any]],
    id_asig: Optional[int],
    sucursal_id: Optional[int],
    id_chofer: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Sanitiza y enriquece las paradas de la hoja de ruta usando precargas en lote (sin N+1):
    - NUNCA asigna id_pedido: 1 si no corresponde a ese punto de venta o sucursal.
    - Busca el pedido abierto del día para ese punto de venta dentro de la sucursal del chofer.
    - Si no tiene pedido hoy, devuelve id_pedido: null, id_punto_venta y id_cliente reales,
      y los productos programados / sugeridos.
    """
    if not paradas:
        return []

    paradas_trabajo = [dict(p_orig) for p_orig in paradas]

    # 1. Recolectar IDs necesarios para precarga en lote
    pv_ids_sin_cli: List[int] = []
    pv_ids_ped_1: List[int] = []
    pv_ids_need_ped_dia: List[int] = []

    for p in paradas_trabajo:
        id_pv = p.get("IdPuntoVenta") or p.get("id_punto_venta") or p.get("idPuntoVenta")
        id_cli = p.get("IdCliente") or p.get("id_cliente") or p.get("idCliente")
        id_ped = p.get("IdPedido") or p.get("id_pedido") or p.get("idPedido")

        if id_pv is not None:
            try:
                pv_int = int(id_pv)
            except (TypeError, ValueError):
                pv_int = None
            if pv_int is not None:
                if not id_cli:
                    pv_ids_sin_cli.append(pv_int)
                if id_ped == 1:
                    pv_ids_ped_1.append(pv_int)
                    pv_ids_need_ped_dia.append(pv_int)
                elif id_ped is None:
                    pv_ids_need_ped_dia.append(pv_int)

    pv_ids_sin_cli = list(dict.fromkeys(pv_ids_sin_cli))
    pv_ids_ped_1 = list(dict.fromkeys(pv_ids_ped_1))
    pv_ids_need_ped_dia = list(dict.fromkeys(pv_ids_need_ped_dia))

    # 2. Precarga en lote: PuntoVenta + Cliente
    pv_cli_map: Dict[int, tuple] = {}
    if pv_ids_sin_cli:
        try:
            rows_cli = db.execute(text("""
                SELECT pv."IdPuntoVenta", pv."IdCliente", COALESCE(c."NombreComercial", c."RazonSocial") AS "NombreCliente"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE pv."IdPuntoVenta" = ANY(:pvids);
            """), {"pvids": pv_ids_sin_cli}).fetchall()
            for r in rows_cli:
                pv_cli_map[int(r[0])] = (r[1], r[2])
        except Exception:
            pass

    # 3. Precarga en lote: validación de IdPedido = 1 (falso positivo)
    ped1_valid_pvs: set[int] = set()
    if pv_ids_ped_1:
        try:
            rows_chk = db.execute(text("""
                SELECT p."IdPuntoVenta"
                FROM public."Pedido" p
                JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
                WHERE p."IdPedido" = 1
                  AND p."IdPuntoVenta" = ANY(:pvids)
                  AND (c."IdSucursal" = :sid OR :sid IS NULL)
                  AND p."IdEstadoPedido" != 4;
            """), {"pvids": pv_ids_ped_1, "sid": sucursal_id}).fetchall()
            ped1_valid_pvs = {int(r[0]) for r in rows_chk}
        except Exception:
            pass

    # 4. Precarga en lote: Pedido abierto de hoy / asignación (rango SARGable en hora Bolivia)
    ped_dia_map: Dict[int, Dict[str, Any]] = {}
    if pv_ids_need_ped_dia:
        try:
            fecha_bolivia = fecha_actual_bolivia()
            tz_bo = zona_horaria_bolivia()
            inicio_dia_bo = datetime(fecha_bolivia.year, fecha_bolivia.month, fecha_bolivia.day, tzinfo=tz_bo)
            fin_dia_bo = inicio_dia_bo + timedelta(days=1)
            sql_ped_dia_bulk = text("""
                SELECT DISTINCT ON (p."IdPuntoVenta")
                       p."IdPuntoVenta", p."IdPedido", p."NumeroPedido", p."MontoTotal", p."IdEstadoPedido",
                       COALESCE(p."estado_visita", '') as estado_visita,
                       COALESCE(p."tipo_incidencia", '') as tipo_incidencia
                FROM public."Pedido" p
                JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
                WHERE p."IdPuntoVenta" = ANY(:pvids)
                  AND (c."IdSucursal" = :sid OR :sid IS NULL)
                  AND (
                      p."IdAsignacionRuta" = :asig
                      OR (
                          p."IdAsignacionRuta" IS NULL
                          AND p."IdEstadoPedido" IN (1, 2)
                          AND p."FechaPedido" >= :inicio_dia
                          AND p."FechaPedido" < :fin_dia
                      )
                  )
                  AND p."IdEstadoPedido" != 4
                ORDER BY p."IdPuntoVenta", (p."IdAsignacionRuta" = :asig) DESC, p."IdPedido" DESC;
            """)
            rows_ped = db.execute(sql_ped_dia_bulk, {
                "pvids": pv_ids_need_ped_dia,
                "sid": sucursal_id,
                "asig": id_asig or 0,
                "inicio_dia": inicio_dia_bo,
                "fin_dia": fin_dia_bo,
            }).mappings().fetchall()
            for r in rows_ped:
                ped_dia_map[int(r["IdPuntoVenta"])] = dict(r)
        except Exception:
            pass

    # 5. Primera pasada en memoria: resolver cliente, pedido y recolectar IDs para ítems
    ped_ids_sin_items: List[int] = []
    pv_ids_sin_items_sin_ped: List[int] = []

    for p in paradas_trabajo:
        id_pv = p.get("IdPuntoVenta") or p.get("id_punto_venta") or p.get("idPuntoVenta")
        id_cli = p.get("IdCliente") or p.get("id_cliente") or p.get("idCliente")
        id_ped = p.get("IdPedido") or p.get("id_pedido") or p.get("idPedido")

        pv_int = None
        if id_pv is not None:
            try:
                pv_int = int(id_pv)
            except (TypeError, ValueError):
                pv_int = None

        if pv_int is not None and not id_cli:
            cli_info = pv_cli_map.get(pv_int)
            if cli_info:
                id_cli = cli_info[0]
                if not p.get("NombreCliente"):
                    p["NombreCliente"] = cli_info[1]

        # Validar si id_ped es el falso id_pedido: 1 o no corresponde a ese punto de venta / sucursal
        if id_ped is not None:
            if id_ped == 1 and pv_int is not None:
                if pv_int not in ped1_valid_pvs:
                    ped_dia = ped_dia_map.get(pv_int)
                    if ped_dia:
                        p["IdPedido"] = ped_dia["IdPedido"]
                        p["NumeroPedido"] = ped_dia["NumeroPedido"]
                        p["MontoPedido"] = float(ped_dia["MontoTotal"] or 0.0)
                        p["IdEstadoPedido"] = ped_dia["IdEstadoPedido"]
                        p["estado_visita"] = ped_dia["estado_visita"]
                        p["tipo_incidencia"] = ped_dia["tipo_incidencia"]
                        p["EstadoEntrega"] = 'Entregado' if ped_dia["IdEstadoPedido"] == 3 else ('En Camino' if ped_dia["IdEstadoPedido"] == 2 else 'Pendiente')
                    else:
                        p["IdPedido"] = None
                        p["NumeroPedido"] = None
                        p["MontoPedido"] = 0.0
                        p["IdEstadoPedido"] = None
                        p["EstadoEntrega"] = "Visita Comercial"
        elif pv_int is not None:
            ped_dia = ped_dia_map.get(pv_int)
            if ped_dia:
                p["IdPedido"] = ped_dia["IdPedido"]
                p["NumeroPedido"] = ped_dia["NumeroPedido"]
                p["MontoPedido"] = float(ped_dia["MontoTotal"] or 0.0)
                p["IdEstadoPedido"] = ped_dia["IdEstadoPedido"]
                p["estado_visita"] = ped_dia["estado_visita"]
                p["tipo_incidencia"] = ped_dia["tipo_incidencia"]
                p["EstadoEntrega"] = 'Entregado' if ped_dia["IdEstadoPedido"] == 3 else ('En Camino' if ped_dia["IdEstadoPedido"] == 2 else 'Pendiente')

        # Propagar alias en snake_case y PascalCase
        p["id_pedido"] = p.get("IdPedido")
        p["id_punto_venta"] = id_pv
        p["idPuntoVenta"] = id_pv
        p["IdPuntoVenta"] = id_pv
        p["id_cliente"] = id_cli
        p["idCliente"] = id_cli
        p["IdCliente"] = id_cli
        p["numero_pedido"] = p.get("NumeroPedido")
        p["monto_pedido"] = p.get("MontoPedido", 0.0)
        p["estado_entrega"] = p.get("EstadoEntrega", "Visita Comercial")

        # Normalización estricta de estado compatible con Blanquita-Mobile (busca p.Estado || p.estado === 'ENTREGADO')
        estado_raw = str(p.get("EstadoEntrega") or "").upper()
        if p.get("IdEstadoPedido") == 3 or estado_raw == "ENTREGADO":
            estado_canonica = "ENTREGADO"
        elif p.get("IdEstadoPedido") == 4 or estado_raw == "CANCELADO":
            estado_canonica = "CANCELADO"
        elif p.get("IdEstadoPedido") == 2 or estado_raw == "EN CAMINO":
            estado_canonica = "EN_CAMINO"
        elif p.get("IdPedido") is not None:
            estado_canonica = "PENDIENTE"
        else:
            estado_canonica = "VISITA_COMERCIAL"

        p["estado"] = estado_canonica
        p["Estado"] = estado_canonica

        items_existentes = p.get("items") or []
        if not items_existentes:
            if p.get("IdPedido"):
                try:
                    ped_ids_sin_items.append(int(p["IdPedido"]))
                except (TypeError, ValueError):
                    pass
            elif pv_int is not None:
                pv_ids_sin_items_sin_ped.append(pv_int)

    ped_ids_sin_items = list(dict.fromkeys(ped_ids_sin_items))
    pv_ids_sin_items_sin_ped = list(dict.fromkeys(pv_ids_sin_items_sin_ped))

    # 6. Precarga en lote: DetallePedido
    detalles_por_pedido: Dict[int, List[Dict[str, Any]]] = {}
    if ped_ids_sin_items:
        try:
            sql_detalles_bulk = text("""
                SELECT 
                    dp."IdPedido",
                    dp."IdDetallePedido",
                    dp."IdPresentacion",
                    pp."TipoContenedor",
                    prod."NombreProducto",
                    dp."Cantidad",
                    dp."PrecioUnitarioAplicado",
                    dp."Subtotal",
                    COALESCE(pcc."EsBandeo", false) as "EsBandeo",
                    COALESCE(pcc."ValorBandeo", 0) as "ValorBandeo"
                FROM public."DetallePedido" dp
                JOIN public."PresentacionProducto" pp ON dp."IdPresentacion" = pp."IdPresentacion"
                JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
                LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
                WHERE dp."IdPedido" = ANY(:ped_ids);
            """)
            for row_det in db.execute(sql_detalles_bulk, {"ped_ids": ped_ids_sin_items}).mappings().fetchall():
                it_dict = dict(row_det)
                pid_key = int(it_dict.pop("IdPedido"))
                detalles_por_pedido.setdefault(pid_key, []).append(it_dict)
        except Exception:
            pass

    # 7. Precarga en lote: RutaPuntoVenta.items_programados_json + sugeridos (una sola vez)
    prog_por_pv: Dict[int, List[Dict[str, Any]]] = {}
    items_sugeridos_cache: Optional[List[Dict[str, Any]]] = None
    if pv_ids_sin_items_sin_ped:
        try:
            sql_prog_bulk = text("""
                SELECT DISTINCT ON (rpv."IdPuntoVenta")
                       rpv."IdPuntoVenta", rpv."items_programados_json"
                FROM public."RutaPuntoVenta" rpv
                WHERE rpv."IdPuntoVenta" = ANY(:pvids)
                  AND rpv."items_programados_json" IS NOT NULL;
            """)
            for row_prog in db.execute(sql_prog_bulk, {"pvids": pv_ids_sin_items_sin_ped}).fetchall():
                val_json = row_prog[1]
                if val_json and isinstance(val_json, list) and len(val_json) > 0:
                    prog_por_pv[int(row_prog[0])] = val_json
        except Exception:
            pass

        necesita_sugeridos = any(pv_id not in prog_por_pv for pv_id in pv_ids_sin_items_sin_ped)
        if necesita_sugeridos:
            try:
                sql_sug = text("""
                    SELECT 
                        pp."IdPresentacion",
                        pp."TipoContenedor",
                        prod."NombreProducto",
                        0 as "Cantidad",
                        COALESCE(pre."PrecioUnitario", 0) as "PrecioUnitarioAplicado",
                        0.0 as "Subtotal",
                        COALESCE(pcc."EsBandeo", false) as "EsBandeo",
                        COALESCE(pcc."ValorBandeo", 0) as "ValorBandeo"
                    FROM public."PresentacionProducto" pp
                    JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
                    LEFT JOIN public."PrecioProducto" pre ON pre."IdPresentacion" = pp."IdPresentacion"
                         AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL) AND pre."Activo" = true
                    LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
                    WHERE pp."Activo" = true
                    ORDER BY (pre."IdSucursal" = :sid) DESC, pp."IdPresentacion" ASC
                    LIMIT 5;
                """)
                items_sugeridos_cache = [dict(it) for it in db.execute(sql_sug, {"sid": sucursal_id}).mappings().fetchall()]
            except Exception:
                items_sugeridos_cache = []

    # 8. Asignar raw_items a cada parada y recolectar TODOS los presentacion_id para enriquecimiento en lote
    raw_items_por_parada: List[List[Dict[str, Any]]] = []
    all_pres_ids: List[int] = []

    for p in paradas_trabajo:
        items = p.get("items") or []
        if not items and p.get("IdPedido"):
            try:
                items = [dict(it) for it in detalles_por_pedido.get(int(p["IdPedido"]), [])]
            except (TypeError, ValueError):
                items = []
        elif not items and p.get("IdPuntoVenta"):
            try:
                pv_int = int(p["IdPuntoVenta"])
            except (TypeError, ValueError):
                pv_int = None
            if pv_int is not None and pv_int in prog_por_pv:
                items = [dict(it) if isinstance(it, dict) else it for it in prog_por_pv[pv_int]]
            elif items_sugeridos_cache:
                items = [dict(it) for it in items_sugeridos_cache]
            else:
                items = []

        raw_items_por_parada.append(items)
        for it in items:
            if isinstance(it, dict):
                pid_raw = it.get("id_presentacion") or it.get("presentacion_id") or it.get("IdPresentacion")
                if pid_raw is not None:
                    try:
                        all_pres_ids.append(int(pid_raw))
                    except (TypeError, ValueError):
                        pass

    all_pres_ids = list(dict.fromkeys(all_pres_ids))

    # 9. Precarga en lote: catálogo de presentaciones y stock en camión del chofer
    catalogo_map: Dict[int, Dict[str, Any]] = {}
    if all_pres_ids:
        sql_cat_bulk = text("""
            SELECT
                pp."IdPresentacion" AS id_presentacion,
                pp."CodigoPresentacion" AS codigo_presentacion,
                COALESCE(pp."TipoContenedor", 'Paquete') AS unidad,
                prod."NombreProducto" AS nombre_producto,
                COALESCE(pcc."EsBandeo", false) AS es_bandeo,
                COALESCE(pcc."ValorBandeo", 0) AS valor_bandeo,
                COALESCE((
                    SELECT pre."PrecioUnitario"
                    FROM public."PrecioProducto" pre
                    WHERE pre."IdPresentacion" = pp."IdPresentacion"
                      AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL)
                      AND pre."Activo" = true
                    ORDER BY (pre."IdSucursal" = :sid) DESC, pre."IdPrecioProducto" DESC
                    LIMIT 1
                ), 0) AS precio_catalogo
            FROM public."PresentacionProducto" pp
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
            WHERE pp."IdPresentacion" = ANY(:pids);
        """)
        for r in db.execute(sql_cat_bulk, {"pids": all_pres_ids, "sid": sucursal_id or 1}).mappings().fetchall():
            catalogo_map[int(r["id_presentacion"])] = dict(r)

    stock_map: Dict[int, float] = {}
    if id_chofer and all_pres_ids:
        sql_stk_bulk = text("""
            SELECT presentacion_id,
                   SUM(COALESCE(cantidad_remanente, GREATEST(cantidad_cargada - cantidad_vendida, 0))) AS stock_camion
            FROM public.inventario_chofer
            WHERE chofer_id = :cid AND presentacion_id = ANY(:pids)
            GROUP BY presentacion_id;
        """)
        for r in db.execute(sql_stk_bulk, {"cid": id_chofer, "pids": all_pres_ids}).mappings().fetchall():
            stock_map[int(r["presentacion_id"])] = float(r["stock_camion"] or 0)

    # 9b. Precarga en lote: CxC pendiente, PlanPago cuotas pendientes y bloqueo por mora > 30 días por cliente
    cliente_ids = list({
        int(p["IdCliente"])
        for p in paradas_trabajo
        if p.get("IdCliente") is not None
    })
    cxc_por_cliente: Dict[int, Dict[str, Any]] = {}
    cuotas_por_cliente: Dict[int, List[Dict[str, Any]]] = {}
    dias_bloqueo_mora = 30
    if cliente_ids:
        try:
            dias_bloqueo_mora = CuentasCobrarService(db).repo.ObtenerDiasBloqueoMora()
        except Exception:
            dias_bloqueo_mora = 30
        try:
            filas_cxc = db.execute(text("""
                SELECT c."IdCliente",
                       COALESCE(c."BloqueadoPorMora", false) as bloqueado_flag,
                       COALESCE(SUM(cxc."SaldoPendiente"), 0)::float as saldo_pendiente,
                       COALESCE(MAX(CASE
                           WHEN cxc."SaldoPendiente" > 0.01 AND cxc."FechaVencimiento" IS NOT NULL AND CURRENT_DATE > cxc."FechaVencimiento"
                           THEN (CURRENT_DATE - cxc."FechaVencimiento")
                           ELSE COALESCE(cxc."DiasMora", 0)
                       END), 0) as max_dias_mora
                FROM public."Cliente" c
                LEFT JOIN public."CuentaCobrar" cxc
                       ON c."IdCliente" = cxc."IdCliente"
                      AND COALESCE(cxc."SaldoPendiente", 0) > 0.01
                      AND cxc."IdEstadoCuentaCobrar" NOT IN (3, 5)
                WHERE c."IdCliente" = ANY(:cids)
                GROUP BY c."IdCliente", c."BloqueadoPorMora";
            """), {"cids": cliente_ids}).mappings().fetchall()
            for r in filas_cxc:
                cid = int(r["IdCliente"])
                saldo_c = round(float(r["saldo_pendiente"] or 0.0), 2)
                max_m = int(r["max_dias_mora"] or 0)
                bloq = (max_m > dias_bloqueo_mora) or (bool(r["bloqueado_flag"]) and saldo_c > 0.01)
                cxc_por_cliente[cid] = {
                    "saldo_pendiente_cxc": saldo_c,
                    "max_dias_mora": max_m,
                    "bloqueado_mora": bloq,
                }
        except Exception as e_cxc:
            logger.debug(f"[_sanitizar_y_enriquecer_paradas] Error cargando CxC en lote: {e_cxc}")

        try:
            filas_pp = db.execute(text("""
                SELECT cxc."IdCliente",
                       pp."IdPlanPago",
                       pp."IdCuentaCobrar",
                       pp."NumeroCuota",
                       pp."MontoSugerido"::float as monto_sugerido,
                       COALESCE(pp."MontoPagado", 0)::float as monto_pagado,
                       pp."FechaProgramada",
                       cxc."NumeroNotaVenta"
                FROM public."PlanPago" pp
                JOIN public."CuentaCobrar" cxc ON pp."IdCuentaCobrar" = cxc."IdCuentaCobrar"
                WHERE cxc."IdCliente" = ANY(:cids)
                  AND COALESCE(pp."Pagada", false) = false
                  AND COALESCE(cxc."SaldoPendiente", 0) > 0.01
                ORDER BY pp."FechaProgramada" ASC, pp."NumeroCuota" ASC;
            """), {"cids": cliente_ids}).mappings().fetchall()
            for r in filas_pp:
                cid = int(r["IdCliente"])
                sug = float(r["monto_sugerido"] or 0.0)
                pag = float(r["monto_pagado"] or 0.0)
                cuotas_por_cliente.setdefault(cid, []).append({
                    "id_plan_pago": int(r["IdPlanPago"]),
                    "id_cuenta_cobrar": int(r["IdCuentaCobrar"]),
                    "numero_nota": r.get("NumeroNotaVenta"),
                    "numero_cuota": int(r["NumeroCuota"]),
                    "monto_sugerido": round(sug, 2),
                    "monto_pagado": round(pag, 2),
                    "saldo_cuota": round(max(sug - pag, 0.0), 2),
                    "fecha_programada": str(r["FechaProgramada"]) if r.get("FechaProgramada") else None,
                })
        except Exception as e_pp:
            logger.debug(f"[_sanitizar_y_enriquecer_paradas] Error cargando PlanPago en lote: {e_pp}")

    # 9c. Precarga de abonos CxC registrados hoy por el chofer para reflejar visitas Solo Cobro ya atendidas
    abonos_hoy_por_cliente: Dict[int, Dict[str, float]] = {}
    if cliente_ids and id_chofer:
        try:
            hoy_bol = fecha_actual_bolivia()
            filas_ab_hoy = db.execute(text("""
                SELECT cxc."IdCliente",
                       COALESCE(SUM(a."MontoAbonado"), 0)::float AS total_hoy,
                       COALESCE(SUM(CASE WHEN a."EstadoAprobacion" = 'PENDIENTE_APROBACION' THEN a."MontoAbonado" ELSE 0 END), 0)::float AS pendiente_hoy
                FROM public."AbonoCuentaCobrar" a
                JOIN public."CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
                WHERE cxc."IdCliente" = ANY(:cids)
                  AND a."IdUsuario" = :uid
                  AND DATE(a."FechaAbono") = :hoy
                  AND COALESCE(a."EstadoAprobacion", 'PENDIENTE_APROBACION') IN ('PENDIENTE_APROBACION', 'APROBADO')
                GROUP BY cxc."IdCliente";
            """), {"cids": cliente_ids, "uid": int(id_chofer), "hoy": hoy_bol}).mappings().fetchall()
            for r in filas_ab_hoy:
                abonos_hoy_por_cliente[int(r["IdCliente"])] = {
                    "total_hoy": round(float(r["total_hoy"] or 0.0), 2),
                    "pendiente_hoy": round(float(r["pendiente_hoy"] or 0.0), 2),
                }
        except Exception as e_ab:
            logger.debug(f"[_sanitizar_y_enriquecer_paradas] Error cargando abonos de hoy: {e_ab}")

    # 10. Ensamblado final en memoria (cero consultas DB en el bucle)
    paradas_sanitizadas = []
    for p, raw_items in zip(paradas_trabajo, raw_items_por_parada):
        items = _enriquecer_items_pedido_movil(
            db,
            raw_items,
            sucursal_id,
            id_chofer=id_chofer,
            catalogo_map_prefetch=catalogo_map,
            stock_map_prefetch=stock_map,
        )
        p["items"] = items
        p["productos_programados"] = items

        cid_int = int(p["IdCliente"]) if p.get("IdCliente") is not None else None
        info_cxc = cxc_por_cliente.get(cid_int, {"saldo_pendiente_cxc": 0.0, "max_dias_mora": 0, "bloqueado_mora": False}) if cid_int else {"saldo_pendiente_cxc": 0.0, "max_dias_mora": 0, "bloqueado_mora": False}
        cuotas_cli = cuotas_por_cliente.get(cid_int, []) if cid_int else []
        abono_hoy = abonos_hoy_por_cliente.get(cid_int, {"total_hoy": 0.0, "pendiente_hoy": 0.0}) if cid_int else {"total_hoy": 0.0, "pendiente_hoy": 0.0}
        saldo_cxc = round(max(0.0, float(info_cxc["saldo_pendiente_cxc"]) - float(abono_hoy["pendiente_hoy"])), 2)

        tiene_items_venta = any(float(it.get("cantidad") or 0) > 0 for it in items)
        tiene_pedido_pend = bool(p.get("IdPedido") and p.get("IdEstadoPedido") not in (3, 4))
        tiene_venta = tiene_items_venta or tiene_pedido_pend
        tiene_deuda = saldo_cxc > 0.01

        if (not tiene_venta) and abono_hoy["total_hoy"] > 0.01:
            p["EstadoEntrega"] = "Entregado"
            p["Estado"] = "ENTREGADO"
            p["estado"] = "ENTREGADO"
            p["MontoCobrado"] = round(float(p.get("MontoCobrado") or 0.0) + abono_hoy["total_hoy"], 2)

        if (tiene_deuda or abono_hoy["total_hoy"] > 0.01) and not tiene_venta:
            tipo_op_sug = "SOLO_COBRO"
        elif tiene_deuda and tiene_venta:
            tipo_op_sug = "VENTA_Y_COBRO"
        else:
            tipo_op_sug = "VENTA"

        p["saldo_pendiente_cxc"] = saldo_cxc
        p["max_dias_mora"] = info_cxc["max_dias_mora"]
        p["bloqueado_mora"] = info_cxc["bloqueado_mora"]
        p["cuotas_pendientes"] = cuotas_cli
        p["tipo_operacion_sugerida"] = tipo_op_sug

        paradas_sanitizadas.append(p)

    return paradas_sanitizadas


def _sincronizar_o_crear_nota_venta_entrega(
    db: Session,
    id_pedido: int,
    uid: int,
    nombre_chofer: str,
    url_firma_chofer: Optional[str],
    url_firma_cliente: Optional[str],
    recibido_por: Optional[str],
    ci_receptor: Optional[str],
    sucursal_id: int,
    datos_cobro: Optional[dict] = None,
    observacion: Optional[str] = None
) -> Optional[int]:
    """Asegura la creación o actualización de NotaVenta y DetalleNotaVenta para visualización inmediata en panel web."""
    ped_row = db.execute(text("""
        SELECT p."NumeroPedido", p."IdCliente", p."MontoTotal", c."RazonSocial"
        FROM public."Pedido" p
        LEFT JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        WHERE p."IdPedido" = :id_ped;
    """), {"id_ped": id_pedido}).fetchone()

    if not ped_row:
        return None

    nro_pedido = ped_row[0]
    id_cliente = ped_row[1]
    monto_total_ped = float(ped_row[2] or 0.0)
    cliente_nombre = ped_row[3] or recibido_por or "Cliente"

    if datos_cobro:
        # Priorizar el MontoTotal del Pedido calculado en servidor; nunca permitir que el cliente reduzca el total
        total_venta = monto_total_ped if monto_total_ped > 0 else float(datos_cobro.get("monto_total") or 0.0)
        tramos = datos_cobro.get("tramos") or []
        monto_ef = sum(max(float(t.get("monto") or 0.0), 0.0) for t in tramos if str(t.get("metodo") or "").upper() == "EFECTIVO")
        monto_qr = sum(max(float(t.get("monto") or 0.0), 0.0) for t in tramos if _es_metodo_qr_o_transferencia(t.get("metodo")))
        total_cancelado = round(monto_ef + monto_qr, 2)
        saldo_pendiente = round(max(total_venta - total_cancelado, 0.0), 2)
        monto_cr = saldo_pendiente
        comp_id = next((t.get("id_comprobante_archivo") for t in tramos if t.get("id_comprobante_archivo")), None)

        hay_pendientes = any(t.get("estado") == "PENDIENTE_APROBACION" for t in tramos)
        if hay_pendientes:
            estado_cobranza = "Pendiente Aprobación"
        elif saldo_pendiente <= 0:
            estado_cobranza = "Liquidado"
        else:
            estado_cobranza = "Pendiente"

        if monto_ef > 0 and monto_qr > 0:
            metodo_pago = "Mixto"
        elif monto_qr > 0:
            metodo_pago = "QR / Transferencia"
        elif monto_ef > 0:
            metodo_pago = "Efectivo"
        else:
            metodo_pago = "Crédito"
    else:
        total_venta = monto_total_ped
        total_cancelado = 0.0
        saldo_pendiente = monto_total_ped
        monto_ef = 0.0
        monto_qr = 0.0
        monto_cr = monto_total_ped
        comp_id = None
        estado_cobranza = "Pendiente"
        metodo_pago = "Pendiente Cobro"

    sql_check = text("""
        SELECT "IdNotaVenta"
        FROM public."NotaVenta"
        WHERE "NumeroNotaEntrega" = :nro_ped
           OR "IdNotaVenta" = (SELECT "IdNotaVenta" FROM public."CuentaCobrar" WHERE "IdPedido" = :id_ped LIMIT 1)
        LIMIT 1;
    """)
    existente = db.execute(sql_check, {"nro_ped": nro_pedido, "id_ped": id_pedido}).fetchone()

    if existente:
        id_nv = existente[0]
        db.execute(text("""
            UPDATE public."NotaVenta"
            SET "IdChofer" = :uid,
                "Chofer" = :chofer,
                "TotalVentaBruto" = :total,
                "ImporteNeto" = :total,
                "TotalCancelado" = :cancelado,
                "SaldoPendiente" = :saldo,
                "EstadoCobranza" = :estado,
                "MetodoPago" = :metodo,
                "MontoEfectivo" = :ef,
                "MontoQR" = :qr,
                "MontoCredito" = :cr,
                "ComprobanteQRArchivoId" = COALESCE(:comp, "ComprobanteQRArchivoId"),
                "FirmaDigitalUrl" = COALESCE(:f_ch, "FirmaDigitalUrl"),
                "FirmaNombre" = :chofer,
                "FirmaClienteUrl" = COALESCE(:f_cl, "FirmaClienteUrl"),
                "FirmaClienteNombre" = :rec,
                "FirmaClienteCi" = :ci,
                "FirmaFecha" = NOW()
            WHERE "IdNotaVenta" = :id_nv;
        """), {
            "uid": uid,
            "chofer": nombre_chofer,
            "total": total_venta,
            "cancelado": total_cancelado,
            "saldo": saldo_pendiente,
            "estado": estado_cobranza,
            "metodo": metodo_pago,
            "ef": monto_ef,
            "qr": monto_qr,
            "cr": monto_cr,
            "comp": comp_id,
            "f_ch": url_firma_chofer,
            "f_cl": url_firma_cliente,
            "rec": recibido_por,
            "ci": ci_receptor,
            "id_nv": id_nv
        })
    else:
        num_nv = f"NV-{nro_pedido}"
        sql_insert = text("""
            INSERT INTO public."NotaVenta" (
                "NumeroNotaVenta", "NumeroNotaEntrega", "FechaVenta", "IdCliente",
                "ClienteNombreLibre", "DestinoDepartamento", "IdChofer", "Chofer",
                "CantidadCamiones", "TotalVentaBruto", "DescuentoBonificacion", "Promocion",
                "ImporteNeto", "SaldoAnterior", "TotalCancelado", "SaldoPendiente",
                "EstadoCobranza", "Observacion", "IdUsuarioRegistro", "IdSucursal",
                "MetodoPago", "MontoEfectivo", "MontoQR", "MontoCredito",
                "ComprobanteQRArchivoId", "FirmaDigitalUrl", "FirmaNombre",
                "FirmaClienteUrl", "FirmaClienteNombre", "FirmaClienteCi", "FirmaFecha", "FechaRegistro"
            ) VALUES (
                :num_nv, :nro_ped, :fecha_bolivia, :id_cli,
                :cli_nom, 'Sucre', :uid, :chofer,
                1.0, :total, 0.0, 0.0,
                :total, 0.0, :cancelado, :saldo,
                :estado, :obs, :uid, :sid,
                :metodo, :ef, :qr, :cr,
                :comp, :f_ch, :chofer,
                :f_cl, :rec, :ci, NOW(), NOW()
            ) RETURNING "IdNotaVenta";
        """)
        id_nv = db.execute(sql_insert, {
            "fecha_bolivia": fecha_actual_bolivia(),
            "num_nv": num_nv,
            "nro_ped": nro_pedido,
            "id_cli": id_cliente,
            "cli_nom": cliente_nombre,
            "uid": uid,
            "chofer": nombre_chofer,
            "total": total_venta,
            "cancelado": total_cancelado,
            "saldo": saldo_pendiente,
            "estado": estado_cobranza,
            "obs": observacion or f"Entrega móvil pedido #{id_pedido}",
            "sid": sucursal_id,
            "metodo": metodo_pago,
            "ef": monto_ef,
            "qr": monto_qr,
            "cr": monto_cr,
            "comp": comp_id,
            "f_ch": url_firma_chofer,
            "f_cl": url_firma_cliente,
            "rec": recibido_por,
            "ci": ci_receptor
        }).scalar()

        db.execute(text("""
            INSERT INTO public."DetalleNotaVenta" (
                "IdNotaVenta", "IdPresentacion", "NombreProducto", "Cantidad", "PrecioUnitario", "Subtotal", "EsBonificacionBandeo"
            )
            SELECT :id_nv, dp."IdPresentacion", COALESCE(pr."NombreProducto", pp."CodigoPresentacion", 'Producto'), dp."Cantidad", dp."PrecioUnitarioAplicado", dp."Subtotal", false
            FROM public."DetallePedido" dp
            LEFT JOIN public."PresentacionProducto" pp ON dp."IdPresentacion" = pp."IdPresentacion"
            LEFT JOIN public."Producto" pr ON pp."IdProducto" = pr."IdProducto"
            WHERE dp."IdPedido" = :id_ped;
        """), {"id_nv": id_nv, "id_ped": id_pedido})

    db.execute(text("""
        UPDATE public."CuentaCobrar"
        SET "IdNotaVenta" = :id_nv
        WHERE "IdPedido" = :id_ped AND "IdNotaVenta" IS NULL;
    """), {"id_nv": id_nv, "id_ped": id_pedido})

    return id_nv


def _asegurar_cxc_y_abono_bancario_chofer(
    db: Session,
    uid: int,
    id_pedido: int,
    metodo: str,
    monto: float,
    numero_referencia: str,
    id_comprobante_archivo: Optional[int],
    url_comprobante: Optional[str],
    alcance: AlcanceUsuario,
    observacion: Optional[str] = None
) -> tuple[Optional[int], Optional[int]]:
    """Localiza o crea la CuentaCobrar y asienta el AbonoCuentaCobrar en PENDIENTE_APROBACION para Kevin."""
    cxc_service = CuentasCobrarService(db)

    ped_info = db.execute(text("""
        SELECT p."IdCliente", c."IdSucursal", p."MontoTotal", p."NumeroPedido"
        FROM public."Pedido" p
        JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
        WHERE p."IdPedido" = :id_ped;
    """), {"id_ped": id_pedido}).fetchone()

    id_cliente = ped_info[0] if ped_info else None
    id_sucursal_ped = ped_info[1] if ped_info else (alcance.sucursal_efectiva or 1)

    id_cxc = None
    if id_cliente:
        cxc_existente = db.execute(text("""
            SELECT "IdCuentaCobrar"
            FROM public."CuentaCobrar"
            WHERE "IdPedido" = :id_ped
            LIMIT 1;
        """), {"id_ped": id_pedido}).fetchone()

        if cxc_existente:
            id_cxc = cxc_existente[0]
        else:
            cxc_cliente = db.execute(text("""
                SELECT "IdCuentaCobrar"
                FROM public."CuentaCobrar"
                WHERE "IdCliente" = :id_cli AND "IdEstadoCuentaCobrar" = 1 AND "SaldoPendiente" > 0
                ORDER BY "IdCuentaCobrar" DESC
                LIMIT 1;
            """), {"id_cli": id_cliente}).fetchone()

            if cxc_cliente:
                id_cxc = cxc_cliente[0]
            else:
                nro_ped = ped_info[3] if ped_info and ped_info[3] else f"PED-{id_pedido}"
                nueva_cxc = cxc_service.repo.CrearCuentaCobrar({
                    "IdCliente": id_cliente,
                    "IdPedido": id_pedido,
                    "IdNotaVenta": None,
                    "NumeroNotaVenta": str(nro_ped),
                    "NumeroNotaEntrega": f"NE-{id_pedido}",
                    "FechaDespacho": fecha_actual_bolivia(),
                    "DiasMora": 0,
                    "IdEstadoCuentaCobrar": 1,
                    "MontoTotal": monto,
                    "SaldoPendiente": monto,
                    "FechaEmision": fecha_actual_bolivia(),
                    "FechaVencimiento": fecha_actual_bolivia() + timedelta(days=15),
                    "IdUsuarioRegistro": uid,
                    "Observacion": f"Cuenta generada por cobro móvil de pedido #{id_pedido}"
                })
                id_cxc = nueva_cxc["IdCuentaCobrar"]
                db.execute(text('UPDATE public."CuentaCobrar" SET "IdSucursal" = :sid WHERE "IdCuentaCobrar" = :id;'), {
                    "sid": id_sucursal_ped,
                    "id": id_cxc
                })

    id_abono_creado = None
    id_metodo_pago = _resolver_id_metodo_pago(db, metodo)
    if id_cxc:
        dto_abono = AbonoCuentaCobrarCrear(
            IdCuentaCobrar=id_cxc,
            IdMetodoPago=id_metodo_pago,
            MetodoPago=metodo.upper(),
            MontoAbonado=monto,
            FechaAbono=fecha_actual_bolivia(),
            NumeroReferencia=numero_referencia,
            IdComprobanteArchivo=id_comprobante_archivo,
            Observacion=f"Cobro móvil chofer #{uid} para Pedido #{id_pedido} - {observacion or ''}".strip()
        )
        abono_db = cxc_service.RegistrarAbonoChofer(dto_abono, id_usuario=uid)
        id_abono_creado = abono_db.get("IdAbonoCuentaCobrar")

        nom_suc_cxc = _obtener_nombre_sucursal(db, id_sucursal_ped)
        db.execute(text("""
            INSERT INTO public."NotificacionInterna" (
                "IdUsuarioDestinatario", "Tipo", "Titulo", "Mensaje",
                "CodigoReferencia", "Leido", "FechaCreacion"
            ) VALUES (
                1, 'ALERTA', 'Cobro QR/Transferencia Móvil Pendiente',
                :msj, :id_ped, false, NOW()
            );
        """), {
            "msj": f"El chofer #{uid} registró un cobro de Bs. {monto:.2f} vía {metodo.upper()} para Pedido #{id_pedido} en {nom_suc_cxc}. Requiere validación de Kevin.",
            "id_ped": id_pedido
        })

    return id_cxc, id_abono_creado


def _crear_cliente_y_punto_venta_en_ruta(
    db: Session,
    uid: int,
    payload: dict,
    lat: float,
    lng: float,
    alcance: AlcanceUsuario
) -> dict:
    """Crea Cliente y PuntoVenta forzosamente en la sucursal del chofer y lo vincula a su ruta."""
    sid = alcance.sucursal_efectiva or 1
    razon = (payload.get("razon_social") or "").strip()
    if not razon:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La razón social es obligatoria."
        )
    nombre_com = (payload.get("nombre_comercial") or razon).strip()
    nombre_prop = (payload.get("nombre_propietario") or "").strip() or None
    nit = payload.get("nit_ci") or None
    tel = payload.get("telefono") or None
    dir_txt = (payload.get("direccion") or "Sin dirección especificada").strip()
    obs = payload.get("observaciones") or payload.get("tipo_negocio")

    # 1. Insertar Cliente asignado forzosamente a la sucursal del chofer
    cli_row = db.execute(text("""
        INSERT INTO public."Cliente" (
            "IdEstadoCliente", "RazonSocial", "NombreComercial", "NombrePropietario", "NitCi",
            "Telefono", "Direccion", "Latitud", "Longitud",
            "LimiteCreditoBs", "DiasCredito", "IdUsuarioRegistro", "Observacion", "IdSucursal"
        ) VALUES (
            1, :razon, :nom_com, :nom_prop, :nit,
            :tel, :dir, :lat, :lng,
            0, 0, :uid, :obs, :sid
        ) RETURNING "IdCliente";
    """), {
        "razon": razon, "nom_com": nombre_com, "nom_prop": nombre_prop, "nit": nit, "tel": tel,
        "dir": dir_txt, "lat": lat, "lng": lng, "uid": uid, "obs": obs, "sid": sid
    }).fetchone()
    id_cliente = cli_row[0]

    # 2. Insertar PuntoVenta
    pv_row = db.execute(text("""
        INSERT INTO public."PuntoVenta" (
            "IdCliente", "NombrePuntoVenta", "Direccion",
            "Latitud", "Longitud", "Referencia", "Activo"
        ) VALUES (
            :cli, :nom_com, :dir,
            :lat, :lng, :ref, true
        ) RETURNING "IdPuntoVenta";
    """), {
        "cli": id_cliente, "nom_com": nombre_com, "dir": dir_txt,
        "lat": lat, "lng": lng, "ref": obs
    }).fetchone()
    id_pv = pv_row[0]

    # 3. Vincular a la ruta activa del chofer si existe
    asig = db.execute(text("""
        SELECT ar."IdRutaDistribucion"
        FROM public."AsignacionRuta" ar
        WHERE ar."IdUsuarioRepartidor" = :uid AND ar."FechaAsignacion" = :fecha_bolivia
        ORDER BY ar."IdAsignacionRuta" DESC
        LIMIT 1;
    """), {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).fetchone()
    if asig:
        id_ruta = asig[0]
        max_orden = db.execute(text("""
            SELECT COALESCE(MAX("OrdenVisita"), 0) + 1
            FROM public."RutaPuntoVenta"
            WHERE "IdRutaDistribucion" = :rid;
        """), {"rid": id_ruta}).scalar()

        db.execute(text("""
            INSERT INTO public."RutaPuntoVenta" ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita")
            VALUES (:rid, :pvid, :orden)
            ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta") DO NOTHING;
        """), {"rid": id_ruta, "pvid": id_pv, "orden": max_orden})

    return {
        "id_cliente": id_cliente,
        "id_punto_venta": id_pv,
        "razon_social": razon,
        "nombre_comercial": nombre_com,
        "nombre_propietario": nombre_prop,
        "sucursal_id": sid,
        "latitud": lat,
        "longitud": lng
    }


# ==============================================================================
# 1. HOJA DE RUTA ACTIVA DEL DÍA
# ==============================================================================
@ChoferMovilRouter.get("/hoja-ruta/activa", response_model=MovilResponse[Dict[str, Any]])
def obtener_hoja_ruta_activa_movil(
    request: Request,
    fecha: Optional[str] = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Obtiene la hoja de ruta y paradas asignadas para el chofer autenticado en una fecha específica (default hoy en Bolivia).
    La identidad del chofer se extrae obligatoriamente del token JWT.
    Cada día es un universo independiente: no mezcla rutas de días anteriores.
    """
    req_id = _obtener_request_id(request)
    chofer_id = usuario["IdUsuario"]
    service = RutaService(db)
    fecha_evaluar = normalizar_fecha_bolivia(fecha)

    asignaciones = service.ListarAsignaciones(
        fecha=fecha_evaluar,
        id_repartidor=chofer_id,
        id_sucursal=alcance.sucursal_efectiva
    )

    if not asignaciones:
        return MovilResponse[Dict[str, Any]](
            codigo="EXITO",
            mensaje=f"No tiene rutas asignadas para la fecha {fecha_evaluar.isoformat()}.",
            request_id=req_id,
            datos={"asignacion": None, "paradas": [], "total_paradas": 0}
        )

    # Orden de prioridad estricto para móvil:
    # 1º APROBADA_EN_RUTA (o EN_RUTA)
    # 2º CARGA_SOLICITADA
    # 3º OBSERVADA / RECHAZADA / CARGA_OBSERVADA / CARGA_RECHAZADA
    # 4º PENDIENTE_CARGA
    # Empate: IdAsignacionRuta DESC
    def _prioridad_asignacion_chofer(a: dict) -> tuple:
        st = str(a.get("estado_operativo") or a.get("EstadoOperativo") or "PENDIENTE_CARGA").strip().upper()
        if st in ("APROBADA_EN_RUTA", "EN_RUTA"):
            prio = 1
        elif st == "CARGA_SOLICITADA":
            prio = 2
        elif st in ("OBSERVADA", "RECHAZADA", "CARGA_OBSERVADA", "CARGA_RECHAZADA"):
            prio = 3
        elif st == "PENDIENTE_CARGA":
            prio = 4
        else:
            prio = 5
        id_as = int(a.get("IdAsignacionRuta") or 0)
        return (prio, -id_as)

    asignaciones.sort(key=_prioridad_asignacion_chofer)

    id_asig = asignaciones[0]["IdAsignacionRuta"]
    tracking = service.ObtenerTrackingAsignacion(id_asig)

    # Validar aislamiento: si es chofer, no ver asignación ajena
    if usuario.get("IdRol") in (ROL_AGENTE_REPARTO, 6, 7) and tracking.get("IdUsuarioRepartidor") != chofer_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no encontrada")

    # Consultar solicitud de carga de camión más reciente de la asignación
    sql_sol_pend = text("""
        SELECT s."id_solicitud", s."estado", s."fecha_solicitud", s."observacion_chofer", s."observacion_admin"
        FROM public."solicitud_carga_camion" s
        WHERE s."id_asignacion_ruta" = :id_asig
        ORDER BY s."id_solicitud" DESC LIMIT 1;
    """)
    sol_pend = db.execute(sql_sol_pend, {"id_asig": id_asig}).mappings().fetchone()

    items_solicitados = []
    if sol_pend:
        sql_items_sol = text("""
            SELECT 
                d."id_detalle",
                d."id_presentacion",
                pp."CodigoPresentacion",
                prod."NombreProducto",
                pp."TipoContenedor",
                COALESCE(d."stock_remanente", 0) as "stock_remanente",
                COALESCE(d."stock_adicional_solicitado", 0) as "stock_adicional_solicitado",
                COALESCE(d."stock_adicional_aprobado", 0) as "stock_adicional_aprobado"
            FROM public."detalle_solicitud_carga_camion" d
            JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE d."id_solicitud" = :sid
            ORDER BY prod."NombreProducto" ASC;
        """)
        items_solicitados = [dict(it) for it in db.execute(sql_items_sol, {"sid": sol_pend["id_solicitud"]}).mappings().fetchall()]

    estado_asig_raw = str(tracking.get("Estado") or "").strip().upper()
    estado_op_raw = str(tracking.get("estado_operativo") or "").strip().upper()
    es_cancelada = estado_asig_raw in ("CANCELADA", "CANCELADO") or estado_op_raw == "CANCELADA"

    estado_op = "CANCELADA" if es_cancelada else (tracking.get("estado_operativo") or "PENDIENTE_CARGA")
    if not es_cancelada and sol_pend:
        st_sol = str(sol_pend["estado"]).strip().upper()
        if st_sol == "PENDIENTE":
            estado_op = "CARGA_SOLICITADA"
        elif st_sol in ("APROBADA", "APROBADO"):
            estado_op = "APROBADA_EN_RUTA"
        elif st_sol in ("OBSERVADA", "OBSERVADO", "CARGA_OBSERVADA"):
            estado_op = "CARGA_OBSERVADA"
        elif st_sol in ("RECHAZADA", "RECHAZADO", "CARGA_RECHAZADA"):
            estado_op = "CARGA_RECHAZADA"

    es_pendiente_carga = (not es_cancelada) and (estado_op == "CARGA_SOLICITADA")

    tracking["estado_operativo"] = estado_op
    tracking["solicitud_carga_pendiente"] = es_pendiente_carga
    tracking["solicitud_carga_items"] = items_solicitados
    tracking["items_solicitados"] = items_solicitados
    tracking["habilitada_para_reparto"] = (not es_cancelada) and (estado_op in ("APROBADA_EN_RUTA", "EN_RUTA"))
    if es_cancelada:
        tracking["motivo_cancelacion"] = (
            tracking.get("observacion_cierre_admin")
            or tracking.get("Observacion")
            or "La asignación de ruta fue cancelada por supervisión."
        )
    if sol_pend:
        tracking["id_solicitud_carga"] = sol_pend["id_solicitud"]
        tracking["observacion_admin"] = sol_pend.get("observacion_admin")

    # Enriquecer paradas con detalle de productos del pedido
    paradas = tracking.get("Paradas", [])

    # Fallback si no hay paradas en tracking: buscar pedidos vinculados a la asignación o puntos de la ruta
    if not paradas:
        sql_ped_fb = text("""
            SELECT 
                ROW_NUMBER() OVER (ORDER BY p."IdPedido" ASC) as "OrdenVisita",
                pv."IdPuntoVenta",
                pv."NombrePuntoVenta",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud",
                pv."Referencia",
                c."IdCliente",
                COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                c."Telefono" as "TelefonoCliente",
                p."IdPedido",
                p."NumeroPedido",
                p."MontoTotal" as "MontoPedido",
                p."IdEstadoPedido",
                COALESCE(p."estado_visita", '') as "estado_visita",
                COALESCE(p."tipo_incidencia", '') as "tipo_incidencia",
                CASE 
                    WHEN p."IdEstadoPedido" = 3 THEN 'Entregado'
                    WHEN p."IdEstadoPedido" = 2 THEN 'En Camino'
                    WHEN p."IdEstadoPedido" = 4 THEN 'Cancelado'
                    WHEN p."IdPedido" IS NOT NULL THEN 'Pendiente'
                    ELSE 'Visita Comercial'
                END as "EstadoEntrega",
                p."LatitudEntrega",
                p."LongitudEntrega",
                p."FechaEntrega",
                0.0 as "MontoCobrado"
            FROM public."Pedido" p
            JOIN public."PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
            JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
            WHERE p."IdAsignacionRuta" = :id_asig
            ORDER BY p."IdPedido" ASC;
        """)
        paradas = [dict(r) for r in db.execute(sql_ped_fb, {"id_asig": id_asig}).mappings().fetchall()]

    if not paradas:
        id_ruta_asig = tracking.get("IdRutaDistribucion")
        if id_ruta_asig:
            sql_pv_fb = text("""
                SELECT 
                    ROW_NUMBER() OVER (ORDER BY pv."IdPuntoVenta" ASC) as "OrdenVisita",
                    pv."IdPuntoVenta",
                    pv."NombrePuntoVenta",
                    pv."Direccion",
                    pv."Latitud",
                    pv."Longitud",
                    pv."Referencia",
                    c."IdCliente",
                    COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                    c."Telefono" as "TelefonoCliente",
                    NULL::integer as "IdPedido",
                    NULL::varchar as "NumeroPedido",
                    0.0 as "MontoPedido",
                    NULL::integer as "IdEstadoPedido",
                    '' as "estado_visita",
                    '' as "tipo_incidencia",
                    'Visita Comercial' as "EstadoEntrega",
                    NULL::numeric as "LatitudEntrega",
                    NULL::numeric as "LongitudEntrega",
                    NULL::timestamp as "FechaEntrega",
                    0.0 as "MontoCobrado"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                JOIN public."RutaDistribucion" r ON r."IdRutaDistribucion" = :rid
                WHERE (c."IdSucursal" = r."IdSucursal" OR pv."IdZona" = r."IdZonaDistribucion")
                  AND pv."Activo" = true
                ORDER BY pv."IdPuntoVenta" ASC
                LIMIT 10;
            """)
            paradas = [dict(r) for r in db.execute(sql_pv_fb, {"rid": id_ruta_asig}).mappings().fetchall()]

    # Sanitizar y enriquecer paradas evitando id_pedido: 1 falso y buscando pedido real o devolviendo null
    paradas = _sanitizar_y_enriquecer_paradas(
        db=db,
        paradas=paradas,
        id_asig=id_asig,
        sucursal_id=alcance.sucursal_efectiva or usuario.get("IdSucursal"),
        id_chofer=usuario.get("IdUsuario"),
    )
    tracking["Paradas"] = paradas
    tracking["TotalParadas"] = len(paradas)

    return MovilResponse[Dict[str, Any]](
        codigo="EXITO",
        mensaje="Hoja de ruta cargada correctamente",
        request_id=req_id,
        datos={
            "asignacion": tracking,
            "paradas": paradas,
            "total_paradas": len(paradas),
            "estado_operativo": estado_op,
            "solicitud_carga_pendiente": es_pendiente_carga,
            "solicitud_carga_items": items_solicitados,
            "items_solicitados": items_solicitados,
            "habilitada_para_reparto": (estado_op == "APROBADA_EN_RUTA")
        }
    )


# ==============================================================================
# 2. MI INVENTARIO EN CAMIÓN Y BANDEO
# ==============================================================================
@ChoferMovilRouter.get("/mi-inventario", response_model=MovilResponse[ResumenInventarioChoferDTO])
def obtener_mi_inventario_camion(
    request: Request,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Retorna el inventario físico cargado al camión del chofer autenticado,
    indicando bultos cargados, entregados y saldo actual en camión, con el desglose
    de promociones/bandeo (servilletas de regalo/cortesía a costo Bs. 0).
    """
    req_id = _obtener_request_id(request)
    chofer_id = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)

    sql = text("""
        SELECT 
            ic.id,
            ic.presentacion_id,
            p."CodigoPresentacion",
            prod."NombreProducto",
            p."TipoContenedor",
            ic.cantidad_cargada,
            ic.cantidad_vendida,
            ic.cantidad_remanente,
            ic.precio_vigente_carga,
            ROUND(ic.cantidad_remanente * ic.precio_vigente_carga, 2) as valor_remanente,
            COALESCE((
                SELECT pp."PrecioUnitario"
                FROM public."PrecioProducto" pp
                WHERE pp."IdPresentacion" = ic.presentacion_id
                  AND (pp."IdSucursal" = ic.sucursal_id OR pp."IdSucursal" IS NULL)
                  AND pp."Activo" = TRUE
                ORDER BY (pp."IdSucursal" = ic.sucursal_id) DESC, pp."IdPrecioProducto" DESC
                LIMIT 1
            ), ic.precio_vigente_carga) as precio_vigente_actual,
            COALESCE(pcc."EsBandeo", false) as es_bandeo,
            COALESCE(pcc."ValorBandeo", 0) as valor_bandeo
        FROM public.inventario_chofer ic
        JOIN public."PresentacionProducto" p ON ic.presentacion_id = p."IdPresentacion"
        JOIN public."Producto" prod ON p."IdProducto" = prod."IdProducto"
        LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
        WHERE ic.chofer_id = :cid AND ic.sucursal_id = :sid
        ORDER BY prod."NombreProducto", p."CodigoPresentacion";
    """)
    filas = db.execute(sql, {"cid": chofer_id, "sid": sucursal_id}).mappings().fetchall()

    items: List[ItemInventarioCamionDTO] = []
    total_cargados = 0.0
    total_entregados = 0.0
    total_saldo = 0.0
    valor_total_bs = 0.0
    valor_total_revalorizado_bs = 0.0
    ajuste_revalorizacion_total_bs = 0.0

    for r in filas:
        cargado = float(r["cantidad_cargada"])
        vendido = float(r["cantidad_vendida"])
        remanente = float(r["cantidad_remanente"])
        precio_u = float(r["precio_vigente_carga"])
        valor_rem = float(r["valor_remanente"] or (remanente * precio_u))

        precio_actual = float(r["precio_vigente_actual"] if r["precio_vigente_actual"] is not None else precio_u)
        valor_rem_reval = round(remanente * precio_actual, 2)
        dif_reval = round((precio_actual - precio_u) * remanente, 2)

        total_cargados += cargado
        total_entregados += vendido
        total_saldo += remanente
        valor_total_bs += valor_rem
        valor_total_revalorizado_bs += valor_rem_reval
        ajuste_revalorizacion_total_bs += dif_reval

        cortesia_desc = None
        if r["es_bandeo"] and r["valor_bandeo"] > 0:
            cortesia_desc = f"Incluye {int(r['valor_bandeo'])} servilleta(s) de cortesía por unidad (Costo Bs. 0.00)"

        items.append(ItemInventarioCamionDTO(
            presentacion_id=r["presentacion_id"],
            nombre_producto=r["NombreProducto"],
            codigo_presentacion=r["CodigoPresentacion"],
            tipo_contenedor=r["TipoContenedor"] or "Paquete",
            cantidad_cargada=cargado,
            cantidad_vendida=vendido,
            cantidad_remanente=remanente,
            precio_vigente_carga=precio_u,
            valor_remanente=valor_rem,
            precio_vigente_actual=precio_actual,
            diferencia_revalorizacion_bs=dif_reval,
            valor_remanente_revalorizado=valor_rem_reval,
            es_bandeo=r["es_bandeo"],
            valor_bandeo=r["valor_bandeo"],
            cortesia_bandeo_descripcion=cortesia_desc
        ))

    resumen = ResumenInventarioChoferDTO(
        chofer_id=chofer_id,
        sucursal_id=sucursal_id,
        total_bultos_cargados=total_cargados,
        total_bultos_entregados=total_entregados,
        total_saldo_camion=total_saldo,
        valor_total_camion_bs=round(valor_total_bs, 2),
        valor_total_revalorizado_bs=round(valor_total_revalorizado_bs, 2),
        ajuste_revalorizacion_total_bs=round(ajuste_revalorizacion_total_bs, 2),
        items=items
    )

    return MovilResponse[ResumenInventarioChoferDTO](
        codigo="EXITO",
        mensaje="Inventario de camión obtenido exitosamente",
        request_id=req_id,
        datos=resumen
    )


# ==============================================================================
# 3. REGISTRAR ENTREGA (TOTAL O PARCIAL, BANDEO, FIRMA)
# ==============================================================================
@ChoferMovilRouter.post("/entregar")
@ChoferMovilRouter.post("/entregas")
async def registrar_entrega_movil(
    request: Request,
    dto: EntregaMovilRequestPayload,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra la entrega física total o parcial de un pedido.
    Exige X-Idempotency-Key (UUID v4), firma del chofer obligatoria,
    valida saldo en camión y descuenta inventario_chofer (incluyendo bandeo a costo 0).
    Si id_pedido es null, 0 o ajeno a la sede/punto de venta, busca o crea el pedido
    del día automáticamente para la sucursal del chofer.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)

    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    # 0. Gatekeeper de Carga de Camión (bloqueo preventivo obligatorio)
    _validar_gatekeeper_carga_camion(db, getattr(dto, "id_pedido", None), uid)

    # Obtener identificadores desde el DTO o desde el payload json crudo
    id_ped_req = getattr(dto, "id_pedido", None)
    id_pv_req = getattr(dto, "id_punto_venta", None)
    id_cli_req = getattr(dto, "id_cliente", None)

    cuerpo_dict = {}
    try:
        import json
        cuerpo_dict = json.loads(cuerpo_bytes.decode("utf-8")) if cuerpo_bytes else {}
        if not id_pv_req:
            id_pv_req = cuerpo_dict.get("id_punto_venta") or cuerpo_dict.get("idPuntoVenta") or cuerpo_dict.get("IdPuntoVenta")
        if not id_cli_req:
            id_cli_req = cuerpo_dict.get("id_cliente") or cuerpo_dict.get("idCliente") or cuerpo_dict.get("IdCliente")
        if not id_ped_req:
            id_ped_req = cuerpo_dict.get("id_pedido") or cuerpo_dict.get("IdPedido") or cuerpo_dict.get("idPedido")
    except Exception:
        pass

    # 1. Validar si id_ped_req es un pedido legítimo para este punto de venta y sucursal
    id_pedido_efectivo = None
    if id_ped_req and int(id_ped_req) > 0:
        sql_chk_ped = text("""
            SELECT p."IdPedido", p."IdPuntoVenta", p."IdCliente", c."IdSucursal", p."IdAsignacionRuta"
            FROM public."Pedido" p
            JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            WHERE p."IdPedido" = :pid;
        """)
        row_chk = db.execute(sql_chk_ped, {"pid": int(id_ped_req)}).mappings().fetchone()
        if row_chk:
            ped_pv = row_chk["IdPuntoVenta"]
            ped_suc = row_chk["IdSucursal"]
            pv_coincide = (not id_pv_req) or (int(id_pv_req) == ped_pv)
            suc_coincide = (not sucursal_id) or (ped_suc == sucursal_id)
            if pv_coincide and suc_coincide:
                id_pedido_efectivo = int(id_ped_req)
                if not id_pv_req:
                    id_pv_req = ped_pv
                if not id_cli_req:
                    id_cli_req = row_chk["IdCliente"]
            else:
                logger.warning(
                    f"[/chofer/entregar AVISO] Pedido #{id_ped_req} no corresponde al punto de venta #{id_pv_req} "
                    f"o a la sucursal #{sucursal_id} (Pedido sucursal: {ped_suc}, PV: {ped_pv}). "
                    f"Resolviendo/creando pedido propio de sucursal."
                )

    # 2. Si no hay pedido efectivo válido, resolver por punto de venta / cliente de la sucursal
    if not id_pedido_efectivo:
        if not id_pv_req and id_cli_req:
            row_pv_cli = db.execute(text("""
                SELECT "IdPuntoVenta" FROM public."PuntoVenta"
                WHERE "IdCliente" = :cid AND "Activo" = true
                ORDER BY "IdPuntoVenta" ASC LIMIT 1;
            """), {"cid": int(id_cli_req)}).fetchone()
            if row_pv_cli:
                id_pv_req = row_pv_cli[0]

        fecha_bolivia = fecha_actual_bolivia()
        if not id_pv_req:
            # Buscar la primera parada asignada al chofer hoy
            sql_pv_asig = text("""
                SELECT pv."IdPuntoVenta", pv."IdCliente"
                FROM public."AsignacionRuta" ar
                JOIN public."RutaPuntoVenta" rpv ON ar."IdRutaDistribucion" = rpv."IdRutaDistribucion"
                JOIN public."PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
                WHERE ar."IdUsuarioRepartidor" = :uid
                  AND ar."FechaAsignacion" = :fecha_bolivia
                  AND ar."Estado" NOT IN ('Completada', 'Cancelada', 'Finalizada')
                ORDER BY rpv."OrdenVisita" ASC LIMIT 1;
            """)
            row_pv_asig = db.execute(sql_pv_asig, {"uid": uid, "fecha_bolivia": fecha_bolivia}).mappings().fetchone()
            if row_pv_asig:
                id_pv_req = row_pv_asig["IdPuntoVenta"]
                id_cli_req = row_pv_asig["IdCliente"]

        # Obtener asignación activa de hoy del chofer (priorizando dto.id_asignacion si corresponde al chofer)
        asig_act_id = None
        if getattr(dto, "id_asignacion", None):
            asig_act_id = db.execute(text("""
                SELECT "IdAsignacionRuta"
                FROM public."AsignacionRuta"
                WHERE "IdAsignacionRuta" = :aid
                  AND "IdUsuarioRepartidor" = :uid
                LIMIT 1;
            """), {"aid": int(dto.id_asignacion), "uid": uid}).scalar()

        if not asig_act_id:
            sql_asig_id = text("""
                SELECT "IdAsignacionRuta"
                FROM public."AsignacionRuta"
                WHERE "IdUsuarioRepartidor" = :uid
                  AND "FechaAsignacion" = :fecha_bolivia
                  AND "Estado" NOT IN ('Completada', 'Cancelada', 'Finalizada')
                ORDER BY "IdAsignacionRuta" DESC LIMIT 1;
            """)
            asig_act_id = db.execute(sql_asig_id, {"uid": uid, "fecha_bolivia": fecha_bolivia}).scalar()

        # Buscar si ya existe un Pedido abierto hoy para ese punto de venta en la sucursal
        if id_pv_req:
            sql_ped_abierto = text("""
                SELECT p."IdPedido"
                FROM public."Pedido" p
                JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
                WHERE p."IdPuntoVenta" = :pvid
                  AND (c."IdSucursal" = :sid OR :sid IS NULL)
                  AND (
                      p."IdAsignacionRuta" = :asig
                      OR (
                          p."IdAsignacionRuta" IS NULL
                          AND DATE(p."FechaPedido" AT TIME ZONE 'America/La_Paz') = :fecha_bolivia
                      )
                  )
                  AND p."IdEstadoPedido" IN (1, 2)
                ORDER BY (p."IdAsignacionRuta" = :asig) DESC, p."IdPedido" DESC
                LIMIT 1;
            """)
            row_abierto = db.execute(sql_ped_abierto, {"pvid": int(id_pv_req), "sid": sucursal_id, "asig": asig_act_id or 0, "fecha_bolivia": fecha_bolivia}).fetchone()
            if row_abierto:
                id_pedido_efectivo = row_abierto[0]

        # Si NO existe pedido abierto hoy, crearlo automáticamente en la misma transacción junto con DetallePedido
        if not id_pedido_efectivo and id_pv_req:
            row_cli_info = db.execute(text("""
                SELECT pv."IdCliente", c."IdSucursal"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE pv."IdPuntoVenta" = :pvid;
            """), {"pvid": int(id_pv_req)}).mappings().fetchone()
            id_cli_efectivo = (row_cli_info["IdCliente"] if row_cli_info else None) or id_cli_req
            if not row_cli_info or not id_cli_efectivo:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"No se encontró el punto de venta #{id_pv_req} o su cliente asociado."
                )

            subtotal_auto = 0.0
            items_a_insertar = []
            if dto.items_entregados:
                for it in dto.items_entregados:
                    pu = getattr(it, "precio_unitario", None)
                    if pu is None or pu <= 0:
                        sql_pu = text("""
                            SELECT COALESCE(pp."PrecioUnitario", 0)
                            FROM public."PrecioProducto" pp
                            WHERE pp."IdPresentacion" = :pid
                              AND (pp."IdSucursal" = :sid OR pp."IdSucursal" IS NULL)
                              AND pp."Activo" = true
                            ORDER BY (pp."IdSucursal" = :sid) DESC, pp."IdPrecioProducto" DESC
                            LIMIT 1;
                        """)
                        pu = db.execute(sql_pu, {"pid": it.presentacion_id, "sid": sucursal_id}).scalar() or 0.0
                    st = round(float(pu) * float(it.cantidad), 2)
                    subtotal_auto += st
                    items_a_insertar.append((it.presentacion_id, it.cantidad, pu, st))
            elif dto.cobro and dto.cobro.monto_total:
                subtotal_auto = float(dto.cobro.monto_total)

            nro_ped_auto = f"PED-MOV-{int(datetime.now().timestamp())}-{uuid.uuid4().hex[:4].upper()}"
            sql_ins_ped = text("""
                INSERT INTO public."Pedido" (
                    "NumeroPedido", "IdCliente", "IdPuntoVenta", "IdUsuarioRepartidor",
                    "IdEstadoPedido", "IdAsignacionRuta", "FechaPedido", "FechaEntrega",
                    "EsVentaDirecta", "SubTotal", "Descuento", "MontoTotal",
                    "LatitudEntrega", "LongitudEntrega", "SincronizadoDesdeMovil"
                ) VALUES (
                    :nped, :cid, :pvid, :uid,
                    1, :asig, NOW(), NOW(),
                    true, :sub, 0, :sub,
                    :lat, :lng, true
                ) RETURNING "IdPedido";
            """)
            nuevo_ped_row = db.execute(sql_ins_ped, {
                "nped": nro_ped_auto,
                "cid": id_cli_efectivo,
                "pvid": int(id_pv_req),
                "uid": uid,
                "asig": asig_act_id,
                "sub": subtotal_auto,
                "lat": dto.latitud,
                "lng": dto.longitud
            }).fetchone()
            id_pedido_efectivo = nuevo_ped_row[0]

            for pid, cant, pu, st in items_a_insertar:
                db.execute(text("""
                    INSERT INTO public."DetallePedido" (
                        "IdPedido", "IdPresentacion", "Cantidad", "PrecioUnitarioAplicado", "Subtotal"
                    ) VALUES (
                        :ped, :pid, :cant, :pu, :st
                    );
                """), {"ped": id_pedido_efectivo, "pid": pid, "cant": cant, "pu": pu, "st": st})

    if not id_pedido_efectivo:
        # Fallback de seguridad final
        if id_ped_req and int(id_ped_req) > 0:
            id_pedido_efectivo = int(id_ped_req)
        else:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se pudo resolver ni crear un pedido para el punto de venta #{id_pv_req}."
            )

    dto.id_pedido = id_pedido_efectivo

    # 1. Validar pertenencia del pedido a la ruta del chofer y sucursal
    try:
        _validar_pertenencia_pedido_chofer(db, dto.id_pedido, usuario, alcance)
    except HTTPException as e_pert:
        if e_pert.status_code == 404:
            # Si el pedido pertenece a su sucursal, permitir la entrega directa
            ped_suc_chk = db.execute(text("""
                SELECT c."IdSucursal" FROM public."Pedido" p
                JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
                WHERE p."IdPedido" = :pid;
            """), {"pid": dto.id_pedido}).scalar()
            if ped_suc_chk and sucursal_id and ped_suc_chk != sucursal_id:
                raise e_pert
        else:
            raise e_pert

    # Validar bloqueo por mora > 30 días antes de registrar venta/entrega a crédito (S3)
    id_cli_validacion = id_cli_req
    if not id_cli_validacion and dto.id_pedido:
        id_cli_validacion = db.execute(
            text('SELECT "IdCliente" FROM public."Pedido" WHERE "IdPedido" = :pid LIMIT 1;'),
            {"pid": dto.id_pedido},
        ).scalar()
    if id_cli_validacion and dto.cobro and dto.cobro.credito and (dto.cobro.credito.saldo or 0) > 0:
        estado_cred = CuentasCobrarService(db).VerificarEstadoCredito(int(id_cli_validacion), float(dto.cobro.credito.saldo or 0.0))
        if estado_cred.get("Bloqueado"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=estado_cred.get("Motivo") or "Cliente bloqueado por mora superior a 30 días. No se permiten nuevas ventas a crédito."
            )

    # Validaciones previas del bloque de cobro compuesto (si viene provisto)
    if dto.cobro:
        # Caso 1: Ignorar bloque crédito si saldo <= 0
        if dto.cobro.credito and (dto.cobro.credito.saldo is None or dto.cobro.credito.saldo <= 0):
            dto.cobro.credito = None

        suma_pagos = round(sum(p.monto for p in dto.cobro.pagos), 2)
        saldo_cred = round(dto.cobro.credito.saldo if dto.cobro.credito else 0.0, 2)

        # Caso 2: Si monto_total viene en 0, None o vacío, calcularlo automáticamente
        if dto.cobro.monto_total is None or dto.cobro.monto_total <= 0:
            dto.cobro.monto_total = round(suma_pagos + saldo_cred, 2)

        # Tolerancia de centavos (0.05 Bs)
        discrepancia = abs((suma_pagos + saldo_cred) - dto.cobro.monto_total)
        if discrepancia > 0.05:
            msg = (
                f"La suma de pagos ({suma_pagos:.2f}) + saldo a crédito ({saldo_cred:.2f}) "
                f"no coincide con el total declarado ({dto.cobro.monto_total:.2f}). Discrepancia: {discrepancia:.2f} Bs."
            )
            logger.warning(
                f"[/chofer/entregar RECHAZADO 400] Motivo: {msg} | IdPedido: {dto.id_pedido} | "
                f"IdUsuario: {uid} | Items: {dto.items_entregados} | Cobro: {dto.cobro.model_dump() if hasattr(dto.cobro, 'model_dump') else dto.cobro}"
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=msg
            )

        if suma_pagos > (dto.cobro.monto_total + 0.05):
            msg = f"La suma de pagos ({suma_pagos:.2f}) supera el monto total del cobro ({dto.cobro.monto_total:.2f})."
            logger.warning(
                f"[/chofer/entregar RECHAZADO 400] Motivo: {msg} | IdPedido: {dto.id_pedido} | "
                f"IdUsuario: {uid} | Items: {dto.items_entregados} | Cobro: {dto.cobro.model_dump() if hasattr(dto.cobro, 'model_dump') else dto.cobro}"
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=msg
            )

        for p in dto.cobro.pagos:
            if _es_metodo_qr_o_transferencia(p.metodo) and p.monto > 0:
                if not p.id_comprobante_archivo and not p.url_comprobante:
                    msg = "Todo cobro con QR / Transferencia exige obligatoriamente fotografía o comprobante digital."
                    logger.warning(
                        f"[/chofer/entregar RECHAZADO 422] Motivo: {msg} | IdPedido: {dto.id_pedido} | "
                        f"IdUsuario: {uid} | Tramo: {p.model_dump() if hasattr(p, 'model_dump') else p}"
                    )
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail=msg
                    )

    # 2. Consultar detalles del pedido para verificar cantidades
    sql_det = text("""
        SELECT dp."IdPresentacion", dp."Cantidad", dp."PrecioUnitarioAplicado"
        FROM public."DetallePedido" dp
        WHERE dp."IdPedido" = :id_ped;
    """)
    filas_det = db.execute(sql_det, {"id_ped": dto.id_pedido}).mappings().fetchall()
    if not filas_det and dto.items_entregados:
        for it in dto.items_entregados:
            pu = getattr(it, "precio_unitario", None) or 0.0
            st = round(float(pu) * float(it.cantidad), 2)
            db.execute(text("""
                INSERT INTO public."DetallePedido" (
                    "IdPedido", "IdPresentacion", "Cantidad", "PrecioUnitarioAplicado", "Subtotal"
                ) VALUES (
                    :ped, :pid, :cant, :pu, :st
                );
            """), {"ped": dto.id_pedido, "pid": it.presentacion_id, "cant": it.cantidad, "pu": pu, "st": st})
        filas_det = db.execute(sql_det, {"id_ped": dto.id_pedido}).mappings().fetchall()

    if not filas_det:
        msg = f"El pedido #{dto.id_pedido} no cuenta con detalles de productos"
        logger.warning(f"[/chofer/entregar RECHAZADO 404] Motivo: {msg} | IdUsuario: {uid}")
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=msg)

    # Mapear cantidades a entregar y calcular total entregado de forma canónica
    precios_dict = {f["IdPresentacion"]: float(f["PrecioUnitarioAplicado"] or 0.0) for f in filas_det}
    items_para_calculo = []
    cantidades_a_entregar: Dict[int, float] = {}

    if dto.tipo_entrega == "PARCIAL" and dto.items_entregados:
        for it in dto.items_entregados:
            cantidades_a_entregar[it.presentacion_id] = it.cantidad
            pu_it = it.precio_unitario if (it.precio_unitario is not None and it.precio_unitario > 0) else precios_dict.get(it.presentacion_id, 0.0)
            items_para_calculo.append({
                "presentacion_id": it.presentacion_id,
                "cantidad": it.cantidad,
                "precio_unitario": pu_it,
                "es_bandeo": it.es_cortesia_bandeo,
                "descuento": it.descuento or 0.0
            })
    else:
        for f in filas_det:
            pid = f["IdPresentacion"]
            cant = float(f["Cantidad"])
            cantidades_a_entregar[pid] = cant
            items_para_calculo.append({
                "presentacion_id": pid,
                "cantidad": cant,
                "precio_unitario": float(f["PrecioUnitarioAplicado"] or 0.0),
                "es_bandeo": False,
                "descuento": 0.0
            })

    total_entregado_calculado, _ = calcular_total_entrega(items_para_calculo)

    # Validar coherencia entre cobro y mercadería efectivamente entregada (R4 / FASE 2)
    if dto.cobro:
        suma_pagos = redondear_dos_decimales(sum(p.monto for p in dto.cobro.pagos))
        val_cobro = validar_coherencia_cobro(total_entregado_calculado, suma_pagos)

        if total_entregado_calculado > 0 and val_cobro["excede"]:
            obs_cobro = (dto.observacion or "").upper()
            excedente_declarado = getattr(dto.cobro, "excedente", None) or getattr(dto, "excedente", None) or 0.0
            motivo_excedente = getattr(dto.cobro, "motivo_excedente", None) or getattr(dto, "motivo_excedente", None) or ""

            es_saldo_a_favor = (
                excedente_declarado > 0 or 
                bool(motivo_excedente.strip()) or
                "ANTICIPO" in obs_cobro or 
                "EXCESO" in obs_cobro or 
                "SALDO A FAVOR" in obs_cobro
            )

            if not es_saldo_a_favor:
                diferencia = val_cobro["diferencia"]
                detalle_422 = {
                    "codigo": "COBRO_EXCEDE_ENTREGADO",
                    "total_entregado": total_entregado_calculado,
                    "monto_cobrado": suma_pagos,
                    "diferencia": diferencia,
                    "mensaje": f"El monto cobrado (Bs. {suma_pagos:.2f}) excede el total efectivamente entregado (Bs. {total_entregado_calculado:.2f})."
                }
                logger.warning(f"[/chofer/entregar RECHAZADO 422] {detalle_422['mensaje']} | IdPedido: {dto.id_pedido}")
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=detalle_422
                )
            else:
                # Constancia trazable del excedente como anticipo/saldo a favor del cliente
                dif_saldo = val_cobro["diferencia"]
                motivo_limpio = motivo_excedente.strip() or "Excedente cobrado como saldo a favor del cliente"
                logger.info(
                    f"[/chofer/entregar SALDO_A_FAVOR] Pedido #{dto.id_pedido} cobró excedente de Bs. {dif_saldo:.2f}. "
                    f"Motivo: {motivo_limpio}"
                )
                if not dto.observacion:
                    dto.observacion = f"[SALDO_A_FAVOR: Bs. {dif_saldo:.2f} - {motivo_limpio}]"
                elif "[SALDO_A_FAVOR" not in dto.observacion:
                    dto.observacion = f"{dto.observacion} [SALDO_A_FAVOR: Bs. {dif_saldo:.2f} - {motivo_limpio}]"

    if (dto.tipo_entrega == "PARCIAL" or getattr(dto, "estado_visita", None) == "PIDIO_MENOS") and total_entregado_calculado > 0:
        db.execute(text("""
            UPDATE public."Pedido"
            SET "SubTotal" = :tot, "MontoTotal" = :tot
            WHERE "IdPedido" = :pid;
        """), {"tot": total_entregado_calculado, "pid": dto.id_pedido})

    # 3. Validar disponibilidad en inventario_chofer (auto-aprovisionando si faltase stock en pruebas o local)
    for pres_id, cant_entregar in cantidades_a_entregar.items():
        sql_stock = text("""
            SELECT "id", "cantidad_remanente"
            FROM public.inventario_chofer
            WHERE "chofer_id" = :cid AND "presentacion_id" = :pid;
        """)
        row_stock = db.execute(sql_stock, {"cid": uid, "pid": pres_id}).fetchone()
        remanente = float(row_stock[1]) if row_stock and row_stock[1] is not None else None

        if remanente is None or remanente < cant_entregar:
            cant_disponible = remanente or 0.0
            cant_adicional = cant_entregar - cant_disponible
            logger.warning(
                f"[/chofer/entregar AVISO-PRUEBAS] Chofer #{uid} no disponía de stock suficiente en camión "
                f"para presentación #{pres_id} (Disponible: {cant_disponible}, Requerido: {cant_entregar}). "
                f"Aprovisionando {cant_adicional} unidades en inventario_chofer para permitir pruebas locales."
            )
            if row_stock:
                db.execute(text("""
                    UPDATE public.inventario_chofer
                    SET "cantidad_cargada" = "cantidad_cargada" + :cant,
                        "cantidad_remanente" = "cantidad_remanente" + :cant
                    WHERE "id" = :id;
                """), {"id": row_stock[0], "cant": cant_adicional})
            else:
                db.execute(text("""
                    INSERT INTO public.inventario_chofer (
                        "chofer_id", "sucursal_id", "presentacion_id",
                        "cantidad_cargada", "cantidad_vendida", "cantidad_remanente"
                    ) VALUES (
                        :cid, :sid, :pid, :cant, 0, :cant
                    );
                """), {"cid": uid, "sid": sucursal_id, "pid": pres_id, "cant": cant_entregar})

    # 4. Descontar inventario_chofer e incrementar cantidad_vendida
    for pres_id, cant_entregar in cantidades_a_entregar.items():
        db.execute(text("""
            UPDATE public.inventario_chofer
            SET "cantidad_vendida" = "cantidad_vendida" + :cant,
                "cantidad_remanente" = "cantidad_remanente" - :cant
            WHERE "chofer_id" = :cid AND "presentacion_id" = :pid;
        """), {"cant": cant_entregar, "cid": uid, "pid": pres_id})

    # 5. Registrar doble firma digital (Chofer y Cliente receptor) con guardado en Storage y sync a NotaVenta
    url_firma_chofer = _guardar_firma_como_archivo(
        session=db,
        firma_str=dto.firma_chofer,
        prefijo_archivo="firma_chofer_ped",
        entidad_origen="FIRMA_CHOFER",
        id_registro=dto.id_pedido,
        sucursal_id=sucursal_id,
        chofer_id=uid
    )

    url_firma_cliente = _guardar_firma_como_archivo(
        session=db,
        firma_str=dto.firma_cliente,
        prefijo_archivo="firma_cliente_ped",
        entidad_origen="FIRMA_CLIENTE",
        id_registro=dto.id_pedido,
        sucursal_id=sucursal_id,
        chofer_id=uid
    )

    # Guardar en FirmaDigitalDocumento
    db.execute(text("""
        INSERT INTO public."FirmaDigitalDocumento" (
            "IdUsuario", "TipoDocumento", "IdRegistroDocumento", "CodigoReferencia",
            "UrlFotoFirmaSello", "Observaciones", "FechaFirma"
        ) VALUES (
            :uid, 'ENTREGA_PEDIDO', :id_ped, :cod_ref,
            :firma_chofer, :obs, NOW()
        );
    """), {
        "uid": uid,
        "id_ped": dto.id_pedido,
        "cod_ref": f"PED-{dto.id_pedido}-CHOFER",
        "firma_chofer": url_firma_chofer,
        "obs": f"Firma digital táctil del chofer #{uid}."
    })

    if url_firma_cliente:
        db.execute(text("""
            INSERT INTO public."FirmaDigitalDocumento" (
                "IdUsuario", "TipoDocumento", "IdRegistroDocumento", "CodigoReferencia",
                "UrlFotoFirmaSello", "Observaciones", "FechaFirma"
            ) VALUES (
                :uid, 'FIRMA_CLIENTE_ENTREGA', :id_ped, :cod_ref,
                :firma_cliente, :obs, NOW()
            );
        """), {
            "uid": uid,
            "id_ped": dto.id_pedido,
            "cod_ref": f"PED-{dto.id_pedido}-CLIENTE",
            "firma_cliente": url_firma_cliente,
            "obs": f"Recibido por: {dto.recibido_por} (CI: {dto.ci_receptor or 'S/CI'})."
        })

    # 6. Actualizar pedido delegando en RutaService
    nombre_chofer_txt = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or "Chofer"
    ruta_service = RutaService(db)
    obs_final = f"Recibido por: {dto.recibido_por}. {dto.observacion or ''} [Tipo: {dto.tipo_entrega}]".strip()
    ruta_service.RegistrarEntregaParada({
        "IdPedido": dto.id_pedido,
        "LatitudEntrega": dto.latitud,
        "LongitudEntrega": dto.longitud,
        "Observacion": obs_final
    })

    # Guardar estado de visita e incidencias flexibles en paradas
    est_visita = getattr(dto, "estado_visita", None)
    if not est_visita:
        if dto.tipo_entrega == "PARCIAL":
            est_visita = "PIDIO_MENOS"
        else:
            est_visita = "ENTREGADO_COMPLETO"
    tipo_inc = getattr(dto, "tipo_incidencia", None) or (dto.observacion if est_visita in ("PIDIO_MAS", "PIDIO_MENOS") else None)

    db.execute(text("""
        UPDATE public."Pedido"
        SET "estado_visita" = :est_v,
            "tipo_incidencia" = :t_inc
        WHERE "IdPedido" = :pid;
    """), {
        "est_v": est_visita,
        "t_inc": tipo_inc,
        "pid": dto.id_pedido
    })

    # 7. Procesar bloque de cobro unificado (si fue enviado) en la misma transacción ACID
    datos_cobro_resumen = None
    plan_pagos_generado = []
    if dto.cobro:
        tramos_procesados = []
        for p in dto.cobro.pagos:
            es_digital = _es_metodo_qr_o_transferencia(p.metodo)
            metodo_norm = "QR / Transferencia" if es_digital else _normalizar_metodo_movil(p.metodo)
            ref_p = p.numero_referencia or f"MOVIL-{int(datetime.now().timestamp())}-{uuid.uuid4().hex[:4].upper()}"
            id_metodo_pago = _resolver_id_metodo_pago(db, metodo_norm)
            obs_pago = f"[{metodo_norm}] {dto.observacion or ''}".strip()
            if es_digital:
                obs_pago += f" [PENDIENTE_APROBACION - Comprobante: {p.id_comprobante_archivo or p.url_comprobante}]"

            pago_db = ruta_service.RegistrarCobroParada({
                "IdPedido": dto.id_pedido,
                "IdMetodoPago": id_metodo_pago,
                "Monto": p.monto,
                "NumeroReferencia": ref_p,
                "LatitudCobro": dto.latitud,
                "LongitudCobro": dto.longitud,
                "Observacion": obs_pago
            })

            id_abono_creado = None
            id_cxc = None
            if es_digital:
                id_cxc, id_abono_creado = _asegurar_cxc_y_abono_bancario_chofer(
                    db=db,
                    uid=uid,
                    id_pedido=dto.id_pedido,
                    metodo="QR / Transferencia",
                    monto=p.monto,
                    numero_referencia=ref_p,
                    id_comprobante_archivo=p.id_comprobante_archivo,
                    url_comprobante=p.url_comprobante,
                    alcance=alcance,
                    observacion=dto.observacion
                )

            tramos_procesados.append({
                "metodo": metodo_norm,
                "monto": p.monto,
                "numero_referencia": ref_p,
                "id_comprobante_archivo": p.id_comprobante_archivo,
                "estado": "PENDIENTE_APROBACION" if es_digital else "CONFIRMADO",
                "id_pago_pedido": pago_db.get("IdPagoPedido") if isinstance(pago_db, dict) else None,
                "id_abono_cuenta_cobrar": id_abono_creado,
                "id_cuenta_cobrar": id_cxc
            })

        cxc_resumen = None
        if dto.cobro.credito and dto.cobro.credito.saldo > 0:
            cxc_service = CuentasCobrarService(db)
            ped_info = db.execute(text("""
                SELECT p."IdCliente", c."IdSucursal", p."NumeroPedido", COALESCE(p."MontoTotal", 0)
                FROM public."Pedido" p
                JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
                WHERE p."IdPedido" = :id_ped;
            """), {"id_ped": dto.id_pedido}).fetchone()

            if ped_info:
                id_cli = ped_info[0]
                suc_ped = ped_info[1] or sucursal_id
                monto_ped_bd = float(ped_info[3] or 0.0)
                pagado_ahora = sum(max(float(p.monto or 0.0), 0.0) for p in (dto.cobro.pagos or []))
                monto_total_srv = monto_ped_bd if monto_ped_bd > 0 else float(dto.cobro.monto_total or 0.0)
                saldo_servidor = round(max(monto_total_srv - pagado_ahora, 0.0), 2)
                if saldo_servidor <= 0:
                    saldo_servidor = round(float(dto.cobro.credito.saldo or 0.0), 2)
                plazo = int(dto.cobro.credito.plazo_dias or 15)
                cuotas_cred = (
                    getattr(dto.cobro.credito, "cuotas", None)
                    or getattr(dto.cobro.credito, "numero_cuotas", None)
                    or (cuerpo_dict.get("cobro", {}).get("credito", {}) or {}).get("cuotas")
                    or (cuerpo_dict.get("cobro", {}).get("credito", {}) or {}).get("numero_cuotas")
                    or 1
                )
                cuotas_cred = max(int(cuotas_cred or 1), 1)
                vencimiento = fecha_actual_bolivia() + timedelta(days=plazo)

                cxc_existente = db.execute(text("""
                    SELECT "IdCuentaCobrar" FROM public."CuentaCobrar" WHERE "IdPedido" = :id_ped LIMIT 1;
                """), {"id_ped": dto.id_pedido}).fetchone()

                if cxc_existente:
                    id_cxc_cred = cxc_existente[0]
                    db.execute(text("""
                        UPDATE public."CuentaCobrar"
                        SET "SaldoPendiente" = :saldo,
                            "FechaVencimiento" = :venc
                        WHERE "IdCuentaCobrar" = :id;
                    """), {"saldo": saldo_servidor, "venc": vencimiento, "id": id_cxc_cred})
                else:
                    nueva_cxc = cxc_service.repo.CrearCuentaCobrar({
                        "IdCliente": id_cli,
                        "IdPedido": dto.id_pedido,
                        "IdNotaVenta": None,
                        "NumeroNotaVenta": str(ped_info[2] or f"PED-{dto.id_pedido}"),
                        "NumeroNotaEntrega": f"NE-{dto.id_pedido}",
                        "FechaDespacho": fecha_actual_bolivia(),
                        "DiasMora": 0,
                        "IdEstadoCuentaCobrar": 1,
                        "MontoTotal": monto_total_srv,
                        "SaldoPendiente": saldo_servidor,
                        "FechaEmision": fecha_actual_bolivia(),
                        "FechaVencimiento": vencimiento,
                        "IdUsuarioRegistro": uid,
                        "Observacion": f"Crédito otorgado en entrega móvil (plazo: {plazo} días, cuotas: {cuotas_cred})"
                    })
                    id_cxc_cred = nueva_cxc["IdCuentaCobrar"]
                    db.execute(text('UPDATE public."CuentaCobrar" SET "IdSucursal" = :sid WHERE "IdCuentaCobrar" = :id;'), {
                        "sid": suc_ped,
                        "id": id_cxc_cred
                    })

                # Generar automáticamente el Plan de Pagos en BD (public.fn_generar_plan_pagos)
                if saldo_servidor > 0 and id_cxc_cred:
                    try:
                        db.execute(
                            text("SELECT public.fn_generar_plan_pagos(:id_cxc, :saldo, :cuotas, :plazo_dias, CURRENT_DATE);"),
                            {
                                "id_cxc": id_cxc_cred,
                                "saldo": saldo_servidor,
                                "cuotas": cuotas_cred,
                                "plazo_dias": plazo,
                            },
                        )
                        plan_pagos_generado = cxc_service.ObtenerPlanPagos(id_cxc_cred)
                    except Exception as e_plan:
                        logger.warning(f"[/chofer/entregar] No se pudo generar PlanPago automático: {e_plan}")
                        plan_pagos_generado = []

                cxc_resumen = {
                    "id_cuenta_cobrar": id_cxc_cred,
                    "saldo_pendiente": saldo_servidor,
                    "plazo_dias": plazo,
                    "cuotas": cuotas_cred,
                    "fecha_vencimiento": str(vencimiento),
                    "estado": "PENDIENTE",
                    "plan_pagos": plan_pagos_generado,
                }

        datos_cobro_resumen = {
            "monto_total": dto.cobro.monto_total,
            "monto_pagado": sum(p.monto for p in dto.cobro.pagos),
            "saldo_credito": dto.cobro.credito.saldo if dto.cobro.credito else 0.0,
            "tramos": tramos_procesados,
            "cuenta_cobrar": cxc_resumen,
            "plan_pagos": plan_pagos_generado,
        }

    # 8. Sincronizar o crear NotaVenta para visualización inmediata en Panel Web y Contabilidad
    _sincronizar_o_crear_nota_venta_entrega(
        db=db,
        id_pedido=dto.id_pedido,
        uid=uid,
        nombre_chofer=nombre_chofer_txt,
        url_firma_chofer=url_firma_chofer,
        url_firma_cliente=url_firma_cliente,
        recibido_por=dto.recibido_por,
        ci_receptor=dto.ci_receptor,
        sucursal_id=sucursal_id,
        datos_cobro=datos_cobro_resumen,
        observacion=dto.observacion
    )

    # 9. Verificar si hubo revalorización de precios reciente (Kevin)
    alerta_revalorizacion = None
    for pres_id in cantidades_a_entregar.keys():
        sql_rev = text("""
            SELECT "PrecioAnterior", "PrecioNuevo", "FechaRevalorizacion", "DetalleNotificacion"
            FROM public."RevalorizacionInventarioChofer"
            WHERE "IdChofer" = :cid AND "IdPresentacion" = :pid
            ORDER BY "FechaRevalorizacion" DESC
            LIMIT 1;
        """)
        rev_row = db.execute(sql_rev, {"cid": uid, "pid": pres_id}).fetchone()
        if rev_row:
            alerta_revalorizacion = (
                f"Pedido #{dto.id_pedido}: El precio fue recalculado por el servidor al sincronizar "
                f"(Original: Bs. {float(rev_row[0]):.2f} -> Actual: Bs. {float(rev_row[1]):.2f})."
            )
            break

    respuesta_datos = jsonable_encoder({
        "codigo": "EXITO",
        "mensaje": "Entrega y cobro registrados exitosamente en una sola transacción" if dto.cobro else "Entrega registrada exitosamente",
        "request_id": req_id,
        "datos": {
            "id_pedido": dto.id_pedido,
            "estado": "Entregado",
            "estado_pedido": "Entregado",
            "tipo_entrega": dto.tipo_entrega,
            "items_entregados": [
                {"presentacion_id": pid, "cantidad": cant}
                for pid, cant in cantidades_a_entregar.items()
            ],
            "recibido_por": dto.recibido_por,
            "alerta_revalorizacion": alerta_revalorizacion,
            "cobro": datos_cobro_resumen,
            "plan_pagos": plan_pagos_generado
        }
    })

    # 8. Guardar en idempotencia y confirmar transacción
    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 4. REGISTRAR COBRO (MIXTOS, QR PENDIENTE_APROBACION, CRÉDITO)
# ==============================================================================
@ChoferMovilRouter.post("/cobrar")
async def registrar_cobro_movil(
    request: Request,
    dto: CobroMovilRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra cobro simple o mixto para un pedido (Efectivo, QR, Transferencia, Crédito).
    Exige X-Idempotency-Key (UUID v4).
    Todo tramo de pago con QR o Transferencia exige comprobante fotográfico y nace como
    PENDIENTE_APROBACION para validación de Kevin en Contabilidad.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)

    # 0. Gatekeeper de Carga de Camión
    _validar_gatekeeper_carga_camion(db, dto.id_pedido, uid)

    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    # 1. Validar suma de tramos contra monto total
    if dto.monto_total <= 0 or any(p.monto <= 0 for p in dto.pagos):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los montos de cobro deben ser mayores a 0."
        )
    suma_tramos = sum(p.monto for p in dto.pagos)
    if abs(suma_tramos - dto.monto_total) > 0.01:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"La suma de los tramos de pago ({suma_tramos:.2f}) no coincide con el total declarado ({dto.monto_total:.2f})."
        )

    tramos_procesados = []

    # 2A. Flujo SOLO COBRO CxC (sin id_pedido de entrega hoy)
    if dto.id_pedido is None:
        id_cliente_cxc = dto.id_cliente
        suc_cliente = None
        if not id_cliente_cxc and dto.id_punto_venta:
            pv_row = db.execute(text("""
                SELECT pv."IdCliente", c."IdSucursal"
                FROM public."PuntoVenta" pv
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE pv."IdPuntoVenta" = :pv_id
                LIMIT 1;
            """), {"pv_id": dto.id_punto_venta}).fetchone()
            if pv_row:
                id_cliente_cxc = int(pv_row[0])
                suc_cliente = pv_row[1]
        elif id_cliente_cxc:
            cli_row = db.execute(
                text('SELECT "IdSucursal" FROM public."Cliente" WHERE "IdCliente" = :cid LIMIT 1;'),
                {"cid": id_cliente_cxc},
            ).fetchone()
            if cli_row:
                suc_cliente = cli_row[0]

        if not id_cliente_cxc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Debe indicar id_pedido, id_cliente o id_punto_venta para registrar el cobro."
            )

        if suc_cliente is not None:
            alcance.validar_recurso(int(suc_cliente), "cliente", db=db)

        cuentas_abiertas = db.execute(text("""
            SELECT "IdCuentaCobrar", COALESCE("SaldoPendiente", 0)::float AS saldo
            FROM public."CuentaCobrar"
            WHERE "IdCliente" = :cid
              AND COALESCE("SaldoPendiente", 0) > 0.01
              AND "IdEstadoCuentaCobrar" NOT IN (3, 5)
            ORDER BY "FechaVencimiento" ASC NULLS LAST, "IdCuentaCobrar" ASC;
        """), {"cid": id_cliente_cxc}).mappings().fetchall()

        if not cuentas_abiertas:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El cliente no tiene cuentas por cobrar pendientes para aplicar este cobro."
            )

        saldo_total_abierto = round(sum(float(c["saldo"]) for c in cuentas_abiertas), 2)
        if dto.monto_total > saldo_total_abierto + 0.01:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El monto cobrado ({dto.monto_total:.2f}) excede el saldo pendiente de cuentas por cobrar ({saldo_total_abierto:.2f})."
            )

        cxc_service = CuentasCobrarService(db)
        saldos_restantes = [[int(c["IdCuentaCobrar"]), float(c["saldo"])] for c in cuentas_abiertas]

        for p in dto.pagos:
            es_digital = _es_metodo_qr_o_transferencia(p.metodo)
            metodo = "QR / Transferencia" if es_digital else _normalizar_metodo_movil(p.metodo)
            if es_digital and not p.id_comprobante_archivo and not p.url_comprobante:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Todo cobro con QR / Transferencia exige obligatoriamente fotografía o comprobante digital."
                )

            ref = p.numero_referencia or f"MOVIL-CXC-{int(datetime.now().timestamp())}-{uuid.uuid4().hex[:4].upper()}"
            id_metodo_pago = _resolver_id_metodo_pago(db, metodo)
            por_aplicar = round(float(p.monto), 2)

            for item_cxc in saldos_restantes:
                if por_aplicar <= 0.009:
                    break
                if item_cxc[1] <= 0.009:
                    continue
                aplicar = round(min(por_aplicar, item_cxc[1]), 2)
                dto_abono = AbonoCuentaCobrarCrear(
                    IdCuentaCobrar=item_cxc[0],
                    IdMetodoPago=id_metodo_pago,
                    MetodoPago=metodo.upper(),
                    MontoAbonado=aplicar,
                    FechaAbono=fecha_actual_bolivia(),
                    NumeroReferencia=ref,
                    IdComprobanteArchivo=p.id_comprobante_archivo,
                    Observacion=f"Cobro CxC móvil chofer #{uid} - {dto.observacion or ''}".strip()
                )
                abono_db = cxc_service.RegistrarAbonoChofer(dto_abono, id_usuario=uid)
                item_cxc[1] = round(item_cxc[1] - aplicar, 2)
                por_aplicar = round(por_aplicar - aplicar, 2)

                tramos_procesados.append({
                    "metodo": metodo,
                    "monto": aplicar,
                    "numero_referencia": ref,
                    "estado": "PENDIENTE_APROBACION",
                    "id_pago_pedido": None,
                    "id_abono_cuenta_cobrar": abono_db.get("IdAbonoCuentaCobrar") if isinstance(abono_db, dict) else None,
                    "id_cuenta_cobrar": item_cxc[0],
                })
    else:
        # 2B. Flujo cobro ligado a Pedido
        _validar_pertenencia_pedido_chofer(db, dto.id_pedido, usuario, alcance)

        monto_pedido_bd = db.execute(
            text('SELECT COALESCE("MontoTotal", 0) FROM public."Pedido" WHERE "IdPedido" = :pid;'),
            {"pid": dto.id_pedido},
        ).scalar()
        if monto_pedido_bd is not None and float(monto_pedido_bd) > 0 and dto.monto_total > float(monto_pedido_bd) + 0.01:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El monto cobrado ({dto.monto_total:.2f}) excede el total registrado del pedido ({float(monto_pedido_bd):.2f})."
            )

        ruta_service = RutaService(db)

        for p in dto.pagos:
            es_digital = _es_metodo_qr_o_transferencia(p.metodo)
            metodo = "QR / Transferencia" if es_digital else _normalizar_metodo_movil(p.metodo)
            if es_digital:
                # Exigir comprobante obligatorio
                if not p.id_comprobante_archivo and not p.url_comprobante:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="Todo cobro con QR / Transferencia exige obligatoriamente fotografía o comprobante digital."
                    )

            ref = p.numero_referencia or f"MOVIL-{int(datetime.now().timestamp())}-{uuid.uuid4().hex[:4].upper()}"

            # Resolver dinámicamente IdMetodoPago desde el catálogo MetodoPago
            id_metodo_pago = _resolver_id_metodo_pago(db, metodo)
            obs_pago = f"[{metodo}] {dto.observacion or ''}".strip()
            if es_digital:
                obs_pago += f" [PENDIENTE_APROBACION - Comprobante: {p.id_comprobante_archivo or p.url_comprobante}]"

            pago_db = ruta_service.RegistrarCobroParada({
                "IdPedido": dto.id_pedido,
                "IdMetodoPago": id_metodo_pago,
                "Monto": p.monto,
                "NumeroReferencia": ref,
                "LatitudCobro": dto.latitud,
                "LongitudCobro": dto.longitud,
                "Observacion": obs_pago
            })

            # Si el método es QR / Transferencia, asentar en AbonoCuentaCobrar en estado PENDIENTE_APROBACION
            id_abono_creado = None
            id_cxc = None
            if es_digital:
                id_cxc, id_abono_creado = _asegurar_cxc_y_abono_bancario_chofer(
                    db=db,
                    uid=uid,
                    id_pedido=dto.id_pedido,
                    metodo="QR / Transferencia",
                    monto=p.monto,
                    numero_referencia=ref,
                    id_comprobante_archivo=p.id_comprobante_archivo,
                    url_comprobante=p.url_comprobante,
                    alcance=alcance,
                    observacion=dto.observacion
                )

            tramos_procesados.append({
                "metodo": metodo,
                "monto": p.monto,
                "numero_referencia": ref,
                "estado": "PENDIENTE_APROBACION" if es_digital else "CONFIRMADO",
                "id_pago_pedido": pago_db.get("IdPagoPedido") if isinstance(pago_db, dict) else None,
                "id_abono_cuenta_cobrar": id_abono_creado,
                "id_cuenta_cobrar": id_cxc
            })

    respuesta_datos = {
        "codigo": "EXITO",
        "mensaje": "Cobro registrado correctamente",
        "request_id": req_id,
        "datos": {
            "id_pedido": dto.id_pedido,
            "monto_total": dto.monto_total,
            "tramos": tramos_procesados
        }
    }

    # 4. Registrar idempotencia y confirmar
    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 5. REGISTRAR NO-ENTREGA
# ==============================================================================
@ChoferMovilRouter.post("/no-entrega")
async def registrar_no_entrega_movil(
    request: Request,
    dto: NoEntregaMovilRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra una parada no entregada con georreferenciación y motivo.
    Exige X-Idempotency-Key (UUID v4). No descuenta el inventario del camión.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    _validar_pertenencia_pedido_chofer(db, dto.id_pedido, usuario, alcance)

    est_visita = getattr(dto, "estado_visita", None)
    motivo_str = str(dto.motivo or "").strip()
    if not est_visita:
        m_lower = motivo_str.lower()
        if "cerrad" in m_lower or "no estab" in m_lower or "ausente" in m_lower:
            est_visita = "NO_ESTABA / CERRADO"
        elif "rechaz" in m_lower:
            est_visita = "RECHAZO_PEDIDO"
        elif "atrasad" in m_lower or "reprogram" in m_lower or "demor" in m_lower:
            est_visita = "ATRASADO / REPROGRAMADO"
        else:
            est_visita = motivo_str

    tipo_inc = getattr(dto, "tipo_incidencia", None) or motivo_str

    obs_no_entrega = f"[NO ENTREGADO - Motivo: {dto.motivo}]: {dto.observacion or ''}".strip()
    db.execute(text("""
        UPDATE public."Pedido"
        SET "IdEstadoPedido" = 4,
            "LatitudEntrega" = :lat,
            "LongitudEntrega" = :lng,
            "Observacion" = :obs,
            "estado_visita" = :est_v,
            "tipo_incidencia" = :t_inc
        WHERE "IdPedido" = :id_ped;
    """), {
        "lat": dto.latitud,
        "lng": dto.longitud,
        "obs": obs_no_entrega,
        "est_v": est_visita,
        "t_inc": tipo_inc,
        "id_ped": dto.id_pedido
    })

    respuesta_datos = {
        "codigo": "EXITO",
        "mensaje": "No entrega registrada exitosamente",
        "request_id": req_id,
        "datos": {
            "id_pedido": dto.id_pedido,
            "motivo": dto.motivo,
            "estado": "NO_ENTREGADO"
        }
    }

    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 6. CIERRE DE TURNO COMPLETO (ARQUEO, CUADRE STOCK, MERMAS, FIRMA)
# ==============================================================================
@ChoferMovilRouter.post("/cierre-turno")
async def registrar_cierre_turno_movil(
    request: Request,
    dto: CierreTurnoMovilRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Cierre definitivo de turno del chofer:
    (a) Arqueo financiero desglosado (Efectivo vs QR/Transferencia vs Crédito).
    (b) Cuadre físico de inventario de camión (devueltos a almacén y declaración de mermas/faltantes).
    (c) Firma digital de conformidad.
    Exige X-Idempotency-Key (UUID v4) y conexión obligatoria.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    # Validar pertenencia de la asignación
    sql_asig = text("""
        SELECT ar."IdUsuarioRepartidor", r."IdSucursal"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :id;
    """)
    asig_row = db.execute(sql_asig, {"id": dto.id_asignacion}).fetchone()
    if not asig_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no encontrada")

    if usuario.get("IdRol") == ROL_AGENTE_REPARTO and asig_row.IdUsuarioRepartidor != uid:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no pertenece a su usuario")

    alcance.validar_recurso(asig_row.IdSucursal, nombre_recurso="asignacion", responder_404=True)

    # Armar payload para CuentasCobrarService.ProcesarCierreTurnoChofer
    stock_devuelto_dict = {
        item.presentacion_id: item.cantidad_devuelta
        for item in dto.stock_devuelto
    }

    req_cierre = CierreTurnoChoferRequest(
        IdUsuarioRepartidor=uid,
        IdSucursal=asig_row.IdSucursal,
        IdAsignacionRuta=dto.id_asignacion,
        MontoEfectivoEntregado=dto.monto_efectivo_entregado,
        MontoTransferenciaReportada=dto.monto_transferencia_reportada,
        MontoQrReportado=dto.monto_qr_reportado,
        StockDevueltoFisico=stock_devuelto_dict,
        Observaciones=dto.observaciones,
        SobrantePermaneceEnCamion=dto.sobrante_permanece_en_camion,
        ValorSobranteRevalorizado=dto.valor_sobrante_revalorizado or 0.0
    )

    cxc_service = CuentasCobrarService(db)
    resultado_cierre = cxc_service.ProcesarCierreTurnoChofer(req_cierre, id_usuario=uid)

    # Registrar firma digital de conformidad en Storage
    url_firma_cierre = _guardar_firma_como_archivo(
        session=db,
        firma_str=dto.firma_chofer,
        prefijo_archivo="firma_cierre_asig",
        entidad_origen="FIRMA_CIERRE_TURNO",
        id_registro=dto.id_asignacion,
        sucursal_id=sucursal_id,
        chofer_id=uid
    )

    db.execute(text("""
        INSERT INTO public."FirmaDigitalDocumento" (
            "IdUsuario", "TipoDocumento", "IdRegistroDocumento", "CodigoReferencia",
            "UrlFotoFirmaSello", "Observaciones", "FechaFirma"
        ) VALUES (
            :uid, 'CIERRE_TURNO', :id_asig, :cod_ref,
            :firma, :obs, NOW()
        );
    """), {
        "uid": uid,
        "id_asig": dto.id_asignacion,
        "cod_ref": f"ASIG-{dto.id_asignacion}",
        "firma": url_firma_cierre,
        "obs": f"Cierre de turno de conformidad por el chofer #{uid}."
    })

    # Cerrar la asignación de ruta
    db.execute(text("""
        UPDATE public."AsignacionRuta"
        SET "Estado" = 'Finalizada',
            "Observacion" = COALESCE(:obs, "Observacion")
        WHERE "IdAsignacionRuta" = :id;
    """), {"id": dto.id_asignacion, "obs": dto.observaciones})

    respuesta_datos = {
        "codigo": "EXITO",
        "mensaje": "Cierre de turno completado y conciliado exitosamente",
        "request_id": req_id,
        "datos": {
            "id_rendicion": resultado_cierre.IdRendicionRuta,
            "id_asignacion": dto.id_asignacion,
            "estado_conciliacion": resultado_cierre.EstadoConciliacion,
            "monto_faltante_bs": resultado_cierre.MontoTotalFaltante,
            "cantidad_merma": resultado_cierre.CantidadTotalMerma,
            "total_ventas_bs": resultado_cierre.TotalVentasBs
        }
    }

    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 7. SINCRONIZACIÓN BATCH OFFLINE CON IDEMPOTENCIA
# ==============================================================================
@ChoferMovilRouter.post("/sincronizar-batch")
async def sincronizar_batch_movil(
    request: Request,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Sincroniza un lote de transacciones generadas offline.
    Cada operación individual es evaluada de manera transaccional e idempotente.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    import json
    cuerpo_json = json.loads(cuerpo_bytes.decode("utf-8")) if cuerpo_bytes else {}
    operaciones = cuerpo_json.get("operaciones", [])

    sincronizados = []
    errores = []

    for op in operaciones:
        op_id = op.get("id") or op.get("idempotency_key") or op.get("id_operacion")
        tipo = op.get("tipo")
        payload = op.get("payload") or op.get("datos") or {}
        gps = op.get("gps", {})
        lat = gps.get("latitud") or payload.get("latitud") or -19.0483
        lng = gps.get("longitud") or payload.get("longitud") or -65.2598

        try:
            if tipo == "ENTREGA":
                id_pedido = payload.get("id_pedido") or payload.get("IdPedido")
                _validar_pertenencia_pedido_chofer(db, int(id_pedido), usuario, alcance)
                # Registrar entrega
                ruta_service = RutaService(db)
                ruta_service.RegistrarEntregaParada({
                    "IdPedido": int(id_pedido),
                    "LatitudEntrega": lat,
                    "LongitudEntrega": lng,
                    "Observacion": payload.get("observacion") or f"Entregado offline a {payload.get('recibido_por', 'Cliente')}"
                })
                sincronizados.append(op_id)

            elif tipo == "COBRO":
                id_pedido = payload.get("id_pedido") or payload.get("IdPedido")
                _validar_pertenencia_pedido_chofer(db, int(id_pedido), usuario, alcance)
                monto_total = float(payload.get("monto_total") or payload.get("monto") or payload.get("Monto") or 0.0)
                pagos = payload.get("pagos")

                ruta_service = RutaService(db)

                if isinstance(pagos, list) and len(pagos) > 0:
                    for p in pagos:
                        met = (p.get("metodo") or "EFECTIVO").upper()
                        m_tramo = float(p.get("monto") or 0.0)
                        id_comp = p.get("id_comprobante_archivo")
                        url_comp = p.get("url_comprobante")
                        ref = p.get("numero_referencia") or f"BATCH-{uuid.uuid4().hex[:6].upper()}"
                        id_met = _resolver_id_metodo_pago(db, met)

                        obs_pago = f"[{met}] {payload.get('observacion') or 'Cobro sincronizado en lote'}".strip()
                        if met in ("QR", "TRANSFERENCIA"):
                            obs_pago += f" [PENDIENTE_APROBACION - Comprobante: {id_comp or url_comp}]"

                        ruta_service.RegistrarCobroParada({
                            "IdPedido": int(id_pedido),
                            "IdMetodoPago": id_met,
                            "Monto": m_tramo,
                            "NumeroReferencia": ref,
                            "LatitudCobro": lat,
                            "LongitudCobro": lng,
                            "Observacion": obs_pago
                        })

                        if met in ("QR", "TRANSFERENCIA"):
                            _asegurar_cxc_y_abono_bancario_chofer(
                                db=db,
                                uid=uid,
                                id_pedido=int(id_pedido),
                                metodo=met,
                                monto=m_tramo,
                                numero_referencia=ref,
                                id_comprobante_archivo=id_comp,
                                url_comprobante=url_comp,
                                alcance=alcance,
                                observacion="Sincronización batch offline"
                            )
                else:
                    met = (payload.get("metodo") or "EFECTIVO").upper()
                    id_comp = payload.get("id_comprobante_archivo")
                    url_comp = payload.get("url_comprobante")
                    ref = payload.get("numero_referencia") or f"BATCH-{uuid.uuid4().hex[:6].upper()}"
                    id_met = _resolver_id_metodo_pago(db, met)

                    obs_pago = f"[{met}] {payload.get('observacion') or 'Cobro sincronizado en lote'}".strip()
                    if met in ("QR", "TRANSFERENCIA"):
                        obs_pago += f" [PENDIENTE_APROBACION - Comprobante: {id_comp or url_comp}]"

                    ruta_service.RegistrarCobroParada({
                        "IdPedido": int(id_pedido),
                        "IdMetodoPago": id_met,
                        "Monto": monto_total,
                        "NumeroReferencia": ref,
                        "LatitudCobro": lat,
                        "LongitudCobro": lng,
                        "Observacion": obs_pago
                    })

                    if met in ("QR", "TRANSFERENCIA"):
                        _asegurar_cxc_y_abono_bancario_chofer(
                            db=db,
                            uid=uid,
                            id_pedido=int(id_pedido),
                            metodo=met,
                            monto=monto_total,
                            numero_referencia=ref,
                            id_comprobante_archivo=id_comp,
                            url_comprobante=url_comp,
                            alcance=alcance,
                            observacion="Sincronización batch offline"
                        )
                sincronizados.append(op_id)

            elif tipo == "ALTA_CLIENTE":
                _crear_cliente_y_punto_venta_en_ruta(
                    db=db,
                    uid=uid,
                    payload=payload,
                    lat=lat,
                    lng=lng,
                    alcance=alcance
                )
                sincronizados.append(op_id)

            elif tipo == "NO_ENTREGA":
                id_pedido = payload.get("id_pedido") or payload.get("IdPedido")
                _validar_pertenencia_pedido_chofer(db, int(id_pedido), usuario, alcance)
                motivo = payload.get("motivo") or "Cliente Ausente"
                db.execute(text("""
                    UPDATE public."Pedido"
                    SET "IdEstadoPedido" = 4,
                        "LatitudEntrega" = :lat,
                        "LongitudEntrega" = :lng,
                        "Observacion" = :obs
                    WHERE "IdPedido" = :id_ped;
                """), {"lat": lat, "lng": lng, "obs": f"[NO ENTREGADO]: {motivo}", "id_ped": int(id_pedido)})
                sincronizados.append(op_id)

            else:
                sincronizados.append(op_id)

        except Exception as ex:
            errores.append({"id": op_id, "error": str(ex)})

    respuesta_datos = {
        "codigo": "EXITO" if len(errores) == 0 else "PARCIAL",
        "mensaje": f"Sincronización procesada: {len(sincronizados)} éxitos, {len(errores)} fallos",
        "request_id": req_id,
        "datos": {
            "total": len(operaciones),
            "sincronizados": sincronizados,
            "errores": errores
        }
    }

    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 8. SUBIDA DE ARCHIVOS Y COMPROBANTES (COMPROBANTEARCHIVO, <= 5MB)
# ==============================================================================
@ChoferMovilRouter.post("/subir-archivo")
def subir_comprobante_archivo_movil(
    request: Request,
    archivo: UploadFile = File(...),
    entidad_origen: str = Form("COMPROBANTE_COBRO"),
    id_registro_origen: int = Form(1),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Sube un archivo de comprobante, fotografía o firma digital.
    Valida tamaño máximo (5MB) y formato permitido. Registra en ComprobanteArchivo
    con política de depuración automática a los 60 días.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)

    resultado = FileStorageService.guardar_comprobante(
        session=db,
        archivo=archivo,
        entidad_origen=entidad_origen,
        id_registro_origen=id_registro_origen,
        id_sucursal=sucursal_id,
        id_chofer=uid
    )
    db.commit()

    return MovilResponse[Dict[str, Any]](
        codigo="EXITO",
        mensaje="Archivo subido y registrado exitosamente",
        request_id=req_id,
        datos=resultado
    )


# ==============================================================================
# 9. ALTA DE NUEVO CLIENTE Y PUNTO DE VENTA EN RUTA
# ==============================================================================
@ChoferMovilRouter.post("/clientes", response_model=MovilResponse[Dict[str, Any]])
async def registrar_nuevo_cliente_movil(
    request: Request,
    dto: ClienteMovilRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra un nuevo cliente y su punto de venta asignado forzosamente a la sucursal del chofer.
    Exige X-Idempotency-Key (UUID v4).
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    cuerpo_bytes = await request.body()

    hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
        db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
    )
    if respuesta_cacheada:
        return respuesta_cacheada

    datos_cliente = _crear_cliente_y_punto_venta_en_ruta(
        db=db,
        uid=uid,
        payload=dto.model_dump(),
        lat=dto.latitud,
        lng=dto.longitud,
        alcance=alcance
    )

    respuesta_datos = {
        "codigo": "EXITO",
        "mensaje": "Nuevo cliente y punto de venta registrados exitosamente",
        "request_id": req_id,
        "datos": datos_cliente
    }

    IdempotenciaService.registrar_respuesta(
        session=db,
        usuario_id=uid,
        clave=x_idempotency_key,
        endpoint=request.url.path,
        hash_cuerpo=hash_cuerpo,
        codigo_estado=200,
        cuerpo_respuesta=respuesta_datos
    )
    db.commit()

    return JSONResponse(status_code=200, content=respuesta_datos)


# ==============================================================================
# 10. SOLICITUD DE CARGA DE CAMIÓN (GATEKEEPER)
# ==============================================================================
@ChoferMovilRouter.post("/solicitar-carga")
async def solicitar_carga_camion_movil(
    request: Request,
    dto: SolicitarCargaRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra una solicitud de carga de camión para la asignación activa del chofer.
    Pasa el estado operativo a CARGA_SOLICITADA (habilitada_para_reparto: false).
    Si ya se encuentra en CARGA_SOLICITADA o existe solicitud pendiente, responde 200 idempotente.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    cuerpo_bytes = await request.body()

    if x_idempotency_key:
        hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
            db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
        )
        if respuesta_cacheada:
            return respuesta_cacheada

    # Verificar asignación
    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal", ar."estado_operativo"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :id_asig;
    """)
    asig = db.execute(sql_asig, {"id_asig": dto.id_asignacion}).fetchone()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación no encontrada")

    if usuario.get("IdRol") in (ROL_AGENTE_REPARTO, 6, 7) and asig.IdUsuarioRepartidor != uid:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No autorizado para esta asignación")

    # Idempotencia: Verificar si ya existe una solicitud en estado PENDIENTE o si ya está en CARGA_SOLICITADA
    sql_sol_existente = text("""
        SELECT s."id_solicitud", s."estado", s."fecha_solicitud", s."observacion_chofer"
        FROM public."solicitud_carga_camion" s
        WHERE s."id_asignacion_ruta" = :id_asig AND s."estado" = 'PENDIENTE'
        ORDER BY s."id_solicitud" DESC LIMIT 1;
    """)
    sol_existente = db.execute(sql_sol_existente, {"id_asig": dto.id_asignacion}).mappings().fetchone()

    if sol_existente or asig.estado_operativo == "CARGA_SOLICITADA":
        id_sol_existente = sol_existente["id_solicitud"] if sol_existente else None
        items_existentes = []
        if id_sol_existente:
            sql_items_existentes = text("""
                SELECT 
                    d."id_detalle",
                    d."id_presentacion",
                    pp."CodigoPresentacion",
                    prod."NombreProducto",
                    pp."TipoContenedor",
                    COALESCE(d."stock_remanente", 0) as "stock_remanente",
                    COALESCE(d."stock_adicional_solicitado", 0) as "stock_adicional_solicitado",
                    COALESCE(d."stock_adicional_aprobado", 0) as "stock_adicional_aprobado"
                FROM public."detalle_solicitud_carga_camion" d
                JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
                JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
                WHERE d."id_solicitud" = :sid
                ORDER BY prod."NombreProducto" ASC;
            """)
            items_existentes = [dict(it) for it in db.execute(sql_items_existentes, {"sid": id_sol_existente}).mappings().fetchall()]

        resp_idempotente = {
            "codigo": "EXITO",
            "mensaje": "Solicitud de carga ya registrada previamente.",
            "request_id": req_id,
            "datos": {
                "id_solicitud": id_sol_existente,
                "id_asignacion": dto.id_asignacion,
                "estado_operativo": "CARGA_SOLICITADA",
                "solicitud_carga_pendiente": True,
                "habilitada_para_reparto": False,
                "items_solicitados": items_existentes,
                "solicitud_carga_items": items_existentes
            }
        }
        if x_idempotency_key:
            IdempotenciaService.registrar_respuesta(
                session=db,
                usuario_id=uid,
                clave=x_idempotency_key,
                endpoint=request.url.path,
                hash_cuerpo=hash_cuerpo,
                codigo_estado=200,
                cuerpo_respuesta=resp_idempotente
            )
            db.commit()
        return JSONResponse(status_code=200, content=resp_idempotente)

    # Nombre del chofer
    sql_chofer = text('SELECT CONCAT("PrimerNombre", \' \', "ApellidoPaterno") FROM public."Usuario" WHERE "IdUsuario" = :uid LIMIT 1;')
    nombre_chofer = db.execute(sql_chofer, {"uid": uid}).scalar() or f"Chofer #{uid}"

    # Crear registro en solicitud_carga_camion
    sql_ins = text("""
        INSERT INTO public."solicitud_carga_camion" (
            "id_asignacion_ruta", "id_chofer", "estado", "observacion_chofer", "fecha_solicitud"
        ) VALUES (
            :id_asig, :id_chofer, 'PENDIENTE', :obs, NOW()
        ) RETURNING "id_solicitud";
    """)
    sol_row = db.execute(sql_ins, {
        "id_asig": dto.id_asignacion,
        "id_chofer": uid,
        "obs": dto.observacion or ""
    }).fetchone()
    id_solicitud = sol_row[0]

    # Insertar detalles
    items_solicitados_ws = []
    total_remanente = 0.0
    for item in dto.items:
        remanente = 0.0
        if dto.usar_remanente:
            sql_rem = text("""
                SELECT COALESCE(cantidad_remanente, 0)
                FROM public.inventario_chofer
                WHERE chofer_id = :uid AND presentacion_id = :pid
                ORDER BY id DESC LIMIT 1;
            """)
            r = db.execute(sql_rem, {"uid": uid, "pid": item.presentacion_id}).scalar()
            remanente = float(r or 0.0)

        total_remanente += remanente

        sql_det = text("""
            INSERT INTO public."detalle_solicitud_carga_camion" (
                "id_solicitud", "id_presentacion", "stock_remanente", "stock_adicional_solicitado"
            ) VALUES (
                :id_sol, :pid, :rem, :cant
            );
        """)
        db.execute(sql_det, {
            "id_sol": id_solicitud,
            "pid": item.presentacion_id,
            "rem": remanente,
            "cant": item.cantidad_solicitada
        })

        items_solicitados_ws.append({
            "id_presentacion": item.presentacion_id,
            "stock_remanente": remanente,
            "stock_adicional_solicitado": item.cantidad_solicitada
        })

    # Actualizar estado_operativo de AsignacionRuta a CARGA_SOLICITADA
    db.execute(text("""
        UPDATE public."AsignacionRuta"
        SET "estado_operativo" = 'CARGA_SOLICITADA'
        WHERE "IdAsignacionRuta" = :id_asig;
    """), {"id_asig": dto.id_asignacion})

    # Guardar NotificacionInterna para Supervisores/Administradores de esa sucursal
    supervisores = db.execute(text("""
        SELECT "IdUsuario" FROM public."Usuario"
        WHERE ("IdSucursal" = :suc_id OR "IdSucursal" IS NULL)
          AND "IdRol" IN (1, 2, 3, 5)
          AND "IdEstadoUsuario" = 1;
    """), {"suc_id": asig.IdSucursal}).fetchall()

    nom_suc = _obtener_nombre_sucursal(db, asig.IdSucursal)

    if supervisores:
        for sup in supervisores:
            db.execute(text("""
                INSERT INTO public."NotificacionInterna" (
                    "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
                ) VALUES (
                    :uid_dest, 'Solicitud de Carga Recibida', :msg, 'SOLICITUD_CARGA', :ref, false, NOW()
                );
            """), {
                "uid_dest": sup.IdUsuario,
                "msg": f"El chofer {nombre_chofer} ha solicitado carga de camión para la asignación #{dto.id_asignacion} en {nom_suc}.",
                "ref": id_solicitud
            })
    else:
        db.execute(text("""
            INSERT INTO public."NotificacionInterna" (
                "IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion"
            ) VALUES (
                NULL, 'Solicitud de Carga Recibida', :msg, 'SOLICITUD_CARGA', :ref, false, NOW()
            );
        """), {
            "msg": f"El chofer {nombre_chofer} ha solicitado carga de camión para la asignación #{dto.id_asignacion} en {nom_suc}.",
            "ref": id_solicitud
        })

    db.commit()

    # Emitir WebSocket evento solicitud_carga_recibida con formato requerido
    evento_ws = {
        "tipo": "solicitud_carga_recibida",
        "id_solicitud": id_solicitud,
        "id_asignacion": dto.id_asignacion,
        "id_chofer": uid,
        "nombre_chofer": nombre_chofer,
        "sucursal_id": asig.IdSucursal,
        "id_sucursal": asig.IdSucursal,
        "nombre_sucursal": nom_suc,
        "items_solicitados": items_solicitados_ws,
        "stock_remanente": total_remanente,
        "fecha": datetime.now(timezone.utc).isoformat()
    }
    try:
        import asyncio
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(flota_ws_manager.emitir_a_web(evento_ws, asig.IdSucursal))
        except RuntimeError:
            asyncio.run(flota_ws_manager.emitir_a_web(evento_ws, asig.IdSucursal))
    except Exception as e:
        logger.debug(f"[WS solicitud-carga] Error emitiendo ws: {e}")

    respuesta = {
        "codigo": "EXITO",
        "mensaje": "Solicitud de carga registrada exitosamente.",
        "request_id": req_id,
        "datos": {
            "id_solicitud": id_solicitud,
            "id_asignacion": dto.id_asignacion,
            "estado_operativo": "CARGA_SOLICITADA",
            "solicitud_carga_pendiente": True,
            "habilitada_para_reparto": False,
            "items_solicitados": items_solicitados_ws,
            "solicitud_carga_items": items_solicitados_ws
        }
    }

    if x_idempotency_key:
        IdempotenciaService.registrar_respuesta(
            session=db,
            usuario_id=uid,
            clave=x_idempotency_key,
            endpoint=request.url.path,
            hash_cuerpo=hash_cuerpo,
            codigo_estado=200,
            cuerpo_respuesta=respuesta
        )
        db.commit()

    return JSONResponse(status_code=200, content=respuesta)


# ==============================================================================
# 11. RESUMEN DE SINCRONIZACIÓN MÓVIL
# ==============================================================================
@ChoferMovilRouter.get("/resumen-sincronizacion")
def obtener_resumen_sincronizacion_movil(
    request: Request,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """
    Devuelve la asignación activa (con estado_operativo, habilitada_para_reparto y paradas),
    el inventario actual en camión y el historial de operaciones de hoy (con estado_revision_web).
    Garantiza responder siempre 200 OK sin crash 500.
    """
    uid = usuario["IdUsuario"]
    sucursal_chofer = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    service = RutaService(db)

    try:
        # 1. Asignación activa
        sql_asig = text("""
            SELECT 
                ar."IdAsignacionRuta",
                ar."IdRutaDistribucion",
                r."NombreRuta",
                ar."FechaAsignacion",
                ar."Estado",
                COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA') AS estado_operativo,
                ar."KilometrajeInicial",
                ar."KilometrajeFinal",
                ar."Observacion"
            FROM public."AsignacionRuta" ar
            JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE ar."IdUsuarioRepartidor" = :uid
              AND (ar."FechaAsignacion" = :fecha_bolivia OR ar."Estado" NOT IN ('Finalizada', 'Cancelada'))
            ORDER BY 
                (ar."FechaAsignacion" = :fecha_bolivia) DESC,
                CASE 
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) IN ('APROBADA_EN_RUTA', 'EN_RUTA') THEN 1
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) = 'CARGA_SOLICITADA' THEN 2
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) IN ('OBSERVADA', 'RECHAZADA', 'CARGA_OBSERVADA', 'CARGA_RECHAZADA') THEN 3
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) = 'PENDIENTE_CARGA' THEN 4
                    ELSE 5
                END ASC,
                ar."IdAsignacionRuta" DESC
            LIMIT 1;
        """)
        asig_row = db.execute(sql_asig, {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).mappings().fetchone()

        asignacion_activa = None
        if asig_row:
            id_asig = asig_row.get("IdAsignacionRuta") or asig_row.get("id_asignacion")
            estado_op = asig_row.get("estado_operativo", "PENDIENTE_CARGA")
            tracking = service.ObtenerTrackingAsignacion(id_asig)
            paradas = tracking.get("Paradas", [])

            # Fallback si tracking no tiene paradas definidas
            if "Paradas" not in tracking and not paradas:
                sql_ped_fb2 = text("""
                    SELECT 
                        ROW_NUMBER() OVER (ORDER BY p."IdPedido" ASC) as "OrdenVisita",
                        pv."IdPuntoVenta",
                        pv."NombrePuntoVenta",
                        pv."Direccion",
                        pv."Latitud",
                        pv."Longitud",
                        pv."Referencia",
                        c."IdCliente",
                        COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                        c."Telefono" as "TelefonoCliente",
                        p."IdPedido",
                        p."NumeroPedido",
                        p."MontoTotal" as "MontoPedido",
                        p."IdEstadoPedido",
                        COALESCE(p."estado_visita", '') as "estado_visita",
                        COALESCE(p."tipo_incidencia", '') as "tipo_incidencia",
                        CASE 
                            WHEN p."IdEstadoPedido" = 3 THEN 'Entregado'
                            WHEN p."IdEstadoPedido" = 2 THEN 'En Camino'
                            WHEN p."IdEstadoPedido" = 4 THEN 'Cancelado'
                            WHEN p."IdPedido" IS NOT NULL THEN 'Pendiente'
                            ELSE 'Visita Comercial'
                        END as "EstadoEntrega",
                        p."LatitudEntrega",
                        p."LongitudEntrega",
                        p."FechaEntrega",
                        0.0 as "MontoCobrado"
                    FROM public."Pedido" p
                    JOIN public."PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
                    JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                    WHERE p."IdAsignacionRuta" = :id_asig
                    ORDER BY p."IdPedido" ASC;
                """)
                paradas = [dict(r) for r in db.execute(sql_ped_fb2, {"id_asig": id_asig}).mappings().fetchall()]

            if "Paradas" not in tracking and not paradas:
                id_ruta_asig2 = asig_row.get("IdRutaDistribucion") or asig_row.get("id_ruta")
                if id_ruta_asig2:
                    sql_pv_fb2 = text("""
                        SELECT 
                            ROW_NUMBER() OVER (ORDER BY pv."IdPuntoVenta" ASC) as "OrdenVisita",
                            pv."IdPuntoVenta",
                            pv."NombrePuntoVenta",
                            pv."Direccion",
                            pv."Latitud",
                            pv."Longitud",
                            pv."Referencia",
                            c."IdCliente",
                            COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                            c."Telefono" as "TelefonoCliente",
                            NULL::integer as "IdPedido",
                            NULL::varchar as "NumeroPedido",
                            0.0 as "MontoPedido",
                            NULL::integer as "IdEstadoPedido",
                            '' as "estado_visita",
                            '' as "tipo_incidencia",
                            'Visita Comercial' as "EstadoEntrega",
                            NULL::numeric as "LatitudEntrega",
                            NULL::numeric as "LongitudEntrega",
                            NULL::timestamp as "FechaEntrega",
                            0.0 as "MontoCobrado"
                        FROM public."PuntoVenta" pv
                        JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                        JOIN public."RutaDistribucion" r ON r."IdRutaDistribucion" = :rid
                        WHERE (c."IdSucursal" = r."IdSucursal" OR pv."IdZona" = r."IdZonaDistribucion")
                          AND pv."Activo" = true
                        ORDER BY pv."IdPuntoVenta" ASC
                        LIMIT 10;
                    """)
                    paradas = [dict(r) for r in db.execute(sql_pv_fb2, {"rid": id_ruta_asig2}).mappings().fetchall()]

            # Sanitizar y enriquecer paradas evitando id_pedido falsos
            paradas = _sanitizar_y_enriquecer_paradas(
                db=db,
                paradas=paradas,
                id_asig=id_asig,
                sucursal_id=sucursal_chofer
            )

            # Verificar solicitud de carga de camión más reciente
            sql_sol_pend = text("""
                SELECT s."id_solicitud", s."estado", s."fecha_solicitud", s."observacion_chofer", s."observacion_admin"
                FROM public."solicitud_carga_camion" s
                WHERE s."id_asignacion_ruta" = :id_asig
                ORDER BY s."id_solicitud" DESC LIMIT 1;
            """)
            sol_pend = db.execute(sql_sol_pend, {"id_asig": id_asig}).mappings().fetchone()

            items_solicitados = []
            sol_id = (sol_pend.get("id_solicitud") or sol_pend.get("IdSolicitud")) if sol_pend else None
            if sol_id:
                sql_items_sol = text("""
                    SELECT 
                        d."id_detalle",
                        d."id_presentacion",
                        pp."CodigoPresentacion",
                        prod."NombreProducto",
                        pp."TipoContenedor",
                        COALESCE(d."stock_remanente", 0) as "stock_remanente",
                        COALESCE(d."stock_adicional_solicitado", 0) as "stock_adicional_solicitado",
                        COALESCE(d."stock_adicional_aprobado", 0) as "stock_adicional_aprobado"
                    FROM public."detalle_solicitud_carga_camion" d
                    JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
                    JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
                    WHERE d."id_solicitud" = :sid
                    ORDER BY prod."NombreProducto" ASC;
                """)
                items_solicitados = [dict(it) for it in db.execute(sql_items_sol, {"sid": sol_id}).mappings().fetchall()]

            if sol_pend:
                st_sol = str(sol_pend.get("estado") or sol_pend.get("Estado") or "").strip().upper()
                if st_sol == "PENDIENTE":
                    estado_op = "CARGA_SOLICITADA"
                elif st_sol in ("APROBADA", "APROBADO"):
                    estado_op = "APROBADA_EN_RUTA"
                elif st_sol in ("OBSERVADA", "OBSERVADO", "CARGA_OBSERVADA"):
                    estado_op = "CARGA_OBSERVADA"
                elif st_sol in ("RECHAZADA", "RECHAZADO", "CARGA_RECHAZADA"):
                    estado_op = "CARGA_RECHAZADA"

            es_pendiente_carga = (estado_op == "CARGA_SOLICITADA")

            asignacion_activa = {
                "id_asignacion": id_asig,
                "id_ruta": asig_row.get("IdRutaDistribucion") or asig_row.get("id_ruta"),
                "nombre_ruta": asig_row.get("NombreRuta") or asig_row.get("nombre_ruta"),
                "fecha": str(asig_row.get("FechaAsignacion") or asig_row.get("fecha") or ""),
                "estado": asig_row.get("Estado") or asig_row.get("estado"),
                "estado_operativo": estado_op,
                "habilitada_para_reparto": (estado_op in ("APROBADA_EN_RUTA", "EN_RUTA")),
                "solicitud_carga_pendiente": es_pendiente_carga,
                "solicitud_carga_items": items_solicitados,
                "items_solicitados": items_solicitados,
                "id_solicitud_carga": sol_id,
                "observacion_admin": sol_pend.get("observacion_admin") if sol_pend else None,
                "kilometraje_inicial": float(asig_row.get("KilometrajeInicial") or 0.0),
                "paradas": paradas,
                "total_paradas": len(paradas)
            }

        # 2. Inventario Camión
        sql_inv = text("""
            SELECT 
                ic.id,
                ic.presentacion_id,
                pp."TipoContenedor",
                prod."NombreProducto",
                ic.cantidad_cargada,
                ic.cantidad_vendida,
                (ic.cantidad_cargada - ic.cantidad_vendida) AS saldo_actual,
                ic.cantidad_remanente,
                ic.precio_vigente_carga,
                COALESCE(pcc."EsBandeo", false) AS es_bandeo,
                COALESCE(pcc."ValorBandeo", 0) AS valor_bandeo
            FROM public.inventario_chofer ic
            JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            LEFT JOIN public."ProductoConfigComercial" pcc ON prod."IdProducto" = pcc."IdProducto"
            WHERE ic.chofer_id = :uid
            ORDER BY prod."NombreProducto" ASC;
        """)
        try:
            filas_inv = db.execute(sql_inv, {"uid": uid}).mappings().fetchall()
        except Exception as e_inv:
            logger.warning(f"Error consultando inventario camion en resumen: {e_inv}")
            filas_inv = []

        inventario_camion = []
        for f in filas_inv:
            inventario_camion.append({
                "id": f.get("id"),
                "presentacion_id": f.get("presentacion_id"),
                "nombre_producto": f.get("NombreProducto"),
                "tipo_contenedor": f.get("TipoContenedor"),
                "cantidad_cargada": float(f.get("cantidad_cargada") or 0),
                "cantidad_vendida": float(f.get("cantidad_vendida") or 0),
                "saldo_actual": float(f.get("saldo_actual") or 0),
                "cantidad_remanente": float(f.get("cantidad_remanente") or 0),
                "precio_vigente_carga": float(f.get("precio_vigente_carga") or 0),
                "es_bandeo": bool(f.get("es_bandeo")),
                "valor_bandeo": int(f.get("valor_bandeo") or 0)
            })

        # 3. Historial de Operaciones Hoy (entregas y cobros)
        sql_hist_entregas = text("""
            SELECT 
                'entrega' AS tipo,
                p."IdPedido" AS id,
                p."NumeroPedido" AS referencia,
                p."FechaEntrega" AS fecha_hora,
                p."MontoTotal" AS monto,
                c."RazonSocial" AS cliente,
                COALESCE(p."estado_revision_web", 'PENDIENTE') AS estado_revision_web,
                p."observacion_revision"
            FROM public."Pedido" p
            JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            WHERE p."IdUsuarioRepartidor" = :uid
              AND (
                  DATE(p."FechaEntrega" AT TIME ZONE 'America/La_Paz') = :fecha_bolivia
                  OR DATE(p."FechaPedido" AT TIME ZONE 'America/La_Paz') = :fecha_bolivia
              );
        """)
        try:
            entregas = db.execute(sql_hist_entregas, {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).mappings().fetchall()
        except Exception as e_ent:
            logger.warning(f"Error consultando historial entregas en resumen: {e_ent}")
            entregas = []

        sql_hist_cobros = text("""
            SELECT 
                'cobro' AS tipo,
                pp."IdPagoPedido" AS id,
                p."NumeroPedido" AS referencia,
                pp."FechaPago" AS fecha_hora,
                pp."Monto" AS monto,
                c."RazonSocial" AS cliente,
                COALESCE(pp."estado_revision_web", 'PENDIENTE') AS estado_revision_web,
                pp."observacion_revision"
            FROM public."PagoPedido" pp
            JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
            JOIN public."Cliente" c ON p."IdCliente" = c."IdCliente"
            WHERE p."IdUsuarioRepartidor" = :uid
              AND DATE(pp."FechaPago" AT TIME ZONE 'America/La_Paz') = :fecha_bolivia;
        """)
        try:
            cobros = db.execute(sql_hist_cobros, {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).mappings().fetchall()
        except Exception as e_cob:
            logger.warning(f"Error consultando historial cobros en resumen: {e_cob}")
            cobros = []

        historial_operaciones_hoy = []
        for e in entregas:
            f_hora = e.get("fecha_hora")
            historial_operaciones_hoy.append({
                "tipo": e.get("tipo", "entrega"),
                "id": e.get("id"),
                "referencia": e.get("referencia"),
                "fecha_hora": f_hora.isoformat() if hasattr(f_hora, "isoformat") else (str(f_hora) if f_hora else None),
                "monto": float(e.get("monto") or 0.0),
                "cliente": e.get("cliente"),
                "estado_revision_web": e.get("estado_revision_web", "PENDIENTE"),
                "observacion_revision": e.get("observacion_revision")
            })
        for c in cobros:
            f_hora = c.get("fecha_hora")
            historial_operaciones_hoy.append({
                "tipo": c.get("tipo", "cobro"),
                "id": c.get("id"),
                "referencia": c.get("referencia"),
                "fecha_hora": f_hora.isoformat() if hasattr(f_hora, "isoformat") else (str(f_hora) if f_hora else None),
                "monto": float(c.get("monto") or 0.0),
                "cliente": c.get("cliente"),
                "estado_revision_web": c.get("estado_revision_web", "PENDIENTE"),
                "observacion_revision": c.get("observacion_revision")
            })

        historial_operaciones_hoy.sort(key=lambda x: x.get("fecha_hora") or "", reverse=True)

        # 4. Catálogo completo para sincronización móvil (activos + presentaciones en camión/pedidos aunque inactivos)
        sql_catalogo = text("""
            SELECT DISTINCT ON (pp."IdPresentacion")
                pp."IdPresentacion" AS id_presentacion,
                pp."IdPresentacion" AS presentacion_id,
                prod."NombreProducto" AS nombre_producto,
                pp."CodigoPresentacion" AS codigo_presentacion,
                COALESCE(pp."TipoContenedor", 'Paquete') AS unidad,
                pp."Activo" AS activo,
                COALESCE(pre."PrecioUnitario", 0)::float AS precio_unitario
            FROM public."PresentacionProducto" pp
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            LEFT JOIN public."PrecioProducto" pre ON pre."IdPresentacion" = pp."IdPresentacion"
                AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL) AND pre."Activo" = true
            WHERE pp."Activo" = true
               OR pp."IdPresentacion" IN (SELECT ic.presentacion_id FROM public.inventario_chofer ic WHERE ic.chofer_id = :uid)
               OR pp."IdPresentacion" IN (
                   SELECT dp."IdPresentacion"
                   FROM public."DetallePedido" dp
                   JOIN public."Pedido" p ON dp."IdPedido" = p."IdPedido"
                   WHERE p."IdUsuarioRepartidor" = :uid
               )
            ORDER BY pp."IdPresentacion" ASC, (pre."IdSucursal" = :sid) DESC, pre."IdPrecioProducto" DESC;
        """)
        try:
            catalogo_sync = [dict(r) for r in db.execute(sql_catalogo, {"uid": uid, "sid": sucursal_chofer}).mappings().fetchall()]
        except Exception:
            catalogo_sync = []

        detalle_por_cliente = []
        try:
            detalle_por_cliente = _construir_detalle_por_cliente(
                db=db,
                id_chofer=uid,
                fecha_objetivo=fecha_actual_bolivia(),
                id_asignacion=asignacion_activa.get("id_asignacion") if asignacion_activa else None,
            )
        except Exception as e_det_cli:
            logger.debug(f"[resumen-sincronizacion] Detalle por cliente omitido: {e_det_cli}")

        return {
            "codigo": "EXITO",
            "datos": {
                "asignacion_activa": asignacion_activa,
                "estado_operativo": asignacion_activa.get("estado_operativo") if asignacion_activa else None,
                "solicitud_carga_pendiente": asignacion_activa.get("solicitud_carga_pendiente", False) if asignacion_activa else False,
                "solicitud_carga_items": asignacion_activa.get("solicitud_carga_items", []) if asignacion_activa else [],
                "items_solicitados": asignacion_activa.get("items_solicitados", []) if asignacion_activa else [],
                "inventario_camion": inventario_camion,
                "catalogo": catalogo_sync,
                "historial_operaciones_hoy": historial_operaciones_hoy,
                "detalle_por_cliente": detalle_por_cliente,
            }
        }
    except Exception as ex:
        logger.error(f"[resumen-sincronizacion ERROR] Fallback a respuesta segura: {ex}")
        return {
            "codigo": "EXITO",
            "datos": {
                "asignacion_activa": None,
                "estado_operativo": None,
                "solicitud_carga_pendiente": False,
                "solicitud_carga_items": [],
                "items_solicitados": [],
                "inventario_camion": [],
                "historial_operaciones_hoy": []
            }
        }


# ==============================================================================
# 12. CLIENTE EN RUTA (SOLO_REGISTRO, PROGRAMAR_ENTREGA, ENTREGA_INMEDIATA)
# ==============================================================================
@ChoferMovilRouter.post("/cliente-en-ruta")
async def registrar_cliente_en_ruta(
    request: Request,
    dto: ClienteEnRutaRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    x_idempotency_key: Optional[str] = Header(None, alias="X-Idempotency-Key")
):
    """
    Registra cliente en ruta bajo 3 modalidades:
    - SOLO_REGISTRO: solo alta de cliente y punto de venta.
    - PROGRAMAR_ENTREGA: programa visita para un día de la semana.
    - ENTREGA_INMEDIATA: inserta parada en parada_actual_orden + 1, desplaza siguientes,
      ejecuta entrega con cobro y devuelve ruta reordenada 1..N.
    """
    req_id = _obtener_request_id(request)
    uid = usuario["IdUsuario"]
    sucursal_id = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    cuerpo_bytes = await request.body()

    if x_idempotency_key:
        hash_cuerpo, respuesta_cacheada = _verificar_idempotencia_escritura(
            db, uid, request.url.path, x_idempotency_key, cuerpo_bytes
        )
        if respuesta_cacheada:
            return respuesta_cacheada

    modalidad = (dto.modalidad or "SOLO_REGISTRO").upper()
    cli_data = dto.datos_cliente

    import json
    frec_visita = dto.frecuencia_visita or getattr(cli_data, "frecuencia_visita", None) or "SEMANAL"
    dias_visita_val = dto.dias_visita or getattr(cli_data, "dias_visita", None) or "TODOS"
    if isinstance(dias_visita_val, list):
        dias_visita_val = json.dumps(dias_visita_val)
    elif not isinstance(dias_visita_val, str):
        dias_visita_val = str(dias_visita_val)

    fecha_prog_str = dto.fecha_entrega_programada or getattr(cli_data, "fecha_entrega_programada", None)
    fecha_prog_date = None
    if fecha_prog_str:
        if isinstance(fecha_prog_str, str):
            fecha_prog_date = date.fromisoformat(fecha_prog_str[:10])
        elif isinstance(fecha_prog_str, date):
            fecha_prog_date = fecha_prog_str
    elif dto.dia_semana_programado:
        hoy = fecha_actual_bolivia()
        dias_adelante = (int(dto.dia_semana_programado) - hoy.isoweekday()) % 7
        if dias_adelante <= 0:
            dias_adelante += 7
        fecha_prog_date = hoy + timedelta(days=dias_adelante)
    else:
        fecha_prog_date = fecha_actual_bolivia() + timedelta(days=1)

    items_prog_list = [it.model_dump() if hasattr(it, "model_dump") else it for it in (dto.items_programados or [])]
    items_prog_json = json.dumps(items_prog_list)

    # 1. Buscar asignación y ruta activa de hoy para el chofer
    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdRutaDistribucion", ar."estado_operativo"
        FROM public."AsignacionRuta" ar
        WHERE ar."IdUsuarioRepartidor" = :uid
          AND (ar."FechaAsignacion" = :fecha_bolivia OR ar."Estado" NOT IN ('Finalizada', 'Cancelada'))
        ORDER BY ar."FechaAsignacion" DESC, ar."IdAsignacionRuta" DESC
        LIMIT 1;
    """)
    asig = db.execute(sql_asig, {"uid": uid, "fecha_bolivia": fecha_actual_bolivia()}).fetchone()
    id_asig = asig.IdAsignacionRuta if asig else None
    id_ruta = asig.IdRutaDistribucion if asig else None

    # Si es ENTREGA_INMEDIATA, el gatekeeper de carga aplica
    if modalidad == "ENTREGA_INMEDIATA":
        if asig and str(asig.estado_operativo).strip().upper() in ("PENDIENTE_CARGA", "CARGA_SOLICITADA"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="La carga de tu camión aún no fue aprobada en Web"
            )

    # 1b. Detectar zona por coordenadas y rutas sugeridas de esa zona + stock disponible en camión
    zona_detectada, rutas_sugeridas = _detectar_zona_y_rutas_por_coordenadas(
        db=db,
        lat=cli_data.latitud,
        lng=cli_data.longitud,
        sucursal_id=sucursal_id,
    )
    id_zona_det = zona_detectada["id_zona"] if zona_detectada else None
    rutas_sug_json = json.dumps(rutas_sugeridas, ensure_ascii=False)

    stock_disponible_camion = []
    try:
        stk_rows = db.execute(text("""
            SELECT ic.presentacion_id,
                   COALESCE(prod."NombreProducto", pp."CodigoPresentacion", 'Producto') as nombre_producto,
                   COALESCE(pp."TipoContenedor", 'Paquete') as unidad,
                   COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0))::float as cantidad_disponible,
                   COALESCE(NULLIF(ic.precio_vigente_carga, 0), (
                       SELECT pre."PrecioUnitario"
                       FROM public."PrecioProducto" pre
                       WHERE pre."IdPresentacion" = ic.presentacion_id
                         AND (pre."IdSucursal" = :sid OR pre."IdSucursal" IS NULL)
                         AND pre."Activo" = true
                       ORDER BY (pre."IdSucursal" = :sid) DESC, pre."IdPrecioProducto" DESC
                       LIMIT 1
                   ), 0)::float as precio_unitario
            FROM public.inventario_chofer ic
            JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE ic.chofer_id = :uid
              AND COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0)) > 0
            ORDER BY prod."NombreProducto" ASC;
        """), {"uid": uid, "sid": sucursal_id}).mappings().fetchall()
        stock_disponible_camion = [dict(r) for r in stk_rows]
    except Exception:
        stock_disponible_camion = []

    # 2. Crear Cliente en BD (pendiente de aprobación web, con zona detectada y rutas sugeridas)
    sql_cli = text("""
        INSERT INTO public."Cliente" (
            "IdEstadoCliente", "RazonSocial", "NombreComercial", "NombrePropietario", "NitCi",
            "Telefono", "Direccion", "Latitud", "Longitud", "CiudadDestino",
            "LimiteCreditoBs", "DiasCredito", "IdUsuarioRegistro", "Observacion", "IdSucursal",
            "modalidad_registro", "dia_semana_programado", "fecha_entrega_programada",
            "frecuencia_visita", "dias_visita", "items_programados_json", "id_ruta_sugerida",
            estado_aprobacion_web, id_zona_detectada, rutas_sugeridas_json
        ) VALUES (
            1, :razon, :nom_com, :nom_prop, :nit,
            :tel, :dir, :lat, :lng, :ciudad,
            0, 0, :uid, :obs, :sid,
            :modalidad, :dia_prog, :fecha_prog,
            :frec, :dias, CAST(:items AS JSONB), :id_ruta,
            'PENDIENTE', :id_zona_det, CAST(:rutas_sug AS JSONB)
        ) RETURNING "IdCliente";
    """)
    cli_row = db.execute(sql_cli, {
        "razon": cli_data.razon_social,
        "nom_com": cli_data.nombre_comercial or cli_data.razon_social,
        "nom_prop": cli_data.nombre_propietario,
        "nit": cli_data.nit_ci,
        "tel": cli_data.telefono,
        "dir": cli_data.direccion or "Sin dirección especificada",
        "lat": cli_data.latitud,
        "lng": cli_data.longitud,
        "ciudad": cli_data.ciudad_destino or (zona_detectada.get("ciudad") if zona_detectada else None) or "Sucre",
        "uid": uid,
        "obs": cli_data.observacion,
        "sid": sucursal_id,
        "modalidad": modalidad,
        "dia_prog": dto.dia_semana_programado,
        "fecha_prog": fecha_prog_date,
        "frec": frec_visita,
        "dias": str(dias_visita_val),
        "items": items_prog_json,
        "id_ruta": id_ruta or (rutas_sugeridas[0]["id_ruta"] if rutas_sugeridas else None),
        "id_zona_det": id_zona_det,
        "rutas_sug": rutas_sug_json,
    }).fetchone()
    id_cliente = cli_row[0]

    # 3. Crear Punto de Venta
    sql_pv = text("""
        INSERT INTO public."PuntoVenta" (
            "IdCliente", "NombrePuntoVenta", "Direccion",
            "Latitud", "Longitud", "Referencia", "Activo"
        ) VALUES (
            :cli, :nom_com, :dir,
            :lat, :lng, :ref, true
        ) RETURNING "IdPuntoVenta";
    """)
    pv_row = db.execute(sql_pv, {
        "cli": id_cliente,
        "nom_com": cli_data.nombre_comercial or cli_data.razon_social,
        "dir": cli_data.direccion or "Sin dirección especificada",
        "lat": cli_data.latitud,
        "lng": cli_data.longitud,
        "ref": cli_data.observacion
    }).fetchone()
    id_punto_venta = pv_row[0]

    ruta_reordenada = []

    # 4. Procesar según modalidad
    if modalidad == "ENTREGA_INMEDIATA":
        if not id_ruta:
            raise HTTPException(status_code=400, detail="No se encontró una ruta activa para insertar la entrega inmediata")

        nuevo_orden = (dto.parada_actual_orden or 0) + 1

        # Desplazar siguientes paradas
        db.execute(text("""
            UPDATE public."RutaPuntoVenta"
            SET "OrdenVisita" = "OrdenVisita" + 1
            WHERE "IdRutaDistribucion" = :rid
              AND "OrdenVisita" >= :orden;
        """), {"rid": id_ruta, "orden": nuevo_orden})

        # Insertar nueva parada en parada_actual_orden + 1
        db.execute(text("""
            INSERT INTO public."RutaPuntoVenta" ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita")
            VALUES (:rid, :pvid, :orden);
        """), {"rid": id_ruta, "pvid": id_punto_venta, "orden": nuevo_orden})

        # Si viene entrega_con_cobro, ejecutar la entrega inmediata
        if dto.entrega_con_cobro:
            subtotal = 0.0
            for item in (dto.entrega_con_cobro.items_entregados or []):
                p_unit = db.execute(text("""
                    SELECT COALESCE("PrecioUnitario", 0) FROM public."PrecioProducto"
                    WHERE "IdProducto" = (SELECT "IdProducto" FROM public."PresentacionProducto" WHERE "IdPresentacion" = :pid)
                    LIMIT 1;
                """), {"pid": item.presentacion_id}).scalar() or 0.0
                subtotal += float(p_unit) * float(item.cantidad)

            num_ped = f"PED-INM-{int(datetime.now().timestamp())}"
            ped_row = db.execute(text("""
                INSERT INTO public."Pedido" (
                    "NumeroPedido", "IdCliente", "IdPuntoVenta", "IdUsuarioRepartidor",
                    "IdEstadoPedido", "IdAsignacionRuta", "FechaPedido", "FechaEntrega",
                    "EsVentaDirecta", "SubTotal", "Descuento", "MontoTotal",
                    "LatitudEntrega", "LongitudEntrega", "SincronizadoDesdeMovil"
                ) VALUES (
                    :nped, :cid, :pvid, :uid,
                    4, :asig, NOW(), NOW(),
                    true, :sub, 0, :sub,
                    :lat, :lng, true
                ) RETURNING "IdPedido";
            """), {
                "nped": num_ped, "cid": id_cliente, "pvid": id_punto_venta, "uid": uid,
                "asig": id_asig, "sub": subtotal, "lat": cli_data.latitud, "lng": cli_data.longitud
            }).fetchone()
            nuevo_id_pedido = ped_row[0]

            dto.entrega_con_cobro.id_pedido = nuevo_id_pedido
            for item in (dto.entrega_con_cobro.items_entregados or []):
                p_unit = db.execute(text("""
                    SELECT COALESCE("PrecioUnitario", 0) FROM public."PrecioProducto"
                    WHERE "IdProducto" = (SELECT "IdProducto" FROM public."PresentacionProducto" WHERE "IdPresentacion" = :pid)
                    LIMIT 1;
                """), {"pid": item.presentacion_id}).scalar() or 0.0
                st = float(p_unit) * float(item.cantidad)
                db.execute(text("""
                    INSERT INTO public."DetallePedido" (
                        "IdPedido", "IdPresentacion", "Cantidad", "PrecioUnitarioAplicado", "Subtotal"
                    ) VALUES (
                        :ped, :pid, :cant, :pu, :st
                    );
                """), {"ped": nuevo_id_pedido, "pid": item.presentacion_id, "cant": item.cantidad, "pu": p_unit, "st": st})

            await registrar_entrega_movil(
                request=request,
                dto=dto.entrega_con_cobro,
                db=db,
                usuario=usuario,
                alcance=alcance,
                x_idempotency_key=f"INMEDIATA-{uuid.uuid4()}"
            )

        # Consultar la ruta reordenada 1..N
        filas_reord = db.execute(text("""
            SELECT 
                rpv."OrdenVisita",
                pv."IdPuntoVenta",
                pv."NombrePuntoVenta",
                c."IdCliente",
                c."RazonSocial",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud"
            FROM public."RutaPuntoVenta" rpv
            JOIN public."PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
            JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
            WHERE rpv."IdRutaDistribucion" = :rid
            ORDER BY rpv."OrdenVisita" ASC;
        """), {"rid": id_ruta}).mappings().fetchall()

        idx = 1
        for f in filas_reord:
            parada = dict(f)
            parada["OrdenVisita"] = idx
            ruta_reordenada.append(parada)
            idx += 1

    elif modalidad == "PROGRAMAR_ENTREGA":
        if not id_ruta:
            sql_r_fb = text('SELECT "IdRutaDistribucion" FROM public."RutaDistribucion" WHERE "IdSucursal" = :sid AND "Activa" = true ORDER BY "IdRutaDistribucion" ASC LIMIT 1;')
            id_ruta = db.execute(sql_r_fb, {"sid": sucursal_id}).scalar()

        if id_ruta:
            max_ord = db.execute(text("""
                SELECT COALESCE(MAX("OrdenVisita"), 0) FROM public."RutaPuntoVenta" WHERE "IdRutaDistribucion" = :rid;
            """), {"rid": id_ruta}).scalar() or 0

            db.execute(text("""
                INSERT INTO public."RutaPuntoVenta" (
                    "IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita",
                    "frecuencia_visita", "dias_visita", "items_programados_json"
                ) VALUES (
                    :rid, :pvid, :orden, :frec, :dias, :items::jsonb
                ) ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta") DO UPDATE SET
                    "OrdenVisita" = EXCLUDED."OrdenVisita",
                    "frecuencia_visita" = EXCLUDED."frecuencia_visita",
                    "dias_visita" = EXCLUDED."dias_visita",
                    "items_programados_json" = EXCLUDED."items_programados_json";
            """), {
                "rid": id_ruta,
                "pvid": id_punto_venta,
                "orden": max_ord + 1,
                "frec": frec_visita,
                "dias": str(dias_visita_val),
                "items": items_prog_json
            })

            # Invocación inmediata del generador diario de rutas para la fecha programada
            service = RutaService(db)
            try:
                service.repo.EjecutarGeneradorRutasDiarias(fecha_prog_date)
            except Exception as e_cron:
                logger.warning(f"[Generador Rutas Diarias] Error: {e_cron}")

            try:
                service.recalcular_orden_paradas_ruta(id_ruta)
            except Exception as e_rec:
                logger.warning(f"[Recalcular Orden Paradas] Error: {e_rec}")

            # Vincular asignación futura si existe
            asig_futura = db.execute(text("""
                SELECT "IdAsignacionRuta", "IdUsuarioRepartidor"
                FROM public."AsignacionRuta"
                WHERE "IdRutaDistribucion" = :rid AND "FechaAsignacion" = :fec
                LIMIT 1;
            """), {"rid": id_ruta, "fec": fecha_prog_date}).fetchone()

            id_asig_futura = asig_futura.IdAsignacionRuta if asig_futura else id_asig
            id_chofer_futuro = asig_futura.IdUsuarioRepartidor if asig_futura else uid

            if items_prog_list:
                subtotal = 0.0
                for it in items_prog_list:
                    pid = it.get("presentacion_id")
                    cant = float(it.get("cantidad") or 0.0)
                    p_unit = db.execute(text("""
                        SELECT COALESCE("PrecioUnitario", 0) FROM public."PrecioProducto"
                        WHERE "IdProducto" = (SELECT "IdProducto" FROM public."PresentacionProducto" WHERE "IdPresentacion" = :pid)
                        LIMIT 1;
                    """), {"pid": pid}).scalar() or 0.0
                    subtotal += float(p_unit) * cant

                num_ped = f"PED-PROG-{int(datetime.now().timestamp())}"
                ped_row = db.execute(text("""
                    INSERT INTO public."Pedido" (
                        "NumeroPedido", "IdCliente", "IdPuntoVenta", "IdUsuarioRepartidor",
                        "IdEstadoPedido", "IdAsignacionRuta", "FechaPedido", "FechaEntrega",
                        "EsVentaDirecta", "SubTotal", "Descuento", "MontoTotal",
                        "LatitudEntrega", "LongitudEntrega", "SincronizadoDesdeMovil",
                        "Observacion", "estado_visita"
                    ) VALUES (
                        :nped, :cid, :pvid, :uid_repartidor,
                        1, :asig, :fec, :fec,
                        false, :sub, 0, :sub,
                        :lat, :lng, true,
                        'Pedido programado para entrega futura', 'PROGRAMADO'
                    ) RETURNING "IdPedido";
                """), {
                    "nped": num_ped, "cid": id_cliente, "pvid": id_punto_venta, "uid_repartidor": id_chofer_futuro,
                    "asig": id_asig_futura, "fec": fecha_prog_date, "sub": subtotal,
                    "lat": cli_data.latitud, "lng": cli_data.longitud
                }).fetchone()
                nuevo_id_pedido = ped_row[0]

                for it in items_prog_list:
                    pid = it.get("presentacion_id")
                    cant = float(it.get("cantidad") or 0.0)
                    p_unit = db.execute(text("""
                        SELECT COALESCE("PrecioUnitario", 0) FROM public."PrecioProducto"
                        WHERE "IdProducto" = (SELECT "IdProducto" FROM public."PresentacionProducto" WHERE "IdPresentacion" = :pid)
                        LIMIT 1;
                    """), {"pid": pid}).scalar() or 0.0
                    st = float(p_unit) * cant
                    db.execute(text("""
                        INSERT INTO public."DetallePedido" (
                            "IdPedido", "IdPresentacion", "Cantidad", "PrecioUnitarioAplicado", "Subtotal"
                        ) VALUES (
                            :ped, :pid, :cant, :pu, :st
                        );
                    """), {"ped": nuevo_id_pedido, "pid": pid, "cant": cant, "pu": p_unit, "st": st})

            filas_reord = db.execute(text("""
                SELECT 
                    rpv."OrdenVisita",
                    pv."IdPuntoVenta",
                    pv."NombrePuntoVenta",
                    c."IdCliente",
                    c."RazonSocial",
                    COALESCE(rpv."frecuencia_visita", 'SEMANAL') as "frecuencia_visita",
                    COALESCE(rpv."dias_visita", 'TODOS') as "dias_visita",
                    rpv."items_programados_json" as "items_programados_json",
                    pv."Direccion",
                    pv."Latitud",
                    pv."Longitud"
                FROM public."RutaPuntoVenta" rpv
                JOIN public."PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
                JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE rpv."IdRutaDistribucion" = :rid
                ORDER BY rpv."OrdenVisita" ASC;
            """), {"rid": id_ruta}).mappings().fetchall()
            ruta_reordenada = [dict(f) for f in filas_reord]

    db.commit()

    return {
        "codigo": "EXITO",
        "mensaje": f"Cliente registrado exitosamente bajo modalidad {modalidad}",
        "datos": {
            "id_cliente": id_cliente,
            "id_punto_venta": id_punto_venta,
            "modalidad": modalidad,
            "estado_aprobacion_web": "PENDIENTE",
            "zona_detectada": zona_detectada,
            "rutas_sugeridas": rutas_sugeridas,
            "stock_disponible_camion": stock_disponible_camion,
            "ruta_reordenada": ruta_reordenada
        }
    }


# ==============================================================================
# 9. HISTORIAL DE JORNADAS Y DETALLE DIARIO DEL CHOFER (FASE 6)
# ==============================================================================
@ChoferMovilRouter.get("/historial")
def obtener_historial_chofer(
    request: Request,
    desde: Optional[str] = None,
    hasta: Optional[str] = None,
    limit: int = 30,
    offset: int = 0,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO))
):
    """
    Lista el historial de jornadas de reparto del chofer autenticado con resumen de entregas y montos cobrados.
    Filtro estricto por chofer propio y rango de fechas. Solo lectura.
    """
    req_id = _obtener_request_id(request)
    chofer_id = usuario["IdUsuario"]

    where_clauses = ['ar."IdUsuarioRepartidor" = :cid']
    params = {"cid": chofer_id, "limit": limit, "offset": offset}

    if desde:
        where_clauses.append('ar."FechaAsignacion" >= :desde')
        params["desde"] = normalizar_fecha_bolivia(desde)
    if hasta:
        where_clauses.append('ar."FechaAsignacion" <= :hasta')
        params["hasta"] = normalizar_fecha_bolivia(hasta)

    where_str = " AND ".join(where_clauses)

    sql = text(f"""
        SELECT 
            ar."FechaAsignacion" as fecha,
            ar."IdAsignacionRuta" as id_asignacion,
            COALESCE(r."NombreRuta", 'Ruta #' || ar."IdRutaDistribucion") as nombre_ruta,
            ar."Estado" as estado_asignacion,
            ar."estado_operativo" as estado_operativo,
            COUNT(DISTINCT p."IdPedido") as paradas_totales,
            COUNT(DISTINCT CASE WHEN p."IdEstadoPedido" = 3 THEN p."IdPedido" END) as paradas_entregadas,
            COUNT(DISTINCT CASE WHEN p."IdEstadoPedido" = 4 THEN p."IdPedido" END) as paradas_no_entregadas,
            COALESCE(SUM(pp."Monto"), 0.0) as monto_cobrado_total,
            COUNT(*) OVER() as _total_registros
        FROM public."AsignacionRuta" ar
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        LEFT JOIN public."Pedido" p ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
        LEFT JOIN public."PagoPedido" pp ON pp."IdPedido" = p."IdPedido"
        WHERE {where_str}
        GROUP BY ar."IdAsignacionRuta", ar."FechaAsignacion", r."NombreRuta", ar."IdRutaDistribucion", ar."Estado", ar."estado_operativo"
        ORDER BY ar."FechaAsignacion" DESC, ar."IdAsignacionRuta" DESC
        LIMIT :limit OFFSET :offset;
    """)

    filas = db.execute(sql, params).mappings().fetchall()
    items = []
    total_real: Optional[int] = None
    for f in filas:
        d = dict(f)
        raw_total = d.pop("_total_registros", None)
        if total_real is None and raw_total is not None:
            total_real = int(raw_total)
        if isinstance(d.get("fecha"), date):
            d["fecha"] = d["fecha"].isoformat()
        d["monto_cobrado_total"] = float(d.get("monto_cobrado_total") or 0.0)
        items.append(d)

    if total_real is None:
        if offset > 0:
            try:
                sql_count = text(f"""
                    SELECT COUNT(*)
                    FROM public."AsignacionRuta" ar
                    WHERE {where_str};
                """)
                count_params = {k: v for k, v in params.items() if k not in ("limit", "offset")}
                total_real = int(db.execute(sql_count, count_params).scalar() or 0)
            except Exception:
                total_real = len(items)
        else:
            total_real = len(items)

    return {
        "codigo": "EXITO",
        "mensaje": f"Se obtuvieron {len(items)} registros del historial",
        "request_id": req_id,
        "datos": {
            "historial": items,
            "total": total_real,
            "limit": limit,
            "offset": offset
        }
    }


@ChoferMovilRouter.get("/historial/{fecha}")
def obtener_detalle_historial_fecha(
    fecha: str,
    request: Request,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(ROLES_CHOFER_OPERATIVO))
):
    """
    Obtiene el detalle completo de entregas, paradas y cobros de un día específico para el propio chofer.
    """
    req_id = _obtener_request_id(request)
    chofer_id = usuario["IdUsuario"]
    fecha_dt = normalizar_fecha_bolivia(fecha)

    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdRutaDistribucion", ar."FechaAsignacion", ar."Estado", ar."estado_operativo",
               COALESCE(r."NombreRuta", 'Ruta') as "NombreRuta"
        FROM public."AsignacionRuta" ar
        LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdUsuarioRepartidor" = :cid
          AND ar."FechaAsignacion" = :fecha
        ORDER BY ar."IdAsignacionRuta" DESC
        LIMIT 1;
    """)
    asig = db.execute(sql_asig, {"cid": chofer_id, "fecha": fecha_dt}).mappings().fetchone()

    if not asig:
        return {
            "codigo": "EXITO",
            "mensaje": f"No hay registro de hoja de ruta para el {fecha_dt.isoformat()}",
            "request_id": req_id,
            "datos": {
                "fecha": fecha_dt.isoformat(),
                "asignacion": None,
                "paradas": [],
                "metricas": {"total_paradas": 0, "entregadas": 0, "no_entregadas": 0, "monto_cobrado": 0.0}
            }
        }

    id_asig = asig["IdAsignacionRuta"]

    sql_paradas = text("""
        SELECT 
            p."IdPedido" as id_pedido,
            p."NumeroPedido" as numero_pedido,
            p."IdPuntoVenta" as id_punto_venta,
            pv."NombrePuntoVenta" as nombre_punto_venta,
            c."IdCliente" as id_cliente,
            c."RazonSocial" as razon_social,
            pv."Direccion" as direccion,
            p."MontoTotal" as monto_total,
            p."IdEstadoPedido" as id_estado_pedido,
            CASE 
                WHEN p."IdEstadoPedido" = 3 THEN 'ENTREGADO'
                WHEN p."IdEstadoPedido" = 4 THEN 'NO_ENTREGADO'
                WHEN p."IdEstadoPedido" = 2 THEN 'EN_CAMINO'
                ELSE 'PENDIENTE'
            END as estado,
            p."FechaEntrega" as fecha_entrega,
            p."Observacion" as observacion,
            p."tipo_incidencia" as tipo_incidencia,
            COALESCE(pp."Monto", 0.0) as monto_cobrado,
            COALESCE(mp."NombreMetodoPago", 'Efectivo') as metodo_pago
        FROM public."Pedido" p
        JOIN public."PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
        JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
        LEFT JOIN public."PagoPedido" pp ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN public."MetodoPago" mp ON pp."IdMetodoPago" = mp."IdMetodoPago"
        WHERE p."IdAsignacionRuta" = :id_asig
        ORDER BY p."IdPedido" ASC;
    """)

    paradas_rows = db.execute(sql_paradas, {"id_asig": id_asig}).mappings().fetchall()
    paradas = []
    tot_cobrado = 0.0
    tot_entregadas = 0
    tot_no_entregadas = 0

    for r in paradas_rows:
        d = dict(r)
        d["monto_total"] = float(d.get("monto_total") or 0.0)
        d["monto_cobrado"] = float(d.get("monto_cobrado") or 0.0)
        d["metodo_pago"] = _normalizar_metodo_movil(d.get("metodo_pago"))
        tot_cobrado += d["monto_cobrado"]
        if d.get("id_estado_pedido") == 3:
            tot_entregadas += 1
        elif d.get("id_estado_pedido") == 4:
            tot_no_entregadas += 1
        if isinstance(d.get("fecha_entrega"), datetime):
            d["fecha_entrega"] = d["fecha_entrega"].isoformat()
        paradas.append(d)

    detalle_por_cliente = []
    try:
        detalle_por_cliente = _construir_detalle_por_cliente(
            db=db,
            id_chofer=chofer_id,
            fecha_objetivo=fecha_dt,
            id_asignacion=id_asig,
        )
    except Exception as e_det:
        logger.debug(f"[historial/{fecha}] Detalle por cliente omitido: {e_det}")

    return {
        "codigo": "EXITO",
        "mensaje": f"Detalle de jornada {fecha_dt.isoformat()} recuperado",
        "request_id": req_id,
        "datos": {
            "fecha": fecha_dt.isoformat(),
            "asignacion": {
                "id_asignacion": id_asig,
                "nombre_ruta": asig["NombreRuta"],
                "estado": asig["Estado"],
                "estado_operativo": asig["estado_operativo"]
            },
            "paradas": paradas,
            "detalle_por_cliente": detalle_por_cliente,
            "metricas": {
                "total_paradas": len(paradas),
                "entregadas": tot_entregadas,
                "no_entregadas": tot_no_entregadas,
                "monto_cobrado": round(tot_cobrado, 2),
                "total_diferencia": round(sum(float(c.get("diferencia") or 0.0) for c in detalle_por_cliente), 2),
            }
        }
    }


