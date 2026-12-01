import React, { useState, useEffect, useMemo } from "react";
import {
  Users,
  Calendar,
  Clock,
  Fingerprint,
  FileText,
  Settings2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Building2,
  Briefcase,
  ChevronRight,
  UserCheck,
  UserX,
  TrendingUp,
  FileCheck2,
  Layers
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/common/StatusBadge";
import { toast } from "sonner";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import SelectField from "@/components/common/SelectField";
import { usePaginaSucursal } from "@/stores/branchStore";

import {
  ObtenerInicioRRHHResumen,
} from "@/services/RRHH/RRHHService";

export default function InicioRRHH({ usuario = null }) {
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

  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [resumen, setResumen] = useState(null);
  const [empleados, setEmpleados] = useState([]);
  const [asistenciaHoy, setAsistenciaHoy] = useState([]);
  const [turnos, setTurnos] = useState([]);
  const [fechaActual, setFechaActual] = useState("");
  const [filtroTipoPersonal, setFiltroTipoPersonal] = useState("TODOS"); // "TODOS" | "INTERNO" | "EXTERNO"
  const [filtroArea, setFiltroArea] = useState("TODAS");

  useEffect(() => {
    const f = new Intl.DateTimeFormat("es-BO", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date());
    setFechaActual(f.charAt(0).toUpperCase() + f.slice(1));
  }, []);

  const cargarDatos = async (forzar = false) => {
    if (!listoParaConsultar) return;
    if (forzar) {
      setRefrescando(true);
    } else {
      setCargando(true);
    }

    try {
      const hoyStr = new Date().toISOString().split("T")[0];
      const sid = sucursal === "todas" ? null : Number(sucursal);

      const data = await ObtenerInicioRRHHResumen(sid, hoyStr, { forceRefresh: forzar });

      setResumen(data?.resumen || null);
      setEmpleados(Array.isArray(data?.empleados) ? data.empleados : []);
      setAsistenciaHoy(Array.isArray(data?.asistencia_hoy) ? data.asistencia_hoy : []);
      setTurnos(Array.isArray(data?.turnos) ? data.turnos : []);
    } catch (err) {
      console.error("Error al cargar dashboard de RRHH:", err);
      toast.error("No se pudieron cargar todos los indicadores de RRHH.");
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  };

  useEffect(() => {
    if (listoParaConsultar) {
      cargarDatos();
    }
  }, [sucursal, listoParaConsultar]);

  // Filtrado por Tipo de Personal (Interno/Asegurado vs Externo) y por Área
  const empleadosPorTipo = useMemo(() => {
    return empleados.filter((emp) => {
      const esInterno = emp.EsAsegurado !== false;
      if (filtroTipoPersonal === "INTERNO") return esInterno;
      if (filtroTipoPersonal === "EXTERNO") return !esInterno;
      return true;
    });
  }, [empleados, filtroTipoPersonal]);

  const empleadosFiltrados = useMemo(() => {
    if (filtroArea === "TODAS") return empleadosPorTipo;
    return empleadosPorTipo.filter((emp) => (emp.Area || "General") === filtroArea);
  }, [empleadosPorTipo, filtroArea]);

  const desgloseArea = useMemo(() => {
    const mapa = {};
    empleadosPorTipo.forEach((emp) => {
      const area = emp.Area || "General";
      if (!mapa[area]) {
        mapa[area] = { total: 0, internos: 0, externos: 0 };
      }
      mapa[area].total += 1;
      if (emp.EsAsegurado !== false) {
        mapa[area].internos += 1;
      } else {
        mapa[area].externos += 1;
      }
    });
    return Object.entries(mapa).sort((a, b) => b[1].total - a[1].total);
  }, [empleadosPorTipo]);

  const hayFiltroActivo = filtroTipoPersonal !== "TODOS" || filtroArea !== "TODAS";
  const idsFiltrados = useMemo(
    () => new Set(empleadosFiltrados.map((e) => Number(e.IdUsuario || e.IdEmpleado))),
    [empleadosFiltrados]
  );

  const asistenciaFiltrada = useMemo(() => {
    if (!hayFiltroActivo) return asistenciaHoy;
    return asistenciaHoy.filter((a) => idsFiltrados.has(Number(a.IdUsuario)));
  }, [asistenciaHoy, hayFiltroActivo, idsFiltrados]);

  const totalActivos = hayFiltroActivo
    ? empleadosFiltrados.length
    : (empleados.length || resumen?.TotalEmpleadosActivos || 0);
  const totalInternos = empleadosFiltrados.filter((e) => e.EsAsegurado !== false).length;
  const totalExternos = empleadosFiltrados.filter((e) => e.EsAsegurado === false).length;
  const masaSalarialFiltrada = hayFiltroActivo
    ? empleadosFiltrados.reduce((acc, e) => acc + Number(e.SueldoBasico || 0), 0)
    : (empleados.length > 0
        ? empleados.reduce((acc, e) => acc + Number(e.SueldoBasico || 0), 0)
        : Number(resumen?.MasaSalarialMensual || 0));

  const totalMarcaciones = hayFiltroActivo
    ? asistenciaFiltrada.filter((a) => a.HoraEntrada).length
    : (resumen?.AsistenciasHoy || asistenciaHoy.length || 0);
  const faltasHoy = hayFiltroActivo
    ? asistenciaFiltrada.filter((a) => a.EsFalta).length
    : (resumen?.FaltasHoy || 0);
  const tasaAsistencia = totalActivos > 0 ? Math.round((totalMarcaciones / totalActivos) * 100) : 0;
  const atrasosHoy = asistenciaFiltrada.filter((a) => a.Estado === "ATRASO" || (a.MinutosAtraso && a.MinutosAtraso > 0)).length;

  return (
    <div className="space-y-6">
      {/* 1. ENCABEZADO INDUSTRIAL RRHH CON PAGEHEADER Y BRANCHFILTER */}
      <PageHeader
        title="Dashboard de Personal"
        subtitle={`${fechaActual} · Cobertura operativa de turnos, puntualidad y administración salarial.`}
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
        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-52">
            <SelectField
              value={filtroTipoPersonal}
              onValueChange={(val) => {
                setFiltroTipoPersonal(val);
                setFiltroArea("TODAS");
              }}
              selectClassName="h-8 text-xs"
              opciones={[
                { value: "TODOS", label: "Personal: Interno y Externo" },
                { value: "INTERNO", label: "Solo Personal Interno (Aseg.)" },
                { value: "EXTERNO", label: "Solo Personal Externo" },
              ]}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => cargarDatos(true)}
            disabled={refrescando || cargando}
            className="text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 h-8 font-medium rounded"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-slate-400 ${refrescando ? "animate-spin text-[#1C96C5]" : ""}`} />
            {refrescando ? "Sincronizando..." : "Actualizar"}
          </Button>
        </div>
      </PageHeader>

      {/* 2. KPIS CLAVE DE RRHH */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Colaboradores Activos */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Plantilla Activa</span>
              <Users className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
            </div>
            <div className="text-2xl font-bold tabular-nums font-mono text-slate-900 dark:text-slate-100">
              {cargando ? "---" : totalActivos}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
              {cargando ? "Cargando..." : `${totalInternos} int. · ${totalExternos} ext.`}
            </p>
          </CardContent>
        </Card>

        {/* Presentes Hoy */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Presentes Hoy</span>
              <UserCheck className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div className="text-2xl font-bold tabular-nums font-mono text-emerald-700 dark:text-emerald-400">
              {cargando ? "---" : totalMarcaciones}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">Marcaciones efectivas</p>
          </CardContent>
        </Card>

        {/* Atrasos */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Atrasos de Hoy</span>
              <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="text-2xl font-bold tabular-nums font-mono text-amber-700 dark:text-amber-400">
              {cargando ? "---" : atrasosHoy}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">Superaron tolerancia</p>
          </CardContent>
        </Card>

        {/* Faltas */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Ausencias</span>
              <UserX className="h-3.5 w-3.5 text-red-600 dark:text-rose-400" />
            </div>
            <div className="text-2xl font-bold tabular-nums font-mono text-red-700 dark:text-rose-400">
              {cargando ? "---" : faltasHoy}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">Faltas registradas</p>
          </CardContent>
        </Card>

        {/* Turnos Activos */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Turnos Planta</span>
              <Layers className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
            </div>
            <div className="text-2xl font-bold tabular-nums font-mono text-slate-900 dark:text-slate-100">
              {cargando ? "---" : (turnos.length || 4)}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">Horarios en uso</p>
          </CardContent>
        </Card>

        {/* Presupuesto Salarial */}
        <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
          <CardContent className="p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
              <span className="text-[10px] font-semibold uppercase tracking-wider">Masa Salarial</span>
              <FileCheck2 className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
            </div>
            <div className="text-xl font-bold tabular-nums font-mono text-slate-900 dark:text-slate-100">
              {cargando ? "---" : `Bs. ${parseFloat(masaSalarialFiltrada || 0).toLocaleString("es-BO", { maximumFractionDigits: 0 })}`}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">Sueldo básico total</p>
          </CardContent>
        </Card>
      </div>

      {/* 3. DOS COLUMNAS DE ANÁLISIS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* COLUMNA 1: DISTRIBUCIÓN POR ÁREA Y COBERTURA (1 COL) */}
        <div className="space-y-6 lg:col-span-1">
          {/* Distribución por Áreas */}
          <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
            <CardHeader className="p-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2">
                <span>Personal por Área</span>
                <div className="flex items-center gap-2">
                  {filtroArea !== "TODAS" && (
                    <button
                      type="button"
                      onClick={() => setFiltroArea("TODAS")}
                      className="text-[11px] font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline cursor-pointer"
                    >
                      Ver todas
                    </button>
                  )}
                  <span className="text-xs tabular-nums font-mono font-normal text-slate-500 dark:text-slate-400">
                    {empleadosPorTipo.length} colab.
                  </span>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-2.5">
              {desgloseArea.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                  Sin personal registrado para el filtro actual.
                </p>
              ) : (
                desgloseArea.map(([area, info]) => {
                  const baseTotal = empleadosPorTipo.length;
                  const pct = baseTotal > 0 ? Math.round((info.total / baseTotal) * 100) : 0;
                  const seleccionada = filtroArea === area;
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => setFiltroArea(seleccionada ? "TODAS" : area)}
                      className={`w-full text-left p-2 rounded border transition-colors cursor-pointer space-y-1 ${
                        seleccionada
                          ? "bg-[#F0F9FF] dark:bg-[#082F49]/60 border-[#1C96C5] dark:border-[#38BDF8]"
                          : "bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{area}</span>
                        <span className="tabular-nums font-mono text-slate-700 dark:text-slate-300 shrink-0">
                          {info.total} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-sm h-1.5 overflow-hidden">
                        <div
                          className="bg-[#1C96C5] h-1.5 rounded-sm transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        <span>{info.internos} int. · {info.externos} ext.</span>
                        {seleccionada && <span className="text-[#157A9E] dark:text-[#38BDF8] font-semibold">Filtrado</span>}
                      </div>
                    </button>
                  );
                })
              )}

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">Tasa de Asistencia Hoy</span>
                <span className="font-bold tabular-nums font-mono text-emerald-700 dark:text-emerald-400">{tasaAsistencia}%</span>
              </div>
            </CardContent>
          </Card>

          {/* Turnos de Fábrica y Planta */}
          <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
            <CardHeader className="p-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Turnos Configurados
                </CardTitle>
                <a href="/rrhh/turnos">
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded">
                    Cronograma
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {turnos.slice(0, 4).map((t) => (
                  <div key={t.IdTurno} className="p-3 px-4 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{t.NombreTurno}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.Area || "General"}</div>
                    </div>
                    <div className="tabular-nums font-mono text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-800">
                      {t.HoraEntrada?.slice(0, 5)} - {t.HoraSalida?.slice(0, 5)}
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* COLUMNA 2: REGISTRO DE ASISTENCIA Y CONTROL DE LA JORNADA (2 COLS) */}
        <div className="space-y-6 lg:col-span-2">
          <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded">
            <CardHeader className="p-4 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Fingerprint className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                    Marcaciones de Asistencia de la Jornada
                  </CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Registro de ingresos y control de puntualidad en tiempo real
                  </p>
                </div>
                <a href="/rrhh/asistencia">
                  <Button type="button" variant="outline" size="sm" className="h-8 text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded">
                    Control completo
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {asistenciaFiltrada.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 w-fit mx-auto text-slate-600 dark:text-slate-400">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">No hay marcaciones para el día en curso aún.</div>
                  <a href="/rrhh/asistencia">
                    <Button type="button" variant="link" size="sm" className="text-xs text-[#157A9E] dark:text-[#38BDF8]">
                      Ver historial de asistencia del mes
                    </Button>
                  </a>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 uppercase tracking-wider text-[11px] font-semibold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3">Colaborador</th>
                        <th className="py-2.5 px-3">Turno / Horario</th>
                        <th className="py-2.5 px-3">Hora Entrada</th>
                        <th className="py-2.5 px-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {asistenciaFiltrada.slice(0, 7).map((asis, idx) => {
                        const esAtraso = asis.Estado === "ATRASO" || (asis.MinutosAtraso && asis.MinutosAtraso > 0);
                        return (
                          <tr key={idx} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {asis.PrimerNombre ? `${asis.PrimerNombre} ${asis.ApellidoPaterno || ""}` : asis.NombreCompleto || "Empleado"}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">CI: {asis.CI || asis.Ci || "---"}</div>
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-mono text-slate-700 dark:text-slate-300">
                              {asis.NombreTurno || (asis.TurnoHoraEntrada ? `${asis.TurnoHoraEntrada?.slice(0, 5)} - ${asis.TurnoHoraSalida?.slice(0, 5)}` : "Horario Regular")}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-mono font-medium text-slate-900 dark:text-slate-100">
                              {asis.HoraEntrada ? asis.HoraEntrada.slice(0, 5) : "---"}
                            </td>
                            <td className="py-2.5 px-3">
                              <StatusBadge
                                estado={esAtraso ? "OBSERVADO" : "APROBADO"}
                                label={esAtraso ? `Atraso (${asis.MinutosAtraso || 0}m)` : "Puntual"}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Accesos Rápidos del Módulo */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <a
              href="/rrhh/empleados"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Personal & Sueldos</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Directorio de colaboradores</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>

            <a
              href="/rrhh/turnos"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Cronograma</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Asignación de turnos</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>

            <a
              href="/rrhh/planillas"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Planilla Mensual</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Cálculo de haberes</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>

            <a
              href="/rrhh/configuracion"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Configuración</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Tolerancias y AFP</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

