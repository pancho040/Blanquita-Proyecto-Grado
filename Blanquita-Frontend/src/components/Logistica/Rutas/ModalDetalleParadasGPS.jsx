import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/common/StatusBadge";
import { SkeletonModal } from "@/components/common/LoadingStates";
import { toast } from "sonner";
import { ObtenerTrackingAsignacion } from "@/services/Logistica/RutaService";
import {
  MapPin,
  Phone,
  Navigation,
  ShieldCheck,
  Clock,
  AlertCircle
} from "lucide-react";

export default function ModalDetalleParadasGPS({
  idAsignacion,
  abierto,
  onCerrar
}) {
  const [cargando, setCargando] = useState(false);
  const [data, setData] = useState(null);

  const cargarDatos = async () => {
    if (!idAsignacion) return;
    try {
      setCargando(true);
      const res = await ObtenerTrackingAsignacion(idAsignacion);
      setData(res);
    } catch (_err) {
      toast.error("Error al cargar paradas de la asignación");
      onCerrar();
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (abierto && idAsignacion) {
      cargarDatos();
    } else {
      setData(null);
    }
  }, [abierto, idAsignacion]);

  const formatearMonto = (val) =>
    new Intl.NumberFormat("es-BO", { style: "currency", currency: "BOB" }).format(val || 0);

  const formatearHora = (isoStr) => {
    if (!isoStr) return "";
    try {
      const d = new Date(isoStr);
      return d.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  };

  return (
    <Dialog open={Boolean(abierto && idAsignacion)} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded border border-slate-200 dark:border-slate-800">
        <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-2.5 flex flex-row items-center justify-between">
          <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Navigation className="h-4 w-4 text-[#1C96C5]" />
            <span>Paradas y Entregas de la Asignación</span>
          </DialogTitle>
        </DialogHeader>

        {cargando ? (
          <SkeletonModal rows={4} />
        ) : !data ? (
          <div className="py-12 text-center text-slate-600 dark:text-slate-400 text-xs">
            No se encontró información de la asignación.
          </div>
        ) : (
          <div className="space-y-4">
            {/* ENCABEZADO DE TELEMETRÍA */}
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-600 dark:text-slate-400 block font-medium">Repartidor:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {data.NombreRepartidor}
                </span>
                {data.CelularRepartidor && (
                  <a
                    href={`tel:${data.CelularRepartidor}`}
                    className="text-[11px] text-[#1C96C5] hover:underline flex items-center gap-1 mt-0.5"
                  >
                    <Phone className="h-3 w-3" />
                    {data.CelularRepartidor}
                  </a>
                )}
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-400 block font-medium">Ruta y Zona:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                  {data.NombreRuta} ({data.NombreZona})
                </span>
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-400 block font-medium">Progreso de Paradas:</span>
                <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {data.ParadasEntregadas || 0} / {data.TotalParadas || 0} completadas
                </span>
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-400 block font-medium">Recaudación en Ruta:</span>
                <span className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 text-sm mt-0.5 block">
                  {formatearMonto(data.TotalRecaudado)}
                </span>
              </div>
            </div>

            {/* LISTA SECUENCIAL DE PARADAS (Solo Lectura) */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Itinerario Secuencial de Visita y Estado GPS
              </h4>

              {data.Paradas?.length === 0 ? (
                <div className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs border border-dashed border-slate-300 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800/60">
                  No hay puntos de venta configurados para esta ruta.
                </div>
              ) : (
                <div className="space-y-2">
                  {data.Paradas?.map((p, idx) => {
                    const esEntregado = p.EstadoEntrega === "Entregado";
                    const tieneGPS = p.Latitud && p.Longitud;
                    const tieneCobro = parseFloat(p.MontoCobrado || 0) > 0;

                    return (
                      <div
                        key={idx}
                        className={`p-3 rounded border transition-colors ${
                          esEntregado
                            ? "bg-emerald-50/20 dark:bg-emerald-950/70 border-emerald-200 dark:border-emerald-800"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* INFORMACIÓN DEL CLIENTE Y PARADA */}
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`flex items-center justify-center h-6 w-6 rounded text-xs font-mono font-bold shrink-0 ${
                                esEntregado
                                  ? "bg-emerald-600 text-white"
                                  : "bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100"
                              }`}
                            >
                              {p.OrdenVisita || idx + 1}
                            </span>

                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                                  {p.NombrePuntoVenta}
                                </span>
                                <span className="text-slate-400 dark:text-slate-500">•</span>
                                <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                                  {p.NombreCliente}
                                </span>
                              </div>

                              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 flex items-center gap-1">
                                <MapPin className="h-3 w-3 text-slate-500 dark:text-slate-400 shrink-0" />
                                <span>{p.Direccion || "Sin dirección específica"}</span>
                                {p.Referencia && (
                                  <span className="text-slate-500 dark:text-slate-400">({p.Referencia})</span>
                                )}
                              </p>

                              {/* PRODUCTOS PROGRAMADOS A ENTREGAR */}
                              {(() => {
                                let itemsProg = [];
                                const rawItems = p.items_programados_json || p.ItemsProgramadosJson;
                                if (Array.isArray(rawItems)) itemsProg = rawItems;
                                else if (typeof rawItems === "string" && rawItems.trim()) {
                                  try {
                                    const parsed = JSON.parse(rawItems);
                                    if (Array.isArray(parsed)) itemsProg = parsed;
                                  } catch {}
                                }
                                if (itemsProg.length === 0) return null;
                                const totalEst = itemsProg.reduce(
                                  (acc, it) => acc + Number(it.Subtotal ?? (Number(it.Cantidad || 0) * Number(it.PrecioUnitario || 0))),
                                  0
                                );
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                    {itemsProg.map((it, idxIt) => (
                                      <span
                                        key={`gps-it-${idx}-${idxIt}`}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px] text-slate-800 dark:text-slate-200"
                                      >
                                        <strong className="font-mono text-[#157A9E] dark:text-[#38BDF8]">
                                          {it.Cantidad || it.cantidad || 0}×
                                        </strong>
                                        <span>{it.Nombre || it.nombre || "Producto"}</span>
                                        {Number(it.PrecioUnitario || 0) > 0 && (
                                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                            (Bs. {Number(it.PrecioUnitario).toFixed(2)})
                                          </span>
                                        )}
                                      </span>
                                    ))}
                                    {totalEst > 0 && (
                                      <span className="text-[11px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                                        · Est. {formatearMonto(totalEst)}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* AUDITORÍA GPS */}
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                                {tieneGPS && (
                                  <span className="text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded font-mono">
                                    GPS Cliente: {parseFloat(p.Latitud).toFixed(4)},{" "}
                                    {parseFloat(p.Longitud).toFixed(4)}
                                  </span>
                                )}

                                {p.LatitudEntrega && (
                                  <span className="text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 px-1.5 py-0.5 rounded flex items-center gap-1 font-mono">
                                    <ShieldCheck className="h-3 w-3 text-emerald-600" />
                                    GPS Entrega: {parseFloat(p.LatitudEntrega).toFixed(4)},{" "}
                                    {parseFloat(p.LongitudEntrega).toFixed(4)}
                                  </span>
                                )}

                                {p.MontoPedido && (
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums">
                                    Pedido: {formatearMonto(p.MontoPedido)}
                                  </span>
                                )}

                                {tieneCobro && (
                                  <span className="font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 px-2 py-0.5 rounded border border-emerald-200">
                                    Cobrado: {formatearMonto(p.MontoCobrado)}
                                  </span>
                                )}
                              </div>

                              {/* INFORMACIÓN ADICIONAL DE INCIDENCIA Y HORA */}
                              <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                                {p.FechaEntrega && (
                                  <span className="text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded flex items-center gap-1 font-mono">
                                    <Clock className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                                    Hora: {formatearHora(p.FechaEntrega)}
                                  </span>
                                )}

                                {(p.tipo_incidencia || p.estado_visita) && (
                                  <span className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/70 border border-amber-200 px-1.5 py-0.5 rounded flex items-center gap-1 font-medium">
                                    <AlertCircle className="h-3 w-3 text-amber-600" />
                                    {p.tipo_incidencia || p.estado_visita}
                                  </span>
                                )}

                                {p.EsParadaExtra && (
                                  <span className="text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/70 border border-sky-200 px-1.5 py-0.5 rounded font-medium">
                                    Parada extra
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* ESTADO DE SÓLO LECTURA (El cobro lo realiza únicamente el chofer en campo) */}
                          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                            <StatusBadge
                              estado={esEntregado ? "ENTREGADO" : "PENDIENTE"}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-2.5">
              <Button type="button" variant="outline" size="sm" onClick={onCerrar} className="rounded h-8 text-xs">
                Cerrar Detalle
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
