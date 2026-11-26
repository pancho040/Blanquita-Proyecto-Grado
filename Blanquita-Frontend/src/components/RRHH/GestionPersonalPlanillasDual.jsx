import React, { useState, useEffect } from "react";
import {
  Users,
  FileSpreadsheet,
  Calculator,
  UploadCloud,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Printer,
  Calendar,
  Building2,
  Download,
  Search,
  Filter,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Layers,
  ArrowRight
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import StatusBadge from "@/components/common/StatusBadge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ListarEmpleadosDual,
  CalcularFiniquito,
  ListarFiniquitos,
  RegistrarNoVenta,
  ListarNoVenta,
  ImportarExcelOsvaldo,
  ObtenerPeriodosNomina
} from "@/services/RRHH/RRHHService";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/stores/branchStore";
import GestionPlanillas from "./Planillas/GestionPlanillas";

export default function GestionPersonalPlanillasDual({ usuario = null }) {
  const {
    sucursal,
    setSucursal,
    esMultisede,
    listoParaConsultar,
    sucursalesPermitidas
  } = usePaginaSucursal({
    permiteTodas: true,
    usuario
  });

  const [pestañaActiva, setPestañaActiva] = useState("personal"); // personal | planillas | excel | finiquitos | noventa
  
  // ==========================================
  // ESTADOS - PERSONAL DUAL
  // ==========================================
  const [subPestañaPersonal, setSubPestañaPersonal] = useState("asegurados"); // asegurados | externos
  const [empleados, setEmpleados] = useState([]);
  const [cargandoPersonal, setCargandoPersonal] = useState(false);
  const [busquedaPersonal, setBusquedaPersonal] = useState("");

  // ==========================================
  // ESTADOS - PERIODOS DE NÓMINA
  // ==========================================
  const [periodos, setPeriodos] = useState([]);
  const [periodoSeleccionado, setPeriodoSeleccionado] = useState(null);

  // ==========================================
  // ESTADOS - IMPORTADOR EXCEL DON OSVALDO
  // ==========================================
  const [archivoExcel, setArchivoExcel] = useState(null);
  const [subiendoExcel, setSubiendoExcel] = useState(false);
  const [resultadoExcel, setResultadoExcel] = useState(null);

  // ==========================================
  // ESTADOS - FINIQUITOS (ART. 13 LGT)
  // ==========================================
  const [finiquitosList, setFiniquitosList] = useState([]);
  const [cargandoFiniquitos, setCargandoFiniquitos] = useState(false);
  const [modalNuevoFiniquito, setModalNuevoFiniquito] = useState(false);
  const [formFiniquito, setFormFiniquito] = useState({
    id_usuario: "",
    fecha_ingreso: "",
    fecha_retiro: "",
    motivo: "DESPIDO_INJUSTIFICADO",
    sueldo_mes_1: "",
    sueldo_mes_2: "",
    sueldo_mes_3: "",
    dias_vacacion_pendientes: "0",
    otros_beneficios: "0",
    deducciones: "0",
  });
  const [resultadoCalculoFiniquito, setResultadoCalculoFiniquito] = useState(null);
  const [calculandoFiniquito, setCalculandoFiniquito] = useState(false);

  // ==========================================
  // ESTADOS - NO VENTA PRORRATEADA
  // ==========================================
  const [deudasNoVenta, setDeudasNoVenta] = useState([]);
  const [modalNuevaNoVenta, setModalNuevaNoVenta] = useState(false);
  const [formNoVenta, setFormNoVenta] = useState({
    monto_total: "",
    concepto: "",
    mes_aplicacion: new Date().getMonth() + 1,
    anio_aplicacion: new Date().getFullYear(),
    empleados_seleccionados: []
  });
  const [guardandoNoVenta, setGuardandoNoVenta] = useState(false);

  // Paginación
  const paginacionPersonal = usePaginacion(empleados, 10);

  // Cargar datos iniciales
  useEffect(() => {
    if (listoParaConsultar) {
      cargarPersonal();
      cargarPeriodos();
      cargarFiniquitos();
      cargarNoVenta();
    }
  }, [listoParaConsultar]);

  useEffect(() => {
    if (listoParaConsultar) {
      cargarPersonal();
    }
  }, [subPestañaPersonal, sucursal, listoParaConsultar]);

  const cargarPersonal = async () => {
    if (!listoParaConsultar) return;
    try {
      setCargandoPersonal(true);
      const asegurado = subPestañaPersonal === "asegurados";
      const sid = sucursal === "todas" ? null : Number(sucursal);
      const data = await ListarEmpleadosDual({
        asegurado: asegurado,
        idSucursal: sid,
        busqueda: busquedaPersonal
      });
      setEmpleados(Array.isArray(data) ? data : (data.items || []));
    } catch (err) {
      toast.error("Error al cargar personal: " + err.message);
    } finally {
      setCargandoPersonal(false);
    }
  };

  const cargarPeriodos = async () => {
    try {
      const data = await ObtenerPeriodosNomina();
      const items = Array.isArray(data) ? data : (data.items || []);
      const unicos = [];
      const vistos = new Set();
      for (const it of items) {
        const id = it.IdPeriodoNomina || it.id;
        if (!vistos.has(id)) {
          vistos.add(id);
          unicos.push(it);
        }
      }
      setPeriodos(unicos);
      if (unicos.length > 0 && !periodoSeleccionado) {
        setPeriodoSeleccionado(unicos[0].IdPeriodoNomina || unicos[0].id);
      }
    } catch (err) {
      console.error(err);
    }
  };

  // Subir Excel de Don Osvaldo
  const handleSubirExcel = async (e) => {
    e.preventDefault();
    if (!archivoExcel) {
      toast.error("Seleccione un archivo de Excel (.xlsx / .xls)");
      return;
    }
    const formData = new FormData();
    formData.append("archivo", archivoExcel);
    if (periodoSeleccionado) formData.append("id_periodo", periodoSeleccionado);

    try {
      setSubiendoExcel(true);
      const resp = await ImportarExcelOsvaldo(formData);
      setResultadoExcel(resp);
      toast.success(`Excel procesado: ${resp.empleados_procesados || 0} empleados actualizados`);
    } catch (err) {
      toast.error(err.message || "Error al procesar el archivo Excel");
    } finally {
      setSubiendoExcel(false);
    }
  };

  // Finiquitos
  const cargarFiniquitos = async () => {
    try {
      setCargandoFiniquitos(true);
      const data = await ListarFiniquitos();
      setFiniquitosList(Array.isArray(data) ? data : (data.items || []));
    } catch (err) {
      console.error(err);
    } finally {
      setCargandoFiniquitos(false);
    }
  };

  const handleCalcularFiniquito = async (e) => {
    e.preventDefault();
    if (!formFiniquito.id_usuario || !formFiniquito.fecha_ingreso || !formFiniquito.fecha_retiro) {
      toast.error("Complete los datos requeridos");
      return;
    }

    try {
      setCalculandoFiniquito(true);
      const payload = {
        id_usuario: parseInt(formFiniquito.id_usuario),
        fecha_ingreso: formFiniquito.fecha_ingreso,
        fecha_retiro: formFiniquito.fecha_retiro,
        motivo: formFiniquito.motivo,
        sueldo_mes_1: parseFloat(formFiniquito.sueldo_mes_1) || 0,
        sueldo_mes_2: parseFloat(formFiniquito.sueldo_mes_2) || 0,
        sueldo_mes_3: parseFloat(formFiniquito.sueldo_mes_3) || 0,
        dias_vacacion_pendientes: parseInt(formFiniquito.dias_vacacion_pendientes) || 0,
        otros_beneficios: parseFloat(formFiniquito.otros_beneficios) || 0,
        deducciones: parseFloat(formFiniquito.deducciones) || 0
      };
      const res = await CalcularFiniquito(payload);
      setResultadoCalculoFiniquito(res);
      toast.success("Cálculo ministerial completado");
      await cargarFiniquitos();
    } catch (err) {
      toast.error(err.message || "Error al calcular finiquito");
    } finally {
      setCalculandoFiniquito(false);
    }
  };

  // No Venta
  const cargarNoVenta = async () => {
    try {
      const data = await ListarNoVenta();
      setDeudasNoVenta(Array.isArray(data) ? data : (data.items || []));
    } catch (err) {
      console.error(err);
    }
  };

  const handleCrearNoVenta = async (e) => {
    e.preventDefault();
    const monto = parseFloat(formNoVenta.monto_total);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto válido mayor a 0");
      return;
    }
    if (formNoVenta.empleados_seleccionados.length === 0) {
      toast.error("Seleccione al menos un empleado para prorratear");
      return;
    }

    try {
      setGuardandoNoVenta(true);
      await RegistrarNoVenta({
        monto_total: monto,
        concepto: formNoVenta.concepto || "Descuento por mercadería no rendida / No Venta",
        mes_aplicacion: parseInt(formNoVenta.mes_aplicacion),
        anio_aplicacion: parseInt(formNoVenta.anio_aplicacion),
        id_empleados: formNoVenta.empleados_seleccionados
      });
      toast.success("¡Cuotas de No Venta prorrateadas exitosamente!");
      setModalNuevaNoVenta(false);
      setFormNoVenta({
        monto_total: "",
        concepto: "",
        mes_aplicacion: new Date().getMonth() + 1,
        anio_aplicacion: new Date().getFullYear(),
        empleados_seleccionados: []
      });
      await cargarNoVenta();
    } catch (err) {
      toast.error(err.message || "Error al registrar No Venta");
    } finally {
      setGuardandoNoVenta(false);
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Encabezado con PageHeader y BranchFilter Unificado */}
      <PageHeader
        title="Personal y Planillas"
        subtitle="Nómina, asistencia, deducciones y finiquitos."
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      />

      {/* Pestañas Principales */}
      <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded border border-slate-200 dark:border-slate-800 text-xs font-medium">
        <button
          onClick={() => setPestañaActiva("personal")}
          className={`px-3 py-1.5 rounded transition-colors ${
            pestañaActiva === "personal"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 font-semibold"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
          }`}
        >
          Personal
        </button>
        <button
          onClick={() => setPestañaActiva("planillas")}
          className={`px-3 py-1.5 rounded transition-colors ${
            pestañaActiva === "planillas"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 font-semibold"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
          }`}
        >
          Planillas
        </button>
        <button
          onClick={() => setPestañaActiva("excel")}
          className={`px-3 py-1.5 rounded transition-colors ${
            pestañaActiva === "excel"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 font-semibold"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
          }`}
        >
          Asistencia
        </button>
        <button
          onClick={() => setPestañaActiva("finiquitos")}
          className={`px-3 py-1.5 rounded transition-colors ${
            pestañaActiva === "finiquitos"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 font-semibold"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
          }`}
        >
          Finiquitos
        </button>
        <button
          onClick={() => setPestañaActiva("noventa")}
          className={`px-3 py-1.5 rounded transition-colors ${
            pestañaActiva === "noventa"
              ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 font-semibold"
              : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
          }`}
        >
          No Venta
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 1. SECCIÓN PERSONAL DUAL */}
      {/* ========================================================================= */}
      {pestañaActiva === "personal" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800">
            {/* Sub-pestañas: Asegurado vs Externo */}
            <div className="flex gap-2">
              <Button
                variant={subPestañaPersonal === "asegurados" ? "default" : "outline"}
                size="sm"
                onClick={() => setSubPestañaPersonal("asegurados")}
                className={`text-xs font-medium gap-1.5 h-8 rounded ${
                  subPestañaPersonal === "asegurados" ? "bg-slate-900 text-white hover:bg-slate-800" : "border-slate-300"
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                Asegurados
              </Button>
              <Button
                variant={subPestañaPersonal === "externos" ? "default" : "outline"}
                size="sm"
                onClick={() => setSubPestañaPersonal("externos")}
                className={`text-xs font-medium gap-1.5 h-8 rounded ${
                  subPestañaPersonal === "externos" ? "bg-slate-900 text-white hover:bg-slate-800" : "border-slate-300"
                }`}
              >
                <ShieldAlert className="h-4 w-4" />
                Externos
              </Button>
            </div>

            {/* Búsqueda de Personal */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-64">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-slate-400 dark:text-slate-500" />
                <Input
                  placeholder="Buscar por nombre o CI..."
                  value={busquedaPersonal}
                  onChange={(e) => setBusquedaPersonal(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && cargarPersonal()}
                  className="pl-8 text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
          </div>

          {/* Tabla de Empleados */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 font-semibold uppercase text-[11px] border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 px-3">Empleado</th>
                    <th className="py-2.5 px-3">Cédula</th>
                    <th className="py-2.5 px-3">Cargo / Área</th>
                    <th className="py-2.5 px-3">Sucursal</th>
                    <th className="py-2.5 px-3 text-right">Sueldo Base</th>
                    <th className="py-2.5 px-3">Régimen</th>
                    <th className="py-2.5 px-3">Fecha Ingreso</th>
                    <th className="py-2.5 px-3 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cargandoPersonal ? (
                    <tr>
                      <td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">
                        Cargando personal...
                      </td>
                    </tr>
                  ) : empleados.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="p-8 text-center text-slate-500 dark:text-slate-400">
                        No se encontraron empleados para este filtro.
                      </td>
                    </tr>
                  ) : (
                    paginacionPersonal.itemsPaginados.map((emp, idx) => (
                      <tr key={`emp-${emp.IdUsuario || emp.id || idx}`} className="hover:bg-slate-50/80 dark:bg-slate-800/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                          {emp.NombreCompleto || `${emp.Nombres || ""} ${emp.Apellidos || ""}`}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">{emp.CI || "-"}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                          {emp.Cargo || "Operador"} ({emp.Area || "Planta"})
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-700 dark:text-slate-300">
                          {emp.NombreSucursal || (emp.IdSucursal === 2 ? "Potosí" : "Sucre")}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          Bs. {Number(emp.SueldoBase || 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusBadge
                            estado={emp.EsAsegurado ? "APROBADO" : "OBSERVADO"}
                            label={emp.EsAsegurado ? "Asegurado" : "Externo"}
                          />
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">{emp.FechaIngreso || "-"}</td>
                        <td className="py-2.5 px-3 text-center">
                          <StatusBadge estado={emp.Activo !== false ? "ACTIVO" : "INACTIVO"} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {empleados.length > 0 && <PaginacionTabla {...paginacionPersonal} />}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. SECCIÓN PLANILLAS DUALES (OFICIAL / INTERNA / EXCEL OCTUBRE 2026) */}
      {/* ========================================================================= */}
      {pestañaActiva === "planillas" && (
        <div className="space-y-4">
          <GestionPlanillas sucursal={sucursal} sucursalesPermitidas={sucursalesPermitidas} />
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. SECCIÓN EXCEL DON OSVALDO */}
      {/* ========================================================================= */}
      {pestañaActiva === "excel" && (
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-3">
              <span className="p-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded border border-slate-200 dark:border-slate-800">
                <FileSpreadsheet className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  Importador de Asistencia Mensual
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Procesamiento de horas trabajadas y cálculo automático de deducciones por faltas
                </p>
              </div>
            </div>

            <form onSubmit={handleSubirExcel} className="space-y-4 pt-2">
              {periodos.length > 0 && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Periodo Laboral a Aplicar:
                  </label>
                  <select
                    value={periodoSeleccionado || ""}
                    onChange={(e) => setPeriodoSeleccionado(e.target.value)}
                    className="w-full text-xs h-9 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-300 font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
                  >
                    {periodos.map((p) => (
                      <option key={p.IdPeriodoNomina || p.id} value={p.IdPeriodoNomina || p.id}>
                        {p.NombrePeriodo || `Periodo ${p.Mes}/${p.Anio}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Seleccionar archivo Excel (.xlsx / .xls):
                </label>
                <Input
                  type="file"
                  accept=".xlsx, .xls"
                  onChange={(e) => setArchivoExcel(e.target.files[0])}
                  className="text-xs cursor-pointer h-9 rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <Button
                type="submit"
                disabled={subiendoExcel || !archivoExcel}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs h-8 gap-2 rounded"
              >
                <UploadCloud className="h-4 w-4" />
                {subiendoExcel ? "Procesando Asistencia..." : "Importar y Aplicar Faltas"}
              </Button>
            </form>

            {resultadoExcel && (
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded text-xs space-y-1">
                <p className="font-bold text-slate-900 dark:text-slate-100">
                  Procesamiento Exitoso:
                </p>
                <p className="text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                  • Empleados identificados y procesados: {resultadoExcel.empleados_procesados || 0}
                </p>
                <p className="text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                  • Total de horas efectivas leídas: {resultadoExcel.total_horas_leidas || 0} hrs
                </p>
                <p className="text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                  • Faltas (valores negativos) registradas: {resultadoExcel.total_faltas_registradas || 0}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. SECCIÓN FINIQUITOS (ART. 13 LGT) */}
      {/* ========================================================================= */}
      {pestañaActiva === "finiquitos" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded border border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                Liquidaciones y Finiquitos Laborales (Ley General del Trabajo)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Cálculo exacto por diferencia de fechas calendario. Requiere antigüedad mínima de 3 meses (≥ 90 días).
              </p>
            </div>
            <Button
              onClick={() => setModalNuevoFiniquito(true)}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium gap-1.5 h-8 rounded"
            >
              <Calculator className="h-3.5 w-3.5" />
              Nuevo Cálculo Ministerial
            </Button>
          </div>

          {/* Listado de Finiquitos */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 uppercase text-[11px] font-semibold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Trabajador</th>
                  <th className="py-2.5 px-3">Periodo Laboral</th>
                  <th className="py-2.5 px-3">Antigüedad Calendario</th>
                  <th className="py-2.5 px-3 text-right">Sueldo Promedio</th>
                  <th className="py-2.5 px-3 text-right">Indemnización (Art. 13)</th>
                  <th className="py-2.5 px-3 text-right">Líquido Finiquito</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cargandoFiniquitos ? (
                  <tr>
                    <td colSpan="7" className="p-8 text-center text-slate-500 dark:text-slate-400">
                      Cargando finiquitos...
                    </td>
                  </tr>
                ) : finiquitosList.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="p-8 text-center text-slate-500 dark:text-slate-400">
                      No hay registros de finiquitos procesados.
                    </td>
                  </tr>
                ) : (
                  finiquitosList.map((f, idx) => (
                    <tr key={`fin-${f.IdFiniquito || f.id || idx}-${idx}`} className="hover:bg-slate-50/80 dark:bg-slate-800/70 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        {f.NombreEmpleado || `Empleado #${f.IdUsuario}`}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {f.FechaIngreso} al {f.FechaRetiro}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {f.AniosServicio}a {f.MesesServicio}m {f.DiasServicio}d
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        Bs. {Number(f.SueldoPromedio || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-medium">
                        Bs. {Number(f.IndemnizacionLegal || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        Bs. {Number(f.LiquidoPagable || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <StatusBadge estado={f.Estado || "CALCULADO"} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. SECCIÓN NO VENTA PRORRATEADA */}
      {/* ========================================================================= */}
      {pestañaActiva === "noventa" && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white dark:bg-slate-900 p-3.5 sm:p-4 rounded border border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                Deducción Compartida de "No Venta"
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Prorrateo en partes iguales entre los trabajadores involucrados para descontar en la planilla interna
              </p>
            </div>
            <Button
              onClick={() => setModalNuevaNoVenta(true)}
              className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium gap-1.5 h-8 rounded"
            >
              <DollarSign className="h-3.5 w-3.5" />
              Registrar Deuda Compartida
            </Button>
          </div>

          {/* Listado de No Venta */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 uppercase text-[11px] font-semibold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Concepto</th>
                  <th className="py-2.5 px-3">Periodo Aplicación</th>
                  <th className="py-2.5 px-3 text-right">Monto Global</th>
                  <th className="py-2.5 px-3">Trabajadores</th>
                  <th className="py-2.5 px-3 text-right">Cuota Individual</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {deudasNoVenta.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="p-8 text-center text-slate-500 dark:text-slate-400">
                      No hay registros de "No Venta" pendientes de deducción.
                    </td>
                  </tr>
                ) : (
                  deudasNoVenta.map((nv, idx) => (
                    <tr key={`nv-${nv.id || idx}-${idx}`} className="hover:bg-slate-50/80 dark:bg-slate-800/70 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                        {nv.concepto}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {nv.mes_aplicacion}/{nv.anio_aplicacion}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700 font-medium">
                        Bs. {Number(nv.monto_total || 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-400">{nv.cantidad_empleados || 0} personas</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        Bs. {Number(nv.cuota_individual || 0).toFixed(2)} / pers.
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <StatusBadge estado={nv.estado || "PENDIENTE"} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL NUEVO FINIQUITO (MINISTERIAL ART. 13 LGT) */}
      {/* ========================================================================= */}
      <Dialog open={modalNuevoFiniquito} onOpenChange={setModalNuevoFiniquito}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-md rounded">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Calculator className="h-4 w-4 text-slate-700 dark:text-slate-300" />
              Cálculo de Finiquito según Art. 13 LGT
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCalcularFiniquito} className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Empleado:
                </label>
                <select
                  value={formFiniquito.id_usuario}
                  onChange={(e) => {
                    const emp = empleados.find((x) => (x.IdUsuario || x.id) == e.target.value);
                    setFormFiniquito({
                      ...formFiniquito,
                      id_usuario: e.target.value,
                      fecha_ingreso: emp?.FechaIngreso || "",
                      sueldo_mes_1: emp?.SueldoBase || "",
                      sueldo_mes_2: emp?.SueldoBase || "",
                      sueldo_mes_3: emp?.SueldoBase || ""
                    });
                  }}
                  required
                  className="w-full px-2.5 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="">Seleccione un empleado...</option>
                  {empleados.map((emp, idx) => (
                    <option key={`opt-fin-emp-${emp.IdUsuario || emp.id || idx}-${idx}`} value={emp.IdUsuario || emp.id}>
                      {emp.NombreCompleto || `${emp.Nombres} ${emp.Apellidos}`} (CI: {emp.CI})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Motivo de Retiro:
                </label>
                <select
                  value={formFiniquito.motivo}
                  onChange={(e) => setFormFiniquito({ ...formFiniquito, motivo: e.target.value })}
                  className="w-full px-2.5 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-xs focus:outline-none focus:ring-1 focus:ring-slate-900"
                >
                  <option value="DESPIDO_INJUSTIFICADO">Despido Intempestivo</option>
                  <option value="RETIRO_VOLUNTARIO">Retiro Voluntario</option>
                  <option value="CONCLUSION_CONTRATO">Conclusión de Contrato</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Fecha de Ingreso:
                </label>
                <Input
                  type="date"
                  value={formFiniquito.fecha_ingreso}
                  onChange={(e) => setFormFiniquito({ ...formFiniquito, fecha_ingreso: e.target.value })}
                  required
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Fecha de Retiro:
                </label>
                <Input
                  type="date"
                  value={formFiniquito.fecha_retiro}
                  onChange={(e) => setFormFiniquito({ ...formFiniquito, fecha_retiro: e.target.value })}
                  required
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                Últimos 3 Sueldos Percibidos (Base Promedio):
              </span>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">Mes 1 (Bs):</label>
                  <Input
                    type="number"
                    step="0.01"
                    value={formFiniquito.sueldo_mes_1}
                    onChange={(e) => setFormFiniquito({ ...formFiniquito, sueldo_mes_1: e.target.value })}
                    required
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">Mes 2 (Bs):</label>
                  <Input
                    type="number"
                    step="0.01"
                    value={formFiniquito.sueldo_mes_2}
                    onChange={(e) => setFormFiniquito({ ...formFiniquito, sueldo_mes_2: e.target.value })}
                    required
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">Mes 3 (Bs):</label>
                  <Input
                    type="number"
                    step="0.01"
                    value={formFiniquito.sueldo_mes_3}
                    onChange={(e) => setFormFiniquito({ ...formFiniquito, sueldo_mes_3: e.target.value })}
                    required
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              disabled={calculandoFiniquito}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs h-8 rounded"
            >
              {calculandoFiniquito ? "Calculando..." : "Calcular Beneficios Sociales"}
            </Button>
          </form>

          {resultadoCalculoFiniquito && (
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-2 mt-2">
              <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  Antigüedad Calculada:
                </span>
                <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {resultadoCalculoFiniquito.AniosServicio} años, {resultadoCalculoFiniquito.MesesServicio} meses, {resultadoCalculoFiniquito.DiasServicio} días
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                <div>• Sueldo Promedio: Bs. {Number(resultadoCalculoFiniquito.SueldoPromedio || 0).toFixed(2)}</div>
                <div>• Indemnización: Bs. {Number(resultadoCalculoFiniquito.IndemnizacionLegal || 0).toFixed(2)}</div>
                <div>• Aguinaldo Duodécimas: Bs. {Number(resultadoCalculoFiniquito.AguinaldoDuodecimas || 0).toFixed(2)}</div>
                <div>• Vacación Pendiente: Bs. {Number(resultadoCalculoFiniquito.VacacionCompensable || 0).toFixed(2)}</div>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-2 flex justify-between items-center text-sm font-bold text-slate-900 dark:text-slate-100">
                <span>TOTAL A LIQUIDAR:</span>
                <span className="font-mono tabular-nums">Bs. {Number(resultadoCalculoFiniquito.LiquidoPagable || 0).toFixed(2)}</span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL NUEVA NO VENTA COMPARTIDA */}
      {/* ========================================================================= */}
      <Dialog open={modalNuevaNoVenta} onOpenChange={setModalNuevaNoVenta}>
        <DialogContent className="w-full sm:max-w-md p-5 sm:p-6 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-md rounded">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-slate-700 dark:text-slate-300" />
              Prorrateo de "No Venta" Compartida
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearNoVenta} className="space-y-4 pt-2">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Monto Total a Descontar (Bs):
              </label>
              <Input
                type="number"
                step="0.01"
                placeholder="Ej. 1200"
                value={formNoVenta.monto_total}
                onChange={(e) => setFormNoVenta({ ...formNoVenta, monto_total: e.target.value })}
                required
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Concepto / Justificación:
              </label>
              <Input
                placeholder="Faltante de paquete o mercadería no entregada"
                value={formNoVenta.concepto}
                onChange={(e) => setFormNoVenta({ ...formNoVenta, concepto: e.target.value })}
                required
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Seleccionar Trabajadores Responsables:
              </label>
              <div className="max-h-40 overflow-y-auto border border-slate-300 dark:border-slate-700 rounded p-2 space-y-1.5 text-xs">
                {empleados.map((emp, idx) => {
                  const idEmp = emp.IdUsuario || emp.id;
                  const seleccionado = formNoVenta.empleados_seleccionados.includes(idEmp);
                  return (
                    <label key={`lbl-nv-emp-${idEmp}-${idx}`} className="flex items-center gap-2 cursor-pointer hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={seleccionado}
                        onChange={(e) => {
                          const nuevo = e.target.checked
                            ? [...formNoVenta.empleados_seleccionados, idEmp]
                            : formNoVenta.empleados_seleccionados.filter((x) => x !== idEmp);
                          setFormNoVenta({ ...formNoVenta, empleados_seleccionados: nuevo });
                        }}
                      />
                      <span className="text-slate-800 dark:text-slate-200">{emp.NombreCompleto || `${emp.Nombres} ${emp.Apellidos}`}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {formNoVenta.monto_total && formNoVenta.empleados_seleccionados.length > 0 && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/70 border border-amber-200 rounded text-xs font-semibold text-amber-800 dark:text-amber-300 font-mono tabular-nums">
                Cuota por trabajador: Bs.{" "}
                {(
                  parseFloat(formNoVenta.monto_total) /
                  formNoVenta.empleados_seleccionados.length
                ).toFixed(2)}{" "}
                ({formNoVenta.empleados_seleccionados.length} empleados)
              </div>
            )}

            <Button
              type="submit"
              disabled={guardandoNoVenta}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs h-8 rounded"
            >
              {guardandoNoVenta ? "Guardando..." : "Asignar Deducciones"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
