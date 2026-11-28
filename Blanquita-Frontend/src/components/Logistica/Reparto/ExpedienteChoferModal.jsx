import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  UserCheck,
  Truck,
  Boxes,
  Route,
  Receipt,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Eye,
  Plus,
  ArrowUp,
  ArrowDown,
  Lock,
  Printer,
  Calendar,
  DollarSign,
  QrCode,
  FileText,
  RotateCcw,
  Sparkles,
  MapPin,
  Store,
  X,
  PackageCheck,
  CreditCard,
  Banknote,
  Building2,
  ListOrdered,
  CheckCheck
} from "lucide-react";
import { ObtenerInventarioChofer } from "@/services/Logistica/InventarioComercialService";
import {
  ObtenerRutaDetalle,
  ResolverSolicitudCarga,
  RevisarOperacionRuta,
  FinalizarRutaAdmin,
  ObtenerAsignaciones,
  ListarSolicitudesCarga,
  ObtenerOperacionesAsignacion,
  AprobarTodasOperacionesAsignacion,
  AprobarPedidoCompletoAsignacion
} from "@/services/Logistica/RutaService";
import { useLogisticaEventos } from "@/services/Logistica/LogisticaSSEClient";
import { resolverRutaAprobacionesContabilidad } from "@/utils/rutasAprobaciones";

export default function ExpedienteChoferModal({
  abierto,
  onOpenChange,
  chofer = null,
  asignacion = null,
  fecha = null,
  usuario = null,
  alActualizar = null,
  onAbrirEditorParadas = null,
  tabInicial = "carga",
  focoId = null,
}) {
  const hoyStr = useMemo(() => new Date().toISOString().split("T")[0], []);
  const fechaEfectiva = fecha || hoyStr;

  const normalizarTab = useCallback((t) => {
    if (!t) return "carga";
    const s = String(t).toLowerCase();
    if (s.includes("cobro") || s.includes("entrega") || s.includes("aprob")) return "aprobaciones";
    if (s.includes("parada")) return "paradas";
    if (s.includes("cierre") || s.includes("rendicion")) return "cierre";
    return "carga";
  }, []);

  // Pestañas integradas del Expediente: 'carga' | 'paradas' | 'aprobaciones' | 'cierre'
  const [tabActivo, setTabActivo] = useState(() => normalizarTab(tabInicial));

  useEffect(() => {
    if (abierto && tabInicial) {
      setTabActivo(normalizarTab(tabInicial));
    }
  }, [abierto, tabInicial, normalizarTab]);

  // Identificación del Chofer y Asignación
  const idChofer =
    chofer?.IdUsuario ||
    chofer?.id_chofer ||
    asignacion?.IdUsuarioRepartidor ||
    (typeof chofer === "number" || typeof chofer === "string" ? Number(chofer) : null);

  const nombreChofer =
    chofer?.NombreCompleto ||
    asignacion?.NombreRepartidor ||
    "Chofer Repartidor";

  const idAsignacion =
    asignacion?.IdAsignacionRuta ||
    asignacion?.id_asignacion ||
    asignacion?.id_asignacion_ruta;

  const rutaVerContabilidad = useMemo(
    () =>
      resolverRutaAprobacionesContabilidad({
        esAdmin: Boolean(usuario?.IsAdmin),
        idRol: usuario?.IdRol,
        sucursal: asignacion?.IdSucursal || usuario?.IdSucursal,
        asignacion: idAsignacion,
        tab: "cobros_ruta",
      }),
    [usuario, asignacion, idAsignacion]
  );

  const nombreRuta =
    asignacion?.NombreRuta ||
    "Ruta Asignada";

  const idRuta =
    asignacion?.IdRutaDistribucion ||
    asignacion?.id_ruta;

  // Estados Tab 1: Carga y Stock
  const [inventarioCamion, setInventarioCamion] = useState([]);
  const [cargandoInventario, setCargandoInventario] = useState(false);
  const [solicitudCarga, setSolicitudCarga] = useState(null);
  const [itemsCargaAprobar, setItemsCargaAprobar] = useState([]);
  const [resolviendoCarga, setResolviendoCarga] = useState(false);
  const [modoAccionCarga, setModoAccionCarga] = useState(null); // 'OBSERVAR' | 'RECHAZAR' | null
  const [motivoAccionCarga, setMotivoAccionCarga] = useState("");
  const [obsCarga, setObsCarga] = useState("Verificado conforme por Supervisor");

  // Estados Tab 2: Paradas y Pedidos
  const [paradasRuta, setParadasRuta] = useState([]);
  const [cargandoParadas, setCargandoParadas] = useState(false);

  // Estados Tab 3: Entregas y Cobros
  const [operaciones, setOperaciones] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [resumenOperaciones, setResumenOperaciones] = useState(null);
  const [cargandoOperaciones, setCargandoOperaciones] = useState(false);
  const [aprobandoTodo, setAprobandoTodo] = useState(false);
  const [resolviendoOperacionId, setResolviendoOperacionId] = useState(null);
  const [modalObsOp, setModalObsOp] = useState(false);
  const [opSeleccionada, setOpSeleccionada] = useState(null);
  const [textoObsOp, setTextoObsOp] = useState("");
  const [modalRechazarOp, setModalRechazarOp] = useState(false);
  const [textoRechazarOp, setTextoRechazarOp] = useState("");

  const focoElementRef = useRef(null);

  // Estados Tab 4: Cierre de jornada
  const [finalizandoRuta, setFinalizandoRuta] = useState(false);
  const [obsCierre, setObsCierre] = useState("");
  const [rutaFinalizadaExitosa, setRutaFinalizadaExitosa] = useState(false);

  // -------------------------------------------------------------------------
  // 1. Cargar Datos del Chofer y Asignación
  // -------------------------------------------------------------------------
  const cargarInventarioYCarga = useCallback(async () => {
    if (!idChofer) return;
    try {
      setCargandoInventario(true);
      const [inv, solicitudes] = await Promise.all([
        ObtenerInventarioChofer(idChofer).catch(() => []),
        ListarSolicitudesCarga(null, "PENDIENTE").catch(() => [])
      ]);

      setInventarioCamion(Array.isArray(inv) ? inv : []);

      const listaSols = Array.isArray(solicitudes) ? solicitudes : solicitudes?.items || [];
      const solMatch = listaSols.find((s) => {
        const cId = s.id_chofer || s.chofer_id || s.IdUsuarioRepartidor;
        const aId = s.id_asignacion || s.id_asignacion_ruta || s.IdAsignacionRuta;
        return Number(cId) === Number(idChofer) || (idAsignacion && Number(aId) === Number(idAsignacion));
      });

      setSolicitudCarga(solMatch || null);

      if (solMatch) {
        const detalles = solMatch.detalles || solMatch.items || [];
        const itemsInit = detalles.map((d) => {
          const cantSol = Number(d.stock_adicional_solicitado ?? d.cantidad_solicitada ?? d.cantidad ?? 0);
          const cantAprobadaRaw = Number(d.stock_adicional_aprobado ?? 0);
          return {
            presentacion_id: d.id_presentacion || d.presentacion_id,
            nombre_producto: d.nombre_producto || `Presentación #${d.id_presentacion || d.presentacion_id}`,
            cantidad_solicitada: cantSol,
            cantidad_aprobada: cantAprobadaRaw > 0 ? cantAprobadaRaw : cantSol,
            unidad: d.unidad || "u"
          };
        });
        setItemsCargaAprobar(itemsInit);
      }
    } catch {
      // Sincronización silenciosa
    } finally {
      setCargandoInventario(false);
    }
  }, [idChofer, idAsignacion]);

  const cargarParadasYPedidos = useCallback(async () => {
    if (!idRuta && !asignacion?.Paradas) return;
    try {
      setCargandoParadas(true);
      let puntos = [];
      if (asignacion?.Paradas && asignacion.Paradas.length > 0) {
        puntos = asignacion.Paradas;
      } else if (idRuta) {
        const detalle = await ObtenerRutaDetalle(idRuta).catch(() => null);
        puntos = detalle?.PuntosVenta || [];
      }

      let paradasConfig = {};
      try {
        const guardado = localStorage.getItem("blanquita_paradas_config");
        if (guardado) paradasConfig = JSON.parse(guardado);
      } catch {}

      const paradasMapeadas = puntos.map((p, idx) => {
        const pvId = p.IdPuntoVenta || p.id_punto_venta;
        const cfg = paradasConfig[pvId] || {};
        return {
          IdPuntoVenta: pvId,
          NombreCliente: p.NombreCliente || p.Cliente || "Comercio",
          NombrePuntoVenta: p.NombrePuntoVenta || "",
          Direccion: p.Direccion || "",
          OrdenVisita: p.OrdenVisita || idx + 1,
          frecuencia: cfg.frecuencia || p.Frecuencia || "DIARIO",
          productosHabituales: cfg.productosHabituales || p.ProductosHabituales || "Papel Higiénico Clásico (20 paq), Servilletas (10 paq)",
          estadoVisita: p.EstadoVisita || p.Estado || (p.Entregado ? "Entregado" : "Pendiente")
        };
      });

      setParadasRuta(paradasMapeadas);
    } catch {
      // Sincronización silenciosa
    } finally {
      setCargandoParadas(false);
    }
  }, [idRuta, asignacion]);

  const cargarOperacionesChofer = useCallback(async () => {
    if (!idAsignacion) {
      setOperaciones([]);
      setPedidos([]);
      setResumenOperaciones(null);
      return;
    }
    try {
      setCargandoOperaciones(true);
      const res = await ObtenerOperacionesAsignacion(idAsignacion).catch(() => null);
      if (res) {
        setOperaciones(Array.isArray(res.operaciones) ? res.operaciones : []);
        setPedidos(Array.isArray(res.pedidos) ? res.pedidos : []);
        setResumenOperaciones(res.resumen || null);
      } else {
        setOperaciones([]);
        setPedidos([]);
        setResumenOperaciones(null);
      }
    } catch {
      setOperaciones([]);
      setPedidos([]);
      setResumenOperaciones(null);
    } finally {
      setCargandoOperaciones(false);
    }
  }, [idAsignacion]);

  useEffect(() => {
    if (!abierto) return;
    cargarInventarioYCarga();
    cargarParadasYPedidos();
    cargarOperacionesChofer();
  }, [abierto, cargarInventarioYCarga, cargarParadasYPedidos, cargarOperacionesChofer]);

  // Suscripción SSE reactiva en tiempo real sin perder foco ni scroll
  useLogisticaEventos({
    tipos: [
      "operacion_ruta_registrada",
      "ENTREGA_REGISTRADA",
      "COBRO_REGISTRADO",
      "SOLICITUD_CARGA",
      "solicitud_carga_recibida",
      "carga_camion_aprobada",
      "CARGA_APROBADA"
    ],
    onEvento: (datos) => {
      if (!abierto) return;
      const asigEvt = datos?.id_asignacion || datos?.asignacion_id || datos?.id_asignacion_ruta;
      if (asigEvt && idAsignacion && Number(asigEvt) === Number(idAsignacion)) {
        cargarOperacionesChofer();
        cargarInventarioYCarga();
      }
    }
  });

  // Scroll automático y suave hacia el elemento de foco si se solicitó
  useEffect(() => {
    if (tabActivo === "aprobaciones" && focoId && focoElementRef.current) {
      focoElementRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [tabActivo, focoId, operaciones]);

  // -------------------------------------------------------------------------
  // Métricas y Contadores Clave
  // -------------------------------------------------------------------------
  const pedidosPendientesCount = useMemo(() => {
    if (resumenOperaciones?.pedidos_pendientes != null) {
      return resumenOperaciones.pedidos_pendientes;
    }
    return pedidos.filter((p) => p.tiene_pendientes).length;
  }, [pedidos, resumenOperaciones]);

  const entregasPendientesCount = useMemo(() => {
    if (resumenOperaciones?.entregas_pendientes != null) {
      return resumenOperaciones.entregas_pendientes;
    }
    return pedidos.filter((p) => p.entrega && p.entrega.estado_revision_web === "PENDIENTE").length;
  }, [pedidos, resumenOperaciones]);

  const cobrosPendientesCount = useMemo(() => {
    if (resumenOperaciones?.cobros_pendientes != null) {
      return resumenOperaciones.cobros_pendientes;
    }
    let count = 0;
    pedidos.forEach((p) => {
      (p.cobros || []).forEach((c) => {
        if (c.estado_revision_web === "PENDIENTE") count++;
      });
    });
    return count;
  }, [pedidos, resumenOperaciones]);

  const operacionesPendientesCount = pedidosPendientesCount;

  const arqueo = useMemo(() => {
    if (resumenOperaciones) {
      return {
        ef: Number(resumenOperaciones.total_cobrado_efectivo || 0),
        qr: Number(resumenOperaciones.total_cobrado_qr || 0),
        totalCobrado: Number(resumenOperaciones.total_cobrado || 0),
        totalEntregado: Number(resumenOperaciones.total_entregado || 0),
        saldoPendiente: Number(resumenOperaciones.saldo_pendiente || 0)
      };
    }
    let ef = 0;
    let qr = 0;
    let totalCobrado = 0;
    let totalEntregado = 0;
    for (const op of operaciones) {
      const monto = Number(op.monto ?? 0);
      const tipo = String(op.tipo_operacion || "").toUpperCase();
      if (tipo === "COBRO") {
        totalCobrado += monto;
        const met = String(op.metodo_pago || "").toLowerCase();
        if (met.includes("qr") || met.includes("transferencia")) {
          qr += monto;
        } else {
          ef += monto;
        }
      } else if (tipo === "ENTREGA") {
        totalEntregado += monto;
      }
    }
    return {
      ef,
      qr,
      totalCobrado,
      totalEntregado,
      saldoPendiente: Math.max(0, totalEntregado - totalCobrado)
    };
  }, [operaciones, resumenOperaciones]);

  const listaPedidosRender = useMemo(() => {
    if (pedidos && pedidos.length > 0) return pedidos;
    if (!operaciones || operaciones.length === 0) return [];

    const map = new Map();
    for (const op of operaciones) {
      const pId = op.id_pedido || op.IdPedido || `GEN-${op.id_operacion || Math.random()}`;
      if (!map.has(pId)) {
        map.set(pId, {
          id_pedido: pId,
          numero_pedido: op.numero_pedido || `PED-${pId}`,
          cliente: {
            nombre: op.cliente || op.Cliente || "Cliente Final",
            direccion: op.direccion || op.Direccion || "",
            punto_venta: op.punto_venta || op.PuntoVenta || ""
          },
          monto_total: 0,
          saldo_restante: 0,
          tiene_pendientes: false,
          entrega: null,
          cobros: []
        });
      }
      const item = map.get(pId);
      const tipo = String(op.tipo_operacion || "").toUpperCase();
      const rev = (op.estado_revision_web || op.EstadoRevision || "PENDIENTE").toUpperCase();
      if (rev === "PENDIENTE") item.tiene_pendientes = true;

      if (tipo === "ENTREGA") {
        item.entrega = op;
        item.monto_total = Number(op.monto || op.TotalNeto || item.monto_total);
      } else {
        item.cobros.push(op);
      }
    }
    return Array.from(map.values());
  }, [pedidos, operaciones]);

  // -------------------------------------------------------------------------
  // Handlers Tab 1: Carga y Stock
  // -------------------------------------------------------------------------
  const handleAprobarCarga = async () => {
    const asigId = idAsignacion || solicitudCarga?.id_asignacion || solicitudCarga?.id_asignacion_ruta;
    if (!asigId) {
      toast.error("No se encontró ID de asignación para la carga");
      return;
    }
    try {
      setResolviendoCarga(true);
      const payload = itemsCargaAprobar.map((it) => ({
        presentacion_id: Number(it.presentacion_id),
        cantidad_aprobada: Number(it.cantidad_aprobada)
      }));

      await ResolverSolicitudCarga(asigId, {
        decision: "APROBADA",
        items: payload,
        items_aprobados: payload,
        observacion: obsCarga || "Carga física y stock de camión verificados por supervisor",
        usar_remanente: true
      });

      toast.success("Stock de camión aprobado y ruta habilitada para reparto");
      setSolicitudCarga(null);
      await cargarInventarioYCarga();

      window.dispatchEvent(new CustomEvent("blanquita:carga-actualizada", {
        detail: { idAsignacion: asigId, decision: "APROBADA" }
      }));

      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al aprobar carga");
    } finally {
      setResolviendoCarga(false);
    }
  };

  const handleAccionCarga = async (tipoAccion) => {
    const asigId = idAsignacion || solicitudCarga?.id_asignacion || solicitudCarga?.id_asignacion_ruta;
    if (!asigId) return;
    if (!motivoAccionCarga.trim()) {
      toast.error(`Ingresa el motivo para ${tipoAccion.toLowerCase()} la carga`);
      return;
    }
    try {
      setResolviendoCarga(true);
      await ResolverSolicitudCarga(asigId, {
        decision: tipoAccion,
        motivo: motivoAccionCarga.trim(),
        observacion: motivoAccionCarga.trim()
      });

      toast[tipoAccion === "OBSERVADA" ? "info" : "error"](`Solicitud de carga ${tipoAccion.toLowerCase()}`);
      setModoAccionCarga(null);
      setMotivoAccionCarga("");
      setSolicitudCarga(null);
      await cargarInventarioYCarga();

      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al procesar solicitud");
    } finally {
      setResolviendoCarga(false);
    }
  };

  // -------------------------------------------------------------------------
  // Handlers Tab 2: Cambiar Estado de Parada
  // -------------------------------------------------------------------------
  const cambiarEstadoParada = (index, nuevoEstado) => {
    setParadasRuta((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], estadoVisita: nuevoEstado };
      return copia;
    });
    toast.success(`Parada #${index + 1} marcada como: ${nuevoEstado}`);
  };

  // -------------------------------------------------------------------------
  // Handlers Tab 3: Entregas y Cobros
  // -------------------------------------------------------------------------
  const extraerIdOp = (op) => {
    if (!op) return null;
    const tipo = String(op.tipo_operacion || "entrega").toLowerCase();
    if (tipo === "cobro") {
      return op.id_pago || op.IdPagoPedido || String(op.id_operacion || "").replace(/^COB-/, "");
    }
    return op.id_pedido || op.IdPedido || String(op.id_operacion || "").replace(/^ENT-/, "");
  };

  const handleAprobarOp = async (op) => {
    const id = extraerIdOp(op);
    const tipo = String(op.tipo_operacion || "entrega").toLowerCase();
    try {
      await RevisarOperacionRuta(id, "APROBADO", "Aprobado por supervisor en Detalle de Ruta", tipo);
      toast.success(`Operación aprobada exitosamente`);
      await cargarOperacionesChofer();
      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al aprobar operación");
    }
  };

  const handleAprobarPedidoCompleto = async (idPedido) => {
    if (!idAsignacion || !idPedido) return;
    try {
      setResolviendoOperacionId(`PED-${idPedido}`);
      const res = await AprobarPedidoCompletoAsignacion(idAsignacion, idPedido);
      toast.success(res?.mensaje || `Pedido #${idPedido} aprobado completamente (entrega y cobros)`);
      await cargarOperacionesChofer();
      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || `Error al aprobar pedido #${idPedido}`);
    } finally {
      setResolviendoOperacionId(null);
    }
  };

  const handleAprobarTodo = async () => {
    if (!idAsignacion) return;
    try {
      setAprobandoTodo(true);
      const res = await AprobarTodasOperacionesAsignacion(idAsignacion);
      toast.success(res?.mensaje || "Operaciones pendientes aprobadas con éxito");
      await cargarOperacionesChofer();
      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al aprobar operaciones masivamente");
    } finally {
      setAprobandoTodo(false);
    }
  };

  const confirmarObservarOp = async () => {
    if (!opSeleccionada || !textoObsOp.trim()) {
      toast.error("Ingresa el motivo de la observación");
      return;
    }
    const id = extraerIdOp(opSeleccionada);
    const tipo = String(opSeleccionada.tipo_operacion || "entrega").toLowerCase();
    try {
      await RevisarOperacionRuta(id, "OBSERVADO", textoObsOp.trim(), tipo);
      toast.info(`Operación marcada como OBSERVADA`);
      setModalObsOp(false);
      setTextoObsOp("");
      await cargarOperacionesChofer();
      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al observar operación");
    }
  };

  const confirmarRechazarOp = async () => {
    if (!opSeleccionada || !textoRechazarOp.trim()) {
      toast.error("Ingresa el motivo del rechazo");
      return;
    }
    const id = extraerIdOp(opSeleccionada);
    const tipo = String(opSeleccionada.tipo_operacion || "entrega").toLowerCase();
    try {
      await RevisarOperacionRuta(id, "RECHAZADO", textoRechazarOp.trim(), tipo);
      toast.error(`Operación RECHAZADA`);
      setModalRechazarOp(false);
      setTextoRechazarOp("");
      await cargarOperacionesChofer();
      if (alActualizar) alActualizar();
    } catch (err) {
      toast.error(err.message || "Error al rechazar operación");
    }
  };

  // -------------------------------------------------------------------------
  // Handlers Tab 4: Cierre de jornada
  // -------------------------------------------------------------------------
  const handleFinalizarRutaChofer = async () => {
    if (operacionesPendientesCount > 0) {
      toast.error(`No es posible finalizar: quedan ${operacionesPendientesCount} operaciones pendientes por aprobar`);
      return;
    }
    if (!idAsignacion) {
      toast.error("No se localizó la asignación activa de la ruta");
      return;
    }

    try {
      setFinalizandoRuta(true);
      await FinalizarRutaAdmin(
        idAsignacion,
        obsCierre || `Ruta de ${nombreChofer} finalizada y conciliada conforme por supervisor`,
        "APROBADA"
      );
      toast.success(`Ruta de ${nombreChofer} finalizada con éxito`);
      setRutaFinalizadaExitosa(true);

      if (alActualizar) alActualizar();
      if (onOpenChange) onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al finalizar la ruta");
    } finally {
      setFinalizandoRuta(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="max-w-none sm:max-w-[min(1200px,96vw)] w-[min(1200px,96vw)] max-h-[min(92vh,900px)] h-[min(92vh,900px)] flex flex-col p-0 overflow-hidden bg-white dark:bg-slate-900 shadow-md rounded-md border border-slate-200 dark:border-slate-800">
        {/* Cabecera Limpia */}
        <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 px-6 py-4 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="p-2.5 bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 rounded text-[#1C96C5] dark:text-[#38BDF8] shrink-0 mt-0.5">
                <Truck className="h-6 w-6 shrink-0" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <DialogTitle className="text-lg font-bold leading-tight text-slate-900 dark:text-slate-100">
                    Detalle de Ruta y Despacho
                  </DialogTitle>
                  <Badge variant="outline" className="bg-sky-50 dark:bg-sky-950/70 text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-700 text-xs px-2.5 py-0.5 font-bold">
                    {nombreChofer}
                  </Badge>
                  <Badge variant="outline" className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 text-xs px-2.5 py-0.5 font-mono">
                    {nombreRuta}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 flex-wrap text-xs text-slate-600 dark:text-slate-400 mt-1">
                  <span className="font-mono flex items-center gap-1 text-slate-600 dark:text-slate-400">
                    <Calendar className="h-3.5 w-3.5 text-[#1C96C5]" />
                    {fechaEfectiva}
                  </span>
                  <span>•</span>
                  <span>Estado: <strong className={asignacion?.Estado === "Finalizada" || rutaFinalizadaExitosa ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400 font-bold"}>
                    {rutaFinalizadaExitosa ? "Finalizada" : asignacion?.Estado || "En Reparto"}
                  </strong></span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {operacionesPendientesCount > 0 ? (
                <Badge variant="outline" className="border-amber-400 dark:border-amber-700 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/70 text-xs px-3 py-1 font-semibold flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 animate-pulse text-amber-600 dark:text-amber-400" />
                  <span>{operacionesPendientesCount} por aprobar</span>
                </Badge>
              ) : (
                <Badge variant="outline" className="border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 text-xs px-3 py-1 font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Verificación al día</span>
                </Badge>
              )}

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="p-1.5 rounded text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ml-2 cursor-pointer"
                aria-label="Cerrar modal"
              >
                <X className="h-5 w-5 shrink-0" />
              </button>
            </div>
          </div>

          {/* Franja Superior de Resumen de KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="bg-slate-50/80 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded px-3 py-2 flex flex-col justify-between">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Total entregado</span>
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">Bs. {arqueo.totalEntregado.toFixed(2)}</span>
            </div>
            <div className="bg-emerald-50/60 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded px-3 py-2 flex flex-col justify-between">
              <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Efectivo cobrado</span>
              <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">Bs. {arqueo.ef.toFixed(2)}</span>
            </div>
            <div className="bg-sky-50/60 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 rounded px-3 py-2 flex flex-col justify-between">
              <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">QR / Transferencia</span>
              <span className="text-sm font-bold text-[#157A9E] dark:text-[#38BDF8] font-mono tabular-nums">Bs. {arqueo.qr.toFixed(2)}</span>
            </div>
            <div className="bg-amber-50/60 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 rounded px-3 py-2 flex flex-col justify-between">
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Diferencia vs esperado</span>
              <span className="text-sm font-bold text-amber-700 dark:text-amber-400 font-mono tabular-nums">Bs. {arqueo.saldoPendiente.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* Barra de Pestañas Limpias */}
        <div className="shrink-0 grid grid-cols-2 md:grid-cols-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/70 p-2 gap-2">
          <button
            type="button"
            onClick={() => setTabActivo("carga")}
            className={`w-full justify-center px-3 py-2 text-xs font-semibold rounded flex items-center gap-2 transition-all cursor-pointer ${
              tabActivo === "carga"
                ? "bg-[#1C96C5] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
            }`}
          >
            <Boxes className="h-4 w-4 shrink-0" />
            <span className="truncate">Carga y stock</span>
            {solicitudCarga && (
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTabActivo("paradas")}
            className={`w-full justify-center px-3 py-2 text-xs font-semibold rounded flex items-center gap-2 transition-all cursor-pointer ${
              tabActivo === "paradas"
                ? "bg-[#1C96C5] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
            }`}
          >
            <Route className="h-4 w-4 shrink-0" />
            <span className="truncate">Paradas</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono shrink-0 ${tabActivo === "paradas" ? "bg-slate-900/25 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"}`}>
              {paradasRuta.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTabActivo("aprobaciones")}
            className={`w-full justify-center px-3 py-2 text-xs font-semibold rounded flex items-center gap-2 transition-all cursor-pointer ${
              tabActivo === "aprobaciones"
                ? "bg-[#1C96C5] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
            }`}
          >
            <Receipt className="h-4 w-4 shrink-0" />
            <span className="truncate">Entregas y cobros</span>
            {operacionesPendientesCount > 0 ? (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-500 text-white shrink-0">
                {operacionesPendientesCount} por aprobar
              </span>
            ) : (
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 shrink-0">
                Al día
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTabActivo("cierre")}
            className={`w-full justify-center px-3 py-2 text-xs font-semibold rounded flex items-center gap-2 transition-all cursor-pointer ${
              tabActivo === "cierre"
                ? "bg-[#1C96C5] text-white"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
            }`}
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="truncate">Cierre de jornada</span>
            {(asignacion?.Estado === "Finalizada" || rutaFinalizadaExitosa) && (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
            )}
          </button>
        </div>

        {/* Cuerpo Scrollable con Contenido de las Pestañas */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30 dark:bg-slate-950/60">
          {/* ========================================================================= */}
          {/* PESTAÑA 1: CARGA Y STOCK */}
          {/* ========================================================================= */}
          {tabActivo === "carga" && (
            <div className="space-y-6">
              {solicitudCarga ? (
                <div className="bg-amber-50/70 dark:bg-amber-950/70 border-2 border-amber-300 dark:border-amber-700 rounded p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="p-2 bg-amber-500 text-white rounded shrink-0 mt-0.5">
                        <Boxes className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-amber-950 dark:text-amber-100 flex items-center gap-2">
                          <span>Solicitud de Carga Pendiente de Aprobación</span>
                          <Badge className="bg-amber-200 dark:bg-amber-900 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-700 text-[10px]">
                            {solicitudCarga.estado || "PENDIENTE"}
                          </Badge>
                        </h3>
                        <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                          El chofer solicitó stock adicional para atender la demanda de la jornada.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded border border-amber-200 dark:border-amber-800">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-amber-100/60 dark:bg-amber-900/80 text-amber-900 dark:text-amber-300 font-semibold border-b border-amber-200 dark:border-amber-800">
                        <tr>
                          <th className="py-2.5 px-3">Producto / Presentación</th>
                          <th className="py-2.5 px-3 text-right">Solicitado</th>
                          <th className="py-2.5 px-3 text-right">Aprobar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100 dark:divide-amber-900/60">
                        {itemsCargaAprobar.map((it, idx) => (
                          <tr key={idx} className="hover:bg-amber-50/40 dark:hover:bg-amber-950/50">
                            <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">
                              {it.nombre_producto}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-slate-700 dark:text-slate-300">
                              {it.cantidad_solicitada} {it.unidad}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <Input
                                type="number"
                                min="0"
                                value={it.cantidad_aprobada}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setItemsCargaAprobar((prev) => {
                                    const c = [...prev];
                                    c[idx].cantidad_aprobada = val;
                                    return c;
                                  });
                                }}
                                className="h-7 w-20 text-right font-mono text-xs ml-auto border-amber-300 dark:border-amber-700"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {modoAccionCarga && (
                    <div className="space-y-1.5 p-3 bg-white dark:bg-slate-900 rounded border border-amber-200 dark:border-amber-800">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Motivo para {modoAccionCarga === "OBSERVAR" ? "observar" : "rechazar"} la carga:
                      </label>
                      <Input
                        value={motivoAccionCarga}
                        onChange={(e) => setMotivoAccionCarga(e.target.value)}
                        placeholder={`Indica el motivo de la acción...`}
                        className="h-8 text-xs"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        onClick={handleAprobarCarga}
                        disabled={resolviendoCarga}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-8 px-4 gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Aprobar Carga de Camión</span>
                      </Button>

                      {!modoAccionCarga ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setModoAccionCarga("OBSERVAR")}
                            className="border-amber-400 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/80 text-xs h-8 cursor-pointer"
                          >
                            Observar
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setModoAccionCarga("RECHAZAR")}
                            className="border-rose-400 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/80 text-xs h-8 cursor-pointer"
                          >
                            Rechazar
                          </Button>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <Button
                            size="sm"
                            onClick={() => handleAccionCarga(modoAccionCarga === "OBSERVAR" ? "OBSERVADA" : "RECHAZADA")}
                            disabled={resolviendoCarga}
                            className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-8 cursor-pointer"
                          >
                            Confirmar {modoAccionCarga}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setModoAccionCarga(null);
                              setMotivoAccionCarga("");
                            }}
                            className="text-xs h-8 cursor-pointer"
                          >
                            Cancelar
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-emerald-50/70 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        Carga y Stock Verificados
                      </h4>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        No hay solicitudes de carga pendientes para este viaje. El inventario a bordo está cuadrado.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Stock a Bordo del Camión */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Boxes className="h-4 w-4 text-[#1C96C5]" />
                    <span>Stock a Bordo del Camión</span>
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={cargarInventarioYCarga}
                    disabled={cargandoInventario}
                    className="h-7 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 cursor-pointer"
                  >
                    <RotateCcw className={`h-3 w-3 mr-1 ${cargandoInventario ? "animate-spin" : ""}`} />
                    Actualizar
                  </Button>
                </div>

                {inventarioCamion.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
                    El chofer no tiene stock registrado a bordo del camión en este momento.
                  </div>
                ) : (
                  <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2.5 px-3">Producto</th>
                          <th className="py-2.5 px-3 text-right">Remanente Anterior</th>
                          <th className="py-2.5 px-3 text-right">Cargado Hoy</th>
                          <th className="py-2.5 px-3 text-right">Total a Bordo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {inventarioCamion.map((stk, idx) => {
                          const rem = Number(stk.cantidad_remanente || 0);
                          const act = Number(stk.cantidad_actual ?? stk.cantidad ?? 0);
                          const tot = act > 0 ? act : rem;
                          return (
                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800">
                              <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                {stk.nombre_producto || stk.producto || `Presentación #${stk.presentacion_id}`}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-500 dark:text-slate-400">
                                {rem} {stk.unidad || "u"}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-[#157A9E] dark:text-[#38BDF8] font-semibold">
                                {Math.max(0, tot - rem)} {stk.unidad || "u"}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                {tot} {stk.unidad || "u"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* PESTAÑA 2: PARADAS */}
          {/* ========================================================================= */}
          {tabActivo === "paradas" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 rounded">
                <div>
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <ListOrdered className="h-4 w-4 text-[#1C96C5]" />
                    <span>Paradas Programadas de la Ruta</span>
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    Lista de comercios programados con sus pedidos habituales y estado de entrega.
                  </p>
                </div>

                {onAbrirEditorParadas && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onAbrirEditorParadas(asignacion)}
                    className="h-8 text-xs border-sky-300 dark:border-sky-700 text-[#157A9E] dark:text-[#38BDF8] hover:bg-sky-50 dark:hover:bg-sky-950/50 gap-1.5 cursor-pointer"
                  >
                    <Route className="h-3.5 w-3.5 text-[#1C96C5]" />
                    <span>Abrir Editor de Paradas</span>
                  </Button>
                )}
              </div>

              {cargandoParadas ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Cargando paradas de la ruta...
                </div>
              ) : paradasRuta.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
                  No se encontraron paradas asignadas para esta ruta en el sistema.
                </div>
              ) : (
                <div className="space-y-2">
                  {paradasRuta.map((parada, idx) => {
                    const badgeColor =
                      parada.estadoVisita === "Entregado"
                        ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                        : parada.estadoVisita === "Rechazado"
                        ? "bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700";

                    return (
                      <div
                        key={idx}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-7 h-7 rounded bg-sky-100 dark:bg-sky-900/80 text-[#1C96C5] dark:text-[#38BDF8] border border-sky-200 dark:border-sky-800 font-bold text-xs flex items-center justify-center shrink-0">
                            #{parada.OrdenVisita}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                                {parada.NombreCliente}
                              </span>
                              {parada.NombrePuntoVenta && (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                  ({parada.NombrePuntoVenta})
                                </span>
                              )}
                              <Badge variant="outline" className={`text-[10px] px-1.5 py-0 border ${badgeColor}`}>
                                {parada.estadoVisita}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate">
                              <MapPin className="h-3 w-3 text-slate-400 dark:text-slate-500 shrink-0" />
                              <span>{parada.Direccion || "Sin dirección física registrada"}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 self-end md:self-center">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => cambiarEstadoParada(idx, "Entregado")}
                            className="h-7 text-xs text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/70 px-2 cursor-pointer"
                          >
                            Entregado
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => cambiarEstadoParada(idx, "Rechazado")}
                            className="h-7 text-xs text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/70 px-2 cursor-pointer"
                          >
                            Rechazado
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* PESTAÑA 3: ENTREGAS Y COBROS */}
          {/* ========================================================================= */}
          {tabActivo === "aprobaciones" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 rounded">
                <div>
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Receipt className="h-4 w-4 text-[#1C96C5]" />
                    <span>Auditoría de Entregas y Cobros por Pedido</span>
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    Vista de solo lectura. La aprobación de entregas y cobros corresponde exclusivamente a Contabilidad.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="border-sky-300 dark:border-sky-700 text-[#157A9E] dark:text-[#38BDF8] bg-sky-50 dark:bg-sky-950/70 text-xs font-semibold px-2.5 py-1">
                    {listaPedidosRender.length} pedidos en ruta
                  </Badge>

                  {rutaVerContabilidad && (
                    <a
                      href={rutaVerContabilidad}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-8 px-3"
                    >
                      Ver en Contabilidad
                    </a>
                  )}
                </div>
              </div>

              {cargandoOperaciones ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Cargando entregas y cobros de la asignación...
                </div>
              ) : listaPedidosRender.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
                  No hay operaciones registradas para esta asignación en la jornada seleccionada.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {listaPedidosRender.map((ped) => {
                    const cli = ped.cliente || {};
                    const entrega = ped.entrega;
                    const cobros = ped.cobros || [];
                    const revEntrega = (entrega?.estado_revision_web || "PENDIENTE").toUpperCase();
                    const esFoco = focoId && (
                      String(ped.id_pedido) === String(focoId) ||
                      String(ped.numero_pedido) === String(focoId) ||
                      cobros.some((c) => String(c.id_pago) === String(focoId) || String(c.id_operacion) === String(focoId)) ||
                      String(entrega?.id_operacion) === String(focoId)
                    );
                    const resolviendoEstePedido = resolviendoOperacionId === `PED-${ped.id_pedido}`;

                    return (
                      <div
                        key={ped.id_pedido}
                        id={`pedido-${ped.id_pedido}`}
                        data-foco={esFoco ? "true" : undefined}
                        ref={esFoco ? focoElementRef : null}
                        className={`bg-white dark:bg-slate-900 border rounded overflow-hidden transition-all ${
                          esFoco
                            ? "ring-2 ring-[#1C96C5] border-[#1C96C5] bg-sky-50/10 dark:bg-sky-950/50"
                            : ped.tiene_pendientes
                            ? "border-amber-300 dark:border-amber-700"
                            : "border-slate-200 dark:border-slate-800"
                        }`}
                      >
                        {/* Cabecera del Pedido con Datos del Cliente y Resumen */}
                        <div className="bg-slate-50/80 dark:bg-slate-800/70 px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge className="bg-[#1C96C5] text-white font-mono text-xs font-bold px-2 py-0.5">
                                #{ped.numero_pedido || ped.id_pedido}
                              </Badge>

                              <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">
                                {cli.nombre || "Cliente Final"}
                              </span>

                              {cli.documento && (
                                <span className="text-[10px] font-mono text-slate-600 dark:text-slate-300 bg-slate-200/60 dark:bg-slate-700/60 px-1.5 py-0.5 rounded">
                                  DOC: {cli.documento}
                                </span>
                              )}

                              {cli.punto_venta && (
                                <span className="text-[11px] text-[#157A9E] dark:text-[#38BDF8] bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 px-2 py-0.5 rounded font-medium">
                                  {cli.punto_venta}
                                </span>
                              )}

                              {esFoco && (
                                <Badge className="bg-amber-500 text-white text-[9px] font-bold">
                                  Enfoque notificación
                                </Badge>
                              )}
                            </div>

                            <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400 flex-wrap">
                              {cli.direccion && (
                                <span className="flex items-center gap-1 truncate max-w-xs">
                                  <MapPin className="h-3 w-3 text-slate-400 dark:text-slate-500 shrink-0" />
                                  <span className="truncate">{cli.direccion}</span>
                                </span>
                              )}
                              {cli.telefono && (
                                <span className="text-slate-600 dark:text-slate-400 font-mono">
                                  Tel: {cli.telefono}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 self-end md:self-center">
                            <div className="text-right">
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold uppercase">Total / Saldo</div>
                              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 font-mono">
                                Bs. {Number(ped.monto_total || 0).toFixed(2)}{" "}
                                <span className={Number(ped.saldo_restante || 0) > 0 ? "text-amber-700 dark:text-amber-400 font-bold" : "text-emerald-700 dark:text-emerald-400"}>
                                  (Saldo: Bs. {Number(ped.saldo_restante || 0).toFixed(2)})
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Sub-tarjetas internas: Fila de Entrega + Fila de Cobros */}
                        <div className="p-4 space-y-3">
                          {/* 1. Entrega Física */}
                          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="p-2 bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 rounded text-[#1C96C5] dark:text-[#38BDF8] shrink-0 mt-0.5">
                                <Truck className="h-4 w-4" />
                              </div>
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Entrega de mercadería</span>
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] px-1.5 py-0 border ${
                                      entrega?.estado_entrega === "ENTREGADO" || entrega?.estado_entrega === "COMPLETO"
                                        ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                                    }`}
                                  >
                                    {entrega?.estado_entrega || "PENDIENTE"}
                                  </Badge>
                                  {entrega?.fecha_entrega && (
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                                      {new Date(entrega.fecha_entrega).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                  {entrega?.observaciones_revision || "Verificación física de entrega de productos al cliente"}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                              <Badge
                                className={`text-xs px-2.5 py-0.5 font-semibold ${
                                  revEntrega === "APROBADO"
                                    ? "bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                                    : revEntrega === "OBSERVADO"
                                    ? "bg-amber-100 dark:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                                    : revEntrega === "RECHAZADO"
                                    ? "bg-rose-100 dark:bg-rose-900/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                                }`}
                              >
                                {revEntrega}
                              </Badge>
                              {rutaVerContabilidad && (
                                <a
                                  href={resolverRutaAprobacionesContabilidad({
                                    esAdmin: Boolean(usuario?.IsAdmin),
                                    idRol: usuario?.IdRol,
                                    sucursal: asignacion?.IdSucursal || usuario?.IdSucursal,
                                    asignacion: idAsignacion,
                                    tab: "entregas",
                                    foco: ped.id_pedido,
                                  })}
                                  className="text-[11px] font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline"
                                >
                                  Ver en Contabilidad
                                </a>
                              )}
                            </div>
                          </div>

                          {/* 2. Cobros Registrados */}
                          <div className="space-y-2">
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 px-1">
                              <Receipt className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>Cobros registrados para este pedido ({cobros.length}):</span>
                            </div>

                            {cobros.length === 0 ? (
                              <div className="p-3 bg-slate-50/70 dark:bg-slate-800/70 border border-dashed border-slate-200 dark:border-slate-800 rounded text-center text-xs text-slate-500 dark:text-slate-400">
                                Sin cobros registrados en ruta para este pedido (posible venta a crédito o saldo pendiente).
                              </div>
                            ) : (
                              cobros.map((cobro, cIdx) => {
                                const revCobro = (cobro.estado_revision_web || "PENDIENTE").toUpperCase();
                                const metCobro = String(cobro.metodo_pago || "Efectivo").toUpperCase();
                                const montoCobro = Number(cobro.monto || 0);

                                return (
                                  <div
                                    key={cobro.id_pago || cIdx}
                                    id={`cobro-${cobro.id_pago}`}
                                    className="bg-slate-50/40 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
                                  >
                                    <div className="flex items-start gap-3 min-w-0">
                                      <div className="p-2 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5">
                                        {metCobro.includes("QR") ? (
                                          <QrCode className="h-4 w-4" />
                                        ) : (
                                          <Banknote className="h-4 w-4" />
                                        )}
                                      </div>
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                            Cobro en {cobro.metodo_pago || "Efectivo"}
                                          </span>
                                          <Badge className="bg-emerald-100 dark:bg-emerald-900/80 text-emerald-900 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 font-mono text-xs font-bold px-2 py-0">
                                            Bs. {montoCobro.toFixed(2)}
                                          </Badge>
                                          {cobro.numero_referencia && (
                                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-1.5 py-0.5 rounded">
                                              Ref: {cobro.numero_referencia}
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                          <span>Registrado por chofer</span>
                                          {cobro.fecha_pago && (
                                            <span className="font-mono">
                                              • {new Date(cobro.fecha_pago).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                                      <Badge
                                        className={`text-xs px-2.5 py-0.5 font-semibold ${
                                          revCobro === "APROBADO"
                                            ? "bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
                                            : revCobro === "OBSERVADO"
                                            ? "bg-amber-100 dark:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                                            : revCobro === "RECHAZADO"
                                            ? "bg-rose-100 dark:bg-rose-900/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700"
                                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700"
                                        }`}
                                      >
                                        {revCobro}
                                      </Badge>
                                      {rutaVerContabilidad && (
                                        <a
                                          href={resolverRutaAprobacionesContabilidad({
                                            esAdmin: Boolean(usuario?.IsAdmin),
                                            idRol: usuario?.IdRol,
                                            sucursal: asignacion?.IdSucursal || usuario?.IdSucursal,
                                            asignacion: idAsignacion,
                                            tab: metCobro.includes("QR") ? "qr" : "cobros_ruta",
                                            foco: cobro.id_pago || cobro.id_operacion,
                                          })}
                                          className="text-[11px] font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline"
                                        >
                                          Ver en Contabilidad
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* PESTAÑA 4: CIERRE DE JORNADA */}
          {/* ========================================================================= */}
          {tabActivo === "cierre" && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-5 space-y-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[#1C96C5]" />
                  <span>Resumen de Cierre y Conciliación del Chofer</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Total ventas y entregas</span>
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono mt-0.5">Bs. {arqueo.totalEntregado.toFixed(2)}</p>
                  </div>
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded">
                    <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">Total cobrado rendido</span>
                    <p className="text-base font-bold text-emerald-700 dark:text-emerald-400 font-mono mt-0.5">Bs. {arqueo.totalCobrado.toFixed(2)}</p>
                  </div>
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 rounded">
                    <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">Diferencia pendiente</span>
                    <p className="text-base font-bold text-amber-700 dark:text-amber-400 font-mono mt-0.5">Bs. {arqueo.saldoPendiente.toFixed(2)}</p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Observaciones finales de cierre (opcional):
                  </label>
                  <Input
                    value={obsCierre}
                    onChange={(e) => setObsCierre(e.target.value)}
                    placeholder="Escribe comentarios sobre la jornada, rendición o novedades..."
                    className="h-9 text-xs"
                  />
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {operacionesPendientesCount > 0 ? (
                      <span className="text-amber-700 dark:text-amber-400 font-semibold">
                        Debes aprobar las {operacionesPendientesCount} operaciones antes de cerrar la jornada.
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        Todas las operaciones están aprobadas. Puedes proceder al cierre.
                      </span>
                    )}
                  </span>

                  <Button
                    size="sm"
                    onClick={handleFinalizarRutaChofer}
                    disabled={finalizandoRuta || operacionesPendientesCount > 0 || asignacion?.Estado === "Finalizada" || rutaFinalizadaExitosa}
                    className="bg-[#1C96C5] hover:bg-[#157A9E] text-white font-bold text-xs h-9 px-5 gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Finalizar y Liberar Chofer</span>
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal de Motivo de Observación */}
        {modalObsOp && (
          <Dialog open={modalObsOp} onOpenChange={setModalObsOp}>
            <DialogContent className="max-w-md bg-white dark:bg-slate-900 p-5 rounded-md border border-slate-200 dark:border-slate-800">
              <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Observar Operación
              </DialogTitle>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Ingresa el motivo por el cual esta operación queda observada:
              </p>
              <Input
                value={textoObsOp}
                onChange={(e) => setTextoObsOp(e.target.value)}
                placeholder="Motivo de la observación..."
                className="mt-3 text-xs"
              />
              <div className="mt-4 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setModalObsOp(false)} className="text-xs">
                  Cancelar
                </Button>
                <Button size="sm" onClick={confirmarObservarOp} className="bg-amber-600 hover:bg-amber-700 text-white text-xs">
                  Guardar Observación
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}

        {/* Modal de Motivo de Rechazo (Obligatorio) */}
        {modalRechazarOp && (
          <Dialog open={modalRechazarOp} onOpenChange={setModalRechazarOp}>
            <DialogContent className="max-w-md bg-white dark:bg-slate-900 p-5 rounded-md border border-slate-200 dark:border-slate-800">
              <DialogTitle className="text-sm font-bold text-rose-800 dark:text-rose-300">
                Rechazar Operación
              </DialogTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Ingresa obligatoriamente el motivo del rechazo para que el chofer sea notificado:
              </p>
              <Input
                value={textoRechazarOp}
                onChange={(e) => setTextoRechazarOp(e.target.value)}
                placeholder="Motivo del rechazo (obligatorio)..."
                className="mt-3 text-xs"
              />
              <div className="mt-4 flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setModalRechazarOp(false)} className="text-xs">
                  Cancelar
                </Button>
                <Button size="sm" onClick={confirmarRechazarOp} className="bg-rose-600 hover:bg-rose-700 text-white text-xs">
                  Confirmar Rechazo
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </DialogContent>
    </Dialog>
  );
}
