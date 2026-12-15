import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  PageHeader,
  BranchFilter,
  PaginacionTabla,
  TabPills,
  StatusBadge,
  SelectField,
  SkeletonRow,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  PlusCircle,
  Plus,
  Lock,
  Unlock,
  History,
  Building2,
  Search,
  FileText,
  FileSpreadsheet,
  Eye,
  X,
  User,
  Calendar,
  CreditCard,
  ShieldCheck,
  Image as ImageIcon,
  Layers,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import ArqueoCajaModal from "./ArqueoCajaModal";
import ResumenCajaModal from "./ResumenCajaModal";
import ModalImportarExcel from "./ModalImportarExcel";
import ModalCuentasBancarias from "./ModalCuentasBancarias";
import { ImportarFlujoCaja } from "@/services/Contabilidad/importacionService";
import { usePaginacion } from "@/hooks/usePaginacion";
import {
  ObtenerCajaActual,
  ObtenerCajas,
  AperturarCaja,
  ObtenerMovimientosCaja,
  ObtenerDetalleMovimientoCaja,
  RegistrarMovimientoCaja,
  ObtenerCategoriasCaja,
  ObtenerCuentasBancarias,
} from "@/services/Contabilidad/tesoreriaService";
import { ObtenerClientesCxC } from "@/services/Contabilidad/cuentasCobrarService";
import { ObtenerEmpleados } from "@/services/RRHH/RRHHService";

const ORIGENES_MODULO = [
  { value: "TODOS", label: "Todos los orígenes" },
  { value: "COBRO_RUTA", label: "Cobro Ruta" },
  { value: "ABONO_CXC", label: "Abono CxC" },
  { value: "NOTA_VENTA", label: "Nota Venta" },
  { value: "CAJA_CHICA", label: "Caja Chica" },
  { value: "CXP", label: "CxP" },
  { value: "DISTRIBUIDOR", label: "Distribuidor" },
  { value: "MANUAL", label: "Manual" },
];

const ETIQUETA_ORIGEN = {
  COBRO_RUTA: "Cobro Ruta",
  ABONO_CXC: "Abono CxC",
  NOTA_VENTA: "Nota Venta",
  CAJA_CHICA: "Caja Chica",
  CXP: "CxP",
  DISTRIBUIDOR: "Distribuidor",
  MANUAL: "Manual",
};

function normalizarMetodoPago(metodo, nombreBanco = null) {
  const raw = String(metodo || "").trim().toLowerCase();
  if (raw.includes("qr") || raw.includes("transfer") || raw.includes("banco") || raw.includes("depósito") || raw.includes("deposito")) {
    return "QR / Transferencia";
  }
  if (raw.includes("mixto")) return "Mixto";
  if (raw.includes("efectivo")) return "Efectivo";
  if (nombreBanco) return "QR / Transferencia";
  return "Efectivo";
}

function normalizarOrigenKey(origen) {
  const raw = String(origen || "").trim().toUpperCase();
  if (!raw) return "MANUAL";
  if (raw.includes("RUTA") || raw.includes("COBRO")) return "COBRO_RUTA";
  if (raw.includes("CXC") || raw.includes("ABONO")) return "ABONO_CXC";
  if (raw.includes("NOTA") || raw.includes("VENTA")) return "NOTA_VENTA";
  if (raw.includes("CHICA") || raw.includes("VALE")) return "CAJA_CHICA";
  if (raw.includes("CXP") || raw.includes("PROVEEDOR")) return "CXP";
  if (raw.includes("DISTRIB")) return "DISTRIBUIDOR";
  return ETIQUETA_ORIGEN[raw] ? raw : "MANUAL";
}

function parsearDetalleJson(raw) {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function GestionCaja({ usuario, vistaInicial = "diario" }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    sucursales,
    esMultisede,
    cargando: cargandoAlcance,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const esModoTodas = sucursal === "todas";

  const [cajaActual, setCajaActual] = useState(null);
  const [movimientos, setMovimientos] = useState([]);
  const [cargandoMovs, setCargandoMovs] = useState(false);
  const [cajasHistorial, setCajasHistorial] = useState([]);

  // Catálogos auxiliares para filtros y formularios
  const [categorias, setCategorias] = useState([]);
  const [cuentasBancarias, setCuentasBancarias] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [usuariosFiltro, setUsuariosFiltro] = useState([]);

  // Modales
  const [modalAperturaOpen, setModalAperturaOpen] = useState(false);
  const [modalMovimientoOpen, setModalMovimientoOpen] = useState(false);
  const [modalArqueoOpen, setModalArqueoOpen] = useState(false);
  const [modalResumenOpen, setModalResumenOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [modalBancosOpen, setModalBancosOpen] = useState(false);

  // Modal Detalle Trazable de Movimiento
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [movimientoDetalle, setMovimientoDetalle] = useState(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);

  // Formulario Apertura
  const [saldoInicialApertura, setSaldoInicialApertura] = useState("0");
  const [obsApertura, setObsApertura] = useState("");
  const [guardandoApertura, setGuardandoApertura] = useState(false);

  // Formulario Movimiento
  const [tipoMov, setTipoMov] = useState("Ingreso");
  const [idCategoriaMov, setIdCategoriaMov] = useState("");
  const [idCuentaMov, setIdCuentaMov] = useState("");
  const [montoMov, setMontoMov] = useState("");
  const [glosaMov, setGlosaMov] = useState("");
  const [beneficiarioMov, setBeneficiarioMov] = useState("");
  const [numeroComprobanteMov, setNumeroComprobanteMov] = useState("");
  const [guardandoMov, setGuardandoMov] = useState(false);

  // Filtros Libro Diario
  const [filtroTipo, setFiltroTipo] = useState("TODOS");
  const [filtroMetodo, setFiltroMetodo] = useState("TODOS");
  const [filtroOrigen, setFiltroOrigen] = useState("TODOS");
  const [filtroCuenta, setFiltroCuenta] = useState("TODOS");
  const [filtroCliente, setFiltroCliente] = useState("TODOS");
  const [filtroChoferUsuario, setFiltroChoferUsuario] = useState("TODOS");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [filtroBusqueda, setFiltroBusqueda] = useState("");

  // Pestañas: únicamente Libro Diario e Historial de Cajas
  const [vistaActiva, setVistaActiva] = useState(
    vistaInicial === "historial" ? "historial" : "diario"
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam && ["diario", "historial"].includes(tabParam)) {
        setVistaActiva(tabParam);
      }
    }
  }, []);

  const hayFiltrosActivos = Boolean(
    filtroBusqueda.trim() ||
      filtroTipo !== "TODOS" ||
      filtroMetodo !== "TODOS" ||
      filtroOrigen !== "TODOS" ||
      filtroCuenta !== "TODOS" ||
      filtroCliente !== "TODOS" ||
      filtroChoferUsuario !== "TODOS" ||
      fechaDesde ||
      fechaHasta
  );

  const limpiarFiltros = () => {
    setFiltroBusqueda("");
    setFiltroTipo("TODOS");
    setFiltroMetodo("TODOS");
    setFiltroOrigen("TODOS");
    setFiltroCuenta("TODOS");
    setFiltroCliente("TODOS");
    setFiltroChoferUsuario("TODOS");
    setFechaDesde("");
    setFechaHasta("");
  };

  const cargarMovimientos = useCallback(
    async (idCaja = null) => {
      try {
        setCargandoMovs(true);
        const sid = sucursal && sucursal !== "todas" ? Number(sucursal) || null : null;
        // Si hay filtros de fecha/origen/cliente/usuario o modo consolidado, consultar histórico completo filtrado
        const usarTurnoActual =
          !esModoTodas &&
          !fechaDesde &&
          !fechaHasta &&
          filtroOrigen === "TODOS" &&
          filtroCliente === "TODOS" &&
          filtroChoferUsuario === "TODOS" &&
          idCaja;

        const data = await ObtenerMovimientosCaja({
          idAperturaCierre: usarTurnoActual ? idCaja : null,
          tipo: filtroTipo !== "TODOS" ? filtroTipo : null,
          idCuentaBancaria:
            filtroCuenta !== "TODOS" && filtroCuenta !== "EFECTIVO"
              ? Number(filtroCuenta)
              : null,
          idCliente: filtroCliente !== "TODOS" ? Number(filtroCliente) : null,
          idChofer: filtroChoferUsuario !== "TODOS" ? Number(filtroChoferUsuario) : null,
          idUsuario: filtroChoferUsuario !== "TODOS" ? Number(filtroChoferUsuario) : null,
          metodoPago: filtroMetodo !== "TODOS" ? filtroMetodo : null,
          origenModulo: filtroOrigen !== "TODOS" ? filtroOrigen : null,
          fechaDesde: fechaDesde || null,
          fechaHasta: fechaHasta || null,
          busqueda: filtroBusqueda.trim(),
          limit: 200,
          idSucursal: sid,
        });
        setMovimientos(Array.isArray(data) ? data : data?.items || []);
      } catch {
        toast.error("No se pudieron cargar los movimientos de caja. Intenta nuevamente o contacta a soporte.");
      } finally {
        setCargandoMovs(false);
      }
    },
    [
      sucursal,
      esModoTodas,
      filtroTipo,
      filtroCuenta,
      filtroCliente,
      filtroChoferUsuario,
      filtroMetodo,
      filtroOrigen,
      fechaDesde,
      fechaHasta,
      filtroBusqueda,
    ]
  );

  const cargarDatos = useCallback(async () => {
    try {
      const sid = sucursal && sucursal !== "todas" ? Number(sucursal) || null : null;
      const [cajaRes, catsRes, bancosRes, clientesRes, empleadosRes] = await Promise.all([
        sid ? ObtenerCajaActual(sid).catch(() => null) : Promise.resolve(null),
        ObtenerCategoriasCaja().catch(() => []),
        ObtenerCuentasBancarias().catch(() => []),
        ObtenerClientesCxC(sid).catch(() => []),
        ObtenerEmpleados("", "", true, sid).catch(() => []),
      ]);

      setCajaActual(cajaRes);
      setCategorias(Array.isArray(catsRes) ? catsRes : catsRes?.items || []);
      setCuentasBancarias(Array.isArray(bancosRes) ? bancosRes : bancosRes?.items || []);
      setClientes(Array.isArray(clientesRes) ? clientesRes : clientesRes?.items || []);
      setUsuariosFiltro(Array.isArray(empleadosRes) ? empleadosRes : empleadosRes?.items || []);
    } catch {
      toast.error("No se pudieron cargar los datos de caja. Intenta nuevamente o contacta a soporte.");
    }
  }, [sucursal]);

  useEffect(() => {
    if (!cargandoAlcance) {
      cargarDatos();
    }
  }, [sucursal, cargandoAlcance, cargarDatos]);

  useEffect(() => {
    if (cargandoAlcance) return;
    const timer = setTimeout(() => {
      cargarMovimientos(cajaActual?.IdAperturaCierre || null);
    }, 220);
    return () => clearTimeout(timer);
  }, [cargandoAlcance, cajaActual?.IdAperturaCierre, cargarMovimientos]);

  const recargarCuentasBancarias = useCallback(async () => {
    try {
      const bancosRes = await ObtenerCuentasBancarias(true);
      setCuentasBancarias(Array.isArray(bancosRes) ? bancosRes : bancosRes?.items || []);
    } catch {
      // Mantener lista actual si falla el refresco
    }
  }, []);

  const cargarHistorialCajas = useCallback(async () => {
    try {
      const sidNum = sucursal && sucursal !== "todas" ? Number(sucursal) || null : null;
      const data = await ObtenerCajas(50, 0, sidNum);
      setCajasHistorial(Array.isArray(data) ? data : data?.items || []);
    } catch {
      toast.error("No se pudo cargar el historial de cajas. Intenta nuevamente o contacta a soporte.");
    }
  }, [sucursal]);

  useEffect(() => {
    if (!cargandoAlcance && vistaActiva === "historial") {
      cargarHistorialCajas();
    }
  }, [sucursal, cargandoAlcance, vistaActiva, cargarHistorialCajas]);

  const abrirDetalleMovimiento = async (mov) => {
    setMovimientoDetalle(mov);
    setModalDetalleOpen(true);
    const idMov = mov?.IdMovimiento || mov?.IdMovimientoCaja || mov?.id;
    if (!idMov) return;
    try {
      setCargandoDetalle(true);
      const det = await ObtenerDetalleMovimientoCaja(idMov);
      if (det && typeof det === "object") {
        setMovimientoDetalle((prev) => ({ ...prev, ...det }));
      }
    } catch {
      // Se mantiene el detalle base ya cargado desde la fila
    } finally {
      setCargandoDetalle(false);
    }
  };

  const handleAperturar = async (e) => {
    e.preventDefault();
    if (esModoTodas) {
      toast.error("Selecciona una sucursal específica para aperturar caja.");
      return;
    }
    const monto = parseFloat(saldoInicialApertura);
    if (isNaN(monto) || monto < 0) {
      toast.error("El saldo inicial debe ser un número mayor o igual a 0.");
      return;
    }

    try {
      setGuardandoApertura(true);
      const sidNum = Number(sucursal) || 1;
      await AperturarCaja(
        {
          saldo_inicial: monto,
          observaciones_apertura: obsApertura.trim() || "Apertura de turno",
          id_sucursal: sidNum,
          IdSucursal: sidNum,
        },
        sidNum
      );
      toast.success("Caja abierta correctamente.");
      setModalAperturaOpen(false);
      setSaldoInicialApertura("0");
      setObsApertura("");
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo aperturar la caja. Intenta nuevamente o contacta a soporte.");
    } finally {
      setGuardandoApertura(false);
    }
  };

  const handleCrearMovimiento = async (e) => {
    e.preventDefault();
    const monto = parseFloat(montoMov);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingresa un monto válido mayor a 0.");
      return;
    }
    if (!idCategoriaMov) {
      toast.error("Selecciona una categoría contable.");
      return;
    }
    if (!glosaMov.trim()) {
      toast.error("Ingresa el concepto o glosa del movimiento.");
      return;
    }

    try {
      setGuardandoMov(true);
      await RegistrarMovimientoCaja({
        id_apertura_cierre: cajaActual?.IdAperturaCierre || null,
        tipo: tipoMov,
        id_categoria: parseInt(idCategoriaMov, 10),
        id_cuenta_bancaria: idCuentaMov ? parseInt(idCuentaMov, 10) : null,
        monto,
        glosa: glosaMov.trim(),
        beneficiario: beneficiarioMov.trim() || null,
        numero_comprobante: numeroComprobanteMov.trim() || null,
        respaldo: numeroComprobanteMov.trim() || null,
      });

      toast.success(`Movimiento de ${tipoMov.toLowerCase()} registrado correctamente.`);
      setModalMovimientoOpen(false);
      setMontoMov("");
      setGlosaMov("");
      setBeneficiarioMov("");
      setNumeroComprobanteMov("");
      setIdCategoriaMov("");
      setIdCuentaMov("");

      await cargarDatos();
      await cargarMovimientos(cajaActual?.IdAperturaCierre || null);
    } catch (err) {
      toast.error(err?.message || "No se pudo guardar el movimiento. Intenta nuevamente o contacta a soporte.");
    } finally {
      setGuardandoMov(false);
    }
  };

  // Filtrado de respaldo en cliente para garantizar consistencia inmediata
  const movimientosFiltrados = useMemo(() => {
    return (movimientos || []).filter((m) => {
      if (filtroTipo !== "TODOS" && m.Tipo !== filtroTipo) return false;

      if (filtroCuenta === "EFECTIVO") {
        if (m.IdCuentaBancaria) return false;
      } else if (filtroCuenta !== "TODOS") {
        if (String(m.IdCuentaBancaria) !== String(filtroCuenta)) return false;
      }

      if (filtroMetodo !== "TODOS") {
        const met = normalizarMetodoPago(m.MetodoPago || m.metodo_pago, m.NombreBanco);
        if (met !== filtroMetodo) return false;
      }

      if (filtroOrigen !== "TODOS") {
        const org = normalizarOrigenKey(m.origen_modulo || m.OrigenModulo || m.NombreCategoria);
        if (org !== filtroOrigen) return false;
      }

      if (filtroCliente !== "TODOS") {
        const idCli = m.id_cliente ?? m.IdCliente;
        if (idCli != null && String(idCli) !== String(filtroCliente)) return false;
      }

      if (filtroChoferUsuario !== "TODOS") {
        const idCh = m.id_chofer ?? m.IdChofer ?? m.IdUsuario ?? m.id_usuario;
        if (idCh != null && String(idCh) !== String(filtroChoferUsuario)) return false;
      }

      if (fechaDesde || fechaHasta) {
        const fechaMov = m.FechaMovimiento ? String(m.FechaMovimiento).slice(0, 10) : "";
        if (fechaDesde && fechaMov && fechaMov < fechaDesde) return false;
        if (fechaHasta && fechaMov && fechaMov > fechaHasta) return false;
      }

      if (filtroBusqueda.trim()) {
        const q = filtroBusqueda.toLowerCase().trim();
        const campos = [
          m.Glosa,
          m.Beneficiario,
          m.NumeroComprobante,
          m.NombreCategoria,
          m.NombreBanco,
          m.cliente_nombre,
          m.chofer_nombre,
          m.aprobado_por_nombre,
          m.origen_modulo,
        ];
        if (!campos.some((c) => c && String(c).toLowerCase().includes(q))) {
          return false;
        }
      }

      return true;
    });
  }, [
    movimientos,
    filtroTipo,
    filtroCuenta,
    filtroMetodo,
    filtroOrigen,
    filtroCliente,
    filtroChoferUsuario,
    fechaDesde,
    fechaHasta,
    filtroBusqueda,
  ]);

  // Totales dinámicos en modo consolidado o filtrado
  const resumenFiltrado = useMemo(() => {
    return movimientosFiltrados.reduce(
      (acc, m) => {
        const monto = Number(m.Monto || 0);
        if (m.Tipo === "Ingreso") acc.ingresos += monto;
        else acc.egresos += monto;
        return acc;
      },
      { ingresos: 0, egresos: 0 }
    );
  }, [movimientosFiltrados]);

  // Paginación independiente para cada pestaña
  const paginacion = usePaginacion(movimientosFiltrados, 10);
  const paginacionHistorial = usePaginacion(cajasHistorial, 10);

  const detalleJsonParsed = useMemo(
    () => parsearDetalleJson(movimientoDetalle?.detalle_json || movimientoDetalle?.DetalleJson),
    [movimientoDetalle]
  );

  const urlComprobanteDetalle = useMemo(() => {
    if (!movimientoDetalle) return null;
    if (movimientoDetalle.url_comprobante || movimientoDetalle.UrlComprobante) {
      return movimientoDetalle.url_comprobante || movimientoDetalle.UrlComprobante;
    }
    const idComp =
      movimientoDetalle.id_comprobante_archivo ||
      movimientoDetalle.IdComprobanteArchivo ||
      detalleJsonParsed?.id_comprobante_archivo ||
      detalleJsonParsed?.IdComprobanteArchivo;
    return idComp ? `/api/cxc/comprobantes/${idComp}/imagen` : null;
  }, [movimientoDetalle, detalleJsonParsed]);

  return (
    <div className="space-y-4">
      {/* Encabezado y Acciones Principales */}
      <PageHeader
        title="Caja"
        icono={Wallet}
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
          type="button"
          variant="outline"
          onClick={() => setModalImportarOpen(true)}
          className="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 font-medium text-xs h-8 px-2.5 rounded shadow-none"
          title="Importar libro diario y arqueos desde archivo Excel"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
          <span>Importar Excel</span>
        </Button>

        {!esModoTodas && cajaActual && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setModalResumenOpen(true)}
            className="border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 font-medium text-xs h-8 px-2.5 rounded shadow-none"
            title="Visualizar informe consolidado de liquidez para gerencia"
          >
            <FileText className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
            <span>Informe de Cierre</span>
          </Button>
        )}

        {!esModoTodas && cajaActual ? (
          <>
            <Button
              type="button"
              variant="brand"
              onClick={() => setModalMovimientoOpen(true)}
              className="flex items-center gap-1.5 text-xs h-8 px-3 rounded font-medium shadow-none"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Registrar Movimiento
            </Button>
            <Button
              type="button"
              onClick={() => setModalArqueoOpen(true)}
              className="bg-[#B91C1C] hover:bg-red-800 text-white flex items-center gap-1.5 text-xs h-8 px-3 rounded font-medium border-0 shadow-none"
            >
              <Lock className="h-3.5 w-3.5" />
              Cerrar Caja con Arqueo
            </Button>
          </>
        ) : !esModoTodas ? (
          <Button
            type="button"
            onClick={() => setModalAperturaOpen(true)}
            className="bg-[#15803D] hover:bg-green-800 text-white flex items-center gap-1.5 text-xs h-8 px-3 rounded font-medium border-0 shadow-none"
          >
            <Unlock className="h-3.5 w-3.5" />
            Aperturar Caja del Día
          </Button>
        ) : null}
      </PageHeader>

      {esModoTodas && (
        <div className="bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200 text-xs px-3.5 py-2 rounded flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
          <span>
            Vista consolidada de todas las sucursales. Para aperturar, cerrar o registrar movimientos físicos de caja, selecciona una sede específica.
          </span>
        </div>
      )}

      {/* Tarjetas Resumen de Caja */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Estado y Responsable */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              {esModoTodas ? "Alcance" : "Estado de Jornada"}
            </span>
            <StatusBadge
              estado={esModoTodas ? "ACTIVO" : cajaActual ? "ABIERTO" : "CERRADO"}
              label={esModoTodas ? "Consolidado" : cajaActual ? "Abierta" : "Cerrada"}
              variant={esModoTodas ? "info" : cajaActual ? "success" : "neutral"}
            />
          </div>
          <div className="mt-3">
            <div className="text-[11px] text-slate-600 dark:text-slate-400">
              {esModoTodas ? "Movimientos listados:" : "Responsable:"}
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {esModoTodas
                ? `${movimientosFiltrados.length} registros`
                : cajaActual?.NombreUsuarioApertura || usuario?.NombreCompleto || "Sin turno activo"}
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-0.5">
              {esModoTodas
                ? "Todas las sucursales"
                : cajaActual?.FechaApertura
                  ? new Date(cajaActual.FechaApertura).toLocaleDateString("es-BO", {
                      weekday: "short",
                      day: "2-digit",
                      month: "short",
                    })
                  : "Requiere apertura"}
            </div>
          </div>
        </div>

        {/* Saldo Inicial */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            {esModoTodas ? "Ingresos Filtrados" : "Saldo Inicial"}
          </span>
          <div className="mt-2">
            <div
              className={`text-xl font-bold font-mono tabular-nums ${
                esModoTodas
                  ? "text-[#15803D] dark:text-[#4ADE80]"
                  : "text-slate-900 dark:text-slate-100"
              }`}
            >
              Bs.{" "}
              {(esModoTodas ? resumenFiltrado.ingresos : cajaActual?.SaldoInicial || 0).toLocaleString(
                "es-BO",
                { minimumFractionDigits: 2 }
              )}
            </div>
            <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
              {esModoTodas ? "Suma de ingresos visibles" : "Fondo de caja base"}
            </span>
          </div>
        </div>

        {/* Ingresos vs Egresos */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            {esModoTodas ? "Flujo Filtrado" : "Flujo del Turno"}
          </span>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#15803D] dark:text-[#4ADE80] font-medium flex items-center gap-1">
                <ArrowUpRight className="h-3.5 w-3.5" /> Ingresos:
              </span>
              <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                +Bs.{" "}
                {(esModoTodas || hayFiltrosActivos
                  ? resumenFiltrado.ingresos
                  : cajaActual?.TotalIngresos || resumenFiltrado.ingresos
                ).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#B91C1C] dark:text-[#F87171] font-medium flex items-center gap-1">
                <ArrowDownLeft className="h-3.5 w-3.5" /> Egresos:
              </span>
              <span className="font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                -Bs.{" "}
                {(esModoTodas || hayFiltrosActivos
                  ? resumenFiltrado.egresos
                  : cajaActual?.TotalEgresos || resumenFiltrado.egresos
                ).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>

        {/* Saldo Teórico Actual / Balance Neto */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            {esModoTodas ? "Balance Neto Filtrado" : "Saldo Teórico en Caja"}
          </span>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tabular-nums text-[#157A9E] dark:text-[#38BDF8]">
              Bs.{" "}
              {(esModoTodas
                ? resumenFiltrado.ingresos - resumenFiltrado.egresos
                : cajaActual?.SaldoFinalTeorico ?? cajaActual?.SaldoInicial ?? 0
              ).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
            </div>
            <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
              {esModoTodas ? "Ingresos menos egresos" : "Arqueo físico requerido al cierre"}
            </span>
          </div>
        </div>
      </div>

      {/* Tabs / Switcher: solo Libro Diario e Historial de Cajas */}
      <TabPills
        tabs={[
          { id: "diario", label: "Libro Diario", icon: Wallet },
          { id: "historial", label: "Historial de Cajas", icon: History },
        ]}
        tabActiva={vistaActiva}
        alCambiarTab={(id) => {
          setVistaActiva(id);
          if (id === "historial") {
            cargarHistorialCajas();
          }
        }}
      />

      {/* VISTA 1: LIBRO DIARIO */}
      {vistaActiva === "diario" && (
        <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
          {/* Barra Completa de Filtros */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <Input
                  placeholder="Buscar por glosa, cliente, chofer, N° comprobante..."
                  value={filtroBusqueda}
                  onChange={(e) => setFiltroBusqueda(e.target.value)}
                  className="pl-8 h-8 bg-white dark:bg-slate-900 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setFiltroTipo("TODOS")}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${
                      filtroTipo === "TODOS"
                        ? "bg-[#1C96C5] text-white"
                        : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroTipo("Ingreso")}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${
                      filtroTipo === "Ingreso"
                        ? "bg-[#15803D] text-white"
                        : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    Ingresos
                  </button>
                  <button
                    type="button"
                    onClick={() => setFiltroTipo("Egreso")}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${
                      filtroTipo === "Egreso"
                        ? "bg-[#B91C1C] text-white"
                        : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                    }`}
                  >
                    Egresos
                  </button>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalBancosOpen(true)}
                  className="h-8 px-2.5 text-xs rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 font-medium shadow-none"
                >
                  <Building2 className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                  <span>Cuentas Bancarias</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-center">
              <select
                aria-label="Filtrar por método de pago"
                value={filtroMetodo}
                onChange={(e) => setFiltroMetodo(e.target.value)}
                className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
              >
                <option value="TODOS">Todos los métodos</option>
                <option value="Efectivo">Efectivo</option>
                <option value="QR / Transferencia">QR / Transferencia</option>
              </select>

              <select
                aria-label="Filtrar por origen"
                value={filtroOrigen}
                onChange={(e) => setFiltroOrigen(e.target.value)}
                className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
              >
                {ORIGENES_MODULO.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por cliente"
                value={filtroCliente}
                onChange={(e) => setFiltroCliente(e.target.value)}
                className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
              >
                <option value="TODOS">Todos los clientes</option>
                {clientes.map((c) => (
                  <option key={c.IdCliente} value={String(c.IdCliente)}>
                    {c.RazonSocial || c.NombreComercial || `Cliente #${c.IdCliente}`}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por chofer o usuario"
                value={filtroChoferUsuario}
                onChange={(e) => setFiltroChoferUsuario(e.target.value)}
                className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
              >
                <option value="TODOS">Todos los choferes / usuarios</option>
                {usuariosFiltro.map((u) => {
                  const idU = u.IdUsuario ?? u.id;
                  const nombre =
                    u.NombreCompleto ||
                    [u.PrimerNombre, u.ApellidoPaterno].filter(Boolean).join(" ") ||
                    `Usuario #${idU}`;
                  return (
                    <option key={idU} value={String(idU)}>
                      {nombre}
                    </option>
                  );
                })}
              </select>

              <select
                aria-label="Filtrar por cuenta"
                value={filtroCuenta}
                onChange={(e) => setFiltroCuenta(e.target.value)}
                className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
              >
                <option value="TODOS">Todas las cuentas</option>
                <option value="EFECTIVO">Efectivo en Caja</option>
                {cuentasBancarias.map((b) => (
                  <option key={b.IdCuentaBancaria} value={String(b.IdCuentaBancaria)}>
                    {b.NombreBanco} ({b.TipoMoneda || b.Moneda || "BOB"})
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Fecha desde"
                  value={fechaDesde}
                  onChange={(e) => setFechaDesde(e.target.value)}
                  className="h-8 w-full min-w-0 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-slate-700 dark:text-slate-200"
                  title="Fecha desde"
                />
                <input
                  type="date"
                  aria-label="Fecha hasta"
                  value={fechaHasta}
                  onChange={(e) => setFechaHasta(e.target.value)}
                  className="h-8 w-full min-w-0 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-slate-700 dark:text-slate-200"
                  title="Fecha hasta"
                />
                {hayFiltrosActivos && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={limpiarFiltros}
                    title="Limpiar todos los filtros"
                    className="h-8 w-8 p-0 shrink-0 rounded border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Tabla de Movimientos */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-center">Fecha / Hora</th>
                  <th className="px-3 py-2">Comprobante / Origen</th>
                  <th className="px-3 py-2">Categoría</th>
                  <th className="px-3 py-2">Beneficiario / Concepto</th>
                  <th className="px-3 py-2">Método / Cuenta</th>
                  <th className="px-3 py-2 text-center">Tipo</th>
                  <th className="px-3 py-2 text-right">Monto (Bs.)</th>
                  <th className="px-3 py-2 text-center">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cargandoMovs ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <SkeletonRow key={idx} cols={8} rowIdx={idx} />
                  ))
                ) : movimientosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                      No se encontraron movimientos con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  paginacion.itemsPaginados.map((m) => {
                    const origenKey = normalizarOrigenKey(m.origen_modulo || m.OrigenModulo || m.NombreCategoria);
                    const origenLabel = ETIQUETA_ORIGEN[origenKey] || "Manual";
                    const metodoLabel = normalizarMetodoPago(m.MetodoPago || m.metodo_pago, m.NombreBanco);
                    return (
                      <tr
                        key={m.IdMovimiento || m.IdMovimientoCaja}
                        onClick={() => abrirDetalleMovimiento(m)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                      >
                        <td className="px-3 py-2 text-xs whitespace-nowrap text-center font-mono text-slate-600 dark:text-slate-400">
                          {m.FechaMovimiento
                            ? new Date(m.FechaMovimiento).toLocaleString("es-BO", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "-"}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                            {m.NumeroComprobante || `MOV-${m.IdMovimiento || m.IdMovimientoCaja}`}
                          </div>
                          <span className="inline-flex mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-50 dark:bg-sky-950/60 text-[#0369A1] dark:text-[#38BDF8] border border-sky-200 dark:border-sky-800">
                            {origenLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs">
                          <span className="font-medium text-slate-800 dark:text-slate-200 text-[11px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded">
                            {m.NombreCategoria || "General"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs max-w-xs truncate">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs truncate">
                            {m.cliente_nombre || m.Beneficiario || "Sin beneficiario"}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate" title={m.Glosa}>
                            {m.Glosa}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {metodoLabel}
                          </div>
                          {m.NombreBanco && (
                            <span className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
                              <Building2 className="h-3 w-3 text-[#1C96C5] dark:text-[#38BDF8]" />
                              {m.NombreBanco}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                              m.Tipo === "Ingreso"
                                ? "bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]"
                                : "bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B]"
                            }`}
                          >
                            {m.Tipo === "Ingreso" ? "+ Ingreso" : "- Egreso"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold whitespace-nowrap">
                          <span
                            className={
                              m.Tipo === "Ingreso"
                                ? "text-[#15803D] dark:text-[#4ADE80]"
                                : "text-[#B91C1C] dark:text-[#F87171]"
                            }
                          >
                            Bs. {Number(m.Monto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-center" onClick={(e) => e.stopPropagation()}>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => abrirDetalleMovimiento(m)}
                            className="h-7 px-2 text-[11px] gap-1 rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-3 w-3 text-[#1C96C5] dark:text-[#38BDF8]" />
                            Ver detalle
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Paginación corregida del Libro Diario */}
          <PaginacionTabla {...paginacion} />
        </div>
      )}

      {/* VISTA 2: HISTORIAL DE CAJAS */}
      {vistaActiva === "historial" && (
        <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-center">Fecha Apertura</th>
                  <th className="px-3 py-2 text-center">Fecha Cierre</th>
                  <th className="px-3 py-2">Cajero / Usuario</th>
                  <th className="px-3 py-2 text-right">Saldo Inicial</th>
                  <th className="px-3 py-2 text-right">Saldo Teórico</th>
                  <th className="px-3 py-2 text-right">Saldo Arqueado</th>
                  <th className="px-3 py-2 text-center">Diferencia</th>
                  <th className="px-3 py-2 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cajasHistorial.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                      No hay historial de turnos registrado aún.
                    </td>
                  </tr>
                ) : (
                  paginacionHistorial.itemsPaginados.map((c) => {
                    const dif = c.Diferencia ?? 0;
                    return (
                      <tr key={c.IdAperturaCierre} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="px-3 py-2 text-xs text-center font-mono text-slate-600 dark:text-slate-400">
                          {c.FechaApertura ? new Date(c.FechaApertura).toLocaleDateString("es-BO") : "-"}
                        </td>
                        <td className="px-3 py-2 text-xs text-center font-mono text-slate-600 dark:text-slate-400">
                          {c.FechaCierre ? new Date(c.FechaCierre).toLocaleDateString("es-BO") : "En curso"}
                        </td>
                        <td className="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {c.NombreUsuarioApertura || "Cajero"}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          Bs. {Number(c.SaldoInicial || 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          Bs. {Number(c.SaldoFinalTeorico ?? c.SaldoInicial ?? 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {c.SaldoFinalReal !== null && c.SaldoFinalReal !== undefined
                            ? `Bs. ${Number(c.SaldoFinalReal).toFixed(2)}`
                            : "-"}
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          {c.Estado === "Abierta" ? (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-medium border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                              Pendiente
                            </span>
                          ) : Math.abs(dif) < 0.01 ? (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]">
                              Cuadrado
                            </span>
                          ) : dif > 0 ? (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border-[#FDE68A] dark:border-[#92400E]">
                              +{dif.toFixed(2)}
                            </span>
                          ) : (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B]">
                              {dif.toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          <StatusBadge
                            estado={c.Estado === "Abierta" ? "ABIERTO" : "CERRADO"}
                            label={c.Estado}
                            variant={c.Estado === "Abierta" ? "success" : "neutral"}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <PaginacionTabla {...paginacionHistorial} />
        </div>
      )}

      {/* MODAL DETALLE TRAZABLE DE MOVIMIENTO */}
      <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto p-5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <span className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
                Detalle Trazable de Movimiento
              </span>
              {movimientoDetalle && (
                <span className="font-mono text-xs text-[#157A9E] dark:text-[#38BDF8]">
                  {movimientoDetalle.NumeroComprobante || `MOV-${movimientoDetalle.IdMovimiento || movimientoDetalle.IdMovimientoCaja}`}
                </span>
              )}
            </DialogTitle>
          </DialogHeader>

          {movimientoDetalle && (
            <div className="space-y-3.5 pt-2 text-xs">
              {cargandoDetalle && (
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1C96C5]" />
                  <span>Cargando trazabilidad completa...</span>
                </div>
              )}

              {/* Cabecera monto y tipo */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                    Origen Exacto
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex px-2 py-0.5 rounded font-semibold bg-sky-50 dark:bg-sky-950/70 text-[#0369A1] dark:text-[#38BDF8] border border-sky-200 dark:border-sky-800">
                      {ETIQUETA_ORIGEN[normalizarOrigenKey(movimientoDetalle.origen_modulo || movimientoDetalle.OrigenModulo)] ||
                        movimientoDetalle.origen_modulo ||
                        "Manual"}
                    </span>
                    {(movimientoDetalle.origen_id || movimientoDetalle.OrigenId) && (
                      <span className="font-mono text-slate-600 dark:text-slate-400">
                        Ref ID #{movimientoDetalle.origen_id || movimientoDetalle.OrigenId}
                      </span>
                    )}
                    <span className="text-slate-500 dark:text-slate-400">
                      • {movimientoDetalle.NombreCategoria || "General"}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[11px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">
                    {movimientoDetalle.Tipo === "Ingreso" ? "Ingreso Registrado" : "Egreso Registrado"}
                  </span>
                  <span
                    className={`text-lg font-bold font-mono tabular-nums ${
                      movimientoDetalle.Tipo === "Ingreso"
                        ? "text-[#15803D] dark:text-[#4ADE80]"
                        : "text-[#B91C1C] dark:text-[#F87171]"
                    }`}
                  >
                    {movimientoDetalle.Tipo === "Ingreso" ? "+" : "-"}Bs.{" "}
                    {Number(movimientoDetalle.Monto || 0).toLocaleString("es-BO", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>

              {/* Metadatos de trazabilidad */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
                <div className="flex items-start gap-2">
                  <User className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Cliente / Beneficiario
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {movimientoDetalle.cliente_nombre ||
                        movimientoDetalle.ClienteNombre ||
                        movimientoDetalle.Beneficiario ||
                        "General"}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <User className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Chofer / Solicitante
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {movimientoDetalle.chofer_nombre ||
                        movimientoDetalle.ChoferNombre ||
                        movimientoDetalle.Solicitante ||
                        movimientoDetalle.Beneficiario ||
                        "No aplica"}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Building2 className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Sucursal
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {movimientoDetalle.sucursal_nombre ||
                        movimientoDetalle.NombreSucursal ||
                        (movimientoDetalle.IdSucursal ? `Sucursal #${movimientoDetalle.IdSucursal}` : "Central")}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Calendar className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Fecha y Hora Exacta
                    </span>
                    <span className="font-mono text-slate-800 dark:text-slate-200">
                      {movimientoDetalle.FechaMovimiento
                        ? new Date(movimientoDetalle.FechaMovimiento).toLocaleString("es-BO", {
                            day: "2-digit",
                            month: "2-digit",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })
                        : "-"}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <CreditCard className="h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Método de Pago
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {normalizarMetodoPago(
                        movimientoDetalle.MetodoPago || movimientoDetalle.metodo_pago,
                        movimientoDetalle.NombreBanco
                      )}
                      {movimientoDetalle.NombreBanco ? ` — ${movimientoDetalle.NombreBanco}` : ""}
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80] mt-0.5 shrink-0" />
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                      Aprobado / Registrado por
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {movimientoDetalle.aprobado_por_nombre ||
                        movimientoDetalle.AprobadoPorNombre ||
                        movimientoDetalle.UsuarioRegistro ||
                        "Sistema / Contabilidad"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Glosa / Concepto */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded">
                <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block mb-1">
                  Concepto / Glosa
                </span>
                <p className="text-slate-800 dark:text-slate-200">
                  {movimientoDetalle.Glosa || movimientoDetalle.Descripcion || "Sin glosa detallada."}
                </p>
              </div>

              {/* Desglose de detalle_json (ej. Caja Chica: entregado, gasto real, cambio/reintegro, ítems) */}
              {detalleJsonParsed && Object.keys(detalleJsonParsed).length > 0 && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded space-y-2">
                  <span className="text-[11px] uppercase font-semibold text-slate-700 dark:text-slate-300 block">
                    Desglose de Operación
                  </span>

                  {(detalleJsonParsed.monto_entregado != null ||
                    detalleJsonParsed.gasto_real != null ||
                    detalleJsonParsed.reintegro != null ||
                    detalleJsonParsed.cambio_reintegro != null) && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">
                          Entregado
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          Bs. {Number(detalleJsonParsed.monto_entregado || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] uppercase text-[#0369A1] dark:text-[#38BDF8] block">
                          Gasto Real
                        </span>
                        <span className="font-mono font-bold text-[#0369A1] dark:text-[#38BDF8]">
                          Bs. {Number(detalleJsonParsed.gasto_real || detalleJsonParsed.monto_gasto_real || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] uppercase text-[#15803D] dark:text-[#4ADE80] block">
                          Cambio / Reintegro
                        </span>
                        <span className="font-mono font-bold text-[#15803D] dark:text-[#4ADE80]">
                          Bs. {Number(detalleJsonParsed.reintegro ?? detalleJsonParsed.cambio_reintegro ?? 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  )}

                  {Array.isArray(detalleJsonParsed.items) && detalleJsonParsed.items.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-700 rounded overflow-hidden">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-2 py-1.5">Concepto / Producto</th>
                            <th className="px-2 py-1.5">Referencia</th>
                            <th className="px-2 py-1.5 text-right">Monto</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                          {detalleJsonParsed.items.map((it, idx) => (
                            <tr key={idx}>
                              <td className="px-2 py-1.5 text-slate-800 dark:text-slate-200">
                                {it.Concepto || it.concepto || it.nombre || it.presentacion || `Ítem #${idx + 1}`}
                              </td>
                              <td className="px-2 py-1.5 font-mono text-slate-600 dark:text-slate-400">
                                {it.NroFactura || it.Proveedor || it.cantidad || "-"}
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                                Bs. {Number(it.Monto ?? it.monto ?? it.subtotal ?? 0).toFixed(2)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                    {Object.entries(detalleJsonParsed)
                      .filter(
                        ([k, v]) =>
                          v !== null &&
                          v !== undefined &&
                          typeof v !== "object" &&
                          ![
                            "monto_entregado",
                            "gasto_real",
                            "monto_gasto_real",
                            "reintegro",
                            "cambio_reintegro",
                            "id_comprobante_archivo",
                            "IdComprobanteArchivo",
                          ].includes(k)
                      )
                      .map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-2 bg-white dark:bg-slate-900 px-2 py-1 rounded border border-slate-200 dark:border-slate-700">
                          <span className="text-slate-500 dark:text-slate-400 capitalize">
                            {k.replace(/_/g, " ")}:
                          </span>
                          <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate">
                            {String(v)}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Vista previa embebida del comprobante */}
              {urlComprobanteDetalle && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                      Comprobante de Respaldo
                    </span>
                    <a
                      href={urlComprobanteDetalle}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-[#0369A1] dark:text-[#38BDF8] hover:underline font-medium"
                    >
                      Abrir en pestaña nueva
                    </a>
                  </div>
                  <div className="p-2 flex justify-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded max-h-[340px] overflow-auto">
                    <img
                      src={urlComprobanteDetalle}
                      alt="Comprobante de movimiento de caja"
                      className="max-w-full max-h-[310px] rounded object-contain"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalDetalleOpen(false)}
              className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL APERTURA DE CAJA */}
      {modalAperturaOpen && (
        <Dialog open={modalAperturaOpen} onOpenChange={setModalAperturaOpen}>
          <DialogContent className="w-full sm:max-w-2xl p-5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
              <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Unlock className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" />
                Apertura de Caja Diaria
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleAperturar} className="space-y-3 pt-2">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Saldo Inicial en Efectivo (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={saldoInicialApertura}
                  onChange={(e) => setSaldoInicialApertura(e.target.value)}
                  placeholder="0.00"
                  className="h-8 text-right font-mono tabular-nums text-sm font-bold rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones de Apertura
                </label>
                <Textarea
                  rows={2}
                  value={obsApertura}
                  onChange={(e) => setObsApertura(e.target.value)}
                  placeholder="Novedades, billetes fraccionados, turno mañana..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalAperturaOpen(false)}
                  className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={guardandoApertura}
                  className="h-8 px-3 rounded text-xs bg-[#15803D] hover:bg-green-800 text-white font-medium border-0"
                >
                  {guardandoApertura ? "Aperturando..." : "Confirmar Apertura"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL REGISTRO DE MOVIMIENTO */}
      {modalMovimientoOpen && (
        <Dialog open={modalMovimientoOpen} onOpenChange={setModalMovimientoOpen}>
          <DialogContent className="w-full sm:max-w-2xl p-5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
              <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <PlusCircle className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
                Registrar Movimiento en Caja
              </DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCrearMovimiento} className="space-y-3 pt-2">
              {/* Switch Tipo */}
              <div className="flex rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-0.5">
                <button
                  type="button"
                  onClick={() => setTipoMov("Ingreso")}
                  className={`flex-1 py-1 text-xs font-semibold rounded transition-colors ${
                    tipoMov === "Ingreso"
                      ? "bg-[#15803D] text-white"
                      : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  + Ingreso de Efectivo
                </button>
                <button
                  type="button"
                  onClick={() => setTipoMov("Egreso")}
                  className={`flex-1 py-1 text-xs font-semibold rounded transition-colors ${
                    tipoMov === "Egreso"
                      ? "bg-[#B91C1C] text-white"
                      : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  - Egreso / Salida
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SelectField
                  etiqueta="Categoría Contable"
                  required
                  value={idCategoriaMov}
                  onValueChange={setIdCategoriaMov}
                  placeholder="Seleccione Categoría..."
                  selectClassName="h-8 text-xs"
                  opciones={categorias
                    .filter((c) => !c.Tipo || c.Tipo === tipoMov)
                    .map((cat) => ({
                      value: cat.IdCategoria,
                      label: cat.NombreCategoria,
                    }))}
                />

                <div className="flex items-end gap-1.5">
                  <SelectField
                    etiqueta="Cuenta / Destino (Opcional)"
                    value={idCuentaMov}
                    onValueChange={setIdCuentaMov}
                    selectClassName="h-8 text-xs"
                    className="flex-1 min-w-0"
                  >
                    <option value="">Efectivo en Caja</option>
                    {cuentasBancarias.map((b) => (
                      <option key={b.IdCuentaBancaria} value={b.IdCuentaBancaria}>
                        {b.NombreBanco} ({b.TipoMoneda || b.Moneda || "BOB"})
                      </option>
                    ))}
                  </SelectField>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setModalBancosOpen(true)}
                    title="Agregar o editar cuenta bancaria"
                    aria-label="Agregar o editar cuenta bancaria"
                    className="h-8 w-8 px-0 shrink-0 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Monto (Bs.) *
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.10"
                    required
                    value={montoMov}
                    onChange={(e) => setMontoMov(e.target.value)}
                    placeholder="0.00"
                    className="h-8 font-mono tabular-nums text-right font-bold text-xs rounded border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    N° Comprobante / Respaldo
                  </label>
                  <Input
                    value={numeroComprobanteMov}
                    onChange={(e) => setNumeroComprobanteMov(e.target.value)}
                    placeholder="Ej: Recibo 1208, Factura 773"
                    className="h-8 text-xs font-mono rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Beneficiario / Solicitante
                </label>
                <Input
                  value={beneficiarioMov}
                  onChange={(e) => setBeneficiarioMov(e.target.value)}
                  placeholder="Ej: Juan Perez, Distribuidora Sucre"
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Concepto / Glosa Detallada *
                </label>
                <Textarea
                  rows={2}
                  required
                  value={glosaMov}
                  onChange={(e) => setGlosaMov(e.target.value)}
                  placeholder="Detalle la justificación del movimiento..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalMovimientoOpen(false)}
                  className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={guardandoMov}
                  className={`h-8 px-3 rounded text-xs font-medium text-white border-0 ${
                    tipoMov === "Ingreso"
                      ? "bg-[#15803D] hover:bg-green-800"
                      : "bg-[#B91C1C] hover:bg-red-800"
                  }`}
                >
                  {guardandoMov ? "Guardando..." : `Confirmar ${tipoMov}`}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL DE ARQUEO Y CIERRE */}
      {modalArqueoOpen && (
        <ArqueoCajaModal
          isOpen={modalArqueoOpen}
          onClose={() => setModalArqueoOpen(false)}
          cajaActual={cajaActual}
          onCajaCerrada={() => {
            cargarDatos();
            setVistaActiva("historial");
          }}
        />
      )}

      {/* MODAL IMPORTAR EXCEL */}
      <ModalImportarExcel
        abierto={modalImportarOpen}
        onCerrar={() => setModalImportarOpen(false)}
        titulo="Importar Flujo de Caja"
        tipoImportacion="flujo-caja"
        descripcion="Sube tu archivo Excel o procesa el archivo oficial predeterminado para cargar ingresos, egresos y arqueos de caja."
        archivoPredeterminadoNombre="Flujo de Caja y Caja Chica 2025 - 2026 OFI.xlsx"
        onImportar={ImportarFlujoCaja}
        onCompletado={async () => {
          await cargarDatos();
        }}
      />

      {/* MODAL DE RESUMEN EJECUTIVO DE CIERRE / LIQUIDEZ */}
      {modalResumenOpen && (
        <ResumenCajaModal
          isOpen={modalResumenOpen}
          onClose={() => setModalResumenOpen(false)}
          caja={cajaActual}
          movimientos={movimientos}
        />
      )}

      {/* MODAL CUENTAS BANCARIAS */}
      <ModalCuentasBancarias
        open={modalBancosOpen}
        onOpenChange={setModalBancosOpen}
        onActualizado={recargarCuentasBancarias}
      />
    </div>
  );
}
