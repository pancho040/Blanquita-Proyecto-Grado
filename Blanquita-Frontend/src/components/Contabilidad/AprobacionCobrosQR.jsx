import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { QrCode, CheckCircle2, XCircle, Eye, Clock, Image as ImageIcon, ZoomIn, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import StatusBadge from "@/components/common/StatusBadge";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ObtenerAbonosPendientes, ResolverAbonoKevin } from "@/services/Contabilidad/cuentasCobrarService";

export default function AprobacionCobrosQR({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursales,
    cargando: cargandoSucursal,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [abonos, setAbonos] = useState([]);
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(true);
  const [fotoModal, setFotoModal] = useState(null);
  const [procesandoId, setProcesandoId] = useState(null);

  // Auto-refresco y anti-solapamiento
  const cargandoRef = useRef(false);
  const [ultimaActualizacion, setUltimaActualizacion] = useState(new Date());
  const [textoRelativo, setTextoRelativo] = useState("hace un instante");

  // Filtrado y Paginación
  const abonosFiltrados = useMemo(() => {
    if (!busqueda.trim()) return abonos;
    const q = busqueda.toLowerCase().trim();
    return (abonos || []).filter((a) => {
      return (
        (a.ClienteNombre && a.ClienteNombre.toLowerCase().includes(q)) ||
        (a.ChoferNombre && a.ChoferNombre.toLowerCase().includes(q)) ||
        (a.NumeroNotaVenta && a.NumeroNotaVenta.toLowerCase().includes(q)) ||
        (a.NumeroReferencia && a.NumeroReferencia.toLowerCase().includes(q))
      );
    });
  }, [abonos, busqueda]);

  const paginacion = usePaginacion(abonosFiltrados, 10);

  // Actualizar etiqueta de tiempo relativo
  useEffect(() => {
    const timer = setInterval(() => {
      const seg = Math.max(0, Math.floor((new Date() - ultimaActualizacion) / 1000));
      if (seg < 15) {
        setTextoRelativo("hace un instante");
      } else if (seg < 60) {
        setTextoRelativo(`hace ${seg} seg`);
      } else {
        const min = Math.floor(seg / 60);
        setTextoRelativo(`hace ${min} min`);
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [ultimaActualizacion]);

  const cargarAbonos = useCallback(async (manual = false) => {
    if (cargandoRef.current) return;
    try {
      cargandoRef.current = true;
      if (manual) setCargando(true);
      const res = await ObtenerAbonosPendientes(sucursal);
      setAbonos(res || []);
      setUltimaActualizacion(new Date());
    } catch (err) {
      if (manual) toast.error("Error al cargar abonos pendientes");
    } finally {
      cargandoRef.current = false;
      setCargando(false);
    }
  }, [sucursal]);

  useEffect(() => {
    cargarAbonos(true);
  }, [cargarAbonos]);

  // Polling automático cada 60 s pausado cuando pestaña está oculta
  useEffect(() => {
    const INTERVALO_MS = 60000;
    const timer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      cargarAbonos(false);
    }, INTERVALO_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        cargarAbonos(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [cargarAbonos]);

  const handleResolver = async (idAbono, aprobado) => {
    try {
      setProcesandoId(idAbono);
      await ResolverAbonoKevin(idAbono, {
        aprobado,
        observacion: aprobado ? "Verificado en extracto bancario" : "Comprobante ilegible o no acreditado"
      });
      toast.success(aprobado ? "Abono aprobado y saldo actualizado" : "Abono rechazado");
      cargarAbonos();
    } catch (err) {
      toast.error("Error al procesar abono: " + err.message);
    } finally {
      setProcesandoId(null);
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Encabezado Operativo */}
      <PageHeader
        title="Bandeja de Aprobación de Cobros QR y Transferencias"
        subtitle="Verificación contable de comprobantes de pago reportados por choferes y repartidores"
        icon={QrCode}
        actions={
          <div className="flex items-center gap-3">
            {esMultisede && (
              <BranchFilter
                sucursal={sucursal}
                setSucursal={setSucursal}
                sucursales={sucursales}
                cargando={cargandoSucursal}
                permiteTodas={true}
              />
            )}
            <StatusBadge
              estado={abonos.length > 0 ? "PENDIENTE" : "COMPLETADO"}
              label={`${abonos.length} Pendiente${abonos.length === 1 ? "" : "s"}`}
            />
            <div className="flex items-center gap-1.5 border-l border-slate-200 dark:border-slate-800 pl-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => cargarAbonos(true)}
                disabled={cargando}
                className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                title="Actualizar listado de cobros pendientes"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-slate-600 dark:text-slate-400 ${cargando ? "animate-spin" : ""}`} />
                Actualizar
              </Button>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono hidden md:inline" title="Última verificación">
                ({textoRelativo})
              </span>
            </div>
          </div>
        }
      />

      {/* Barra de Filtro y Búsqueda */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 w-full sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
          <Input
            placeholder="Buscar por cliente, chofer, N° nota o ref..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
          />
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 w-full sm:w-auto justify-between sm:justify-end">
          <span>Mostrando <strong>{paginacion.itemsPaginados.length}</strong> de <strong>{abonosFiltrados.length}</strong> cobros</span>
        </div>
      </div>

      {cargando ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-8 text-center text-xs text-slate-500 dark:text-slate-400 font-mono">
          Cargando cobranzas pendientes...
        </div>
      ) : abonosFiltrados.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-10 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#15803D] mx-auto mb-2 opacity-80" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {busqueda.trim() ? "No se encontraron cobros que coincidan con la búsqueda" : "No hay cobros QR pendientes de validación"}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {busqueda.trim() ? "Intente con otro término o limpie el buscador." : "Todos los abonos en calle se encuentran conciliados."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-3 overflow-x-auto">
            {paginacion.itemsPaginados.map((abono) => (
              <div
                key={abono.IdAbonoCuentaCobrar}
                className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{abono.ClienteNombre}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-medium border bg-[#F0F9FF] border-[#BAE6FD] text-[#0369A1]">
                      {abono.NumeroNotaVenta || `Cuenta #${abono.IdCuentaCobrar}`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Chofer: <span className="font-medium text-slate-800 dark:text-slate-200">{abono.ChoferNombre || "Repartidor Asignado"}</span>
                    <span className="mx-1.5 text-slate-300">|</span>
                    Ref: <span className="font-mono text-slate-700 dark:text-slate-300">{abono.NumeroReferencia || "S/Ref"}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Saldo deudor actual: <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">Bs. {Number(abono.SaldoPendiente || 0).toFixed(2)}</span>
                  </p>
                </div>

                <div className="flex items-center gap-5 w-full md:w-auto justify-between md:justify-end">
                  <div className="text-right">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-medium tracking-wide block">Monto Cobrado</span>
                    <p className="text-base font-bold text-[#15803D] font-mono tabular-nums">
                      Bs. {Number(abono.MontoAbonado).toFixed(2)}
                    </p>
                  </div>

                  {abono.UrlComprobante ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setFotoModal(abono.UrlComprobante)}
                      className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 rounded hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800"
                    >
                      <ZoomIn className="w-3.5 h-3.5 text-[#1C96C5]" /> Ver Foto
                    </Button>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      Sin Foto
                    </span>
                  )}

                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={procesandoId === abono.IdAbonoCuentaCobrar}
                      onClick={() => handleResolver(abono.IdAbonoCuentaCobrar, true)}
                      className="h-8 bg-[#15803D] hover:bg-green-800 text-white text-xs gap-1 rounded font-medium border-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={procesandoId === abono.IdAbonoCuentaCobrar}
                      onClick={() => handleResolver(abono.IdAbonoCuentaCobrar, false)}
                      className="h-8 bg-[#B91C1C] hover:bg-red-800 text-white text-xs gap-1 rounded font-medium border-0"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Rechazar
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Componente de Paginación */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <PaginacionTabla {...paginacion} opcionesPageSize={[5, 10, 15, 25]} />
          </div>
        </div>
      )}

      {/* Modal Visor de Comprobante QR */}
      <Dialog open={!!fotoModal} onOpenChange={() => setFotoModal(null)}>
        <DialogContent className="max-w-xl rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#1C96C5]" /> Comprobante de Transferencia / QR
            </DialogTitle>
          </DialogHeader>
          <div className="mt-3 p-2 flex justify-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded max-h-[70vh] overflow-auto">
            {fotoModal && (
              <img
                src={fotoModal}
                alt="Comprobante QR"
                className="max-w-full rounded border border-slate-200 dark:border-slate-800 object-contain"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
