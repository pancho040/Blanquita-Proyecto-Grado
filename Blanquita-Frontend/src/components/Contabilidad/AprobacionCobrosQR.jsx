import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  QrCode,
  CheckCircle2,
  XCircle,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Eye,
  ExternalLink,
  AlertTriangle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PageHeader,
  BranchFilter,
  PaginacionTabla,
  EstadoVacio,
} from "@/components/common";
import { SkeletonCards } from "@/components/common/LoadingStates";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { usePaginacion } from "@/hooks/usePaginacion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ObtenerAbonosPendientes, ResolverAbonoKevin } from "@/services/Contabilidad/cuentasCobrarService";

function obtenerUrlComprobanteAbono(abono) {
  if (!abono) return null;
  if (abono.IdComprobanteArchivo) {
    return `/api/cxc/comprobantes/${abono.IdComprobanteArchivo}/imagen`;
  }
  return abono.UrlComprobante || null;
}

function formatearFechaHora(raw) {
  if (!raw) return "Sin fecha";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
  return d.toLocaleString("es-BO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AprobacionCobrosQR({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursales,
    sucursalesPermitidas,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [abonos, setAbonos] = useState([]);
  const [busqueda, setBusqueda] = useState("");
  const [filtroChofer, setFiltroChofer] = useState("TODOS");
  const [filtroCliente, setFiltroCliente] = useState("TODOS");
  const [filtroFecha, setFiltroFecha] = useState("");
  const [cargando, setCargando] = useState(true);

  // Modal obligatorio de revisión y aprobación con comprobante embebido
  const [abonoRevision, setAbonoRevision] = useState(null);
  const [observacion, setObservacion] = useState("");
  const [procesando, setProcesando] = useState(false);

  const cargandoRef = useRef(false);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const [textoRelativo, setTextoRelativo] = useState("hace un instante");

  const choferesDisponibles = useMemo(
    () => Array.from(new Set((abonos || []).map((a) => a.ChoferNombre).filter(Boolean))).sort(),
    [abonos]
  );

  const clientesDisponibles = useMemo(
    () => Array.from(new Set((abonos || []).map((a) => a.ClienteNombre).filter(Boolean))).sort(),
    [abonos]
  );

  const abonosFiltrados = useMemo(() => {
    const q = busqueda.toLowerCase().trim();
    return (abonos || []).filter((a) => {
      if (filtroChofer !== "TODOS" && a.ChoferNombre !== filtroChofer) return false;
      if (filtroCliente !== "TODOS" && a.ClienteNombre !== filtroCliente) return false;
      if (filtroFecha) {
        const f = String(a.FechaSubidaComprobante || a.FechaAbono || "").slice(0, 10);
        if (f !== filtroFecha) return false;
      }
      if (!q) return true;
      return (
        (a.ClienteNombre && a.ClienteNombre.toLowerCase().includes(q)) ||
        (a.ChoferNombre && a.ChoferNombre.toLowerCase().includes(q)) ||
        (a.NumeroNotaVenta && a.NumeroNotaVenta.toLowerCase().includes(q)) ||
        (a.NumeroReferencia && a.NumeroReferencia.toLowerCase().includes(q))
      );
    });
  }, [abonos, busqueda, filtroChofer, filtroCliente, filtroFecha]);

  const paginacion = usePaginacion(abonosFiltrados, 10);

  useEffect(() => {
    const timer = setInterval(() => {
      const seg = Math.max(0, Math.floor((new Date() - ultimaActualizacion) / 1000));
      if (seg < 15) setTextoRelativo("hace un instante");
      else if (seg < 60) setTextoRelativo(`hace ${seg} seg`);
      else setTextoRelativo(`hace ${Math.floor(seg / 60)} min`);
    }, 10000);
    return () => clearInterval(timer);
  }, [ultimaActualizacion]);

  const cargarAbonos = useCallback(
    async (manual = false) => {
      if (cargandoRef.current) return;
      try {
        cargandoRef.current = true;
        if (manual) setCargando(true);
        const res = await ObtenerAbonosPendientes(sucursal, { forceRefresh: manual });
        setAbonos(Array.isArray(res) ? res : res?.items || []);
        setUltimaActualizacion(new Date());
      } catch {
        if (manual) toast.error("No se pudieron cargar los cobros QR / Transferencia pendientes.");
      } finally {
        cargandoRef.current = false;
        setCargando(false);
      }
    },
    [sucursal]
  );

  useEffect(() => {
    cargarAbonos(true);
  }, [cargarAbonos]);

  useEffect(() => {
    const INTERVALO_MS = 60000;
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      cargarAbonos(false);
    }, INTERVALO_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") cargarAbonos(false);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cargarAbonos]);

  const handleResolver = async (aprobado) => {
    if (!abonoRevision) return;
    try {
      setProcesando(true);
      await ResolverAbonoKevin(abonoRevision.IdAbonoCuentaCobrar, {
        aprobado,
        observacion:
          observacion.trim() ||
          (aprobado
            ? "Cobro QR / Transferencia verificado en extracto bancario"
            : "Comprobante observado o no acreditado"),
      });
      toast.success(
        aprobado
          ? "Cobro QR / Transferencia aprobado y registrado en Caja."
          : "Cobro QR / Transferencia observado / rechazado."
      );
      setAbonoRevision(null);
      setObservacion("");
      await cargarAbonos(true);
    } catch (err) {
      toast.error(err?.message || "No se pudo procesar la aprobación. Intenta nuevamente.");
    } finally {
      setProcesando(false);
    }
  };

  const urlComprobanteModal = obtenerUrlComprobanteAbono(abonoRevision);

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title="Cobros QR / Transferencia"
        icon={QrCode}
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
          size="sm"
          onClick={() => cargarAbonos(true)}
          disabled={cargando}
          className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
          title={`Actualizar (${textoRelativo})`}
        >
          <RefreshCw className={`w-3.5 h-3.5 text-slate-600 dark:text-slate-400 ${cargando ? "animate-spin" : ""}`} />
          Actualizar
        </Button>
      </PageHeader>

      {/* Barra de Filtros Completos */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          <Input
            placeholder="Buscar cliente, chofer, N° nota o ref..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
          />
        </div>

        <select
          aria-label="Filtrar por chofer"
          value={filtroChofer}
          onChange={(e) => setFiltroChofer(e.target.value)}
          className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="TODOS">Todos los choferes</option>
          {choferesDisponibles.map((ch) => (
            <option key={ch} value={ch}>{ch}</option>
          ))}
        </select>

        <select
          aria-label="Filtrar por cliente"
          value={filtroCliente}
          onChange={(e) => setFiltroCliente(e.target.value)}
          className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="TODOS">Todos los clientes</option>
          {clientesDisponibles.map((cli) => (
            <option key={cli} value={cli}>{cli}</option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="Filtrar por fecha"
            value={filtroFecha}
            onChange={(e) => setFiltroFecha(e.target.value)}
            className="h-8 w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
          />
          {(busqueda || filtroChofer !== "TODOS" || filtroCliente !== "TODOS" || filtroFecha) && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setBusqueda("");
                setFiltroChofer("TODOS");
                setFiltroCliente("TODOS");
                setFiltroFecha("");
              }}
              className="h-8 w-8 p-0 shrink-0"
              title="Limpiar filtros"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {cargando ? (
        <SkeletonCards count={3} />
      ) : abonosFiltrados.length === 0 ? (
        <EstadoVacio
          icono={CheckCircle2}
          titulo={
            busqueda.trim() || filtroChofer !== "TODOS" || filtroCliente !== "TODOS" || filtroFecha
              ? "No se encontraron cobros QR / Transferencia con estos filtros"
              : "No hay cobros QR / Transferencia pendientes de validación"
          }
          descripcion="Todos los comprobantes registrados se encuentran conciliados."
        />
      ) : (
        <div className="space-y-3">
          <div className="space-y-2.5">
            {paginacion.itemsPaginados.map((abono) => (
              <div
                key={abono.IdAbonoCuentaCobrar}
                className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                      {abono.ClienteNombre}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0F9FF] dark:bg-[#082F49] border-[#BAE6FD] dark:border-[#075985] text-[#0369A1] dark:text-[#38BDF8]">
                      QR / Transferencia
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                      {abono.NumeroNotaVenta || `Cuenta #${abono.IdCuentaCobrar}`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Chofer: <span className="font-medium text-slate-800 dark:text-slate-200">{abono.ChoferNombre || "Repartidor Asignado"}</span>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                    Ref: <span className="font-mono text-slate-700 dark:text-slate-300">{abono.NumeroReferencia || "S/Ref"}</span>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-700">|</span>
                    Fecha: <span className="font-mono">{formatearFechaHora(abono.FechaSubidaComprobante || abono.FechaAbono)}</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Saldo deudor actual:{" "}
                    <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                      Bs. {Number(abono.SaldoPendiente || 0).toFixed(2)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-4 w-full md:w-auto justify-between md:justify-end">
                  <div className="text-right">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400 uppercase font-medium tracking-wide block">
                      Monto Cobrado
                    </span>
                    <p className="text-base font-bold text-[#15803D] dark:text-[#4ADE80] font-mono tabular-nums">
                      Bs. {Number(abono.MontoAbonado || 0).toFixed(2)}
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => {
                      setAbonoRevision(abono);
                      setObservacion("");
                    }}
                    className="h-8 px-3 text-xs gap-1.5 rounded font-medium"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Revisar y Aprobar
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <PaginacionTabla {...paginacion} />
          </div>
        </div>
      )}

      {/* Modal Obligatorio de Detalle + Comprobante Embebido */}
      <Dialog open={Boolean(abonoRevision)} onOpenChange={(open) => !open && setAbonoRevision(null)}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Revisar y Aprobar Cobro QR / Transferencia
            </DialogTitle>
          </DialogHeader>

          {abonoRevision && (
            <div className="space-y-3.5 pt-2 text-xs">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Cliente</span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{abonoRevision.ClienteNombre}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Chofer / Cobrador</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{abonoRevision.ChoferNombre || "Repartidor"}</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Fecha y Hora</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {formatearFechaHora(abonoRevision.FechaSubidaComprobante || abonoRevision.FechaAbono)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Método</span>
                  <span className="inline-flex mt-0.5 px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-[#F0F9FF] dark:bg-sky-950/70 text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-sky-800">
                    QR / Transferencia
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Monto Cobrado</span>
                  <span className="font-mono font-bold text-base text-[#15803D] dark:text-[#4ADE80]">
                    Bs. {Number(abonoRevision.MontoAbonado || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-500 dark:text-slate-400 block">Referencia / Nota</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {abonoRevision.NumeroReferencia || "S/Ref"} • {abonoRevision.NumeroNotaVenta || `Cuenta #${abonoRevision.IdCuentaCobrar}`}
                  </span>
                </div>
              </div>

              {urlComprobanteModal ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] uppercase font-semibold text-slate-700 dark:text-slate-300">
                      Comprobante de Respaldo
                    </span>
                    <a
                      href={urlComprobanteModal}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#0369A1] dark:text-[#38BDF8] hover:underline font-medium"
                    >
                      <ExternalLink className="w-3 h-3" /> Abrir completo
                    </a>
                  </div>
                  <div className="p-2 flex justify-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded max-h-[340px] overflow-auto">
                    <img
                      src={urlComprobanteModal}
                      alt="Comprobante QR / Transferencia"
                      className="max-w-full max-h-[310px] rounded object-contain"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>No se adjuntó imagen de comprobante para este registro.</span>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Observación de Auditoría:
                </label>
                <Input
                  placeholder="Verificado en extracto bancario o motivo de observación..."
                  value={observacion}
                  onChange={(e) => setObservacion(e.target.value)}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAbonoRevision(null)}
                  className="h-8 px-3 text-xs rounded"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={procesando}
                  onClick={() => handleResolver(false)}
                  className="h-8 px-3 text-xs rounded bg-[#B91C1C] hover:bg-red-800 text-white font-medium border-0 gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Observar / Rechazar
                </Button>
                <Button
                  type="button"
                  disabled={procesando}
                  onClick={() => handleResolver(true)}
                  className="h-8 px-3 text-xs rounded bg-[#15803D] hover:bg-green-800 text-white font-medium border-0 gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {procesando ? "Procesando..." : "Aprobar"}
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
