import {
  StatusBadge,
  PageHeader,
  BranchFilter,
  KpiCard,
  KpiGrid,
  SelectField,
  PaginacionTabla,
  EstadoVacio,
} from "@/components/common";
import { usePaginaSucursal } from "@/stores/branchStore";
import { useState, useEffect, useMemo } from "react";
import { 
  ObtenerAsistencias, 
  ObtenerTurnos 
} from "@/services/RRHH/RRHHService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { 
  Fingerprint, 
  Search, 
  Clock, 
  AlertTriangle, 
  XCircle, 
  Edit3, 
  Download, 
  RefreshCw, 
  TrendingUp,
  Users
} from "lucide-react";
import ModalImportarBiometrico from "./ModalImportarBiometrico";
import ModalEditarAsistencia from "./ModalEditarAsistencia";
import { usePaginacion } from "@/hooks/usePaginacion";
import { cache } from "@/lib/cacheService";

const AREAS_PLANTA = [
  "TODAS",
  "Rebobinado",
  "Servilletas",
  "Rodela",
  "Empaque",
  "Logística",
  "Contabilidad",
  "Administración"
];

const ESTADOS = [
  "TODOS",
  "PRESENTE",
  "ATRASO",
  "FALTA",
  "PERMISO",
  "VACACION",
  "LICENCIA",
  "DESCANSO"
];

export default function ControlAsistencia({ usuario = null }) {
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

  // Rango de fechas por defecto: desde el primer día del mes actual para ver historial reciente
  const [fechaInicio, setFechaInicio] = useState(() => {
    const d = new Date();
    const primerDia = new Date(d.getFullYear(), d.getMonth(), 1);
    return primerDia.toISOString().split("T")[0];
  });
  const [fechaFin, setFechaFin] = useState(() => new Date().toISOString().split("T")[0]);

  const [areaFiltro, setAreaFiltro] = useState("TODAS");
  const [estadoFiltro, setEstadoFiltro] = useState("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [asistencias, setAsistencias] = useState([]);
  const [cargando, setCargando] = useState(false);

  // Modales
  const [modalImportarAbierto, setModalImportarAbierto] = useState(false);
  const [asistenciaSeleccionada, setAsistenciaSeleccionada] = useState(null);
  const [modalEditarAbierto, setModalEditarAbierto] = useState(false);

  const cargarDatos = async (forzar = false) => {
    if (!listoParaConsultar) return;
    const sid = sucursal === "todas" ? null : Number(sucursal);
    const cacheKey = `rrhh:asistencias:${fechaInicio}:${fechaFin}:${areaFiltro}:${sucursal}`;
    try {
      if (!forzar) {
        const enCache = cache.get(cacheKey);
        if (enCache) {
          setAsistencias(enCache);
          return;
        }
      } else {
        cache.invalidate(cacheKey);
      }
      setCargando(true);
      const data = await ObtenerAsistencias(fechaInicio, fechaFin, null, areaFiltro, sid);
      const lista = Array.isArray(data) ? data : [];
      setAsistencias(lista);
      cache.set(cacheKey, lista, 120);
    } catch (err) {
      console.error(err);
      toast.error("Error al cargar asistencias");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (listoParaConsultar) {
      cargarDatos();
    }
  }, [fechaInicio, fechaFin, areaFiltro, sucursal, listoParaConsultar]);

  // Filtrado reactivo en memoria
  const asistenciasFiltradas = useMemo(() => {
    return asistencias.filter(item => {
      // Filtro de estado
      if (estadoFiltro !== "TODOS" && item.Estado !== estadoFiltro) {
        return false;
      }
      // Filtro de búsqueda (nombre, CI, cargo)
      if (busqueda.trim()) {
        const q = busqueda.toLowerCase();
        const nombreCompleto = (item.NombreCompleto || `${item.PrimerNombre || ""} ${item.ApellidoPaterno || ""}`).toLowerCase();
        const ci = String(item.Ci || item.CI || "").toLowerCase();
        const cargo = String(item.Cargo || "").toLowerCase();
        if (!nombreCompleto.includes(q) && !ci.includes(q) && !cargo.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [asistencias, estadoFiltro, busqueda]);

  // Paginación optimizada
  const paginacion = usePaginacion(asistenciasFiltradas, 15);

  // Cálculos de métricas rápidas
  const metricas = useMemo(() => {
    let totalAtrasosMin = 0;
    let totalHorasExtras = 0;
    let totalFaltas = 0;
    let totalPresentes = 0;

    for (const a of asistenciasFiltradas) {
      totalAtrasosMin += Number(a.MinutosAtraso) || 0;
      totalHorasExtras += Number(a.HorasExtras) || 0;
      if (a.Estado === "FALTA") totalFaltas++;
      if (a.Estado === "PRESENTE" || a.Estado === "ATRASO") totalPresentes++;
    }

    return {
      totalRegistros: asistenciasFiltradas.length,
      totalAtrasosMin,
      totalAtrasosHoras: (totalAtrasosMin / 60).toFixed(1),
      totalHorasExtras: totalHorasExtras.toFixed(1),
      totalFaltas,
      totalPresentes
    };
  }, [asistenciasFiltradas]);

  const handleEditar = (asist) => {
    setAsistenciaSeleccionada(asist);
    setModalEditarAbierto(true);
  };

  // Exportar a CSV localmente
  const handleExportarCSV = () => {
    if (asistenciasFiltradas.length === 0) {
      toast.info("No hay datos para exportar");
      return;
    }

    const encabezados = ["Fecha", "CI", "Empleado", "Area", "Cargo", "Turno", "Entrada", "Salida", "Minutos Atraso", "Horas Extras", "Estado", "Justificacion"];
    const filas = asistenciasFiltradas.map(a => [
      a.Fecha,
      a.CI || "",
      `"${a.PrimerNombre || ""} ${a.ApellidoPaterno || ""}"`,
      `"${a.Area || ""}"`,
      `"${a.Cargo || ""}"`,
      `"${a.NombreTurno || ""}"`,
      a.HoraEntrada || "--:--",
      a.HoraSalida || "--:--",
      a.MinutosAtraso || 0,
      a.HorasExtras || 0,
      a.Estado || "",
      `"${a.Justificacion || ""}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [encabezados.join(","), ...filas.map(e => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `asistencias_blanquita_${fechaInicio}_a_${fechaFin}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Cabecera con PageHeader y BranchFilter */}
      <PageHeader
        title="Asistencia"
        subtitle="Marcaciones, atrasos y horas extras."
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
          onClick={handleExportarCSV}
          className="text-xs font-medium text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 h-8 rounded"
        >
          <Download className="h-3.5 w-3.5 mr-1.5" />
          Exportar CSV
        </Button>

        <Button
          type="button"
          variant="brand"
          size="sm"
          onClick={() => setModalImportarAbierto(true)}
          className="text-xs font-medium px-3 h-8 rounded flex items-center gap-1.5 cursor-pointer"
        >
          <Fingerprint className="h-4 w-4" />
          Importar Biométrico
        </Button>
      </PageHeader>

      {/* Tarjetas KPI de Resumen */}
      <KpiGrid columnas={4}>
        <KpiCard
          titulo="Jornadas Registradas"
          valor={metricas.totalRegistros}
          icon={Users}
          variant="default"
          subtexto="Total en el rango de fechas"
        />
        <KpiCard
          titulo="Atrasos Acumulados"
          valor={`${metricas.totalAtrasosMin} min`}
          icon={AlertTriangle}
          variant="amber"
          subtexto={`${metricas.totalAtrasosHoras} hrs · Afecta planilla mensual`}
        />
        <KpiCard
          titulo="Horas Extras Totales"
          valor={`${metricas.totalHorasExtras} h`}
          icon={TrendingUp}
          variant="brand"
          subtexto="Recargo de ley 100%"
        />
        <KpiCard
          titulo="Faltas Registradas"
          valor={metricas.totalFaltas}
          icon={XCircle}
          variant="red"
          subtexto="Sin justificar"
        />
      </KpiGrid>

      {/* Barra de Filtros */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
          {/* Fecha Inicio */}
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Fecha Desde
            </label>
            <Input
              type="date"
              value={fechaInicio}
              onChange={(e) => setFechaInicio(e.target.value)}
              className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
            />
          </div>

          {/* Fecha Fin */}
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Fecha Hasta
            </label>
            <Input
              type="date"
              value={fechaFin}
              onChange={(e) => setFechaFin(e.target.value)}
              className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
            />
          </div>

          {/* Filtro Área */}
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Área de Planta
            </label>
            <SelectField
              value={areaFiltro}
              onValueChange={setAreaFiltro}
              selectClassName="h-8"
              opciones={AREAS_PLANTA}
            />
          </div>

          {/* Filtro Estado */}
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Estado Asistencia
            </label>
            <SelectField
              value={estadoFiltro}
              onValueChange={setEstadoFiltro}
              selectClassName="h-8"
              opciones={ESTADOS}
            />
          </div>

          {/* Buscador */}
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
              Buscar Empleado
            </label>
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Nombre o CI..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="pl-8 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Tabla de Asistencias */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Registros de Jornada y Marcaciones
            </h2>
            <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 font-medium font-mono tabular-nums">
              {asistenciasFiltradas.length} filas
            </span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => cargarDatos(true)}
            disabled={cargando}
            className="h-8 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${cargando ? "animate-spin text-[#1C96C5]" : ""}`} />
            Actualizar
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider">
                <th className="py-3 px-4 font-semibold">Fecha</th>
                <th className="py-3 px-4 font-semibold">Empleado</th>
                <th className="py-3 px-4 font-semibold">Área & Cargo</th>
                <th className="py-3 px-4 font-semibold">Turno Horario</th>
                <th className="py-3 px-4 font-semibold">Entrada</th>
                <th className="py-3 px-4 font-semibold">Salida</th>
                <th className="py-3 px-4 font-semibold text-center">Atraso</th>
                <th className="py-3 px-4 font-semibold text-center">H. Extras</th>
                <th className="py-3 px-4 font-semibold text-center">Estado</th>
                <th className="py-3 px-4 font-semibold">Justificación</th>
                <th className="py-3 px-4 font-semibold text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-600 dark:text-slate-400">
                    <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-[#1C96C5]" />
                    Cargando registros de asistencia...
                  </td>
                </tr>
              ) : asistenciasFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-0">
                    <EstadoVacio
                      titulo="Sin registros de asistencia"
                      descripcion="No se encontraron registros de asistencia para los filtros seleccionados."
                    />
                  </td>
                </tr>
              ) : (
                paginacion.itemsPaginados.map((a) => {
                  const tieneAtraso = Number(a.MinutosAtraso) > 0;
                  const tieneHE = Number(a.HorasExtras) > 0;

                  return (
                    <tr 
                      key={a.IdAsistenciaDiaria}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {a.Fecha}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {a.NombreCompleto || `${a.PrimerNombre || ""} ${a.ApellidoPaterno || ""}`.trim() || "Personal"}
                        </div>
                        <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                          CI: {a.Ci || a.CI || a.IdUsuario}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="text-slate-700 dark:text-slate-300 font-medium">
                          {a.Area || "General"}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          {a.Cargo || "Operario"}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {a.NombreTurno ? (
                          <div>
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {a.NombreTurno}
                            </span>
                            <span className="block text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {a.TurnoHoraEntrada ? String(a.TurnoHoraEntrada).substring(0, 5) : "--:--"} - {a.TurnoHoraSalida ? String(a.TurnoHoraSalida).substring(0, 5) : "--:--"}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 italic text-[11px]">Sin asignar</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {a.HoraEntrada ? (
                          <span className={`px-2 py-0.5 rounded font-mono tabular-nums text-[11px] font-semibold ${
                            tieneAtraso ? "bg-[#FFFBEB] text-[#B45309] dark:bg-[#451A03] dark:text-[#FBBF24]" : "text-slate-700 dark:text-slate-300"
                          }`}>
                            {String(a.HoraEntrada).substring(0, 8)}
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 font-mono">--:--:--</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {a.HoraSalida ? (
                          <span className={`px-2 py-0.5 rounded font-mono tabular-nums text-[11px] font-semibold ${
                            tieneHE ? "bg-[#F0F9FF] text-[#0369A1] dark:bg-[#082F49] dark:text-[#38BDF8]" : "text-slate-700 dark:text-slate-300"
                          }`}>
                            {String(a.HoraSalida).substring(0, 8)}
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400 font-mono">--:--:--</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {tieneAtraso ? (
                          <span className="px-2 py-0.5 rounded border border-[#FDE68A] dark:border-[#92400E] text-[10px] font-mono tabular-nums font-semibold bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24]">
                            +{a.MinutosAtraso} min
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600 font-mono">0</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        {tieneHE ? (
                          <span className="px-2 py-0.5 rounded border border-[#BAE6FD] dark:border-[#075985] text-[10px] font-mono tabular-nums font-semibold bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8]">
                            +{Number(a.HorasExtraTrabajadas || a.HorasExtras || 0).toFixed(1)} h
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-600 font-mono">0</span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <StatusBadge estado={a.Estado} />
                      </td>

                      <td className="py-3 px-4 max-w-xs truncate text-[11px] text-slate-600 dark:text-slate-400" title={a.Justificacion || ""}>
                        {a.Observacion || a.Justificacion || <span className="text-slate-400 dark:text-slate-500 italic">Sin observaciones</span>}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleEditar(a)}
                          className="h-7 px-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded font-medium"
                        >
                          <Edit3 className="h-3.5 w-3.5 mr-1" />
                          Editar
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación de asistencias */}
        <PaginacionTabla {...paginacion} />
      </div>

      {/* Modal de Importar Biométrico */}
      {modalImportarAbierto && (
        <ModalImportarBiometrico
          abierto={modalImportarAbierto}
          onCerrar={() => setModalImportarAbierto(false)}
          onImportado={() => {
            cache.invalidateRRHH();
            cargarDatos(true);
          }}
        />
      )}

      {/* Modal de Edición Individual de Asistencia */}
      {modalEditarAbierto && (
        <ModalEditarAsistencia
          asistencia={asistenciaSeleccionada}
          abierto={modalEditarAbierto}
          onCerrar={() => {
            setModalEditarAbierto(false);
            setAsistenciaSeleccionada(null);
          }}
          onGuardado={() => {
            cache.invalidateRRHH();
            cargarDatos(true);
          }}
        />
      )}
    </div>
  );
}
