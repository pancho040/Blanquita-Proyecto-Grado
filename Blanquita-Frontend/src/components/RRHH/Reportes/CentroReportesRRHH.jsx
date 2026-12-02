import {
  StatusBadge,
  PageHeader,
  BranchFilter,
  TabPills,
  SelectField,
  PaginacionTabla,
} from "@/components/common";
import React, { useState, useEffect, useCallback } from "react";
import {
  Clock,
  DollarSign,
  Users,
  Printer,
  Download,
  RotateCw,
  Search,
  Filter,
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  FileSpreadsheet,
  Award,
  FileText,
} from "lucide-react";
import BandejaDocumentos from "@/components/Firma/BandejaDocumentos";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import ReporteKpisGrid, { formatCurrency } from "@/components/common/Reportes/ReporteKpisGrid";
import ReporteHeaderFormal from "@/components/common/Reportes/ReporteHeaderFormal";
import { usePaginacion } from "@/hooks/usePaginacion";
import { exportarAExcelCSV } from "@/components/common/Reportes/exportarCsv";
import {
  getReporteAsistenciaPuntualidad,
  getReporteNominaHistorica,
} from "@/services/Reportes/reportesService";
import { usePaginaSucursal } from "@/stores/branchStore";

const TABS = [
  { id: "asistencia", label: "Asistencia y Puntualidad", icon: Clock },
  { id: "nomina", label: "Nómina Histórica y Haberes", icon: FileSpreadsheet },
  { id: "documentos_firmables", label: "Documentos Firmables", icon: FileText },
];

const MESES = [
  { val: 1, label: "Enero" },
  { val: 2, label: "Febrero" },
  { val: 3, label: "Marzo" },
  { val: 4, label: "Abril" },
  { val: 5, label: "Mayo" },
  { val: 6, label: "Junio" },
  { val: 7, label: "Julio" },
  { val: 8, label: "Agosto" },
  { val: 9, label: "Septiembre" },
  { val: 10, label: "Octubre" },
  { val: 11, label: "Noviembre" },
  { val: 12, label: "Diciembre" },
];

export default function CentroReportesRRHH({ usuario = null }) {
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

  const [tabActiva, setTabActiva] = useState("asistencia");
  const [loading, setLoading] = useState(false);
  const [reporteData, setReporteData] = useState({ metricas: {}, data: [] });
  const paginacion = usePaginacion(reporteData.data || [], 15);

  // Filtros Comunes
  const [busqueda, setBusqueda] = useState("");
  const [filtroArea, setFiltroArea] = useState("TODOS");
  const [filtroTipoPersonal, setFiltroTipoPersonal] = useState("TODOS"); // "TODOS" | "INTERNO" | "EXTERNO"

  // Filtros Asistencia
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");

  // Filtros Nómina
  const hoy = new Date();
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [gestion, setGestion] = useState(hoy.getFullYear());

  const cargarReporte = useCallback(async () => {
    if (!listoParaConsultar) return;
    setLoading(true);
    try {
      let res = { metricas: {}, data: [] };
      const baseParams = {
        busqueda: busqueda || undefined,
        area: filtroArea !== "TODOS" ? filtroArea : undefined,
        es_asegurado:
          filtroTipoPersonal === "INTERNO"
            ? true
            : filtroTipoPersonal === "EXTERNO"
            ? false
            : undefined,
        id_sucursal: sucursal === "todas" ? undefined : Number(sucursal),
      };

      if (tabActiva === "asistencia") {
        res = await getReporteAsistenciaPuntualidad({
          ...baseParams,
          fecha_inicio: fechaInicio || undefined,
          fecha_fin: fechaFin || undefined,
        });
      } else if (tabActiva === "nomina") {
        res = await getReporteNominaHistorica({
          ...baseParams,
          mes: mes || undefined,
          anio: gestion || undefined,
        });
      }
      setReporteData(res);
    } catch (err) {
      toast.error(err.message || "Error al cargar reporte de RRHH");
      setReporteData({ metricas: {}, data: [] });
    } finally {
      setLoading(false);
    }
  }, [tabActiva, fechaInicio, fechaFin, mes, gestion, busqueda, filtroArea, filtroTipoPersonal, sucursal, listoParaConsultar]);

  useEffect(() => {
    cargarReporte();
  }, [cargarReporte]);

  const limpiarFiltros = () => {
    setFechaInicio("");
    setFechaFin("");
    setBusqueda("");
    setFiltroArea("TODOS");
    setFiltroTipoPersonal("TODOS");
    setMes(hoy.getMonth() + 1);
    setGestion(hoy.getFullYear());
  };

  const exportarCSVActual = () => {
    if (!reporteData.data || reporteData.data.length === 0) {
      toast.warning("No hay registros para exportar en este período");
      return;
    }

    if (tabActiva === "asistencia") {
      const columnas = {
        fecha: "Fecha",
        empleado_nombre: "Empleado",
        ci: "C.I.",
        tipo_personal: "Tipo Personal",
        cargo: "Cargo",
        area: "Área",
        turno: "Turno Asignado",
        hora_real_entrada: "Hora Entrada",
        hora_real_salida: "Hora Salida",
        minutos_atraso: "Atraso (Minutos)",
        horas_extra: "Horas Extra",
        estado_asistencia: "Estado Asistencia",
      };
      exportarAExcelCSV("Reporte_Asistencia_Puntualidad_RRHH", columnas, reporteData.data);
    } else if (tabActiva === "nomina") {
      const columnas = {
        periodo: "Período (Mes/Año)",
        empleado_nombre: "Empleado",
        ci: "C.I.",
        tipo_personal: "Tipo Personal",
        area: "Área",
        cargo: "Cargo",
        dias_trabajados: "Días Trab.",
        sueldo_basico: "Haber Básico (Bs.)",
        horas_extra_bs: "Horas Extra (Bs.)",
        comisiones_bs: "Comisiones (Bs.)",
        bonos_bs: "Bonos (Bs.)",
        total_ganado: "Total Ganado Bruto (Bs.)",
        afp_bs: "Aporte AFP Ley (Bs.)",
        anticipos_bs: "Anticipos (Bs.)",
        otras_deducciones_bs: "Otros Descuentos (Bs.)",
        total_descuento: "Total Descuentos (Bs.)",
        liquido_pagable: "Líquido Pagable Neto (Bs.)",
        aprobada: "Planilla Aprobada",
      };
      exportarAExcelCSV(`Reporte_Nomina_Salarial_${mes}_${gestion}`, columnas, reporteData.data);
    }
    toast.success("Reporte exportado exitosamente a CSV/Excel");
  };

  const handlePrint = () => {
    window.print();
  };

  const renderKpis = () => {
    const m = reporteData.metricas || {};
    if (tabActiva === "asistencia") {
      const totalReg = m.total_registros || 0;
      const puntual = m.total_puntuales || 0;
      const pctPuntual = totalReg > 0 ? (puntual / totalReg) * 100 : 0;
      return (
        <ReporteKpisGrid
          kpis={[
            {
              titulo: "Total Marcaciones",
              valor: totalReg,
              subtitulo: "Jornadas computadas",
              icono: Clock,
              colorScheme: "blue",
              formato: "numero",
            },
            {
              titulo: "Índice de Puntualidad",
              valor: `${pctPuntual.toFixed(1)}%`,
              subtitulo: `${puntual} marcaciones dentro de tolerancia`,
              icono: CheckCircle2,
              colorScheme: "emerald",
            },
            {
              titulo: "Minutos de Atraso Acumulados",
              valor: `${m.total_minutos_atraso || 0} min`,
              subtitulo: `Demoras registradas en el período`,
              icono: AlertTriangle,
              colorScheme: "amber",
            },
            {
              titulo: "Horas Extra Acumuladas",
              valor: `${Number(m.total_horas_extra || 0).toFixed(1)} hrs`,
              subtitulo: `${m.total_faltas || 0} faltas registradas`,
              icono: TrendingUp,
              colorScheme: "sky",
            },
          ]}
        />
      );
    } else if (tabActiva === "nomina") {
      return (
        <ReporteKpisGrid
          kpis={[
            {
              titulo: "Boletas Liquidadas",
              valor: m.cantidad_boletas || 0,
              subtitulo: "Personal con planilla generada",
              icono: Users,
              colorScheme: "blue",
              formato: "numero",
            },
            {
              titulo: "Masa Salarial Bruta",
              valor: m.total_bruto_acumulado_bs || 0,
              subtitulo: `Comisiones Chofer: ${formatCurrency(m.total_comisiones_reparto_bs || 0)}`,
              icono: Award,
              colorScheme: "amber",
              formato: "moneda",
            },
            {
              titulo: "Retenciones y Deducciones",
              valor: m.total_deducciones_bs || 0,
              subtitulo: `AFPs: ${formatCurrency(m.total_afp_ley_bs || 0)} | Anticipos: ${formatCurrency(m.total_anticipos_deducidos_bs || 0)}`,
              icono: TrendingDown,
              colorScheme: "rose",
              formato: "moneda",
            },
            {
              titulo: "Líquido Pagable Total",
              valor: m.total_liquido_pagable_bs || 0,
              subtitulo: "Desembolso neto para haberes",
              icono: DollarSign,
              colorScheme: "emerald",
              formato: "moneda",
            },
          ]}
        />
      );
    }
    return null;
  };

  return (
    <div className="space-y-4">
      {/* Membrete formal para impresión */}
      <ReporteHeaderFormal
        titulo={
          tabActiva === "asistencia"
            ? "Reporte de Asistencia, Puntualidad y Horas Laborales"
            : `Reporte de Planilla Salarial y Nómina Histórica - ${MESES.find((m) => m.val === Number(mes))?.label || mes} ${gestion}`
        }
        subtitulo="Módulo de Recursos Humanos y Gestión del Talento"
        rangoFechas={
          tabActiva === "asistencia"
            ? fechaInicio && fechaFin
              ? `${fechaInicio} al ${fechaFin}`
              : fechaInicio
              ? `Desde ${fechaInicio}`
              : fechaFin
              ? `Hasta ${fechaFin}`
              : "Período Completo / Histórico"
            : `Período Liquidado: ${mes}/${gestion}`
        }
      />

      {/* Header en pantalla con PageHeader y BranchFilter */}
      <div className="no-print">
        <PageHeader
          title="Centro de Reportes de Recursos Humanos"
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={cargarReporte}
            disabled={loading}
            className="gap-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 border-slate-300 dark:border-slate-700 h-8 rounded"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#1C96C5]" : ""}`} />
            Actualizar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="gap-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 border-slate-300 dark:border-slate-700 h-8 rounded"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
            Imprimir
          </Button>
          <Button
            type="button"
            variant="brand"
            size="sm"
            onClick={exportarCSVActual}
            className="gap-1.5 cursor-pointer h-8 rounded"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar CSV
          </Button>
        </PageHeader>
      </div>

      {/* Pestañas de Navegación */}
      <TabPills
        variant="bar"
        tabActiva={tabActiva}
        alCambiarTab={setTabActiva}
        tabs={TABS.map((t) => ({ id: t.id, label: t.label, icon: t.icon }))}
      />

      {tabActiva === "documentos_firmables" ? (
        <div className="mt-4">
          <BandejaDocumentos usuario={usuario} modulo="RRHH" />
        </div>
      ) : (
        <>
          {/* KPIs superiores */}
          {renderKpis()}

      {/* Barra de Filtros */}
      <div className="no-print bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex items-center gap-2 mb-3 text-slate-700 dark:text-slate-300 font-semibold text-sm">
          <Filter className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8]" />
          Filtros de Búsqueda y Parámetros
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {tabActiva === "asistencia" ? (
            <>
              <div>
                <Label className="text-xs text-slate-600 dark:text-slate-400 font-medium mb-1 block">Desde Fecha</Label>
                <Input
                  type="date"
                  value={fechaInicio}
                  onChange={(e) => setFechaInicio(e.target.value)}
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <Label className="text-xs text-slate-600 dark:text-slate-400 font-medium mb-1 block">Hasta Fecha</Label>
                <Input
                  type="date"
                  value={fechaFin}
                  onChange={(e) => setFechaFin(e.target.value)}
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </>
          ) : (
            <>
              <SelectField
                etiqueta="Mes de Planilla"
                value={mes}
                onValueChange={(val) => setMes(Number(val))}
                opciones={MESES.map((m) => ({ value: m.val, label: m.label }))}
              />
              <div>
                <Label className="text-xs text-slate-600 dark:text-slate-400 font-medium mb-1 block">Gestión / Año</Label>
                <Input
                  type="number"
                  value={gestion}
                  onChange={(e) => setGestion(Number(e.target.value))}
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono"
                  placeholder="2026"
                />
              </div>
            </>
          )}

          {/* Filtro por Tipo de Personal */}
          <SelectField
            etiqueta="Tipo de Personal"
            value={filtroTipoPersonal}
            onValueChange={setFiltroTipoPersonal}
            opciones={[
              { value: "TODOS", label: "Interno y Externo" },
              { value: "INTERNO", label: "Personal Interno (Aseg.)" },
              { value: "EXTERNO", label: "Personal Externo" },
            ]}
          />

          {/* Filtro por Área */}
          <SelectField
            etiqueta="Área de Trabajo"
            value={filtroArea}
            onValueChange={setFiltroArea}
            opciones={[
              { value: "TODOS", label: "Todas las Áreas" },
              { value: "Producción Planta", label: "Producción Planta" },
              { value: "Rebobinado", label: "Rebobinado" },
              { value: "Operaciones", label: "Operaciones" },
              { value: "Logística", label: "Logística" },
              { value: "Ventas", label: "Ventas" },
              { value: "Comercial", label: "Comercial" },
              { value: "Contabilidad", label: "Contabilidad" },
              { value: "Administración", label: "Administración" },
            ]}
          />

          {/* Búsqueda por Empleado */}
          <div>
            <Label className="text-xs text-slate-600 dark:text-slate-400 font-medium mb-1 block">Búsqueda rápida</Label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2.5 top-2 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Nombre, apellido, C.I., cargo..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="pl-8 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
        </div>

        <div className="mt-3 flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={limpiarFiltros}
            className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            Limpiar filtros
          </Button>
        </div>
      </div>

      {/* Tablas de Datos */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
            <RotateCw className="w-8 h-8 animate-spin text-sky-600" />
            <p className="text-sm font-medium">Cargando datos del reporte de recursos humanos...</p>
          </div>
        ) : reporteData.data && reporteData.data.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 gap-2">
            <Users className="w-10 h-10 stroke-[1.5]" />
            <p className="text-base font-semibold text-slate-600 dark:text-slate-400">No se encontraron registros</p>
            <p className="text-sm text-slate-400 dark:text-slate-500">Intente modificando el rango de fechas, mes o filtros de búsqueda.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {tabActiva === "asistencia" && (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Fecha</th>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">C.I.</th>
                    <th className="px-3 py-2">Cargo</th>
                    <th className="px-3 py-2">Turno</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Entrada</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Salida</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Atraso</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Horas Extra</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Estado</th>
                  </tr>
                </thead>
                {/* Cuerpo pantalla con paginación */}
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300 print:hidden">
                  {paginacion.itemsPaginados.map((item, idx) => {
                    const atraso = Number(item.minutos_atraso || 0);
                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap font-medium font-mono">{item.fecha}</td>
                        <td className="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">{item.empleado_nombre}</td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 font-mono">{item.ci}</td>
                        <td className="px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200">{item.cargo}</td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">{item.turno}</td>
                        <td className="px-3 py-2 text-xs text-center font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {item.hora_real_entrada ? String(item.hora_real_entrada).slice(0, 5) : "--:--"}
                        </td>
                        <td className="px-3 py-2 text-xs text-center font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {item.hora_real_salida ? String(item.hora_real_salida).slice(0, 5) : "--:--"}
                        </td>
                        <td className="px-3 py-2 text-xs text-center font-mono tabular-nums">
                          {atraso > 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#92400E]">
                              {atraso} min
                            </span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">0 min</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center font-mono tabular-nums font-medium">
                          {Number(item.horas_extra || 0) > 0 ? (
                            <span className="text-[#157A9E] dark:text-[#38BDF8] font-semibold">
                              +{Number(item.horas_extra).toFixed(1)} hrs
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">0.0</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center font-mono tabular-nums">
                          <StatusBadge estado={item.estado_asistencia === "PUNTUAL" ? "APROBADO" : item.estado_asistencia === "ATRASADO" ? "OBSERVADO" : item.estado_asistencia === "FALTA" ? "RECHAZADO" : "PENDIENTE"} label={item.estado_asistencia} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {/* Cuerpo impresión en papel con datos completos */}
                <tbody className="hidden print:table-row-group text-black">
                  {(reporteData.data || []).map((item, idx) => (
                    <tr key={`print-${item.id || idx}`}>
                      <td className="whitespace-nowrap">{item.fecha}</td>
                      <td className="font-semibold">{item.empleado_nombre}</td>
                      <td>{item.ci}</td>
                      <td>{item.cargo}</td>
                      <td>{item.turno}</td>
                      <td className="text-center">{item.hora_real_entrada ? String(item.hora_real_entrada).slice(0, 5) : "--:--"}</td>
                      <td className="text-center">{item.hora_real_salida ? String(item.hora_real_salida).slice(0, 5) : "--:--"}</td>
                      <td className="text-center">{Number(item.minutos_atraso || 0) > 0 ? `${item.minutos_atraso} min` : "0 min"}</td>
                      <td className="text-center">{Number(item.horas_extra || 0) > 0 ? `+${Number(item.horas_extra).toFixed(1)} hrs` : "0.0"}</td>
                      <td className="text-center font-bold">{item.estado_asistencia}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100/80 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-200 border-t-2 border-slate-300 dark:border-slate-700">
                    <td colSpan={7} className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Totales del Período ({reporteData.metricas?.total_registros || 0} registros):
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                      {reporteData.metricas?.total_minutos_atraso || 0} min
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold text-[#157A9E] dark:text-[#38BDF8]">
                      {Number(reporteData.metricas?.total_horas_extra || 0).toFixed(1)} hrs
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                      {reporteData.metricas?.total_puntuales || 0} Puntuales
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}

            {tabActiva === "nomina" && (
              <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Empleado</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">C.I.</th>
                    <th className="px-3 py-2">Cargo</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Haber Básico</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Horas Extra</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Bonos / Com.</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Total Ganado</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">AFP Ley</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Anticipos</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Total Desc.</th>
                    <th className="px-3 py-2 text-right font-mono tabular-nums">Líquido Pagable</th>
                    <th className="px-3 py-2 text-center font-mono tabular-nums">Estado</th>
                  </tr>
                </thead>
                {/* Cuerpo pantalla con paginación */}
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300 print:hidden">
                  {paginacion.itemsPaginados.map((item, idx) => (
                    <tr key={item.id || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">{item.empleado_nombre}</td>
                      <td className="px-3 py-2 text-xs">
                        {item.es_asegurado !== false ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#075985]">
                            Interno
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#92400E]">
                            Externo
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 font-mono">{item.ci}</td>
                      <td className="px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200">{item.cargo}</td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums">{formatCurrency(item.sueldo_basico || 0)}</td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(item.horas_extra_bs || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(Number(item.bonos_bs || 0) + Number(item.comisiones_bs || 0))}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-800/50">
                        {formatCurrency(item.total_ganado || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                        {formatCurrency(item.afp_bs || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-rose-700 dark:text-rose-400">
                        {formatCurrency(item.anticipos_bs || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-300 bg-rose-50/30 dark:bg-rose-950/70">
                        {formatCurrency(item.total_descuento || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/70">
                        {formatCurrency(item.liquido_pagable || 0)}
                      </td>
                      <td className="px-3 py-2 text-xs text-center font-mono tabular-nums">
                        <StatusBadge estado={item.aprobada ? "APROBADO" : "PENDIENTE"} label={item.aprobada ? "Aprobada" : "Borrador"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/* Cuerpo impresión en papel con datos completos */}
                <tbody className="hidden print:table-row-group text-black">
                  {(reporteData.data || []).map((item, idx) => (
                    <tr key={`print-${item.id || idx}`}>
                      <td className="font-semibold">{item.empleado_nombre}</td>
                      <td>{item.es_asegurado !== false ? "Interno" : "Externo"}</td>
                      <td>{item.ci}</td>
                      <td>{item.cargo}</td>
                      <td className="text-right">{formatCurrency(item.sueldo_basico || 0)}</td>
                      <td className="text-right">{formatCurrency(item.horas_extra_bs || 0)}</td>
                      <td className="text-right">{formatCurrency(Number(item.bonos_bs || 0) + Number(item.comisiones_bs || 0))}</td>
                      <td className="text-right font-bold">{formatCurrency(item.total_ganado || 0)}</td>
                      <td className="text-right">{formatCurrency(item.afp_bs || 0)}</td>
                      <td className="text-right">{formatCurrency(item.anticipos_bs || 0)}</td>
                      <td className="text-right font-bold">{formatCurrency(item.total_descuento || 0)}</td>
                      <td className="text-right font-bold">{formatCurrency(item.liquido_pagable || 0)}</td>
                      <td className="text-center font-bold">{item.aprobada ? "Aprobada" : "Borrador"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100/80 dark:bg-slate-800 font-semibold text-slate-800 dark:text-slate-200 border-t-2 border-slate-300 dark:border-slate-700">
                    <td colSpan={4} className="py-2.5 px-3 text-right font-mono tabular-nums">
                      Totales Nómina ({reporteData.metricas?.cantidad_boletas || 0} boletas):
                    </td>
                    <td colSpan={3} className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      Bonos/Com.: {formatCurrency(Number(reporteData.metricas?.total_bonos_bs || 0) + Number(reporteData.metricas?.total_comisiones_reparto_bs || 0))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatCurrency(reporteData.metricas?.total_bruto_acumulado_bs || 0)}
                    </td>
                    <td colSpan={3} className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-rose-700 dark:text-rose-400">
                      {formatCurrency(reporteData.metricas?.total_deducciones_bs || 0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300 text-sm">
                      {formatCurrency(reporteData.metricas?.total_liquido_pagable_bs || 0)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
              </div>
            )}
            <PaginacionTabla {...paginacion} />
          </div>
        )}

        {/* Firmas de Respaldo al Imprimir */}
        <div className="hidden print:grid grid-cols-2 gap-12 text-center text-[10px] pt-14 pb-4">
          <div>
            <div className="border-t border-black pt-1 w-2/3 mx-auto font-bold uppercase">
              Jefe de Recursos Humanos
            </div>
            <span className="text-[9px] text-gray-600">Revisado y Verificado</span>
          </div>
          <div>
            <div className="border-t border-black pt-1 w-2/3 mx-auto font-bold uppercase">
              Gerente General
            </div>
            <span className="text-[9px] text-gray-600">Shema Asociados S.R.L. - Aprobado</span>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
