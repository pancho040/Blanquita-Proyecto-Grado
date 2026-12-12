import { useState, useEffect, useMemo, useCallback } from "react";
import { 
  ObtenerCronograma, 
  ObtenerTurnos, 
  ObtenerEmpleados, 
  AsignarTurno, 
  DesasignarTurno 
} from "@/services/RRHH/RRHHService";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { 
  Calendar, 
  Clock, 
  Plus, 
  Printer, 
  ChevronLeft, 
  ChevronRight, 
  Trash2, 
  Loader2, 
} from "lucide-react";
import ModalTurno from "./ModalTurno";
import { cache } from "@/lib/cacheService";
import { PageHeader, BranchFilter, SelectField } from "@/components/common";
import { usePaginaSucursal } from "@/stores/branchStore";
import { SkeletonTable } from "@/components/common/LoadingStates";
import { notificarError } from "@/utils/validators";

const ROL_CONDUCTOR = 6;
const esConductorORepartidor = (emp) => {
  if (!emp) return false;
  if (Number(emp.IdRol) === ROL_CONDUCTOR) return true;
  const texto = `${emp.NombreRol || ""} ${emp.Cargo || ""} ${emp.Area || ""}`.toLowerCase();
  return /\b(chofer|conductor|repartidor|reparto)\b/.test(texto);
};

const DIAS_SEMANA_NOMBRES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const AREAS_DEF = ["Rebobinado", "Servilletas", "Rodela", "Empaque", "Logística"];

// Utilidad para obtener el lunes de la semana de una fecha
function getLunes(d) {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(date.setDate(diff));
}

function formatearFechaISO(d) {
  return d.toISOString().split("T")[0];
}

export default function CronogramaTurnos({ usuario = null }) {
  const {
    sucursal,
    setSucursal,
    esMultisede,
    listoParaConsultar,
    sucursalesPermitidas
  } = usePaginaSucursal({
    permiteTodas: false,
    usuario
  });

  const [lunesActual, setLunesActual] = useState(() => getLunes(new Date()));
  const [cronograma, setCronograma] = useState([]);
  const [turnos, setTurnos] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filtro área
  const [areaSeleccionada, setAreaSeleccionada] = useState("TODAS");

  // Modal para asignar empleado a turno y día
  const [modalAsignar, setModalAsignar] = useState(false);
  const [diaParaAsignar, setDiaParaAsignar] = useState(null);
  const [areaParaAsignar, setAreaParaAsignar] = useState("Rebobinado");
  const [empleadoSeleccionado, setEmpleadoSeleccionado] = useState("");
  const [turnoSeleccionado, setTurnoSeleccionado] = useState("");
  const [guardandoAsignacion, setGuardandoAsignacion] = useState(false);

  // Modal gestión de turnos
  const [modalTurnoAbierto, setModalTurnoAbierto] = useState(false);
  const [turnoEditar, setTurnoEditar] = useState(null);

  // Generar los 6 días de la semana (Lunes a Sábado)
  const diasSemana = useMemo(() => {
    const dias = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(lunesActual);
      d.setDate(d.getDate() + i);
      dias.push({
        nombre: DIAS_SEMANA_NOMBRES[i],
        fechaStr: formatearFechaISO(d),
        diaMes: `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
      });
    }
    return dias;
  }, [lunesActual]);

  const fechaInicioStr = diasSemana[0]?.fechaStr;
  const fechaFinStr = diasSemana[5]?.fechaStr;

  const cargarDatos = useCallback(async (silencioso = false) => {
    if (!fechaInicioStr || !fechaFinStr || !listoParaConsultar) return;
    try {
      if (!silencioso) setLoading(true);
      const sid = Number(sucursal) || 1;

      // Usar caché para datos maestros (turnos y empleados)
      let turnosData = cache.get("rrhh:turnos");
      let empsData = cache.get(`rrhh:empleados_activos:${sid}`);

      const promesas = [ObtenerCronograma(fechaInicioStr, fechaFinStr, areaSeleccionada, sid)];
      if (!turnosData) promesas.push(ObtenerTurnos());
      if (!empsData) promesas.push(ObtenerEmpleados("", "", true, sid));

      const resultados = await Promise.all(promesas);
      const cronoData = resultados[0];
      
      let rIdx = 1;
      if (!turnosData) {
        turnosData = resultados[rIdx++];
        cache.set("rrhh:turnos", turnosData, 600);
      }
      if (!empsData) {
        empsData = resultados[rIdx++];
        cache.set(`rrhh:empleados_activos:${sid}`, empsData, 180);
      }

      setCronograma(cronoData);
      setTurnos(turnosData);
      setEmpleados(empsData);

      if (turnosData.length > 0 && !turnoSeleccionado) {
        setTurnoSeleccionado(String(turnosData[0].IdTurno));
      }
    } catch (err) {
      if (!silencioso) toast.error("Error al cargar cronograma semanal");
    } finally {
      if (!silencioso) setLoading(false);
    }
  }, [fechaInicioStr, fechaFinStr, areaSeleccionada, sucursal, listoParaConsultar]);

  useEffect(() => {
    if (listoParaConsultar) {
      cargarDatos();
    }
  }, [cargarDatos, listoParaConsultar]);

  const moverSemana = (deltaDias) => {
    setLunesActual(prev => {
      const nuevo = new Date(prev);
      nuevo.setDate(nuevo.getDate() + deltaDias);
      return nuevo;
    });
  };

  const irSemanaActual = () => {
    setLunesActual(getLunes(new Date()));
  };

  // Mapear cronograma: key `${area}_${fecha}` -> array de empleados
  const mapaCronograma = useMemo(() => {
    const mapa = {};
    cronograma.forEach((item) => {
      const area = item.Area || "Rebobinado";
      const fecha = item.Fecha;
      const key = `${area}_${fecha}`;
      if (!mapa[key]) mapa[key] = [];
      mapa[key].push(item);
    });
    return mapa;
  }, [cronograma]);

  // Lista de áreas a renderizar
  const areasMostrar = useMemo(() => {
    if (areaSeleccionada !== "TODAS") return [areaSeleccionada];
    return ["Rebobinado", "Servilletas", "Rodela", "Logística"];
  }, [areaSeleccionada]);

  const abrirModalAsignar = (dia, area) => {
    setDiaParaAsignar(dia);
    setAreaParaAsignar(area);

    // Sugerir empleados del área
    const empsArea = empleados.filter(e => e.Area === area);
    if (empsArea.length > 0) {
      setEmpleadoSeleccionado(String(empsArea[0].IdUsuario));
    } else if (empleados.length > 0) {
      setEmpleadoSeleccionado(String(empleados[0].IdUsuario));
    }

    // Sugerir turno del área
    const turnoArea = turnos.find(t => t.Area === area) || turnos[0];
    if (turnoArea) {
      setTurnoSeleccionado(String(turnoArea.IdTurno));
    }

    setModalAsignar(true);
  };

  const handleGuardarAsignacion = async (e) => {
    e.preventDefault();
    if (!empleadoSeleccionado || !turnoSeleccionado || !diaParaAsignar) {
      toast.error("Selecciona empleado y turno");
      return;
    }

    try {
      setGuardandoAsignacion(true);
      await AsignarTurno({
        IdUsuario: Number(empleadoSeleccionado),
        IdTurno: Number(turnoSeleccionado),
        Fecha: diaParaAsignar.fechaStr,
        Area: areaParaAsignar
      });
      toast.success("Turno asignado al cronograma");
      setModalAsignar(false);
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "Error al asignar turno");
    } finally {
      setGuardandoAsignacion(false);
    }
  };

  const handleDesasignar = async (asig) => {
    try {
      await DesasignarTurno(asig.IdUsuario, asig.Fecha);
      toast.success(`Turno desasignado para ${asig.PrimerNombre}`);
      cargarDatos(true);
    } catch (err) {
      toast.error("Error al quitar turno");
    }
  };

  const handleImprimir = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* 1. HEADER INDUSTRIAL CON PAGEHEADER Y BRANCHFILTER */}
      <div className="print:hidden">
        <PageHeader
          title="Turnos"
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
            onClick={() => {
              setTurnoEditar(null);
              setModalTurnoAbierto(true);
            }}
            className="border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs h-8 gap-1.5 rounded font-medium"
          >
            <Clock className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            <span>Horarios</span>
          </Button>

          <Button
            type="button"
            variant="brand"
            onClick={handleImprimir}
            className="text-xs h-8 gap-1.5 font-medium px-3 rounded"
          >
            <Printer className="h-4 w-4" />
            <span>Imprimir</span>
          </Button>
        </PageHeader>
      </div>

      {/* 2. BARRA DE NAVEGACIÓN DE SEMANA & FILTROS */}
      <Card className="border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded print:hidden">
        <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-4">
          {/* Navegación por semanas */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => moverSemana(-7)}
              className="h-8 px-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Semana anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={irSemanaActual}
              className="h-8 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Esta Semana
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => moverSemana(7)}
              className="h-8 px-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Semana siguiente"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>

            <div className="ml-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              Semana del {diasSemana[0]?.diaMes} al {diasSemana[5]?.diaMes}
            </div>
          </div>

          {/* Filtro por área */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            <Label className="text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">Área:</Label>
            <SelectField
              value={areaSeleccionada}
              onValueChange={setAreaSeleccionada}
              selectClassName="h-8 text-xs"
              className="flex-1 md:w-56"
              opciones={[
                { value: "TODAS", label: "Todas las Áreas de Planta" },
                ...AREAS_DEF.map((a) => ({ value: a, label: a })),
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {/* 3. MATRIZ VISUAL DEL CRONOGRAMA (FORMATO IDÉNTICO A LA HOJA DEL BIOMÉTRICO) */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-300 dark:border-slate-700 p-4 sm:p-5 space-y-4 print:border print:border-black print:p-2 print:rounded-none">
        {/* MEMBRETE IMPRESO FORMAL */}
        <div className="text-center border-b-2 border-slate-300 dark:border-slate-700 print:border-black pb-3">
          <h2 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
            CRONOGRAMA DE TURNOS
          </h2>
          <p className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide mt-0.5">
            EMPRESA DE PAPEL BLANQUITA • PLANTA INDUSTRIAL SUCRE
          </p>
          <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
            Semana operativa: del {diasSemana[0]?.diaMes} al {diasSemana[5]?.diaMes}
          </p>
        </div>

        {loading ? (
          <SkeletonTable rows={6} cols={8} className="print:hidden" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 dark:border-slate-700 print:border-black text-xs">
              {/* CABECERA: AREA Y DÍAS LUNES A SÁBADO */}
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <tr className="text-center print:border-black">
                  <th className="border border-slate-300 dark:border-slate-700 print:border-black px-3 py-2 w-32">
                    ÁREA
                  </th>
                  {diasSemana.map((d) => (
                    <th key={d.fechaStr} className="border border-slate-300 dark:border-slate-700 print:border-black px-3 py-2 text-center min-w-[130px]">
                      <div className="font-semibold uppercase">{d.nombre}</div>
                      <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{d.diaMes}</div>
                    </th>
                  ))}
                </tr>
              </thead>

              {/* FILAS POR ÁREA (Rebobinado, Servilletas, etc.) */}
              <tbody>
                {areasMostrar.map((area) => (
                  <tr key={area} className="border-b border-slate-300 dark:border-slate-700 print:border-black">
                    {/* Nombre del Área a la izquierda */}
                    <td className="border border-slate-300 dark:border-slate-700 print:border-black px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-900 dark:text-slate-100 align-middle text-center">
                      <div className="uppercase">{area}</div>
                    </td>

                    {/* Celdas para cada día de la semana */}
                    {diasSemana.map((dia) => {
                      const key = `${area}_${dia.fechaStr}`;
                      const asignados = mapaCronograma[key] || [];

                      return (
                        <td 
                          key={dia.fechaStr} 
                          className="border border-slate-300 dark:border-slate-700 print:border-black px-3 py-2 text-xs align-top bg-white dark:bg-slate-900 hover:bg-sky-50/40 dark:hover:bg-sky-950/40 transition-colors min-h-[90px]"
                        >
                          <div className="space-y-1.5 flex flex-col justify-between h-full">
                            {/* Lista de colaboradores asignados */}
                            <div className="space-y-1">
                              {asignados.length === 0 ? (
                                <div className="text-center py-2 text-[11px] text-slate-500 dark:text-slate-400 italic">
                                  {dia.nombre === "Sábado" ? "Turno se informará día antes" : "(Sin asignación)"}
                                </div>
                              ) : (
                                asignados.map((asig) => (
                                  <div
                                    key={asig.IdAsistenciaDiaria}
                                    className="p-1.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-1 group"
                                  >
                                    <div>
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          className="w-1.5 h-1.5 rounded-full shrink-0"
                                          style={{ backgroundColor: asig.ColorTurno || "#1C96C5" }}
                                        />
                                        <p className="font-bold text-xs text-slate-900 dark:text-slate-100 leading-tight">
                                          {asig.PrimerNombre} {asig.ApellidoPaterno?.[0]}.
                                        </p>
                                      </div>
                                      <span className="text-[10px] text-slate-600 dark:text-slate-400 font-mono tabular-nums block pl-3">
                                        {asig.TurnoHoraInicio} - {asig.TurnoHoraFin}
                                      </span>
                                    </div>

                                    {/* Botón quitar asignación (oculto al imprimir) */}
                                    <button
                                      type="button"
                                      onClick={() => handleDesasignar(asig)}
                                      className="opacity-0 group-hover:opacity-100 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-rose-400 transition-opacity p-0.5 print:hidden cursor-pointer"
                                      title="Desasignar turno"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))
                              )}
                            </div>

                            {/* Botón para asignar más personal al día (oculto al imprimir) */}
                            <div className="pt-1 print:hidden text-center">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => abrirModalAsignar(dia, area)}
                                className="w-full h-6 text-[10px] font-semibold text-slate-600 dark:text-slate-400 hover:text-[#157A9E] dark:hover:text-[#38BDF8] hover:bg-[#F0F9FF] dark:hover:bg-[#082F49]/60 border border-dashed border-slate-300 dark:border-slate-700 gap-1 rounded"
                              >
                                <Plus className="h-2.5 w-2.5" />
                                <span>Asignar</span>
                              </Button>
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PIE DE PÁGINA IMPRESO */}
        <div className="hidden print:flex justify-between items-center text-[10px] text-slate-600 dark:text-slate-400 pt-4 border-t border-slate-300 dark:border-slate-700">
          <span>Elaborado por: Administración & RRHH Blanquita</span>
          <span>Aprobado por: Gerencia General</span>
          <span>Registro en Biométrico Obligatorio (Entrada / Salida)</span>
        </div>
      </div>

      {/* ============================================================== */}
      {/* MODAL ASIGNAR EMPLEADO A DÍA Y TURNO                          */}
      {/* ============================================================== */}
      {modalAsignar && (
        <Dialog open={modalAsignar} onOpenChange={setModalAsignar}>
          <DialogContent className="w-full sm:max-w-2xl p-6 sm:p-8">
            <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <DialogTitle className="text-base font-bold text-[#1C96C5] flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#1C96C5]" />
                <span>Asignar Turno • {diaParaAsignar?.nombre} ({diaParaAsignar?.diaMes})</span>
              </DialogTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Área de trabajo: <strong className="text-slate-800 dark:text-slate-200">{areaParaAsignar}</strong>
              </p>
            </DialogHeader>

            <form onSubmit={handleGuardarAsignacion} className="space-y-4 pt-2">
              <SelectField
                etiqueta="Colaborador / Empleado *"
                value={empleadoSeleccionado}
                onValueChange={setEmpleadoSeleccionado}
                required
                buscable
                placeholderBusqueda="Buscar empleado por nombre, área o cargo..."
                placeholder="-- Seleccionar Empleado --"
                selectClassName="h-8 text-xs"
                ayuda="Solo se muestra personal de fábrica y oficina (los conductores no tienen turno en planta)."
                opciones={empleados
                  .filter((emp) => !esConductorORepartidor(emp))
                  .map((emp) => ({
                    value: emp.IdUsuario,
                    label: `${emp.NombreCompleto} (${emp.Area || "General"} - ${emp.Cargo})`,
                  }))}
              />

              <SelectField
                etiqueta="Turno & Horario *"
                value={turnoSeleccionado}
                onValueChange={setTurnoSeleccionado}
                required
                placeholder="-- Seleccionar Turno --"
                selectClassName="h-8 text-xs"
                opciones={turnos.map((t) => ({
                  value: t.IdTurno,
                  label: `${t.NombreTurno} (${t.HoraInicio} a ${t.HoraFin})`,
                }))}
              />

              <DialogFooter className="gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalAsignar(false)}>Cancelar</Button>
                <Button type="submit" variant="brand" disabled={guardandoAsignacion} className="px-4 h-8 text-xs font-medium rounded">
                  {guardandoAsignacion && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirmar Asignación
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* ============================================================== */}
      {/* MODAL GESTIÓN DE HORARIOS Y TURNOS                             */}
      {/* ============================================================== */}
      {modalTurnoAbierto && (
        <ModalTurno
          turno={turnoEditar}
          abierto={modalTurnoAbierto}
          onCerrar={() => setModalTurnoAbierto(false)}
          onGuardado={() => {
            cargarDatos(true);
          }}
        />
      )}
    </div>
  );
}
