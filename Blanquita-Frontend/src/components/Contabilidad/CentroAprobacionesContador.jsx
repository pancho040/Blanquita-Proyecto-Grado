import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  QrCode,
  Receipt,
  CheckCircle2,
  XCircle,
  Eye,
  Clock,
  Image as ImageIcon,
  ZoomIn,
  RefreshCw,
  Search,
  ShieldCheck,
  FileText,
  AlertCircle,
  Building,
  Loader2,
  DollarSign,
  Truck,
  User,
  Calendar,
  Layers,
  MapPin
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import StatusBadge from "@/components/common/StatusBadge";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import TabPills from "@/components/common/TabPills";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ObtenerAbonosPendientes, ResolverAbonoKevin } from "@/services/Contabilidad/cuentasCobrarService";
import { ListarPendientesGerencia, ResolverAprobacionGerencial } from "@/services/Contabilidad/tesoreriaService";
import { ListarOperacionesPendientesGlobales, ListarHistorialAprobaciones, RevisarOperacionRuta } from "@/services/Logistica/RutaService";

export default function CentroAprobacionesContador({ usuario, tabInicial = "operaciones" }) {
  const {
    sucursal,
    setSucursal,
    sucursales,
    cargando: cargandoSucursal,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  // Pestaña activa: "operaciones" | "cobros_ruta" | "qr" | "entregas" | "reintegros" | "rendiciones" | "cajachica"
  const [tabActiva, setTabActiva] = useState(() => {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      const t = qs.get("tab");
      if (t) return t;
    }
    return tabInicial;
  });
  const [focoId] = useState(() => {
    if (typeof window !== "undefined") {
      return new URLSearchParams(window.location.search).get("foco") || "";
    }
    return "";
  });

  // Estados de datos
  const [cobrosRuta, setCobrosRuta] = useState([]);
  const [entregasIncidencias, setEntregasIncidencias] = useState([]);
  const [rendicionesChoferes, setRendicionesChoferes] = useState([]);
  const [reintegrosStock, setReintegrosStock] = useState([]);
  const [salidasStockCamion, setSalidasStockCamion] = useState([]);
  const [abonosQR, setAbonosQR] = useState([]);
  const [valesCaja, setValesCaja] = useState([]);
  const [historialAprobaciones, setHistorialAprobaciones] = useState([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  // Estados de carga
  const [cargandoRuta, setCargandoRuta] = useState(true);
  const [cargandoQR, setCargandoQR] = useState(true);
  const [cargandoCaja, setCargandoCaja] = useState(true);

  // Filtros de búsqueda
  const [busquedaCobros, setBusquedaCobros] = useState("");
  const [busquedaOperaciones, setBusquedaOperaciones] = useState("");
  const [filtroChoferOp, setFiltroChoferOp] = useState("TODOS");
  const [filtroFechaOp, setFiltroFechaOp] = useState("");
  const [filtroTipoOp, setFiltroTipoOp] = useState("TODOS");
  const [busquedaQR, setBusquedaQR] = useState("");
  const [busquedaHist, setBusquedaHist] = useState("");
  const [filtroEstadoHist, setFiltroEstadoHist] = useState("TODOS");
  const [filtroTipoHist, setFiltroTipoHist] = useState("TODOS");
  const [filtroChoferHist, setFiltroChoferHist] = useState("TODOS");
  const [filtroFechaInicioHist, setFiltroFechaInicioHist] = useState("");
  const [filtroFechaFinHist, setFiltroFechaFinHist] = useState("");
  const [busquedaEntregas, setBusquedaEntregas] = useState("");
  const [busquedaRendiciones, setBusquedaRendiciones] = useState("");
  const [busquedaCaja, setBusquedaCaja] = useState("");

  // Modales
  const [fotoModal, setFotoModal] = useState(null);
  const [procesandoQRId, setProcesandoQRId] = useState(null);

  const [modalCobroOpen, setModalCobroOpen] = useState(false);
  const [cobroSeleccionado, setCobroSeleccionado] = useState(null);
  const [observacionCobro, setObservacionCobro] = useState("");
  const [procesandoCobro, setProcesandoCobro] = useState(false);

  const [modalGerenciaOpen, setModalGerenciaOpen] = useState(false);
  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);
  const [observacionGerencia, setObservacionGerencia] = useState("");
  const [resolviendoCaja, setResolviendoCaja] = useState(false);

  // Timestamp de auto-refresco
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const [textoRelativo, setTextoRelativo] = useState("hace un instante");

  useEffect(() => {
    const timer = setInterval(() => {
      const seg = Math.max(0, Math.floor((new Date() - ultimaActualizacion) / 1000));
      if (seg < 15) {
        setTextoRelativo("hace un instante");
      } else if (seg < 60) {
        setTextoRelativo(`hace ${seg} seg`);
      } else {
        const min = Math.floor(seg / 60);
        setTextoRelativo(`hace ${min} min`);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [ultimaActualizacion]);

  // Carga de Operaciones de Ruta (Cobros, Entregas y Rendiciones)
  const cargarOperacionesRuta = useCallback(async (manual = false) => {
    try {
      if (manual) setCargandoRuta(true);
      const res = await ListarOperacionesPendientesGlobales(sucursal);
      setCobrosRuta(res?.cobros_pendientes || []);
      setEntregasIncidencias(res?.entregas_pendientes || []);
      setRendicionesChoferes(res?.rendiciones_pendientes || []);
      setReintegrosStock(res?.reintegros_pendientes || []);
      setSalidasStockCamion(res?.salidas_stock || []);
      setUltimaActualizacion(new Date());
    } catch (err) {
      if (manual) toast.error("Error al cargar operaciones en ruta: " + err.message);
    } finally {
      setCargandoRuta(false);
    }
  }, [sucursal]);

  const puedeAprobarGerencia = Boolean(usuario?.IsAdmin || usuario?.is_admin || Number(usuario?.IdRol) === 3);
  const tienePermisoPersonalizadoCxC = Boolean(
    usuario?.permisos_personalizados?.personalizado &&
    Array.isArray(usuario?.permisos_personalizados?.modulos) &&
    usuario.permisos_personalizados.modulos.includes("cuentas_cobrar")
  );
  const puedeVerAbonosCxC = Boolean(
    usuario?.IsAdmin || usuario?.is_admin || Number(usuario?.IdRol) === 3 || Number(usuario?.IdRol) === 4 || tienePermisoPersonalizadoCxC
  );

  // Carga de Cobros QR
  const cargarAbonosQR = useCallback(async (manual = false) => {
    if (!puedeVerAbonosCxC) {
      setAbonosQR([]);
      setCargandoQR(false);
      return;
    }
    try {
      if (manual) setCargandoQR(true);
      const res = await ObtenerAbonosPendientes(sucursal);
      setAbonosQR(Array.isArray(res) ? res : res?.items || []);
      setUltimaActualizacion(new Date());
    } catch (err) {
      const msg = String(err?.message || "").toLowerCase();
      if (manual && !msg.includes("403") && !msg.includes("denegado") && !msg.includes("restringido") && !msg.includes("permiso")) {
        toast.error("Error al cargar cobros QR: " + err.message);
      }
    } finally {
      setCargandoQR(false);
    }
  }, [sucursal, puedeVerAbonosCxC]);

  // Carga de Vales de Caja Chica
  const cargarValesCaja = useCallback(async (manual = false) => {
    if (!puedeAprobarGerencia) {
      setValesCaja([]);
      setCargandoCaja(false);
      return;
    }
    try {
      if (manual) setCargandoCaja(true);
      const res = await ListarPendientesGerencia(sucursal);
      setValesCaja(Array.isArray(res) ? res : res?.items || []);
      setUltimaActualizacion(new Date());
    } catch (err) {
      const msg = String(err?.message || "").toLowerCase();
      if (manual && !msg.includes("403") && !msg.includes("denegado") && !msg.includes("restringido") && !msg.includes("permiso")) {
        toast.error("Error al cargar vales de caja chica: " + err.message);
      }
    } finally {
      setCargandoCaja(false);
    }
  }, [sucursal, puedeAprobarGerencia]);

  const cargarHistorial = useCallback(async (manual = false) => {
    try {
      if (manual) setCargandoHistorial(true);
      const res = await ListarHistorialAprobaciones({ sucursal, limit: 200 });
      setHistorialAprobaciones(Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      if (manual) toast.error("Error al cargar historial: " + err.message);
    } finally {
      setCargandoHistorial(false);
    }
  }, [sucursal]);

  useEffect(() => {
    if (tabActiva === "historial") {
      cargarHistorial(true);
    }
  }, [tabActiva, cargarHistorial]);

  const cargarTodo = useCallback(async (manual = false) => {
    await Promise.all([cargarOperacionesRuta(manual), cargarAbonosQR(manual), cargarValesCaja(manual)]);
    if (tabActiva === "historial") {
      await cargarHistorial(manual);
    }
  }, [cargarOperacionesRuta, cargarAbonosQR, cargarValesCaja, cargarHistorial, tabActiva]);

  useEffect(() => {
    cargarTodo(true);
  }, [cargarTodo]);

  // Polling automático cada 45s pausado si pestaña oculta
  useEffect(() => {
    const INTERVALO_MS = 45000;
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      cargarTodo(false);
    }, INTERVALO_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        cargarTodo(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cargarTodo]);

  // Filtrado y paginación para Cobros en Ruta (Efectivo)
  const cobrosFiltrados = useMemo(() => {
    if (!busquedaCobros.trim()) return cobrosRuta;
    const q = busquedaCobros.toLowerCase().trim();
    return (cobrosRuta || []).filter((c) => {
      return (
        (c.cliente && c.cliente.toLowerCase().includes(q)) ||
        (c.chofer && c.chofer.toLowerCase().includes(q)) ||
        (c.numero_referencia && c.numero_referencia.toLowerCase().includes(q)) ||
        (c.observacion && c.observacion.toLowerCase().includes(q)) ||
        (c.monto && String(c.monto).includes(q))
      );
    });
  }, [cobrosRuta, busquedaCobros]);

  const paginacionCobros = usePaginacion(cobrosFiltrados, 10);

  // Filtrado y paginación para Cobros QR
  const abonosFiltrados = useMemo(() => {
    if (!busquedaQR.trim()) return abonosQR;
    const q = busquedaQR.toLowerCase().trim();
    return (abonosQR || []).filter((a) => {
      return (
        (a.ClienteNombre && a.ClienteNombre.toLowerCase().includes(q)) ||
        (a.ChoferNombre && a.ChoferNombre.toLowerCase().includes(q)) ||
        (a.NumeroNotaVenta && a.NumeroNotaVenta.toLowerCase().includes(q)) ||
        (a.NumeroReferencia && a.NumeroReferencia.toLowerCase().includes(q))
      );
    });
  }, [abonosQR, busquedaQR]);

  const paginacionQR = usePaginacion(abonosFiltrados, 10);

  // Filtrado y paginación para Entregas
  const entregasFiltradas = useMemo(() => {
    if (!busquedaEntregas.trim()) return entregasIncidencias;
    const q = busquedaEntregas.toLowerCase().trim();
    return (entregasIncidencias || []).filter((e) => {
      return (
        (e.cliente && e.cliente.toLowerCase().includes(q)) ||
        (e.chofer && e.chofer.toLowerCase().includes(q)) ||
        (e.observacion && e.observacion.toLowerCase().includes(q))
      );
    });
  }, [entregasIncidencias, busquedaEntregas]);

  const paginacionEntregas = usePaginacion(entregasFiltradas, 10);

  // Filtrado y paginación para Rendiciones
  const rendicionesFiltradas = useMemo(() => {
    if (!busquedaRendiciones.trim()) return rendicionesChoferes;
    const q = busquedaRendiciones.toLowerCase().trim();
    return (rendicionesChoferes || []).filter((r) => {
      return (
        (r.chofer && r.chofer.toLowerCase().includes(q)) ||
        (r.ruta_nombre && r.ruta_nombre.toLowerCase().includes(q)) ||
        (r.observacion && r.observacion.toLowerCase().includes(q))
      );
    });
  }, [rendicionesChoferes, busquedaRendiciones]);

  const paginacionRendiciones = usePaginacion(rendicionesFiltradas, 8);

  // Filtrado y paginación para Caja Chica
  const valesFiltrados = useMemo(() => {
    if (!busquedaCaja.trim()) return valesCaja;
    const q = busquedaCaja.toLowerCase().trim();
    return (valesCaja || []).filter((v) => {
      return (
        (v.CodigoSolicitud && v.CodigoSolicitud.toLowerCase().includes(q)) ||
        (v.NombreSolicitante && v.NombreSolicitante.toLowerCase().includes(q)) ||
        (v.DestinoJustificacion && v.DestinoJustificacion.toLowerCase().includes(q)) ||
        (v.DepartamentoSolicitante && v.DepartamentoSolicitante.toLowerCase().includes(q))
      );
    });
  }, [valesCaja, busquedaCaja]);

  const paginacionCaja = usePaginacion(valesFiltrados, 8);

  // Agrupación inteligente 2-en-1: Entrega + Cobro del mismo pedido/parada en una sola tarjeta
  const operacionesUnificadas = useMemo(() => {
    const mapa = new Map();
    (entregasIncidencias || []).forEach((e) => {
      const key = e.id_pedido ? `ped-${e.id_pedido}` : `ent-${e.id_operacion}`;
      mapa.set(key, {
        key,
        id_pedido: e.id_pedido || null,
        cliente: e.cliente || "Cliente Final",
        chofer: e.chofer || "Chofer en ruta",
        ruta_nombre: e.ruta_nombre || `Asignación #${e.id_asignacion || "-"}`,
        fecha_hora: e.fecha_hora,
        entrega: e,
        cobro: null,
      });
    });
    (cobrosRuta || []).forEach((c) => {
      const key = c.id_pedido ? `ped-${c.id_pedido}` : `cob-${c.id_operacion}`;
      const existente = mapa.get(key);
      if (existente && !existente.cobro) {
        existente.cobro = c;
        if (!existente.fecha_hora) existente.fecha_hora = c.fecha_hora;
      } else {
        const altKey = existente ? `${key}-cob-${c.id_operacion}` : key;
        mapa.set(altKey, {
          key: altKey,
          id_pedido: c.id_pedido || null,
          cliente: c.cliente || "Cliente Final",
          chofer: c.chofer || "Chofer en ruta",
          ruta_nombre: c.ruta_nombre || `Asignación #${c.id_asignacion || "-"}`,
          fecha_hora: c.fecha_hora,
          entrega: null,
          cobro: c,
        });
      }
    });
    return Array.from(mapa.values()).map((g) => ({
      ...g,
      tipoGrupo: g.entrega && g.cobro ? "2_EN_1" : g.cobro ? "SOLO_COBRO" : "SOLO_ENTREGA",
    }));
  }, [cobrosRuta, entregasIncidencias]);

  const choferesDisponiblesOp = useMemo(() => {
    const set = new Set();
    operacionesUnificadas.forEach((op) => {
      if (op.chofer) set.add(op.chofer);
    });
    return Array.from(set).sort();
  }, [operacionesUnificadas]);

  const operacionesFiltradas = useMemo(() => {
    const q = busquedaOperaciones.toLowerCase().trim();
    return operacionesUnificadas.filter((op) => {
      if (filtroTipoOp !== "TODOS" && op.tipoGrupo !== filtroTipoOp) return false;
      if (filtroChoferOp !== "TODOS" && op.chofer !== filtroChoferOp) return false;
      if (filtroFechaOp) {
        const fechaOp = op.fecha_hora ? String(op.fecha_hora).slice(0, 10) : "";
        if (fechaOp !== filtroFechaOp) return false;
      }
      if (q) {
        const matchTexto =
          (op.cliente && op.cliente.toLowerCase().includes(q)) ||
          (op.chofer && op.chofer.toLowerCase().includes(q)) ||
          (op.ruta_nombre && op.ruta_nombre.toLowerCase().includes(q)) ||
          (op.cobro?.numero_referencia && op.cobro.numero_referencia.toLowerCase().includes(q)) ||
          (op.entrega?.observacion && op.entrega.observacion.toLowerCase().includes(q));
        if (!matchTexto) return false;
      }
      return true;
    });
  }, [operacionesUnificadas, busquedaOperaciones, filtroChoferOp, filtroFechaOp, filtroTipoOp]);

  const paginacionOperaciones = usePaginacion(operacionesFiltradas, 10);

  const choferesDisponiblesHist = useMemo(() => {
    const set = new Set();
    (historialAprobaciones || []).forEach((it) => {
      if (it.chofer && it.chofer.trim()) set.add(it.chofer.trim());
    });
    return Array.from(set).sort();
  }, [historialAprobaciones]);

  const historialFiltrado = useMemo(() => {
    const q = busquedaHist.toLowerCase().trim();
    return (historialAprobaciones || []).filter((it) => {
      if (filtroEstadoHist !== "TODOS" && String(it.estado_revision_web || "").toUpperCase() !== filtroEstadoHist) return false;
      if (filtroTipoHist !== "TODOS" && String(it.tipo_operacion || "").toUpperCase() !== filtroTipoHist) return false;
      if (filtroChoferHist !== "TODOS" && String(it.chofer || "").trim() !== filtroChoferHist) return false;
      const fechaItem = String(it.fecha_revision || it.fecha_hora || "").slice(0, 10);
      if (filtroFechaInicioHist && fechaItem < filtroFechaInicioHist) return false;
      if (filtroFechaFinHist && fechaItem > filtroFechaFinHist) return false;
      if (q) {
        const match =
          (it.cliente && it.cliente.toLowerCase().includes(q)) ||
          (it.chofer && it.chofer.toLowerCase().includes(q)) ||
          (it.ruta_nombre && it.ruta_nombre.toLowerCase().includes(q)) ||
          (it.revisado_por && it.revisado_por.toLowerCase().includes(q)) ||
          (it.numero_referencia && it.numero_referencia.toLowerCase().includes(q)) ||
          (it.observacion_revision && it.observacion_revision.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [historialAprobaciones, busquedaHist, filtroEstadoHist, filtroTipoHist, filtroChoferHist, filtroFechaInicioHist, filtroFechaFinHist]);

  const paginacionHistorial = usePaginacion(historialFiltrado, 12);

  const handleResolverOperacionUnificada = async (grupo, aprobado) => {
    try {
      setProcesandoCobro(true);
      const estado = aprobado ? "APROBADO" : "RECHAZADO";
      const obs = aprobado
        ? `Verificado y aprobado conforme por ${usuario?.NombreCompleto || "Contabilidad"}`
        : "Observado/Rechazado por Contabilidad";
      const tareas = [];
      if (grupo.cobro) {
        tareas.push(RevisarOperacionRuta(grupo.cobro.id_operacion, estado, obs, "cobro"));
      }
      if (grupo.entrega) {
        tareas.push(RevisarOperacionRuta(grupo.entrega.id_operacion, estado, obs, "entrega"));
      }
      await Promise.all(tareas);
      toast.success(
        aprobado
          ? "¡Operación aprobada con éxito!"
          : "Operación marcada como rechazada"
      );
      await cargarOperacionesRuta();
    } catch (err) {
      toast.error("Error al procesar operación: " + err.message);
    } finally {
      setProcesandoCobro(false);
    }
  };

  // Métricas Totales
  const totalMontoCobrosRuta = useMemo(() => {
    return (cobrosRuta || []).reduce((acc, c) => acc + (parseFloat(c.monto) || 0), 0);
  }, [cobrosRuta]);

  const totalMontoQR = useMemo(() => {
    return (abonosQR || []).reduce((acc, a) => acc + (parseFloat(a.MontoAbonado) || 0), 0);
  }, [abonosQR]);

  const totalMontoCaja = useMemo(() => {
    return (valesCaja || []).reduce((acc, v) => acc + (parseFloat(v.MontoGastoReal || v.MontoSolicitado) || 0), 0);
  }, [valesCaja]);

  const totalOperacionesCola = cobrosRuta.length + abonosQR.length + entregasIncidencias.length + rendicionesChoferes.length + valesCaja.length;

  // Resolución de Cobro en Ruta (Marcos Condori u otros choferes)
  const handleResolverCobroRuta = async (idCobro, aprobado) => {
    try {
      setProcesandoCobro(true);
      const estado = aprobado ? "APROBADO" : "RECHAZADO";
      const obs = observacionCobro || (aprobado ? "Cobro en ruta verificado y aprobado conforme" : "Cobro rechazado por inconsistencia");
      await RevisarOperacionRuta(idCobro, estado, obs, "cobro");
      toast.success(aprobado ? "¡Cobro en ruta aprobado con éxito!" : "Cobro en ruta marcado como rechazado");
      setModalCobroOpen(false);
      setCobroSeleccionado(null);
      setObservacionCobro("");
      await cargarOperacionesRuta();
    } catch (err) {
      toast.error("Error al procesar cobro en ruta: " + err.message);
    } finally {
      setProcesandoCobro(false);
    }
  };

  // Resolución de Abono QR
  const handleResolverQR = async (idAbono, aprobado) => {
    try {
      setProcesandoQRId(idAbono);
      await ResolverAbonoKevin(idAbono, {
        aprobado,
        observacion: aprobado ? "Verificado y conciliado por Contabilidad" : "Comprobante rechazado por Contabilidad"
      });
      toast.success(aprobado ? "¡Abono QR aprobado y saldo actualizado!" : "Abono QR rechazado");
      await cargarAbonosQR();
    } catch (err) {
      toast.error("Error al procesar cobro QR: " + err.message);
    } finally {
      setProcesandoQRId(null);
    }
  };

  // Resolución de Caja Chica
  const handleResolverCaja = async (aprobado) => {
    if (!solicitudSeleccionada) return;
    try {
      setResolviendoCaja(true);
      const idSol = solicitudSeleccionada.IdSolicitudCajaChica || solicitudSeleccionada.id;
      await ResolverAprobacionGerencial(idSol, {
        Aprobado: aprobado,
        Observaciones: observacionGerencia || (aprobado ? "Aprobado por Contabilidad / Gerencia" : "Rechazado")
      });
      toast.success(
        aprobado
          ? "¡Vale de Caja Chica APROBADO! Egreso contable generado en caja."
          : "Vale de Caja Chica RECHAZADO."
      );
      setModalGerenciaOpen(false);
      setObservacionGerencia("");
      setSolicitudSeleccionada(null);
      await cargarValesCaja();
    } catch (err) {
      toast.error(err.message || "Error al resolver rendición de caja chica");
    } finally {
      setResolviendoCaja(false);
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Encabezado Principal */}
      <PageHeader
        title="Centro de Aprobaciones Unificadas"
        subtitle="Verificación y autorización centralizada de cobros en ruta, abonos QR, entregas con incidencia, rendiciones de choferes y vales de caja chica."
        icon={ShieldCheck}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursales}
            cargando={cargandoSucursal}
            permiteTodas={true}
          />
        }
      >
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => cargarTodo(true)}
            disabled={cargandoRuta || cargandoQR || cargandoCaja}
            className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800"
            title="Actualizar listados de aprobaciones"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-600 dark:text-slate-400 ${cargandoRuta || cargandoQR || cargandoCaja ? "animate-spin" : ""}`} />
            <span>Actualizar</span>
          </Button>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono hidden sm:inline" title="Última verificación">
            ({textoRelativo})
          </span>
        </div>
      </PageHeader>

      {/* Tarjetas de Métricas Generales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
        {/* Métrica Cobros en Ruta */}
        <div
          onClick={() => setTabActiva("cobros_ruta")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "cobros_ruta"
              ? "bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#BBF7D0] dark:border-emerald-800 shadow-xs"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-[#15803D] dark:text-emerald-400" />
              Cobros Efectivo Ruta
            </span>
            <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
              cobrosRuta.length > 0 ? "bg-[#15803D] text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}>
              {cobrosRuta.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoCobrosRuta.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">Pendientes de confirmación contable</span>
        </div>

        {/* Métrica Cobros QR */}
        <div
          onClick={() => setTabActiva("qr")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "qr"
              ? "bg-[#F0F9FF] dark:bg-sky-950/40 border-[#BAE6FD] dark:border-sky-800 shadow-xs"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-[#0369A1] dark:text-sky-400" />
              Cobros QR & Transf.
            </span>
            <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
              abonosQR.length > 0 ? "bg-[#0369A1] text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}>
              {abonosQR.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoQR.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">Por conciliar con extracto bancario</span>
        </div>

        {/* Métrica Rendiciones Choferes */}
        <div
          onClick={() => setTabActiva("rendiciones")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "rendiciones"
              ? "bg-[#FAF5FF] dark:bg-purple-950/40 border-[#E9D5FF] dark:border-purple-800 shadow-xs"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Truck className="w-3.5 h-3.5 text-[#7E22CE] dark:text-purple-400" />
              Rendiciones Chofer
            </span>
            <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
              rendicionesChoferes.length > 0 ? "bg-[#7E22CE] text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}>
              {rendicionesChoferes.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {rendicionesChoferes.length} Rutas
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">Cierres de ruta por consolidar</span>
        </div>

        {/* Métrica Vales Caja Chica */}
        <div
          onClick={() => setTabActiva("cajachica")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "cajachica"
              ? "bg-[#FEFCE8] dark:bg-amber-950/40 border-[#FEF08A] dark:border-amber-800 shadow-xs"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#B45309] dark:text-amber-400" />
              Vales Caja Chica
            </span>
            <span className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
              valesCaja.length > 0 ? "bg-[#B45309] text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
            }`}>
              {valesCaja.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoCaja.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">Rendiciones listas para firma</span>
        </div>
      </div>

      {/* Barra de Pestañas Unificadas */}
      <TabPills
        tabs={[
          {
            id: "operaciones",
            label: "Operaciones en Ruta",
            icono: ShieldCheck,
            count: operacionesUnificadas.length,
          },
          {
            id: "cobros_ruta",
            label: "Cobros en Efectivo (Ruta)",
            icono: DollarSign,
            count: cobrosRuta.length,
          },
          {
            id: "qr",
            label: "Cobros QR & Transferencias",
            icono: QrCode,
            count: abonosQR.length,
          },
          {
            id: "entregas",
            label: "Entregas de Producto",
            icono: AlertCircle,
            count: entregasIncidencias.length,
          },
          {
            id: "reintegros",
            label: "Reintegro de Stock",
            icono: Layers,
            count: reintegrosStock.length,
          },
          {
            id: "rendiciones",
            label: "Rendiciones / Cierres",
            icono: Truck,
            count: rendicionesChoferes.length,
          },
          {
            id: "cajachica",
            label: "Caja Chica",
            icono: Receipt,
            count: valesCaja.length,
          },
          {
            id: "historial",
            label: "Historial",
            icono: Clock,
            count: historialAprobaciones.length || undefined,
          },
        ]}
        tabActiva={tabActiva}
        alCambiarTab={setTabActiva}
      />

      {/* ========================================================================= */}
      {/* SECCIÓN HISTORIAL DE APROBACIONES CON FILTROS                             */}
      {/* ========================================================================= */}
      {tabActiva === "historial" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por cliente, chofer, revisor o referencia..."
                value={busquedaHist}
                onChange={(e) => setBusquedaHist(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroEstadoHist}
              onChange={(e) => setFiltroEstadoHist(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            >
              <option value="TODOS">Todos los estados</option>
              <option value="APROBADO">Aprobados</option>
              <option value="RECHAZADO">Rechazados</option>
              <option value="OBSERVADO">Observados</option>
            </select>
            <select
              value={filtroTipoHist}
              onChange={(e) => setFiltroTipoHist(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            >
              <option value="TODOS">Todos los tipos</option>
              <option value="COBRO">Cobros en Ruta</option>
              <option value="ENTREGA">Entregas</option>
              <option value="RENDICION">Rendiciones / Cierres</option>
            </select>
            <select
              value={filtroChoferHist}
              onChange={(e) => setFiltroChoferHist(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            >
              <option value="TODOS">Todos los conductores</option>
              {choferesDisponiblesHist.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>Desde:</span>
              <input
                type="date"
                value={filtroFechaInicioHist}
                onChange={(e) => setFiltroFechaInicioHist(e.target.value)}
                className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
              />
              <span>Hasta:</span>
              <input
                type="date"
                value={filtroFechaFinHist}
                onChange={(e) => setFiltroFechaFinHist(e.target.value)}
                className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
              />
            </div>
            {(busquedaHist || filtroEstadoHist !== "TODOS" || filtroTipoHist !== "TODOS" || filtroChoferHist !== "TODOS" || filtroFechaInicioHist || filtroFechaFinHist) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBusquedaHist("");
                  setFiltroEstadoHist("TODOS");
                  setFiltroTipoHist("TODOS");
                  setFiltroChoferHist("TODOS");
                  setFiltroFechaInicioHist("");
                  setFiltroFechaFinHist("");
                }}
                className="h-8 text-xs"
              >
                Limpiar filtros
              </Button>
            )}
          </div>

          {cargandoHistorial ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              Cargando historial de aprobaciones...
            </div>
          ) : historialFiltrado.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <Clock className="w-10 h-10 text-slate-400 mx-auto mb-2 opacity-70" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay registros históricos con estos filtros
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionHistorial.itemsPaginados.map((it, idx) => {
                const est = String(it.estado_revision_web || "APROBADO").toUpperCase();
                return (
                  <div
                    key={`hist-${it.tipo_operacion}-${it.id_operacion}-${idx}`}
                    className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                          {it.cliente || "Operación en Ruta"}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                          {it.tipo_operacion} {it.metodo_pago ? `· ${it.metodo_pago}` : ""}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                            est === "APROBADO" || est === "APROBADA"
                              ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-[#15803D] dark:text-emerald-300"
                              : est === "RECHAZADO" || est === "RECHAZADA"
                              ? "bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                              : "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300"
                          }`}
                        >
                          {est}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chofer: <strong className="text-slate-800 dark:text-slate-200">{it.chofer || "N/D"}</strong>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Ruta: <span className="text-slate-700 dark:text-slate-300">{it.ruta_nombre || "-"}</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Revisado:{" "}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {(it.fecha_revision || it.fecha_hora) ? new Date(it.fecha_revision || it.fecha_hora).toLocaleDateString("es-BO") : "-"}
                        </span>
                        {it.revisado_por?.trim() ? ` por ${it.revisado_por.trim()}` : ""}
                      </p>
                      {(it.observacion_revision || it.observacion || it.numero_referencia) && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {it.numero_referencia ? `Ref: ${it.numero_referencia} • ` : ""}
                          {it.observacion_revision || it.observacion || ""}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium block">Monto</span>
                        <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                          Bs. {Number(it.monto || 0).toFixed(2)}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCobroSeleccionado(it);
                          setObservacionCobro(it.observacion_revision || "");
                          setModalCobroOpen(true);
                        }}
                        className="h-8 gap-1 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#1C96C5]" /> Detalle
                      </Button>
                    </div>
                  </div>
                );
              })}
              <PaginacionTabla {...paginacionHistorial} />
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 0: BANDEJA UNIFICADA 2-EN-1 (ENTREGA + COBRO EN UN SOLO PASO)     */}
      {/* ========================================================================= */}
      {tabActiva === "operaciones" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por cliente, chofer, ruta o referencia..."
                value={busquedaOperaciones}
                onChange={(e) => setBusquedaOperaciones(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroChoferOp}
              onChange={(e) => setFiltroChoferOp(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            >
              <option value="TODOS">Todos los conductores</option>
              {choferesDisponiblesOp.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <select
              value={filtroTipoOp}
              onChange={(e) => setFiltroTipoOp(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            >
              <option value="TODOS">Todos los tipos</option>
              <option value="2_EN_1">Entrega y Cobro</option>
              <option value="SOLO_COBRO">Solo Cobro</option>
              <option value="SOLO_ENTREGA">Solo Entrega</option>
            </select>
            <input
              type="date"
              value={filtroFechaOp}
              onChange={(e) => setFiltroFechaOp(e.target.value)}
              className="h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs"
            />
            {filtroFechaOp && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFiltroFechaOp("")}
                className="h-8 text-xs"
              >
                Todas las fechas
              </Button>
            )}
          </div>

          {cargandoRuta ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              Cargando operaciones en ruta...
            </div>
          ) : operacionesFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay operaciones pendientes con estos filtros
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Las entregas y cobros registrados por los choferes aparecerán aquí unificados.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionOperaciones.itemsPaginados.map((op) => {
                const esFoco =
                  focoId &&
                  (String(op.cobro?.id_operacion) === String(focoId) ||
                    String(op.entrega?.id_operacion) === String(focoId) ||
                    String(op.id_pedido) === String(focoId));
                return (
                  <div
                    key={op.key}
                    className={`bg-white dark:bg-slate-900 p-3.5 rounded border transition-colors flex flex-col md:flex-row items-start md:items-center justify-between gap-3 ${
                      esFoco
                        ? "border-[#1C96C5] ring-2 ring-[#1C96C5]/40"
                        : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                          {op.cliente}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${
                            op.tipoGrupo === "2_EN_1"
                              ? "bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-[#0369A1] dark:text-sky-300"
                              : op.tipoGrupo === "SOLO_COBRO"
                              ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-[#15803D] dark:text-emerald-300"
                              : "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300"
                          }`}
                        >
                          {op.tipoGrupo === "2_EN_1"
                            ? "Entrega y Cobro"
                            : op.tipoGrupo === "SOLO_COBRO"
                            ? `Cobro · ${op.cobro?.metodo_pago || "Efectivo"}`
                            : "Entrega de Producto"}
                        </span>
                        {op.cobro && op.entrega && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-[#15803D] dark:text-emerald-300">
                            {op.cobro.metodo_pago || "Efectivo"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chofer: <strong className="text-slate-800 dark:text-slate-200">{op.chofer}</strong>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Ruta: <span className="text-slate-700 dark:text-slate-300">{op.ruta_nombre}</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Fecha:{" "}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {op.fecha_hora ? new Date(op.fecha_hora).toLocaleDateString("es-BO") : "Hoy"}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {op.cobro ? `Cobro Ref: ${op.cobro.numero_referencia || "S/Ref"}` : ""}
                        {op.cobro && op.entrega ? " • " : ""}
                        {op.entrega ? `Entrega: Bs. ${Number(op.entrega.monto || 0).toFixed(2)}` : ""}
                        {(op.cobro?.observacion || op.entrega?.observacion)
                          ? ` • Obs: ${op.cobro?.observacion || op.entrega?.observacion}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium tracking-wide block">
                          {op.cobro ? "Monto Cobrado" : "Monto Entrega"}
                        </span>
                        <p className="text-base font-bold text-[#15803D] dark:text-emerald-400 font-mono tabular-nums">
                          Bs. {Number(op.cobro?.monto ?? op.entrega?.monto ?? 0).toFixed(2)}
                        </p>
                      </div>

                      <div className="flex gap-1.5">
                        {(op.cobro || op.entrega) && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setCobroSeleccionado(op.cobro || op.entrega);
                              setObservacionCobro(`Verificado y aprobado conforme por ${usuario?.NombreCompleto || "Contabilidad"}`);
                              setModalCobroOpen(true);
                            }}
                            className="h-8 gap-1 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#1C96C5]" /> Detalle
                          </Button>
                        )}
                        <Button
                          size="sm"
                          disabled={procesandoCobro}
                          onClick={() => handleResolverOperacionUnificada(op, true)}
                          className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {op.tipoGrupo === "2_EN_1" ? "Aprobar Todo" : "Aprobar"}
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={procesandoCobro}
                          onClick={() => handleResolverOperacionUnificada(op, false)}
                          className="h-8 bg-[#B91C1C] hover:bg-red-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Rechazar
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
              <PaginacionTabla {...paginacionOperaciones} />
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 1: BANDEJA DE COBROS EN EFECTIVO EN RUTA (MARCOS CONDORI Y OTROS) */}
      {/* ========================================================================= */}
      {tabActiva === "cobros_ruta" && (
        <div className="space-y-3">
          {/* Barra de Filtro y Búsqueda */}
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por cliente, chofer o referencia..."
                value={busquedaCobros}
                onChange={(e) => setBusquedaCobros(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
              <span>
                Mostrando <strong>{paginacionCobros.itemsPaginados.length}</strong> de <strong>{cobrosFiltrados.length}</strong> cobros
              </span>
            </div>
          </div>

          {cargandoRuta ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              Cargando cobros en efectivo en ruta...
            </div>
          ) : cobrosFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {busquedaCobros.trim() ? "No se encontraron cobros coincidentes" : "No hay cobros en efectivo pendientes de aprobación"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Todos los cobros reportados por choferes han sido revisados.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-2.5">
                {paginacionCobros.itemsPaginados.map((cobro) => (
                  <div
                    key={`cobro-${cobro.id_operacion}`}
                    className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">{cobro.cliente}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]">
                          {cobro.metodo_pago || "Efectivo"}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FEF08A] text-[#854D0E]">
                          {cobro.estado_revision_web || "PENDIENTE"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chofer: <strong className="text-slate-800 dark:text-slate-200">{cobro.chofer || "Chofer en ruta"}</strong>
                        <span className="mx-1.5 text-slate-300">|</span>
                        Ruta: <span className="text-slate-700 dark:text-slate-300">{cobro.ruta_nombre || `Asignación #${cobro.id_asignacion}`}</span>
                        <span className="mx-1.5 text-slate-300">|</span>
                        Fecha: <span className="font-mono text-slate-700 dark:text-slate-300">{new Date(cobro.fecha_hora).toLocaleDateString("es-BO")}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        Ref: {cobro.numero_referencia || "S/Ref"} • Obs: {cobro.observacion || "Sin observaciones"}
                      </p>
                    </div>

                    <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium tracking-wide block">Monto Cobrado</span>
                        <p className="text-base font-bold text-[#15803D] font-mono tabular-nums">
                          Bs. {Number(cobro.monto).toFixed(2)}
                        </p>
                      </div>

                      <div className="flex gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCobroSeleccionado(cobro);
                            setObservacionCobro(`Verificado y aprobado conforme por ${usuario?.NombreCompleto || "Contador"}`);
                            setModalCobroOpen(true);
                          }}
                          className="h-8 gap-1 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-3.5 h-3.5 text-[#1C96C5]" /> Ver Detalle
                        </Button>
                        <Button
                          size="sm"
                          disabled={procesandoCobro}
                          onClick={() => handleResolverCobroRuta(cobro.id_operacion, true)}
                          className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={procesandoCobro}
                          onClick={() => handleResolverCobroRuta(cobro.id_operacion, false)}
                          className="h-8 bg-[#B91C1C] hover:bg-red-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Rechazar
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Paginación Cobros */}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionCobros} opcionesPageSize={[5, 10, 15, 25]} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 2: BANDEJA DE COBROS QR */}
      {/* ========================================================================= */}
      {tabActiva === "qr" && (
        <div className="space-y-3">
          {/* Barra de Filtro y Búsqueda */}
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por cliente, chofer o N° nota..."
                value={busquedaQR}
                onChange={(e) => setBusquedaQR(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
              <span>
                Mostrando <strong>{paginacionQR.itemsPaginados.length}</strong> de <strong>{abonosFiltrados.length}</strong> cobros
              </span>
            </div>
          </div>

          {cargandoQR ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              Cargando cobranzas pendientes...
            </div>
          ) : abonosFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {busquedaQR.trim() ? "No se encontraron cobros que coincidan con la búsqueda" : "No hay cobros QR pendientes de validación"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {busquedaQR.trim() ? "Intente con otro término o limpie el buscador." : "Todos los abonos en calle se encuentran conciliados."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="space-y-2.5">
                {paginacionQR.itemsPaginados.map((abono) => (
                  <div
                    key={abono.IdAbonoCuentaCobrar}
                    className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">{abono.ClienteNombre}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]">
                          {abono.NumeroNotaVenta || `Cuenta #${abono.IdCuentaCobrar}`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chofer: <span className="font-medium text-slate-800 dark:text-slate-200">{abono.ChoferNombre || "Repartidor Asignado"}</span>
                        <span className="mx-1.5 text-slate-300">|</span>
                        Ref: <span className="font-mono text-slate-700 dark:text-slate-300">{abono.NumeroReferencia || "S/Ref"}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Saldo deudor actual: <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">Bs. {Number(abono.SaldoPendiente || 0).toFixed(2)}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium tracking-wide block">Monto Cobrado</span>
                        <p className="text-base font-bold text-[#15803D] font-mono tabular-nums">
                          Bs. {Number(abono.MontoAbonado).toFixed(2)}
                        </p>
                      </div>

                      {abono.UrlComprobante ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setFotoModal(abono.UrlComprobante)}
                          className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                        >
                          <ZoomIn className="w-3.5 h-3.5 text-[#1C96C5]" /> Ver Comprobante
                        </Button>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          Sin Foto
                        </span>
                      )}

                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          disabled={procesandoQRId === abono.IdAbonoCuentaCobrar}
                          onClick={() => handleResolverQR(abono.IdAbonoCuentaCobrar, true)}
                          className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={procesandoQRId === abono.IdAbonoCuentaCobrar}
                          onClick={() => handleResolverQR(abono.IdAbonoCuentaCobrar, false)}
                          className="h-8 bg-[#B91C1C] hover:bg-red-800 text-white text-xs gap-1 rounded font-medium border-0"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Rechazar
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Paginación QR */}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionQR} opcionesPageSize={[5, 10, 15, 25]} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 3: ENTREGAS CON INCIDENCIAS */}
      {/* ========================================================================= */}
      {tabActiva === "entregas" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por cliente, chofer u observación..."
                value={busquedaEntregas}
                onChange={(e) => setBusquedaEntregas(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
              <span>
                Mostrando <strong>{paginacionEntregas.itemsPaginados.length}</strong> de <strong>{entregasFiltradas.length}</strong> entregas
              </span>
            </div>
          </div>

          {entregasFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay entregas con incidencias pendientes de revisión
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionEntregas.itemsPaginados.map((ent) => (
                <div
                  key={`ent-${ent.id_operacion}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">{ent.cliente}</span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FEF08A] text-[#854D0E]">
                        {ent.estado_revision_web}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Chofer: <strong>{ent.chofer}</strong> | Ruta: {ent.ruta_nombre} | Pedido #{ent.id_pedido}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      Obs: {ent.observacion || "Entrega en ruta"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase block">Importe Pedido</span>
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
                        Bs. {Number(ent.monto).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => RevisarOperacionRuta(ent.id_operacion, "APROBADO", "Aprobado por Contador", "entrega").then(() => cargarOperacionesRuta())}
                      className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs rounded"
                    >
                      Aprobar
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 4: RENDICIONES DE CHOFERES */}
      {/* ========================================================================= */}
      {tabActiva === "rendiciones" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por chofer o ruta..."
                value={busquedaRendiciones}
                onChange={(e) => setBusquedaRendiciones(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
              <span>
                Mostrando <strong>{paginacionRendiciones.itemsPaginados.length}</strong> de <strong>{rendicionesFiltradas.length}</strong> rendiciones
              </span>
            </div>
          </div>

          {rendicionesFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay rendiciones de choferes pendientes de consolidación
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionRendiciones.itemsPaginados.map((rend) => (
                <div
                  key={`rend-${rend.id_operacion}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">{rend.chofer}</span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200">
                        {rend.ruta_nombre || `Asignación #${rend.id_asignacion}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Fecha: {new Date(rend.fecha_hora).toLocaleDateString("es-BO")} | Efectivo Entregado: <strong className="font-mono">Bs. {Number(rend.monto).toFixed(2)}</strong>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      Diferencia: Bs. {Number(rend.diferencia || 0).toFixed(2)} • Obs: {rend.observacion || "Sin observaciones"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => RevisarOperacionRuta(rend.id_operacion, "APROBADO", "Consolidado por Contabilidad", "rendicion").then(() => cargarOperacionesRuta())}
                      className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs rounded"
                    >
                      Consolidar Rendición
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN 5: BANDEJA DE CAJA CHICA */}
      {/* ========================================================================= */}
      {tabActiva === "cajachica" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar por vale, solicitante o justificación..."
                value={busquedaCaja}
                onChange={(e) => setBusquedaCaja(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
              <span>
                Mostrando <strong>{paginacionCaja.itemsPaginados.length}</strong> de <strong>{valesFiltrados.length}</strong> vales
              </span>
            </div>
          </div>

          {cargandoCaja ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
              Cargando vales de caja chica pendientes...
            </div>
          ) : valesFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {busquedaCaja.trim() ? "No se encontraron vales que coincidan con la búsqueda" : "No hay vales de caja chica pendientes de aprobación"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {busquedaCaja.trim() ? "Intente con otro término o limpie el buscador." : "Todas las rendiciones de fondos han sido autorizadas."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {paginacionCaja.itemsPaginados.map((sol, idx) => (
                  <div
                    key={`caja-${sol.IdSolicitudCajaChica || idx}`}
                    className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3 hover:border-slate-300 transition-colors flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100 block">
                            {sol.CodigoSolicitud || `VALE-${sol.IdSolicitudCajaChica}`}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                            {sol.NombreSolicitante} • {sol.DepartamentoSolicitante || "Contabilidad"}
                          </span>
                        </div>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold border bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]">
                          Rendido / Pendiente
                        </span>
                      </div>

                      <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded text-xs">
                        <strong className="text-slate-600 dark:text-slate-400 block text-[10px] uppercase">Justificación:</strong>
                        <p className="text-slate-800 dark:text-slate-200 line-clamp-2 mt-0.5">{sol.DestinoJustificacion}</p>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center text-xs pt-1">
                        <div className="p-1.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800">
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 block uppercase">Entregado</span>
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            Bs. {Number(sol.MontoEntregado || 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="p-1.5 bg-sky-50 dark:bg-sky-950/70 rounded border border-sky-100">
                          <span className="text-[10px] text-sky-700 block uppercase">Gasto Real</span>
                          <span className="font-mono font-bold text-[#0369A1]">
                            Bs. {Number(sol.MontoGastoReal || 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="p-1.5 bg-emerald-50 dark:bg-emerald-950/70 rounded border border-emerald-100">
                          <span className="text-[10px] text-emerald-700 block uppercase">Reintegro</span>
                          <span className="font-mono font-bold text-[#15803D]">
                            Bs. {Number(sol.MontoReintegro || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {sol.UrlComprobante && (
                        <div className="pt-1">
                          <a
                            href={sol.UrlComprobante}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-[#0369A1] hover:underline font-semibold bg-sky-50/60 dark:bg-sky-950/70 p-1.5 rounded border border-sky-200 w-full justify-center"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            <span>Ver Comprobante Digital</span>
                          </a>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          setSolicitudSeleccionada(sol);
                          setObservacionGerencia("Aprobado y verificado conforme por Contabilidad");
                          setModalGerenciaOpen(true);
                        }}
                        className="w-full bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium h-8 rounded border-0 flex items-center justify-center gap-1.5"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Revisar y Autorizar</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionCaja} opcionesPageSize={[6, 8, 12, 20]} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN REINTEGROS DE STOCK (FALTANTE / SOBRANTE SIN DESCUENTO AUTOMÁTICO) */}
      {/* ========================================================================= */}
      {tabActiva === "reintegros" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          {reintegrosStock.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay diferencias o reintegros de stock pendientes de revisión.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 font-semibold uppercase">
                  <tr>
                    <th className="px-3 py-2">Chofer / Ruta</th>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2 text-right">Cobrado (Bs)</th>
                    <th className="px-3 py-2 text-right">Diferencia / Faltante</th>
                    <th className="px-3 py-2">Estado</th>
                    <th className="px-3 py-2">Observación</th>
                    <th className="px-3 py-2 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {reintegrosStock.map((r) => (
                    <tr key={r.id_operacion} className="hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{r.chofer || "Chofer"}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{r.ruta_nombre || "Ruta"}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">{r.fecha_hora || "—"}</td>
                      <td className="px-3 py-2 text-right font-mono">Bs. {Number(r.monto_cobrado || 0).toFixed(2)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-amber-700">
                        Bs. {Number(r.diferencia || 0).toFixed(2)}
                      </td>
                      <td className="px-3 py-2"><StatusBadge status={r.estado_revision_web || "PENDIENTE"} /></td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{r.observacion || "Registro de cierre"}</td>
                      <td className="px-3 py-2 text-right space-x-1.5">
                        <Button
                          size="sm"
                          onClick={async () => {
                            await RevisarOperacionRuta(r.id_operacion, "APROBADO", "Reintegro / diferencia verificada por Contabilidad", "reintegro");
                            toast.success("Reintegro aprobado y auditado");
                            await cargarOperacionesRuta();
                          }}
                          className="h-7 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                        >
                          Aprobar
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await RevisarOperacionRuta(r.id_operacion, "OBSERVADO", "Observado por diferencia en reintegro", "reintegro");
                            toast.warning("Reintegro marcado como observado");
                            await cargarOperacionesRuta();
                          }}
                          className="h-7 px-2 text-xs text-amber-800 border-amber-300"
                        >
                          Observar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECCIÓN SALIDAS DE STOCK A CAMIÓN (SOLO LECTURA DESDE LOGÍSTICA)          */}
      {/* ========================================================================= */}
      {tabActiva === "salidas_stock" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Salidas de Stock a Camión Aprobadas por Logística (Solo Lectura)
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              {salidasStockCamion.length} despachos
            </span>
          </div>
          {salidasStockCamion.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay salidas de stock aprobadas registradas.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {salidasStockCamion.map((s) => (
                <div key={s.id_solicitud} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-slate-100">Despacho #{s.id_solicitud} · {s.chofer}</span>
                      <span className="ml-2 text-slate-500 dark:text-slate-400">{s.ruta_nombre}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-slate-500 dark:text-slate-400">{s.fecha_hora}</span>
                      <span className="font-bold text-emerald-700">
                        Valor Salida: Bs. {Number(s.valor_total_salida || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] border border-slate-200 dark:border-slate-800 rounded">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400">
                        <tr>
                          <th className="px-2 py-1">Producto</th>
                          <th className="px-2 py-1">Unidad</th>
                          <th className="px-2 py-1 text-right">Cantidad</th>
                          <th className="px-2 py-1 text-right">Precio Salida</th>
                          <th className="px-2 py-1 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {(s.items || []).map((it, idx) => (
                          <tr key={idx}>
                            <td className="px-2 py-1 font-medium text-slate-800 dark:text-slate-200">{it.nombre_producto}</td>
                            <td className="px-2 py-1 text-slate-600 dark:text-slate-400">{it.unidad}</td>
                            <td className="px-2 py-1 text-right font-mono">{it.cantidad}</td>
                            <td className="px-2 py-1 text-right font-mono">Bs. {Number(it.precio_salida || 0).toFixed(2)}</td>
                            <td className="px-2 py-1 text-right font-mono font-semibold">Bs. {Number(it.subtotal || 0).toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Detalle y Aprobación de Cobro en Ruta (Marcos Condori u otros) */}
      <Dialog open={modalCobroOpen} onOpenChange={setModalCobroOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-[#15803D]" />
              Detalle de Cobro Registrado en Ruta
            </DialogTitle>
          </DialogHeader>

          {cobroSeleccionado && (
            <div className="space-y-3 text-xs pt-2">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Cliente Receptor</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{cobroSeleccionado.cliente}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Chofer / Cobrador</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{cobroSeleccionado.chofer}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Método de Pago</span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                    {cobroSeleccionado.metodo_pago}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Monto Total Cobrado</span>
                  <span className="font-mono font-bold text-base text-[#15803D]">
                    Bs. {Number(cobroSeleccionado.monto).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Fecha y Hora</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {new Date(cobroSeleccionado.fecha_hora).toLocaleString("es-BO")}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold">Número de Referencia</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {cobroSeleccionado.numero_referencia || "S/Ref"}
                  </span>
                </div>
                {cobroSeleccionado.observacion && (
                  <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase block font-semibold">Observación de Ruta:</span>
                    <p className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">{cobroSeleccionado.observacion}</p>
                  </div>
                )}
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Observación de Auditoría Contable:
                </label>
                <Input
                  placeholder="Verificado y aprobado conforme"
                  value={observacionCobro}
                  onChange={(e) => setObservacionCobro(e.target.value)}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button
                  onClick={() => handleResolverCobroRuta(cobroSeleccionado.id_operacion, true)}
                  disabled={procesandoCobro}
                  className="flex-1 bg-[#15803D] hover:bg-green-800 text-white font-medium text-xs h-8 rounded border-0"
                >
                  {procesandoCobro ? "Procesando..." : "Aprobar Cobro"}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => handleResolverCobroRuta(cobroSeleccionado.id_operacion, false)}
                  disabled={procesandoCobro}
                  className="text-xs font-medium bg-[#B91C1C] hover:bg-red-800 h-8 px-3 rounded"
                >
                  Rechazar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Visor de Comprobante QR */}
      <Dialog open={!!fotoModal} onOpenChange={() => setFotoModal(null)}>
        <DialogContent className="max-w-xl rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#1C96C5]" /> Comprobante de Transferencia / QR
            </DialogTitle>
          </DialogHeader>
          <div className="mt-3 p-2 flex justify-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded max-h-[70vh] overflow-auto">
            {fotoModal && (
              <img
                src={fotoModal}
                alt="Comprobante QR"
                className="max-w-full rounded border border-slate-200 dark:border-slate-800 object-contain"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Autorización de Caja Chica */}
      <Dialog open={modalGerenciaOpen} onOpenChange={setModalGerenciaOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1C96C5]" />
              Autorización de Vale de Caja Chica
            </DialogTitle>
          </DialogHeader>

          {solicitudSeleccionada && (
            <div className="space-y-3 text-xs pt-2">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-1">
                <div className="flex justify-between font-bold text-slate-900 dark:text-slate-100">
                  <span>{solicitudSeleccionada.CodigoSolicitud}</span>
                  <span className="text-[#0369A1]">
                    Gasto: Bs. {Number(solicitudSeleccionada.MontoGastoReal || 0).toFixed(2)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Solicitante: <strong>{solicitudSeleccionada.NombreSolicitante}</strong>
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Reintegro a Caja: <strong>Bs. {Number(solicitudSeleccionada.MontoReintegro || 0).toFixed(2)}</strong>
                </p>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones de Autorización:
                </label>
                <Input
                  placeholder="Aprobado y verificado conforme por Contabilidad"
                  value={observacionGerencia}
                  onChange={(e) => setObservacionGerencia(e.target.value)}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button
                  onClick={() => handleResolverCaja(true)}
                  disabled={resolviendoCaja}
                  className="flex-1 bg-[#15803D] hover:bg-green-800 text-white font-medium text-xs h-8 rounded border-0"
                >
                  {resolviendoCaja ? "Registrando Asiento..." : "Firmar y Aprobar Egreso"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleResolverCaja(false)}
                  disabled={resolviendoCaja}
                  className="text-xs font-medium text-[#B91C1C] border-[#FCA5A5] hover:bg-[#FEF2F2] h-8 px-3 rounded"
                >
                  Rechazar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
