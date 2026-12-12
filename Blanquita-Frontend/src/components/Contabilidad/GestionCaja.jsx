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
  Clock,
  ShieldCheck,
  FileSpreadsheet,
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
import CierreTurnoChoferComponent from "@/components/Logistica/Reparto/CierreTurnoChofer";
import { ImportarFlujoCaja } from "@/services/Contabilidad/importacionService";
import { usePaginacion } from "@/hooks/usePaginacion";
import {
  ObtenerCajaActual,
  ObtenerCajas,
  AperturarCaja,
  ObtenerMovimientosCaja,
  RegistrarMovimientoCaja,
  ObtenerCategoriasCaja,
  ObtenerCuentasBancarias,
} from "@/services/Contabilidad/tesoreriaService";

export default function GestionCaja({ usuario, vistaInicial = "diario" }) {
  const { sucursal, setSucursal, sucursalesPermitidas, esMultisede, cargando: cargandoAlcance } = usePaginaSucursal({
    usuario,
    permiteTodas: false,
  });

  const [cajaActual, setCajaActual] = useState(null);
  const [movimientos, setMovimientos] = useState([]);
  const [cargandoMovs, setCargandoMovs] = useState(false);
  const [cajasHistorial, setCajasHistorial] = useState([]);

  // Modales
  const [modalAperturaOpen, setModalAperturaOpen] = useState(false);
  const [modalMovimientoOpen, setModalMovimientoOpen] = useState(false);
  const [modalArqueoOpen, setModalArqueoOpen] = useState(false);
  const [modalResumenOpen, setModalResumenOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [modalBancosOpen, setModalBancosOpen] = useState(false);

  // Datos para formularios
  const [categorias, setCategorias] = useState([]);
  const [cuentasBancarias, setCuentasBancarias] = useState([]);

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

  // Filtros Libro Diario / Rendición
  const [filtroTipo, setFiltroTipo] = useState("TODOS");
  const [filtroCuenta, setFiltroCuenta] = useState("TODOS");
  const [filtroBusqueda, setFiltroBusqueda] = useState("");
  const [vistaActiva, setVistaActiva] = useState(vistaInicial); // "diario", "historial" o "rendicion"

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam && ["diario", "historial", "rendicion"].includes(tabParam)) {
        setVistaActiva(tabParam);
      }
    }
  }, []);

  const cargarMovimientos = useCallback(async (idCaja = null) => {
    try {
      setCargandoMovs(true);
      const sidNum = Number(sucursal) || 1;
      const data = await ObtenerMovimientosCaja({
        idAperturaCierre: idCaja,
        limit: 100,
        idSucursal: sidNum,
      });
      setMovimientos(Array.isArray(data) ? data : (data?.items || []));
    } catch (err) {
      toast.error("Error al cargar movimientos: " + err.message);
    } finally {
      setCargandoMovs(false);
    }
  }, [sucursal]);

  const cargarDatos = useCallback(async () => {
    try {
      const sidNum = Number(sucursal) || 1;
      const [cajaRes, catsRes, bancosRes] = await Promise.all([
        ObtenerCajaActual(sidNum).catch(() => null),
        ObtenerCategoriasCaja().catch(() => []),
        ObtenerCuentasBancarias().catch(() => []),
      ]);

      setCajaActual(cajaRes);
      setCategorias(catsRes);
      setCuentasBancarias(bancosRes);

      if (cajaRes?.IdAperturaCierre) {
        cargarMovimientos(cajaRes.IdAperturaCierre);
      } else {
        cargarMovimientos();
      }
    } catch (err) {
      toast.error("Error al cargar datos de caja: " + (err.message || ""));
    }
  }, [sucursal, cargarMovimientos]);

  useEffect(() => {
    if (!cargandoAlcance) {
      cargarDatos();
    }
  }, [sucursal, cargandoAlcance, cargarDatos]);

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
      const data = await ObtenerCajas(20, 0, sidNum);
      setCajasHistorial(Array.isArray(data) ? data : (data?.items || []));
    } catch (err) {
      toast.error("No se pudo cargar el historial de cajas: " + err.message);
    }
  }, [sucursal]);

  useEffect(() => {
    if (!cargandoAlcance && vistaActiva === "historial") {
      cargarHistorialCajas();
    }
  }, [sucursal, cargandoAlcance, vistaActiva, cargarHistorialCajas]);

  const handleAperturar = async (e) => {
    e.preventDefault();
    const monto = parseFloat(saldoInicialApertura);
    if (isNaN(monto) || monto < 0) {
      toast.error("El saldo inicial debe ser un número mayor o igual a 0");
      return;
    }

    try {
      setGuardandoApertura(true);
      await AperturarCaja({
        saldo_inicial: monto,
        observaciones_apertura: obsApertura.trim() || "Apertura de turno",
      });
      toast.success("¡Caja abierta exitosamente!");
      setModalAperturaOpen(false);
      setSaldoInicialApertura("0");
      setObsApertura("");
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al aperturar caja");
    } finally {
      setGuardandoApertura(false);
    }
  };

  const handleCrearMovimiento = async (e) => {
    e.preventDefault();
    const monto = parseFloat(montoMov);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto válido mayor a 0");
      return;
    }
    if (!idCategoriaMov) {
      toast.error("Seleccione una categoría contable");
      return;
    }
    if (!glosaMov.trim()) {
      toast.error("Ingrese el concepto o glosa del movimiento");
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

      toast.success(`Movimiento de ${tipoMov.toLowerCase()} registrado correctamente`);
      setModalMovimientoOpen(false);
      // Limpiar form
      setMontoMov("");
      setGlosaMov("");
      setBeneficiarioMov("");
      setNumeroComprobanteMov("");
      setIdCategoriaMov("");
      setIdCuentaMov("");

      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al registrar movimiento");
    } finally {
      setGuardandoMov(false);
    }
  };

  // Filtrado de movimientos
  const movimientosFiltrados = useMemo(() => {
    return movimientos.filter((m) => {
      if (filtroTipo !== "TODOS" && m.Tipo !== filtroTipo) return false;
      if (filtroCuenta === "EFECTIVO") {
        if (m.IdCuentaBancaria) return false;
      } else if (filtroCuenta !== "TODOS") {
        if (String(m.IdCuentaBancaria) !== String(filtroCuenta)) return false;
      }
      if (filtroBusqueda.trim()) {
        const q = filtroBusqueda.toLowerCase();
        const coincideGlosa = m.Glosa?.toLowerCase().includes(q);
        const coincideBen = m.Beneficiario?.toLowerCase().includes(q);
        const coincideComp = m.NumeroComprobante?.toLowerCase().includes(q);
        const coincideCat = m.NombreCategoria?.toLowerCase().includes(q);
        const coincideBanco = (m.NombreBanco || "").toLowerCase().includes(q);
        return coincideGlosa || coincideBen || coincideComp || coincideCat || coincideBanco;
      }
      return true;
    });
  }, [movimientos, filtroTipo, filtroCuenta, filtroBusqueda]);

  // Paginación optimizada
  const paginacion = usePaginacion(movimientosFiltrados, 10);
  const paginacionHistorial = usePaginacion(cajasHistorial, 10);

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
            sucursales={sucursalesPermitidas}
            esMultisede={esMultisede}
            permiteTodas={false}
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
        {cajaActual && (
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

        {cajaActual ? (
          <>
            <Button
              type="button"
              onClick={() => setModalMovimientoOpen(true)}
              className="bg-[#1C96C5] hover:bg-[#157A9E] text-white flex items-center gap-1.5 text-xs h-8 px-3 rounded font-medium border-0 shadow-none"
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
        ) : (
          <Button
            type="button"
            onClick={() => setModalAperturaOpen(true)}
            className="bg-[#15803D] hover:bg-green-800 text-white flex items-center gap-1.5 text-xs h-8 px-3 rounded font-medium border-0 shadow-none"
          >
            <Unlock className="h-3.5 w-3.5" />
            Aperturar Caja del Día
          </Button>
        )}
      </PageHeader>

      {/* Tarjeta de Estado de Caja Actual */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Estado y Responsable */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Estado de Jornada
            </span>
            <StatusBadge
              estado={cajaActual ? "ABIERTO" : "CERRADO"}
              label={cajaActual ? "Abierta" : "Cerrada"}
              variant={cajaActual ? "success" : "neutral"}
            />
          </div>
          <div className="mt-3">
            <div className="text-[11px] text-slate-600 dark:text-slate-400">Responsable:</div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {cajaActual?.NombreUsuarioApertura || usuario?.NombreCompleto || "Sin turno activo"}
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-0.5">
              {cajaActual?.FechaApertura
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
            Saldo Inicial
          </span>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              Bs. {(cajaActual?.SaldoInicial || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
            </div>
            <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">Fondo de caja base</span>
          </div>
        </div>

        {/* Ingresos vs Egresos del Día */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Flujo del Turno
          </span>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#15803D] dark:text-[#4ADE80] font-medium flex items-center gap-1">
                <ArrowUpRight className="h-3.5 w-3.5" /> Ingresos:
              </span>
              <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                +Bs. {(cajaActual?.TotalIngresos || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#B91C1C] dark:text-[#F87171] font-medium flex items-center gap-1">
                <ArrowDownLeft className="h-3.5 w-3.5" /> Egresos:
              </span>
              <span className="font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                -Bs. {(cajaActual?.TotalEgresos || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>

        {/* Saldo Teórico Actual */}
        <div className="min-w-0 bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Saldo Teórico en Caja
          </span>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tabular-nums text-[#157A9E] dark:text-[#38BDF8]">
              Bs. {(cajaActual?.SaldoFinalTeorico || cajaActual?.SaldoInicial || 0).toLocaleString("es-BO", {
                minimumFractionDigits: 2,
              })}
            </div>
            <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">Arqueo físico requerido al cierre</span>
          </div>
        </div>
      </div>

      {/* Tabs / Switcher entre Libro Diario e Historial */}
      <TabPills
        tabs={[
          { id: "diario", label: "Movimientos", icon: Wallet },
          { id: "historial", label: "Turnos y Arqueos", icon: History },
          { id: "rendicion", label: "Rendiciones", icon: Clock },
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
          {/* Filtros */}
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <Input
                  placeholder="Buscar por glosa, beneficiario o N°..."
                  value={filtroBusqueda}
                  onChange={(e) => setFiltroBusqueda(e.target.value)}
                  className="pl-8 h-8 bg-white dark:bg-slate-900 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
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
                    {b.NombreBanco} ({b.TipoMoneda})
                  </option>
                ))}
              </select>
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

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <div className="flex rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium">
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
            </div>
          </div>

          {/* Tabla de Movimientos */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2 text-center">Fecha / Hora</th>
                  <th className="px-3 py-2">N° Comprobante</th>
                  <th className="px-3 py-2">Categoría Contable</th>
                  <th className="px-3 py-2">Beneficiario / Concepto</th>
                  <th className="px-3 py-2">Medio / Cuenta</th>
                  <th className="px-3 py-2 text-center">Tipo</th>
                  <th className="px-3 py-2 text-right">Monto (Bs.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cargandoMovs ? (
                  Array.from({ length: 6 }).map((_, idx) => (
                    <SkeletonRow key={idx} cols={7} rowIdx={idx} />
                  ))
                ) : movimientosFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                      No se encontraron movimientos registrados en este turno.
                    </td>
                  </tr>
                ) : (
                  paginacion.itemsPaginados.map((m) => (
                    <tr key={m.IdMovimiento} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-center font-mono text-slate-600 dark:text-slate-400">
                        {m.FechaMovimiento
                          ? new Date(m.FechaMovimiento).toLocaleDateString("es-BO", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "-"}
                      </td>
                      <td className="px-3 py-2 text-xs font-mono font-medium text-slate-800 dark:text-slate-200">
                        {m.NumeroComprobante || `MOV-${m.IdMovimiento}`}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <span className="font-medium text-slate-800 dark:text-slate-200 text-[11px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded">
                          {m.NombreCategoria || "General"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs max-w-xs truncate">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                          {m.Beneficiario || "Sin beneficiario"}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate" title={m.Glosa}>
                          {m.Glosa}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                        {m.NombreBanco ? (
                          <span className="flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                            <Building2 className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                            {m.NombreBanco}
                          </span>
                        ) : (
                          <span className="text-slate-600 dark:text-slate-400">Efectivo en Caja</span>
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
                        <span className={m.Tipo === "Ingreso" ? "text-[#15803D] dark:text-[#4ADE80]" : "text-[#B91C1C] dark:text-[#F87171]"}>
                          Bs. {Number(m.Monto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Paginacion de historial de turnos */}
          <PaginacionTabla {...paginacionHistorial} />
        </div>
      )}

      {/* VISTA 2: HISTORIAL DE TURNOS */}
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
                          {c.SaldoFinalReal !== null && c.SaldoFinalReal !== undefined ? `Bs. ${Number(c.SaldoFinalReal).toFixed(2)}` : "-"}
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

          {/* Paginacion de historial de turnos */}
          <PaginacionTabla {...paginacionHistorial} />
        </div>
      )}

      {/* VISTA 3: RENDICIÓN Y LIQUIDACIÓN DE RUTAS */}
      {vistaActiva === "rendicion" && (
        <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] flex items-center justify-center border border-[#86EFAC] dark:border-[#166534] shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Rendición de Valores y Liquidación Diaria de Choferes
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Seleccione el chofer para conciliar el stock devuelto e ingresar el efectivo recaudado en la caja activa.
                </p>
              </div>
            </div>
            {cajaActual && cajaActual.Estado === "Abierta" ? (
              <StatusBadge
                estado="ABIERTO"
                variant="success"
                label={`Caja Abierta (ID #${cajaActual.IdAperturaCierre})`}
              />
            ) : (
              <StatusBadge
                estado="ALERTA"
                variant="warning"
                label="Atención: La caja debe estar abierta para recibir efectivo"
              />
            )}
          </div>

          <CierreTurnoChoferComponent
            usuario={usuario}
            alCompletar={() => {
              toast.success("Rendición procesada. Se actualizó el flujo de caja.");
              cargarDatos();
            }}
          />
        </div>
      )}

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
                        {b.NombreBanco} ({b.TipoMoneda})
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
                {/* Monto */}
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

                {/* Respaldo / Nro. Comprobante */}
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

              {/* Beneficiario / Solicitante */}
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

              {/* Glosa */}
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

