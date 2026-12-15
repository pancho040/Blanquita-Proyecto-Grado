import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import { formatearMoneda } from "@/utils/moneda";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  ActionButton,
  ConfirmDialog,
  KpiCard,
  KpiGrid,
  PageHeader,
  PaginacionTabla,
  RefreshButton,
  SectionCard,
  TabPills,
} from "@/components/common";
import { SkeletonTable } from "@/components/common/LoadingStates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ActivarGestionDefecto,
  ActualizarConfiguracionCuenta,
  ActualizarCuentaContable,
  CambiarEstadoPeriodo,
  CerrarGestion,
  ContabilizarBorrador,
  CrearAsientoManual,
  CrearCuentaContable,
  CrearGestion,
  DescargarReporteContable,
  GenerarAsientosHistoricos,
  ListarAsientos,
  ObtenerAsientoPorId,
  ObtenerAuxiliarRCV,
  ObtenerConfiguracionCuentas,
  ObtenerEstadosFinancieros,
  ObtenerGestiones,
  ObtenerLibroMayor,
  ObtenerPlanCuentas,
  ObtenerSumasYSaldos,
  RevertirAsiento,
} from "@/services/Contabilidad/contabilidadGeneralService";

const TABS = [
  { id: "diario", label: "Libro Diario y Asientos", icon: BookOpen },
  { id: "mayor", label: "Libro Mayor", icon: FileText },
  { id: "sumas", label: "Sumas y Saldos", icon: Scale },
  { id: "eeff", label: "Estados Financieros y RCV", icon: ShieldCheck },
  { id: "config", label: "Plan de Cuentas y Periodos", icon: Settings2 },
];

const TIPOS_COMPROBANTE = ["INGRESO", "EGRESO", "TRASPASO", "APERTURA", "AJUSTE", "CIERRE", "REVERSION"];
const ORIGENES_MODULO = [
  { value: "TODOS", label: "Todos los orígenes" },
  { value: "AUTOMATICO", label: "Solo automáticos del ERP" },
  { value: "MANUAL", label: "Solo manuales" },
  { value: "APERTURA", label: "Balance de Apertura" },
  { value: "VENTA", label: "Notas de Venta" },
  { value: "CXC_ABONO", label: "Cobros CxC" },
  { value: "CAJA_CHICA", label: "Caja Chica" },
  { value: "CXP_COMPRA", label: "Compras CxP" },
  { value: "CXP_PAGO", label: "Pagos a Proveedores" },
  { value: "PLANILLA", label: "Planillas RR.HH." },
  { value: "CAJA_MOVIMIENTO", label: "Caja y Bancos" },
];

const BADGE_ESTADO = {
  CONTABILIZADO: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  BORRADOR: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  ANULADO: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
  ABIERTO: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  CERRADO: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
  ABIERTA: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  CERRADA: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30",
};

function fmtFecha(v) {
  if (!v) return "-";
  const s = String(v).slice(0, 10);
  const parts = s.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : s;
}

function hoyISO() {
  const now = new Date();
  const off = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - off).toISOString().slice(0, 10);
}

export default function GestionContabilidadGeneral({ usuario }) {
  const { sucursal, setSucursal, sucursales, esMultisede } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [tabActiva, setTabActiva] = useState("diario");
  const [gestiones, setGestiones] = useState([]);
  const [idGestion, setIdGestion] = useState("");
  const [idPeriodo, setIdPeriodo] = useState("");
  const [planCuentas, setPlanCuentas] = useState([]);
  const [configCuentas, setConfigCuentas] = useState([]);

  // Libro Diario
  const [asientosData, setAsientosData] = useState({ items: [], total: 0, suma_debe: 0, suma_haber: 0 });
  const [cargandoDiario, setCargandoDiario] = useState(true);
  const [paginaDiario, setPaginaDiario] = useState(1);
  const [limiteDiario, setLimiteDiario] = useState(20);
  const [filtroTipo, setFiltroTipo] = useState("TODOS");
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [filtroOrigen, setFiltroOrigen] = useState("TODOS");
  const [filtroFechaIni, setFiltroFechaIni] = useState("");
  const [filtroFechaFin, setFiltroFechaFin] = useState("");
  const [busquedaInput, setBusquedaInput] = useState("");
  const [busquedaDebounced, setBusquedaDebounced] = useState("");

  // Detalle / Reversión / Nuevo Asiento
  const [asientoDetalle, setAsientoDetalle] = useState(null);
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [modalRevertirOpen, setModalRevertirOpen] = useState(false);
  const [motivoReversion, setMotivoReversion] = useState("");
  const [asientoARevertir, setAsientoARevertir] = useState(null);
  const [modalNuevoAsientoOpen, setModalNuevoAsientoOpen] = useState(false);
  const [busquedaCuentaModal, setBusquedaCuentaModal] = useState("");

  // Libro Mayor
  const [idCuentaMayor, setIdCuentaMayor] = useState("");
  const [busquedaCuentaMayor, setBusquedaCuentaMayor] = useState("");
  const [mayorData, setMayorData] = useState(null);
  const [cargandoMayor, setCargandoMayor] = useState(false);

  // Sumas y Saldos
  const [sumasData, setSumasData] = useState(null);
  const [cargandoSumas, setCargandoSumas] = useState(false);

  // Estados Financieros y RCV
  const [subTabEeff, setSubTabEeff] = useState("balance");
  const [eeffData, setEeffData] = useState(null);
  const [cargandoEeff, setCargandoEeff] = useState(false);
  const [fechaCorteEeff, setFechaCorteEeff] = useState("");
  const [tipoRcv, setTipoRcv] = useState("VENTAS");
  const [rcvData, setRcvData] = useState(null);
  const [cargandoRcv, setCargandoRcv] = useState(false);

  // Config: Gestiones, Plan de cuentas
  const [subTabConfig, setSubTabConfig] = useState("plan");
  const [busquedaPlan, setBusquedaPlan] = useState("");
  const [modalNuevaCuentaOpen, setModalNuevaCuentaOpen] = useState(false);
  const [formCuenta, setFormCuenta] = useState({
    Codigo: "",
    Nombre: "",
    TipoCuenta: "GASTO",
    PermiteMovimiento: true,
    Activa: true,
  });
  const [modalNuevaGestionOpen, setModalNuevaGestionOpen] = useState(false);
  const [formGestion, setFormGestion] = useState({
    Nombre: "",
    TipoEjercicio: "INDUSTRIAL_ABR_MAR",
    AnioInicio: new Date().getFullYear(),
    FechaInicio: "",
    FechaFin: "",
    EsPorDefecto: false,
    GenerarPeriodosMensuales: true,
  });

  // Confirmación global / Carga acciones
  const [procesandoAccion, setProcesandoAccion] = useState(false);
  const [confirmCierreOpen, setConfirmCierreOpen] = useState(false);

  // Formulario Nuevo Asiento Manual
  const [formAsiento, setFormAsiento] = useState({
    IdSucursal: 1,
    TipoComprobante: "TRASPASO",
    FechaAsiento: hoyISO(),
    Glosa: "",
    ConFactura: false,
    NumeroFactura: "",
    NitContraparte: "",
    RazonSocialContraparte: "",
    ContabilizarInmediato: true,
    Detalles: [
      { IdCuentaContable: "", GlosaLinea: "", Debe: "", Haber: "", ReferenciaDoc: "" },
      { IdCuentaContable: "", GlosaLinea: "", Debe: "", Haber: "", ReferenciaDoc: "" },
    ],
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setBusquedaDebounced(busquedaInput.trim());
      setPaginaDiario(1);
    }, 300);
    return () => clearTimeout(t);
  }, [busquedaInput]);

  const periodosGestionActiva = useMemo(() => {
    const g = gestiones.find((x) => String(x.IdGestion) === String(idGestion));
    return g?.Periodos || [];
  }, [gestiones, idGestion]);

  const cuentasMovimiento = useMemo(
    () => (planCuentas || []).filter((c) => c.Activa && c.PermiteMovimiento),
    [planCuentas]
  );

  const cuentasFiltradasModal = useMemo(() => {
    const q = busquedaCuentaModal.toLowerCase().trim();
    if (!q) return cuentasMovimiento;
    return cuentasMovimiento.filter(
      (c) => c.Codigo.toLowerCase().includes(q) || c.Nombre.toLowerCase().includes(q)
    );
  }, [cuentasMovimiento, busquedaCuentaModal]);

  const cuentasFiltradasMayor = useMemo(() => {
    const q = busquedaCuentaMayor.toLowerCase().trim();
    if (!q) return cuentasMovimiento;
    return cuentasMovimiento.filter(
      (c) => c.Codigo.toLowerCase().includes(q) || c.Nombre.toLowerCase().includes(q)
    );
  }, [cuentasMovimiento, busquedaCuentaMayor]);

  const planFiltrado = useMemo(() => {
    const q = busquedaPlan.toLowerCase().trim();
    if (!q) return planCuentas;
    return planCuentas.filter(
      (c) =>
        c.Codigo.toLowerCase().includes(q) ||
        c.Nombre.toLowerCase().includes(q) ||
        c.TipoCuenta.toLowerCase().includes(q)
    );
  }, [planCuentas, busquedaPlan]);

  const cargarCatalogosBase = useCallback(async (force = false) => {
    try {
      const [gData, pData, cData] = await Promise.all([
        ObtenerGestiones(force),
        ObtenerPlanCuentas({ forceRefresh: force }),
        ObtenerConfiguracionCuentas(force),
      ]);
      setGestiones(gData || []);
      setPlanCuentas(pData || []);
      setConfigCuentas(cData || []);

      if (!idGestion && Array.isArray(gData) && gData.length > 0) {
        const def = gData.find((g) => g.EsPorDefecto) || gData[0];
        setIdGestion(String(def.IdGestion));
      }
      if (!idCuentaMayor && Array.isArray(pData)) {
        const mov = pData.find((c) => c.PermiteMovimiento && c.Activa);
        if (mov) setIdCuentaMayor(String(mov.IdCuentaContable));
      }
    } catch (err) {
      toast.error(err?.message || "No se pudo cargar el plan de cuentas; contacte con soporte.");
    }
  }, [idGestion, idCuentaMayor]);

  useEffect(() => {
    cargarCatalogosBase(false);
  }, []);

  const cargarLibroDiario = useCallback(async (force = false) => {
    setCargandoDiario(true);
    try {
      const res = await ListarAsientos({
        idGestion: idGestion || undefined,
        idPeriodo: idPeriodo || undefined,
        idSucursal: sucursal,
        fechaInicio: filtroFechaIni || undefined,
        fechaFin: filtroFechaFin || undefined,
        tipoComprobante: filtroTipo,
        estado: filtroEstado,
        origenModulo: filtroOrigen,
        busqueda: busquedaDebounced || undefined,
        limit: limiteDiario,
        offset: (paginaDiario - 1) * limiteDiario,
        forceRefresh: force,
      });
      setAsientosData(res || { items: [], total: 0, suma_debe: 0, suma_haber: 0 });
    } catch (err) {
      toast.error(err?.message || "No se pudo consultar el Libro Diario; contacte con soporte.");
    } finally {
      setCargandoDiario(false);
    }
  }, [
    idGestion, idPeriodo, sucursal, filtroFechaIni, filtroFechaFin,
    filtroTipo, filtroEstado, filtroOrigen, busquedaDebounced, paginaDiario, limiteDiario,
  ]);

  const cargarLibroMayor = useCallback(async (force = false) => {
    if (!idCuentaMayor) return;
    setCargandoMayor(true);
    try {
      const res = await ObtenerLibroMayor({
        idCuenta: idCuentaMayor,
        idGestion: idGestion || undefined,
        fechaInicio: filtroFechaIni || undefined,
        fechaFin: filtroFechaFin || undefined,
        idSucursal: sucursal,
        forceRefresh: force,
      });
      setMayorData(res);
    } catch (err) {
      toast.error(err?.message || "No se pudo cargar el Libro Mayor; contacte con soporte.");
    } finally {
      setCargandoMayor(false);
    }
  }, [idCuentaMayor, idGestion, filtroFechaIni, filtroFechaFin, sucursal]);

  const cargarSumas = useCallback(async (force = false) => {
    setCargandoSumas(true);
    try {
      const res = await ObtenerSumasYSaldos({
        idGestion: idGestion || undefined,
        idPeriodo: idPeriodo || undefined,
        fechaInicio: filtroFechaIni || undefined,
        fechaFin: filtroFechaFin || undefined,
        idSucursal: sucursal,
        forceRefresh: force,
      });
      setSumasData(res);
    } catch (err) {
      toast.error(err?.message || "No se pudo calcular Sumas y Saldos; contacte con soporte.");
    } finally {
      setCargandoSumas(false);
    }
  }, [idGestion, idPeriodo, filtroFechaIni, filtroFechaFin, sucursal]);

  const cargarEeff = useCallback(async (force = false) => {
    setCargandoEeff(true);
    try {
      const res = await ObtenerEstadosFinancieros({
        idGestion: idGestion || undefined,
        idPeriodo: idPeriodo || undefined,
        fechaCorte: fechaCorteEeff || undefined,
        idSucursal: sucursal,
        forceRefresh: force,
      });
      setEeffData(res);
    } catch (err) {
      toast.error(err?.message || "No se pudieron obtener los Estados Financieros; contacte con soporte.");
    } finally {
      setCargandoEeff(false);
    }
  }, [idGestion, idPeriodo, fechaCorteEeff, sucursal]);

  const cargarRcv = useCallback(async (force = false) => {
    setCargandoRcv(true);
    try {
      const res = await ObtenerAuxiliarRCV({
        tipo: tipoRcv,
        fechaInicio: filtroFechaIni || undefined,
        fechaFin: filtroFechaFin || undefined,
        idSucursal: sucursal,
        forceRefresh: force,
      });
      setRcvData(res);
    } catch (err) {
      toast.error(err?.message || "No se pudo cargar el Auxiliar RCV; contacte con soporte.");
    } finally {
      setCargandoRcv(false);
    }
  }, [tipoRcv, filtroFechaIni, filtroFechaFin, sucursal]);

  useEffect(() => {
    if (tabActiva === "diario") cargarLibroDiario(false);
    else if (tabActiva === "mayor") cargarLibroMayor(false);
    else if (tabActiva === "sumas") cargarSumas(false);
    else if (tabActiva === "eeff") {
      cargarEeff(false);
      if (subTabEeff === "rcv") cargarRcv(false);
    }
  }, [tabActiva, subTabEeff, cargarLibroDiario, cargarLibroMayor, cargarSumas, cargarEeff, cargarRcv]);

  const refrescarTodo = () => {
    cargarCatalogosBase(true);
    if (tabActiva === "diario") cargarLibroDiario(true);
    if (tabActiva === "mayor") cargarLibroMayor(true);
    if (tabActiva === "sumas") cargarSumas(true);
    if (tabActiva === "eeff") {
      cargarEeff(true);
      if (subTabEeff === "rcv") cargarRcv(true);
    }
  };

  // Totales en vivo de formulario manual
  const totalesFormAsiento = useMemo(() => {
    const debe = formAsiento.Detalles.reduce((acc, l) => acc + (parseFloat(l.Debe) || 0), 0);
    const haber = formAsiento.Detalles.reduce((acc, l) => acc + (parseFloat(l.Haber) || 0), 0);
    return { debe, haber, diff: Math.abs(debe - haber) };
  }, [formAsiento.Detalles]);

  const manejarExportar = async (tipoReporte, formato, extra = {}) => {
    try {
      await DescargarReporteContable(tipoReporte, formato, {
        idGestion,
        idPeriodo,
        idCuenta: idCuentaMayor,
        fechaInicio: filtroFechaIni,
        fechaFin: filtroFechaFin,
        fechaCorte: fechaCorteEeff,
        tipoRcv,
        idSucursal: sucursal,
        ...extra,
      });
      toast.success(`Archivo ${formato.toUpperCase()} generado correctamente.`);
    } catch (err) {
      toast.error(err?.message || "No se pudo exportar el documento; contacte con soporte.");
    }
  };

  const abrirDetalleAsiento = async (idAsiento) => {
    try {
      const det = await ObtenerAsientoPorId(idAsiento);
      setAsientoDetalle(det);
      setModalDetalleOpen(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo abrir el comprobante.");
    }
  };

  const ejecutarContabilizarBorrador = async (idAsiento) => {
    setProcesandoAccion(true);
    try {
      await ContabilizarBorrador(idAsiento);
      toast.success("Asiento contabilizado correctamente.");
      cargarLibroDiario(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo contabilizar el asiento.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const ejecutarReversion = async (e) => {
    e.preventDefault();
    if (!asientoARevertir || motivoReversion.trim().length < 3) {
      toast.error("Indique el motivo de la reversión.");
      return;
    }
    setProcesandoAccion(true);
    try {
      const res = await RevertirAsiento(asientoARevertir.IdAsiento, motivoReversion.trim());
      toast.success(`Contraasiento generado: ${res?.contraasiento?.NumeroComprobante || ""}`);
      setModalRevertirOpen(false);
      setMotivoReversion("");
      setAsientoARevertir(null);
      cargarLibroDiario(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo generar el contraasiento.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const ejecutarHistoricos = async () => {
    setProcesandoAccion(true);
    try {
      const res = await GenerarAsientosHistoricos(sucursal);
      toast.success(`Sincronización contable completa: ${res.total_creados} asiento(s) generado(s).`);
      refrescarTodo();
    } catch (err) {
      toast.error(err?.message || "No se pudo contabilizar el historial operativo; contacte con soporte.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const guardarAsientoManual = async (e) => {
    e.preventDefault();
    const detalles = formAsiento.Detalles.map((d) => ({
      IdCuentaContable: Number(d.IdCuentaContable),
      GlosaLinea: d.GlosaLinea || undefined,
      Debe: parseFloat(d.Debe) || 0,
      Haber: parseFloat(d.Haber) || 0,
      ReferenciaDoc: d.ReferenciaDoc || undefined,
    }));

    if (detalles.some((d) => !d.IdCuentaContable || ((d.Debe > 0) === (d.Haber > 0)))) {
      toast.error("Cada línea requiere cuenta contable y un monto exclusivamente en Debe o en Haber.");
      return;
    }
    if (formAsiento.ContabilizarInmediato && (totalesFormAsiento.debe <= 0 || totalesFormAsiento.diff > 0.005)) {
      toast.error("El asiento debe cumplir partida doble exacta (Debe = Haber > 0).");
      return;
    }

    const sucFinal = sucursal && sucursal !== "todas" ? Number(sucursal) : Number(formAsiento.IdSucursal || 1);
    setProcesandoAccion(true);
    try {
      const res = await CrearAsientoManual({
        ...formAsiento,
        IdSucursal: sucFinal,
        Detalles: detalles,
      });
      toast.success(`Comprobante ${res.NumeroComprobante} registrado (${res.Estado}).`);
      setModalNuevoAsientoOpen(false);
      setFormAsiento({
        IdSucursal: sucFinal,
        TipoComprobante: "TRASPASO",
        FechaAsiento: hoyISO(),
        Glosa: "",
        ConFactura: false,
        NumeroFactura: "",
        NitContraparte: "",
        RazonSocialContraparte: "",
        ContabilizarInmediato: true,
        Detalles: [
          { IdCuentaContable: "", GlosaLinea: "", Debe: "", Haber: "", ReferenciaDoc: "" },
          { IdCuentaContable: "", GlosaLinea: "", Debe: "", Haber: "", ReferenciaDoc: "" },
        ],
      });
      cargarLibroDiario(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo guardar el comprobante contable.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const guardarNuevaCuenta = async (e) => {
    e.preventDefault();
    setProcesandoAccion(true);
    try {
      await CrearCuentaContable(formCuenta);
      toast.success("Cuenta contable registrada.");
      setModalNuevaCuentaOpen(false);
      setFormCuenta({ Codigo: "", Nombre: "", TipoCuenta: "GASTO", PermiteMovimiento: true, Activa: true });
      cargarCatalogosBase(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo crear la cuenta contable.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const toggleActivaCuenta = async (cta) => {
    try {
      await ActualizarCuentaContable(cta.IdCuentaContable, { Activa: !cta.Activa });
      toast.success(`Cuenta ${cta.Codigo} ${cta.Activa ? "desactivada" : "activada"}.`);
      cargarCatalogosBase(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo actualizar el estado de la cuenta.");
    }
  };

  const guardarNuevaGestion = async (e) => {
    e.preventDefault();
    setProcesandoAccion(true);
    try {
      const g = await CrearGestion(formGestion);
      toast.success(`Gestión '${g.Nombre}' creada con sus periodos.`);
      setModalNuevaGestionOpen(false);
      cargarCatalogosBase(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo crear la gestión fiscal.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const ejecutarCierreGestion = async () => {
    if (!idGestion) return;
    setProcesandoAccion(true);
    try {
      const sucCierre = sucursal && sucursal !== "todas" ? Number(sucursal) : 1;
      const res = await CerrarGestion(idGestion, { IdSucursal: sucCierre });
      toast.success(`Asiento de cierre ${res?.asiento_cierre?.NumeroComprobante || ""} contabilizado.`);
      setConfirmCierreOpen(false);
      refrescarTodo();
    } catch (err) {
      toast.error(err?.message || "No se pudo ejecutar el cierre de gestión.");
    } finally {
      setProcesandoAccion(false);
    }
  };

  const totalPaginasDiario = Math.max(1, Math.ceil((asientosData.total || 0) / limiteDiario));

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Contabilidad General"
        subtitulo="Libro Diario, Libro Mayor, Balance de Sumas y Saldos, Estados Financieros y Auxiliar RCV (Partida Doble)"
        sucursal={sucursal}
        setSucursal={(v) => {
          setSucursal(v);
          setPaginaDiario(1);
        }}
        permiteTodas={true}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={ejecutarHistoricos}
            disabled={procesandoAccion}
            title="Contabiliza ventas, cobros, planillas, caja chica y pagos que aún no tengan asiento"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${procesandoAccion ? "animate-spin" : ""}`} />
            Sincronizar Historial
          </Button>
          <ActionButton
            size="sm"
            onClick={() => setModalNuevoAsientoOpen(true)}
            icon={Plus}
          >
            Nuevo Asiento
          </ActionButton>
          <RefreshButton onClick={refrescarTodo} />
        </div>
      </PageHeader>

      <TabPills tabs={TABS} tabActiva={tabActiva} alCambiarTab={setTabActiva} variant="bar" />

      {/* ======================================================= */}
      {/* TAB 1: LIBRO DIARIO Y ASIENTOS                          */}
      {/* ======================================================= */}
      {tabActiva === "diario" && (
        <div className="space-y-4">
          <KpiGrid>
            <KpiCard
              titulo="Comprobantes Filtrados"
              valor={asientosData.total || 0}
              subtexto="Registros contables"
              icon={BookOpen}
            />
            <KpiCard
              titulo="Total Debe Contabilizado"
              valor={formatearMoneda(asientosData.suma_debe || 0)}
              subtexto="Suma débitos en periodo"
              icon={Scale}
            />
            <KpiCard
              titulo="Total Haber Contabilizado"
              valor={formatearMoneda(asientosData.suma_haber || 0)}
              subtexto="Suma créditos en periodo"
              icon={Scale}
            />
            <KpiCard
              titulo="Estado Partida Doble"
              valor={
                Math.abs((asientosData.suma_debe || 0) - (asientosData.suma_haber || 0)) < 0.05
                  ? "Cuadrado"
                  : "Revisar"
              }
              subtexto="Σ Debe = Σ Haber"
              icon={CheckCircle2}
            />
          </KpiGrid>

          <SectionCard
            titulo="Filtros y Exportación del Libro Diario"
            acciones={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => manejarExportar("diario", "pdf")}>
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  PDF Oficial
                </Button>
                <Button variant="outline" size="sm" onClick={() => manejarExportar("diario", "xlsx")}>
                  <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                  Excel
                </Button>
              </div>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Gestión Fiscal</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                  value={idGestion}
                  onChange={(e) => {
                    setIdGestion(e.target.value);
                    setIdPeriodo("");
                    setPaginaDiario(1);
                  }}
                >
                  <option value="">Todas las gestiones</option>
                  {gestiones.map((g) => (
                    <option key={g.IdGestion} value={g.IdGestion}>
                      {g.Nombre} ({g.Estado})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Periodo Mensual</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                  value={idPeriodo}
                  onChange={(e) => {
                    setIdPeriodo(e.target.value);
                    setPaginaDiario(1);
                  }}
                >
                  <option value="">Todo el año fiscal</option>
                  {periodosGestionActiva.map((p) => (
                    <option key={p.IdPeriodo} value={p.IdPeriodo}>
                      {p.Nombre} ({p.Estado})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Tipo Comprobante</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                  value={filtroTipo}
                  onChange={(e) => {
                    setFiltroTipo(e.target.value);
                    setPaginaDiario(1);
                  }}
                >
                  <option value="TODOS">Todos los tipos</option>
                  {TIPOS_COMPROBANTE.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Módulo Origen</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                  value={filtroOrigen}
                  onChange={(e) => {
                    setFiltroOrigen(e.target.value);
                    setPaginaDiario(1);
                  }}
                >
                  {ORIGENES_MODULO.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Estado</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                  value={filtroEstado}
                  onChange={(e) => {
                    setFiltroEstado(e.target.value);
                    setPaginaDiario(1);
                  }}
                >
                  <option value="TODOS">Todos</option>
                  <option value="CONTABILIZADO">CONTABILIZADO</option>
                  <option value="BORRADOR">BORRADOR</option>
                  <option value="ANULADO">ANULADO</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Desde</label>
                <Input
                  type="date"
                  value={filtroFechaIni}
                  onChange={(e) => {
                    setFiltroFechaIni(e.target.value);
                    setPaginaDiario(1);
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Hasta</label>
                <Input
                  type="date"
                  value={filtroFechaFin}
                  onChange={(e) => {
                    setFiltroFechaFin(e.target.value);
                    setPaginaDiario(1);
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Buscar Comprobante / Glosa</label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-[var(--text-secondary)]" />
                  <Input
                    className="pl-8"
                    placeholder="Ej. ING-2026, factura..."
                    value={busquedaInput}
                    onChange={(e) => setBusquedaInput(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {cargandoDiario ? (
              <SkeletonTable rows={6} />
            ) : (
              <>
                <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--surface-muted)] text-[var(--text-secondary)] text-xs uppercase">
                      <tr>
                        <th className="px-3 py-2.5 text-left">Fecha</th>
                        <th className="px-3 py-2.5 text-left">Comprobante</th>
                        <th className="px-3 py-2.5 text-left">Tipo</th>
                        <th className="px-3 py-2.5 text-left">Glosa y Cuentas</th>
                        <th className="px-3 py-2.5 text-left">Origen</th>
                        <th className="px-3 py-2.5 text-right">Debe (Bs.)</th>
                        <th className="px-3 py-2.5 text-right">Haber (Bs.)</th>
                        <th className="px-3 py-2.5 text-center">Estado</th>
                        <th className="px-3 py-2.5 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {(asientosData.items || []).length === 0 ? (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                            No existen asientos contables para los filtros seleccionados.
                          </td>
                        </tr>
                      ) : (
                        asientosData.items.map((a) => (
                          <tr key={a.IdAsiento} className="hover:bg-[var(--surface-muted)]/50 transition-colors align-top">
                            <td className="px-3 py-2.5 whitespace-nowrap text-[var(--text-primary)]">{fmtFecha(a.FechaAsiento)}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap font-mono text-xs font-semibold text-[var(--brand)]">
                              {a.NumeroComprobante}
                              {a.NombreSucursal && (
                                <div className="text-[10px] font-sans font-normal text-[var(--text-secondary)]">
                                  {a.NombreSucursal}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-xs font-medium">{a.TipoComprobante}</td>
                            <td className="px-3 py-2.5 min-w-[260px]">
                              <div className="font-medium text-[var(--text-primary)] line-clamp-2">{a.Glosa}</div>
                              <div className="mt-1 space-y-0.5 text-xs text-[var(--text-secondary)]">
                                {(a.Detalles || []).slice(0, 4).map((d) => (
                                  <div key={d.IdDetalleAsiento} className="flex justify-between gap-2 font-mono text-[11px]">
                                    <span className="truncate">
                                      {d.CodigoCuenta} {d.NombreCuenta}
                                    </span>
                                    <span className="shrink-0">
                                      {Number(d.Debe) > 0 ? `D ${formatearMoneda(d.Debe)}` : `H ${formatearMoneda(d.Haber)}`}
                                    </span>
                                  </div>
                                ))}
                                {(a.Detalles || []).length > 4 && (
                                  <div className="text-[11px] italic">+{a.Detalles.length - 4} líneas adicionales...</div>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-xs text-[var(--text-secondary)]">
                              {a.OrigenModulo}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right font-mono font-medium">
                              {formatearMoneda(a.TotalDebe)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right font-mono font-medium">
                              {formatearMoneda(a.TotalHaber)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-center">
                              <span className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded border ${BADGE_ESTADO[a.Estado] || ""}`}>
                                {a.Estado}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1">
                                <Button size="sm" variant="ghost" onClick={() => abrirDetalleAsiento(a.IdAsiento)} title="Ver comprobante">
                                  <FileText className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => manejarExportar("comprobante", "pdf", { idAsiento: a.IdAsiento })}
                                  title="Imprimir comprobante PDF"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </Button>
                                {a.Estado === "BORRADOR" && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => ejecutarContabilizarBorrador(a.IdAsiento)}
                                    title="Contabilizar borrador"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                  </Button>
                                )}
                                {a.Estado === "CONTABILIZADO" && a.TipoComprobante !== "REVERSION" && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      setAsientoARevertir(a);
                                      setMotivoReversion("");
                                      setModalRevertirOpen(true);
                                    }}
                                    title="Generar contraasiento de reversión"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5 text-rose-500" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <PaginacionTabla
                  paginaActual={paginaDiario}
                  totalPaginas={totalPaginasDiario}
                  totalItems={asientosData.total || 0}
                  pageSize={limiteDiario}
                  indiceInicio={Math.min(asientosData.total || 0, (paginaDiario - 1) * limiteDiario + 1)}
                  indiceFin={Math.min(asientosData.total || 0, paginaDiario * limiteDiario)}
                  puedeRetroceder={paginaDiario > 1}
                  puedeAvanzar={paginaDiario < totalPaginasDiario}
                  cambiarPagina={setPaginaDiario}
                  cambiarPageSize={(n) => {
                    setLimiteDiario(n);
                    setPaginaDiario(1);
                  }}
                />
              </>
            )}
          </SectionCard>
        </div>
      )}

      {/* ======================================================= */}
      {/* TAB 2: LIBRO MAYOR                                      */}
      {/* ======================================================= */}
      {tabActiva === "mayor" && (
        <SectionCard
          titulo="Libro Mayor Analítico por Cuenta Contable"
          acciones={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!idCuentaMayor} onClick={() => manejarExportar("mayor", "pdf")}>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                PDF Libro Mayor
              </Button>
              <Button variant="outline" size="sm" disabled={!idCuentaMayor} onClick={() => manejarExportar("mayor", "xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                Excel
              </Button>
            </div>
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
            <div className="md:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">Cuenta Contable</label>
              <Input
                placeholder="Filtrar código o nombre..."
                value={busquedaCuentaMayor}
                onChange={(e) => setBusquedaCuentaMayor(e.target.value)}
                className="mb-1"
              />
              <select
                className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm text-[var(--text-primary)]"
                value={idCuentaMayor}
                onChange={(e) => setIdCuentaMayor(e.target.value)}
              >
                {cuentasFiltradasMayor.map((c) => (
                  <option key={c.IdCuentaContable} value={c.IdCuentaContable}>
                    {c.Codigo} — {c.Nombre} ({c.Naturaleza})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Desde</label>
              <Input type="date" value={filtroFechaIni} onChange={(e) => setFiltroFechaIni(e.target.value)} />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Hasta</label>
              <Input type="date" value={filtroFechaFin} onChange={(e) => setFiltroFechaFin(e.target.value)} />
            </div>
          </div>

          {cargandoMayor ? (
            <SkeletonTable rows={6} />
          ) : mayorData ? (
            <div className="space-y-4">
              <KpiGrid>
                <KpiCard titulo="Saldo Inicial" valor={formatearMoneda(mayorData.saldo_inicial)} icon={BookOpen} />
                <KpiCard titulo="Movimientos Debe" valor={formatearMoneda(mayorData.total_debe)} icon={Scale} />
                <KpiCard titulo="Movimientos Haber" valor={formatearMoneda(mayorData.total_haber)} icon={Scale} />
                <KpiCard
                  titulo="Saldo Final"
                  valor={formatearMoneda(mayorData.saldo_final)}
                  subtexto={mayorData.cuenta?.Naturaleza}
                  icon={CheckCircle2}
                />
              </KpiGrid>

              <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Fecha</th>
                      <th className="px-3 py-2.5 text-left">Comprobante</th>
                      <th className="px-3 py-2.5 text-left">Sucursal</th>
                      <th className="px-3 py-2.5 text-left">Glosa / Concepto</th>
                      <th className="px-3 py-2.5 text-right">Debe (Bs.)</th>
                      <th className="px-3 py-2.5 text-right">Haber (Bs.)</th>
                      <th className="px-3 py-2.5 text-right">Saldo Corrido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {(mayorData.movimientos || []).length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                          Sin movimientos registrados en esta cuenta para los filtros activos.
                        </td>
                      </tr>
                    ) : (
                      mayorData.movimientos.map((m) => (
                        <tr key={m.IdDetalleAsiento} className="hover:bg-[var(--surface-muted)]/50">
                          <td className="px-3 py-2 whitespace-nowrap">{fmtFecha(m.FechaAsiento)}</td>
                          <td className="px-3 py-2 whitespace-nowrap font-mono text-xs text-[var(--brand)] font-semibold">
                            <button type="button" className="hover:underline cursor-pointer" onClick={() => abrirDetalleAsiento(m.IdAsiento)}>
                              {m.NumeroComprobante}
                            </button>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs text-[var(--text-secondary)]">{m.NombreSucursal || "Central"}</td>
                          <td className="px-3 py-2">{m.Glosa}</td>
                          <td className="px-3 py-2 text-right font-mono">{m.Debe > 0 ? formatearMoneda(m.Debe) : "-"}</td>
                          <td className="px-3 py-2 text-right font-mono">{m.Haber > 0 ? formatearMoneda(m.Haber) : "-"}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold">{formatearMoneda(m.SaldoCorrido)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </SectionCard>
      )}

      {/* ======================================================= */}
      {/* TAB 3: BALANCE DE COMPROBACIÓN DE SUMAS Y SALDOS        */}
      {/* ======================================================= */}
      {tabActiva === "sumas" && (
        <SectionCard
          titulo="Balance de Comprobación de Sumas y Saldos"
          acciones={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => manejarExportar("sumas-saldos", "pdf")}>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                PDF Oficial
              </Button>
              <Button variant="outline" size="sm" onClick={() => manejarExportar("sumas-saldos", "xlsx")}>
                <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                Excel
              </Button>
            </div>
          }
        >
          {cargandoSumas ? (
            <SkeletonTable rows={8} />
          ) : sumasData ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-muted)]">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Verificación de Equilibrio Contable:
                </span>
                <span className={`text-xs font-semibold ${sumasData.totales.cuadra_sumas && sumasData.totales.cuadra_saldos ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600"}`}>
                  {sumasData.totales.cuadra_sumas && sumasData.totales.cuadra_saldos
                    ? "CUADRADO — Sumas Iguales (Debe = Haber) y Saldos Iguales (Deudor = Acreedor)"
                    : "DESCUADRE DETECTADO"}
                </span>
              </div>

              <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Código</th>
                      <th className="px-3 py-2.5 text-left">Cuenta Contable</th>
                      <th className="px-3 py-2.5 text-left">Clase</th>
                      <th className="px-3 py-2.5 text-right">Suma Debe</th>
                      <th className="px-3 py-2.5 text-right">Suma Haber</th>
                      <th className="px-3 py-2.5 text-right">Saldo Deudor</th>
                      <th className="px-3 py-2.5 text-right">Saldo Acreedor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {sumasData.filas.map((f) => (
                      <tr key={f.IdCuentaContable} className="hover:bg-[var(--surface-muted)]/50">
                        <td className="px-3 py-2 font-mono text-xs font-semibold">{f.Codigo}</td>
                        <td className="px-3 py-2">{f.Nombre}</td>
                        <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{f.TipoCuenta}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatearMoneda(f.SumaDebe)}</td>
                        <td className="px-3 py-2 text-right font-mono">{formatearMoneda(f.SumaHaber)}</td>
                        <td className="px-3 py-2 text-right font-mono">{f.SaldoDeudor > 0 ? formatearMoneda(f.SaldoDeudor) : "-"}</td>
                        <td className="px-3 py-2 text-right font-mono">{f.SaldoAcreedor > 0 ? formatearMoneda(f.SaldoAcreedor) : "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[var(--surface-muted)] font-bold border-t-2 border-[var(--border-default)]">
                    <tr>
                      <td colSpan={3} className="px-3 py-2.5 text-right">TOTALES GENERALES (Bs.):</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(sumasData.totales.suma_debe)}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(sumasData.totales.suma_haber)}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(sumasData.totales.saldo_deudor)}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(sumasData.totales.saldo_acreedor)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : null}
        </SectionCard>
      )}

      {/* ======================================================= */}
      {/* TAB 4: ESTADOS FINANCIEROS Y AUXILIAR RCV               */}
      {/* ======================================================= */}
      {tabActiva === "eeff" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[var(--radius-card)]">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "balance", label: "Balance General" },
                { id: "resultados", label: "Estado de Resultados" },
                { id: "rcv", label: "Auxiliar RCV (SIAT)" },
              ].map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={subTabEeff === s.id ? "default" : "outline"}
                  onClick={() => setSubTabEeff(s.id)}
                >
                  {s.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {subTabEeff !== "rcv" && (
                <>
                  <Input
                    type="date"
                    className="w-40"
                    value={fechaCorteEeff}
                    onChange={(e) => setFechaCorteEeff(e.target.value)}
                    title="Fecha de corte"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => manejarExportar(subTabEeff === "balance" ? "balance-general" : "resultados", "pdf")}
                  >
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    PDF Oficial
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => manejarExportar(subTabEeff === "balance" ? "balance-general" : "resultados", "xlsx")}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                    Excel
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setConfirmCierreOpen(true)}>
                    <Lock className="h-3.5 w-3.5 mr-1.5" />
                    Asiento de Cierre
                  </Button>
                </>
              )}
              {subTabEeff === "rcv" && (
                <>
                  <select
                    className="h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                    value={tipoRcv}
                    onChange={(e) => setTipoRcv(e.target.value)}
                  >
                    <option value="VENTAS">RCV Ventas Facturadas</option>
                    <option value="COMPRAS">RCV Compras Facturadas</option>
                  </select>
                  <Button variant="outline" size="sm" onClick={() => manejarExportar("rcv", "pdf")}>
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    PDF RCV
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => manejarExportar("rcv", "xlsx")}>
                    <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" />
                    Excel RCV
                  </Button>
                </>
              )}
            </div>
          </div>

          {subTabEeff === "balance" && (
            cargandoEeff || !eeffData ? (
              <SkeletonTable rows={8} />
            ) : (
              <div className="space-y-4">
                <KpiGrid>
                  <KpiCard titulo="Total Activo" valor={formatearMoneda(eeffData.balance_general.total_activo)} icon={Scale} />
                  <KpiCard titulo="Total Pasivo" valor={formatearMoneda(eeffData.balance_general.total_pasivo)} icon={Scale} />
                  <KpiCard titulo="Total Patrimonio" valor={formatearMoneda(eeffData.balance_general.total_patrimonio)} icon={ShieldCheck} />
                  <KpiCard
                    titulo="Ecuación Contable"
                    valor={eeffData.balance_general.ecuacion_cuadrada ? "A = P + PN (OK)" : "Descuadre"}
                    subtexto={`Dif: ${formatearMoneda(eeffData.balance_general.diferencia_ecuacion)}`}
                    icon={CheckCircle2}
                  />
                </KpiGrid>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <SectionCard titulo="ACTIVO">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {eeffData.balance_general.activos.map((r) => (
                          <tr key={r.Codigo}>
                            <td className="py-2 font-mono text-xs text-[var(--text-secondary)] w-24">{r.Codigo}</td>
                            <td className="py-2">{r.Nombre}</td>
                            <td className="py-2 text-right font-mono font-medium">{formatearMoneda(r.Saldo)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t-2 border-[var(--border-default)] font-bold">
                        <tr>
                          <td colSpan={2} className="py-2.5">TOTAL ACTIVO (Bs.)</td>
                          <td className="py-2.5 text-right font-mono">{formatearMoneda(eeffData.balance_general.total_activo)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </SectionCard>

                  <SectionCard titulo="PASIVO Y PATRIMONIO NETO">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-[var(--border-default)]">
                        <tr className="bg-[var(--surface-muted)]/60 font-semibold">
                          <td colSpan={2} className="py-1.5 px-2 text-xs">PASIVO</td>
                          <td className="py-1.5 px-2 text-right font-mono text-xs">{formatearMoneda(eeffData.balance_general.total_pasivo)}</td>
                        </tr>
                        {eeffData.balance_general.pasivos.map((r) => (
                          <tr key={r.Codigo}>
                            <td className="py-2 font-mono text-xs text-[var(--text-secondary)] w-24">{r.Codigo}</td>
                            <td className="py-2">{r.Nombre}</td>
                            <td className="py-2 text-right font-mono">{formatearMoneda(r.Saldo)}</td>
                          </tr>
                        ))}
                        <tr className="bg-[var(--surface-muted)]/60 font-semibold">
                          <td colSpan={2} className="py-1.5 px-2 text-xs">PATRIMONIO NETO</td>
                          <td className="py-1.5 px-2 text-right font-mono text-xs">{formatearMoneda(eeffData.balance_general.total_patrimonio)}</td>
                        </tr>
                        {eeffData.balance_general.patrimonio.map((r) => (
                          <tr key={r.Codigo}>
                            <td className="py-2 font-mono text-xs text-[var(--text-secondary)] w-24">{r.Codigo}</td>
                            <td className="py-2">{r.Nombre}</td>
                            <td className="py-2 text-right font-mono">{formatearMoneda(r.Saldo)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t-2 border-[var(--border-default)] font-bold">
                        <tr>
                          <td colSpan={2} className="py-2.5">TOTAL PASIVO + PATRIMONIO (Bs.)</td>
                          <td className="py-2.5 text-right font-mono">{formatearMoneda(eeffData.balance_general.total_pasivo_patrimonio)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </SectionCard>
                </div>
              </div>
            )
          )}

          {subTabEeff === "resultados" && (
            cargandoEeff || !eeffData ? (
              <SkeletonTable rows={8} />
            ) : (
              <SectionCard titulo="Estado de Resultados del Ejercicio">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-[var(--border-default)]">
                    <tr className="bg-[var(--surface-muted)] font-semibold">
                      <td colSpan={2} className="py-2 px-3">INGRESOS OPERATIVOS</td>
                      <td className="py-2 px-3 text-right font-mono">{formatearMoneda(eeffData.estado_resultados.total_ingresos)}</td>
                    </tr>
                    {eeffData.estado_resultados.ingresos.map((r) => (
                      <tr key={r.Codigo}>
                        <td className="py-2 px-3 font-mono text-xs w-28">{r.Codigo}</td>
                        <td className="py-2 px-3">{r.Nombre}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatearMoneda(r.Saldo)}</td>
                      </tr>
                    ))}
                    <tr className="bg-[var(--surface-muted)] font-semibold">
                      <td colSpan={2} className="py-2 px-3">(-) COSTOS DE OPERACIÓN Y COMPRAS</td>
                      <td className="py-2 px-3 text-right font-mono">{formatearMoneda(eeffData.estado_resultados.total_costos)}</td>
                    </tr>
                    {eeffData.estado_resultados.costos.map((r) => (
                      <tr key={r.Codigo}>
                        <td className="py-2 px-3 font-mono text-xs w-28">{r.Codigo}</td>
                        <td className="py-2 px-3">{r.Nombre}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatearMoneda(r.Saldo)}</td>
                      </tr>
                    ))}
                    <tr className="bg-emerald-500/10 font-bold">
                      <td colSpan={2} className="py-2 px-3">UTILIDAD BRUTA</td>
                      <td className="py-2 px-3 text-right font-mono">{formatearMoneda(eeffData.estado_resultados.utilidad_bruta)}</td>
                    </tr>
                    <tr className="bg-[var(--surface-muted)] font-semibold">
                      <td colSpan={2} className="py-2 px-3">(-) GASTOS OPERATIVOS Y ADMINISTRATIVOS</td>
                      <td className="py-2 px-3 text-right font-mono">{formatearMoneda(eeffData.estado_resultados.total_gastos)}</td>
                    </tr>
                    {eeffData.estado_resultados.gastos.map((r) => (
                      <tr key={r.Codigo}>
                        <td className="py-2 px-3 font-mono text-xs w-28">{r.Codigo}</td>
                        <td className="py-2 px-3">{r.Nombre}</td>
                        <td className="py-2 px-3 text-right font-mono">{formatearMoneda(r.Saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-[var(--border-default)] font-bold bg-[var(--surface-muted)]">
                    <tr>
                      <td colSpan={2} className="py-3 px-3">RESULTADO NETO DEL EJERCICIO (Bs.)</td>
                      <td className="py-3 px-3 text-right font-mono text-base">
                        {formatearMoneda(eeffData.estado_resultados.resultado_ejercicio)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </SectionCard>
            )
          )}

          {subTabEeff === "rcv" && (
            <SectionCard titulo={`Registro Auxiliar de Compras y Ventas (RCV - ${tipoRcv})`}>
              {cargandoRcv ? (
                <SkeletonTable rows={6} />
              ) : (
                <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-3 py-2.5 text-left">Fecha</th>
                        <th className="px-3 py-2.5 text-left">N° Factura</th>
                        <th className="px-3 py-2.5 text-left">NIT / CI</th>
                        <th className="px-3 py-2.5 text-left">Razón Social</th>
                        <th className="px-3 py-2.5 text-left">Comprobante</th>
                        <th className="px-3 py-2.5 text-right">Importe Total</th>
                        <th className="px-3 py-2.5 text-right">IVA 13%</th>
                        <th className="px-3 py-2.5 text-right">Importe Neto 87%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {(rcvData?.filas || []).length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                            No existen asientos con factura registrados para {tipoRcv} en este filtro.
                          </td>
                        </tr>
                      ) : (
                        rcvData.filas.map((r) => (
                          <tr key={r.IdAsiento} className="hover:bg-[var(--surface-muted)]/50">
                            <td className="px-3 py-2">{fmtFecha(r.FechaAsiento)}</td>
                            <td className="px-3 py-2 font-mono">{r.NumeroFactura}</td>
                            <td className="px-3 py-2 font-mono">{r.NitContraparte}</td>
                            <td className="px-3 py-2">{r.RazonSocialContraparte}</td>
                            <td className="px-3 py-2 font-mono text-xs text-[var(--brand)]">{r.NumeroComprobante}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatearMoneda(r.ImporteTotal)}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatearMoneda(r.Iva13)}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatearMoneda(r.ImporteNeto)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {rcvData?.totales && (
                      <tfoot className="bg-[var(--surface-muted)] font-bold border-t-2 border-[var(--border-default)]">
                        <tr>
                          <td colSpan={5} className="px-3 py-2.5 text-right">TOTAL ({rcvData.totales.cantidad} facturas):</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(rcvData.totales.importe_total)}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(rcvData.totales.iva_13)}</td>
                          <td className="px-3 py-2.5 text-right font-mono">{formatearMoneda(rcvData.totales.importe_neto)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}

      {/* ======================================================= */}
      {/* TAB 5: PLAN DE CUENTAS, GESTIONES Y MAPEO AUTOMÁTICO    */}
      {/* ======================================================= */}
      {tabActiva === "config" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: "plan", label: "Plan de Cuentas", icon: BookOpen },
              { id: "gestiones", label: "Gestiones y Periodos Fiscales", icon: Calendar },
              { id: "mapeo", label: "Mapeo Automático por Evento", icon: SlidersHorizontal },
            ].map((s) => (
              <Button
                key={s.id}
                size="sm"
                variant={subTabConfig === s.id ? "default" : "outline"}
                onClick={() => setSubTabConfig(s.id)}
              >
                <s.icon className="h-3.5 w-3.5 mr-1.5" />
                {s.label}
              </Button>
            ))}
          </div>

          {subTabConfig === "plan" && (
            <SectionCard
              titulo="Plan de Cuentas Contable"
              acciones={
                <Button size="sm" onClick={() => setModalNuevaCuentaOpen(true)}>
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Nueva Cuenta
                </Button>
              }
            >
              <div className="mb-3 max-w-md relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-[var(--text-secondary)]" />
                <Input
                  className="pl-8"
                  placeholder="Buscar cuenta por código, nombre o tipo..."
                  value={busquedaPlan}
                  onChange={(e) => setBusquedaPlan(e.target.value)}
                />
              </div>

              <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2 text-left">Código</th>
                      <th className="px-3 py-2 text-left">Nombre de Cuenta</th>
                      <th className="px-3 py-2 text-left">Tipo</th>
                      <th className="px-3 py-2 text-left">Naturaleza</th>
                      <th className="px-3 py-2 text-center">Imputable</th>
                      <th className="px-3 py-2 text-center">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {planFiltrado.map((c) => (
                      <tr key={c.IdCuentaContable} className={!c.PermiteMovimiento ? "bg-[var(--surface-muted)]/40 font-semibold" : ""}>
                        <td className="px-3 py-2 font-mono text-xs">{c.Codigo}</td>
                        <td className="px-3 py-2" style={{ paddingLeft: `${Math.max(0, (c.Nivel - 1) * 14) + 12}px` }}>
                          {c.Nombre}
                        </td>
                        <td className="px-3 py-2 text-xs">{c.TipoCuenta}</td>
                        <td className="px-3 py-2 text-xs">{c.Naturaleza}</td>
                        <td className="px-3 py-2 text-center text-xs">{c.PermiteMovimiento ? "Analítica" : "Grupo"}</td>
                        <td className="px-3 py-2 text-center">
                          <Button size="sm" variant="ghost" onClick={() => toggleActivaCuenta(c)}>
                            <span className={`px-2 py-0.5 text-xs rounded border ${c.Activa ? BADGE_ESTADO.ABIERTO : BADGE_ESTADO.CERRADO}`}>
                              {c.Activa ? "Activa" : "Inactiva"}
                            </span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {subTabConfig === "gestiones" && (
            <SectionCard
              titulo="Gestiones Fiscales Configurables y Periodos Mensuales"
              acciones={
                <Button size="sm" onClick={() => setModalNuevaGestionOpen(true)}>
                  <Plus className="h-3.5 w-3.5 mr-1.5" />
                  Nueva Gestión Fiscal
                </Button>
              }
            >
              <div className="space-y-4">
                {gestiones.map((g) => (
                  <div key={g.IdGestion} className="p-4 border border-[var(--border-default)] rounded-[var(--radius-card)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)] flex items-center gap-2">
                          <span>{g.Nombre}</span>
                          {g.EsPorDefecto && (
                            <span className="px-2 py-0.5 text-[11px] rounded bg-[var(--brand)] text-[var(--brand-foreground)]">
                              Por Defecto
                            </span>
                          )}
                          <span className={`px-2 py-0.5 text-[11px] rounded border ${BADGE_ESTADO[g.Estado] || ""}`}>
                            {g.Estado}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Ejercicio: {g.TipoEjercicio} | Vigencia: {fmtFecha(g.FechaInicio)} al {fmtFecha(g.FechaFin)} | Asientos contabilizados: {g.TotalAsientos || 0}
                        </p>
                      </div>
                      {!g.EsPorDefecto && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              await ActivarGestionDefecto(g.IdGestion);
                              toast.success("Gestión activada por defecto.");
                              cargarCatalogosBase(true);
                            } catch (err) {
                              toast.error(err?.message || "No se pudo cambiar la gestión activa.");
                            }
                          }}
                        >
                          Definir como Activa
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                      {(g.Periodos || []).map((p) => (
                        <div
                          key={p.IdPeriodo}
                          className="p-2 rounded border border-[var(--border-default)] bg-[var(--surface-muted)]/40 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{p.Nombre}</div>
                            <div className="text-[11px] text-[var(--text-secondary)]">{p.CantidadAsientos || 0} asientos</div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            title={p.Estado === "ABIERTO" ? "Cerrar periodo" : "Reabrir periodo"}
                            onClick={async () => {
                              try {
                                const sig = p.Estado === "ABIERTO" ? "CERRADO" : "ABIERTO";
                                await CambiarEstadoPeriodo(p.IdPeriodo, sig);
                                toast.success(`${p.Nombre} actualizado a ${sig}.`);
                                cargarCatalogosBase(true);
                              } catch (err) {
                                toast.error(err?.message || "No se pudo cambiar el estado del periodo.");
                              }
                            }}
                          >
                            {p.Estado === "ABIERTO" ? (
                              <Unlock className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Lock className="h-3.5 w-3.5 text-rose-500" />
                            )}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {subTabConfig === "mapeo" && (
            <SectionCard titulo="Mapeo Automático de Eventos Operativos al Plan de Cuentas">
              <div className="overflow-x-auto border border-[var(--border-default)] rounded-[var(--radius-card)]">
                <table className="w-full text-sm">
                  <thead className="bg-[var(--surface-muted)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Clave del Evento</th>
                      <th className="px-3 py-2.5 text-left">Descripción</th>
                      <th className="px-3 py-2.5 text-left">Cuenta Contable Asignada</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {configCuentas.map((cfg) => (
                      <tr key={cfg.ClaveEvento}>
                        <td className="px-3 py-2 font-mono text-xs font-semibold">{cfg.ClaveEvento}</td>
                        <td className="px-3 py-2 text-xs text-[var(--text-secondary)]">{cfg.Descripcion}</td>
                        <td className="px-3 py-2 min-w-[260px]">
                          <select
                            className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                            value={cfg.IdCuentaContable}
                            onChange={async (e) => {
                              try {
                                await ActualizarConfiguracionCuenta(cfg.ClaveEvento, e.target.value);
                                toast.success(`Mapeo ${cfg.ClaveEvento} actualizado.`);
                                cargarCatalogosBase(true);
                              } catch (err) {
                                toast.error(err?.message || "No se pudo actualizar el mapeo.");
                              }
                            }}
                          >
                            {cuentasMovimiento.map((c) => (
                              <option key={c.IdCuentaContable} value={c.IdCuentaContable}>
                                {c.Codigo} — {c.Nombre}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* ======================================================= */}
      {/* MODAL DETALLE COMPROBANTE                               */}
      {/* ======================================================= */}
      <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              Comprobante Contable {asientoDetalle?.NumeroComprobante}
            </DialogTitle>
          </DialogHeader>
          {asientoDetalle && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded border border-[var(--border-default)] bg-[var(--surface-muted)]/40">
                <div><span className="text-xs text-[var(--text-secondary)] block">Fecha</span><strong>{fmtFecha(asientoDetalle.FechaAsiento)}</strong></div>
                <div><span className="text-xs text-[var(--text-secondary)] block">Tipo</span><strong>{asientoDetalle.TipoComprobante}</strong></div>
                <div><span className="text-xs text-[var(--text-secondary)] block">Estado</span><strong>{asientoDetalle.Estado}</strong></div>
                <div><span className="text-xs text-[var(--text-secondary)] block">Sucursal</span><strong>{asientoDetalle.NombreSucursal || "Central"}</strong></div>
              </div>
              <p className="text-[var(--text-primary)]"><strong>Glosa:</strong> {asientoDetalle.Glosa}</p>
              <div className="overflow-x-auto border border-[var(--border-default)] rounded">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--surface-muted)] uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2 text-left">#</th>
                      <th className="px-2.5 py-2 text-left">Código</th>
                      <th className="px-2.5 py-2 text-left">Cuenta</th>
                      <th className="px-2.5 py-2 text-left">Referencia / Línea</th>
                      <th className="px-2.5 py-2 text-right">Debe</th>
                      <th className="px-2.5 py-2 text-right">Haber</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {(asientoDetalle.Detalles || []).map((d) => (
                      <tr key={d.IdDetalleAsiento}>
                        <td className="px-2.5 py-2">{d.NroLinea}</td>
                        <td className="px-2.5 py-2 font-mono">{d.CodigoCuenta}</td>
                        <td className="px-2.5 py-2">{d.NombreCuenta}</td>
                        <td className="px-2.5 py-2 text-[var(--text-secondary)]">{d.GlosaLinea || d.ReferenciaDoc || "-"}</td>
                        <td className="px-2.5 py-2 text-right font-mono">{formatearMoneda(d.Debe)}</td>
                        <td className="px-2.5 py-2 text-right font-mono">{formatearMoneda(d.Haber)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-[var(--surface-muted)] font-bold">
                    <tr>
                      <td colSpan={4} className="px-2.5 py-2 text-right">TOTALES IGUALES:</td>
                      <td className="px-2.5 py-2 text-right font-mono">{formatearMoneda(asientoDetalle.TotalDebe)}</td>
                      <td className="px-2.5 py-2 text-right font-mono">{formatearMoneda(asientoDetalle.TotalHaber)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
          <DialogFooter>
            {asientoDetalle && (
              <Button variant="outline" onClick={() => manejarExportar("comprobante", "pdf", { idAsiento: asientoDetalle.IdAsiento })}>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Imprimir PDF
              </Button>
            )}
            <Button onClick={() => setModalDetalleOpen(false)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ======================================================= */}
      {/* MODAL NUEVO ASIENTO MANUAL                              */}
      {/* ======================================================= */}
      <Dialog open={modalNuevoAsientoOpen} onOpenChange={setModalNuevoAsientoOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuevo Comprobante Contable Manual</DialogTitle>
          </DialogHeader>
          <form onSubmit={guardarAsientoManual} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Tipo Comprobante</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                  value={formAsiento.TipoComprobante}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, TipoComprobante: e.target.value }))}
                >
                  {["TRASPASO", "INGRESO", "EGRESO", "APERTURA", "AJUSTE"].map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Fecha Asiento</label>
                <Input
                  type="date"
                  required
                  value={formAsiento.FechaAsiento}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, FechaAsiento: e.target.value }))}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Sucursal</label>
                <select
                  className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                  value={sucursal && sucursal !== "todas" ? sucursal : formAsiento.IdSucursal}
                  disabled={sucursal && sucursal !== "todas"}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, IdSucursal: Number(e.target.value) }))}
                >
                  {(sucursales || [{ id: 1, nombre: "Sucursal Central Sucre" }]).map((s) => (
                    <option key={s.id} value={s.id}>{s.nombre}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Glosa General del Comprobante</label>
              <Input
                required
                minLength={3}
                placeholder="Descripción contable de la operación..."
                value={formAsiento.Glosa}
                onChange={(e) => setFormAsiento((p) => ({ ...p, Glosa: e.target.value }))}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAsiento.ConFactura}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, ConFactura: e.target.checked }))}
                />
                Incluye Factura Fiscal (Auxiliar RCV)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAsiento.ContabilizarInmediato}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, ContabilizarInmediato: e.target.checked }))}
                />
                Contabilizar inmediatamente (exige Debe = Haber)
              </label>
            </div>

            {formAsiento.ConFactura && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded border border-[var(--border-default)] bg-[var(--surface-muted)]/40">
                <Input
                  placeholder="N° Factura"
                  value={formAsiento.NumeroFactura}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, NumeroFactura: e.target.value }))}
                />
                <Input
                  placeholder="NIT / CI Contraparte"
                  value={formAsiento.NitContraparte}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, NitContraparte: e.target.value }))}
                />
                <Input
                  placeholder="Razón Social"
                  value={formAsiento.RazonSocialContraparte}
                  onChange={(e) => setFormAsiento((p) => ({ ...p, RazonSocialContraparte: e.target.value }))}
                />
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Líneas del Asiento
                </span>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-[var(--text-secondary)]" />
                    <Input
                      className="pl-8 h-8 w-56 text-xs"
                      placeholder="Buscar cuenta en selector..."
                      value={busquedaCuentaModal}
                      onChange={(e) => setBusquedaCuentaModal(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setFormAsiento((p) => ({
                        ...p,
                        Detalles: [...p.Detalles, { IdCuentaContable: "", GlosaLinea: "", Debe: "", Haber: "", ReferenciaDoc: "" }],
                      }))
                    }
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Línea
                  </Button>
                </div>
              </div>

              {formAsiento.Detalles.map((linea, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-5">
                    <select
                      required
                      className="w-full h-9 px-2 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-xs"
                      value={linea.IdCuentaContable}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormAsiento((p) => {
                          const next = [...p.Detalles];
                          next[idx] = { ...next[idx], IdCuentaContable: val };
                          return { ...p, Detalles: next };
                        });
                      }}
                    >
                      <option value="">Seleccionar cuenta...</option>
                      {cuentasFiltradasModal.map((c) => (
                        <option key={c.IdCuentaContable} value={c.IdCuentaContable}>
                          {c.Codigo} — {c.Nombre}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-3">
                    <Input
                      placeholder="Detalle línea"
                      value={linea.GlosaLinea}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormAsiento((p) => {
                          const next = [...p.Detalles];
                          next[idx] = { ...next[idx], GlosaLinea: val };
                          return { ...p, Detalles: next };
                        });
                      }}
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Debe"
                      value={linea.Debe}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormAsiento((p) => {
                          const next = [...p.Detalles];
                          next[idx] = { ...next[idx], Debe: val, Haber: val ? "" : next[idx].Haber };
                          return { ...p, Detalles: next };
                        });
                      }}
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-1">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Haber"
                      value={linea.Haber}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormAsiento((p) => {
                          const next = [...p.Detalles];
                          next[idx] = { ...next[idx], Haber: val, Debe: val ? "" : next[idx].Debe };
                          return { ...p, Detalles: next };
                        });
                      }}
                    />
                    {formAsiento.Detalles.length > 2 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFormAsiento((p) => ({ ...p, Detalles: p.Detalles.filter((_, i) => i !== idx) }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between px-3 py-2 rounded border border-[var(--border-default)] bg-[var(--surface-muted)] text-xs font-semibold">
                <span>Total Debe: {formatearMoneda(totalesFormAsiento.debe)}</span>
                <span>Total Haber: {formatearMoneda(totalesFormAsiento.haber)}</span>
                <span className={totalesFormAsiento.diff < 0.005 && totalesFormAsiento.debe > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500"}>
                  Diferencia: {formatearMoneda(totalesFormAsiento.diff)}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalNuevoAsientoOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={procesandoAccion}>
                {formAsiento.ContabilizarInmediato ? "Registrar y Contabilizar" : "Guardar Borrador"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ======================================================= */}
      {/* MODAL REVERTIR ASIENTO                                  */}
      {/* ======================================================= */}
      <Dialog open={modalRevertirOpen} onOpenChange={setModalRevertirOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revertir Comprobante {asientoARevertir?.NumeroComprobante}</DialogTitle>
          </DialogHeader>
          <form onSubmit={ejecutarReversion} className="space-y-3 text-sm">
            <p className="text-[var(--text-secondary)]">
              Por integridad contable, los asientos contabilizados son inmutables. Se generará automáticamente un contraasiento con los importes invertidos.
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Motivo de la Reversión</label>
              <Input
                required
                minLength={3}
                placeholder="Ej. Corrección de importe o cuenta imputada"
                value={motivoReversion}
                onChange={(e) => setMotivoReversion(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalRevertirOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="destructive" disabled={procesandoAccion}>
                Generar Contraasiento
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ======================================================= */}
      {/* MODAL NUEVA CUENTA CONTABLE                             */}
      {/* ======================================================= */}
      <Dialog open={modalNuevaCuentaOpen} onOpenChange={setModalNuevaCuentaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Agregar Cuenta al Plan Contable</DialogTitle>
          </DialogHeader>
          <form onSubmit={guardarNuevaCuenta} className="space-y-3 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">Código Contable (Jerarquía por puntos)</label>
              <Input
                required
                placeholder="Ej. 5.2.2.07"
                value={formCuenta.Codigo}
                onChange={(e) => setFormCuenta((p) => ({ ...p, Codigo: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Nombre de la Cuenta</label>
              <Input
                required
                placeholder="Ej. Seguros de Flota y Planta"
                value={formCuenta.Nombre}
                onChange={(e) => setFormCuenta((p) => ({ ...p, Nombre: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Clase / Tipo</label>
              <select
                className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                value={formCuenta.TipoCuenta}
                onChange={(e) => setFormCuenta((p) => ({ ...p, TipoCuenta: e.target.value }))}
              >
                {["ACTIVO", "PASIVO", "PATRIMONIO", "INGRESO", "COSTO", "GASTO"].map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={formCuenta.PermiteMovimiento}
                onChange={(e) => setFormCuenta((p) => ({ ...p, PermiteMovimiento: e.target.checked }))}
              />
              Cuenta analítica imputable (permite movimientos)
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalNuevaCuentaOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={procesandoAccion}>Guardar Cuenta</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ======================================================= */}
      {/* MODAL NUEVA GESTIÓN FISCAL CONFIGURABLE                 */}
      {/* ======================================================= */}
      <Dialog open={modalNuevaGestionOpen} onOpenChange={setModalNuevaGestionOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva Gestión Fiscal Configurable</DialogTitle>
          </DialogHeader>
          <form onSubmit={guardarNuevaGestion} className="space-y-3 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">Nombre de la Gestión</label>
              <Input
                required
                placeholder="Ej. Gestión 2027-2028 (Industrial)"
                value={formGestion.Nombre}
                onChange={(e) => setFormGestion((p) => ({ ...p, Nombre: e.target.value }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tipo de Ejercicio Fiscal</label>
              <select
                className="w-full h-9 px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-card)] text-sm"
                value={formGestion.TipoEjercicio}
                onChange={(e) => setFormGestion((p) => ({ ...p, TipoEjercicio: e.target.value }))}
              >
                <option value="INDUSTRIAL_ABR_MAR">Industrial (Abril — Marzo · D.S. 24051 Art. 39)</option>
                <option value="COMERCIAL_ENE_DIC">Comercial (Enero — Diciembre)</option>
                <option value="PERSONALIZADO">Personalizado (Rango Libre)</option>
              </select>
            </div>
            {formGestion.TipoEjercicio !== "PERSONALIZADO" ? (
              <div>
                <label className="block text-xs font-medium mb-1">Año de Inicio</label>
                <Input
                  type="number"
                  min={2020}
                  max={2100}
                  value={formGestion.AnioInicio}
                  onChange={(e) => setFormGestion((p) => ({ ...p, AnioInicio: Number(e.target.value) }))}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium mb-1">Fecha Inicio</label>
                  <Input
                    type="date"
                    required
                    value={formGestion.FechaInicio}
                    onChange={(e) => setFormGestion((p) => ({ ...p, FechaInicio: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Fecha Fin</label>
                  <Input
                    type="date"
                    required
                    value={formGestion.FechaFin}
                    onChange={(e) => setFormGestion((p) => ({ ...p, FechaFin: e.target.value }))}
                  />
                </div>
              </div>
            )}
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={formGestion.EsPorDefecto}
                onChange={(e) => setFormGestion((p) => ({ ...p, EsPorDefecto: e.target.checked }))}
              />
              Establecer como gestión activa por defecto
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalNuevaGestionOpen(false)}>Cancelar</Button>
              <Button type="submit" disabled={procesandoAccion}>Crear Gestión</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        abierto={confirmCierreOpen}
        onCerrar={() => setConfirmCierreOpen(false)}
        titulo="Generar Asiento de Cierre de Gestión"
        mensaje="Se contabilizará el asiento de cierre trasladando los saldos de Ingresos, Costos y Gastos hacia la cuenta patrimonial Resultado de la Gestión (3.2.1.02) para la sede seleccionada."
        textoConfirmar="Contabilizar Cierre"
        variante="brand"
        cargando={procesandoAccion}
        onConfirmar={ejecutarCierreGestion}
      />
    </div>
  );
}
