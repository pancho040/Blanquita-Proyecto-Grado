import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { 
  ObtenerAsignaciones, 
  CrearAsignacion, 
  ActualizarAsignacion, 
  ObtenerRutas, 
  ObtenerRepartidores, 
  ObtenerRutaDetalle,
  CancelarAsignacionRuta,
  ListarReintegrosStock,
  AprobarReintegroDespacho,
} from "@/services/Logistica/RutaService";
import { ObtenerTodosPuntosVenta } from "@/services/Logistica/ClienteService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { 
  Truck, 
  Plus, 
  Calendar, 
  Loader2, 
  UserCheck, 
  Map as MapIcon, 
  Gauge, 
  PlayCircle, 
  CheckCircle, 
  Clock, 
  Navigation, 
  Search, 
  RotateCcw,
  Sparkles,
  Route,
  Users,
  FileText,
  Printer,
  Radio,
  AlertCircle,
  Receipt,
  Boxes,
  History,
  ShieldCheck,
  MoreVertical,
  SlidersHorizontal,
  PackageCheck,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import MapaRuta from "../Rutas/MapaRuta";
import BuscadorSelect from "../Common/BuscadorSelect";
import KpiCard from "@/components/common/KpiCard";
import TabPills from "@/components/common/TabPills";
import GestionChoferesModal from "./GestionChoferesModal";
import HojaDeRutaModal from "./HojaDeRutaModal";
import ModalActaDespachoCarga from "../Reparto/ModalActaDespachoCarga";
import EntregaChoferMovil from "../Reparto/EntregaChoferMovil";
import InventarioCamionTab from "../Reparto/InventarioCamionTab";
import EditorParadasDinamicoModal from "../Rutas/EditorParadasDinamicoModal";
import ModalReasignarParadas from "../Rutas/ModalReasignarParadas";
import ModalReasignarRuta from "./ModalReasignarRuta";
import ModalStockCamion from "./ModalStockCamion";
import BandejaSolicitudCargaModal from "../Reparto/BandejaSolicitudCargaModal";
import AlertaSolicitudesCargaBanner from "../Reparto/AlertaSolicitudesCargaBanner";
import ExpedienteChoferModal from "../Reparto/ExpedienteChoferModal";
import PanelErrorBoundary from "@/components/common/PanelErrorBoundary";
import FloatingDropdownPortal from "@/components/common/FloatingDropdownPortal";
import {
  MODAL_TIPOS,
  abrirModalExclusivo,
  cerrarModalActivo,
  suscribirModalesLogistica
} from "@/stores/modalesLogisticaStore";
import { obtenerFechaHoyBolivia, sumarDiasBolivia } from "@/utils/fechas";
import { useLogisticaEventos, useEstadoConexionLogistica, ESTADO_EN_LINEA, ESTADO_RECONECTANDO } from "@/services/Logistica/LogisticaSSEClient";
import { useTiempoRelativo } from "@/hooks/useTiempoRelativo";
import { invalidarCache } from "@/lib/api-cache";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import { SkeletonTable, SkeletonBlock } from "@/components/common/LoadingStates";
import { cache } from "@/lib/cacheService";

const FLOTA_VEHICULOS = [
  { value: "Camión #1 (4821-KLE)", label: "Camión #1 (4821-KLE)" },
  { value: "Camión #2 (3190-PTX)", label: "Camión #2 (3190-PTX)" },
  { value: "Camioneta #3 (5022-LBN)", label: "Camioneta #3 (5022-LBN)" },
  { value: "Moto #4 (1298-XYZ)", label: "Moto #4 (1298-XYZ)" }
];

export default function TablaAsignaciones({ usuario = null, vistaInicial = "despachos" }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede,
    cargando: cargandoAlcance,
    nombreSucursalActual,
    listoParaConsultar,
    errorAlcance,
    reintentar
  } = usePaginaSucursal({
    usuario,
    permiteTodas: false,
  });

  const esVistaChofer = vistaInicial === "entregas" || usuario?.IdRol === 6;

  const hoyStr = obtenerFechaHoyBolivia();
  const [fecha, setFecha] = useState(hoyStr);
  const [asignaciones, setAsignaciones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const tiempoRelativo = useTiempoRelativo(ultimaActualizacion);
  const abortControllerRef = useRef(null);

  // Vistas unificadas del hub de reparto
  const [vistaActiva, setVistaActiva] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam === "aprobaciones" || tabParam === "carga") return "aprobaciones";
      if (tabParam === "reintegros" || tabParam === "reintegro") return "reintegros";
      if (tabParam === "entregas" || tabParam === "entrega") return "entregas";
      if (tabParam === "inventario" || tabParam === "camion") return "inventario";
      if (tabParam === "historial" || tabParam === "reporte") return "historial";
    }
    return vistaInicial === "cierre" ? "despachos" : vistaInicial;
  });
  const [modalEntregaAbierto, setModalEntregaAbierto] = useState(false);
  const [choferAccionRapida, setChoferAccionRapida] = useState(null);

  // Catálogos precargados en memoria para apertura INSTANTÁNEA (0 ms)
  const [rutas, setRutas] = useState([]);
  const [repartidores, setRepartidores] = useState([]);
  const [todosPV, setTodosPV] = useState([]);
  const [catalogosCargados, setCatalogosCargados] = useState(false);

  // Filtros Avanzados
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [filtroRepartidor, setFiltroRepartidor] = useState("TODOS");
  const [filtroZona, setFiltroZona] = useState("TODAS");
  const [busquedaTexto, setBusquedaTexto] = useState("");

  // Modal Programar Despacho
  const [modalAbierto, setModalAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [vehiculoSeleccionado, setVehiculoSeleccionado] = useState(FLOTA_VEHICULOS[0].value);
  const [notaExtra, setNotaExtra] = useState("");

  const [formAsignacion, setFormAsignacion] = useState({
    IdRutaDistribucion: "",
    IdUsuarioRepartidor: "",
    FechaAsignacion: hoyStr,
    KilometrajeInicial: "45120",
  });

  // Modal Cambio de Estado / Odómetro Final
  const [modalEstadoAbierto, setModalEstadoAbierto] = useState(false);
  const [asignacionGestionar, setAsignacionGestionar] = useState(null);
  const [nuevoEstado, setNuevoEstado] = useState("En Ruta");
  const [kmFinal, setKmFinal] = useState("");
  const [guardandoEstado, setGuardandoEstado] = useState(false);

  // Modal mapa de ruta
  const [modalMapa, setModalMapa] = useState(false);
  const [rutaMapa, setRutaMapa] = useState(null);
  const [puntosMapa, setPuntosMapa] = useState([]);
  const [cargandoMapa, setCargandoMapa] = useState(false);

  // Modales de Choferes y Hoja de Ruta
  const [modalChoferesAbierto, setModalChoferesAbierto] = useState(false);
  const [hojaRutaAsignacion, setHojaRutaAsignacion] = useState(null);
  const [actaDespachoAsignacion, setActaDespachoAsignacion] = useState(null);

  // Modales para Nuevos Requerimientos (Editor 1..N, Reasignar Paradas, Solicitud de Carga)
  const [modalEditorParadas, setModalEditorParadas] = useState(false);
  const [asignacionParaEditarParadas, setAsignacionParaEditarParadas] = useState(null);
  const [modalReasignarParadas, setModalReasignarParadas] = useState(false);
  const [asignacionParaReasignar, setAsignacionParaReasignar] = useState(null);
  const [modalReasignarRuta, setModalReasignarRuta] = useState(false);
  const [asignacionParaReasignarRuta, setAsignacionParaReasignarRuta] = useState(null);
  const [modalConfirmarReasignarActiva, setModalConfirmarReasignarActiva] = useState(false);
  const [modalCancelarAsignacion, setModalCancelarAsignacion] = useState(false);
  const [asignacionParaCancelar, setAsignacionParaCancelar] = useState(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState("");
  const [cancelandoAsignacion, setCancelandoAsignacion] = useState(false);

  // Reintegros de Stock Paso 1 (Despacho -> Contabilidad)
  const [reintegros, setReintegros] = useState([]);
  const [cargandoReintegros, setCargandoReintegros] = useState(false);
  const [filtroEstadoReintegro, setFiltroEstadoReintegro] = useState("PENDIENTE_DESPACHO");
  const [filtroChoferReintegro, setFiltroChoferReintegro] = useState("TODOS");
  const [aprobandoReintegroId, setAprobandoReintegroId] = useState(null);
  const [observacionReintegroMap, setObservacionReintegroMap] = useState({});
  const [modalStockCamion, setModalStockCamion] = useState(false);
  const [choferStockData, setChoferStockData] = useState(null);
  const [modalSolicitudCarga, setModalSolicitudCarga] = useState(false);
  const [asignacionParaCarga, setAsignacionParaCarga] = useState(null);
  const estadoConexion = useEstadoConexionLogistica();
  const wsConectado = estadoConexion === ESTADO_EN_LINEA;

  // Modal Centralizado por Chofer (Expediente de Ruta)
  const [modalExpedienteChofer, setModalExpedienteChofer] = useState(false);
  const [choferParaExpediente, setChoferParaExpediente] = useState(null);
  const [asignacionParaExpediente, setAsignacionParaExpediente] = useState(null);
  const [tabInicialExpediente, setTabInicialExpediente] = useState("carga");
  const [focoIdExpediente, setFocoIdExpediente] = useState(null);

  // Columnas personalizables persistidas en localStorage
  const STORAGE_KEY_COLUMNAS = "blanquita_columnas_despachos";
  const CONFIG_COLUMNAS_DEFECTO = useMemo(() => ({
    kmInicial: false,
    kmFinal: false,
    flotaObs: false,
  }), []);

  const [columnasVisibles, setColumnasVisibles] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const guardado = localStorage.getItem("blanquita_columnas_despachos");
        if (guardado) return { ...CONFIG_COLUMNAS_DEFECTO, ...JSON.parse(guardado) };
      } catch {}
    }
    return CONFIG_COLUMNAS_DEFECTO;
  });

  const [menuColumnasAbierto, setMenuColumnasAbierto] = useState(false);
  const btnColumnasRef = useRef(null);
  const [menuKebabAnchor, setMenuKebabAnchor] = useState(null);
  const [menuKebabAsignacion, setMenuKebabAsignacion] = useState(null);

  const toggleColumna = (colKey) => {
    setColumnasVisibles((prev) => {
      const nuevo = { ...prev, [colKey]: !prev[colKey] };
      try {
        localStorage.setItem(STORAGE_KEY_COLUMNAS, JSON.stringify(nuevo));
      } catch {}
      return nuevo;
    });
  };

  const restablecerColumnas = () => {
    setColumnasVisibles(CONFIG_COLUMNAS_DEFECTO);
    try {
      localStorage.setItem(STORAGE_KEY_COLUMNAS, JSON.stringify(CONFIG_COLUMNAS_DEFECTO));
    } catch {}
    toast.info("Configuración de columnas restablecida");
  };

  // Plantillas automáticas de chofer por ruta (localStorage)
  const [plantillasAutomaticas, setPlantillasAutomaticas] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const guardado = localStorage.getItem("blanquita_rutas_plantilla_auto");
        return guardado ? JSON.parse(guardado) : {};
      } catch {
        return {};
      }
    }
    return {};
  });

  const toggleAsignacionAutomatica = (idRuta, idChofer) => {
    const copia = { ...plantillasAutomaticas };
    if (copia[idRuta] === idChofer) {
      delete copia[idRuta];
      toast.info("Asignación automática deshabilitada para esta ruta");
    } else {
      copia[idRuta] = idChofer;
      toast.success("Plantilla guardada: este chofer se asignará automáticamente a esta ruta");
    }
    setPlantillasAutomaticas(copia);
    if (typeof window !== "undefined") {
      localStorage.setItem("blanquita_rutas_plantilla_auto", JSON.stringify(copia));
    }
  };

  // Cargar asignaciones (memorizada para actualización)
  const cargarAsignaciones = useCallback(async (silencioso = false, forzar = false) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    try {
      if (!silencioso) setLoading(true);
      if (forzar) {
        invalidarCache("/api/logistica/asignaciones");
        invalidarCache("/api/logistica/repartidores");
      }
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      const data = await ObtenerAsignaciones(fecha, null, sid);
      setAsignaciones(Array.isArray(data) ? data : (data?.items || []));
      setUltimaActualizacion(new Date());
    } catch (err) {
      if (err?.name !== "AbortError") {
        if (!silencioso) toast.error(err.message || "Error al cargar despachos");
      }
    } finally {
      if (!silencioso) setLoading(false);
    }
  }, [fecha, sucursal]);

  const cargarReintegros = useCallback(async () => {
    try {
      setCargandoReintegros(true);
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      const res = await ListarReintegrosStock({
        estado: filtroEstadoReintegro,
        id_sucursal: sid,
        id_chofer: filtroChoferReintegro !== "TODOS" ? filtroChoferReintegro : null,
      });
      const lista = Array.isArray(res) ? res : res?.items || res?.reintegros || [];
      setReintegros(lista);
    } catch (err) {
      console.error(err);
      toast.error("No se pudieron cargar los reintegros de stock. Intenta nuevamente.");
    } finally {
      setCargandoReintegros(false);
    }
  }, [sucursal, filtroEstadoReintegro, filtroChoferReintegro]);

  useEffect(() => {
    if (listoParaConsultar && vistaActiva === "reintegros") {
      cargarReintegros();
    }
  }, [listoParaConsultar, vistaActiva, cargarReintegros]);

  const handleAprobarReintegroPaso1 = async (reintegro) => {
    try {
      setAprobandoReintegroId(reintegro.id);
      const obs = (observacionReintegroMap[reintegro.id] || "").trim() || "Verificación física de stock reintegrado conforme en galpón.";
      await AprobarReintegroDespacho(reintegro.id, { observacion: obs, observacion_despacho: obs });
      toast.success("Reintegro aprobado en Despacho (Paso 1). Enviado a Contabilidad para conciliación.");
      await cargarReintegros();
    } catch (err) {
      toast.error(err.message || "No se pudo aprobar el reintegro de stock. Intenta nuevamente.");
    } finally {
      setAprobandoReintegroId(null);
    }
  };

  const iniciarReasignacionSegura = (asig) => {
    setAsignacionParaReasignarRuta(asig);
    if (asig?.Estado === "En Ruta") {
      setModalConfirmarReasignarActiva(true);
    } else {
      setModalReasignarRuta(true);
    }
  };

  const handleConfirmarCancelacion = async (e) => {
    e.preventDefault();
    if (!asignacionParaCancelar) return;
    if (!motivoCancelacion.trim() || motivoCancelacion.trim().length < 4) {
      toast.error("Ingresa un motivo claro para cancelar la ruta.");
      return;
    }
    try {
      setCancelandoAsignacion(true);
      await CancelarAsignacionRuta(asignacionParaCancelar.IdAsignacionRuta, motivoCancelacion.trim());
      toast.success("Ruta cancelada correctamente.");
      setModalCancelarAsignacion(false);
      setAsignacionParaCancelar(null);
      setMotivoCancelacion("");
      cargarAsignaciones(true, true);
    } catch (err) {
      toast.error(err.message || "No se pudo cancelar la ruta. Intenta nuevamente.");
    } finally {
      setCancelandoAsignacion(false);
    }
  };

  const cambiarChoferManualmente = async (asignacion, nuevoChoferId) => {
    if (!asignacion || !nuevoChoferId) return;
    if (asignacion.Estado === "En Ruta") {
      toast.error("Esta ruta está En Ruta. Cancela o usa 'Reasignar a otro chofer' con motivo formal.");
      iniciarReasignacionSegura(asignacion);
      return;
    }
    try {
      await ActualizarAsignacion(asignacion.IdAsignacionRuta, {
        IdUsuarioRepartidor: Number(nuevoChoferId)
      });
      const repObj = repartidores.find((r) => Number(r.IdUsuario) === Number(nuevoChoferId));
      toast.success(`Chofer cambiado a: ${repObj?.NombreCompleto || "Nuevo repartidor"}`);
      cargarAsignaciones(true);
    } catch (err) {
      toast.error(err.message || "No se pudo cambiar el chofer. Intenta nuevamente.");
    }
  };

  const recargarAsignacionesSilencioso = useCallback(() => {
    cargarAsignaciones(true);
  }, [cargarAsignaciones]);

  // Precargar catálogos en segundo plano
  const precargarCatalogos = useCallback(async () => {
    try {
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;
      const [r, rep, pv] = await Promise.all([
        ObtenerRutas(null, sid),
        ObtenerRepartidores(sid),
        ObtenerTodosPuntosVenta(sid)
      ]);
      setRutas(Array.isArray(r) ? r : (r?.items || []));
      setRepartidores(Array.isArray(rep) ? rep : (rep?.items || []));
      setTodosPV(Array.isArray(pv) ? pv : []);
      setCatalogosCargados(true);
    } catch {
      // Sincronización silenciosa
    }
  }, [sucursal]);

  // Precarga de catálogos y despachos al cambiar sucursal bloqueada si no está listoParaConsultar
  useEffect(() => {
    if (listoParaConsultar) {
      precargarCatalogos();
      cargarAsignaciones(false, true);
    }
  }, [sucursal, listoParaConsultar, precargarCatalogos, cargarAsignaciones]);

  // Eventos SSE en tiempo real
  useLogisticaEventos({
    tipos: [
      "solicitud_carga_recibida",
      "SOLICITUD_CARGA",
      "operacion_ruta_registrada",
      "ENTREGA_REGISTRADA",
      "COBRO_REGISTRADO",
      "ruta_reordenada",
      "ruta_finalizada_admin",
      "ASIGNACION_COMPLETADA",
      "CHOFER_EN_LINEA",
      "CHOFER_ACTUALIZADO",
      "CHOFER_CREADO",
      "CHOFER_SIN_SEÑAL",
    ],
    onEvento: (datos, tipo) => {
      if (tipo === "solicitud_carga_recibida" || tipo === "SOLICITUD_CARGA") {
        toast.info("Nueva solicitud de carga de camión recibida de chofer");
        cargarAsignaciones(true, true);
      } else if (
        tipo === "CHOFER_EN_LINEA" ||
        tipo === "CHOFER_ACTUALIZADO" ||
        tipo === "CHOFER_CREADO" ||
        tipo === "CHOFER_SIN_SEÑAL"
      ) {
        invalidarCache("/api/logistica/repartidores");
        precargarCatalogos();
        cargarAsignaciones(true, true);
      } else {
        cargarAsignaciones(true, true);
      }
    },
  });

  useEffect(() => {
    const handleSseEvent = () => cargarAsignaciones(true);
    const handleFallbackPoll = () => cargarAsignaciones(true);

    window.addEventListener("blanquita:sse-event", handleSseEvent);
    window.addEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);

    return () => {
      window.removeEventListener("blanquita:sse-event", handleSseEvent);
      window.removeEventListener("blanquita:sse-fallback-poll", handleFallbackPoll);
    };
  }, [cargarAsignaciones]);

  // Fallback: auto-refresco periódico cada 45s si no está en línea y pestaña visible
  useEffect(() => {
    if (wsConectado || !listoParaConsultar) return;
    const intervaloFallback = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden) {
        cargarAsignaciones(true);
      }
    }, 45000);
    return () => clearInterval(intervaloFallback);
  }, [wsConectado, listoParaConsultar, cargarAsignaciones]);

  // Suscripción al gestor atómico y exclusivo de modales
  useEffect(() => {
    return suscribirModalesLogistica(({ modalActivo, datos }) => {
      if (modalActivo === MODAL_TIPOS.DETALLE_RUTA && datos?.asignacion) {
        setAsignacionParaExpediente(datos.asignacion);
        setChoferParaExpediente(datos.chofer || {
          IdUsuario: datos.asignacion.IdUsuarioRepartidor,
          NombreCompleto: datos.asignacion.NombreRepartidor,
        });
        setTabInicialExpediente(datos.tab || "carga");
        setFocoIdExpediente(datos.focoId || null);
        setModalExpedienteChofer(true);
        setModalSolicitudCarga(false);
      } else if (modalActivo === MODAL_TIPOS.APROBAR_CARGA) {
        setAsignacionParaCarga(datos?.asignacion || null);
        setModalSolicitudCarga(true);
        setModalExpedienteChofer(false);
      } else if (!modalActivo) {
        setModalExpedienteChofer(false);
        setModalSolicitudCarga(false);
      }
    });
  }, []);

  // Deep Linking desde Notificaciones en campana o toasts
  useEffect(() => {
    if (typeof window === "undefined") return;

    const procesarDeepLink = () => {
      const params = new URLSearchParams(window.location.search);
      const asigParam = params.get("asignacion");
      const tabParam = params.get("tab");
      const focoParam = params.get("foco");

      if (!asigParam) return;
      const idBuscado = Number(asigParam);

      const abrirConAsignacion = (asig) => {
        abrirModalExclusivo(MODAL_TIPOS.DETALLE_RUTA, {
          asignacion: asig,
          chofer: {
            IdUsuario: asig.IdUsuarioRepartidor,
            NombreCompleto: asig.NombreRepartidor,
          },
          tab: tabParam || "carga",
          focoId: focoParam || null
        });

        // Limpiar parámetros de deep link de la URL de forma limpia
        const cleanParams = new URLSearchParams(window.location.search);
        cleanParams.delete("asignacion");
        cleanParams.delete("tab");
        cleanParams.delete("foco");
        const nuevaUrl = window.location.pathname + (cleanParams.toString() ? `?${cleanParams.toString()}` : "");
        window.history.replaceState({}, document.title, nuevaUrl);
      };

      const asigEncontrada = asignaciones.find((a) => Number(a.IdAsignacionRuta) === idBuscado);
      if (asigEncontrada) {
        abrirConAsignacion(asigEncontrada);
      } else if (listoParaConsultar && !loading) {
        ObtenerAsignaciones(null, idBuscado, sucursal)
          .then((res) => {
            const items = Array.isArray(res) ? res : res?.items || [];
            const encontradaPuntual = items.find((x) => Number(x.IdAsignacionRuta) === idBuscado) || items[0];
            if (encontradaPuntual) {
              abrirConAsignacion(encontradaPuntual);
            }
          })
          .catch(() => {});
      }
    };

    procesarDeepLink();
    window.addEventListener("popstate", procesarDeepLink);
    return () => window.removeEventListener("popstate", procesarDeepLink);
  }, [asignaciones, listoParaConsultar, loading, sucursal]);

  // Apertura instantánea sin esperar peticiones
  const abrirModalProgramar = () => {
    setFormAsignacion({
      IdRutaDistribucion: rutas.length > 0 ? String(rutas[0].IdRutaDistribucion) : "",
      IdUsuarioRepartidor: repartidores.length > 0 ? String(repartidores[0].IdUsuario) : "",
      FechaAsignacion: fecha,
      KilometrajeInicial: "45120",
    });
    setNotaExtra("");
    setModalAbierto(true);

    if (!catalogosCargados) {
      precargarCatalogos();
    }
  };

  const ajustarFechaRapida = (diasOffset) => {
    const str = sumarDiasBolivia(diasOffset, fecha);
    setFecha(str);
    setFormAsignacion((prev) => ({ ...prev, FechaAsignacion: str }));
  };

  const rutaActiva = rutas.find((r) => String(r.IdRutaDistribucion) === String(formAsignacion.IdRutaDistribucion));

  // Zonas únicas para el filtro
  const zonasUnicas = useMemo(() => {
    const setZ = new Set(asignaciones.map((a) => a.NombreZona).filter(Boolean));
    return Array.from(setZ);
  }, [asignaciones]);

  // Opciones para los BuscadorSelect del modal
  const opcionesRutas = useMemo(() => {
    return rutas.map((r) => ({
      value: String(r.IdRutaDistribucion),
      label: r.NombreRuta,
      sublabel: `Zona: ${r.NombreZona}`,
      badge: `${r.TotalPuntosVenta || 0} paradas`,
      icon: <Route className="h-4 w-4" />
    }));
  }, [rutas]);

  const opcionesRepartidores = useMemo(() => {
    return repartidores.map((u) => ({
      value: String(u.IdUsuario),
      label: u.NombreCompleto,
      sublabel: `CI: ${u.Ci} ${u.Celular ? `• Cel: ${u.Celular}` : ""}`,
      badge: "Activo",
      icon: <UserCheck className="h-4 w-4" />
    }));
  }, [repartidores]);

  // Filtrado reactivo en memoria
  const asignacionesFiltradas = useMemo(() => {
    return asignaciones.filter((a) => {
      if (filtroEstado !== "TODOS" && a.Estado !== filtroEstado) return false;
      if (filtroRepartidor !== "TODOS" && String(a.IdUsuarioRepartidor) !== String(filtroRepartidor)) return false;
      if (filtroZona !== "TODAS" && a.NombreZona !== filtroZona) return false;
      if (busquedaTexto.trim()) {
        const query = busquedaTexto.toLowerCase();
        const enRuta = a.NombreRuta?.toLowerCase().includes(query);
        const enRep = a.NombreRepartidor?.toLowerCase().includes(query);
        const enZona = a.NombreZona?.toLowerCase().includes(query);
        const enObs = a.Observacion?.toLowerCase().includes(query);
        const enCliente = String(a.NombreCliente || a.Clientes || "").toLowerCase().includes(query);
        if (!enRuta && !enRep && !enZona && !enObs && !enCliente) return false;
      }
      return true;
    });
  }, [asignaciones, filtroEstado, filtroRepartidor, filtroZona, busquedaTexto]);

  // Paginación optimizada de asignaciones
  const paginacion = usePaginacion(asignacionesFiltradas, 10);

  const handleCrear = async (e) => {
    e.preventDefault();
    if (!formAsignacion.IdRutaDistribucion || !formAsignacion.IdUsuarioRepartidor) {
      toast.error("Selecciona la ruta y el repartidor");
      return;
    }

    const partesObservacion = [`Vehículo: ${vehiculoSeleccionado}`];
    if (notaExtra.trim()) {
      partesObservacion.push(notaExtra.trim());
    }

    try {
      setGuardando(true);
      await CrearAsignacion({
        IdRutaDistribucion: Number(formAsignacion.IdRutaDistribucion),
        IdUsuarioRepartidor: Number(formAsignacion.IdUsuarioRepartidor),
        FechaAsignacion: formAsignacion.FechaAsignacion,
        KilometrajeInicial: formAsignacion.KilometrajeInicial ? Number(formAsignacion.KilometrajeInicial) : null,
        Observacion: partesObservacion.join(" ")
      });
      toast.success("¡Despacho programado con éxito!");
      setModalAbierto(false);
      cargarAsignaciones(true); // Refresco automático
    } catch (err) {
      toast.error(err.message || "Error al programar despacho");
    } finally {
      setGuardando(false);
    }
  };

  const abrirGestionarEstado = (asig) => {
    setAsignacionGestionar(asig);
    setNuevoEstado(asig.Estado === "Pendiente" ? "En Ruta" : asig.Estado === "En Ruta" ? "Finalizada" : asig.Estado);
    setKmFinal(asig.KilometrajeFinal ? String(asig.KilometrajeFinal) : "");
    setModalEstadoAbierto(true);
  };

  const cambiarEstadoRapido = async (asig, estadoDestino) => {
    try {
      await ActualizarAsignacion(asig.IdAsignacionRuta, { Estado: estadoDestino });
      toast.success(`Ruta marcada como: ${estadoDestino}`);
      cargarAsignaciones(true); // Refresco automático
    } catch (err) {
      toast.error(err.message || "Error al actualizar estado");
    }
  };

  const handleActualizarEstado = async (e) => {
    e.preventDefault();
    if (!asignacionGestionar) return;

    try {
      setGuardandoEstado(true);
      await ActualizarAsignacion(asignacionGestionar.IdAsignacionRuta, {
        Estado: nuevoEstado,
        KilometrajeFinal: kmFinal ? Number(kmFinal) : null,
      });
      toast.success(`Estado y odómetro guardados`);
      setModalEstadoAbierto(false);
      cargarAsignaciones(true); // Refresco automático
    } catch (err) {
      toast.error(err.message || "Error al actualizar asignación");
    } finally {
      setGuardandoEstado(false);
    }
  };

  const verRutaEnMapa = async (asignacion) => {
    try {
      setRutaMapa(asignacion);
      setModalMapa(true);
      setCargandoMapa(true);
      const detalle = await ObtenerRutaDetalle(asignacion.IdRutaDistribucion);
      setPuntosMapa(detalle.PuntosVenta || []);
    } catch {
      toast.error("Error al cargar itinerario del mapa");
    } finally {
      setCargandoMapa(false);
    }
  };

  const cambiarVista = (nuevaVista, choferData = null) => {
    if (choferData) {
      setChoferAccionRapida(choferData);
    }
    setVistaActiva(nuevaVista);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nuevaVista);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const badgeEstado = (estado) => {
    switch (estado) {
      case "Finalizada":
        return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded text-[11px] px-2 py-0.5">Finalizada</Badge>;
      case "Incompleta":
      case "Abandonada":
        return <Badge className="bg-amber-600 hover:bg-amber-700 text-white font-medium rounded text-[11px] px-2 py-0.5">Incompleta</Badge>;
      case "En Ruta":
        return <Badge className="bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium rounded text-[11px] px-2 py-0.5">En Ruta</Badge>;
      case "Cancelada":
        return <Badge variant="destructive" className="rounded text-[11px] px-2 py-0.5">Cancelada</Badge>;
      default:
        return <Badge variant="outline" className="text-amber-800 dark:text-amber-300 border-amber-300 bg-amber-50 dark:bg-amber-950/70 font-medium rounded text-[11px] px-2 py-0.5">Pendiente</Badge>;
    }
  };

  const kmRecorridos = (kmFinal && asignacionGestionar?.KilometrajeInicial)
    ? Math.max(0, Number(kmFinal) - Number(asignacionGestionar.KilometrajeInicial)).toFixed(1)
    : null;

  return (
    <div className="space-y-4">
      {/* BANDEJA DESTACADA DE SOLICITUDES DE CARGA */}
      <PanelErrorBoundary titulo="Bandeja de Carga" fallback={null}>
        <AlertaSolicitudesCargaBanner sucursal={sucursal} onAprobado={() => cargarAsignaciones(true)} />
      </PanelErrorBoundary>

      {/* 1. Header con botón principal y pestañas unificadas */}
      <PageHeader
        title="Despachos"
        branchFilter={
          esVistaChofer ? null : (
            <BranchFilter
              sucursal={sucursal}
              onChange={setSucursal}
              sucursales={sucursalesPermitidas}
              esMultisede={esMultisede}
              permiteTodas={false}
            />
          )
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
            onClick={() => cargarAsignaciones(false, true)}
            disabled={loading}
            className="h-8 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 px-3 font-medium text-xs rounded"
            title={ultimaActualizacion ? `Actualizar despachos (${tiempoRelativo})` : "Actualizar despachos"}
          >
            <RotateCcw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-[#1C96C5]" : ""}`} />
            <span>Actualizar</span>
          </Button>
        </div>

        <a
          href="/logistica/rutas?vista=vivo"
          className="inline-flex items-center h-8 px-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded text-xs font-medium gap-1.5 transition-colors"
        >
          <Radio className="h-3.5 w-3.5 text-[#1C96C5]" />
          <span>Rastreo</span>
        </a>

        <Button 
          type="button"
          onClick={() => setModalChoferesAbierto(true)} 
          variant="outline"
          className="h-8 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 px-3 font-medium text-xs rounded"
        >
          <Users className="h-3.5 w-3.5 text-[#1C96C5]" />
          <span>Choferes</span>
        </Button>

        <Button 
          onClick={abrirModalProgramar} 
          className="h-8 bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 transition-all px-3.5 font-semibold text-xs rounded shadow-none"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Nuevo Despacho</span>
        </Button>
      </PageHeader>

      {/* Pestañas de Navegación del Hub de Reparto */}
      <TabPills
        tabs={[
          {
            id: "despachos",
            label: "Despachos",
            icono: Truck,
            count: asignaciones.length,
          },
          {
            id: "aprobaciones",
            label: "Aprobaciones",
            icono: ShieldCheck,
          },
          {
            id: "reintegros",
            label: "Reintegros de Stock (Paso 1)",
            icono: PackageCheck,
            count: reintegros.filter((r) => r.estado === "PENDIENTE_DESPACHO").length || undefined,
          },
        ]}
        tabActiva={vistaActiva}
        alCambiarTab={cambiarVista}
      />

      {vistaActiva === "reintegros" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <PackageCheck className="h-4 w-4 text-[#1C96C5]" />
                  <span>Reintegros de Stock de Camión — Paso 1 (Logística / Despachos)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Verifica y aprueba físicamente el stock sobrante devuelto a galpón antes de que pase a Contabilidad para conciliación final.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={filtroEstadoReintegro}
                  onChange={(e) => setFiltroEstadoReintegro(e.target.value)}
                  className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="PENDIENTE_DESPACHO">Pendientes de Despacho (Paso 1)</option>
                  <option value="APROBADO_DESPACHO">Aprobados por Despacho (En Contabilidad)</option>
                  <option value="APROBADO_CONTABILIDAD">Conciliados por Contabilidad</option>
                  <option value="TODOS">Todos los estados</option>
                </select>
                <select
                  value={filtroChoferReintegro}
                  onChange={(e) => setFiltroChoferReintegro(e.target.value)}
                  className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="TODOS">Todos los Choferes</option>
                  {repartidores.map((r) => (
                    <option key={r.IdUsuario} value={r.IdUsuario}>{r.NombreCompleto}</option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={cargarReintegros}
                  disabled={cargandoReintegros}
                  className="h-8 text-xs gap-1.5 rounded cursor-pointer"
                >
                  <RotateCcw className={`h-3.5 w-3.5 ${cargandoReintegros ? "animate-spin" : ""}`} />
                  <span>Actualizar</span>
                </Button>
              </div>
            </div>

            {cargandoReintegros ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#1C96C5]" />
                <span>Cargando reintegros de stock...</span>
              </div>
            ) : reintegros.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded">
                No existen reintegros de stock para los filtros seleccionados.
              </div>
            ) : (
              <div className="space-y-3">
                {reintegros.map((r) => {
                  const items = Array.isArray(r.items_json) ? r.items_json : Array.isArray(r.items) ? r.items : [];
                  const esPendiente = r.estado === "PENDIENTE_DESPACHO";
                  return (
                    <div
                      key={r.id}
                      className="p-3.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            Reintegro #{r.id}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            Chofer: <strong>{r.nombre_chofer || r.NombreChofer || `Chofer #${r.id_chofer}`}</strong>
                          </span>
                          {r.nombre_ruta && (
                            <span className="text-slate-500 dark:text-slate-400">· {r.nombre_ruta}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {Number(r.total_unidades_reintegradas || 0)} u · Bs. {Number(r.valor_total_reintegrado || 0).toFixed(2)}
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              esPendiente
                                ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                                : r.estado === "APROBADO_CONTABILIDAD"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                : "bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800"
                            }
                          >
                            {r.estado}
                          </Badge>
                        </div>
                      </div>

                      {items.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {items.map((it, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300"
                            >
                              {it.nombre_producto || it.producto || `Pres. #${it.presentacion_id || it.id_presentacion}`}:{" "}
                              <strong className="font-mono">{it.cantidad ?? it.cantidad_reintegrada ?? 0}</strong>
                            </span>
                          ))}
                        </div>
                      )}

                      {esPendiente ? (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                          <Input
                            value={observacionReintegroMap[r.id] || ""}
                            onChange={(e) =>
                              setObservacionReintegroMap((prev) => ({ ...prev, [r.id]: e.target.value }))
                            }
                            placeholder="Observación de verificación física en almacén (opcional)..."
                            className="h-8 text-xs flex-1 bg-white dark:bg-slate-900"
                          />
                          <Button
                            type="button"
                            variant="brand"
                            size="sm"
                            disabled={aprobandoReintegroId === r.id}
                            onClick={() => handleAprobarReintegroPaso1(r)}
                            className="h-8 text-xs gap-1.5 shrink-0 cursor-pointer"
                          >
                            {aprobandoReintegroId === r.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <CheckCircle className="h-3.5 w-3.5" />
                            )}
                            <span>Aprobar Reintegro (Paso 1)</span>
                          </Button>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-slate-800">
                          Aprobado en Despacho por: <strong>{r.aprobado_despacho_nombre || "Supervisor"}</strong>
                          {r.observacion_despacho ? ` — "${r.observacion_despacho}"` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {vistaActiva === "aprobaciones" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#1C96C5]" />
                <span>Aprobación de Salidas de Stock a Camión</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Revisa y autoriza las solicitudes de carga de inventario enviadas por los choferes antes de salir a ruta.
              </p>
            </div>
            <AlertaSolicitudesCargaBanner sucursal={sucursal} onAprobado={() => cargarAsignaciones(true)} />
          </div>
        </div>
      )}

      {vistaActiva === "despachos" && (
        <>
      {/* 2. Tarjetas KPI */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          titulo="Total Despachos"
          valor={asignaciones.length}
          icon={<Truck />}
          variant="default"
        />
        <KpiCard
          titulo="En Ruta"
          valor={asignaciones.filter(a => a.Estado === "En Ruta").length}
          icon={<PlayCircle />}
          variant="sky"
        />
        <KpiCard
          titulo="Finalizados"
          valor={asignaciones.filter(a => a.Estado === "Finalizada").length}
          icon={<CheckCircle />}
          variant="emerald"
        />
        <KpiCard
          titulo="Pendientes"
          valor={asignaciones.filter(a => a.Estado === "Pendiente").length}
          icon={<Clock />}
          variant="amber"
        />
      </div>

      {/* 3. Filtros y Tabla */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-xs">
        <CardHeader className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3">
          {/* Fila 1: Selector de Fecha */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#1C96C5]" />
                <span>Fecha:</span>
              </span>
              <Input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="w-auto h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100"
              />
              <div className="inline-flex rounded shadow-2xs border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => ajustarFechaRapida(0)}
                  className={`px-3 py-1 rounded font-medium transition-colors ${
                    fecha === hoyStr ? "bg-white dark:bg-slate-900 text-[#1C96C5] shadow-2xs font-bold" : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  Hoy
                </button>
                <button
                  type="button"
                  onClick={() => ajustarFechaRapida(1)}
                  className="px-3 py-1 rounded font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 transition-colors"
                >
                  Mañana
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              Mostrando <strong className="text-slate-800 dark:text-slate-200">{asignacionesFiltradas.length}</strong> de {asignaciones.length} despachos
            </div>
          </div>

          {/* Fila 2: Filtros Reactivos */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {/* Buscador de texto */}
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar ruta, conductor o cliente..."
                value={busquedaTexto}
                onChange={(e) => setBusquedaTexto(e.target.value)}
                className="pl-8 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Filtro Estado */}
            <div>
              <select
                value={filtroEstado}
                onChange={(e) => setFiltroEstado(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los estados</option>
                <option value="Pendiente">Pendiente</option>
                <option value="En Ruta">En Ruta</option>
                <option value="Incompleta">Incompleta</option>
                <option value="Finalizada">Finalizada</option>
                <option value="Cancelada">Cancelada</option>
              </select>
            </div>

            {/* Filtro Repartidor */}
            <div>
              <select
                value={filtroRepartidor}
                onChange={(e) => setFiltroRepartidor(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los Repartidores</option>
                {repartidores.map((r) => (
                  <option key={r.IdUsuario} value={r.IdUsuario}>{r.NombreCompleto}</option>
                ))}
              </select>
            </div>

            {/* Filtro Zona con reset */}
            <div className="flex items-center gap-1.5">
              <select
                value={filtroZona}
                onChange={(e) => setFiltroZona(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODAS">
                  {nombreSucursalActual && !nombreSucursalActual.toLowerCase().includes("todas")
                    ? `Todas las Zonas de ${nombreSucursalActual}`
                    : "Todas las Zonas"}
                </option>
                {zonasUnicas.map((z) => (
                  <option key={z} value={z}>{z}</option>
                ))}
              </select>

              {(filtroEstado !== "TODOS" || filtroRepartidor !== "TODOS" || filtroZona !== "TODAS" || busquedaTexto) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFiltroEstado("TODOS");
                    setFiltroRepartidor("TODOS");
                    setFiltroZona("TODAS");
                    setBusquedaTexto("");
                  }}
                  className="h-8 px-2 text-slate-500 dark:text-slate-400 hover:text-slate-800"
                  title="Restablecer filtros"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              )}

              {/* Selector de Columnas Ocultables con Dropdown Portal */}
              <div className="relative inline-block" data-menu-columna="true">
                <Button
                  ref={btnColumnasRef}
                  size="sm"
                  variant="outline"
                  onClick={() => setMenuColumnasAbierto((prev) => !prev)}
                  className="h-8 px-2.5 text-xs border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5 cursor-pointer font-medium"
                  title="Personalizar columnas visibles"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Columnas</span>
                </Button>

                <FloatingDropdownPortal
                  abierto={menuColumnasAbierto}
                  alCerrar={() => setMenuColumnasAbierto(false)}
                  anchorRef={btnColumnasRef}
                  width={220}
                  align="right"
                >
                  <div className="p-3 text-xs text-slate-800 dark:text-slate-200">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-bold text-slate-900 dark:text-slate-100">Columnas de tabla</span>
                      <button
                        type="button"
                        onClick={restablecerColumnas}
                        className="text-[11px] text-[#1C96C5] hover:underline font-semibold cursor-pointer"
                      >
                        Restablecer
                      </button>
                    </div>

                    <div className="space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300 hover:text-slate-900">
                        <input
                          type="checkbox"
                          checked={columnasVisibles.kmInicial}
                          onChange={() => toggleColumna("kmInicial")}
                          className="rounded text-[#1C96C5] focus:ring-0 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>Km Inicial</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300 hover:text-slate-900">
                        <input
                          type="checkbox"
                          checked={columnasVisibles.kmFinal}
                          onChange={() => toggleColumna("kmFinal")}
                          className="rounded text-[#1C96C5] focus:ring-0 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>Km Final</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300 hover:text-slate-900">
                        <input
                          type="checkbox"
                          checked={columnasVisibles.flotaObs}
                          onChange={() => toggleColumna("flotaObs")}
                          className="rounded text-[#1C96C5] focus:ring-0 h-3.5 w-3.5 cursor-pointer"
                        />
                        <span>Flota y observaciones</span>
                      </label>
                    </div>
                  </div>
                </FloatingDropdownPortal>
              </div>
            </div>
          </div>
        </CardHeader>

        {/* 4. Tabla de Asignaciones */}
        <CardContent className="p-0">
          {errorAlcance ? (
            <div className="p-8 text-center bg-red-50/50 dark:bg-red-950/20 rounded border border-red-200 dark:border-red-800 m-4">
              <AlertCircle className="mx-auto h-8 w-8 text-red-500 mb-2" />
              <p className="text-sm font-semibold text-red-800 dark:text-red-200">No se pudo cargar tu sede</p>
              <p className="text-xs text-red-600 dark:text-red-400 mt-1 mb-3">Ocurrió un error al verificar tu alcance territorial de sucursales.</p>
              <Button onClick={reintentar} size="sm" variant="outline" className="gap-2">
                <RotateCcw className="h-3.5 w-3.5" />
                Reintentar
              </Button>
            </div>
          ) : loading ? (
            <div className="p-4">
              <SkeletonTable
                rows={6}
                cols={7}
                headers={[
                  "Ruta & Zona",
                  "Repartidor Asignado",
                  "Estado",
                  "Km Inicial",
                  "Km Final",
                  "Flota & Observaciones",
                  "Acciones Rápidas",
                ]}
              />
            </div>
          ) : asignacionesFiltradas.length === 0 ? (
            <div className="text-center py-16 px-4">
              <Truck className="mx-auto h-12 w-12 text-slate-300 mb-2" />
              <p className="text-slate-700 dark:text-slate-300 font-semibold text-base">No se encontraron despachos con los filtros actuales</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                Puedes ajustar los filtros o programar una nueva salida con el botón superior.
              </p>
              <Button onClick={abrirModalProgramar} size="sm" className="bg-[#1C96C5] text-white gap-2">
                <Plus className="h-4 w-4" />
                <span>Programar Despacho</span>
              </Button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2 min-w-[260px]">Ruta</th>
                      <th className="px-3 py-2">Repartidor</th>
                      <th className="px-3 py-2 text-center">Estado</th>
                      {columnasVisibles.kmInicial && (
                        <th className="px-3 py-2 text-center">Km Inicial</th>
                      )}
                      {columnasVisibles.kmFinal && (
                        <th className="px-3 py-2 text-center">Km Final</th>
                      )}
                      {columnasVisibles.flotaObs && (
                        <th className="px-3 py-2">Observaciones</th>
                      )}
                      <th className="px-3 py-2 text-center w-[150px]">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginacion.itemsPaginados.map((a) => {
                      const partes = (a.NombreRuta || "").split(" - ");
                      const codigoRuta = partes[0] || a.NombreRuta || "Ruta";
                      const nombreResto = partes.slice(1).join(" - ");
                      const esKebabAbierto = menuKebabAsignacion?.IdAsignacionRuta === a.IdAsignacionRuta;

                      return (
                        <tr key={a.IdAsignacionRuta} className="hover:bg-sky-50/40 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="px-3 py-2 text-xs min-w-[260px] max-w-[320px]">
                            <div className="space-y-0.5 whitespace-normal">
                              <div className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-snug">
                                {codigoRuta}
                              </div>
                              {nombreResto && (
                                <div className="text-xs text-slate-700 dark:text-slate-300 font-medium line-clamp-2 leading-tight">
                                  {nombreResto}
                                </div>
                              )}
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                                <span className="inline-block w-2 h-2 rounded-full bg-[#1C96C5] shrink-0" />
                                <span className="truncate">{a.NombreZona || "Zona general"}</span>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-2 text-xs">
                            <div className="space-y-1">
                              {/* Selector manual de chofer */}
                              <div className="flex items-center gap-1.5">
                                <UserCheck className="h-4 w-4 text-[#1C96C5] shrink-0" />
                                <select
                                  value={a.IdUsuarioRepartidor}
                                  onChange={(e) => cambiarChoferManualmente(a, e.target.value)}
                                  className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100 max-w-[170px] truncate"
                                  title="Cambiar chofer manualmente para este despacho"
                                >
                                  {repartidores.map((r) => (
                                    <option key={r.IdUsuario} value={r.IdUsuario}>
                                      {r.NombreCompleto}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              {/* Switch Asignación Automática a este chofer */}
                              <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={plantillasAutomaticas[a.IdRutaDistribucion] === a.IdUsuarioRepartidor}
                                  onChange={() => toggleAsignacionAutomatica(a.IdRutaDistribucion, a.IdUsuarioRepartidor)}
                                  className="rounded text-[#1C96C5] focus:ring-0 h-3 w-3"
                                />
                                <span className="truncate">Auto-asignar a este chofer</span>
                              </label>
                            </div>
                          </td>

                          <td className="px-3 py-2 text-xs text-center">
                            {badgeEstado(a.Estado)}
                          </td>

                          {columnasVisibles.kmInicial && (
                            <td className="px-3 py-2 text-xs text-center text-slate-700 dark:text-slate-300">
                              {a.KilometrajeInicial ? `${a.KilometrajeInicial} km` : "—"}
                            </td>
                          )}

                          {columnasVisibles.kmFinal && (
                            <td className="px-3 py-2 text-xs text-center text-slate-700 dark:text-slate-300">
                              {a.KilometrajeFinal ? (
                                <span className="font-bold text-emerald-600">{a.KilometrajeFinal} km</span>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500 italic">Pendiente</span>
                              )}
                            </td>
                          )}

                          {columnasVisibles.flotaObs && (
                            <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 max-w-sm">
                              <div className="line-clamp-2" title={a.Observacion || ""}>
                                {a.Observacion || <span className="text-slate-400 dark:text-slate-500 italic">Sin observaciones</span>}
                              </div>
                            </td>
                          )}

                          {/* Acciones Consolidadas: Botón Principal Gestionar + Menú Kebab */}
                          <td className="px-3 py-2 text-xs text-center w-[150px]">
                            <div className="inline-flex items-center gap-1.5 justify-center">
                              <Button
                                size="sm"
                                onClick={() => {
                                  abrirModalExclusivo(MODAL_TIPOS.DETALLE_RUTA, {
                                    asignacion: a,
                                    chofer: {
                                      IdUsuario: a.IdUsuarioRepartidor,
                                      NombreCompleto: a.NombreRepartidor
                                    },
                                    tab: "carga",
                                    focoId: null
                                  });
                                }}
                                className="h-8 px-3 text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white font-bold rounded-lg shadow-2xs gap-1.5 cursor-pointer"
                                title={`Gestionar ruta y despacho para ${a.NombreRepartidor}`}
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Gestionar</span>
                              </Button>

                              {/* Menú Kebab con Anchor para Portal Flotante */}
                              <div className="relative inline-block" data-menu-kebab="true">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (menuKebabAsignacion?.IdAsignacionRuta === a.IdAsignacionRuta) {
                                      setMenuKebabAsignacion(null);
                                      setMenuKebabAnchor(null);
                                    } else {
                                      setMenuKebabAsignacion(a);
                                      setMenuKebabAnchor(e.currentTarget);
                                    }
                                  }}
                                  className="h-8 w-8 p-0 text-slate-600 dark:text-slate-400 hover:text-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                                  title="Más opciones de despacho"
                                  aria-label="Más opciones"
                                >
                                  <MoreVertical className="h-4 w-4" />
                                </Button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Menú Kebab Flotante con Portal (Cero Recortes por Overflow) */}
              <FloatingDropdownPortal
                abierto={Boolean(menuKebabAsignacion && menuKebabAnchor)}
                alCerrar={() => {
                  setMenuKebabAsignacion(null);
                  setMenuKebabAnchor(null);
                }}
                anchorRef={{ current: menuKebabAnchor }}
                width={220}
                align="right"
              >
                {menuKebabAsignacion && (
                  <div className="py-1.5 text-left text-xs text-slate-700 dark:text-slate-300 divide-y divide-slate-100 dark:divide-slate-800">
                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          abrirModalExclusivo(MODAL_TIPOS.APROBAR_CARGA, { asignacion: asig });
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                      >
                        <Boxes className="h-4 w-4 text-[#1C96C5] shrink-0" />
                        <span>Aprobar Carga de Camión</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          iniciarReasignacionSegura(asig);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-amber-800 dark:text-amber-300 font-medium cursor-pointer"
                      >
                        <Users className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>Reasignar a otro chofer</span>
                      </button>

                      {!["Cancelada", "Finalizada"].includes(menuKebabAsignacion.Estado) && (
                        <button
                          type="button"
                          onClick={() => {
                            const asig = menuKebabAsignacion;
                            setMenuKebabAsignacion(null);
                            setMenuKebabAnchor(null);
                            setAsignacionParaCancelar(asig);
                            setMotivoCancelacion("");
                            setModalCancelarAsignacion(true);
                          }}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/50 text-red-700 dark:text-red-300 font-medium cursor-pointer"
                        >
                          <XCircle className="h-4 w-4 text-red-600 shrink-0" />
                          <span>Cancelar Ruta</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          setAsignacionParaEditarParadas(asig);
                          setModalEditorParadas(true);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                      >
                        <Route className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span>Editar orden de paradas</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          setChoferStockData({
                            idChofer: asig.IdUsuarioRepartidor,
                            nombreChofer: asig.NombreRepartidor,
                            asignacion: asig
                          });
                          setModalStockCamion(true);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                      >
                        <Boxes className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span>Ver inventario a bordo</span>
                      </button>
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          setHojaRutaAsignacion(asig);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                      >
                        <FileText className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span>Imprimir Hoja de Ruta</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          setActaDespachoAsignacion(asig);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                        title="Imprimir Acta Oficial de Despacho y Entrega de Carga en Camión con doble firma"
                      >
                        <Printer className="h-4 w-4 text-[#1C96C5] shrink-0" />
                        <span>Acta de Despacho (Carga)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          verRutaEnMapa(asig);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#1C96C5] font-medium cursor-pointer"
                      >
                        <MapIcon className="h-4 w-4 text-[#1C96C5] shrink-0" />
                        <span>Ver paradas en mapa</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const asig = menuKebabAsignacion;
                          setMenuKebabAsignacion(null);
                          setMenuKebabAnchor(null);
                          abrirGestionarEstado(asig);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium cursor-pointer"
                      >
                        <Gauge className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                        <span>Control de Odómetro</span>
                      </button>

                      {menuKebabAsignacion.Estado === "Pendiente" && (
                        <button
                          type="button"
                          onClick={() => {
                            const asig = menuKebabAsignacion;
                            setMenuKebabAsignacion(null);
                            setMenuKebabAnchor(null);
                            cambiarEstadoRapido(asig, "En Ruta");
                          }}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-sky-50 dark:hover:bg-sky-950/50 text-[#1C96C5] font-bold cursor-pointer"
                        >
                          <PlayCircle className="h-4 w-4 text-[#1C96C5] shrink-0" />
                          <span>Marcar como En Ruta</span>
                        </button>
                      )}

                    </div>
                  </div>
                )}
              </FloatingDropdownPortal>

              {/* Paginación de despachos */}
              <PaginacionTabla {...paginacion} />
            </>
          )}
        </CardContent>
      </Card>
      </>
      )}

      {/* ============================================================== */}
      {/* MODAL 1: PROGRAMAR DESPACHO (AMPLIO, CON BUSCADORSELECT)       */}
      {/* ============================================================== */}
      {modalAbierto && (
      <Dialog open={modalAbierto} onOpenChange={setModalAbierto}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto p-6 sm:p-7">
          <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Truck className="h-5 w-5 text-[#1C96C5]" />
              <span>Nuevo Despacho</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrear} className="space-y-4 pt-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Ruta *
                </Label>
                <BuscadorSelect
                  options={opcionesRutas}
                  value={formAsignacion.IdRutaDistribucion}
                  onChange={(val) => setFormAsignacion({ ...formAsignacion, IdRutaDistribucion: val })}
                  placeholder="Seleccionar ruta..."
                  searchPlaceholder="Buscar ruta..."
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Conductor / Repartidor *
                </Label>
                <BuscadorSelect
                  options={opcionesRepartidores}
                  value={formAsignacion.IdUsuarioRepartidor}
                  onChange={(val) => setFormAsignacion({ ...formAsignacion, IdUsuarioRepartidor: val })}
                  placeholder="Seleccionar conductor..."
                  searchPlaceholder="Buscar conductor..."
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Vehículo (Placa)
                </Label>
                <BuscadorSelect
                  options={FLOTA_VEHICULOS}
                  value={vehiculoSeleccionado}
                  onChange={(val) => setVehiculoSeleccionado(val)}
                  placeholder="Seleccionar vehículo..."
                  searchPlaceholder="Buscar vehículo..."
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">Fecha</Label>
                <Input
                  type="date"
                  value={formAsignacion.FechaAsignacion}
                  onChange={(e) => setFormAsignacion({ ...formAsignacion, FechaAsignacion: e.target.value })}
                  required
                  className="bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 h-9 text-xs"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">Odómetro Inicial (Km)</Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="0.0"
                  value={formAsignacion.KilometrajeInicial}
                  onChange={(e) => setFormAsignacion({ ...formAsignacion, KilometrajeInicial: e.target.value })}
                  className="bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 h-9 text-xs"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Observaciones
              </Label>
              <Input
                placeholder="Instrucciones o notas del despacho..."
                value={notaExtra}
                onChange={(e) => setNotaExtra(e.target.value)}
                className="text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 h-9"
              />
            </div>

            <DialogFooter className="gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Button>
              <Button 
                type="submit" 
                size="sm"
                className="bg-[#1C96C5] hover:bg-[#157A9E] text-white px-5 font-semibold"
                disabled={guardando || repartidores.length === 0}
              >
                {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Guardar Despacho
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* ============================================================== */}
      {/* MODAL 2: GESTIONAR ESTADO / ODÓMETRO FINAL                    */}
      {/* ============================================================== */}
      {modalEstadoAbierto && (
      <Dialog open={modalEstadoAbierto} onOpenChange={setModalEstadoAbierto}>
        <DialogContent className="w-full sm:max-w-2xl p-6 sm:p-8">
          <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Gauge className="h-5 w-5 text-[#1C96C5]" />
              <span>Control de Despacho y Odómetro</span>
            </DialogTitle>
            {asignacionGestionar && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Ruta: <strong className="text-slate-800 dark:text-slate-200">{asignacionGestionar.NombreRuta}</strong> • Conductor: <strong className="text-slate-800 dark:text-slate-200">{asignacionGestionar.NombreRepartidor}</strong>
              </p>
            )}
          </DialogHeader>

          <form onSubmit={handleActualizarEstado} className="space-y-4 pt-2">
            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Estado del Despacho</Label>
              <select
                value={nuevoEstado}
                onChange={(e) => setNuevoEstado(e.target.value)}
                className="mt-1 w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 font-medium"
              >
                <option value="Pendiente">Pendiente</option>
                <option value="En Ruta">En Ruta</option>
                <option value="Finalizada">Finalizada</option>
                <option value="Cancelada">Cancelada</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800">
              <div className="flex flex-col justify-center">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">Km Inicial:</span>
                <span className="text-base font-bold text-slate-800 dark:text-slate-200 mt-1">
                  {asignacionGestionar?.KilometrajeInicial ? `${asignacionGestionar.KilometrajeInicial} km` : "Sin dato"}
                </span>
              </div>
              <div>
                <Label className="text-[11px] text-slate-700 dark:text-slate-300 font-semibold block">Km Final de Llegada:</Label>
                <Input
                  type="number"
                  step="0.1"
                  placeholder="Ej. 45248.0"
                  value={kmFinal}
                  onChange={(e) => setKmFinal(e.target.value)}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 font-bold text-emerald-700 dark:text-emerald-400"
                />
              </div>
              <div className="flex flex-col justify-center bg-white dark:bg-slate-900 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-medium">Distancia Recorrida:</span>
                <span className={`text-base font-bold mt-1 ${kmRecorridos ? "text-emerald-600" : "text-slate-400"}`}>
                  {kmRecorridos ? `${kmRecorridos} km` : "Pendiente"}
                </span>
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalEstadoAbierto(false)}>
                Cerrar
              </Button>
              <Button type="submit" className="bg-[#1C96C5] hover:bg-[#157A9E] text-white px-6 font-semibold" disabled={guardandoEstado}>
                {guardandoEstado && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Guardar Control
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* ============================================================== */}
      {/* MODAL 3: MAPA GPS DE LA RUTA ASIGNADA (AMPLIO, OSRM VIAL)     */}
      {/* ============================================================== */}
      {modalMapa && (
      <Dialog open={modalMapa} onOpenChange={setModalMapa}>
        <DialogContent className="w-full sm:max-w-4xl max-h-[95vh] overflow-y-auto p-6 sm:p-7">
          <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <DialogTitle className="text-xl font-bold text-[#1C96C5] flex items-center gap-2">
              <MapIcon className="h-6 w-6 text-[#1C96C5]" />
              <span>Mapa GPS Vial: {rutaMapa?.NombreRuta}</span>
            </DialogTitle>
            {rutaMapa && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400 mt-1">
                <span>Zona: <strong className="text-slate-800 dark:text-slate-200">{rutaMapa.NombreZona}</strong></span>
                <span>•</span>
                <span>Repartidor: <strong className="text-slate-800 dark:text-slate-200">{rutaMapa.NombreRepartidor}</strong></span>
                <span>•</span>
                <span>Estado: <strong className="text-sky-600">{rutaMapa.Estado}</strong></span>
                <span>•</span>
                <span>Fecha: <strong className="text-slate-700 dark:text-slate-300">{rutaMapa.FechaAsignacion}</strong></span>
              </div>
            )}
          </DialogHeader>

          {cargandoMapa ? (
            <div className="py-2">
              <SkeletonBlock className="h-72 w-full" />
            </div>
          ) : (
            <div className="space-y-4 pt-2">
              <MapaRuta
                puntosRuta={puntosMapa}
                todosPuntosVenta={todosPV}
                rutaSeleccionada={rutaMapa}
                idSucursal={sucursal}
                altura="h-[620px]"
              />

              {/* Paradas ordenadas */}
              <div className="p-3.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  Itinerario de Visitas en {Number(sucursal) === 2 ? "Potosí" : "Sucre"} ({puntosMapa.length} paradas):
                </div>
                {puntosMapa.length === 0 ? (
                  <p className="italic text-xs text-slate-400 dark:text-slate-500">Esta ruta aún no tiene puntos de venta asociados.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {puntosMapa.map((p, i) => (
                      <span 
                        key={p.IdPuntoVenta} 
                        className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 shadow-2xs text-xs text-slate-800 dark:text-slate-200"
                      >
                        <span className="font-extrabold text-[#1C96C5]">#{p.OrdenVisita}</span>
                        <span className="font-medium">{p.NombreCliente}</span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">({p.NombrePuntoVenta})</span>
                        {i < puntosMapa.length - 1 && (
                          <span className="text-slate-300 font-bold ml-1">·</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL GESTIÓN DE CHOFERES */}
      {modalChoferesAbierto && (
        <GestionChoferesModal
          abierto={modalChoferesAbierto}
          onCerrar={() => setModalChoferesAbierto(false)}
          onActualizado={() => {
            precargarCatalogos();
            cargarAsignaciones(true);
          }}
        />
      )}

      {/* MODAL HOJA DE RUTA IMPRIMIBLE */}
      {hojaRutaAsignacion !== null && (
        <HojaDeRutaModal
          asignacion={hojaRutaAsignacion}
          abierto={hojaRutaAsignacion !== null}
          onCerrar={() => setHojaRutaAsignacion(null)}
        />
      )}

      {/* MODAL ACTA OFICIAL DE DESPACHO Y ENTREGA DE CARGA */}
      {actaDespachoAsignacion !== null && (
        <ModalActaDespachoCarga
          asignacion={actaDespachoAsignacion}
          abierto={actaDespachoAsignacion !== null}
          onCerrar={() => setActaDespachoAsignacion(null)}
          usuario={usuario}
        />
      )}

      {/* MODAL ENTREGA Y NOTA DE VENTA */}
      {modalEntregaAbierto && (
        <Dialog open={modalEntregaAbierto} onOpenChange={setModalEntregaAbierto}>
          <DialogContent className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-3 sm:p-5">
            <EntregaChoferMovil
              usuario={usuario}
              choferPreseleccionado={choferAccionRapida?.idChofer}
              asignacionPreseleccionada={choferAccionRapida?.asignacion}
              enModal={true}
              alCompletar={() => {
                setModalEntregaAbierto(false);
                cargarAsignaciones(true);
              }}
              onCerrar={() => setModalEntregaAbierto(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL EDITOR DINÁMICO DE PARADAS 1..N */}
      <EditorParadasDinamicoModal
        abierto={modalEditorParadas}
        onOpenChange={setModalEditorParadas}
        asignacion={asignacionParaEditarParadas}
        todosPuntosVenta={todosPV}
        sucursal={sucursal}
        alGuardar={() => {
          cargarAsignaciones(true);
        }}
      />

      {/* MODAL REASIGNAR PARADAS PENDIENTES */}
      <ModalReasignarParadas
        abierto={modalReasignarParadas}
        onOpenChange={setModalReasignarParadas}
        asignacion={asignacionParaReasignar}
        repartidores={repartidores}
        alCompletar={() => {
          cargarAsignaciones(true);
        }}
      />

      {/* MODAL BANDEJA SOLICITUD DE CARGA DE CAMIÓN */}
      <PanelErrorBoundary titulo="Bandeja Solicitud Carga" onClose={() => { setModalSolicitudCarga(false); cerrarModalActivo(); }}>
        <BandejaSolicitudCargaModal
          abierto={modalSolicitudCarga}
          onOpenChange={(abierto) => {
            setModalSolicitudCarga(abierto);
            if (!abierto) cerrarModalActivo();
          }}
          asignacion={asignacionParaCarga}
          alAprobar={() => {
            cargarAsignaciones(true);
          }}
          alResolver={() => {
            cargarAsignaciones(true);
          }}
        />
      </PanelErrorBoundary>

      {/* MODAL CENTRALIZADO: GESTIÓN Y DETALLE DEL CHOFER */}
      {modalExpedienteChofer && (
        <PanelErrorBoundary titulo="Detalle Chofer" onClose={() => { setModalExpedienteChofer(false); cerrarModalActivo(); }}>
          <ExpedienteChoferModal
            abierto={modalExpedienteChofer}
            onOpenChange={(abierto) => {
              setModalExpedienteChofer(abierto);
              if (!abierto) cerrarModalActivo();
            }}
            chofer={choferParaExpediente}
            asignacion={asignacionParaExpediente}
            fecha={fecha}
            usuario={usuario}
            tabInicial={tabInicialExpediente}
            focoId={focoIdExpediente}
            alActualizar={() => {
              cargarAsignaciones(true);
            }}
            onAbrirEditorParadas={(asig) => {
              setAsignacionParaEditarParadas(asig);
              setModalEditorParadas(true);
            }}
          />
        </PanelErrorBoundary>
      )}
      {/* MODAL REASIGNAR RUTA COMPLETA A OTRO CHOFER */}
      {modalReasignarRuta && (
        <PanelErrorBoundary titulo="Reasignar Ruta" onClose={() => setModalReasignarRuta(false)}>
          <ModalReasignarRuta
            abierto={modalReasignarRuta}
            onOpenChange={setModalReasignarRuta}
            asignacion={asignacionParaReasignarRuta}
            repartidores={repartidores}
            alReasignar={() => {
              recargarAsignacionesSilencioso();
            }}
          />
        </PanelErrorBoundary>
      )}

      {/* MODAL ADVERTENCIA AL REASIGNAR RUTA ACTIVA (EN RUTA) */}
      {modalConfirmarReasignarActiva && asignacionParaReasignarRuta && (
        <Dialog open={modalConfirmarReasignarActiva} onOpenChange={setModalConfirmarReasignarActiva}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Ruta actualmente En Ruta</span>
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2 text-xs text-slate-700 dark:text-slate-300">
              <p>
                La ruta <strong>{asignacionParaReasignarRuta.NombreRuta}</strong> asignada a{" "}
                <strong>{asignacionParaReasignarRuta.NombreRepartidor}</strong> se encuentra <strong>En Ruta</strong>.
              </p>
              <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                Para evitar inconsistencias de inventario o entregas en curso, se recomienda <strong>Cancelar la Ruta</strong> primero o proceder a una reasignación formal registrando el motivo obligatorio.
              </div>
            </div>
            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex-wrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalConfirmarReasignarActiva(false)}
              >
                Volver
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  const asig = asignacionParaReasignarRuta;
                  setModalConfirmarReasignarActiva(false);
                  setAsignacionParaCancelar(asig);
                  setMotivoCancelacion("");
                  setModalCancelarAsignacion(true);
                }}
                className="bg-red-600 hover:bg-red-700 text-white font-semibold gap-1.5 cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Cancelar Ruta</span>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setModalConfirmarReasignarActiva(false);
                  setModalReasignarRuta(true);
                }}
                className="bg-amber-600 hover:bg-amber-700 text-white font-semibold gap-1.5 cursor-pointer"
              >
                <Users className="h-3.5 w-3.5" />
                <span>Continuar a Reasignación</span>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL CANCELAR RUTA DESDE DESPACHOS */}
      {modalCancelarAsignacion && asignacionParaCancelar && (
        <Dialog open={modalCancelarAsignacion} onOpenChange={setModalCancelarAsignacion}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm font-bold text-red-700 dark:text-red-400 flex items-center gap-2">
                <XCircle className="h-4 w-4" />
                <span>Cancelar Ruta de Despacho</span>
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleConfirmarCancelacion} className="space-y-3 py-2 text-xs">
              <div className="p-2.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-900 dark:text-red-200">
                Se cancelará la asignación de <strong>{asignacionParaCancelar.NombreRepartidor}</strong> en{" "}
                <strong>{asignacionParaCancelar.NombreRuta}</strong>.
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Motivo de cancelación *
                </Label>
                <Input
                  value={motivoCancelacion}
                  onChange={(e) => setMotivoCancelacion(e.target.value)}
                  placeholder="Ej: Falla mecánica, reprogramación, cambio de chofer..."
                  required
                  className="mt-1 h-8 text-xs rounded"
                />
              </div>
              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={() => setModalCancelarAsignacion(false)}>
                  Volver
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={cancelandoAsignacion || motivoCancelacion.trim().length < 4}
                  className="bg-red-600 hover:bg-red-700 text-white font-semibold gap-1.5 cursor-pointer"
                >
                  {cancelandoAsignacion ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                  <span>{cancelandoAsignacion ? "Cancelando..." : "Confirmar Cancelación"}</span>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL STOCK CAMIÓN DEL CHOFER */}
      {modalStockCamion && (
        <PanelErrorBoundary titulo="Stock Camión" onClose={() => setModalStockCamion(false)}>
          <ModalStockCamion
            abierto={modalStockCamion}
            onOpenChange={setModalStockCamion}
            idChofer={choferStockData?.idChofer}
            nombreChofer={choferStockData?.nombreChofer}
            asignacion={choferStockData?.asignacion}
          />
        </PanelErrorBoundary>
      )}
    </div>
  );
}