import json
import math
from typing import Any, Optional
from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from app.Repository.Logistica.ClienteRepository import ClienteRepository
from app.Services.Usuario.AuditService import AuditService


def _distancia_haversine_metros(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calcula la distancia geodésica en metros entre dos coordenadas WGS84."""
    r_tierra = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2.0) ** 2
    return 2.0 * r_tierra * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _punto_en_anillo(lat: float, lng: float, anillo: list) -> bool:
    """Algoritmo ray-casting sobre un anillo GeoJSON ([lng, lat])."""
    if not anillo or len(anillo) < 3:
        return False
    dentro = False
    j = len(anillo) - 1
    for i in range(len(anillo)):
        try:
            xi, yi = float(anillo[i][0]), float(anillo[i][1])
            xj, yj = float(anillo[j][0]), float(anillo[j][1])
        except (TypeError, ValueError, IndexError):
            j = i
            continue
        cruza = ((yi > lat) != (yj > lat)) and (
            lng < (xj - xi) * (lat - yi) / ((yj - yi) if (yj - yi) != 0 else 1e-12) + xi
        )
        if cruza:
            dentro = not dentro
        j = i
    return dentro


def _punto_en_poligono_geojson(lat: float, lng: float, geojson: Any) -> bool:
    if not geojson:
        return False
    if isinstance(geojson, str):
        try:
            geojson = json.loads(geojson)
        except Exception:
            return False
    if not isinstance(geojson, dict):
        return False

    tipo = geojson.get("type")
    if tipo == "Feature":
        return _punto_en_poligono_geojson(lat, lng, geojson.get("geometry"))
    if tipo == "Polygon":
        coords = geojson.get("coordinates") or []
        if not coords:
            return False
        if not _punto_en_anillo(lat, lng, coords[0]):
            return False
        for hueco in coords[1:]:
            if _punto_en_anillo(lat, lng, hueco):
                return False
        return True
    if tipo == "MultiPolygon":
        for pol in geojson.get("coordinates") or []:
            if pol and _punto_en_anillo(lat, lng, pol[0]):
                en_hueco = any(_punto_en_anillo(lat, lng, h) for h in pol[1:])
                if not en_hueco:
                    return True
    return False


class ClienteService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = ClienteRepository(db)

    def ListarClientes(
        self,
        busqueda: str = "",
        id_estado: int | None = None,
        limit: int | None = None,
        offset: int | None = None,
        id_sucursal: int | None = None,
        solo_pendientes_aprobacion: bool | None = None,
    ) -> list[dict]:
        return self.repo.ListarClientes(
            busqueda,
            id_estado,
            limit,
            offset,
            id_sucursal,
            solo_pendientes_aprobacion=solo_pendientes_aprobacion,
        )

    def ListarClientesSimple(self) -> list[dict]:
        return self.repo.ListarClientesSimple()

    def ObtenerClienteDetalle(self, id_cliente: int) -> dict:
        cliente = self.repo.ObtenerClientePorId(id_cliente)
        if not cliente:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cliente no encontrado")

        puntos = self.repo.ListarPuntosVentaPorCliente(id_cliente)
        cliente["PuntosVenta"] = puntos
        return cliente

    def detectar_zona_y_rutas_sugeridas(
        self,
        lat: float,
        lng: float,
        id_sucursal: Optional[int] = None,
    ) -> dict:
        zonas = self.repo.ListarZonasActivas(id_sucursal=id_sucursal)
        zona_elegida = None
        metodo_match = None
        mejor_dist = None

        candidatas_poligono = []
        candidatas_distancia = []

        for z in zonas:
            dist = None
            if z.get("centro_lat") is not None and z.get("centro_lng") is not None:
                dist = _distancia_haversine_metros(
                    lat, lng, float(z["centro_lat"]), float(z["centro_lng"])
                )
            en_poligono = _punto_en_poligono_geojson(lat, lng, z.get("poligono_geojson"))
            if en_poligono:
                candidatas_poligono.append((dist if dist is not None else 0.0, z))
            if dist is not None:
                candidatas_distancia.append((dist, z))

        if candidatas_poligono:
            candidatas_poligono.sort(key=lambda item: item[0])
            mejor_dist, zona_elegida = candidatas_poligono[0]
            metodo_match = "POLIGONO"
        elif candidatas_distancia:
            candidatas_distancia.sort(key=lambda item: item[0])
            mejor_dist, zona_cercana = candidatas_distancia[0]
            radio = float(zona_cercana.get("radio_metros") or 1600)
            zona_elegida = zona_cercana
            metodo_match = "RADIO" if mejor_dist <= radio else "CERCANIA"

        zona_payload = None
        rutas_sugeridas: list[dict] = []

        if zona_elegida:
            zona_payload = {
                "IdZonaDistribucion": zona_elegida["IdZonaDistribucion"],
                "NombreZona": zona_elegida["NombreZona"],
                "Ciudad": zona_elegida.get("Ciudad"),
                "Descripcion": zona_elegida.get("Descripcion"),
                "IdSucursal": zona_elegida.get("IdSucursal"),
                "centro_lat": float(zona_elegida["centro_lat"]) if zona_elegida.get("centro_lat") is not None else None,
                "centro_lng": float(zona_elegida["centro_lng"]) if zona_elegida.get("centro_lng") is not None else None,
                "radio_metros": zona_elegida.get("radio_metros"),
                "distancia_metros": round(mejor_dist, 1) if mejor_dist is not None else None,
                "metodo_deteccion": metodo_match,
            }
            rutas_zona = self.repo.ListarRutasActivasPorZonaOSucursal(
                id_zona=zona_elegida["IdZonaDistribucion"],
                id_sucursal=id_sucursal or zona_elegida.get("IdSucursal"),
            )
            for r in rutas_zona:
                item = dict(r)
                item["misma_zona"] = True
                rutas_sugeridas.append(item)

        if not rutas_sugeridas:
            rutas_sucursal = self.repo.ListarRutasActivasPorZonaOSucursal(
                id_zona=None,
                id_sucursal=id_sucursal,
            )
            for r in rutas_sucursal:
                item = dict(r)
                item["misma_zona"] = bool(
                    zona_elegida and r.get("IdZonaDistribucion") == zona_elegida.get("IdZonaDistribucion")
                )
                rutas_sugeridas.append(item)

        return {
            "zona_detectada": zona_payload,
            "rutas_sugeridas": rutas_sugeridas,
        }

    DetectarZonaYRutasSugeridas = detectar_zona_y_rutas_sugeridas

    def CrearCliente(self, dto: Any, id_usuario_registro: int) -> dict:
        datos = dto.model_dump() if hasattr(dto, "model_dump") else dict(dto)
        nit_ci = (datos.get("NitCi") or "").strip()
        if nit_ci:
            existente = self.repo.ObtenerClientePorNit(nit_ci)
            if existente:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ya existe un cliente registrado con el NIT/CI {nit_ci} ({existente['RazonSocial']})"
                )

        # No exigir crédito al crear cliente; mantener 0 por defecto
        if datos.get("LimiteCreditoBs") is None:
            datos["LimiteCreditoBs"] = 0.0
        if datos.get("DiasCredito") is None:
            datos["DiasCredito"] = 0

        # Auto-detectar zona y rutas sugeridas si vienen coordenadas y no se especificaron
        lat = datos.get("Latitud")
        lng = datos.get("Longitud")
        if lat is not None and lng is not None and datos.get("id_zona_detectada") is None:
            sugerencia = self.detectar_zona_y_rutas_sugeridas(
                float(lat), float(lng), id_sucursal=datos.get("IdSucursal")
            )
            if sugerencia.get("zona_detectada"):
                datos["id_zona_detectada"] = sugerencia["zona_detectada"]["IdZonaDistribucion"]
            if datos.get("rutas_sugeridas_json") is None and sugerencia.get("rutas_sugeridas"):
                datos["rutas_sugeridas_json"] = [
                    {
                        "IdRutaDistribucion": r["IdRutaDistribucion"],
                        "NombreRuta": r["NombreRuta"],
                        "DiaSemana": r.get("DiaSemana"),
                        "NombreZona": r.get("NombreZona"),
                    }
                    for r in sugerencia["rutas_sugeridas"][:5]
                ]

        cliente_res = self.repo.CrearCliente(datos, id_usuario_registro)
        id_cliente = cliente_res["IdCliente"]

        # Crear punto de venta principal si se proporcionó o por defecto
        nombre_pv = datos.get("NombrePuntoVentaPrincipal") or f"Central - {datos['RazonSocial']}"
        pv_datos = {
            "NombrePuntoVenta": nombre_pv,
            "Direccion": datos.get("Direccion") or "Sin dirección especificada",
            "Latitud": datos.get("Latitud"),
            "Longitud": datos.get("Longitud"),
            "Referencia": datos.get("ReferenciaUbicacion"),
            "Activo": True
        }
        self.repo.CrearPuntoVenta(id_cliente, pv_datos)

        return self.ObtenerClienteDetalle(id_cliente)

    def ActualizarCliente(self, id_cliente: int, dto: Any) -> dict:
        self.ObtenerClienteDetalle(id_cliente)
        datos = dto.model_dump(exclude_unset=True) if hasattr(dto, "model_dump") else dict(dto)
        self.repo.ActualizarCliente(id_cliente, datos)
        return self.ObtenerClienteDetalle(id_cliente)

    def AprobarYAsignarRuta(
        self,
        id_cliente: int,
        id_usuario: int,
        id_ruta_distribucion: Optional[int] = None,
        observacion: Optional[str] = None,
    ) -> dict:
        cliente_actual = self.ObtenerClienteDetalle(id_cliente)
        updates: dict[str, Any] = {
            "estado_aprobacion_web": "APROBADO",
            "IdEstadoCliente": 1,
        }
        if observacion and observacion.strip():
            obs_previa = (cliente_actual.get("Observacion") or "").strip()
            updates["Observacion"] = (
                f"{obs_previa} | Aprobación web: {observacion.strip()}"
                if obs_previa
                else f"Aprobación web: {observacion.strip()}"
            )
        if id_ruta_distribucion is not None:
            updates["id_ruta_sugerida"] = id_ruta_distribucion

        ruta_asignada = None
        punto_venta_asignado = None

        if id_ruta_distribucion is not None:
            ruta = self.repo.ObtenerRutaPorId(id_ruta_distribucion)
            if not ruta:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Ruta de distribución #{id_ruta_distribucion} no encontrada.",
                )

            puntos = cliente_actual.get("PuntosVenta") or []
            pv_activo = next((p for p in puntos if p.get("Activo", True)), None)
            if pv_activo:
                id_pv = pv_activo["IdPuntoVenta"]
            else:
                creado_pv = self.repo.CrearPuntoVenta(
                    id_cliente,
                    {
                        "NombrePuntoVenta": f"Central - {cliente_actual['RazonSocial']}",
                        "Direccion": cliente_actual.get("Direccion") or "Sin dirección especificada",
                        "Latitud": cliente_actual.get("Latitud"),
                        "Longitud": cliente_actual.get("Longitud"),
                        "Referencia": None,
                        "Activo": True,
                    },
                )
                id_pv = creado_pv["IdPuntoVenta"]

            punto_venta_asignado = self.repo.AgregarPuntoVentaARuta(id_ruta_distribucion, id_pv)
            ruta_asignada = {
                "IdRutaDistribucion": ruta["IdRutaDistribucion"],
                "NombreRuta": ruta["NombreRuta"],
                "IdPuntoVenta": id_pv,
                "OrdenVisita": punto_venta_asignado.get("OrdenVisita") if punto_venta_asignado else None,
            }

        self.repo.ActualizarCliente(id_cliente, updates)

        nombre_usuario = self.repo.ObtenerNombreUsuarioPorId(id_usuario)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            rol="Logística/Supervisor",
            modulo_tabla="Cliente",
            accion="APROBAR_CLIENTE_Y_ASIGNAR_RUTA",
            id_registro=str(id_cliente),
            detalle=(
                f"Cliente #{id_cliente} ({cliente_actual['RazonSocial']}) aprobado en web"
                + (f" y asignado a ruta #{id_ruta_distribucion}" if id_ruta_distribucion else "")
            ),
            datos_anteriores={
                "estado_aprobacion_web": cliente_actual.get("estado_aprobacion_web"),
                "IdEstadoCliente": cliente_actual.get("IdEstadoCliente"),
            },
            datos_nuevos={
                "estado_aprobacion_web": "APROBADO",
                "id_ruta_distribucion": id_ruta_distribucion,
                "ruta_asignada": ruta_asignada,
                "observacion": observacion,
            },
        )
        self.db.commit()

        cliente_actualizado = self.ObtenerClienteDetalle(id_cliente)
        cliente_actualizado["ruta_asignada"] = ruta_asignada
        return cliente_actualizado

    def AgregarPuntoVenta(self, id_cliente: int, dto: Any) -> dict:
        self.ObtenerClienteDetalle(id_cliente)
        pv_res = self.repo.CrearPuntoVenta(id_cliente, dto.model_dump())
        return pv_res

    def ListarTodosPuntosVentaActivos(self, id_sucursal: int | None = None) -> list[dict]:
        return self.repo.ListarTodosPuntosVentaActivos(id_sucursal=id_sucursal)
