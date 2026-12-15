import React, { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  ListOrdered,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Lock,
  ArrowRightLeft,
  Calendar,
  Store,
  MapPin,
  CheckCircle2,
  Clock,
  AlertCircle,
  Save,
  Route,
  X
} from "lucide-react";
import BuscadorSelect from "../Common/BuscadorSelect";
import { 
  GuardarPuntosVentaRuta, 
  ObtenerRutas, 
  InsertarParadaOrden, 
  QuitarParadaRuta, 
  MoverParadaRuta, 
  RecalcularOrdenParadas 
} from "@/services/Logistica/RutaService";

export default function EditorParadasDinamicoModal({
  abierto,
  onOpenChange,
  asignacion = null,
  ruta = null,
  todosPuntosVenta = [],
  sucursal = null,
  alGuardar = null
}) {
  const [paradas, setParadas] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [paradaParaMover, setParadaParaMover] = useState(null);
  const [modalMoverAbierto, setModalMoverAbierto] = useState(false);
  const [rutaDestinoId, setRutaDestinoId] = useState("");
  const [rutasDisponibles, setRutasDisponibles] = useState([]);
  const [trasladando, setTrasladando] = useState(false);

  // Selector para agregar nueva parada
  const [puntoSeleccionado, setPuntoSeleccionado] = useState("");
  const [posicionInsertar, setPosicionInsertar] = useState(1);

  // Inicializar paradas cada vez que se abre el modal con una ruta o asignación
  useEffect(() => {
    if (!abierto) return;

    let initialParadas = [];
    if (asignacion?.Paradas && Array.isArray(asignacion.Paradas)) {
      initialParadas = asignacion.Paradas;
    } else if (ruta?.PuntosVenta && Array.isArray(ruta.PuntosVenta)) {
      initialParadas = ruta.PuntosVenta;
    } else if (asignacion?.PuntosVenta && Array.isArray(asignacion.PuntosVenta)) {
      initialParadas = asignacion.PuntosVenta;
    }

    // Cargar configuración de pedidos programados y frecuencias
    let paradasConfig = {};
    if (typeof window !== "undefined") {
      try {
        const guardado = localStorage.getItem("blanquita_paradas_config");
        if (guardado) paradasConfig = JSON.parse(guardado);
      } catch {}
    }

    const parsearItems = (raw) => {
      if (!raw) return [];
      if (Array.isArray(raw)) return raw;
      if (typeof raw === "string") {
        try {
          const parsed = JSON.parse(raw);
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return [];
    };

    // Normalizar paradas asegurando OrdenVisita 1..N, frecuencia y productos habituales reales
    const normalizadas = initialParadas.map((p, idx) => {
      const pvId = p.IdPuntoVenta || p.id_punto_venta || p.idPuntoVenta;
      const cfg = paradasConfig[pvId] || {};
      const itemsProg = parsearItems(p.itemsProgramados || p.items_programados_json || p.ItemsProgramadosJson);
      const totalEst = itemsProg.reduce(
        (acc, it) => acc + Number(it.Subtotal ?? (Number(it.Cantidad || 0) * Number(it.PrecioUnitario || 0))),
        0
      );
      const resumenItems = itemsProg.length > 0
        ? itemsProg.map((it) => `${it.Nombre || it.nombre || "Producto"} (${it.Cantidad || it.cantidad || 0} un.)`).join(", ")
        : "";
      return {
        ...p,
        IdPuntoVenta: pvId,
        NombreCliente: p.NombreCliente || p.nombre_cliente || p.Cliente || "Comercio",
        NombrePuntoVenta: p.NombrePuntoVenta || p.nombre_punto_venta || "",
        Direccion: p.Direccion || p.direccion || "",
        OrdenVisita: idx + 1,
        itemsProgramados: itemsProg,
        totalEstimadoParada: totalEst,
        frecuencia: p.frecuencia_visita || p.frecuencia || p.Frecuencia || cfg.frecuencia || "DIARIO",
        productosHabituales: resumenItems || p.productosHabituales || p.ProductosHabituales || cfg.productosHabituales || "",
        // Si ya fue entregada o cobrada hoy
        estado: p.Estado || p.estado || (p.Entregado ? "ENTREGADO" : "PENDIENTE"),
        esEjecutada: Boolean(
          p.Entregado ||
          p.Cobrado ||
          p.estado === "ENTREGADO" ||
          p.estado === "COBRADO" ||
          p.Estado === "Entregado" ||
          p.Estado === "Cobrado" ||
          p.FechaHoraEntrega
        )
      };
    });

    setParadas(normalizadas);
    setPosicionInsertar(normalizadas.length + 1);

    // Cargar rutas disponibles para opción de mover parada (excluyendo la ruta actual)
    const idActual = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    ObtenerRutas(null, sucursal).then((res) => {
      const lista = Array.isArray(res) ? res : [];
      const otrasRutas = lista.filter((r) => String(r.IdRutaDistribucion) !== String(idActual));
      setRutasDisponibles(otrasRutas);
      setRutaDestinoId(otrasRutas.length > 0 ? String(otrasRutas[0].IdRutaDistribucion) : "");
    }).catch(() => {});
  }, [abierto, asignacion, ruta, sucursal]);

  // Puntos de venta disponibles no incluidos en la ruta
  const opcionesPuntosVentaDisponibles = useMemo(() => {
    const idsActuales = new Set(paradas.map((p) => p.IdPuntoVenta));
    return (todosPuntosVenta || [])
      .filter((pv) => !idsActuales.has(pv.IdPuntoVenta))
      .map((pv) => ({
        value: String(pv.IdPuntoVenta),
        label: pv.NombreCliente || pv.RazonSocial || "Cliente",
        sublabel: `${pv.NombrePuntoVenta || ""} • ${pv.Direccion || "Sin dirección"}`,
        icon: <Store className="h-4 w-4" />
      }));
  }, [todosPuntosVenta, paradas]);

  const opcionesRutasSelect = useMemo(() => {
    const idActual = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    return rutasDisponibles
      .filter((r) => String(r.IdRutaDistribucion) !== String(idActual))
      .map((r) => ({
        value: String(r.IdRutaDistribucion),
        label: r.NombreRuta,
        sublabel: `Zona: ${r.NombreZona || "General"}`,
        icon: <Route className="h-4 w-4" />
      }));
  }, [rutasDisponibles, ruta, asignacion]);

  // Reordenar 1..N
  const reordenarCompacto = (lista) => {
    return lista.map((item, idx) => ({
      ...item,
      OrdenVisita: idx + 1
    }));
  };

  const moverParada = (index, direccion) => {
    const nuevoIndex = index + direccion;
    if (nuevoIndex < 0 || nuevoIndex >= paradas.length) return;

    const copia = [...paradas];
    const temp = copia[index];
    copia[index] = copia[nuevoIndex];
    copia[nuevoIndex] = temp;

    const reordenadas = reordenarCompacto(copia);
    setParadas(reordenadas);
    setPosicionInsertar(reordenadas.length + 1);
  };

  const agregarParadaEnPosicion = async () => {
    if (!puntoSeleccionado) {
      toast.error("Selecciona un comercio o punto de venta");
      return;
    }

    const pvObj = todosPuntosVenta.find((p) => String(p.IdPuntoVenta) === String(puntoSeleccionado));
    if (!pvObj) return;

    const idRuta = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    if (idRuta) {
      try {
        await InsertarParadaOrden(idRuta, pvObj.IdPuntoVenta, posicionInsertar);
        toast.success(`Parada #${posicionInsertar} agregada a la ruta correctamente`);
      } catch (err) {
        toast.error(err.message || "Error al insertar parada");
        return;
      }
    }

    const nuevaParada = {
      IdPuntoVenta: pvObj.IdPuntoVenta,
      NombreCliente: pvObj.NombreCliente || pvObj.RazonSocial,
      NombrePuntoVenta: pvObj.NombrePuntoVenta || "",
      Direccion: pvObj.Direccion || "",
      Latitud: pvObj.Latitud,
      Longitud: pvObj.Longitud,
      OrdenVisita: posicionInsertar,
      estado: "PENDIENTE",
      esEjecutada: false
    };

    const copia = [...paradas];
    const idxInsert = Math.max(0, Math.min(posicionInsertar - 1, copia.length));
    copia.splice(idxInsert, 0, nuevaParada);

    const reordenadas = reordenarCompacto(copia);
    setParadas(reordenadas);
    setPuntoSeleccionado("");
    setPosicionInsertar(reordenadas.length + 1);

    if (alGuardar) {
      alGuardar(reordenadas);
    }
  };

  const eliminarParada = async (index) => {
    const objetivo = paradas[index];
    if (objetivo.esEjecutada) {
      toast.error("Regla inquebrantable: Prohibido eliminar una parada ya ejecutada o cobrada hoy");
      return;
    }

    const idRuta = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    if (idRuta) {
      try {
        await QuitarParadaRuta(idRuta, objetivo.IdPuntoVenta);
        toast.info("Parada quitada y orden actualizado");
      } catch (err) {
        toast.error(err.message || "Error al quitar parada");
        return;
      }
    }

    const filtradas = paradas.filter((_, idx) => idx !== index);
    const reordenadas = reordenarCompacto(filtradas);
    setParadas(reordenadas);
    setPosicionInsertar(reordenadas.length + 1);

    if (alGuardar) {
      alGuardar(reordenadas);
    }
  };

  const abrirModalMover = (parada) => {
    if (parada.esEjecutada) {
      toast.error("Parada ya ejecutada hoy: no se puede mover o cambiar de ruta");
      return;
    }
    setParadaParaMover(parada);
    setModalMoverAbierto(true);
  };

  const confirmarMoverParada = async () => {
    if (!paradaParaMover || !rutaDestinoId || trasladando) return;

    const idRutaOrigen = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    if (idRutaOrigen && String(rutaDestinoId) === String(idRutaOrigen)) {
      toast.error("Seleccione una ruta destino diferente a la ruta actual");
      return;
    }

    setTrasladando(true);
    try {
      if (idRutaOrigen) {
        await MoverParadaRuta(paradaParaMover.IdPuntoVenta, idRutaOrigen, rutaDestinoId);
        toast.success("Cliente trasladado a la ruta destino. Orden recalculado.");
      }

      // Remover de la lista local de la ruta actual
      const filtradas = paradas.filter((p) => p.IdPuntoVenta !== paradaParaMover.IdPuntoVenta);
      const reordenadas = reordenarCompacto(filtradas);
      setParadas(reordenadas);
      setModalMoverAbierto(false);

      if (alGuardar) {
        alGuardar(reordenadas);
      }
    } catch (err) {
      toast.error(err.message || "Error al mover cliente de ruta");
    } finally {
      setTrasladando(false);
    }
  };

  const handleRecalcularOrden = async () => {
    const idRuta = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    if (!idRuta) return;
    try {
      setGuardando(true);
      const res = await RecalcularOrdenParadas(idRuta);
      if (Array.isArray(res) && res.length > 0) {
        setParadas(res.map((p, idx) => ({ ...p, OrdenVisita: idx + 1 })));
      }
      toast.success("Secuencia de paradas actualizada sin huecos");
    } catch (err) {
      toast.error(err.message || "Error al recalcular paradas");
    } finally {
      setGuardando(false);
    }
  };

  const actualizarFrecuencia = (index, nuevaFrecuencia) => {
    setParadas((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], frecuencia: nuevaFrecuencia };
      return copia;
    });
  };

  const actualizarProductosHabituales = (index, nuevosProductos) => {
    setParadas((prev) => {
      const copia = [...prev];
      copia[index] = { ...copia[index], productosHabituales: nuevosProductos };
      return copia;
    });
  };

  const guardarCambios = async () => {
    const idRuta = ruta?.IdRutaDistribucion || asignacion?.IdRutaDistribucion;
    if (!idRuta) {
      toast.error("No se identificó el identificador de la ruta");
      return;
    }

    try {
      setGuardando(true);
      const payload = paradas.map((p) => ({
        IdPuntoVenta: p.IdPuntoVenta,
        OrdenVisita: p.OrdenVisita
      }));

      await GuardarPuntosVentaRuta(idRuta, payload);

      // Persistir configuración de pedidos habituales y frecuencias
      if (typeof window !== "undefined") {
        try {
          let cfg = {};
          const g = localStorage.getItem("blanquita_paradas_config");
          if (g) cfg = JSON.parse(g);
          paradas.forEach((p) => {
            cfg[p.IdPuntoVenta] = {
              frecuencia: p.frecuencia || "DIARIO",
              productosHabituales: p.productosHabituales || "Papel Higiénico Clásico (20 paq), Servilletas (10 paq)"
            };
          });
          localStorage.setItem("blanquita_paradas_config", JSON.stringify(cfg));
          window.dispatchEvent(new CustomEvent("blanquita:paradas-config-updated"));
        } catch {}
      }

      toast.success("¡Itinerario y paradas guardados correctamente!");

      if (alGuardar) {
        alGuardar(paradas);
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al guardar el nuevo orden de paradas");
    } finally {
      setGuardando(false);
    }
  };

  const nombreRutaDisplay = ruta?.NombreRuta || asignacion?.NombreRuta || "Ruta de Distribución";

  return (
    <>
      <Dialog open={abierto} onOpenChange={onOpenChange}>
        <DialogContent size="md" showCloseButton={false} className="max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden">
          {/* Header */}
          <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-[var(--modal-pad)] py-3.5 bg-[var(--surface-card)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-[var(--radius-control)] bg-[var(--brand-soft)] text-[var(--brand-text)] shrink-0">
                <ListOrdered className="h-5 w-5 shrink-0" />
              </div>
              <div className="min-w-0">
                <DialogTitle>
                  Editor de Paradas
                </DialogTitle>
                <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5 truncate">
                  Orden de paradas para: <span className="font-semibold text-[var(--text-primary)]">{nombreRutaDisplay}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <Badge variant="outline" className="text-[length:var(--fs-badge)] border-[var(--brand-border)] text-[var(--brand-text)] bg-[var(--brand-soft)] font-semibold px-2.5 py-1">
                {paradas.length} paradas configuradas
              </Badge>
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

          <div className="flex-1 overflow-y-auto p-[var(--modal-pad)] space-y-4 bg-[var(--surface-card)]">
            {/* Formulario de agregar parada en posición específica */}
            <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-[var(--radius-card)] space-y-2">
              <div className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 text-[var(--brand)]" />
                <span>Agregar parada en posición específica</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-8">
                  <BuscadorSelect
                    opciones={opcionesPuntosVentaDisponibles}
                    value={puntoSeleccionado}
                    onChange={setPuntoSeleccionado}
                    placeholder="Buscar cliente para agregar..."
                  />
                </div>
                <div className="md:col-span-2 flex items-center gap-1">
                  <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] font-medium">Pos:</span>
                  <select
                    value={posicionInsertar}
                    onChange={(e) => setPosicionInsertar(Number(e.target.value))}
                    className="h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 text-[length:var(--fs-control)] text-[var(--text-primary)] font-semibold"
                  >
                    {Array.from({ length: paradas.length + 1 }, (_, i) => i + 1).map((pos) => (
                      <option key={pos} value={pos}>
                        #{pos}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={agregarParadaEnPosicion}
                    className="w-full h-[var(--control-height)] bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] text-[length:var(--fs-control)] font-semibold rounded-[var(--radius-control)]"
                  >
                    Insertar
                  </Button>
                </div>
              </div>
            </div>

            {/* Lista ordenada de paradas 1..N */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[length:var(--fs-label)] font-semibold text-[var(--text-secondary)] px-1">
                <span>Orden y Cliente</span>
                <span>Acciones / Estado</span>
              </div>

              {paradas.length === 0 ? (
                <div className="py-8 text-center text-[length:var(--fs-helper)] text-[var(--text-muted)] border border-dashed border-[var(--border-default)] rounded-[var(--radius-card)]">
                  No hay paradas asignadas a esta ruta. Agrega un punto arriba.
                </div>
              ) : (
                paradas.map((parada, index) => {
                  const esEjecutada = parada.esEjecutada;

                  return (
                    <div
                      key={`${parada.IdPuntoVenta}-${index}`}
                      className={`flex items-center justify-between p-2.5 rounded border transition-all ${
                        esEjecutada
                          ? "bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {/* Indicador de orden 1..N */}
                        <div
                          className={`w-7 h-7 rounded flex items-center justify-center font-bold text-xs ${
                            esEjecutada
                              ? "bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          #{parada.OrdenVisita}
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                              {parada.NombreCliente}
                            </span>
                            {parada.NombrePuntoVenta && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                • {parada.NombrePuntoVenta}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            <MapPin className="h-3 w-3 text-slate-400 dark:text-slate-500 shrink-0" />
                            <span className="truncate">{parada.Direccion || "Sin dirección exacta"}</span>
                          </div>

                          {/* Configuración de Frecuencia y Pedido Programado Habitual */}
                          <div className="flex flex-wrap items-center gap-2 pt-1 mt-1 border-t border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">Frecuencia:</span>
                              <select
                                value={parada.frecuencia || "DIARIO"}
                                onChange={(e) => actualizarFrecuencia(index, e.target.value)}
                                className="h-6 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-sky-500"
                              >
                                <option value="DIARIO">Diario</option>
                                <option value="CADA_2_DIAS">Cada 2 Días</option>
                                <option value="SEMANAL">Semanal</option>
                              </select>
                            </div>

                            <div className="flex items-center gap-1 flex-1 min-w-[220px]">
                              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase whitespace-nowrap">Productos:</span>
                              <input
                                type="text"
                                value={parada.productosHabituales || ""}
                                onChange={(e) => actualizarProductosHabituales(index, e.target.value)}
                                placeholder="Ej: Económico ECN-P20 (15 un.), EcoPack ECO-J06 (6 un.)"
                                className="h-6 text-[11px] px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 w-full focus:outline-none focus:border-sky-500"
                              />
                            </div>
                          </div>
                          {Array.isArray(parada.itemsProgramados) && parada.itemsProgramados.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {parada.itemsProgramados.map((it, idxIt) => (
                                <span
                                  key={`${parada.IdPuntoVenta}-ed-it-${idxIt}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[10px] text-slate-700 dark:text-slate-200"
                                >
                                  <strong className="font-mono text-[#157A9E] dark:text-[#38BDF8]">{it.Cantidad || it.cantidad}×</strong>
                                  <span>{it.Nombre || it.nombre}</span>
                                  {Number(it.PrecioUnitario || 0) > 0 && (
                                    <span className="font-mono text-slate-500 dark:text-slate-400">
                                      (Bs. {Number(it.PrecioUnitario).toFixed(2)})
                                    </span>
                                  )}
                                </span>
                              ))}
                              {Number(parada.totalEstimadoParada || 0) > 0 && (
                                <span className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300">
                                  · Est. Bs. {Number(parada.totalEstimadoParada).toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Estado y Controles */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {esEjecutada ? (
                          <div className="flex items-center gap-1.5">
                            <Badge className="bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-300 text-[10px] py-0.5 px-2 flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{parada.estado || "Ejecutada hoy"}</span>
                            </Badge>

                            {/* Botones Bloqueados con Candado */}
                            <div
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 text-[11px] font-medium"
                              title="Parada ya ejecutada hoy: prohibido eliminar o mover"
                            >
                              <Lock className="h-3.5 w-3.5 text-amber-600" />
                              <span className="text-[10px]">Bloqueada</span>
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Reordenar arriba / abajo */}
                            <div className="flex items-center border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                              <button
                                type="button"
                                disabled={index === 0}
                                onClick={() => moverParada(index, -1)}
                                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 disabled:opacity-30 disabled:cursor-not-allowed"
                                title="Mover arriba"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={index === paradas.length - 1}
                                onClick={() => moverParada(index, 1)}
                                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 disabled:opacity-30 disabled:cursor-not-allowed"
                                title="Mover abajo"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {/* Mover a otra ruta / día */}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => abrirModalMover(parada)}
                              className="h-7 px-2 text-[11px] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1 rounded"
                              title="Mover cliente a otra ruta"
                            >
                              <ArrowRightLeft className="h-3 w-3 text-slate-500 dark:text-slate-400" />
                              <span>Mover</span>
                            </Button>

                            {/* Eliminar parada */}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => eliminarParada(index)}
                              className="h-7 w-7 p-0 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/70 rounded"
                              title="Eliminar parada"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="shrink-0 border-t border-[var(--border-default)] bg-[var(--surface-subtle)] px-[var(--modal-pad)] py-3 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRecalcularOrden}
              disabled={guardando}
              className="text-[length:var(--fs-control)] text-[var(--text-primary)] border-[var(--border-input)] gap-1.5"
              title="Compactar la secuencia de paradas sin huecos"
            >
              <ListOrdered className="h-3.5 w-3.5 text-[var(--brand)] shrink-0" />
              <span>Reordenar Secuencia</span>
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="text-[length:var(--fs-control)]"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={guardarCambios}
                disabled={guardando}
                className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] text-[length:var(--fs-control)] font-semibold gap-1.5"
              >
                <Save className="h-3.5 w-3.5 shrink-0" />
                <span>{guardando ? "Guardando..." : "Guardar Itinerario"}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Secundario: Mover Parada a Otra Ruta */}
      <Dialog open={modalMoverAbierto} onOpenChange={setModalMoverAbierto}>
        <DialogContent size="sm">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-[var(--brand)]" />
              <span>Mover Comercio a Otra Ruta</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="p-2.5 bg-[var(--surface-subtle)] rounded-[var(--radius-card)] border border-[var(--border-default)] space-y-1">
              <div className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">{paradaParaMover?.NombreCliente}</div>
              <div className="text-[length:var(--fs-helper)] text-[var(--text-secondary)]">{paradaParaMover?.Direccion}</div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block">Ruta Destino:</label>
              <BuscadorSelect
                opciones={opcionesRutasSelect}
                value={rutaDestinoId}
                onChange={setRutaDestinoId}
                placeholder="Seleccionar ruta destino..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={trasladando}
              onClick={() => setModalMoverAbierto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={trasladando || !rutaDestinoId}
              onClick={confirmarMoverParada}
              className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)]"
            >
              {trasladando ? "Trasladando..." : "Confirmar Traslado"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
