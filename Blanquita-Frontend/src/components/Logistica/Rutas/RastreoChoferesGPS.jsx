import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import "leaflet/dist/leaflet.css";
import { getLeaflet } from "@/lib/leafletLoader";
import { toast } from "sonner";
import {
  ObtenerChoferesEnVivo,
  ObtenerTrackingAsignacion,
  SolicitarUbicacionActualChoferes
} from "@/services/Logistica/RutaService";
import { obtenerFechaHoyBolivia, esHoyBolivia } from "@/utils/fechas";
import { logisticaSSE, useLogisticaEventos, useEstadoConexionLogistica, ESTADO_EN_LINEA, ESTADO_RECONECTANDO } from "@/services/Logistica/LogisticaSSEClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import StatusBadge from "@/components/common/StatusBadge";
import ModalDetalleParadasGPS from "./ModalDetalleParadasGPS";
import ModalSimuladorGPS from "./ModalSimuladorGPS";
import PanelErrorBoundary from "@/components/common/PanelErrorBoundary";
import { invalidarCache } from "@/lib/api-cache";
import {
  Search,
  RefreshCw,
  BatteryCharging,
  Gauge,
  Clock,
  Radio,
  Navigation,
  Maximize2
} from "lucide-react";

const SUCRE_CENTER = [-19.0435, -65.2580];
const POTOSI_CENTER = [-19.5836, -65.7531];
const TARIJA_CENTER = [-21.5355, -64.7296];

function obtenerCentroSucursal(sucursalId) {
  if (sucursalId === "2" || sucursalId === 2) {
    return POTOSI_CENTER;
  }
  if (sucursalId === "3" || sucursalId === 3) {
    return TARIJA_CENTER;
  }
  return SUCRE_CENTER;
}

export default function RastreoChoferesGPS({ usuario = null }) {
  const { sucursal, setSucursal, sucursalesPermitidas, esMultisede, cargando: cargandoAlcance, listoParaConsultar } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const routePolylineRef = useRef(null);
  const osrmCacheRef = useRef(new Map());
  const LRef = useRef(null);

  // Estados de telemetría y datos
  const [choferes, setChoferes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [fechaFiltro, setFechaFiltro] = useState(obtenerFechaHoyBolivia());
  const esHoy = esHoyBolivia(fechaFiltro);
  const [busqueda, setBusqueda] = useState("");
  const [filtroChoferId, setFiltroChoferId] = useState("TODOS");
  const [choferSeleccionado, setChoferSeleccionado] = useState(null);
  const [detalleAsignacion, setDetalleAsignacion] = useState(null);
  const [autoRefresh] = useState(true);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const [tiempoRelativo, setTiempoRelativo] = useState("hace unos segundos");
  const estadoConexion = useEstadoConexionLogistica();
  const wsConectado = estadoConexion === ESTADO_EN_LINEA;
  const [leafletLoaded, setLeafletLoaded] = useState(false);
  const [mostrarPruebas, setMostrarPruebas] = useState(false);

  // Modales
  const [modalParadasAbierto, setModalParadasAbierto] = useState(false);
  const [modalSimuladorAbierto, setModalSimuladorAbierto] = useState(false);
  const [idAsignacionParaModal, setIdAsignacionParaModal] = useState(null);

  const formatearMonto = (val) =>
    new Intl.NumberFormat("es-BO", { style: "currency", currency: "BOB" }).format(val || 0);

  const formatearFrescuraSenal = (segundos, fechaHoraPing) => {
    if (segundos === null || segundos === undefined || segundos === "") {
      return { texto: "Sin reporte hoy", enLinea: false };
    }
    const s = Number(segundos);
    if (isNaN(s)) return { texto: "Sin reporte hoy", enLinea: false };

    if (s >= 600) {
      let horaStr = "";
      if (fechaHoraPing) {
        try {
          const d = new Date(fechaHoraPing);
          if (!isNaN(d.getTime())) {
            horaStr = ` (${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
          }
        } catch {}
      }
      return { texto: `Sin señal${horaStr}`, enLinea: false };
    }

    if (s < 10) return { texto: "hace instantes", enLinea: true };
    if (s < 60) return { texto: `hace ${s} s`, enLinea: true };
    const m = Math.floor(s / 60);
    if (m < 60) return { texto: `hace ${m} min`, enLinea: true };
    const h = Math.floor(m / 60);
    return { texto: `hace ${h} h`, enLinea: true };
  };

  const listaBase = Array.isArray(choferes)
    ? choferes
    : Array.isArray(choferes?.choferes)
    ? choferes.choferes
    : [];

  const esMismaAsignacion = (a, b) => {
    if (!a || !b) return false;
    if (a.IdAsignacionRuta != null && b.IdAsignacionRuta != null) {
      return Number(a.IdAsignacionRuta) === Number(b.IdAsignacionRuta);
    }
    return Number(a.IdUsuarioRepartidor) === Number(b.IdUsuarioRepartidor);
  };

  const choferesVisiblesBase = listaBase.filter((c) => {
    const nombre = (c?.NombreRepartidor || c?.NombreCompleto || "").toUpperCase();
    const esPrueba = nombre.startsWith("TEST_") || nombre.includes("PRUEBA");
    if (esPrueba && (!import.meta.env?.DEV || !mostrarPruebas)) {
      return false;
    }
    return true;
  });

  const opcionesChoferes = useMemo(() => {
    const mapa = new Map();
    choferesVisiblesBase.forEach((c) => {
      const uid = String(c?.IdUsuarioRepartidor ?? "");
      if (!uid) return;
      const actual = mapa.get(uid);
      if (actual) {
        actual.rutas += 1;
      } else {
        mapa.set(uid, {
          id: uid,
          nombre: c?.NombreRepartidor || c?.NombreCompleto || `Chofer #${uid}`,
          rutas: 1,
        });
      }
    });
    return Array.from(mapa.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [choferesVisiblesBase]);

  const choferesFiltrados = choferesVisiblesBase.filter((c) => {
    if (filtroChoferId !== "TODOS" && String(c?.IdUsuarioRepartidor) !== String(filtroChoferId)) {
      return false;
    }
    const q = (busqueda || "").toLowerCase();
    return (
      (c?.NombreRepartidor || "")?.toLowerCase().includes(q) ||
      (c?.NombreRuta || "")?.toLowerCase().includes(q) ||
      (c?.NombreZona || "")?.toLowerCase().includes(q)
    );
  });

  const centrarEnChofer = (ch) => {
    setChoferSeleccionado(ch);
    const lat = parseFloat(ch?.Latitud);
    const lng = parseFloat(ch?.Longitud);
    if (!isNaN(lat) && !isNaN(lng) && mapInstanceRef.current) {
      try {
        mapInstanceRef.current.flyTo([lat, lng], 16, { animate: true, duration: 1.2 });
      } catch {}
    }
  };

  // 1. Inicializar Mapa Leaflet
  useEffect(() => {
    let isMounted = true;
    const timersInit = [];

    async function initMap() {
      if (typeof window === "undefined" || !mapContainerRef.current) return;

      const L = await getLeaflet();
      if (!L || !isMounted || !mapContainerRef.current) return;
      LRef.current = L;

      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch (e) {}
        mapInstanceRef.current = null;
      }
      if (mapContainerRef.current._leaflet_id) {
        mapContainerRef.current._leaflet_id = null;
      }

      const centroInicial = obtenerCentroSucursal(sucursal);
      const map = L.map(mapContainerRef.current, {
        center: centroInicial,
        zoom: 14,
        zoomControl: true,
        scrollWheelZoom: true
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);

      markersLayerRef.current = L.layerGroup().addTo(map);
      mapInstanceRef.current = map;
      setLeafletLoaded(true);

      const t1 = setTimeout(() => {
        if (isMounted && mapInstanceRef.current && mapInstanceRef.current._mapPane) {
          try { mapInstanceRef.current.invalidateSize(); } catch {}
        }
      }, 150);
      const t2 = setTimeout(() => {
        if (isMounted && mapInstanceRef.current && mapInstanceRef.current._mapPane) {
          try { mapInstanceRef.current.invalidateSize(); } catch {}
        }
      }, 400);
      const t3 = setTimeout(() => {
        if (isMounted && mapInstanceRef.current && mapInstanceRef.current._mapPane) {
          try { mapInstanceRef.current.invalidateSize(); } catch {}
        }
      }, 1000);

      timersInit.push(t1, t2, t3);
    }

    initMap();

    return () => {
      isMounted = false;
      timersInit.forEach(clearTimeout);
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.stop();
          mapInstanceRef.current.remove();
        } catch (e) {}
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // 2. Cargar choferes en vivo con bloqueo anti-solapamiento y AbortController
  const telemetriaEnVueloRef = useRef(false);
  const abortControllerRef = useRef(null);

  const cargarTelemetria = useCallback(async (silencioso = false, forzar = false) => {
    if (telemetriaEnVueloRef.current && !forzar) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      telemetriaEnVueloRef.current = true;
      if (!silencioso) setCargando(true);
      if (forzar) {
        invalidarCache("/api/logistica/telemetria");
        invalidarCache("/api/logistica/repartidores");
      }
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      const data = await ObtenerChoferesEnVivo(sid, fechaFiltro);
      const listaChoferes = Array.isArray(data)
        ? data
        : Array.isArray(data?.choferes)
        ? data.choferes
        : [];
      setChoferes(listaChoferes);
      setUltimaActualizacion(new Date());
    } catch (err) {
      if (err?.name !== "AbortError") {
        if (!silencioso) toast.error("Error al obtener ubicación de repartidores");
      }
    } finally {
      telemetriaEnVueloRef.current = false;
      if (!silencioso) setCargando(false);
    }
  }, [sucursal, fechaFiltro]);

  const [solicitandoGps, setSolicitandoGps] = useState(false);

  // Solicitar ubicación GPS bajo demanda (cero consumo de cuota continuo en plan gratuito)
  const solicitarUbicacionGPS = async () => {
    if (!esHoy) {
      toast.info("La solicitud de señal GPS en vivo solo aplica a la jornada de hoy.");
      return;
    }
    try {
      setSolicitandoGps(true);
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      await SolicitarUbicacionActualChoferes(sid);
      toast.success("Solicitud de señal GPS enviada a los choferes");
      await cargarTelemetria(true, true);
    } catch (err) {
      toast.error(err.message || "Error al solicitar ubicación actual");
    } finally {
      setSolicitandoGps(false);
    }
  };

  // Suscripción al stream SSE de Logística (solo para el día en curso; días pasados son solo lectura)
  const actualizarChoferDesdeWs = useCallback((datos) => {
    if (!datos) return;
    const idChofer = Number(datos.id_chofer || datos.idUsuarioRepartidor || datos.IdUsuarioRepartidor);
    if (!idChofer) return;

    setChoferes((prev) => {
      const idx = prev.findIndex((c) => Number(c.IdUsuarioRepartidor) === idChofer);
      if (idx === -1) {
        cargarTelemetria(true, true);
        return prev;
      }
      const anterior = prev[idx];

      let nuevaLat = Number(datos.lat ?? datos.latitud ?? anterior.Latitud);
      let nuevaLng = Number(datos.lng ?? datos.longitud ?? anterior.Longitud);

      // Filtro de 25 metros de desplazamiento mínimo
      if (anterior.Latitud && anterior.Longitud && !isNaN(nuevaLat) && !isNaN(nuevaLng)) {
        const dLat = (nuevaLat - anterior.Latitud) * 111000;
        const dLng = (nuevaLng - anterior.Longitud) * 111000 * Math.cos((anterior.Latitud * Math.PI) / 180);
        const distMetros = Math.sqrt(dLat * dLat + dLng * dLng);
        if (distMetros < 25) {
          nuevaLat = anterior.Latitud;
          nuevaLng = anterior.Longitud;
        }
      }

      const choferActualizado = {
        ...anterior,
        Latitud: nuevaLat,
        Longitud: nuevaLng,
        VelocidadKmH: datos.velocidad ?? datos.VelocidadKmH ?? anterior.VelocidadKmH,
        Velocidad: datos.velocidad ?? datos.Velocidad ?? anterior.Velocidad,
        NivelBateria: datos.bateria ?? datos.NivelBateria ?? anterior.NivelBateria,
        Bateria: datos.bateria ?? datos.Bateria ?? anterior.Bateria,
        FechaHoraPing: datos.timestamp || new Date().toISOString(),
        EnLinea: true,
        conectado: true,
        EstadoMovimiento: datos.estado_movimiento || anterior.EstadoMovimiento || "En Ruta",
        SegundosDesdeUltimoReporte: 0,
      };

      const nuevoArr = [...prev];
      nuevoArr[idx] = choferActualizado;
      return nuevoArr;
    });
    setUltimaActualizacion(new Date());
  }, [cargarTelemetria]);

  const marcarChoferDesconectado = useCallback((datos) => {
    if (!datos) return;
    const idChofer = Number(datos.id_chofer || datos.id_usuario);
    if (!idChofer) return;
    setChoferes((prev) => {
      const idx = prev.findIndex((c) => Number(c.IdUsuarioRepartidor) === idChofer);
      if (idx === -1) return prev;
      const nuevoArr = [...prev];
      nuevoArr[idx] = {
        ...nuevoArr[idx],
        EnLinea: false,
        conectado: false,
        EstadoMovimiento: "Sin Señal",
      };
      return nuevoArr;
    });
  }, []);

  useLogisticaEventos({
    enabled: esHoy,
    sucursalId: sucursal,
    tipos: [
      "UBICACION",
      "ubicacion_chofer_actualizada",
      "POSICION_CHOFER",
      "CHOFER_EN_LINEA",
      "CHOFER_ACTUALIZADO",
      "CHOFER_SIN_SEÑAL",
      "CHOFER_CREADO",
      "ASIGNACION_ACTUALIZADA",
      "ASIGNACION_COMPLETADA",
      "CARGA_APROBADA",
      "ENTREGA_REGISTRADA",
      "COBRO_REGISTRADO",
      "SNAPSHOT_INICIAL",
    ],
    onEvento: (datos, tipo) => {
      if (tipo === "UBICACION" || tipo === "ubicacion_chofer_actualizada" || tipo === "POSICION_CHOFER") {
        actualizarChoferDesdeWs({
          id_chofer: datos.id_chofer || datos.idUsuarioRepartidor || datos.IdUsuarioRepartidor,
          lat: datos.latitud ?? datos.lat,
          lng: datos.longitud ?? datos.lng,
          velocidad: datos.velocidad,
          bateria: datos.bateria,
          estado_movimiento: datos.estado_movimiento,
          parada_actual: datos.parada_actual,
          total_paradas: datos.total_paradas,
          paradas_completadas: datos.paradas_completadas,
          monto_cobrado: datos.monto_cobrado,
        });
      } else if (tipo === "CHOFER_EN_LINEA" || tipo === "CHOFER_ACTUALIZADO") {
        actualizarChoferDesdeWs(datos);
      } else if (tipo === "CHOFER_SIN_SEÑAL") {
        marcarChoferDesconectado(datos);
      } else if (tipo === "SNAPSHOT_INICIAL") {
        if (datos && Array.isArray(datos.choferes)) {
          setChoferes(datos.choferes);
          setUltimaActualizacion(new Date());
        }
      } else {
        invalidarCache("/api/logistica/telemetria");
        cargarTelemetria(true, true);
      }
    },
  });

  useEffect(() => {
    const handleSseEvent = (e) => {
      const { tipo } = e.detail || {};
      if (tipo === "telemetria_ping" || tipo === "ubicacion_chofer_actualizada") {
        cargarTelemetria(true);
      }
    };
    const handleFallbackPoll = () => {
      if (esHoy) cargarTelemetria(true);
    };

    window.addEventListener("blanquita:sse-event", handleSseEvent);
    window.addEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);

    return () => {
      window.removeEventListener("blanquita:sse-event", handleSseEvent);
      window.removeEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);
    };
  }, [cargarTelemetria, esHoy]);

  // Fallback: auto-refresco periódico cada 45s SOLO cuando el stream no está en línea y pestaña visible
  useEffect(() => {
    if (wsConectado || !esHoy || !listoParaConsultar) return;
    const intervaloFallback = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        cargarTelemetria(true);
      }
    }, 45000);
    return () => clearInterval(intervaloFallback);
  }, [wsConectado, esHoy, listoParaConsultar, cargarTelemetria]);

  // Carga inicial y reactiva bloqueada si no está listoParaConsultar
  useEffect(() => {
    if (listoParaConsultar) {
      cargarTelemetria();
    }
  }, [sucursal, listoParaConsultar, cargarTelemetria]);

  // Foco Dinámico del Mapa en Potosí ([-19.5836, -65.7531]) vs Sucre ([-19.0435, -65.2580])
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const centro = obtenerCentroSucursal(sucursal);
    if (!choferSeleccionado) {
      try {
        mapInstanceRef.current.setView(centro, 14);
      } catch {}
    }
  }, [sucursal, choferSeleccionado]);

  // Cálculo reactivo de tiempo relativo desde la última actualización
  useEffect(() => {
    const calcRelativo = () => {
      const ahora = new Date();
      const diffSeg = Math.floor((ahora - ultimaActualizacion) / 1000);
      if (diffSeg < 10) return "hace unos segundos";
      if (diffSeg < 60) return `hace ${diffSeg} s`;
      const diffMin = Math.floor(diffSeg / 60);
      if (diffMin === 1) return "hace 1 min";
      return `hace ${diffMin} min`;
    };
    setTiempoRelativo(calcRelativo());
    const timer = setInterval(() => {
      setTiempoRelativo(calcRelativo());
    }, 10000);
    return () => clearInterval(timer);
  }, [ultimaActualizacion]);

  // Modo ahorro de cuota: sin polling recurrente continuo. Actualización gobernada por WebSocket o botón manual.

  // 3. Cargar detalle de la ruta si se selecciona un chofer
  useEffect(() => {
    async function cargarRutaDetalle() {
      if (!choferSeleccionado?.IdAsignacionRuta) {
        setDetalleAsignacion(null);
        return;
      }
      try {
        const res = await ObtenerTrackingAsignacion(choferSeleccionado.IdAsignacionRuta);
        setDetalleAsignacion(res);
      } catch (err) {
        // No bloquear si no se encuentra
      }
    }
    cargarRutaDetalle();
  }, [choferSeleccionado]);

  // 4. Renderizar marcadores de choferes y paradas en el mapa
  useEffect(() => {
    if (!leafletLoaded || !mapInstanceRef.current || !markersLayerRef.current || !LRef.current) return;
    const L = LRef.current;
    const layer = markersLayerRef.current;
    layer.clearLayers();

    mapInstanceRef.current.invalidateSize();

    if (routePolylineRef.current) {
      mapInstanceRef.current.removeLayer(routePolylineRef.current);
      routePolylineRef.current = null;
    }

    // Dibujar marcadores de Choferes
    choferesFiltrados.forEach((ch) => {
      const lat = parseFloat(ch.Latitud);
      const lng = parseFloat(ch.Longitud);
      if (isNaN(lat) || isNaN(lng)) return;

      const esSeleccionado = esMismaAsignacion(choferSeleccionado, ch);
      const frescura = formatearFrescuraSenal(ch.SegundosDesdeUltimoReporte, ch.FechaHoraPing);

      // Icono sobrio industrial para el camión
      const truckIcon = L.divIcon({
        className: "bg-transparent border-0",
        html: `
          <div style="
            position: relative;
            background: ${esSeleccionado ? "#0F172A" : "#0369A1"};
            color: white;
            border-radius: 4px;
            width: 34px;
            height: 34px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 1px solid rgba(255,255,255,0.9);
            box-shadow: 0 1px 3px rgba(0,0,0,0.25);
            transform: ${esSeleccionado ? "scale(1.15)" : "scale(1)"};
          ">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
              <path d="M15 18H9"/>
              <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
              <circle cx="17" cy="18" r="2"/>
              <circle cx="7" cy="18" r="2"/>
            </svg>
            <div style="
              position: absolute;
              bottom: -2px;
              right: -2px;
              width: 10px;
              height: 10px;
              border-radius: 2px;
              background: ${ch.EstadoMovimiento === "En Ruta" ? "#15803d" : "#ca8a04"};
              border: 1px solid white;
            "></div>
          </div>
        `,
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        popupAnchor: [0, -18]
      });

      const marker = L.marker([lat, lng], { icon: truckIcon }).addTo(layer);

      const esc = (v) =>
        String(v ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      const celularLimpio = String(ch.Celular || "").replace(/\D/g, "");

      const popupHtml = `
        <div style="font-family: inherit; font-size: 12px; min-width: 220px; padding: 2px;">
          <div style="font-weight: 700; font-size: 13px; color: #0f172a; margin-bottom: 2px;">
            ${esc(ch.NombreRepartidor)}
          </div>
          <div style="color: #64748b; font-size: 12px; margin-bottom: 8px;">
            Ruta: <b>${esc(ch.NombreRuta || "Sin Asignar")}</b> (${esc(ch.NombreZona || "Sucre")})
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; font-size: 12px; margin-bottom: 8px;">
            <div>Velocidad: <b>${Number(ch.Velocidad || 0)} km/h</b></div>
            <div>Batería: <b>${Number(ch.Bateria || 100)}%</b></div>
            <div>Paradas: <b>${Number(ch.ParadasCompletadas || 0)} / ${Number(ch.TotalParadas || 0)}</b></div>
            <div>Señal: <b>${esc(frescura.texto)}</b></div>
          </div>
          ${
            celularLimpio
              ? `<a href="https://wa.me/591${celularLimpio}" target="_blank" rel="noopener noreferrer" style="display: block; text-align: center; background: #15803d; color: white; padding: 5px; border-radius: 4px; text-decoration: none; font-weight: 600; font-size: 12px;">Contactar WhatsApp</a>`
              : ""
          }
        </div>
      `;
      marker.bindPopup(popupHtml);

      marker.on("click", () => {
        setChoferSeleccionado(ch);
      });
    });

    let cancelado = false;
    let osrmController = null;

    // Si hay detalle de paradas para el chofer seleccionado, dibujarlas
    if (detalleAsignacion?.Paradas?.length > 0) {
      const puntosCoords = [];

      if (choferSeleccionado?.Latitud && choferSeleccionado?.Longitud) {
        const cLat = parseFloat(choferSeleccionado.Latitud);
        const cLng = parseFloat(choferSeleccionado.Longitud);
        if (!isNaN(cLat) && !isNaN(cLng)) {
          puntosCoords.push([cLat, cLng]);
        }
      }

      detalleAsignacion.Paradas.forEach((p, idx) => {
        const pLat = parseFloat(p.Latitud);
        const pLng = parseFloat(p.Longitud);
        if (isNaN(pLat) || isNaN(pLng)) return;

        puntosCoords.push([pLat, pLng]);

        const esEntregado = p.EstadoEntrega === "Entregado";

        const stopIcon = L.divIcon({
          className: "bg-transparent border-0",
          html: `
            <div style="
              background: ${esEntregado ? "#15803d" : "#475569"};
              color: white;
              border-radius: 4px;
              width: 22px;
              height: 22px;
              display: flex;
              align-items: center;
              justify-content: center;
              font-weight: 700;
              font-size: 12px;
              border: 1px solid white;
              box-shadow: 0 1px 3px rgba(0,0,0,0.25);
            ">
              ${p.OrdenVisita || idx + 1}
            </div>
          `,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
          popupAnchor: [0, -12]
        });

        const escStop = (v) =>
          String(v ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
        const stopMarker = L.marker([pLat, pLng], { icon: stopIcon }).addTo(layer);
        stopMarker.bindPopup(`
          <div style="font-size: 12px; min-width: 180px;">
            <b>Parada ${escStop(p.OrdenVisita || idx + 1)}: ${escStop(p.NombrePuntoVenta)}</b><br/>
            <span>Cliente: ${escStop(p.NombreCliente)}</span><br/>
            <span>Estado: <b>${escStop(p.EstadoEntrega)}</b></span>
            ${p.MontoPedido ? `<br/><span>Monto: Bs. ${parseFloat(p.MontoPedido).toFixed(2)}</span>` : ""}
          </div>
        `);
      });

      // Trazar ruta vial real por calles con OSRM (fallback a línea punteada si OSRM no responde)
      if (puntosCoords.length > 1) {
        const colorRuta = detalleAsignacion.ColorHex || "#0369A1";
        const dibujarPolyline = (coordsLatLng, esFallback = false) => {
          if (cancelado || !mapInstanceRef.current) return;
          if (routePolylineRef.current) {
            try {
              mapInstanceRef.current.removeLayer(routePolylineRef.current);
            } catch {}
            routePolylineRef.current = null;
          }
          routePolylineRef.current = L.polyline(coordsLatLng, {
            color: colorRuta,
            weight: esFallback ? 3 : 4,
            opacity: esFallback ? 0.75 : 0.9,
            dashArray: esFallback ? "6, 8" : undefined,
          }).addTo(mapInstanceRef.current);
        };

        const osrmCoords = puntosCoords
          .map(([lt, lg]) => `${Number(lg).toFixed(5)},${Number(lt).toFixed(5)}`)
          .join(";");

        if (osrmCacheRef.current.has(osrmCoords)) {
          dibujarPolyline(osrmCacheRef.current.get(osrmCoords), false);
        } else {
          osrmController = new AbortController();
          const timeoutId = setTimeout(() => osrmController?.abort(), 3000);
          fetch(
            `https://router.project-osrm.org/route/v1/driving/${osrmCoords}?overview=full&geometries=geojson`,
            { signal: osrmController.signal }
          )
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
              clearTimeout(timeoutId);
              if (cancelado) return;
              const geom = json?.routes?.[0]?.geometry?.coordinates;
              if (Array.isArray(geom) && geom.length > 1) {
                const latLngs = geom.map(([lg, lt]) => [lt, lg]);
                osrmCacheRef.current.set(osrmCoords, latLngs);
                dibujarPolyline(latLngs, false);
              } else {
                dibujarPolyline(puntosCoords, true);
              }
            })
            .catch(() => {
              clearTimeout(timeoutId);
              if (!cancelado) {
                dibujarPolyline(puntosCoords, true);
              }
            });
        }
      }
    }

    // Ajustar límites del mapa
    if (choferesFiltrados.length > 0 && !choferSeleccionado) {
      const markersCoords = choferesFiltrados
        .map((ch) => [parseFloat(ch.Latitud), parseFloat(ch.Longitud)])
        .filter(([lat, lng]) => !isNaN(lat) && !isNaN(lng));
      if (markersCoords.length > 0) {
        try {
          const bounds = L.latLngBounds(markersCoords);
          mapInstanceRef.current.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
        } catch (e) {
          mapInstanceRef.current.setView(obtenerCentroSucursal(sucursal), 14);
        }
      }
    }

    return () => {
      cancelado = true;
      if (osrmController) osrmController.abort();
    };
  }, [choferesFiltrados, choferSeleccionado, detalleAsignacion, leafletLoaded, sucursal]);

  return (
    <div className="space-y-4">
      {/* BARRA SUPERIOR */}
      <PageHeader
        title="Seguimiento"
        branchFilter={
          <div className="flex flex-wrap items-center gap-2">
            <BranchFilter
              sucursal={sucursal}
              onChange={setSucursal}
              sucursales={sucursalesPermitidas}
              esMultisede={esMultisede}
              permiteTodas={true}
            />
            <div className="h-8 inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 rounded shadow-2xs text-xs">
              <label htmlFor="filtro-fecha-rastreo" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Fecha:
              </label>
              <input
                id="filtro-fecha-rastreo"
                type="date"
                value={fechaFiltro}
                onChange={(e) => setFechaFiltro(e.target.value || obtenerFechaHoyBolivia())}
                className="text-xs bg-transparent border-none text-slate-800 dark:text-slate-100 font-medium focus:outline-none cursor-pointer"
              />
              {!esHoy && (
                <span className="text-[10px] uppercase font-semibold tracking-wider px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                  Histórico
                </span>
              )}
            </div>
          </div>
        }
      >
        <div className="flex items-center gap-2">
          {estadoConexion !== ESTADO_EN_LINEA && (
            <div className="hidden sm:inline-flex h-8 items-center gap-1.5 px-2.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <span className={`h-2 w-2 rounded-full ${
                estadoConexion === ESTADO_RECONECTANDO
                  ? "bg-amber-500"
                  : "bg-slate-400"
              }`} />
              <span>{estadoConexion}</span>
            </div>
          )}

          <Button
            type="button"
            size="sm"
            onClick={solicitarUbicacionGPS}
            disabled={solicitandoGps || cargando}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold h-8 rounded gap-1.5 shadow-none"
            title="Solicita reporte GPS inmediato al móvil de todos los repartidores"
          >
            <Navigation className={`h-3.5 w-3.5 shrink-0 ${solicitandoGps ? "animate-spin" : ""}`} />
            <span>{solicitandoGps ? "Solicitando..." : "Pedir GPS"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => cargarTelemetria(false, true)}
            disabled={cargando}
            className="text-xs font-medium text-slate-700 dark:text-slate-300 h-8 rounded border-slate-200 dark:border-slate-800 gap-1.5"
            title={ultimaActualizacion ? `Actualizar ubicaciones (${tiempoRelativo})` : "Actualizar ubicaciones"}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin text-[#1C96C5]" : ""}`} />
            <span>Actualizar</span>
          </Button>
        </div>

        {import.meta.env?.DEV && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMostrarPruebas((prev) => !prev)}
              className={`h-8 text-xs px-2.5 rounded border font-medium transition-colors ${
                mostrarPruebas
                  ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-slate-300 dark:border-slate-600"
                  : "bg-transparent text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
              title="Mostrar u ocultar choferes de prueba (TEST_*)"
            >
              Pruebas
            </button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalSimuladorAbierto(true)}
              className="text-xs font-medium text-slate-600 dark:text-slate-300 h-8 rounded border-slate-200 dark:border-slate-800 gap-1.5"
              title="Abrir simulador de telemetría GPS"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>Simulador</span>
            </Button>
          </div>
        )}
      </PageHeader>

      {/* CONTENIDO PRINCIPAL: MAPA Y PANEL LATERAL */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* PANEL LATERAL: LISTA DE CHOFERES */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                <Input
                  type="text"
                  placeholder="Buscar chofer o ruta..."
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="pl-8 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                aria-label="Filtrar por chofer"
                value={filtroChoferId}
                onChange={(e) => {
                  const val = e.target.value;
                  setFiltroChoferId(val);
                  if (val === "TODOS") {
                    setChoferSeleccionado(null);
                  } else {
                    const primera = choferesVisiblesBase.find((c) => String(c.IdUsuarioRepartidor) === val);
                    if (primera) setChoferSeleccionado(primera);
                  }
                }}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#1C96C5] sm:max-w-[175px]"
              >
                <option value="TODOS">Todos los choferes</option>
                {opcionesChoferes.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.nombre}{op.rutas > 1 ? ` (${op.rutas})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium px-0.5">
              <span>{choferesFiltrados.length} {choferesFiltrados.length === 1 ? "ruta activa" : "rutas activas"}</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400" title={`Hora: ${ultimaActualizacion.toLocaleTimeString()}`}>
                actualizado {tiempoRelativo} ({ultimaActualizacion.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})
              </span>
            </div>
          </div>

          {/* LISTADO DE TARJETAS DE CHOFERES */}
          <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
            {choferesFiltrados.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
                No hay repartidores disponibles.
              </div>
            ) : (
              choferesFiltrados.map((ch, idxCard) => {
                const esSeleccionado = esMismaAsignacion(choferSeleccionado, ch);
                const porcentaje = ch.TotalParadas > 0 ? Math.round((ch.ParadasCompletadas / ch.TotalParadas) * 100) : 0;
                const frescura = formatearFrescuraSenal(ch.SegundosDesdeUltimoReporte, ch.FechaHoraPing);
                const horaReporte = ch.FechaHoraPing
                  ? new Date(ch.FechaHoraPing).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                  : null;

                return (
                  <div
                    key={ch.IdAsignacionRuta ? `asig-${ch.IdAsignacionRuta}` : `usr-${ch.IdUsuarioRepartidor}-${idxCard}`}
                    onClick={() => centrarEnChofer(ch)}
                    className={`p-3 bg-white dark:bg-slate-900 border rounded cursor-pointer transition-all ${
                      esSeleccionado
                        ? "border-[#1C96C5] ring-1 ring-[#1C96C5] bg-sky-50/20 dark:bg-sky-950/70"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 text-xs block">
                            {ch.NombreRepartidor}
                          </span>
                        </div>
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium block mt-0.5">
                          {ch.NombreRuta || "Sin Ruta Asignada"} • {ch.NombreZona || "Sucre"}
                        </span>
                      </div>

                      {frescura.enLinea ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                          {frescura.texto}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700" title={ch.FechaHoraPing ? `Reporte: ${new Date(ch.FechaHoraPing).toLocaleTimeString()}` : "Sin señal"}>
                          <Clock className="h-2.5 w-2.5 text-slate-400 dark:text-slate-500" />
                          <span>{frescura.texto}</span>
                        </span>
                      )}
                    </div>

                    {/* SENSORES Y TELEMETRÍA */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                      <div className="flex items-center gap-1">
                        <Gauge className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        <span>{ch.Velocidad || 0} km/h</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <BatteryCharging className="h-3 w-3 text-emerald-600" />
                        <span>{ch.Bateria || 100}%</span>
                      </div>
                      <div className="flex items-center gap-1 text-right justify-end" title={ch.FechaHoraPing ? `Reporte: ${new Date(ch.FechaHoraPing).toLocaleTimeString()}` : "Sin reporte"}>
                        <Clock className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                        <span>{horaReporte || "—"}</span>
                      </div>
                    </div>

                    {/* PROGRESO DE PARADAS */}
                    <div className="mt-2.5">
                      <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        <span>Paradas atendidas</span>
                        <span className="font-semibold font-mono tabular-nums">
                          {ch.ParadasCompletadas || 0} / {ch.TotalParadas || 0} ({porcentaje}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-xs h-1.5 overflow-hidden">
                        <div
                          className="bg-[#1C96C5] h-1.5 rounded-xs transition-all duration-300"
                          style={{ width: `${porcentaje}%` }}
                        ></div>
                      </div>
                    </div>

                    {/* ESTADO OPERATIVO Y BOTONES DE RUTA (Cierre/liquidación pertenece a Contabilidad) */}
                    <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Estado operativo:</span>
                        <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {ch.EstadoAsignacion || (ch.IdAsignacionRuta ? "En Ruta" : "Disponible")}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {ch.IdAsignacionRuta && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIdAsignacionParaModal(ch.IdAsignacionRuta);
                              setModalParadasAbierto(true);
                            }}
                            className="h-7 text-xs font-medium px-2.5 rounded border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-[#1C96C5]"
                            title="Ver paradas de la ruta"
                          >
                            <Navigation className="h-3 w-3 mr-1" />
                            Paradas
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* CONTENEDOR DEL MAPA LEAFLET */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden relative isolate z-0 h-[660px]">
          <div
            ref={mapContainerRef}
            className="w-full h-full z-0"
            style={{ minHeight: "660px" }}
          ></div>

          {/* CONTROLES FLOTANTES EN LA ESQUINA SUPERIOR IZQUIERDA */}
          <div className="absolute top-3 left-3 z-[400] flex items-center gap-2 pointer-events-auto">
            <button
              onClick={() => {
                const m = mapInstanceRef.current;
                if (m && m._mapPane) {
                  try {
                    const centro = obtenerCentroSucursal(sucursal);
                    m.flyTo(centro, 14, { animate: true });
                    m.invalidateSize();
                  } catch {}
                }
              }}
              type="button"
              className="flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-[#1C96C5] hover:border-[#1C96C5] transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#1C96C5]" />
              <span>Centrar {sucursal === "2" || sucursal === 2 ? "Potosí" : (sucursal === "1" || sucursal === 1 ? "Sucre" : "Sede")}</span>
            </button>
            {esMultisede && (sucursal === "todas" || !sucursal) && (
              <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const m = mapInstanceRef.current;
                    if (m && m._mapPane) m.flyTo(SUCRE_CENTER, 14, { animate: true });
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#1C96C5] hover:bg-slate-50 dark:hover:bg-slate-800 rounded"
                >
                  Sucre
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const m = mapInstanceRef.current;
                    if (m && m._mapPane) m.flyTo(POTOSI_CENTER, 14, { animate: true });
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#1C96C5] hover:bg-slate-50 dark:hover:bg-slate-800 rounded"
                >
                  Potosí
                </button>
              </div>
            )}
          </div>

          {/* LEYENDA FLOTANTE SOBRE EL MAPA */}
          <div className="absolute top-3 right-3 z-[400] bg-white dark:bg-slate-900 p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1.5 pointer-events-auto">
            <span className="font-semibold text-slate-800 dark:text-slate-200 block text-xs uppercase tracking-wider">
              Referencia
            </span>
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#0369A1]"></span>
              <span>Camión de Reparto</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="h-2.5 w-2.5 rounded-xs bg-emerald-700"></span>
              <span>Parada Entregada</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <span className="h-2.5 w-2.5 rounded-xs bg-slate-500"></span>
              <span>Parada Pendiente</span>
            </div>
          </div>
        </div>
      </div>

      {/* MODALES */}
      <PanelErrorBoundary titulo="Detalle de Paradas GPS" onClose={() => setModalParadasAbierto(false)}>
        <ModalDetalleParadasGPS
          idAsignacion={idAsignacionParaModal}
          abierto={modalParadasAbierto}
          onCerrar={() => setModalParadasAbierto(false)}
          onActualizacion={() => {
            cargarTelemetria();
          }}
        />
      </PanelErrorBoundary>

      {import.meta.env?.DEV && (
        <PanelErrorBoundary titulo="Simulador GPS" onClose={() => setModalSimuladorAbierto(false)}>
          <ModalSimuladorGPS
            repartidores={choferes}
            repartidorSeleccionado={choferSeleccionado}
            abierto={modalSimuladorAbierto}
            onCerrar={() => setModalSimuladorAbierto(false)}
            onPingEmitido={() => {
              cargarTelemetria();
            }}
          />
        </PanelErrorBoundary>
      )}
    </div>
  );
}
