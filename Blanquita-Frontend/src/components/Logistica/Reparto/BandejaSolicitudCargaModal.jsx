import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  Truck,
  Clock,
  AlertTriangle,
  XCircle,
  PackageCheck,
  ShieldCheck,
  RotateCcw,
  Edit3,
  X,
  Building2,
  Plus,
  Minus,
  Trash2
} from "lucide-react";
import { ResolverSolicitudCarga, ObtenerTrackingAsignacion } from "@/services/Logistica/RutaService";
import { ObtenerInventarioChofer } from "@/services/Logistica/InventarioComercialService";
import { ObtenerPrecios } from "@/services/Logistica/PrecioService";
import { useBranch } from "@/stores/branchStore";
import ModalActaDespachoCarga from "./ModalActaDespachoCarga";
import { Printer } from "lucide-react";

function fusionarItemsPorPresentacion(items) {
  const mapa = new Map();
  (items || []).forEach((it) => {
    const pid = Number(it.presentacion_id || it.id_presentacion || it.IdPresentacion);
    if (!pid) return;
    const nombre = it.nombre_producto || it.NombreProducto || it.producto || `Presentación #${pid}`;
    const unidad = it.unidad || it.TipoContenedor || "u";
    const sol = Number(it.cantidad_solicitada ?? it.stock_adicional_solicitado ?? it.cantidad ?? 0);
    const apr = Number(it.cantidad_aprobada ?? it.stock_adicional_aprobado ?? (sol > 0 ? sol : 0));

    if (mapa.has(pid)) {
      const prev = mapa.get(pid);
      prev.cantidad_solicitada += sol;
      prev.cantidad_aprobada += apr;
    } else {
      mapa.set(pid, {
        presentacion_id: pid,
        nombre_producto: nombre,
        cantidad_solicitada: sol,
        cantidad_aprobada: apr,
        unidad
      });
    }
  });
  return Array.from(mapa.values());
}

function fusionarRemanentePorPresentacion(remanentes) {
  const mapa = new Map();
  (remanentes || []).forEach((r) => {
    const pid = Number(r.presentacion_id || r.id_presentacion || r.IdPresentacion);
    if (!pid) return;
    const nombre = r.nombre_producto || r.NombreProducto || r.producto || `Presentación #${pid}`;
    const cant = Number(r.cantidad_remanente ?? r.cantidad_actual ?? r.stock_remanente ?? r.cantidad ?? 0);
    const unidad = r.unidad || r.TipoContenedor || "u";
    if (cant <= 0) return;

    if (mapa.has(pid)) {
      const prev = mapa.get(pid);
      prev.cantidad_remanente += cant;
    } else {
      mapa.set(pid, {
        presentacion_id: pid,
        nombre_producto: nombre,
        cantidad_remanente: cant,
        unidad
      });
    }
  });
  return Array.from(mapa.values());
}

export default function BandejaSolicitudCargaModal({
  abierto,
  onOpenChange,
  solicitud = null,
  asignacion = null,
  alAprobar = null,
  alResolver = null
}) {
  const [resolviendo, setResolviendo] = useState(false);
  const [modoAccion, setModoAccion] = useState(null); // null | 'OBSERVAR' | 'RECHAZAR'
  const [motivoAccion, setMotivoAccion] = useState("");
  const [observacionAprobacion, setObservacionAprobacion] = useState("");
  const [itemsEditables, setItemsEditables] = useState([]);
  const [stockRemanente, setStockRemanente] = useState([]);
  const [resumenRuta, setResumenRuta] = useState(null);

  // Catálogo para agregar productos
  const [catalogoPrecios, setCatalogoPrecios] = useState([]);
  const [cargandoCatalogo, setCargandoCatalogo] = useState(false);
  const [mostrarAgregar, setMostrarAgregar] = useState(false);
  const [presentacionSeleccionada, setPresentacionSeleccionada] = useState("");
  const [cantidadNueva, setCantidadNueva] = useState("10");
  const [datosAsignacionAuto, setDatosAsignacionAuto] = useState(null);
  const [modalActaAbierto, setModalActaAbierto] = useState(false);

  let branchCtx = null;
  try {
    branchCtx = useBranch();
  } catch {}
  const sucursalSupervisor = branchCtx?.sucursalAsignada || branchCtx?.sucursalActiva;

  const idAsignacion =
    asignacion?.IdAsignacionRuta ||
    solicitud?.id_asignacion ||
    solicitud?.id_asignacion_ruta ||
    solicitud?.IdAsignacionRuta;

  const choferNombre =
    asignacion?.NombreRepartidor ||
    datosAsignacionAuto?.nombre_chofer ||
    datosAsignacionAuto?.NombreRepartidor ||
    solicitud?.nombre_chofer ||
    solicitud?.chofer_nombre ||
    "Chofer";

  const rutaNombre =
    asignacion?.NombreRuta ||
    datosAsignacionAuto?.nombre_ruta ||
    datosAsignacionAuto?.NombreRuta ||
    solicitud?.ruta_nombre ||
    solicitud?.nombre_ruta ||
    "Ruta de Distribución";

  const idSucursal =
    solicitud?.id_sucursal ||
    asignacion?.IdSucursal ||
    datosAsignacionAuto?.id_sucursal ||
    (sucursalSupervisor && sucursalSupervisor !== "todas" ? Number(sucursalSupervisor) : null) ||
    (rutaNombre.toLowerCase().includes("potosí") || rutaNombre.toLowerCase().includes("potosi")
      ? 2
      : rutaNombre.toLowerCase().includes("tarija")
      ? 3
      : 1);
  const nombreSede = idSucursal === 2 ? "Potosí" : idSucursal === 3 ? "Tarija" : "Sucre";

  // Carga automática de datos de la asignación si faltan nombres
  useEffect(() => {
    if (!abierto || !idAsignacion) return;
    if (asignacion?.NombreRepartidor && asignacion?.NombreRuta) return;
    ObtenerTrackingAsignacion(idAsignacion)
      .then((res) => {
        if (res) setDatosAsignacionAuto(res.datos || res);
      })
      .catch(() => {});
  }, [abierto, idAsignacion, asignacion]);

  // Función lazy para cargar precios SOLO bajo demanda (al pulsar '+ Agregar producto')
  const cargarCatalogoSiEsNecesario = useCallback(async () => {
    if (catalogoPrecios.length > 0 || cargandoCatalogo || !idSucursal) return;
    try {
      setCargandoCatalogo(true);
      const precios = await ObtenerPrecios(idSucursal);
      setCatalogoPrecios(Array.isArray(precios) ? precios : []);
    } catch {
      setCatalogoPrecios([]);
    } finally {
      setCargandoCatalogo(false);
    }
  }, [catalogoPrecios.length, cargandoCatalogo, idSucursal]);

  useEffect(() => {
    if (!abierto) {
      setModoAccion(null);
      setMotivoAccion("");
      setMostrarAgregar(false);
      return;
    }

    let itemsBase = [];
    let remanenteBase = [];

    if (solicitud?.detalles && Array.isArray(solicitud.detalles)) {
      itemsBase = solicitud.detalles
        .filter((d) => Number(d.stock_adicional_solicitado ?? d.cantidad_solicitada ?? 0) > 0)
        .map((d) => {
          const cantSol = Number(d.stock_adicional_solicitado ?? d.cantidad_solicitada ?? 0);
          const cantAprobadaRaw = Number(d.stock_adicional_aprobado ?? 0);
          return {
            presentacion_id: d.id_presentacion || d.presentacion_id,
            nombre_producto: d.nombre_producto || `Presentación #${d.id_presentacion || d.presentacion_id}`,
            cantidad_solicitada: cantSol,
            cantidad_aprobada: cantAprobadaRaw > 0 ? cantAprobadaRaw : cantSol,
            unidad: d.unidad || "u"
          };
        });

      remanenteBase = solicitud.detalles
        .filter((d) => Number(d.stock_remanente || 0) > 0)
        .map((d) => ({
          presentacion_id: d.id_presentacion || d.presentacion_id,
          nombre_producto: d.nombre_producto || `Presentación #${d.id_presentacion || d.presentacion_id}`,
          cantidad_remanente: Number(d.stock_remanente || 0),
          unidad: d.unidad || "u"
        }));
    } else if (solicitud?.items && Array.isArray(solicitud.items)) {
      itemsBase = solicitud.items
        .filter((it) => Number(it.cantidad_solicitada ?? it.cantidad ?? 0) > 0)
        .map((it) => {
          const cantSol = Number(it.cantidad_solicitada ?? it.cantidad ?? 0);
          const cantAprobadaRaw = Number(it.cantidad_aprobada ?? 0);
          return {
            presentacion_id: it.presentacion_id || it.id_presentacion,
            nombre_producto: it.nombre_producto || `Presentación #${it.presentacion_id || it.id_presentacion}`,
            cantidad_solicitada: cantSol,
            cantidad_aprobada: cantAprobadaRaw > 0 ? cantAprobadaRaw : cantSol,
            unidad: it.unidad || "u"
          };
        });

      remanenteBase = (solicitud.stock_remanente || solicitud.remanente || [])
        .filter((r) => Number(r.cantidad_remanente ?? r.cantidad_actual ?? r.cantidad ?? 0) > 0)
        .map((r) => ({
          presentacion_id: r.presentacion_id,
          nombre_producto: r.nombre_producto || `Presentación #${r.presentacion_id}`,
          cantidad_remanente: Number(r.cantidad_remanente ?? r.cantidad_actual ?? r.cantidad ?? 0),
          unidad: r.unidad || "u"
        }));
    }

    setItemsEditables(fusionarItemsPorPresentacion(itemsBase));
    setStockRemanente(fusionarRemanentePorPresentacion(remanenteBase));
    setObservacionAprobacion(solicitud?.observacion_admin || "Carga física y stock de camión verificados");
    setModoAccion(null);
    setMotivoAccion("");

    // Consultar inventario real del chofer si el remanente no venía completo
    const idChoferParaRemanente =
      solicitud?.id_chofer ||
      solicitud?.chofer_id ||
      solicitud?.IdUsuarioRepartidor ||
      asignacion?.IdUsuarioRepartidor;

    if (idChoferParaRemanente) {
      ObtenerInventarioChofer(idChoferParaRemanente)
        .then((inventarioReal) => {
          if (Array.isArray(inventarioReal) && inventarioReal.length > 0) {
            const remanentesReales = inventarioReal
              .filter((stk) => Number(stk.cantidad_remanente ?? stk.cantidad_actual ?? stk.cantidad ?? 0) > 0)
              .map((stk) => ({
                presentacion_id: stk.presentacion_id || stk.id_presentacion,
                nombre_producto: stk.nombre_producto || stk.producto || `Presentación #${stk.presentacion_id || stk.id_presentacion}`,
                cantidad_remanente: Number(stk.cantidad_remanente ?? stk.cantidad_actual ?? stk.cantidad ?? 0),
                unidad: stk.unidad || "u"
              }));
            if (remanentesReales.length > 0) {
              setStockRemanente(fusionarRemanentePorPresentacion(remanentesReales));
            }
          }
        })
        .catch(() => {});
    }

    if (idAsignacion) {
      ObtenerTrackingAsignacion(idAsignacion)
        .then((track) => {
          if (track) setResumenRuta(track);
        })
        .catch(() => setResumenRuta(null));
    } else {
      setResumenRuta(null);
    }
  }, [abierto, solicitud, asignacion, idSucursal, idAsignacion]);

  const handleActualizarCantidadAprobada = (index, nuevaCantidad) => {
    const limpio = nuevaCantidad === "" ? "" : Math.max(0, parseFloat(nuevaCantidad) || 0);
    setItemsEditables((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], cantidad_aprobada: limpio };
      return copia;
    });
  };

  const handleAjustarCantidad = (index, delta) => {
    setItemsEditables((prev) => {
      const copia = [...prev];
      const actual = Number(copia[index]?.cantidad_aprobada || 0);
      copia[index] = { ...copia[index], cantidad_aprobada: Math.max(0, actual + delta) };
      return copia;
    });
  };

  const handleEliminarItem = (index) => {
    setItemsEditables((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAgregarProducto = () => {
    if (!presentacionSeleccionada) {
      toast.error("Seleccione un producto para agregar");
      return;
    }
    const cant = parseFloat(cantidadNueva) || 0;
    if (cant <= 0) {
      toast.error("La cantidad a cargar debe ser mayor a 0");
      return;
    }

    const presId = Number(presentacionSeleccionada);
    const prodCatalogo = catalogoPrecios.find(
      (p) => Number(p.IdPresentacion || p.presentacion_id) === presId
    );

    const nombre = prodCatalogo
      ? `${prodCatalogo.NombreProducto || prodCatalogo.nombre_producto || "Producto"} (${prodCatalogo.CodigoPresentacion || "Pres"})`
      : `Presentación #${presId}`;

    const unidad = prodCatalogo?.TipoContenedor || prodCatalogo?.tipo_contenedor || "u";

    setItemsEditables((prev) => {
      const existente = prev.find((it) => Number(it.presentacion_id) === presId);
      if (existente) {
        return prev.map((it) =>
          Number(it.presentacion_id) === presId
            ? { ...it, cantidad_aprobada: it.cantidad_aprobada + cant }
            : it
        );
      }
      return [
        ...prev,
        {
          presentacion_id: presId,
          nombre_producto: nombre,
          cantidad_solicitada: 0,
          cantidad_aprobada: cant,
          unidad
        }
      ];
    });

    setPresentacionSeleccionada("");
    setCantidadNueva("10");
    setMostrarAgregar(false);
    toast.success("Producto agregado a la lista de carga");
  };

  const totalRemanente = useMemo(() => {
    return stockRemanente.reduce((acc, r) => acc + Number(r.cantidad_remanente || 0), 0);
  }, [stockRemanente]);

  const totalAdicional = useMemo(() => {
    return itemsEditables.reduce((acc, curr) => acc + Number(curr.cantidad_aprobada || 0), 0);
  }, [itemsEditables]);

  const totalFinal = totalRemanente + totalAdicional;
  const sinSolicitudPendiente = !solicitud && itemsEditables.length === 0;

  // 1. Despachar Aprobación
  const handleAprobar = async () => {
    if (sinSolicitudPendiente) {
      toast.error("No existe una solicitud de carga pendiente para aprobar.");
      return;
    }
    if (!idAsignacion) {
      toast.error("No se encontró el ID de asignación para aprobar la carga");
      return;
    }

    const itemsPayload = itemsEditables
      .map((item) => ({
        presentacion_id: Number(item.presentacion_id),
        cantidad_aprobada: Number(item.cantidad_aprobada)
      }))
      .filter((item) => item.cantidad_aprobada > 0);

    if (itemsPayload.length === 0 && totalRemanente === 0) {
      toast.error("No hay stock en el camión ni carga solicitada para habilitar la ruta");
      return;
    }

    try {
      setResolviendo(true);
      await ResolverSolicitudCarga(idAsignacion, {
        decision: "APROBADA",
        items: itemsPayload,
        items_aprobados: itemsPayload,
        observacion: observacionAprobacion || "Carga física y stock de camión verificados por supervisor",
        usar_remanente: true
      });

      window.dispatchEvent(
        new CustomEvent("blanquita:ws-event", {
          detail: { tipo: "carga_camion_aprobada", idAsignacion }
        })
      );
      window.dispatchEvent(
        new CustomEvent("blanquita:carga-actualizada", {
          detail: { idAsignacion, decision: "APROBADA" }
        })
      );

      if (alAprobar) alAprobar(idAsignacion);
      if (alResolver) alResolver(idAsignacion, "APROBADA");
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al aprobar carga de camión");
    } finally {
      setResolviendo(false);
    }
  };

  // 2. Despachar Observación
  const handleObservar = async () => {
    if (!idAsignacion) {
      toast.error("No se encontró el ID de asignación para observar la carga");
      return;
    }
    if (!motivoAccion.trim()) {
      toast.error("Ingresa la observación detallada para el chofer");
      return;
    }

    try {
      setResolviendo(true);
      await ResolverSolicitudCarga(idAsignacion, {
        decision: "OBSERVADA",
        observacion: motivoAccion.trim()
      });

      toast.info("Solicitud observada. Notificación enviada al chofer");

      window.dispatchEvent(
        new CustomEvent("blanquita:ws-event", {
          detail: { tipo: "carga_camion_observada", idAsignacion }
        })
      );
      window.dispatchEvent(
        new CustomEvent("blanquita:carga-actualizada", {
          detail: { idAsignacion, decision: "OBSERVADA" }
        })
      );

      if (alResolver) alResolver(idAsignacion, "OBSERVADA");
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al observar solicitud");
    } finally {
      setResolviendo(false);
    }
  };

  // 3. Despachar Rechazo
  const handleRechazar = async () => {
    if (!idAsignacion) {
      toast.error("No se encontró el ID de asignación para rechazar la carga");
      return;
    }
    if (!motivoAccion.trim()) {
      toast.error("Ingresa el motivo del rechazo de la carga");
      return;
    }

    try {
      setResolviendo(true);
      await ResolverSolicitudCarga(idAsignacion, {
        decision: "RECHAZADA",
        motivo: motivoAccion.trim(),
        observacion: motivoAccion.trim()
      });

      toast.error("Solicitud de carga rechazada");

      window.dispatchEvent(
        new CustomEvent("blanquita:ws-event", {
          detail: { tipo: "carga_camion_rechazada", idAsignacion }
        })
      );
      window.dispatchEvent(
        new CustomEvent("blanquita:carga-actualizada", {
          detail: { idAsignacion, decision: "RECHAZADA" }
        })
      );

      if (alResolver) alResolver(idAsignacion, "RECHAZADA");
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al rechazar solicitud");
    } finally {
      setResolviendo(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent size="lg" showCloseButton={false} className="max-h-[min(92vh,900px)] flex flex-col gap-0 p-0 overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-[var(--modal-pad)] py-3.5 bg-[var(--surface-card)]">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 bg-[var(--brand-soft)] text-[var(--brand-text)] rounded-[var(--radius-control)] shrink-0 mt-0.5">
              <Truck className="h-5 w-5 shrink-0" />
            </div>
            <div className="min-w-0">
              <DialogTitle>
                Revisión de carga de camión
              </DialogTitle>
              <div className="flex items-center gap-2 flex-wrap text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-1">
                <span className="font-semibold text-[var(--text-primary)]">{rutaNombre}</span>
                <span>•</span>
                <span>Chofer: <strong className="text-[var(--text-primary)] font-bold">{choferNombre}</strong></span>
                <span>•</span>
                <Badge
                  variant="outline"
                  className={`text-[length:var(--fs-badge)] font-semibold px-1.5 py-0 border ${
                    idSucursal === 2
                      ? "border-[var(--status-warning-border)] text-[var(--status-warning-text)] bg-[var(--status-warning-bg)]"
                      : "border-[var(--brand-border)] text-[var(--brand-text)] bg-[var(--brand-soft)]"
                  }`}
                >
                  <Building2 className="h-3 w-3 mr-1 shrink-0 inline" />
                  {nombreSede}
                </Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalActaAbierto(true)}
              className="h-[var(--control-height)] text-[length:var(--fs-control)] font-medium gap-1.5 border-[var(--border-input)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
              title="Visualizar e imprimir Acta Oficial de Despacho y Entrega de Mercadería"
            >
              <Printer className="h-3.5 w-3.5 text-[var(--brand)]" />
              <span>Acta de Despacho</span>
            </Button>

            {(() => {
              const est = String(solicitud?.estado || "PENDIENTE").toUpperCase();
              if (est === "RECHAZADA" || est === "RECHAZADO") {
                return (
                  <Badge variant="outline" className="border-rose-300 text-rose-700 bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:bg-rose-950/60 text-[length:var(--fs-badge)] px-2.5 py-1 font-medium">
                    <XCircle className="h-3 w-3 mr-1.5 shrink-0 inline" />
                    Rechazada
                  </Badge>
                );
              }
              if (est === "OBSERVADA" || est === "OBSERVADO") {
                return (
                  <Badge variant="outline" className="border-amber-300 text-amber-700 bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:bg-amber-950/60 text-[length:var(--fs-badge)] px-2.5 py-1 font-medium">
                    <AlertTriangle className="h-3 w-3 mr-1.5 shrink-0 inline" />
                    Observada
                  </Badge>
                );
              }
              if (est === "APROBADA" || est === "APROBADO") {
                return (
                  <Badge variant="outline" className="border-emerald-300 text-emerald-700 bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:bg-emerald-950/60 text-[length:var(--fs-badge)] px-2.5 py-1 font-medium">
                    <ShieldCheck className="h-3 w-3 mr-1.5 shrink-0 inline" />
                    Aprobada
                  </Badge>
                );
              }
              return (
                <Badge variant="outline" className="border-[var(--status-warning-border)] text-[var(--status-warning-text)] bg-[var(--status-warning-bg)] text-[length:var(--fs-badge)] px-2.5 py-1 font-medium">
                  <Clock className="h-3 w-3 mr-1.5 shrink-0 inline" />
                  Pendiente
                </Badge>
              );
            })()}

            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="p-1.5 rounded-[var(--radius-control)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              aria-label="Cerrar modal"
            >
              <X className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-[var(--modal-pad)] space-y-4 text-[length:var(--fs-body)] bg-[var(--surface-subtle)]">
          {/* Sub-formulario condicional de Observación o Rechazo */}
          {modoAccion && (
            <div
              className={`p-4 rounded border-2 transition-all ${
                modoAccion === "RECHAZAR"
                  ? "bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-700 text-rose-950 dark:text-rose-200"
                  : "bg-amber-50 dark:bg-amber-950/70 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-200"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  {modoAccion === "RECHAZAR" ? (
                    <>
                      <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                      <span>Rechazar solicitud de carga</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>Observar solicitud de carga</span>
                    </>
                  )}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setModoAccion(null);
                    setMotivoAccion("");
                  }}
                  className="h-6 px-2 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800"
                >
                  Cancelar acción
                </Button>
              </div>

              <p className="text-xs mb-2 opacity-90">
                {modoAccion === "RECHAZAR"
                  ? "Indique el motivo por el cual no se autoriza la salida de este camión:"
                  : "Indique las correcciones que el chofer debe realizar en su carga física:"}
              </p>

              <Input
                type="text"
                autoFocus
                value={motivoAccion}
                onChange={(e) => setMotivoAccion(e.target.value)}
                placeholder={
                  modoAccion === "RECHAZAR"
                    ? "Ej: Documentación incompleta o vehículo no disponible"
                    : "Ej: Rectificar conteo de Clásico 4 rollos (físico: 40 paq)"
                }
                className="h-9 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 focus:ring-2 focus:ring-sky-500"
              />

              <div className="mt-3 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setModoAccion(null);
                    setMotivoAccion("");
                  }}
                  className="text-xs"
                >
                  Regresar
                </Button>
                {modoAccion === "RECHAZAR" ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={resolviendo || !motivoAccion.trim()}
                    onClick={handleRechazar}
                    className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold gap-1.5"
                  >
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span>{resolviendo ? "Rechazando..." : "Confirmar rechazo"}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={resolviendo || !motivoAccion.trim()}
                    onClick={handleObservar}
                    className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{resolviendo ? "Enviando..." : "Confirmar observación"}</span>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Contexto Operativo de la Ruta del Día (si ya tiene avance) */}
          {resumenRuta && (
            <div className="p-3 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[var(--radius-card)] space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-secondary)] font-semibold text-[length:var(--fs-label)]">
                <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                  <Truck className="h-4 w-4 text-[var(--brand)]" />
                  <span>Avance Operativo de la Asignación</span>
                </span>
                <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] font-mono">
                  {resumenRuta.NombreRuta || rutaNombre}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-[var(--border-subtle)] text-[length:var(--fs-label)]">
                <div>
                  <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] uppercase block">Paradas Atendidas</span>
                  <strong className="text-[var(--text-primary)] font-mono">
                    {resumenRuta.ParadasCompletadas || 0} / {resumenRuta.TotalParadas || 0}
                  </strong>
                </div>
                <div>
                  <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] uppercase block">Total Cobrado Hoy</span>
                  <strong className="text-[var(--status-success-text)] font-mono">
                    Bs. {parseFloat(resumenRuta.MontoCobradoTotal || 0).toFixed(2)}
                  </strong>
                </div>
                <div>
                  <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] uppercase block">Estado en Ruta</span>
                  <strong className="text-[var(--text-primary)]">
                    {resumenRuta.EstadoMovimiento || "Activo"}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Aviso de bloqueo si no hay solicitud de carga pendiente */}
          {sinSolicitudPendiente && (
            <div className="p-3.5 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 flex items-start gap-2.5 text-xs">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Aprobación bloqueada — Sin solicitud pendiente</p>
                <p className="mt-0.5">
                  No existe una solicitud de carga pendiente para aprobar. Agrega productos manualmente o espera la solicitud del chofer.
                </p>
              </div>
            </div>
          )}

          {/* 1. Stock Remanente del Chofer */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[var(--text-primary)] font-semibold">
              <span className="flex items-center gap-1.5 text-[length:var(--fs-label)]">
                <RotateCcw className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                Stock remanente a bordo ({totalRemanente} u)
              </span>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)]">Verificado en vehículo</span>
            </div>

            <div className="border border-[var(--border-default)] rounded-[var(--radius-card)] overflow-x-auto bg-[var(--surface-card)]">
              <table className="w-full text-left">
                <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)] text-[length:var(--fs-table-head)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Producto</th>
                    <th className="px-3 py-2 text-right">Cantidad remanente</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {stockRemanente.length === 0 ? (
                    <tr>
                      <td colSpan={2} className="px-3 py-2 text-center text-[var(--text-muted)] text-[length:var(--fs-table-cell)] italic">
                        Sin remanente previo (camión vacío al inicio de jornada).
                      </td>
                    </tr>
                  ) : (
                    stockRemanente.map((rem, idx) => (
                      <tr key={idx} className="hover:bg-[var(--surface-hover)]">
                        <td className="px-3 py-2 text-[length:var(--fs-table-cell)] font-medium">
                          {rem.nombre_producto || `Presentación #${rem.presentacion_id}`}
                        </td>
                        <td className="px-3 py-2 text-[length:var(--fs-table-cell)] text-right font-bold text-[var(--text-primary)]">
                          {rem.cantidad_remanente} {rem.unidad || "u"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. Productos solicitados o carga adicional */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[var(--text-primary)] font-semibold">
              <span className="flex items-center gap-1.5 text-[length:var(--fs-label)]">
                <PackageCheck className="h-4 w-4 text-[var(--brand)] shrink-0" />
                Carga adicional para la ruta ({totalAdicional} u a cargar)
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const nuevo = !mostrarAgregar;
                  setMostrarAgregar(nuevo);
                  if (nuevo) cargarCatalogoSiEsNecesario();
                }}
                className="h-7 text-[length:var(--fs-control)] border-[var(--brand-border)] text-[var(--brand-text)] hover:bg-[var(--brand-soft)] gap-1 px-2 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Agregar producto</span>
              </Button>
            </div>

            {/* Formulario desplegable para agregar producto del catálogo */}
            {mostrarAgregar && (
              <div className="p-3 bg-[var(--brand-soft)] border border-[var(--brand-border)] rounded-[var(--radius-card)] space-y-2">
                <span className="text-[length:var(--fs-helper)] font-semibold text-[var(--brand-text)] block">
                  Seleccionar producto del catálogo para cargar:
                </span>
                <div className="flex flex-col sm:flex-row items-center gap-2">
                  <select
                    value={presentacionSeleccionada}
                    onChange={(e) => setPresentacionSeleccionada(e.target.value)}
                    className="flex-1 w-full h-[var(--control-height)] rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 text-[length:var(--fs-control)] text-[var(--text-primary)]"
                  >
                    <option value="">-- Seleccionar presentación --</option>
                    {catalogoPrecios.map((p) => {
                      const pid = p.IdPresentacion || p.presentacion_id;
                      const nombre = `${p.NombreProducto || p.nombre_producto} - ${p.CodigoPresentacion || ""}`;
                      return (
                        <option key={pid} value={pid}>
                          {nombre}
                        </option>
                      );
                    })}
                  </select>
                  <div className="flex items-center gap-1 shrink-0 w-full sm:w-auto">
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={cantidadNueva}
                      onChange={(e) => setCantidadNueva(e.target.value)}
                      placeholder="Cantidad"
                      className="h-[var(--control-height)] w-24 text-[length:var(--fs-control)] bg-[var(--surface-card)] text-center"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAgregarProducto}
                      className="h-[var(--control-height)] bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] text-[length:var(--fs-control)] px-3"
                    >
                      Añadir
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setMostrarAgregar(false)}
                      className="h-[var(--control-height)] text-[length:var(--fs-control)] text-[var(--text-secondary)]"
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              </div>
            )}

            <div className="border border-[var(--border-default)] rounded-[var(--radius-card)] overflow-x-auto bg-[var(--surface-card)]">
              <table className="w-full text-left">
                <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)] text-[length:var(--fs-table-head)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Producto</th>
                    <th className="px-3 py-2 text-right">Solicitado</th>
                    <th className="px-3 py-2 text-center w-36">Cant. a aprobar</th>
                    <th className="px-3 py-2 text-right">Stock final camión</th>
                    <th className="px-3 py-2 text-center w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--text-primary)]">
                  {itemsEditables.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-2 text-center text-slate-500 dark:text-slate-400 text-xs italic">
                        No hay carga adicional solicitada. El chofer saldrá a repartir únicamente con el stock remanente en su camión ({totalRemanente} u).
                      </td>
                    </tr>
                  ) : (
                    itemsEditables.map((item, idx) => {
                      const remanenteMatch = stockRemanente.find(
                        (r) => Number(r.presentacion_id) === Number(item.presentacion_id)
                      );
                      const cantRemanente = Number(remanenteMatch?.cantidad_remanente || 0);
                      const cantAprobada = Number(item.cantidad_aprobada || 0);
                      const stockFinal = cantRemanente + cantAprobada;

                      return (
                        <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/70">
                          <td className="px-3 py-2 text-xs font-medium">
                            {item.nombre_producto || `Presentación #${item.presentacion_id}`}
                          </td>
                          <td className="px-3 py-2 text-xs text-right text-slate-500 dark:text-slate-400 font-mono">
                            {item.cantidad_solicitada} {item.unidad || "u"}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleAjustarCantidad(idx, -1)}
                                className="h-7 w-7 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 dark:hover:bg-red-900/60 cursor-pointer shrink-0"
                                title="Disminuir cantidad"
                                aria-label="Disminuir cantidad"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <Input
                                type="number"
                                min="0"
                                step="1"
                                value={item.cantidad_aprobada}
                                onChange={(e) => handleActualizarCantidadAprobada(idx, e.target.value)}
                                className="h-7 w-16 text-center font-bold text-xs bg-white dark:bg-slate-900 border-sky-300 dark:border-sky-700 text-[#1C96C5] dark:text-[#38BDF8] px-1"
                              />
                              <button
                                type="button"
                                onClick={() => handleAjustarCantidad(idx, 1)}
                                className="h-7 w-7 inline-flex items-center justify-center rounded border bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 cursor-pointer shrink-0"
                                title="Aumentar cantidad"
                                aria-label="Aumentar cantidad"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium ml-0.5">{item.unidad || "u"}</span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-bold text-emerald-700 dark:text-emerald-400 font-mono">
                            {stockFinal} {item.unidad || "u"}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <button
                              type="button"
                              onClick={() => handleEliminarItem(idx)}
                              className="text-slate-400 dark:text-slate-500 hover:text-rose-600 transition-colors"
                              title="Quitar producto"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Observación para la aprobación */}
          <div className="space-y-1.5">
            <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] flex items-center gap-1">
              <Edit3 className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              <span>Observación de inspección de carga:</span>
            </label>
            <Input
              type="text"
              value={observacionAprobacion}
              onChange={(e) => setObservacionAprobacion(e.target.value)}
              placeholder="Ej: Stock verificado en plataforma de carga conforme..."
              className="h-[var(--control-height)] text-[length:var(--fs-control)] text-[var(--text-primary)] bg-[var(--surface-card)]"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--surface-subtle)] px-[var(--modal-pad)] py-3 flex flex-wrap items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="text-[length:var(--fs-control)]"
          >
            Cerrar
          </Button>

          {/* Acción 1: Rechazar */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setModoAccion("RECHAZAR");
              setMotivoAccion("");
            }}
            disabled={resolviendo || sinSolicitudPendiente}
            className="text-[length:var(--fs-control)] border-[var(--status-danger-border)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] gap-1.5"
          >
            <XCircle className="h-4 w-4 shrink-0" />
            <span>Rechazar</span>
          </Button>

          {/* Acción 2: Observar */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setModoAccion("OBSERVAR");
              setMotivoAccion("");
            }}
            disabled={resolviendo || sinSolicitudPendiente}
            className="text-[length:var(--fs-control)] border-[var(--status-warning-border)] text-[var(--status-warning-text)] hover:bg-[var(--status-warning-bg)] gap-1.5"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Observar</span>
          </Button>

          {/* Acción 3: Aprobar Stock y Habilitar Ruta */}
          <Button
            type="button"
            size="sm"
            onClick={handleAprobar}
            disabled={resolviendo || sinSolicitudPendiente || (totalRemanente === 0 && totalAdicional === 0)}
            className="bg-[var(--status-success-solid)] hover:bg-[var(--status-success-solid-hover)] text-white text-[length:var(--fs-control)] font-semibold gap-1.5 shadow-xs disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              {resolviendo
                ? "Procesando..."
                : `Aprobar y habilitar ruta (Carga: ${totalAdicional} u · Stock final: ${totalFinal} u)`}
            </span>
          </Button>
        </div>
      </DialogContent>

      {modalActaAbierto && (
        <ModalActaDespachoCarga
          abierto={modalActaAbierto}
          onCerrar={() => setModalActaAbierto(false)}
          asignacion={asignacion}
          solicitud={solicitud}
          itemsManuales={itemsEditables}
        />
      )}
    </Dialog>
  );
}
