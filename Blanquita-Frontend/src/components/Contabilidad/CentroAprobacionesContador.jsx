import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  QrCode,
  Receipt,
  CheckCircle2,
  XCircle,
  Eye,
  Clock,
  Image as ImageIcon,
  RefreshCw,
  Search,
  ShieldCheck,
  AlertCircle,
  DollarSign,
  Truck,
  Layers,
  X,
  Package,
  AlertTriangle,
  ExternalLink,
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
import { SkeletonTable, SkeletonCards } from "@/components/common/LoadingStates";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { notificarError } from "@/utils/validators";
import { ObtenerAbonosPendientes, ResolverAbonoKevin } from "@/services/Contabilidad/cuentasCobrarService";
import {
  ListarPendientesGerencia,
  ResolverAprobacionGerencial,
  ListarReintegrosStockContabilidad,
  AprobarReintegroStockContabilidad,
} from "@/services/Contabilidad/tesoreriaService";
import {
  ListarOperacionesPendientesGlobales,
  ListarHistorialAprobaciones,
  RevisarOperacionRuta,
} from "@/services/Logistica/RutaService";

function normalizarMetodoPago(metodo) {
  const raw = String(metodo || "").trim().toLowerCase();
  if (!raw) return "Efectivo";
  if (raw.includes("mixto")) return "Mixto";
  if (raw.includes("qr") || raw.includes("transfer") || raw.includes("banco") || raw.includes("depósito") || raw.includes("deposito")) {
    return "QR / Transferencia";
  }
  if (raw.includes("crédito") || raw.includes("credito")) return "Crédito";
  return "Efectivo";
}

function obtenerUrlComprobante(registro) {
  if (!registro) return null;
  const idArchivo =
    registro.IdComprobanteArchivo ||
    registro.id_comprobante_archivo ||
    registro.comprobante_qr_archivo_id ||
    registro.ComprobanteQRArchivoId;
  if (idArchivo) return `/api/cxc/comprobantes/${idArchivo}/imagen`;
  return registro.UrlComprobante || registro.url_comprobante || registro.comprobante_url || null;
}

function formatearFechaHora(raw) {
  if (!raw) return "Sin fecha";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  return d.toLocaleString("es-BO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function extraerItemsOperacion(registro) {
  if (!registro) return [];
  const raw =
    registro.items ||
    registro.detalles ||
    registro.items_json ||
    registro.detalle_productos ||
    registro.productos;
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
}

export default function CentroAprobacionesContador({ usuario, tabInicial = "operaciones" }) {
  const {
    sucursal,
    setSucursal,
    sucursales,
    sucursalesPermitidas,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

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

  // Datos
  const [cobrosRuta, setCobrosRuta] = useState([]);
  const [entregasIncidencias, setEntregasIncidencias] = useState([]);
  const [rendicionesChoferes, setRendicionesChoferes] = useState([]);
  const [reintegrosStock, setReintegrosStock] = useState([]);
  const [abonosQR, setAbonosQR] = useState([]);
  const [valesCaja, setValesCaja] = useState([]);
  const [historialAprobaciones, setHistorialAprobaciones] = useState([]);

  // Estados de carga
  const [cargandoRuta, setCargandoRuta] = useState(true);
  const [cargandoQR, setCargandoQR] = useState(true);
  const [cargandoCaja, setCargandoCaja] = useState(true);
  const [cargandoReintegros, setCargandoReintegros] = useState(true);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  // Filtros compartidos por pestaña
  const [busquedaOperaciones, setBusquedaOperaciones] = useState("");
  const [filtroChoferOp, setFiltroChoferOp] = useState("TODOS");
  const [filtroClienteOp, setFiltroClienteOp] = useState("TODOS");
  const [filtroFechaOp, setFiltroFechaOp] = useState("");
  const [filtroTipoOp, setFiltroTipoOp] = useState("TODOS");

  const [busquedaCobros, setBusquedaCobros] = useState("");
  const [filtroChoferCobros, setFiltroChoferCobros] = useState("TODOS");
  const [filtroClienteCobros, setFiltroClienteCobros] = useState("TODOS");
  const [filtroFechaCobros, setFiltroFechaCobros] = useState("");

  const [busquedaQR, setBusquedaQR] = useState("");
  const [filtroChoferQR, setFiltroChoferQR] = useState("TODOS");
  const [filtroClienteQR, setFiltroClienteQR] = useState("TODOS");
  const [filtroFechaQR, setFiltroFechaQR] = useState("");

  const [busquedaEntregas, setBusquedaEntregas] = useState("");
  const [filtroChoferEntregas, setFiltroChoferEntregas] = useState("TODOS");
  const [filtroClienteEntregas, setFiltroClienteEntregas] = useState("TODOS");
  const [filtroFechaEntregas, setFiltroFechaEntregas] = useState("");

  const [busquedaRendiciones, setBusquedaRendiciones] = useState("");
  const [filtroChoferRend, setFiltroChoferRend] = useState("TODOS");
  const [filtroFechaRend, setFiltroFechaRend] = useState("");

  const [busquedaReintegros, setBusquedaReintegros] = useState("");
  const [filtroChoferReintegro, setFiltroChoferReintegro] = useState("TODOS");

  const [busquedaCaja, setBusquedaCaja] = useState("");

  const [busquedaHist, setBusquedaHist] = useState("");
  const [filtroEstadoHist, setFiltroEstadoHist] = useState("TODOS");
  const [filtroTipoHist, setFiltroTipoHist] = useState("TODOS");
  const [filtroChoferHist, setFiltroChoferHist] = useState("TODOS");
  const [filtroFechaInicioHist, setFiltroFechaInicioHist] = useState("");
  const [filtroFechaFinHist, setFiltroFechaFinHist] = useState("");

  // Modal obligatorio de revisión y aprobación unificado
  // { tipo: "unificada" | "cobro" | "qr" | "entrega" | "rendicion" | "reintegro" | "cajachica" | "historial", data: any }
  const [modalRevision, setModalRevision] = useState(null);
  const [observacionRevision, setObservacionRevision] = useState("");
  const [marcarDiferenciaReintegro, setMarcarDiferenciaReintegro] = useState(false);
  const [procesandoRevision, setProcesandoRevision] = useState(false);

  // Auto-refresco
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const [textoRelativo, setTextoRelativo] = useState("hace un instante");

  useEffect(() => {
    const timer = setInterval(() => {
      const seg = Math.max(0, Math.floor((new Date() - ultimaActualizacion) / 1000));
      if (seg < 15) setTextoRelativo("hace un instante");
      else if (seg < 60) setTextoRelativo(`hace ${seg} seg`);
      else setTextoRelativo(`hace ${Math.floor(seg / 60)} min`);
    }, 10000);
    return () => clearInterval(timer);
  }, [ultimaActualizacion]);

  const puedeAprobarGerencia = Boolean(
    usuario?.IsAdmin || usuario?.is_admin || Number(usuario?.IdRol) === 3
  );
  const tienePermisoPersonalizadoCxC = Boolean(
    usuario?.permisos_personalizados?.personalizado &&
      Array.isArray(usuario?.permisos_personalizados?.modulos) &&
      usuario.permisos_personalizados.modulos.includes("cuentas_cobrar")
  );
  const puedeVerAbonosCxC = Boolean(
    usuario?.IsAdmin ||
      usuario?.is_admin ||
      Number(usuario?.IdRol) === 3 ||
      Number(usuario?.IdRol) === 4 ||
      tienePermisoPersonalizadoCxC
  );

  // Carga de Operaciones de Ruta
  const cargarOperacionesRuta = useCallback(
    async (manual = false) => {
      try {
        if (manual) setCargandoRuta(true);
        const res = await ListarOperacionesPendientesGlobales(sucursal);
        setCobrosRuta(res?.cobros_pendientes || []);
        setEntregasIncidencias(res?.entregas_pendientes || []);
        setRendicionesChoferes(res?.rendiciones_pendientes || []);
        setUltimaActualizacion(new Date());
      } catch {
        if (manual) {
          toast.error("No se pudieron cargar las operaciones en ruta. Intenta nuevamente.");
        }
      } finally {
        setCargandoRuta(false);
      }
    },
    [sucursal]
  );

  // Carga de Reintegros de Stock Paso 2 (solo APROBADO_DESPACHO)
  const cargarReintegrosContabilidad = useCallback(
    async (manual = false) => {
      try {
        if (manual) setCargandoReintegros(true);
        const res = await ListarReintegrosStockContabilidad(sucursal, {
          estado: "APROBADO_DESPACHO",
          forceRefresh: manual,
        });
        const lista = Array.isArray(res) ? res : res?.items || [];
        setReintegrosStock(
          lista.filter((r) => String(r.estado || "APROBADO_DESPACHO").toUpperCase() === "APROBADO_DESPACHO")
        );
      } catch {
        setReintegrosStock([]);
      } finally {
        setCargandoReintegros(false);
      }
    },
    [sucursal]
  );

  // Carga de Cobros QR / Transferencia
  const cargarAbonosQR = useCallback(
    async (manual = false) => {
      if (!puedeVerAbonosCxC) {
        setAbonosQR([]);
        setCargandoQR(false);
        return;
      }
      try {
        if (manual) setCargandoQR(true);
        const res = await ObtenerAbonosPendientes(sucursal, { forceRefresh: manual });
        setAbonosQR(Array.isArray(res) ? res : res?.items || []);
        setUltimaActualizacion(new Date());
      } catch (err) {
        const msg = String(err?.message || "").toLowerCase();
        if (manual && !msg.includes("403") && !msg.includes("denegado") && !msg.includes("permiso")) {
          notificarError(err, "cargar");
        }
      } finally {
        setCargandoQR(false);
      }
    },
    [sucursal, puedeVerAbonosCxC]
  );

  // Carga de Vales de Caja Chica
  const cargarValesCaja = useCallback(
    async (manual = false) => {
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
        if (manual && !msg.includes("403") && !msg.includes("denegado") && !msg.includes("permiso")) {
          toast.error("No se pudieron cargar los vales de caja chica. Intenta nuevamente.");
        }
      } finally {
        setCargandoCaja(false);
      }
    },
    [sucursal, puedeAprobarGerencia]
  );

  const cargarHistorial = useCallback(
    async (manual = false) => {
      try {
        if (manual) setCargandoHistorial(true);
        const res = await ListarHistorialAprobaciones({ sucursal, limit: 200 });
        setHistorialAprobaciones(Array.isArray(res?.items) ? res.items : []);
      } catch {
        if (manual) toast.error("No se pudo cargar el historial de aprobaciones.");
      } finally {
        setCargandoHistorial(false);
      }
    },
    [sucursal]
  );

  useEffect(() => {
    if (tabActiva === "historial") {
      cargarHistorial(true);
    }
  }, [tabActiva, cargarHistorial]);

  const cargarTodo = useCallback(
    async (manual = false) => {
      await Promise.all([
        cargarOperacionesRuta(manual),
        cargarAbonosQR(manual),
        cargarValesCaja(manual),
        cargarReintegrosContabilidad(manual),
      ]);
      if (tabActiva === "historial") {
        await cargarHistorial(manual);
      }
    },
    [
      cargarOperacionesRuta,
      cargarAbonosQR,
      cargarValesCaja,
      cargarReintegrosContabilidad,
      cargarHistorial,
      tabActiva,
    ]
  );

  useEffect(() => {
    setFiltroChoferOp("TODOS");
    setFiltroClienteOp("TODOS");
    setFiltroChoferCobros("TODOS");
    setFiltroClienteCobros("TODOS");
    setFiltroChoferQR("TODOS");
    setFiltroClienteQR("TODOS");
    setFiltroChoferEntregas("TODOS");
    setFiltroClienteEntregas("TODOS");
    setFiltroChoferRend("TODOS");
    setFiltroChoferReintegro("TODOS");
    setFiltroChoferHist("TODOS");
  }, [sucursal]);

  useEffect(() => {
    cargarTodo(true);
  }, [cargarTodo]);

  // Polling cada 45 s
  useEffect(() => {
    const INTERVALO_MS = 45000;
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      cargarTodo(false);
    }, INTERVALO_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") cargarTodo(false);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cargarTodo]);

  // Agrupación 2-en-1: Entrega + Cobro del mismo pedido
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
        sucursal_nombre: e.sucursal_nombre || e.NombreSucursal || null,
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
          sucursal_nombre: c.sucursal_nombre || c.NombreSucursal || null,
          fecha_hora: c.fecha_hora,
          entrega: null,
          cobro: c,
        });
      }
    });
    return Array.from(mapa.values()).map((g) => ({
      ...g,
      tipoGrupo: g.entrega && g.cobro ? "2_EN_1" : g.cobro ? "SOLO_COBRO" : "SOLO_ENTREGA",
      metodoNormalizado: g.cobro ? normalizarMetodoPago(g.cobro.metodo_pago) : null,
    }));
  }, [cobrosRuta, entregasIncidencias]);

  // Listas de opciones únicas para filtros (Choferes y Clientes)
  const choferesOpConConteo = useMemo(() => {
    const counts = new Map();
    operacionesUnificadas.forEach((op) => {
      if (op.chofer) counts.set(op.chofer, (counts.get(op.chofer) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([nombre, total]) => ({ nombre, total }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [operacionesUnificadas]);

  const clientesDisponiblesOp = useMemo(() => {
    const set = new Set();
    operacionesUnificadas.forEach((op) => {
      if (op.cliente) set.add(op.cliente);
    });
    return Array.from(set).sort();
  }, [operacionesUnificadas]);

  const operacionesFiltradas = useMemo(() => {
    const q = busquedaOperaciones.toLowerCase().trim();
    return operacionesUnificadas.filter((op) => {
      if (filtroTipoOp !== "TODOS") {
        if (filtroTipoOp === "2_EN_1" && op.tipoGrupo !== "2_EN_1") return false;
        if (filtroTipoOp === "ENTREGA" && !op.entrega) return false;
        if (filtroTipoOp === "QR_TRANSFERENCIA" && op.metodoNormalizado !== "QR / Transferencia") return false;
        if (filtroTipoOp === "EFECTIVO" && op.metodoNormalizado !== "Efectivo") return false;
        if (filtroTipoOp === "MIXTO" && op.metodoNormalizado !== "Mixto") return false;
      }
      if (filtroChoferOp !== "TODOS" && op.chofer !== filtroChoferOp) return false;
      if (filtroClienteOp !== "TODOS" && op.cliente !== filtroClienteOp) return false;
      if (filtroFechaOp) {
        const fechaOp = op.fecha_hora ? String(op.fecha_hora).slice(0, 10) : "";
        if (fechaOp !== filtroFechaOp) return false;
      }
      if (q) {
        const match =
          (op.cliente && op.cliente.toLowerCase().includes(q)) ||
          (op.chofer && op.chofer.toLowerCase().includes(q)) ||
          (op.ruta_nombre && op.ruta_nombre.toLowerCase().includes(q)) ||
          (op.cobro?.numero_referencia && op.cobro.numero_referencia.toLowerCase().includes(q)) ||
          (op.entrega?.observacion && op.entrega.observacion.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [operacionesUnificadas, busquedaOperaciones, filtroChoferOp, filtroClienteOp, filtroFechaOp, filtroTipoOp]);
  const paginacionOperaciones = usePaginacion(operacionesFiltradas, 10);

  // Cobros Efectivo
  const choferesCobros = useMemo(
    () => Array.from(new Set((cobrosRuta || []).map((c) => c.chofer).filter(Boolean))).sort(),
    [cobrosRuta]
  );
  const clientesCobros = useMemo(
    () => Array.from(new Set((cobrosRuta || []).map((c) => c.cliente).filter(Boolean))).sort(),
    [cobrosRuta]
  );
  const cobrosFiltrados = useMemo(() => {
    const q = busquedaCobros.toLowerCase().trim();
    return (cobrosRuta || []).filter((c) => {
      if (filtroChoferCobros !== "TODOS" && c.chofer !== filtroChoferCobros) return false;
      if (filtroClienteCobros !== "TODOS" && c.cliente !== filtroClienteCobros) return false;
      if (filtroFechaCobros && String(c.fecha_hora || "").slice(0, 10) !== filtroFechaCobros) return false;
      if (!q) return true;
      return (
        (c.cliente && c.cliente.toLowerCase().includes(q)) ||
        (c.chofer && c.chofer.toLowerCase().includes(q)) ||
        (c.numero_referencia && c.numero_referencia.toLowerCase().includes(q)) ||
        (c.observacion && c.observacion.toLowerCase().includes(q)) ||
        (c.monto && String(c.monto).includes(q))
      );
    });
  }, [cobrosRuta, busquedaCobros, filtroChoferCobros, filtroClienteCobros, filtroFechaCobros]);
  const paginacionCobros = usePaginacion(cobrosFiltrados, 10);

  // Cobros QR / Transferencia
  const choferesQR = useMemo(
    () => Array.from(new Set((abonosQR || []).map((a) => a.ChoferNombre).filter(Boolean))).sort(),
    [abonosQR]
  );
  const clientesQR = useMemo(
    () => Array.from(new Set((abonosQR || []).map((a) => a.ClienteNombre).filter(Boolean))).sort(),
    [abonosQR]
  );
  const abonosFiltrados = useMemo(() => {
    const q = busquedaQR.toLowerCase().trim();
    return (abonosQR || []).filter((a) => {
      if (filtroChoferQR !== "TODOS" && a.ChoferNombre !== filtroChoferQR) return false;
      if (filtroClienteQR !== "TODOS" && a.ClienteNombre !== filtroClienteQR) return false;
      if (filtroFechaQR) {
        const f = String(a.FechaSubidaComprobante || a.FechaAbono || "").slice(0, 10);
        if (f !== filtroFechaQR) return false;
      }
      if (!q) return true;
      return (
        (a.ClienteNombre && a.ClienteNombre.toLowerCase().includes(q)) ||
        (a.ChoferNombre && a.ChoferNombre.toLowerCase().includes(q)) ||
        (a.NumeroNotaVenta && a.NumeroNotaVenta.toLowerCase().includes(q)) ||
        (a.NumeroReferencia && a.NumeroReferencia.toLowerCase().includes(q))
      );
    });
  }, [abonosQR, busquedaQR, filtroChoferQR, filtroClienteQR, filtroFechaQR]);
  const paginacionQR = usePaginacion(abonosFiltrados, 10);

  // Entregas
  const choferesEntregas = useMemo(
    () => Array.from(new Set((entregasIncidencias || []).map((e) => e.chofer).filter(Boolean))).sort(),
    [entregasIncidencias]
  );
  const clientesEntregas = useMemo(
    () => Array.from(new Set((entregasIncidencias || []).map((e) => e.cliente).filter(Boolean))).sort(),
    [entregasIncidencias]
  );
  const entregasFiltradas = useMemo(() => {
    const q = busquedaEntregas.toLowerCase().trim();
    return (entregasIncidencias || []).filter((e) => {
      if (filtroChoferEntregas !== "TODOS" && e.chofer !== filtroChoferEntregas) return false;
      if (filtroClienteEntregas !== "TODOS" && e.cliente !== filtroClienteEntregas) return false;
      if (filtroFechaEntregas && String(e.fecha_hora || "").slice(0, 10) !== filtroFechaEntregas) return false;
      if (!q) return true;
      return (
        (e.cliente && e.cliente.toLowerCase().includes(q)) ||
        (e.chofer && e.chofer.toLowerCase().includes(q)) ||
        (e.observacion && e.observacion.toLowerCase().includes(q))
      );
    });
  }, [entregasIncidencias, busquedaEntregas, filtroChoferEntregas, filtroClienteEntregas, filtroFechaEntregas]);
  const paginacionEntregas = usePaginacion(entregasFiltradas, 10);

  // Rendiciones
  const choferesRend = useMemo(
    () => Array.from(new Set((rendicionesChoferes || []).map((r) => r.chofer).filter(Boolean))).sort(),
    [rendicionesChoferes]
  );
  const rendicionesFiltradas = useMemo(() => {
    const q = busquedaRendiciones.toLowerCase().trim();
    return (rendicionesChoferes || []).filter((r) => {
      if (filtroChoferRend !== "TODOS" && r.chofer !== filtroChoferRend) return false;
      if (filtroFechaRend && String(r.fecha_hora || "").slice(0, 10) !== filtroFechaRend) return false;
      if (!q) return true;
      return (
        (r.chofer && r.chofer.toLowerCase().includes(q)) ||
        (r.ruta_nombre && r.ruta_nombre.toLowerCase().includes(q)) ||
        (r.observacion && r.observacion.toLowerCase().includes(q))
      );
    });
  }, [rendicionesChoferes, busquedaRendiciones, filtroChoferRend, filtroFechaRend]);
  const paginacionRendiciones = usePaginacion(rendicionesFiltradas, 10);

  // Reintegros de Stock (Paso 2 — Contabilidad)
  const choferesReintegro = useMemo(
    () =>
      Array.from(
        new Set(
          (reintegrosStock || [])
            .map((r) => r.chofer_nombre || r.chofer || r.NombreChofer)
            .filter(Boolean)
        )
      ).sort(),
    [reintegrosStock]
  );
  const reintegrosFiltrados = useMemo(() => {
    const q = busquedaReintegros.toLowerCase().trim();
    return (reintegrosStock || []).filter((r) => {
      const chofer = r.chofer_nombre || r.chofer || r.NombreChofer || "";
      if (filtroChoferReintegro !== "TODOS" && chofer !== filtroChoferReintegro) return false;
      if (!q) return true;
      return (
        chofer.toLowerCase().includes(q) ||
        String(r.ruta_nombre || "").toLowerCase().includes(q) ||
        String(r.aprobado_despacho_nombre || "").toLowerCase().includes(q) ||
        String(r.observacion_despacho || "").toLowerCase().includes(q)
      );
    });
  }, [reintegrosStock, busquedaReintegros, filtroChoferReintegro]);
  const paginacionReintegros = usePaginacion(reintegrosFiltrados, 10);

  // Vales Caja Chica
  const valesFiltrados = useMemo(() => {
    const q = busquedaCaja.toLowerCase().trim();
    if (!q) return valesCaja;
    return (valesCaja || []).filter(
      (v) =>
        (v.CodigoSolicitud && v.CodigoSolicitud.toLowerCase().includes(q)) ||
        (v.NombreSolicitante && v.NombreSolicitante.toLowerCase().includes(q)) ||
        (v.DestinoJustificacion && v.DestinoJustificacion.toLowerCase().includes(q))
    );
  }, [valesCaja, busquedaCaja]);
  const paginacionCaja = usePaginacion(valesFiltrados, 10);

  // Historial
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
  }, [
    historialAprobaciones,
    busquedaHist,
    filtroEstadoHist,
    filtroTipoHist,
    filtroChoferHist,
    filtroFechaInicioHist,
    filtroFechaFinHist,
  ]);
  const paginacionHistorial = usePaginacion(historialFiltrado, 10);

  // Métricas
  const totalMontoCobrosRuta = useMemo(
    () => (cobrosRuta || []).reduce((acc, c) => acc + (parseFloat(c.monto) || 0), 0),
    [cobrosRuta]
  );
  const totalMontoQR = useMemo(
    () => (abonosQR || []).reduce((acc, a) => acc + (parseFloat(a.MontoAbonado) || 0), 0),
    [abonosQR]
  );
  const totalMontoCaja = useMemo(
    () => (valesCaja || []).reduce((acc, v) => acc + (parseFloat(v.MontoGastoReal || v.MontoSolicitado) || 0), 0),
    [valesCaja]
  );

  // Abrir Modal Obligatorio de Revisión y Aprobación
  const abrirModalRevision = (tipo, data) => {
    setModalRevision({ tipo, data });
    setObservacionRevision(
      tipo === "historial"
        ? data?.observacion_revision || ""
        : ""
    );
    setMarcarDiferenciaReintegro(false);
  };

  // Ejecutar resolución desde el modal obligatorio
  const ejecutarResolucionModal = async (aprobado) => {
    if (!modalRevision) return;
    const { tipo, data } = modalRevision;
    const revisor = usuario?.NombreCompleto || "Contabilidad";
    const obsFinal =
      observacionRevision.trim() ||
      (aprobado
        ? `Verificado y aprobado conforme por ${revisor}`
        : `Observado / rechazado por ${revisor}`);

    try {
      setProcesandoRevision(true);

      if (tipo === "unificada") {
        const estado = aprobado ? "APROBADO" : "RECHAZADO";
        const tareas = [];
        if (data.cobro) {
          tareas.push(RevisarOperacionRuta(data.cobro.id_operacion, estado, obsFinal, "cobro"));
        }
        if (data.entrega) {
          tareas.push(RevisarOperacionRuta(data.entrega.id_operacion, estado, obsFinal, "entrega"));
        }
        await Promise.all(tareas);
        toast.success(
          aprobado
            ? data.tipoGrupo === "2_EN_1"
              ? "Entrega y cobro aprobados en un paso."
              : "Operación aprobada correctamente."
            : "Operación marcada como observada / rechazada."
        );
        await cargarOperacionesRuta();
      } else if (tipo === "cobro") {
        await RevisarOperacionRuta(
          data.id_operacion,
          aprobado ? "APROBADO" : "RECHAZADO",
          obsFinal,
          "cobro"
        );
        toast.success(aprobado ? "Cobro aprobado e ingresado a Caja." : "Cobro observado / rechazado.");
        await cargarOperacionesRuta();
      } else if (tipo === "entrega") {
        await RevisarOperacionRuta(
          data.id_operacion,
          aprobado ? "APROBADO" : "RECHAZADO",
          obsFinal,
          "entrega"
        );
        toast.success(aprobado ? "Entrega aprobada correctamente." : "Entrega observada / rechazada.");
        await cargarOperacionesRuta();
      } else if (tipo === "rendicion") {
        await RevisarOperacionRuta(
          data.id_operacion,
          aprobado ? "APROBADO" : "RECHAZADO",
          obsFinal,
          "rendicion"
        );
        toast.success(aprobado ? "Rendición consolidada correctamente." : "Rendición observada / rechazada.");
        await cargarOperacionesRuta();
      } else if (tipo === "qr") {
        await ResolverAbonoKevin(data.IdAbonoCuentaCobrar, {
          aprobado,
          observacion: obsFinal,
        });
        toast.success(
          aprobado
            ? "Cobro QR / Transferencia aprobado y registrado en Caja."
            : "Cobro QR / Transferencia observado / rechazado."
        );
        await cargarAbonosQR();
      } else if (tipo === "reintegro") {
        const idReint = data.id || data.IdReintegro || data.id_operacion;
        await AprobarReintegroStockContabilidad(idReint, {
          aprobado,
          estado: aprobado ? (marcarDiferenciaReintegro ? "OBSERVADO" : "APROBADO_CONTABILIDAD") : "OBSERVADO",
          diferencia_detectada: !aprobado || marcarDiferenciaReintegro,
          observacion: obsFinal,
          observacion_contabilidad: obsFinal,
        });
        toast.success(
          aprobado && !marcarDiferenciaReintegro
            ? "Reintegro de stock conciliado y aprobado en Contabilidad."
            : "Reintegro marcado con diferencia / observación."
        );
        await cargarReintegrosContabilidad(true);
      } else if (tipo === "cajachica") {
        const idSol = data.IdSolicitudCajaChica || data.id;
        await ResolverAprobacionGerencial(idSol, {
          Aprobado: aprobado,
          Observaciones: obsFinal,
        });
        toast.success(
          aprobado
            ? "Vale de Caja Chica aprobado y registrado en Caja."
            : "Vale de Caja Chica observado / rechazado."
        );
        await cargarValesCaja();
      }

      setModalRevision(null);
      setObservacionRevision("");
    } catch (err) {
      toast.error(err?.message || "No se pudo procesar la aprobación. Intenta nuevamente o contacta a soporte.");
    } finally {
      setProcesandoRevision(false);
    }
  };

  // Helpers para extraer info limpia del modal de revisión
  const infoModal = useMemo(() => {
    if (!modalRevision) return null;
    const { tipo, data } = modalRevision;

    if (tipo === "unificada") {
      const compUrl = obtenerUrlComprobante(data.cobro) || obtenerUrlComprobante(data.entrega);
      const items = [
        ...extraerItemsOperacion(data.entrega),
        ...(extraerItemsOperacion(data.entrega).length === 0 ? extraerItemsOperacion(data.cobro) : []),
      ];
      return {
        titulo:
          data.tipoGrupo === "2_EN_1"
            ? "Revisar Entrega y Cobro (2 en 1)"
            : data.cobro
              ? "Revisar Cobro en Ruta"
              : "Revisar Entrega de Producto",
        cliente: data.cliente,
        chofer: data.chofer,
        sucursal: data.sucursal_nombre || data.ruta_nombre,
        fecha: formatearFechaHora(data.fecha_hora),
        metodo: data.cobro ? normalizarMetodoPago(data.cobro.metodo_pago) : "Solo Entrega",
        monto: Number(data.cobro?.monto ?? data.entrega?.monto ?? 0),
        referencia: data.cobro?.numero_referencia || (data.id_pedido ? `Pedido #${data.id_pedido}` : "Sin referencia"),
        observacionOrigen: data.cobro?.observacion || data.entrega?.observacion || "",
        urlComprobante: compUrl,
        items,
        textoAprobar: data.tipoGrupo === "2_EN_1" ? "Aprobar Entrega y Cobro" : "Aprobar",
        soloLectura: false,
      };
    }

    if (tipo === "qr") {
      return {
        titulo: "Revisar Cobro QR / Transferencia",
        cliente: data.ClienteNombre || "Cliente",
        chofer: data.ChoferNombre || "Repartidor",
        sucursal: data.NombreSucursal || (data.IdSucursal ? `Sucursal #${data.IdSucursal}` : "Central"),
        fecha: formatearFechaHora(data.FechaSubidaComprobante || data.FechaAbono),
        metodo: "QR / Transferencia",
        monto: Number(data.MontoAbonado || 0),
        saldoPendiente: Number(data.SaldoPendiente || 0),
        referencia: data.NumeroReferencia || data.NumeroNotaVenta || `Cuenta #${data.IdCuentaCobrar}`,
        observacionOrigen: data.Observacion || data.Observaciones || "",
        urlComprobante: obtenerUrlComprobante(data),
        items: [],
        textoAprobar: "Aprobar Cobro QR / Transferencia",
        soloLectura: false,
      };
    }

    if (tipo === "cobro" || tipo === "entrega" || tipo === "rendicion" || tipo === "historial") {
      return {
        titulo:
          tipo === "cobro"
            ? "Revisar Cobro en Ruta"
            : tipo === "entrega"
              ? "Revisar Entrega de Producto"
              : tipo === "rendicion"
                ? "Revisar Rendición / Cierre de Ruta"
                : "Detalle de Operación Auditada",
        cliente: data.cliente || data.ruta_nombre || "Operación en Ruta",
        chofer: data.chofer || "Chofer",
        sucursal: data.sucursal_nombre || data.ruta_nombre || "Central",
        fecha: formatearFechaHora(data.fecha_hora || data.fecha_revision),
        metodo: data.metodo_pago ? normalizarMetodoPago(data.metodo_pago) : tipo === "entrega" ? "Entrega" : "Efectivo",
        monto: Number(data.monto || 0),
        diferencia: data.diferencia != null ? Number(data.diferencia) : null,
        referencia: data.numero_referencia || (data.id_pedido ? `Pedido #${data.id_pedido}` : `Op #${data.id_operacion}`),
        observacionOrigen: data.observacion || data.observacion_revision || "",
        urlComprobante: obtenerUrlComprobante(data),
        items: extraerItemsOperacion(data),
        textoAprobar: tipo === "rendicion" ? "Aprobar y Consolidar Rendición" : "Aprobar",
        soloLectura: tipo === "historial",
      };
    }

    if (tipo === "reintegro") {
      const items = extraerItemsOperacion(data);
      return {
        titulo: "Conciliar Reintegro de Stock (Paso 2 — Contabilidad)",
        cliente: `Asignación #${data.id_asignacion_ruta || data.id || "-"}`,
        chofer: data.chofer_nombre || data.chofer || data.NombreChofer || "Chofer",
        sucursal: data.sucursal_nombre || (data.id_sucursal ? `Sucursal #${data.id_sucursal}` : "Central"),
        fecha: formatearFechaHora(data.fecha_aprobacion_despacho || data.created_at),
        metodo: "Reintegro Físico Verificado",
        monto: Number(data.valor_total_reintegrado || 0),
        unidades: Number(data.total_unidades_reintegradas || 0),
        aprobadoDespachoPor: data.aprobado_despacho_nombre || "Encargado de Despacho",
        referencia: `Reintegro #${data.id || data.id_operacion}`,
        observacionOrigen: data.observacion_despacho || "",
        urlComprobante: null,
        items,
        textoAprobar: marcarDiferenciaReintegro ? "Registrar con Diferencia" : "Aprobar Reintegro en Contabilidad",
        soloLectura: false,
      };
    }

    if (tipo === "cajachica") {
      return {
        titulo: "Revisar Vale de Caja Chica",
        cliente: data.NombreSolicitante || "Solicitante",
        chofer: data.DepartamentoSolicitante || "Caja Chica",
        sucursal: data.NombreSucursal || "Central",
        fecha: formatearFechaHora(data.FechaSolicitud),
        metodo: "Efectivo (Caja Chica)",
        monto: Number(data.MontoGastoReal || data.MontoSolicitado || 0),
        referencia: data.CodigoSolicitud || `Vale #${data.IdSolicitudCajaChica}`,
        observacionOrigen: data.DestinoJustificacion || "",
        urlComprobante: obtenerUrlComprobante(data),
        items: extraerItemsOperacion(data),
        textoAprobar: "Aprobar Egreso en Caja",
        soloLectura: false,
      };
    }

    return null;
  }, [modalRevision, marcarDiferenciaReintegro]);

  return (
    <div className="w-full space-y-4">
      {/* Encabezado Principal */}
      <PageHeader
        title="Aprobaciones"
        icon={ShieldCheck}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas || sucursales}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => cargarTodo(true)}
          disabled={cargandoRuta || cargandoQR || cargandoCaja || cargandoReintegros}
          className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
          title={`Actualizar (${textoRelativo})`}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-slate-600 dark:text-slate-400 ${
              cargandoRuta || cargandoQR || cargandoCaja || cargandoReintegros ? "animate-spin" : ""
            }`}
          />
          <span>Actualizar</span>
        </Button>
      </PageHeader>

      {/* Tarjetas de Métricas Generales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div
          onClick={() => setTabActiva("cobros_ruta")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "cobros_ruta"
              ? "bg-[#F0FDF4] dark:bg-emerald-950/40 border-[#BBF7D0] dark:border-emerald-800"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-[#15803D] dark:text-emerald-400" />
              Cobros Efectivo Ruta
            </span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                cobrosRuta.length > 0
                  ? "bg-[#15803D] text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {cobrosRuta.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoCobrosRuta.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        <div
          onClick={() => setTabActiva("qr")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "qr"
              ? "bg-[#F0F9FF] dark:bg-sky-950/40 border-[#BAE6FD] dark:border-sky-800"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <QrCode className="w-3.5 h-3.5 text-[#0369A1] dark:text-sky-400" />
              QR / Transferencia
            </span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                abonosQR.length > 0
                  ? "bg-[#0369A1] text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {abonosQR.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoQR.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        <div
          onClick={() => setTabActiva("reintegros")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "reintegros"
              ? "bg-sky-50 dark:bg-sky-950/50 border-[#1C96C5] dark:border-[#38BDF8]"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
              Reintegros Paso 2
            </span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                reintegrosStock.length > 0
                  ? "bg-[#1C96C5] text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {reintegrosStock.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {reintegrosStock.length} por conciliar
          </div>
        </div>

        <div
          onClick={() => setTabActiva("cajachica")}
          className={`p-3.5 rounded border transition-all cursor-pointer ${
            tabActiva === "cajachica"
              ? "bg-[#FEFCE8] dark:bg-amber-950/40 border-[#FEF08A] dark:border-amber-800"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#B45309] dark:text-amber-400" />
              Vales Caja Chica
            </span>
            <span
              className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                valesCaja.length > 0
                  ? "bg-[#B45309] text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              }`}
            >
              {valesCaja.length}
            </span>
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalMontoCaja.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Pestañas Unificadas */}
      <TabPills
        tabs={[
          { id: "operaciones", label: "Operaciones en Ruta", icono: ShieldCheck, count: operacionesUnificadas.length },
          { id: "cobros_ruta", label: "Cobros Efectivo", icono: DollarSign, count: cobrosRuta.length },
          { id: "qr", label: "Cobros QR / Transferencia", icono: QrCode, count: abonosQR.length },
          { id: "entregas", label: "Entregas", icono: AlertCircle, count: entregasIncidencias.length },
          { id: "reintegros", label: "Reintegro de Stock", icono: Layers, count: reintegrosStock.length },
          { id: "rendiciones", label: "Rendiciones", icono: Truck, count: rendicionesChoferes.length },
          { id: "cajachica", label: "Caja Chica", icono: Receipt, count: valesCaja.length },
          { id: "historial", label: "Historial", icono: Clock, count: historialAprobaciones.length || undefined },
        ]}
        tabActiva={tabActiva}
        alCambiarTab={setTabActiva}
      />

      {/* SECCIÓN 0: OPERACIONES EN RUTA (CON FILTROS COMPLETOS + ACCIONES RÁPIDAS POR CHOFER) */}
      {tabActiva === "operaciones" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 items-center">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                <Input
                  placeholder="Buscar cliente, chofer, ruta o ref..."
                  value={busquedaOperaciones}
                  onChange={(e) => setBusquedaOperaciones(e.target.value)}
                  className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
                />
              </div>

              <select
                aria-label="Filtrar por tipo de operación"
                value={filtroTipoOp}
                onChange={(e) => setFiltroTipoOp(e.target.value)}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los tipos</option>
                <option value="2_EN_1">Entrega y Cobro (2 en 1)</option>
                <option value="QR_TRANSFERENCIA">QR / Transferencia</option>
                <option value="EFECTIVO">Efectivo</option>
                <option value="MIXTO">Mixto</option>
                <option value="ENTREGA">Entrega</option>
              </select>

              <select
                aria-label="Filtrar por chofer"
                value={filtroChoferOp}
                onChange={(e) => setFiltroChoferOp(e.target.value)}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los choferes</option>
                {choferesOpConConteo.map((ch) => (
                  <option key={ch.nombre} value={ch.nombre}>
                    {ch.nombre} ({ch.total})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por cliente"
                value={filtroClienteOp}
                onChange={(e) => setFiltroClienteOp(e.target.value)}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los clientes</option>
                {clientesDisponiblesOp.map((cli) => (
                  <option key={cli} value={cli}>
                    {cli}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Filtrar por fecha"
                  value={filtroFechaOp}
                  onChange={(e) => setFiltroFechaOp(e.target.value)}
                  className="h-8 w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
                {(busquedaOperaciones ||
                  filtroTipoOp !== "TODOS" ||
                  filtroChoferOp !== "TODOS" ||
                  filtroClienteOp !== "TODOS" ||
                  filtroFechaOp) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setBusquedaOperaciones("");
                      setFiltroTipoOp("TODOS");
                      setFiltroChoferOp("TODOS");
                      setFiltroClienteOp("TODOS");
                      setFiltroFechaOp("");
                    }}
                    title="Limpiar filtros"
                    className="h-8 w-8 p-0 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {/* Acciones rápidas por chofer para revisión agrupada */}
            {choferesOpConConteo.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                  Revisión por chofer:
                </span>
                <button
                  type="button"
                  onClick={() => setFiltroChoferOp("TODOS")}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                    filtroChoferOp === "TODOS"
                      ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  Todos ({operacionesUnificadas.length})
                </button>
                {choferesOpConConteo.map((ch) => (
                  <button
                    key={ch.nombre}
                    type="button"
                    onClick={() =>
                      setFiltroChoferOp(filtroChoferOp === ch.nombre ? "TODOS" : ch.nombre)
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                      filtroChoferOp === ch.nombre
                        ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                    }`}
                  >
                    {ch.nombre} ({ch.total})
                  </button>
                ))}
              </div>
            )}
          </div>

          {cargandoRuta ? (
            <SkeletonCards count={3} />
          ) : operacionesFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay operaciones pendientes con estos filtros
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Las entregas y cobros registrados por los choferes aparecerán aquí para su revisión detallada.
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
                const tieneFoto = Boolean(
                  obtenerUrlComprobante(op.cobro) || obtenerUrlComprobante(op.entrega)
                );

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
                            ? "Entrega y Cobro (2 en 1)"
                            : op.tipoGrupo === "SOLO_COBRO"
                              ? `Cobro · ${op.metodoNormalizado}`
                              : "Entrega"}
                        </span>
                        {op.cobro && op.entrega && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-[#15803D] dark:text-emerald-300">
                            {op.metodoNormalizado}
                          </span>
                        )}
                        {tieneFoto && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                            <ImageIcon className="w-3 h-3 text-[#1C96C5]" /> Con comprobante
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chofer: <strong className="text-slate-800 dark:text-slate-200">{op.chofer}</strong>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Ruta: <span className="text-slate-700 dark:text-slate-300">{op.ruta_nombre}</span>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                        Fecha: <span className="font-mono text-slate-700 dark:text-slate-300">{formatearFechaHora(op.fecha_hora)}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium tracking-wide block">
                          {op.cobro ? "Monto Cobrado" : "Importe Entrega"}
                        </span>
                        <p className="text-base font-bold text-[#15803D] dark:text-emerald-400 font-mono tabular-nums">
                          Bs. {Number(op.cobro?.monto ?? op.entrega?.monto ?? 0).toFixed(2)}
                        </p>
                      </div>

                      <Button
                        type="button"
                        variant="brand"
                        size="sm"
                        onClick={() => abrirModalRevision("unificada", op)}
                        className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Revisar y Aprobar
                      </Button>
                    </div>
                  </div>
                );
              })}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionOperaciones} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 1: COBROS EFECTIVO */}
      {tabActiva === "cobros_ruta" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar cliente, chofer o referencia..."
                value={busquedaCobros}
                onChange={(e) => setBusquedaCobros(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroChoferCobros}
              onChange={(e) => setFiltroChoferCobros(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferesCobros.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <select
              value={filtroClienteCobros}
              onChange={(e) => setFiltroClienteCobros(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los clientes</option>
              {clientesCobros.map((cli) => (
                <option key={cli} value={cli}>{cli}</option>
              ))}
            </select>
            <input
              type="date"
              value={filtroFechaCobros}
              onChange={(e) => setFiltroFechaCobros(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {cargandoRuta ? (
            <SkeletonCards count={3} />
          ) : cobrosFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay cobros pendientes con los filtros seleccionados
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionCobros.itemsPaginados.map((cobro) => (
                <div
                  key={`cobro-${cobro.id_operacion}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        {cobro.cliente}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0FDF4] dark:bg-emerald-950/60 border-[#BBF7D0] dark:border-emerald-800 text-[#15803D] dark:text-emerald-300">
                        {normalizarMetodoPago(cobro.metodo_pago)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Chofer: <strong className="text-slate-800 dark:text-slate-200">{cobro.chofer || "Chofer en ruta"}</strong>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                      Ruta: <span className="text-slate-700 dark:text-slate-300">{cobro.ruta_nombre || `Asignación #${cobro.id_asignacion}`}</span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                      Fecha: <span className="font-mono text-slate-700 dark:text-slate-300">{formatearFechaHora(cobro.fecha_hora)}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium block">Monto</span>
                      <p className="text-base font-bold text-[#15803D] dark:text-emerald-400 font-mono tabular-nums">
                        Bs. {Number(cobro.monto || 0).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={() => abrirModalRevision("cobro", cobro)}
                      className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Revisar y Aprobar
                    </Button>
                  </div>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionCobros} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 2: COBROS QR / TRANSFERENCIA */}
      {tabActiva === "qr" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar cliente, chofer, N° nota o ref..."
                value={busquedaQR}
                onChange={(e) => setBusquedaQR(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroChoferQR}
              onChange={(e) => setFiltroChoferQR(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferesQR.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <select
              value={filtroClienteQR}
              onChange={(e) => setFiltroClienteQR(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los clientes</option>
              {clientesQR.map((cli) => (
                <option key={cli} value={cli}>{cli}</option>
              ))}
            </select>
            <input
              type="date"
              value={filtroFechaQR}
              onChange={(e) => setFiltroFechaQR(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {cargandoQR ? (
            <SkeletonCards count={3} />
          ) : abonosFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay cobros QR / Transferencia pendientes de validación
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionQR.itemsPaginados.map((abono) => (
                <div
                  key={abono.IdAbonoCuentaCobrar}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        {abono.ClienteNombre}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0F9FF] dark:bg-sky-950/60 border-[#BAE6FD] dark:border-sky-800 text-[#0369A1] dark:text-sky-300">
                        QR / Transferencia
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                        {abono.NumeroNotaVenta || `Cuenta #${abono.IdCuentaCobrar}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Chofer: <strong className="text-slate-800 dark:text-slate-200">{abono.ChoferNombre || "Repartidor"}</strong>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                      Fecha: <span className="font-mono text-slate-700 dark:text-slate-300">{formatearFechaHora(abono.FechaSubidaComprobante || abono.FechaAbono)}</span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                      Ref: <span className="font-mono">{abono.NumeroReferencia || "S/Ref"}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-medium block">Monto</span>
                      <p className="text-base font-bold text-[#15803D] dark:text-emerald-400 font-mono tabular-nums">
                        Bs. {Number(abono.MontoAbonado || 0).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={() => abrirModalRevision("qr", abono)}
                      className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Revisar y Aprobar
                    </Button>
                  </div>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionQR} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 3: ENTREGAS */}
      {tabActiva === "entregas" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar cliente, chofer u observación..."
                value={busquedaEntregas}
                onChange={(e) => setBusquedaEntregas(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroChoferEntregas}
              onChange={(e) => setFiltroChoferEntregas(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferesEntregas.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <select
              value={filtroClienteEntregas}
              onChange={(e) => setFiltroClienteEntregas(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los clientes</option>
              {clientesEntregas.map((cli) => (
                <option key={cli} value={cli}>{cli}</option>
              ))}
            </select>
            <input
              type="date"
              value={filtroFechaEntregas}
              onChange={(e) => setFiltroFechaEntregas(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {entregasFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay entregas pendientes de revisión
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionEntregas.itemsPaginados.map((ent) => (
                <div
                  key={`ent-${ent.id_operacion}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        {ent.cliente}
                      </span>
                      <StatusBadge estado={ent.estado_revision_web || "PENDIENTE"} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Chofer: <strong>{ent.chofer}</strong> | Ruta: {ent.ruta_nombre} | Pedido #{ent.id_pedido}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase block">Importe Pedido</span>
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
                        Bs. {Number(ent.monto || 0).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={() => abrirModalRevision("entrega", ent)}
                      className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Revisar y Aprobar
                    </Button>
                  </div>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionEntregas} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 4: REINTEGRO DE STOCK (PASO 2 — CONTABILIDAD, SOLO APROBADO_DESPACHO) */}
      {tabActiva === "reintegros" && (
        <div className="space-y-3">
          <div className="bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded p-3 text-xs text-sky-900 dark:text-sky-200 flex items-center gap-2">
            <Package className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
            <span>
              <strong>Paso 2 (Contabilidad):</strong> Aquí aparecen únicamente los reintegros de stock previamente verificados y aprobados en <strong>Logística / Despachos</strong>.
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar chofer, ruta o encargado de despacho..."
                value={busquedaReintegros}
                onChange={(e) => setBusquedaReintegros(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroChoferReintegro}
              onChange={(e) => setFiltroChoferReintegro(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferesReintegro.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
            {cargandoReintegros ? (
              <SkeletonTable rows={4} cols={7} />
            ) : reintegrosFiltrados.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No hay reintegros aprobados por Despacho pendientes de conciliación contable.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Chofer / Ruta</th>
                        <th className="px-3 py-2">Aprobado en Despacho por</th>
                        <th className="px-3 py-2 text-center">Fecha Despacho</th>
                        <th className="px-3 py-2 text-right">Unidades Reint.</th>
                        <th className="px-3 py-2 text-right">Valorizado (Bs.)</th>
                        <th className="px-3 py-2 text-center">Estado</th>
                        <th className="px-3 py-2 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginacionReintegros.itemsPaginados.map((r) => (
                        <tr key={r.id || r.id_operacion} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                          <td className="px-3 py-2 text-xs">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {r.chofer_nombre || r.chofer || r.NombreChofer || "Chofer"}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {r.ruta_nombre || `Asignación #${r.id_asignacion_ruta || "-"}`}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                            {r.aprobado_despacho_nombre || "Encargado de Despacho"}
                          </td>
                          <td className="px-3 py-2 text-xs text-center font-mono text-slate-600 dark:text-slate-400">
                            {formatearFechaHora(r.fecha_aprobacion_despacho || r.created_at)}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {Number(r.total_unidades_reintegradas || 0)}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono font-bold text-[#0369A1] dark:text-[#38BDF8]">
                            Bs. {Number(r.valor_total_reintegrado || 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <StatusBadge
                              estado={r.estado || "APROBADO_DESPACHO"}
                              label="Aprobado Despacho"
                              variant="info"
                            />
                          </td>
                          <td className="px-3 py-2 text-xs text-right">
                            <Button
                              type="button"
                              variant="brand"
                              size="sm"
                              onClick={() => abrirModalRevision("reintegro", r)}
                              className="h-7 px-2.5 text-xs gap-1 rounded font-medium"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Revisar y Aprobar
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <PaginacionTabla {...paginacionReintegros} />
              </>
            )}
          </div>
        </div>
      )}

      {/* SECCIÓN 5: RENDICIONES */}
      {tabActiva === "rendiciones" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center flex-1">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  placeholder="Buscar por chofer o ruta..."
                  value={busquedaRendiciones}
                  onChange={(e) => setBusquedaRendiciones(e.target.value)}
                  className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
                />
              </div>
              <select
                value={filtroChoferRend}
                onChange={(e) => setFiltroChoferRend(e.target.value)}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Todos los choferes</option>
                {choferesRend.map((ch) => (
                  <option key={ch} value={ch}>{ch}</option>
                ))}
              </select>
              <input
                type="date"
                value={filtroFechaRend}
                onChange={(e) => setFiltroFechaRend(e.target.value)}
                className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <a
              href="/contabilidad/cierre-ruta"
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded text-xs font-semibold bg-[#1C96C5] hover:bg-[#157A9E] text-white whitespace-nowrap shrink-0"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Cierre / Liquidación de Chofer</span>
            </a>
          </div>

          {rendicionesFiltradas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay rendiciones de choferes pendientes de consolidación
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionRendiciones.itemsPaginados.map((rend) => (
                <div
                  key={`rend-${rend.id_operacion}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        {rend.chofer}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-sky-50 dark:bg-sky-950/70 text-[#157A9E] dark:text-[#38BDF8] border-sky-200 dark:border-sky-800">
                        {rend.ruta_nombre || `Asignación #${rend.id_asignacion}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Fecha: {formatearFechaHora(rend.fecha_hora)} | Efectivo:{" "}
                      <strong className="font-mono">Bs. {Number(rend.monto || 0).toFixed(2)}</strong> | Diferencia:{" "}
                      <strong className="font-mono">Bs. {Number(rend.diferencia || 0).toFixed(2)}</strong>
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => abrirModalRevision("rendicion", rend)}
                    className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Revisar y Aprobar
                  </Button>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionRendiciones} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 6: CAJA CHICA */}
      {tabActiva === "cajachica" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar código, solicitante o detalle..."
                value={busquedaCaja}
                onChange={(e) => setBusquedaCaja(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
          </div>

          {valesFiltrados.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#15803D] dark:text-emerald-400 mx-auto mb-2 opacity-80" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay vales de caja chica pendientes de autorización
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionCaja.itemsPaginados.map((v, idx) => (
                <div
                  key={`vale-${v.IdSolicitudCajaChica || idx}`}
                  className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-[#157A9E] dark:text-[#38BDF8] text-xs">
                        {v.CodigoSolicitud}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                        {v.NombreSolicitante}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {v.DestinoJustificacion}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase block">Gasto Real</span>
                      <p className="text-base font-bold text-[#0369A1] dark:text-[#38BDF8] font-mono">
                        Bs. {Number(v.MontoGastoReal || v.MontoSolicitado || 0).toFixed(2)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="brand"
                      size="sm"
                      onClick={() => abrirModalRevision("cajachica", v)}
                      className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Revisar y Aprobar
                    </Button>
                  </div>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionCaja} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 7: HISTORIAL */}
      {tabActiva === "historial" && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Buscar cliente, chofer, revisor o referencia..."
                value={busquedaHist}
                onChange={(e) => setBusquedaHist(e.target.value)}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>
            <select
              value={filtroEstadoHist}
              onChange={(e) => setFiltroEstadoHist(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los estados</option>
              <option value="APROBADO">Aprobados</option>
              <option value="RECHAZADO">Rechazados</option>
              <option value="OBSERVADO">Observados</option>
            </select>
            <select
              value={filtroTipoHist}
              onChange={(e) => setFiltroTipoHist(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los tipos</option>
              <option value="COBRO">Cobros</option>
              <option value="ENTREGA">Entregas</option>
              <option value="RENDICION">Rendiciones</option>
            </select>
            <select
              value={filtroChoferHist}
              onChange={(e) => setFiltroChoferHist(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferesDisponiblesHist.map((ch) => (
                <option key={ch} value={ch}>{ch}</option>
              ))}
            </select>
            <input
              type="date"
              value={filtroFechaInicioHist}
              onChange={(e) => setFiltroFechaInicioHist(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="date"
              value={filtroFechaFinHist}
              onChange={(e) => setFiltroFechaFinHist(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {cargandoHistorial ? (
            <SkeletonTable rows={5} cols={6} />
          ) : historialFiltrado.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
              <Clock className="w-10 h-10 text-slate-400 mx-auto mb-2 opacity-70" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No hay registros históricos con estos filtros
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {paginacionHistorial.itemsPaginados.map((it, idx) => (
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
                        {it.tipo_operacion} {it.metodo_pago ? `· ${normalizarMetodoPago(it.metodo_pago)}` : ""}
                      </span>
                      <StatusBadge estado={it.estado_revision_web || "APROBADO"} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Chofer: <strong>{it.chofer || "N/D"}</strong> | Revisado:{" "}
                      <span className="font-mono">{formatearFechaHora(it.fecha_revision || it.fecha_hora)}</span>
                      {it.revisado_por?.trim() ? ` por ${it.revisado_por.trim()}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
                      Bs. {Number(it.monto || 0).toFixed(2)}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => abrirModalRevision("historial", it)}
                      className="h-8 gap-1 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#1C96C5]" /> Ver detalle
                    </Button>
                  </div>
                </div>
              ))}
              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <PaginacionTabla {...paginacionHistorial} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL OBLIGATORIO DE REVISIÓN Y APROBACIÓN CON COMPROBANTE EMBEBIDO */}
      <Dialog open={Boolean(modalRevision)} onOpenChange={(open) => !open && setModalRevision(null)}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto p-5 bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              {infoModal?.titulo || "Detalle de Operación"}
            </DialogTitle>
          </DialogHeader>

          {infoModal && (
            <div className="space-y-3.5 text-xs pt-2">
              {/* Ficha completa de la operación */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Cliente / Destino</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{infoModal.cliente}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Chofer / Responsable</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{infoModal.chofer}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Fecha y Hora Exacta</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">{infoModal.fecha}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Sucursal / Ruta</span>
                  <span className="text-slate-800 dark:text-slate-200 font-medium">{infoModal.sucursal}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Método de Pago</span>
                  <span className="inline-flex mt-0.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-[#F0F9FF] dark:bg-sky-950/70 text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-sky-800">
                    {infoModal.metodo}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Monto Total</span>
                  <span className="font-mono font-bold text-base text-[#15803D] dark:text-[#4ADE80]">
                    Bs. {Number(infoModal.monto || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Referencia</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">{infoModal.referencia}</span>
                </div>
                {infoModal.aprobadoDespachoPor && (
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">
                      Aprobado en Despacho (Paso 1)
                    </span>
                    <span className="font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                      {infoModal.aprobadoDespachoPor}
                    </span>
                  </div>
                )}
                {infoModal.saldoPendiente != null && (
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Saldo Deudor Actual</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      Bs. {infoModal.saldoPendiente.toFixed(2)}
                    </span>
                  </div>
                )}
                {infoModal.diferencia != null && (
                  <div>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Diferencia Reportada</span>
                    <span className="font-mono font-bold text-[#B45309] dark:text-amber-300">
                      Bs. {infoModal.diferencia.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {infoModal.observacionOrigen && (
                <div className="p-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">
                    Observación del origen
                  </span>
                  <p className="text-slate-800 dark:text-slate-200 mt-0.5">{infoModal.observacionOrigen}</p>
                </div>
              )}

              {/* Ítems entregados / reintegrados */}
              {infoModal.items && infoModal.items.length > 0 && (
                <div className="space-y-1.5">
                  <span className="text-[11px] uppercase font-semibold text-slate-700 dark:text-slate-300 block">
                    {modalRevision?.tipo === "reintegro"
                      ? "Cuadre de Ítems Reintegrados vs Carga Inicial"
                      : "Ítems / Productos Registrados"}
                  </span>
                  <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5">Producto</th>
                          {modalRevision?.tipo === "reintegro" && (
                            <th className="px-2.5 py-1.5 text-center">Carga Inicial</th>
                          )}
                          <th className="px-2.5 py-1.5 text-center">
                            {modalRevision?.tipo === "reintegro" ? "Reintegrado" : "Cantidad"}
                          </th>
                          <th className="px-2.5 py-1.5 text-right">Importe</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {infoModal.items.map((it, i) => (
                          <tr key={i}>
                            <td className="px-2.5 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                              {it.nombre || it.NombreProducto || it.presentacion || it.Concepto || `Ítem #${i + 1}`}
                            </td>
                            {modalRevision?.tipo === "reintegro" && (
                              <td className="px-2.5 py-1.5 text-center font-mono text-slate-600 dark:text-slate-400">
                                {it.carga_inicial ?? it.cantidad_cargada ?? "-"}
                              </td>
                            )}
                            <td className="px-2.5 py-1.5 text-center font-mono font-bold text-slate-900 dark:text-slate-100">
                              {it.cantidad_reintegrada ?? it.cantidad ?? it.Cantidad ?? it.paquetes ?? 0}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                              Bs. {Number(it.subtotal ?? it.valor ?? it.Monto ?? 0).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Vista previa EMBEBIDA del comprobante (sin abrir otro modal aparte) */}
              {infoModal.urlComprobante ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                      Comprobante Adjunto (Vista Previa)
                    </span>
                    <a
                      href={infoModal.urlComprobante}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#0369A1] dark:text-[#38BDF8] hover:underline font-medium"
                    >
                      <ExternalLink className="w-3 h-3" /> Abrir tamaño completo
                    </a>
                  </div>
                  <div className="p-2 flex justify-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded max-h-[340px] overflow-auto">
                    <img
                      src={infoModal.urlComprobante}
                      alt="Comprobante de operación"
                      className="max-w-full max-h-[310px] rounded object-contain"
                    />
                  </div>
                </div>
              ) : (
                modalRevision?.tipo === "qr" && (
                  <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center gap-2 text-xs">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Este cobro QR / Transferencia no tiene imagen de comprobante adjunta.</span>
                  </div>
                )
              )}

              {/* Checkbox de diferencia para Reintegro Paso 2 */}
              {modalRevision?.tipo === "reintegro" && (
                <label className="flex items-center gap-2 p-2.5 rounded border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marcarDiferenciaReintegro}
                    onChange={(e) => setMarcarDiferenciaReintegro(e.target.checked)}
                    className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                    Marcar diferencia detectada en conciliación contable (faltante / sobrante)
                  </span>
                </label>
              )}

              {/* Observación de Auditoría */}
              {!infoModal.soloLectura && (
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Observación de Auditoría Contable:
                  </label>
                  <Input
                    placeholder="Detalle de verificación, número de extracto o motivo de observación..."
                    value={observacionRevision}
                    onChange={(e) => setObservacionRevision(e.target.value)}
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
              )}

              <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalRevision(null)}
                  className="h-8 px-3 text-xs rounded"
                >
                  Cerrar
                </Button>

                {!infoModal.soloLectura && (
                  <>
                    <Button
                      type="button"
                      disabled={procesandoRevision}
                      onClick={() => ejecutarResolucionModal(false)}
                      className="h-8 px-3 text-xs rounded bg-[#B91C1C] hover:bg-red-800 text-white font-medium border-0 gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Observar / Rechazar
                    </Button>
                    <Button
                      type="button"
                      disabled={procesandoRevision}
                      onClick={() => ejecutarResolucionModal(true)}
                      className="h-8 px-3 text-xs rounded bg-[#15803D] hover:bg-green-800 text-white font-medium border-0 gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {procesandoRevision ? "Procesando..." : infoModal.textoAprobar}
                    </Button>
                  </>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
