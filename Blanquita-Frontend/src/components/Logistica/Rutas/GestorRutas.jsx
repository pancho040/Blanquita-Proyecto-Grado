import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import TabPills from "@/components/common/TabPills";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { 
  ObtenerZonas, 
  CrearZona, 
  ActualizarZona,
  ObtenerRutas, 
  CrearRuta, 
  ObtenerRutaDetalle, 
  GuardarPuntosVentaRuta,
  ObtenerRepartidores,
  ObtenerAsignaciones,
  CrearAsignacion,
  CancelarAsignacionRuta,
} from "@/services/Logistica/RutaService";
import { ObtenerTodosPuntosVenta } from "@/services/Logistica/ClienteService";
import { obtenerFechaHoyBolivia, sumarDiasBolivia } from "@/utils/fechas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { 
  MapPin, 
  Route, 
  Plus, 
  Loader2, 
  ArrowUp, 
  ArrowDown, 
  Trash2, 
  Map as MapIcon, 
  ListOrdered, 
  Navigation,
  Search,
  AlertCircle,
  Store,
  Radio,
  Lock,
  RotateCcw,
  ShieldCheck,
  Calendar,
  Truck,
  UserCheck,
  Clock,
  Boxes,
  FileText,
  CheckCircle2,
  ArrowRightLeft,
  Users,
  XCircle,
  Pencil,
} from "lucide-react";
import MapaRuta from "./MapaRuta";
import BuscadorSelect from "../Common/BuscadorSelect";
import MapaSelectorUbicacion from "../Common/MapaSelectorUbicacion";
import AlertaSolicitudesCargaBanner from "../Reparto/AlertaSolicitudesCargaBanner";
import EditorParadasDinamicoModal from "./EditorParadasDinamicoModal";
import ModalReasignarParadas from "./ModalReasignarParadas";
import ModalReasignarRuta from "../Asignaciones/ModalReasignarRuta";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import { PanelErrorBoundary } from "@/components/common/PanelErrorBoundary";
import { SkeletonCards } from "@/components/common/LoadingStates";
import { cache } from "@/lib/cacheService";
import { useLogisticaEventos, useEstadoConexionLogistica, ESTADO_EN_LINEA, ESTADO_RECONECTANDO } from "@/services/Logistica/LogisticaSSEClient";
import RastreoChoferesGPS from "./RastreoChoferesGPS";
import { useTiempoRelativo } from "@/hooks/useTiempoRelativo";
import { invalidarCache } from "@/lib/api-cache";

const DIAS_SEMANA = {
  1: "Lunes",
  2: "Martes",
  3: "Miércoles",
  4: "Jueves",
  5: "Viernes",
  6: "Sábado",
  7: "Domingo"
};

const OPCIONES_DIAS = Object.entries(DIAS_SEMANA).map(([num, nom]) => ({
  value: num,
  label: nom,
  sublabel: `Día de reparto semanal`
}));

function obtenerDiaSemanaBolivia(fechaIso) {
  const [y, m, d] = String(fechaIso || "").split("-").map(Number);
  if (!y || !m || !d) return 1;
  const jsDay = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function construirPoligonoDesdeCentro(lat, lng, radioMetros = 1600) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  const radio = Math.max(200, Number(radioMetros) || 1600);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
  const dLat = radio / 111320;
  const dLng = radio / (111320 * Math.max(0.2, Math.cos((latNum * Math.PI) / 180)));
  const minLng = Number((lngNum - dLng).toFixed(6));
  const maxLng = Number((lngNum + dLng).toFixed(6));
  const minLat = Number((latNum - dLat).toFixed(6));
  const maxLat = Number((latNum + dLat).toFixed(6));
  return {
    type: "Polygon",
    coordinates: [[
      [minLng, maxLat],
      [maxLng, maxLat],
      [maxLng, minLat],
      [minLng, minLat],
      [minLng, maxLat],
    ]],
  };
}

export default function GestorRutas({ usuario = null }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede,
    cargando: cargandoAlcance,
    listoParaConsultar,
    errorAlcance,
    reintentar
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [zonas, setZonas] = useState([]);
  const [rutas, setRutas] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modo de vista unificada: 'vivo' (Rastreo GPS en tiempo real) vs 'planificacion' (Zonas y Rutas)
  const [vistaPrincipal, setVistaPrincipal] = useState(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      const v = p.get("vista");
      if (v === "planificacion" || v === "rutas") return "planificacion";
      if (v === "vivo" || v === "rastreo") return "vivo";
    }
    return "vivo";
  });

  const cambiarVista = (nuevaVista) => {
    setVistaPrincipal(nuevaVista);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("vista", nuevaVista);
      window.history.replaceState({}, "", url.toString());
    }
  };

  // Selector de fecha de rutas (Rutas de Hoy vs Rutas Históricas/Futuras)
  const hoyStr = useMemo(() => obtenerFechaHoyBolivia(), []);
  const [fechaFiltro, setFechaFiltro] = useState(hoyStr);
  const [repartidores, setRepartidores] = useState([]);
  const repartidoresFiltrados = useMemo(() => {
    return repartidores.filter((rep) => {
      if (!import.meta.env?.DEV) {
        const nombre = (rep.NombreCompleto || rep.NombreRepartidor || "").toUpperCase();
        if (nombre.startsWith("TEST_") || nombre.includes("PRUEBA")) {
          return false;
        }
      }
      return true;
    });
  }, [repartidores]);
  const [asignaciones, setAsignaciones] = useState([]);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const tiempoRelativo = useTiempoRelativo(ultimaActualizacion);
  const abortControllerRef = useRef(null);

  // Plantillas automáticas de chofer por ruta (localStorage)
  const [plantillasAuto, setPlantillasAuto] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const g = localStorage.getItem("blanquita_rutas_plantilla_auto");
        return g ? JSON.parse(g) : {};
      } catch {
        return {};
      }
    }
    return {};
  });

  const toggleAsignacionAutomatica = (idRuta, idChofer) => {
    const copia = { ...plantillasAuto };
    if (copia[idRuta] === idChofer) {
      delete copia[idRuta];
      toast.info("Asignación automática deshabilitada para esta ruta");
    } else {
      copia[idRuta] = idChofer;
      toast.success("Plantilla guardada: este chofer se asignará automáticamente a esta ruta");
    }
    setPlantillasAuto(copia);
    if (typeof window !== "undefined") {
      localStorage.setItem("blanquita_rutas_plantilla_auto", JSON.stringify(copia));
    }
  };

  // Modales
  const [modalEditorParadas, setModalEditorParadas] = useState(false);
  const [modalAsignarRuta, setModalAsignarRuta] = useState(false);
  const [rutaParaAsignar, setRutaParaAsignar] = useState(null);
  const [choferAsignarId, setChoferAsignarId] = useState("");
  const [kmInicialAsignar, setKmInicialAsignar] = useState("45120");
  const [guardandoAsignacion, setGuardandoAsignacion] = useState(false);
  const [modalReasignar, setModalReasignar] = useState(false);
  const [asignacionParaReasignar, setAsignacionParaReasignar] = useState(null);
  const [modalReasignarChofer, setModalReasignarChofer] = useState(false);
  const [asignacionParaReasignarChofer, setAsignacionParaReasignarChofer] = useState(null);
  const [modalCancelarRuta, setModalCancelarRuta] = useState(false);
  const [asignacionParaCancelar, setAsignacionParaCancelar] = useState(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState("");
  const [cancelandoRuta, setCancelandoRuta] = useState(false);

  // Filtros del panel izquierdo de rutas (por defecto día actual en Bolivia)
  const [filtroZona, setFiltroZona] = useState("TODAS");
  const [filtroDia, setFiltroDia] = useState(() => String(obtenerDiaSemanaBolivia(obtenerFechaHoyBolivia())));
  const [busquedaRuta, setBusquedaRuta] = useState("");

  // Modal Zona (Crear o Editar área geográfica)
  const [modalZona, setModalZona] = useState(false);
  const [zonaEditandoId, setZonaEditandoId] = useState(null);
  const [nuevaZona, setNuevaZona] = useState({ NombreZona: "", Descripcion: "", RadioMetros: 1600 });
  const [zonaCoords, setZonaCoords] = useState({ lat: -19.0345, lng: -65.2530 });

  // Modal Ruta
  const [modalRuta, setModalRuta] = useState(false);
  const [nuevaRuta, setNuevaRuta] = useState({
    IdZonaDistribucion: "",
    NombreRuta: "",
    DiaSemana: 1,
    Descripcion: ""
  });

  // Itinerario seleccionado
  const [rutaSeleccionada, setRutaSeleccionada] = useState(null);
  const rutaSeleccionadaRef = useRef(null);
  useEffect(() => {
    rutaSeleccionadaRef.current = rutaSeleccionada;
  }, [rutaSeleccionada]);

  const [puntosRuta, setPuntosRuta] = useState([]);
  const [subTabRuta, setSubTabRuta] = useState("mapa");
  const [todosPuntosVenta, setTodosPuntosVenta] = useState([]);
  const [guardandoItinerario, setGuardandoItinerario] = useState(false);

  // Selector para agregar paradas con BuscadorSelect
  const [puntoSeleccionadoParaAgregar, setPuntoSeleccionadoParaAgregar] = useState("");

  const seleccionarRuta = useCallback(async (r) => {
    setRutaSeleccionada(r);
    try {
      const detalle = await ObtenerRutaDetalle(r.IdRutaDistribucion);
      const puntos = detalle.PuntosVenta || [];

      // Enriquecer paradas con pedidos programados y frecuencias
      let paradasConfig = {};
      if (typeof window !== "undefined") {
        try {
          const g = localStorage.getItem("blanquita_paradas_config");
          if (g) paradasConfig = JSON.parse(g);
        } catch {}
      }

      const parsearItemsParada = (raw) => {
        if (!raw) return [];
        if (Array.isArray(raw)) return raw;
        if (typeof raw === "string") {
          try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        }
        return [];
      };

      const enriquecidos = puntos.map((p, idx) => {
        const pvId = p.IdPuntoVenta || p.id_punto_venta;
        const cfg = paradasConfig[pvId] || {};
        const itemsProg = parsearItemsParada(p.items_programados_json || p.ItemsProgramadosJson);
        const totalEst = itemsProg.reduce(
          (acc, it) => acc + Number(it.Subtotal ?? (Number(it.Cantidad || 0) * Number(it.PrecioUnitario || 0))),
          0
        );
        const textoDesdeItems = itemsProg.length > 0
          ? itemsProg.map((it) => `${it.Nombre || it.nombre || "Producto"} (${it.Cantidad || it.cantidad || 0} un.)`).join(", ")
          : "";
        const saldoCxc = Number(p.saldo_pendiente_cxc || 0);
        const maxDiasMora = Number(p.max_dias_mora || 0);
        const bloqueadoMora = Boolean(p.bloqueado_mora || maxDiasMora > 30);
        const detalleDeudas = parsearItemsParada(p.detalle_deudas_cxc);
        const tieneVenta = itemsProg.length > 0 || totalEst > 0;
        const tieneDeuda = saldoCxc > 0.01;
        const tipoVisita =
          tieneDeuda && !tieneVenta
            ? "SOLO_COBRO"
            : tieneDeuda && tieneVenta
            ? "VENTA_Y_COBRO"
            : "VENTA";
        const estadoVisitaHoy = String(p.estado_visita_hoy || (p.esEjecutada ? "ENTREGADO" : "PENDIENTE")).toUpperCase();
        const esEjecutada = Boolean(p.esEjecutada || estadoVisitaHoy === "ENTREGADO" || estadoVisitaHoy === "COBRADO" || estadoVisitaHoy === "NO_ENTREGADO");
        return {
          ...p,
          esEjecutada,
          estadoVisitaHoy,
          fechaVisitaHoy: p.fecha_visita_hoy || null,
          montoCobradoHoy: Number(p.monto_cobrado_hoy || 0),
          itemsProgramados: itemsProg,
          totalEstimadoParada: totalEst,
          saldoCxc,
          maxDiasMora,
          bloqueadoMora,
          detalleDeudas,
          tipoVisita,
          frecuencia: p.frecuencia_visita || p.frecuencia || p.Frecuencia || cfg.frecuencia || "DIARIO",
          productosHabituales: textoDesdeItems || p.productosHabituales || p.ProductosHabituales || cfg.productosHabituales || "Sin productos definidos",
          OrdenVisita: p.OrdenVisita || idx + 1
        };
      });

      setPuntosRuta(enriquecidos);
    } catch {
      setPuntosRuta([]);
    }
  }, []);

  // Escuchar actualizaciones de configuración de paradas para refrescar reactivamente
  useEffect(() => {
    const handleConfigUpdate = () => {
      if (rutaSeleccionadaRef.current) {
        seleccionarRuta(rutaSeleccionadaRef.current);
      }
    };
    window.addEventListener("blanquita:paradas-config-updated", handleConfigUpdate);
    return () => window.removeEventListener("blanquita:paradas-config-updated", handleConfigUpdate);
  }, [seleccionarRuta]);

  const cargarDatos = useCallback(async (silencioso = false, forzar = false) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      if (!silencioso) setLoading(true);
      if (forzar) {
        invalidarCache("/api/logistica/zonas");
        invalidarCache("/api/logistica/rutas");
        invalidarCache("/api/logistica/repartidores");
        invalidarCache("/api/logistica/asignaciones");
      }

      const [resZ, resR, resPv, resRep, resAsig] = await Promise.allSettled([
        ObtenerZonas(sid),
        ObtenerRutas(null, sid),
        ObtenerTodosPuntosVenta(sid),
        ObtenerRepartidores(sid),
        ObtenerAsignaciones(fechaFiltro, null, sid)
      ]);
      const z = resZ.status === "fulfilled" && Array.isArray(resZ.value) ? resZ.value : [];
      const r = resR.status === "fulfilled" && Array.isArray(resR.value) ? resR.value : [];
      const pv = resPv.status === "fulfilled" && Array.isArray(resPv.value) ? resPv.value : [];
      const rep = resRep.status === "fulfilled" && Array.isArray(resRep.value) ? resRep.value : [];
      const asig = resAsig.status === "fulfilled" ? (Array.isArray(resAsig.value) ? resAsig.value : resAsig.value?.items || []) : [];

      setZonas(z);
      setRutas(r);
      setTodosPuntosVenta(pv);
      setRepartidores(rep);
      setAsignaciones(asig);
      setUltimaActualizacion(new Date());

      if (r.length > 0 && (!rutaSeleccionadaRef.current || !r.some(item => item.IdRutaDistribucion === rutaSeleccionadaRef.current.IdRutaDistribucion))) {
        const diaHoy = Number(obtenerDiaSemanaBolivia(obtenerFechaHoyBolivia()));
        const rutasHoy = r.filter((item) => Number(item.DiaSemana || item.dia_semana || 0) === diaHoy);
        const rutaEnCursoHoy = rutasHoy.find((item) =>
          (asig || []).some(
            (a) =>
              Number(a.IdRutaDistribucion) === Number(item.IdRutaDistribucion) &&
              ["en ruta", "en proceso", "aprobada", "pendiente"].includes(String(a.Estado || "").toLowerCase())
          )
        );
        seleccionarRuta(rutaEnCursoHoy || rutasHoy[0] || r[0]);
      } else if (rutaSeleccionadaRef.current && r.some(item => item.IdRutaDistribucion === rutaSeleccionadaRef.current.IdRutaDistribucion)) {
        seleccionarRuta(rutaSeleccionadaRef.current);
      } else if (r.length === 0) {
        setRutaSeleccionada(null);
        setPuntosRuta([]);
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        if (!silencioso) toast.error(err.message || "Error al cargar rutas y zonas");
      }
    } finally {
      if (!silencioso) setLoading(false);
    }
  }, [sucursal, fechaFiltro, seleccionarRuta]);

  const estadoConexion = useEstadoConexionLogistica();
  const wsConectado = estadoConexion === ESTADO_EN_LINEA;

  // Carga reactiva al cambiar sucursal o fecha bloqueada si no está listoParaConsultar
  useEffect(() => {
    if (listoParaConsultar) {
      cargarDatos(false, true);
    }
  }, [sucursal, fechaFiltro, listoParaConsultar, cargarDatos]);

  // Eventos SSE en tiempo real
  useLogisticaEventos({
    tipos: [
      "ruta_reordenada",
      "solicitud_carga_recibida",
      "CHOFER_EN_LINEA",
      "CHOFER_ACTUALIZADO",
      "CHOFER_CREADO",
      "CHOFER_SIN_SEÑAL",
      "ASIGNACION_ACTUALIZADA",
      "ASIGNACION_COMPLETADA",
      "CARGA_APROBADA",
    ],
    onEvento: (datos, tipo) => {
      if (tipo === "CHOFER_ACTUALIZADO") {
        invalidarCache("/api/logistica/repartidores");
        if (datos && (datos.id_chofer || datos.id_usuario)) {
          const idChofer = Number(datos.id_chofer || datos.id_usuario);
          setRepartidores((prev) =>
            prev.map((r) =>
              Number(r.IdUsuario) === idChofer
                ? { ...r, IdEstadoUsuario: datos.id_estado ?? r.IdEstadoUsuario }
                : r
            )
          );
        }
        cargarDatos(true, true);
      } else if (tipo === "CHOFER_EN_LINEA" || tipo === "CHOFER_CREADO" || tipo === "CHOFER_SIN_SEÑAL") {
        invalidarCache("/api/logistica/repartidores");
        cargarDatos(true, true);
      } else {
        cargarDatos(true);
      }
    },
  });

  useEffect(() => {
    const handleSseEvent = () => cargarDatos(true);
    const handleFallbackPoll = () => cargarDatos(true);
    const handleFocus = () => cargarDatos(true);

    window.addEventListener("blanquita:sse-event", handleSseEvent);
    window.addEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("blanquita:sse-event", handleSseEvent);
      window.removeEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);
      window.removeEventListener("focus", handleFocus);
    };
  }, [cargarDatos]);

  // Fallback: auto-refresco periódico cada 45s si no está en línea y ventana visible
  useEffect(() => {
    if (wsConectado || !listoParaConsultar) return;
    const intervaloFallback = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        cargarDatos(true);
      }
    }, 45000);
    return () => clearInterval(intervaloFallback);
  }, [wsConectado, listoParaConsultar, cargarDatos]);

  // Opciones para BuscadorSelect de Zonas
  const opcionesZonas = useMemo(() => {
    return zonas.map((z) => ({
      value: String(z.IdZonaDistribucion),
      label: z.NombreZona,
      sublabel: z.Descripcion || "Zona urbana Sucre",
      icon: <MapPin className="h-4 w-4" />
    }));
  }, [zonas]);

  // Opciones de comercios para agregar a la ruta con selector rápido
  const opcionesPuntosVentaDisponibles = useMemo(() => {
    const idsEnRuta = new Set(puntosRuta.map((p) => p.IdPuntoVenta));
    return todosPuntosVenta
      .filter((p) => !idsEnRuta.has(p.IdPuntoVenta))
      .map((pv) => ({
        value: String(pv.IdPuntoVenta),
        label: pv.NombreCliente,
        sublabel: `${pv.NombrePuntoVenta} • ${pv.Direccion}`,
        badge: pv.Latitud && pv.Longitud ? "GPS OK" : "Sin GPS",
        icon: <Store className="h-4 w-4" />
      }));
  }, [todosPuntosVenta, puntosRuta]);

  // Filtrado de rutas en memoria
  const rutasFiltradas = useMemo(() => {
    return rutas.filter((r) => {
      if (filtroZona !== "TODAS" && String(r.IdZonaDistribucion) !== String(filtroZona)) return false;
      if (filtroDia !== "TODOS" && String(r.DiaSemana) !== String(filtroDia)) return false;
      if (busquedaRuta.trim()) {
        const q = busquedaRuta.toLowerCase();
        const enNombre = r.NombreRuta?.toLowerCase().includes(q);
        const enZona = r.NombreZona?.toLowerCase().includes(q);
        if (!enNombre && !enZona) return false;
      }
      return true;
    });
  }, [rutas, filtroZona, filtroDia, busquedaRuta]);

  const paginacionRutas = usePaginacion(rutasFiltradas, 10);

  const abrirModalZona = (zonaExistente = null) => {
    if (zonaExistente) {
      setZonaEditandoId(zonaExistente.IdZonaDistribucion);
      setNuevaZona({
        NombreZona: zonaExistente.NombreZona || "",
        Descripcion: zonaExistente.Descripcion || "",
        RadioMetros: Number(zonaExistente.radio_metros || zonaExistente.RadioMetros || 1600),
      });
      setZonaCoords({
        lat: Number(zonaExistente.centro_lat || zonaExistente.CentroLat || -19.0435),
        lng: Number(zonaExistente.centro_lng || zonaExistente.CentroLng || -65.2580),
      });
    } else {
      setZonaEditandoId(null);
      setNuevaZona({ NombreZona: "", Descripcion: "", RadioMetros: 1600 });
      const centroDefault =
        sucursal === "2" || sucursal === 2
          ? { lat: -19.5836, lng: -65.7531 }
          : sucursal === "3" || sucursal === 3
          ? { lat: -21.5355, lng: -64.7296 }
          : { lat: -19.0435, lng: -65.2580 };
      setZonaCoords(centroDefault);
    }
    setModalZona(true);
  };

  const handleCrearZona = async (e) => {
    e.preventDefault();
    if (!nuevaZona.NombreZona.trim()) return;
    try {
      const radioMetros = Math.max(200, Number(nuevaZona.RadioMetros) || 1600);
      const poligono = construirPoligonoDesdeCentro(zonaCoords.lat, zonaCoords.lng, radioMetros);
      const payload = {
        NombreZona: nuevaZona.NombreZona.trim(),
        Descripcion: nuevaZona.Descripcion.trim(),
        IdSucursal: sucursal && sucursal !== "todas" ? Number(sucursal) : 1,
        centro_lat: Number(zonaCoords.lat),
        centro_lng: Number(zonaCoords.lng),
        radio_metros: radioMetros,
        poligono_geojson: poligono,
      };
      if (zonaEditandoId) {
        await ActualizarZona(zonaEditandoId, payload);
        toast.success("Área y datos de la zona actualizados con éxito.");
      } else {
        await CrearZona(payload);
        toast.success("Zona creada con éxito.");
      }
      cache.invalidate("logistica:zonas");
      setZonaEditandoId(null);
      setNuevaZona({ NombreZona: "", Descripcion: "", RadioMetros: 1600 });
      setModalZona(false);
      cargarDatos(false, true);
    } catch (err) {
      toast.error(err.message || "No se pudo guardar la zona. Intenta nuevamente.");
    }
  };

  const handleConfirmarCancelacionRuta = async (e) => {
    e.preventDefault();
    if (!asignacionParaCancelar) return;
    if (!motivoCancelacion.trim() || motivoCancelacion.trim().length < 4) {
      toast.error("Indica un motivo válido para cancelar la ruta.");
      return;
    }
    try {
      setCancelandoRuta(true);
      await CancelarAsignacionRuta(asignacionParaCancelar.IdAsignacionRuta, motivoCancelacion.trim());
      toast.success("Asignación de ruta cancelada correctamente.");
      setModalCancelarRuta(false);
      setAsignacionParaCancelar(null);
      setMotivoCancelacion("");
      cargarDatos(true, true);
    } catch (err) {
      toast.error(err.message || "No se pudo cancelar la ruta. Intenta nuevamente.");
    } finally {
      setCancelandoRuta(false);
    }
  };

  const handleCrearRuta = async (e) => {
    e.preventDefault();
    if (!nuevaRuta.NombreRuta.trim() || !nuevaRuta.IdZonaDistribucion) {
      toast.error("Nombre de ruta y zona son obligatorios");
      return;
    }
    try {
      await CrearRuta({
        ...nuevaRuta,
        IdZonaDistribucion: Number(nuevaRuta.IdZonaDistribucion),
        DiaSemana: Number(nuevaRuta.DiaSemana)
      });
      cache.invalidate("logistica:rutas");
      toast.success("Ruta creada con éxito");
      setNuevaRuta({ IdZonaDistribucion: "", NombreRuta: "", DiaSemana: 1, Descripcion: "" });
      setModalRuta(false);
      cargarDatos(false, true);
    } catch (err) {
      toast.error(err.message || "Error al crear ruta");
    }
  };

  const agregarPuntoDesdeSelector = (idPv) => {
    if (!idPv) return;
    const pvObj = todosPuntosVenta.find((p) => String(p.IdPuntoVenta) === String(idPv));
    if (!pvObj) return;

    if (puntosRuta.some((p) => p.IdPuntoVenta === pvObj.IdPuntoVenta)) {
      toast.info("Este punto de venta ya está en la ruta");
      return;
    }

    const nuevoItem = {
      IdPuntoVenta: pvObj.IdPuntoVenta,
      NombrePuntoVenta: pvObj.NombrePuntoVenta,
      NombreCliente: pvObj.NombreCliente,
      Direccion: pvObj.Direccion,
      Latitud: pvObj.Latitud,
      Longitud: pvObj.Longitud,
      OrdenVisita: puntosRuta.length + 1
    };
    setPuntosRuta([...puntosRuta, nuevoItem]);
    setPuntoSeleccionadoParaAgregar("");
    toast.success(`Parada #${nuevoItem.OrdenVisita} agregada: ${pvObj.NombreCliente}`);
  };

  const moverParada = (index, direccion) => {
    const nuevoIndex = index + direccion;
    if (nuevoIndex < 0 || nuevoIndex >= puntosRuta.length) return;
    const copia = [...puntosRuta];
    const temp = copia[index];
    copia[index] = copia[nuevoIndex];
    copia[nuevoIndex] = temp;
    copia.forEach((item, idx) => {
      item.OrdenVisita = idx + 1;
    });
    setPuntosRuta(copia);
  };

  const eliminarParada = (index) => {
    const objetivo = puntosRuta[index];
    const esEjecutada = Boolean(
      objetivo.esEjecutada ||
      objetivo.Entregado ||
      objetivo.Cobrado ||
      objetivo.Estado === "Entregado" ||
      objetivo.Estado === "Cobrado"
    );
    if (esEjecutada) {
      toast.error("Parada ya ejecutada hoy: no se puede eliminar");
      return;
    }

    const filtrado = puntosRuta.filter((_, idx) => idx !== index);
    filtrado.forEach((item, idx) => {
      item.OrdenVisita = idx + 1;
    });
    setPuntosRuta(filtrado);
  };

  const guardarItinerario = async () => {
    if (!rutaSeleccionada) return;
    try {
      setGuardandoItinerario(true);
      await GuardarPuntosVentaRuta(
        rutaSeleccionada.IdRutaDistribucion,
        puntosRuta.map((p) => ({
          IdPuntoVenta: p.IdPuntoVenta,
          OrdenVisita: p.OrdenVisita
        }))
      );
      toast.success("Itinerario de ruta guardado con éxito");
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "Error al guardar paradas");
    } finally {
      setGuardandoItinerario(false);
    }
  };

  const handleCrearAsignacionRapida = async (e) => {
    e.preventDefault();
    if (!rutaParaAsignar || !choferAsignarId) {
      toast.error("Selecciona un chofer para la asignación");
      return;
    }
    try {
      setGuardandoAsignacion(true);
      await CrearAsignacion({
        IdRutaDistribucion: Number(rutaParaAsignar.IdRutaDistribucion),
        IdUsuarioRepartidor: Number(choferAsignarId),
        FechaAsignacion: fechaFiltro,
        KilometrajeInicial: kmInicialAsignar ? Number(kmInicialAsignar) : 45120,
        Observacion: `Asignación programada (${fechaFiltro})`
      });
      toast.success(`¡Ruta asignada a chofer para el día ${fechaFiltro}!`);
      setModalAsignarRuta(false);
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "Error al asignar ruta");
    } finally {
      setGuardandoAsignacion(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 0. BANDEJA DESTACADA DE SOLICITUDES DE CARGA */}
      <PanelErrorBoundary titulo="Bandeja de Carga" fallback={null}>
        <AlertaSolicitudesCargaBanner sucursal={sucursal} onAprobado={() => cargarDatos(true)} />
      </PanelErrorBoundary>

      {/* SELECTOR DE VISTA UNIFICADA: PLANIFICACIÓN DE RUTAS vs SEGUIMIENTO */}
      <TabPills
        variant="bar"
        tabActiva={vistaPrincipal}
        alCambiarTab={cambiarVista}
        tabs={[
          { id: "planificacion", label: "Planificación", icon: Route },
          { id: "vivo", label: "Seguimiento", icon: Radio },
        ]}
      />

      {vistaPrincipal === "vivo" ? (
        <PanelErrorBoundary titulo="Seguimiento de Flota">
          <RastreoChoferesGPS usuario={usuario} />
        </PanelErrorBoundary>
      ) : (
        <>
          {/* 1. Header con botones de creación */}
          <PageHeader
            title="Rutas"
            branchFilter={
              <BranchFilter
                sucursal={sucursal}
                onChange={setSucursal}
                sucursales={sucursalesPermitidas}
                esMultisede={esMultisede}
                permiteTodas={true}
              />
            }
          >
            <div className="flex items-center gap-1.5">
              {estadoConexion !== ESTADO_EN_LINEA && (
                <div className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800">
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
                variant="outline"
                size="sm"
                onClick={() => cargarDatos(false, true)}
                disabled={loading}
                className="h-8 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 px-3 font-medium text-xs rounded"
                title={ultimaActualizacion ? `Actualizar catálogo de rutas y zonas (${tiempoRelativo})` : "Actualizar catálogo de rutas y zonas"}
              >
                <RotateCcw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[#1C96C5]" : ""}`} />
                <span>Actualizar</span>
              </Button>
            </div>

            <Button 
              variant="outline" 
              size="sm"
              onClick={() => abrirModalZona(null)} 
              className="h-8 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 gap-1.5 font-medium text-xs rounded cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5 text-[#1C96C5]" />
              <span>Zonas y Áreas</span>
            </Button>
            <Button 
              size="sm"
              onClick={() => {
                setNuevaRuta({
                  IdZonaDistribucion: zonas.length > 0 ? String(zonas[0].IdZonaDistribucion) : "",
                  NombreRuta: "",
                  DiaSemana: 1,
                  Descripcion: ""
                });
                setModalRuta(true);
              }} 
              className="h-8 bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 font-semibold px-3 rounded text-xs shadow-none"
            >
              <Plus className="h-4 w-4" />
              <span>Nueva Ruta</span>
            </Button>
          </PageHeader>

      {/* BARRA SUPERIOR DE SELECTOR DE FECHA (RUTAS DE HOY, FUTURAS Y PROGRAMADAS) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[#1C96C5]" />
            <span>Fecha de Despacho:</span>
          </span>
          <Input
            type="date"
            value={fechaFiltro}
            onChange={(e) => setFechaFiltro(e.target.value)}
            className="w-auto h-8 text-xs font-semibold bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
          />
          <div className="inline-flex rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFechaFiltro(hoyStr)}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                fechaFiltro === hoyStr
                  ? "bg-white dark:bg-slate-900 text-[#1C96C5] font-bold shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setFechaFiltro(sumarDiasBolivia(1))}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                fechaFiltro === sumarDiasBolivia(1)
                  ? "bg-white dark:bg-slate-900 text-[#1C96C5] font-bold shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Mañana (+1d)
            </button>
            <button
              type="button"
              onClick={() => setFechaFiltro(sumarDiasBolivia(2))}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                fechaFiltro === sumarDiasBolivia(2)
                  ? "bg-white dark:bg-slate-900 text-[#1C96C5] font-bold shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Pasado (+2d)
            </button>
            <button
              type="button"
              onClick={() => setFechaFiltro(sumarDiasBolivia(7))}
              className={`px-3 py-1 rounded font-medium transition-colors ${
                fechaFiltro === sumarDiasBolivia(7)
                  ? "bg-white dark:bg-slate-900 text-[#1C96C5] font-bold shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Próx. Semana (+7d)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Fecha activa: <strong className="text-slate-800 dark:text-slate-200 font-mono">{fechaFiltro}</strong></span>
          {fechaFiltro === hoyStr ? (
            <Badge className="bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 text-[10px]">
              Hoy (Reparto en Vivo)
            </Badge>
          ) : fechaFiltro > hoyStr ? (
            <Badge className="bg-sky-100 dark:bg-sky-900/80 text-[#1C96C5] border-sky-300 text-[10px] font-semibold">
              Rutas Futuras & Pedidos Programados
            </Badge>
          ) : (
            <Badge variant="outline" className="text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-[10px]">
              Historial Pasado
            </Badge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* PANEL IZQUIERDO: Filtros y Lista de Rutas */}
        <div className="lg:col-span-4 space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide flex items-center gap-1.5">
                  <Route className="h-4 w-4 text-[#1C96C5]" />
                  <span>Rutas de Reparto</span>
                </h3>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                  {rutasFiltradas.length} / {rutas.length}
                </span>
              </div>

              {/* Buscador de rutas */}
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <Input
                  placeholder="Buscar por nombre o zona..."
                  value={busquedaRuta}
                  onChange={(e) => setBusquedaRuta(e.target.value)}
                  className="pl-8 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded"
                />
              </div>

              {/* Filtros de Zona y Día */}
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={filtroZona}
                  onChange={(e) => setFiltroZona(e.target.value)}
                  className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="TODAS">Todas las Zonas</option>
                  {zonas.map((z) => (
                    <option key={z.IdZonaDistribucion} value={z.IdZonaDistribucion}>{z.NombreZona}</option>
                  ))}
                </select>

                <select
                  value={filtroDia}
                  onChange={(e) => setFiltroDia(e.target.value)}
                  className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="TODOS">Todos los Días</option>
                  {Object.entries(DIAS_SEMANA).map(([num, nom]) => (
                    <option key={num} value={num}>{nom}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-3 space-y-2 max-h-[600px] overflow-y-auto">
              {errorAlcance ? (
                <div className="py-8 px-4 text-center bg-red-50/50 dark:bg-rose-950/70 rounded border border-red-200">
                  <AlertCircle className="mx-auto h-6 w-6 text-red-500 mb-1.5" />
                  <p className="text-xs font-semibold text-red-800">No se pudo cargar tu sede</p>
                  <p className="text-[11px] text-red-600 mt-0.5 mb-2.5">Ocurrió un error al verificar tu alcance territorial de sucursales.</p>
                  <Button onClick={reintentar} size="sm" variant="outline" className="gap-1.5 h-7 text-xs">
                    <RotateCcw className="h-3 w-3" />
                    Reintentar
                  </Button>
                </div>
              ) : loading ? (
                <SkeletonCards count={3} columnsClass="grid-cols-1" />
              ) : rutasFiltradas.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No se encontraron rutas con los filtros aplicados.
                </div>
              ) : (
                paginacionRutas.itemsPaginados.map((r) => {
                  const seleccionada = rutaSeleccionada?.IdRutaDistribucion === r.IdRutaDistribucion;
                  const asigsDeRuta = asignaciones.filter((a) => a.IdRutaDistribucion === r.IdRutaDistribucion);
                  const asigActiva = asigsDeRuta.find(
                    (a) => !["cancelada", "finalizada", "incompleta", "abandonada"].includes(String(a.Estado || "").toLowerCase())
                  );
                  const asigMatch = asigActiva || asigsDeRuta[0];
                  const choferAutoId = plantillasAuto[r.IdRutaDistribucion];
                  const choferAutoObj = repartidores.find((rep) => Number(rep.IdUsuario) === Number(choferAutoId));

                  return (
                    <div
                      key={r.IdRutaDistribucion}
                      onClick={() => seleccionarRuta(r)}
                      className={`p-3 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                        seleccionada
                          ? "border-[#1C96C5] bg-sky-50/70 dark:bg-sky-950/40 text-slate-900 dark:text-slate-100"
                          : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-slate-100 text-xs">{r.NombreRuta}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                            <MapPin className="h-3 w-3 text-[#1C96C5]" />
                            <span>{r.NombreZona}</span>
                          </p>
                        </div>
                        <span className="bg-sky-100 dark:bg-sky-900 text-sky-900 dark:text-sky-100 border border-sky-200 dark:border-sky-700 font-semibold text-[11px] px-2 py-0.5 rounded shrink-0">
                          {DIAS_SEMANA[r.DiaSemana] || "Flexible"}
                        </span>
                      </div>

                      {/* Estado del despacho para la fecha seleccionada */}
                      <div className="text-[11px] pt-1 border-t border-slate-100 dark:border-slate-800">
                        {asigMatch ? (
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-slate-700 dark:text-slate-300 font-medium truncate flex items-center gap-1">
                              <Truck className="h-3 w-3 text-[#1C96C5]" />
                              {!asigActiva && (["incompleta", "abandonada"].includes(String(asigMatch.Estado || "").toLowerCase()) || asigMatch.Estado === "Finalizada") ? (
                                <span className="truncate">
                                  <span className="text-slate-500 dark:text-slate-400 font-normal">Último chofer asignado: </span>
                                  <strong className="text-slate-800 dark:text-slate-200 font-semibold">{asigMatch.NombreRepartidor}</strong>
                                </span>
                              ) : (
                                <span className="truncate font-semibold">{asigMatch.NombreRepartidor}</span>
                              )}
                            </span>
                            <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${
                              ["incompleta", "abandonada"].includes(String(asigMatch.Estado || "").toLowerCase()) ? "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800 font-semibold" :
                              asigMatch.Estado === "Finalizada" ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800" :
                              asigMatch.Estado === "En Ruta" ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800" :
                              "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                            }`}>
                              {asigMatch.Estado}
                            </Badge>
                          </div>
                        ) : (
                          <div className="text-slate-400 dark:text-slate-500 italic">
                            Sin despacho programado para {fechaFiltro === hoyStr ? "hoy" : fechaFiltro}
                          </div>
                        )}
                      </div>

                      {/* Switch: Asignación Automática Diaria */}
                      <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 text-[11px]" onClick={(e) => e.stopPropagation()}>
                        <label className="flex items-center gap-1 text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(choferAutoId)}
                            onChange={() => {
                              const defaultChofer = choferAutoId || (repartidores[0]?.IdUsuario);
                              toggleAsignacionAutomatica(r.IdRutaDistribucion, defaultChofer);
                            }}
                            className="rounded text-[#1C96C5] focus:ring-0 h-3 w-3"
                          />
                          <span className="text-[10px] font-medium">Auto-asignación</span>
                        </label>

                        {choferAutoId && (
                          <select
                            value={choferAutoId}
                            onChange={(e) => {
                              toggleAsignacionAutomatica(r.IdRutaDistribucion, Number(e.target.value));
                            }}
                            className="h-6 text-[10px] border border-slate-200 dark:border-slate-800 rounded px-1 bg-white dark:bg-slate-900 max-w-[120px] truncate"
                          >
                            {repartidoresFiltrados.map((rep) => (
                              <option key={rep.IdUsuario} value={rep.IdUsuario}>
                                {rep.NombreCompleto}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {/* Resumen compacto de paradas (la edición vive en el panel derecho) */}
                      <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{r.TotalPuntosVenta || 0} paradas</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {rutasFiltradas.length > 0 && (
              <PaginacionTabla {...paginacionRutas} />
            )}
          </div>
        </div>

        {/* PANEL DERECHO: Mapa y Edición de Paradas */}
        <div className="lg:col-span-8 space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded overflow-hidden">
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Navigation className="h-4 w-4 text-[#1C96C5]" />
                  <span>Itinerario: {rutaSeleccionada ? rutaSeleccionada.NombreRuta : "Selecciona una ruta"}</span>
                </h3>
                {rutaSeleccionada && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Zona: <span className="font-semibold text-slate-800 dark:text-slate-200">{rutaSeleccionada.NombreZona}</span> • Día habitual: <span className="font-semibold text-slate-800 dark:text-slate-200">{DIAS_SEMANA[rutaSeleccionada.DiaSemana]}</span> • <strong className="text-[#1C96C5] font-mono">{puntosRuta.length} paradas</strong>
                  </p>
                )}
              </div>
              {rutaSeleccionada && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setModalEditorParadas(true)}
                    className="bg-[#1C96C5] hover:bg-[#157A9E] text-white font-bold px-3 h-8 text-xs rounded gap-1.5 shadow-none"
                    title="Editar orden, agregar o mover clientes"
                  >
                    <ListOrdered className="h-3.5 w-3.5" />
                    <span>Editar Paradas</span>
                  </Button>
                  {(() => {
                    const asigsDeRuta = asignaciones.filter(
                      (a) => a.IdRutaDistribucion === rutaSeleccionada.IdRutaDistribucion
                    );
                    const asigActiva = asigsDeRuta.find(
                      (a) => !["cancelada", "finalizada", "incompleta", "abandonada"].includes(String(a.Estado || "").toLowerCase())
                    );
                    const asigPrevia = asigsDeRuta[0];

                    if (asigActiva) {
                      return (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <div className="flex items-center gap-1.5 px-2.5 h-8 text-xs font-medium rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                            <Truck className="h-3.5 w-3.5 text-[#1C96C5]" />
                            <span>Asignada a: <strong className="text-slate-900 dark:text-slate-100 font-semibold">{asigActiva.NombreRepartidor}</strong> ({asigActiva.Estado})</span>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAsignacionParaReasignarChofer(asigActiva);
                              setModalReasignarChofer(true);
                            }}
                            className="h-8 px-2.5 text-xs text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/60 gap-1 font-semibold rounded cursor-pointer"
                            title="Reasignar esta ruta a otro chofer"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>Reasignar Chofer</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setAsignacionParaCancelar(asigActiva);
                              setMotivoCancelacion("");
                              setModalCancelarRuta(true);
                            }}
                            className="h-8 px-2.5 text-xs text-red-700 dark:text-red-300 border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 gap-1 font-semibold rounded cursor-pointer"
                            title="Cancelar esta asignación activa"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Cancelar Ruta</span>
                          </Button>
                        </div>
                      );
                    }
                    return (
                      <div className="flex items-center gap-2">
                        {asigPrevia && ["incompleta", "abandonada", "finalizada", "cancelada"].includes(String(asigPrevia.Estado || "").toLowerCase()) && (
                          <span className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/70 border border-amber-200 px-2 py-1 rounded font-medium">
                            Último chofer: <strong className="font-semibold">{asigPrevia.NombreRepartidor}</strong> ({asigPrevia.Estado})
                          </span>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setRutaParaAsignar(rutaSeleccionada);
                            setModalAsignarRuta(true);
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 h-8 text-xs rounded gap-1.5 shadow-none cursor-pointer"
                          title="Asignar o programar esta ruta a un chofer"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          <span>{asigPrevia ? "Reasignar / Continuar Ruta" : "Asignar Ruta a Chofer"}</span>
                        </Button>
                      </div>
                    );
                  })()}
                  <Button
                    onClick={guardarItinerario}
                    disabled={guardandoItinerario}
                    variant="outline"
                    className="text-slate-700 dark:text-slate-300 font-semibold px-3 h-8 text-xs rounded"
                  >
                    {guardandoItinerario && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                    Guardar
                  </Button>
                </div>
              )}
            </div>

            <div className="p-4">
              {rutaSeleccionada ? (
                <div className="space-y-3">
                  <TabPills
                    variant="bar"
                    tabActiva={subTabRuta}
                    alCambiarTab={setSubTabRuta}
                    className="mb-0"
                    tabs={[
                      { id: "mapa", label: "Mapa", icon: MapIcon },
                      { id: "paradas", label: "Paradas", icon: ListOrdered, count: puntosRuta.length },
                      { id: "pedidos_futuros", label: "Pedidos", icon: Boxes },
                      { id: "historial", label: "Historial", icon: Clock },
                    ]}
                  />

                  {/* TAB 1: MAPA */}
                  {subTabRuta === "mapa" && (
                    <div className="space-y-3">
                      <PanelErrorBoundary titulo="Mapa de Ruta">
                        <MapaRuta
                          puntosRuta={puntosRuta}
                          todosPuntosVenta={todosPuntosVenta}
                          rutaSeleccionada={rutaSeleccionada}
                          idSucursal={sucursal}
                          altura="h-[520px]"
                        />
                      </PanelErrorBoundary>
                    </div>
                  )}

                  {/* TAB 2: GESTIÓN DE PARADAS */}
                  {subTabRuta === "paradas" && (
                    <div className="space-y-3">
                      {/* Selector de clientes para agregar a la ruta */}
                      <div className="p-3.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide flex items-center gap-1.5">
                            <Store className="h-3.5 w-3.5 text-[#1C96C5]" />
                            <span>Buscar y Agregar Comercio a la Ruta</span>
                          </Label>
                          <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                            {opcionesPuntosVentaDisponibles.length} comercios disponibles
                          </span>
                        </div>

                        <BuscadorSelect
                          options={opcionesPuntosVentaDisponibles}
                          value={puntoSeleccionadoParaAgregar}
                          onChange={(val) => {
                            setPuntoSeleccionadoParaAgregar(val);
                            agregarPuntoDesdeSelector(val);
                          }}
                          placeholder="Escribe el nombre del cliente o tienda para agregar..."
                          searchPlaceholder="Buscar por cliente, sucursal o dirección..."
                        />
                      </div>

                      {/* Panel de progreso de visitas del día (sin emojis, alto contraste) */}
                      {(() => {
                        const totalPts = puntosRuta.length;
                        const visitadosOk = puntosRuta.filter(
                          (p) => p.estadoVisitaHoy === "ENTREGADO" || p.estadoVisitaHoy === "COBRADO"
                        ).length;
                        const noEntregadosCount = puntosRuta.filter(
                          (p) => p.estadoVisitaHoy === "NO_ENTREGADO"
                        ).length;
                        const pendientesCount = Math.max(0, totalPts - visitadosOk - noEntregadosCount);
                        const pctAvance = totalPts > 0 ? Math.round((visitadosOk / totalPts) * 100) : 0;
                        const tieneAsigHoy = asignaciones.some(
                          (a) =>
                            Number(a.IdRutaDistribucion) === Number(rutaSeleccionada?.IdRutaDistribucion) &&
                            ["en ruta", "en proceso", "aprobada", "pendiente", "completada", "finalizada"].includes(
                              String(a.Estado || "").toLowerCase()
                            )
                        );
                        if (!tieneAsigHoy && visitadosOk === 0 && noEntregadosCount === 0) return null;
                        return (
                          <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-100">
                                  Avance de Ruta Hoy
                                </span>
                                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-bold tabular-nums">
                                  {visitadosOk} / {totalPts} visitados ({pctAvance}%)
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] font-medium">
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Visitados: <strong>{visitadosOk}</strong>
                                </span>
                                <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                                  <Clock className="h-3.5 w-3.5" />
                                  Pendientes: <strong>{pendientesCount}</strong>
                                </span>
                                {noEntregadosCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                                    <XCircle className="h-3.5 w-3.5" />
                                    No entregados: <strong>{noEntregadosCount}</strong>
                                  </span>
                                )}
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => rutaSeleccionada && seleccionarRuta(rutaSeleccionada)}
                                  className="h-6 px-2 text-[11px] gap-1"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Actualizar
                                </Button>
                              </div>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 transition-all duration-300"
                                style={{ width: `${pctAvance}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}

                      {/* Lista de paradas ordenadas */}
                      <div className="space-y-2">
                        {puntosRuta.length === 0 ? (
                          <div className="text-center py-10 border border-dashed border-slate-300 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800/60">
                            <Navigation className="h-7 w-7 text-slate-400 dark:text-slate-500 mx-auto mb-1" />
                            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">Esta ruta no tiene paradas agregadas</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">Usa el buscador superior para agregar clientes a la secuencia.</p>
                          </div>
                        ) : (
                          puntosRuta.map((p, idx) => {
                            const esSoloCobro = p.tipoVisita === "SOLO_COBRO";
                            const esVentaYCobro = p.tipoVisita === "VENTA_Y_COBRO";
                            const tieneDeuda = Number(p.saldoCxc || 0) > 0.01;
                            const esVisitadaOk = p.estadoVisitaHoy === "ENTREGADO" || p.estadoVisitaHoy === "COBRADO";
                            const esNoEntregada = p.estadoVisitaHoy === "NO_ENTREGADO";
                            const rutaActivaHoy = asignaciones.some(
                              (a) =>
                                Number(a.IdRutaDistribucion) === Number(rutaSeleccionada?.IdRutaDistribucion) &&
                                ["en ruta", "en proceso", "aprobada", "pendiente", "completada", "finalizada"].includes(
                                  String(a.Estado || "").toLowerCase()
                                )
                            );
                            const numCls = esVisitadaOk
                              ? "bg-emerald-600 text-white border-emerald-700"
                              : esNoEntregada
                              ? "bg-rose-600 text-white border-rose-700"
                              : p.bloqueadoMora
                              ? "bg-rose-600 text-white border-rose-700"
                              : esSoloCobro
                              ? "bg-amber-600 text-white border-amber-700"
                              : esVentaYCobro
                              ? "bg-violet-600 text-white border-violet-700"
                              : "bg-[#1C96C5] text-white border-[#157A9E]";
                            const rowCls = esVisitadaOk
                              ? "border-emerald-400 border-l-4 border-l-emerald-600 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30"
                              : esNoEntregada
                              ? "border-rose-300 border-l-4 border-l-rose-600 dark:border-rose-800/80 bg-rose-50/50 dark:bg-rose-950/25"
                              : p.bloqueadoMora
                              ? "border-rose-300 dark:border-rose-800/80 bg-rose-50/30 dark:bg-rose-950/20"
                              : esSoloCobro
                              ? "border-amber-300 dark:border-amber-800/80 bg-amber-50/30 dark:bg-amber-950/20"
                              : esVentaYCobro
                              ? "border-violet-300 dark:border-violet-800/80 bg-violet-50/20 dark:bg-violet-950/20"
                              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900";

                            return (
                            <div
                              key={p.IdPuntoVenta}
                              className={`p-3 rounded border flex items-start justify-between gap-3 hover:border-sky-300 transition-colors ${rowCls}`}
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <span className={`flex items-center justify-center w-7 h-7 rounded border font-mono font-bold text-xs shrink-0 ${numCls}`}>
                                  {esVisitadaOk ? <CheckCircle2 className="h-4 w-4" /> : `#${idx + 1}`}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="font-bold text-xs text-slate-900 dark:text-slate-100">{p.NombreCliente}</p>
                                    {esVisitadaOk && (
                                      <Badge className="bg-emerald-600 text-white border-emerald-700 text-[10px] px-2 py-0.5 font-bold uppercase tracking-wide inline-flex items-center gap-1">
                                        <CheckCircle2 className="h-3 w-3" />
                                        {p.estadoVisitaHoy === "COBRADO" ? "VISITADO · COBRADO" : "VISITADO · ENTREGADO"}
                                        {Number(p.montoCobradoHoy || 0) > 0 && ` (Bs. ${Number(p.montoCobradoHoy).toFixed(2)})`}
                                      </Badge>
                                    )}
                                    {esNoEntregada && (
                                      <Badge className="bg-rose-600 text-white border-rose-700 text-[10px] px-2 py-0.5 font-bold uppercase tracking-wide inline-flex items-center gap-1">
                                        <XCircle className="h-3 w-3" />
                                        NO ENTREGADO
                                      </Badge>
                                    )}
                                    {!esVisitadaOk && !esNoEntregada && rutaActivaHoy && (
                                      <Badge variant="outline" className="border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 text-[10px] px-2 py-0.5 font-semibold uppercase tracking-wide inline-flex items-center gap-1">
                                        <Clock className="h-3 w-3" />
                                        PENDIENTE
                                      </Badge>
                                    )}
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60">
                                      {p.frecuencia || "DIARIO"}
                                    </Badge>
                                    {esSoloCobro ? (
                                      <Badge className="bg-amber-600 text-white border-amber-700 text-[10px] px-2 py-0 font-semibold">
                                        Solo Cobro
                                      </Badge>
                                    ) : esVentaYCobro ? (
                                      <Badge className="bg-violet-600 text-white border-violet-700 text-[10px] px-2 py-0 font-semibold">
                                        Entrega y Cobro
                                      </Badge>
                                    ) : (
                                      <Badge className="bg-[#1C96C5] text-white border-[#157A9E] text-[10px] px-2 py-0 font-semibold">
                                        Entrega
                                      </Badge>
                                    )}
                                    {p.bloqueadoMora && (
                                      <Badge className="bg-rose-600 text-white border-rose-700 text-[10px] px-2 py-0 font-semibold">
                                        Mora &gt; 30d ({p.maxDiasMora}d)
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-700 dark:text-slate-300">{p.Direccion || "Sin dirección"}</p>
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                                    Punto: {p.NombrePuntoVenta}
                                  </span>
                                  {Array.isArray(p.itemsProgramados) && p.itemsProgramados.length > 0 ? (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                      {p.itemsProgramados.map((it, idxIt) => (
                                        <span
                                          key={`${p.IdPuntoVenta}-it-${idxIt}`}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px] text-slate-800 dark:text-slate-200"
                                        >
                                          <strong className="font-semibold text-[#157A9E] dark:text-[#38BDF8]">
                                            {it.Cantidad || it.cantidad || 0}×
                                          </strong>
                                          <span>{it.Nombre || it.nombre || "Producto"}</span>
                                          {Number(it.PrecioUnitario || 0) > 0 && (
                                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                              (Bs. {Number(it.PrecioUnitario).toFixed(2)})
                                            </span>
                                          )}
                                        </span>
                                      ))}
                                      {Number(p.totalEstimadoParada || 0) > 0 && (
                                        <span className="text-[11px] font-mono font-semibold text-sky-700 dark:text-sky-300 ml-0.5">
                                          · Est. Bs. {Number(p.totalEstimadoParada).toFixed(2)}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                                      Entrega: {p.productosHabituales || "Sin productos definidos"}
                                    </span>
                                  )}

                                  {tieneDeuda && (
                                    <div className={`mt-1.5 p-2 rounded border text-[11px] space-y-1 ${
                                      p.bloqueadoMora
                                        ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                                        : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200"
                                    }`}>
                                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                                        <span>
                                          Deuda CxC pendiente: <strong className="font-mono">Bs. {Number(p.saldoCxc).toFixed(2)}</strong>
                                        </span>
                                        {p.maxDiasMora > 0 && (
                                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/20">
                                            Mora máx: {p.maxDiasMora} días
                                          </span>
                                        )}
                                      </div>
                                      {Array.isArray(p.detalleDeudas) && p.detalleDeudas.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                          {p.detalleDeudas.map((d, idxD) => (
                                            <span
                                              key={`${p.IdPuntoVenta}-par-cxc-${d.id_cuenta_cobrar || idxD}`}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/85 dark:bg-slate-900/70 border border-amber-300/70 dark:border-amber-800 text-[10px] font-mono"
                                            >
                                              <strong>{d.numero_nota ? `Nota ${d.numero_nota}` : `CxC #${d.id_cuenta_cobrar}`}</strong>
                                              <span>· Saldo Bs. {Number(d.saldo_pendiente || 0).toFixed(2)}</span>
                                              {d.fecha_vencimiento && (
                                                <span className="opacity-75">(Vence {d.fecha_vencimiento})</span>
                                              )}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {Boolean(p.esEjecutada || p.Entregado || p.Cobrado || p.Estado === "Entregado" || p.Estado === "Cobrado") ? (
                                  <div
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 text-[11px] font-medium"
                                    title="Parada ya ejecutada hoy: no se puede eliminar ni mover"
                                  >
                                    <Lock className="h-3.5 w-3.5 text-amber-600" />
                                    <span>Parada ya ejecutada hoy</span>
                                  </div>
                                ) : (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={idx === 0}
                                      onClick={() => moverParada(idx, -1)}
                                      className="h-7 w-7 p-0 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                      title="Subir parada"
                                    >
                                      <ArrowUp className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={idx === puntosRuta.length - 1}
                                      onClick={() => moverParada(idx, 1)}
                                      className="h-7 w-7 p-0 hover:bg-slate-100 dark:hover:bg-slate-800 rounded"
                                      title="Bajar parada"
                                    >
                                      <ArrowDown className="h-3.5 w-3.5 text-slate-700 dark:text-slate-300" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => eliminarParada(idx)}
                                      className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/70 rounded"
                                      title="Quitar parada"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 3: PEDIDOS PROGRAMADOS Y RUTAS FUTURAS */}
                  {subTabRuta === "pedidos_futuros" && (
                    <div className="space-y-4">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <Boxes className="h-4 w-4 text-[#1C96C5]" />
                              <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                                Proyección de Pedidos Programados para el {fechaFiltro}
                              </h4>
                              <Badge className="bg-sky-100 dark:bg-sky-900/80 text-[#1C96C5] border-sky-300 text-[10px]">
                                {fechaFiltro > hoyStr ? "Fecha Futura" : fechaFiltro === hoyStr ? "Fecha Actual" : "Histórico"}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Listado y cubicaje estimado de mercadería que demandarán los clientes en esta ruta según su frecuencia de visita habitual.
                            </p>
                          </div>

                          <Button
                            size="sm"
                            onClick={() => {
                              setRutaParaAsignar(rutaSeleccionada);
                              setModalAsignarRuta(true);
                            }}
                            className="h-8 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded gap-1.5 shadow-none"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            <span>Programar Despacho para {fechaFiltro}</span>
                          </Button>
                        </div>

                        {/* KPIs de la ruta futura */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70">
                            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">Clientes en Secuencia</span>
                            <span className="text-base font-extrabold text-slate-900 dark:text-slate-100 font-mono block mt-0.5">
                              {puntosRuta.length} comercios
                            </span>
                          </div>

                          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70">
                            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">Frecuencias en Ruta</span>
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block mt-1">
                              {puntosRuta.filter((p) => p.frecuencia === "DIARIO").length} Diario • {puntosRuta.filter((p) => p.frecuencia === "CADA_2_DIAS").length} Cada 2 días • {puntosRuta.filter((p) => p.frecuencia === "SEMANAL").length} Semanal
                            </span>
                          </div>

                          <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70">
                            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">Estado de Despacho</span>
                            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mt-1">
                              {asignaciones.some((a) => a.IdRutaDistribucion === rutaSeleccionada?.IdRutaDistribucion)
                                ? "Salida ya programada en sistema"
                                : "Pendiente de programar para esta fecha"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Lista de comercios con pedidos programados */}
                      <div className="space-y-2">
                        {puntosRuta.length === 0 ? (
                          <div className="text-center py-10 border border-dashed border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400">
                            No hay paradas configuradas en esta ruta.
                          </div>
                        ) : (
                          puntosRuta.map((p, idx) => {
                            const esSoloCobro = p.tipoVisita === "SOLO_COBRO";
                            const esVentaYCobro = p.tipoVisita === "VENTA_Y_COBRO";
                            const tieneDeuda = Number(p.saldoCxc || 0) > 0.01;
                            const numBadgeClass = p.bloqueadoMora
                              ? "bg-rose-600 text-white border-rose-700"
                              : esSoloCobro
                              ? "bg-amber-600 text-white border-amber-700"
                              : esVentaYCobro
                              ? "bg-violet-600 text-white border-violet-700"
                              : "bg-[#1C96C5] text-white border-[#157A9E]";
                            const cardBorderClass = p.bloqueadoMora
                              ? "border-rose-300 dark:border-rose-800/80 bg-rose-50/30 dark:bg-rose-950/20"
                              : esSoloCobro
                              ? "border-amber-300 dark:border-amber-800/80 bg-amber-50/30 dark:bg-amber-950/20"
                              : esVentaYCobro
                              ? "border-violet-300 dark:border-violet-800/80 bg-violet-50/20 dark:bg-violet-950/20"
                              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900";

                            return (
                            <div
                              key={p.IdPuntoVenta}
                              className={`border rounded p-3.5 flex flex-col md:flex-row md:items-start justify-between gap-3 transition-all ${cardBorderClass}`}
                            >
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <div className={`w-7 h-7 rounded-lg border font-bold text-xs flex items-center justify-center shrink-0 ${numBadgeClass}`}>
                                  #{p.OrdenVisita || idx + 1}
                                </div>
                                <div className="min-w-0 space-y-1 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                                      {p.NombreCliente}
                                    </span>
                                    {p.NombrePuntoVenta && (
                                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                        • {p.NombrePuntoVenta}
                                      </span>
                                    )}
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-slate-300 text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800">
                                      {p.frecuencia === "DIARIO" ? "Diario" : p.frecuencia === "CADA_2_DIAS" ? "Cada 2 Días" : "Semanal"}
                                    </Badge>
                                    {esSoloCobro ? (
                                      <Badge className="bg-amber-600 text-white border-amber-700 text-[10px] px-2 py-0 font-semibold">
                                        Solo Cobro
                                      </Badge>
                                    ) : esVentaYCobro ? (
                                      <Badge className="bg-violet-600 text-white border-violet-700 text-[10px] px-2 py-0 font-semibold">
                                        Entrega y Cobro
                                      </Badge>
                                    ) : (
                                      <Badge className="bg-[#1C96C5] text-white border-[#157A9E] text-[10px] px-2 py-0 font-semibold">
                                        Entrega
                                      </Badge>
                                    )}
                                    {p.bloqueadoMora && (
                                      <Badge className="bg-rose-600 text-white border-rose-700 text-[10px] px-2 py-0 font-semibold">
                                        Mora &gt; 30d ({p.maxDiasMora}d)
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    <MapPin className="h-3 w-3 text-slate-400 dark:text-slate-500 shrink-0" />
                                    <span className="truncate">{p.Direccion || "Sin dirección exacta"}</span>
                                  </div>

                                  {/* Mercadería programada */}
                                  <div className="text-[11px] text-slate-700 dark:text-slate-300 pt-0.5">
                                    {Array.isArray(p.itemsProgramados) && p.itemsProgramados.length > 0 ? (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {p.itemsProgramados.map((it, idxIt) => (
                                          <span
                                            key={`${p.IdPuntoVenta}-ped-it-${idxIt}`}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px]"
                                          >
                                            <strong className="font-mono text-[#157A9E] dark:text-[#38BDF8]">
                                              {it.Cantidad || it.cantidad || 0}×
                                            </strong>
                                            <span>{it.Nombre || it.nombre || "Producto"}</span>
                                            {Number(it.PrecioUnitario || 0) > 0 && (
                                              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                                (Bs. {Number(it.PrecioUnitario).toFixed(2)})
                                              </span>
                                            )}
                                          </span>
                                        ))}
                                        {Number(p.totalEstimadoParada || 0) > 0 && (
                                          <span className="font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                                            · Pedido est. Bs. {Number(p.totalEstimadoParada).toFixed(2)}
                                          </span>
                                        )}
                                      </div>
                                    ) : esSoloCobro ? (
                                      <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                                        Sin pedido programado · Visita enfocada en cobranza de deuda pendiente
                                      </span>
                                    ) : (
                                      <>
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">Entrega: </span>
                                        <span className="font-mono text-[#1C96C5] font-semibold">{p.productosHabituales || "Sin productos definidos"}</span>
                                      </>
                                    )}
                                  </div>

                                  {/* Detalle de deuda CxC (cuánto debe y de qué nota/vencimiento) */}
                                  {tieneDeuda && (
                                    <div className={`mt-1.5 p-2 rounded border text-[11px] space-y-1 ${
                                      p.bloqueadoMora
                                        ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
                                        : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200"
                                    }`}>
                                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                                        <span>
                                          Deuda CxC pendiente: <strong className="font-mono">Bs. {Number(p.saldoCxc).toFixed(2)}</strong>
                                        </span>
                                        {p.maxDiasMora > 0 && (
                                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/70 dark:bg-black/20">
                                            Mora máx: {p.maxDiasMora} días
                                          </span>
                                        )}
                                      </div>
                                      {Array.isArray(p.detalleDeudas) && p.detalleDeudas.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                                          {p.detalleDeudas.map((d, idxD) => (
                                            <span
                                              key={`${p.IdPuntoVenta}-cxc-${d.id_cuenta_cobrar || idxD}`}
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/85 dark:bg-slate-900/70 border border-amber-300/70 dark:border-amber-800 text-[10px] font-mono"
                                            >
                                              <strong>{d.numero_nota ? `Nota ${d.numero_nota}` : `CxC #${d.id_cuenta_cobrar}`}</strong>
                                              <span>· Saldo Bs. {Number(d.saldo_pendiente || 0).toFixed(2)}</span>
                                              {d.fecha_vencimiento && (
                                                <span className="opacity-75">(Vence {d.fecha_vencimiento})</span>
                                              )}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-col items-end gap-1.5 shrink-0 self-end md:self-center">
                                {tieneDeuda && (
                                  <span className={`font-mono text-xs font-extrabold px-2 py-0.5 rounded border ${
                                    p.bloqueadoMora
                                      ? "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800"
                                      : "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800"
                                  }`}>
                                    Debe Bs. {Number(p.saldoCxc).toFixed(2)}
                                  </span>
                                )}
                                <Badge className="bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 text-[10px] py-1 px-2">
                                  <CheckCircle2 className="h-3 w-3 mr-1 inline" />
                                  Visita Programada
                                </Badge>
                              </div>
                            </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 4: HISTORIAL Y EJECUCIÓN DE LA RUTA */}
                  {subTabRuta === "historial" && (() => {
                    const asigRuta = asignaciones.find((a) => a.IdRutaDistribucion === rutaSeleccionada.IdRutaDistribucion);

                    return (
                      <div className="space-y-4">
                        <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                            <div>
                              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                                <Clock className="h-4 w-4 text-[#1C96C5]" />
                                <span>Ejecución del Despacho para {fechaFiltro === hoyStr ? "Hoy" : fechaFiltro}</span>
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Datos registrados por telemetría móvil y auditoría web
                              </p>
                            </div>
                            {asigRuta && (
                              <Badge className={`text-xs ${
                                asigRuta.Estado === "Finalizada" ? "bg-emerald-600 text-white" :
                                asigRuta.Estado === "En Ruta" ? "bg-[#1C96C5] text-white" :
                                "bg-amber-100 dark:bg-amber-900/80 text-amber-900 dark:text-amber-300 border-amber-300"
                              }`}>
                                {asigRuta.Estado}
                              </Badge>
                            )}
                          </div>

                          {asigRuta ? (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium block">Chofer Asignado:</span>
                                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1 mt-0.5">
                                    <UserCheck className="h-3.5 w-3.5 text-[#1C96C5]" />
                                    {asigRuta.NombreRepartidor}
                                  </span>
                                </div>
                                <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium block">Vehículo y Odómetro:</span>
                                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 font-mono mt-0.5 block">
                                    {asigRuta.KilometrajeInicial || 0} km inicial {asigRuta.KilometrajeFinal ? `→ ${asigRuta.KilometrajeFinal} km` : ""}
                                  </span>
                                </div>
                                <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium block">Total Recaudado en Ruta:</span>
                                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 font-mono mt-0.5 block">
                                    Bs. {Number(asigRuta.TotalCobrado || asigRuta.MontoCobrado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                                  </span>
                                </div>
                              </div>

                              {asigRuta.Observacion && (
                                <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded text-xs text-slate-700 dark:text-slate-300">
                                  <strong className="text-slate-800 dark:text-slate-200">Observaciones:</strong> {asigRuta.Observacion}
                                </div>
                              )}

                              <div className="flex items-center gap-2 pt-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setAsignacionParaReasignar(asigRuta);
                                    setModalReasignar(true);
                                  }}
                                  className="h-8 text-xs text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/70 gap-1.5"
                                >
                                  <Users className="h-3.5 w-3.5 text-amber-600" />
                                  <span>Reasignar Paradas Pendientes</span>
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                              <p>No existe asignación de salida registrada para esta ruta en la fecha {fechaFiltro}.</p>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                  setRutaParaAsignar(rutaSeleccionada);
                                  setModalAsignarRuta(true);
                                }}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5"
                              >
                                <Truck className="h-3.5 w-3.5" />
                                <span>Programar Despacho para {fechaFiltro}</span>
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="text-center py-16 text-slate-500 dark:text-slate-400 text-xs">
                  Selecciona una ruta en el panel izquierdo para ver su mapa y editar paradas.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MODAL 1: GESTIÓN DE ZONAS Y ÁREAS GEOGRÁFICAS */}
      {modalZona && (
      <Dialog open={modalZona} onOpenChange={setModalZona}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded border border-slate-200 dark:border-slate-800">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-2">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#1C96C5]" />
              <span>{zonaEditandoId ? "Editar Área Geográfica de Zona" : "Nueva Zona de Distribución"}</span>
            </DialogTitle>
          </DialogHeader>

          {/* Selector rápido para editar una zona existente */}
          {zonas.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Zonas registradas ({zonas.length}):</span>
                {zonaEditandoId && (
                  <button
                    type="button"
                    onClick={() => abrirModalZona(null)}
                    className="text-[#1C96C5] hover:underline text-xs font-medium cursor-pointer"
                  >
                    + Crear nueva zona
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                {zonas.map((z) => {
                  const activa = Number(zonaEditandoId) === Number(z.IdZonaDistribucion);
                  return (
                    <button
                      key={z.IdZonaDistribucion}
                      type="button"
                      onClick={() => abrirModalZona(z)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border transition-colors cursor-pointer ${
                        activa
                          ? "bg-[#1C96C5] text-white border-[#1C96C5] font-semibold"
                          : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#1C96C5]"
                      }`}
                    >
                      <Pencil className="h-3 w-3" />
                      <span>{z.NombreZona}</span>
                      {(z.radio_metros || z.RadioMetros) && (
                        <span className="opacity-75 font-mono">({z.radio_metros || z.RadioMetros}m)</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-2">
            <MapaSelectorUbicacion
              lat={zonaCoords.lat}
              lng={zonaCoords.lng}
              onChange={({ lat, lng, referencia }) => {
                setZonaCoords({ lat, lng });
                if (referencia && !zonaEditandoId) {
                  setNuevaZona(prev => ({
                    ...prev,
                    Descripcion: prev.Descripcion || `Cuadrante cercano a ${referencia}`
                  }));
                }
              }}
              altura="h-56"
              label="Haz clic en el mapa para definir el punto central del área de cobertura:"
            />
          </div>

          <form onSubmit={handleCrearZona} className="space-y-3 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Nombre de la Zona *</Label>
                <Input
                  value={nuevaZona.NombreZona}
                  onChange={(e) => setNuevaZona({ ...nuevaZona, NombreZona: e.target.value })}
                  placeholder="Ej. Mercado Campesino y Alrededores"
                  required
                  className="mt-1 h-8 text-xs rounded"
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Radio de Cobertura (m)</Label>
                <Input
                  type="number"
                  min="200"
                  max="15000"
                  step="100"
                  value={nuevaZona.RadioMetros}
                  onChange={(e) => setNuevaZona({ ...nuevaZona, RadioMetros: e.target.value })}
                  className="mt-1 h-8 text-xs font-mono rounded"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-400">
              <div className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                Centro Lat: <strong className="text-slate-900 dark:text-slate-100">{Number(zonaCoords.lat).toFixed(5)}</strong>
              </div>
              <div className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                Centro Lng: <strong className="text-slate-900 dark:text-slate-100">{Number(zonaCoords.lng).toFixed(5)}</strong>
              </div>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Descripción o Delimitación Geográfica</Label>
              <Input
                value={nuevaZona.Descripcion}
                onChange={(e) => setNuevaZona({ ...nuevaZona, Descripcion: e.target.value })}
                placeholder="Ej. Entre Av. Ostria Gutiérrez y Av. Marcelo Quiroga"
                className="mt-1 h-8 text-xs rounded"
              />
            </div>
            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setModalZona(false)} className="rounded h-8 text-xs">
                Cancelar
              </Button>
              <Button type="submit" variant="brand" size="sm" className="px-5 font-semibold rounded h-8 text-xs cursor-pointer">
                {zonaEditandoId ? "Guardar Cambios de Zona" : "Crear Zona"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL 2: NUEVA RUTA */}
      {modalRuta && (
      <Dialog open={modalRuta} onOpenChange={setModalRuta}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded border border-slate-200 dark:border-slate-800">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-2">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Route className="h-4 w-4 text-[#1C96C5]" />
              <span>Nueva Ruta de Distribución Vial</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearRuta} className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Zona de Cobertura *</Label>
                <BuscadorSelect
                  options={opcionesZonas}
                  value={nuevaRuta.IdZonaDistribucion}
                  onChange={(val) => setNuevaRuta({ ...nuevaRuta, IdZonaDistribucion: val })}
                  placeholder="Buscar zona de Sucre..."
                  searchPlaceholder="Escribe el nombre de la zona..."
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Día Habitual de Reparto</Label>
                <BuscadorSelect
                  options={OPCIONES_DIAS}
                  value={String(nuevaRuta.DiaSemana)}
                  onChange={(val) => setNuevaRuta({ ...nuevaRuta, DiaSemana: Number(val) })}
                  placeholder="Seleccionar día..."
                  searchPlaceholder="Buscar día..."
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Nombre de la Ruta *</Label>
              <Input
                value={nuevaRuta.NombreRuta}
                onChange={(e) => setNuevaRuta({ ...nuevaRuta, NombreRuta: e.target.value })}
                placeholder="Ej. Ruta A - Tiendas Minoristas y Abarrotes"
                required
                className="mt-1 h-8 text-xs rounded"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Descripción u Horario Estimado</Label>
              <Input
                value={nuevaRuta.Descripcion}
                onChange={(e) => setNuevaRuta({ ...nuevaRuta, Descripcion: e.target.value })}
                placeholder="Ej. Salida 08:00 AM, atiende tiendas de barrio y minimarkets"
                className="mt-1 h-8 text-xs rounded"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setModalRuta(false)} className="rounded h-8 text-xs">
                Cancelar
              </Button>
              <Button type="submit" size="sm" className="bg-[#1C96C5] hover:bg-[#157A9E] text-white px-5 font-semibold rounded h-8 text-xs">
                Crear Ruta
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL 3: EDITOR DINÁMICO DE PARADAS 1..N */}
      {modalEditorParadas && (
        <EditorParadasDinamicoModal
          abierto={modalEditorParadas}
          onOpenChange={setModalEditorParadas}
          ruta={rutaSeleccionada}
          todosPuntosVenta={todosPuntosVenta}
          sucursal={sucursal}
          alGuardar={() => {
            if (rutaSeleccionada) seleccionarRuta(rutaSeleccionada);
            cargarDatos(true);
          }}
        />
      )}

      {/* MODAL 4: ASIGNAR RUTA A CHOFER */}
      {modalAsignarRuta && (
        <Dialog open={modalAsignarRuta} onOpenChange={setModalAsignarRuta}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                <Truck className="h-4 w-4 text-emerald-600" />
                <span>Asignar Ruta a Chofer</span>
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleCrearAsignacionRapida} className="space-y-3 py-2 text-xs">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Ruta seleccionada:</span>
                <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {rutaParaAsignar?.NombreRuta} ({rutaParaAsignar?.NombreZona})
                </p>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Fecha de Asignación:</Label>
                <Input
                  type="date"
                  value={fechaFiltro}
                  onChange={(e) => setFechaFiltro(e.target.value)}
                  className="h-8 text-xs font-medium mt-1"
                  required
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Chofer Repartidor:</Label>
                <select
                  value={choferAsignarId}
                  onChange={(e) => setChoferAsignarId(e.target.value)}
                  className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 mt-1"
                  required
                >
                  <option value="">Seleccione un chofer...</option>
                  {repartidoresFiltrados.map((rep) => {
                    const asigActivaChofer = asignaciones.find(
                      (a) =>
                        Number(a.IdUsuarioRepartidor) === Number(rep.IdUsuario) &&
                        !["cancelada", "finalizada", "incompleta", "abandonada"].includes(String(a.Estado || "").toLowerCase())
                    );
                    const estaEnRuta = Boolean(asigActivaChofer);
                    return (
                      <option key={rep.IdUsuario} value={rep.IdUsuario}>
                        {rep.NombreCompleto} {estaEnRuta ? `(En ruta - ${asigActivaChofer.NombreRuta || "Asignado"})` : "(Disponible)"}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Kilometraje Inicial del Vehículo:</Label>
                <Input
                  type="number"
                  value={kmInicialAsignar}
                  onChange={(e) => setKmInicialAsignar(e.target.value)}
                  className="h-8 text-xs font-medium mt-1 font-mono"
                  placeholder="45120"
                />
              </div>

              <DialogFooter className="gap-2 pt-2 border-t">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalAsignarRuta(false)}>
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={guardandoAsignacion}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5"
                >
                  <Truck className="h-3.5 w-3.5" />
                  <span>{guardandoAsignacion ? "Asignando..." : "Confirmar Asignación"}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL 5: REASIGNAR PARADAS PENDIENTES */}
      {modalReasignar && asignacionParaReasignar && (
        <ModalReasignarParadas
          abierto={modalReasignar}
          onOpenChange={setModalReasignar}
          asignacion={asignacionParaReasignar}
          repartidores={repartidores}
          alCompletar={() => cargarDatos(true)}
        />
      )}

      {/* MODAL 6: REASIGNAR CHOFER DE RUTA ACTIVA */}
      {modalReasignarChofer && asignacionParaReasignarChofer && (
        <ModalReasignarRuta
          abierto={modalReasignarChofer}
          onOpenChange={setModalReasignarChofer}
          asignacion={asignacionParaReasignarChofer}
          repartidores={repartidoresFiltrados}
          alReasignar={() => cargarDatos(true, true)}
        />
      )}

      {/* MODAL 7: CANCELAR ASIGNACIÓN DE RUTA */}
      {modalCancelarRuta && asignacionParaCancelar && (
        <Dialog open={modalCancelarRuta} onOpenChange={setModalCancelarRuta}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
                <XCircle className="h-4 w-4" />
                <span>Cancelar Asignación de Ruta</span>
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleConfirmarCancelacionRuta} className="space-y-3 py-2 text-xs">
              <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-200">
                Se cancelará la asignación activa de <strong>{asignacionParaCancelar.NombreRepartidor}</strong> en la ruta{" "}
                <strong>{asignacionParaCancelar.NombreRuta || rutaSeleccionada?.NombreRuta}</strong>.
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Motivo de cancelación *
                </Label>
                <Input
                  value={motivoCancelacion}
                  onChange={(e) => setMotivoCancelacion(e.target.value)}
                  placeholder="Ej: Cambio de programación, falla mecánica, reasignación total..."
                  required
                  className="mt-1 h-8 text-xs rounded"
                />
              </div>
              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalCancelarRuta(false)}>
                  Volver
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={cancelandoRuta || motivoCancelacion.trim().length < 4}
                  className="bg-red-600 hover:bg-red-700 text-white font-semibold gap-1.5 cursor-pointer"
                >
                  {cancelandoRuta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                  <span>{cancelandoRuta ? "Cancelando..." : "Confirmar Cancelación"}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
        </>
      )}
    </div>
  );
}
