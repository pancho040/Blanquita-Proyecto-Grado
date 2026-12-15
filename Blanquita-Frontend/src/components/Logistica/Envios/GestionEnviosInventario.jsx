import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  PageHeader,
  BranchFilter,
  FiltroEstadoPills,
  StatusBadge,
  ConfirmDialog,
  SelectField,
  SkeletonRow,
  PaginacionTabla,
} from "@/components/common";
import { usePaginacion } from "@/hooks/usePaginacion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  PlusCircle,
  FileText,
  Send,
  PackageCheck,
  RefreshCw,
  Eye,
  AlertTriangle,
  Search,
  Minus,
  Plus,
  RotateCcw,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  ListarEnvios,
  CrearEnvio,
  DespacharEnvio,
  RecepcionarEnvio,
  AnularEnvio
} from "@/services/Logistica/EnvioService";

export default function GestionEnviosInventario({ usuario = null }) {
  const { sucursal, setSucursal, sucursalesPermitidas, esMultisede, cargando: cargandoAlcance } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [envios, setEnvios] = useState([]);
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [cargando, setCargando] = useState(true);

  const enviosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (envios || []).filter((env) => {
      if (q) {
        const matchGuia = String(env.numero_guia || "").toLowerCase().includes(q);
        const matchDest = String(env.destino_nombre || "").toLowerCase().includes(q);
        const matchOrig = String(env.origen_nombre || "").toLowerCase().includes(q);
        const matchChofer = String(env.chofer_nombre || "").toLowerCase().includes(q);
        const matchReceptor = String(env.receptor_esperado_nombre || env.aprobado_por_nombre || "").toLowerCase().includes(q);
        if (!matchGuia && !matchDest && !matchOrig && !matchChofer && !matchReceptor) return false;
      }
      const fechaEnv = String(env.fecha_creacion || env.created_at || env.fecha_despacho || "").slice(0, 10);
      if (fechaDesde && fechaEnv && fechaEnv < fechaDesde) return false;
      if (fechaHasta && fechaEnv && fechaEnv > fechaHasta) return false;
      return true;
    });
  }, [envios, busqueda, fechaDesde, fechaHasta]);

  const paginacion = usePaginacion(enviosFiltrados, 10);

  // Modal Crear
  const [modalCrearAbierto, setModalCrearAbierto] = useState(false);
  const [formCrear, setFormCrear] = useState({
    numero_guia: "",
    origen_tipo: "PLANTA",
    origen_id: 1,
    destino_tipo: "SUCURSAL",
    destino_id: 2,
    chofer_nombre: "",
    camion_placa: "",
    receptor_esperado_nombre: "",
    observaciones: "",
    presentacion_id: 1,
    cantidad_enviada: 100,
    precio_salida_unitario: "",
  });
  const [guardandoCrear, setGuardandoCrear] = useState(false);

  // Modal Recepcionar
  const [envioRecepcionar, setEnvioRecepcionar] = useState(null);
  const [cantidadesRecibidas, setCantidadesRecibidas] = useState({});
  const [motivosMermas, setMotivosMermas] = useState({});
  const [obsRecepcion, setObsRecepcion] = useState("");
  const [guardandoRecep, setGuardandoRecep] = useState(false);

  // Modal Ver Detalle
  const [envioDetalle, setEnvioDetalle] = useState(null);

  // ConfirmDialogs (Despachar / Anular)
  const [confirmDespacho, setConfirmDespacho] = useState(null);
  const [procesandoDespacho, setProcesandoDespacho] = useState(false);
  const [confirmAnular, setConfirmAnular] = useState(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState("");
  const [procesandoAnular, setProcesandoAnular] = useState(false);

  const cargarEnvios = useCallback(async () => {
    setCargando(true);
    try {
      const estadoParam = filtroEstado === "TODOS" ? null : filtroEstado;
      const sid = sucursal === "todas" ? null : sucursal;
      const data = await ListarEnvios(estadoParam, sid, {
        busqueda: busqueda.trim() || "",
        fechaDesde: fechaDesde || "",
        fechaHasta: fechaHasta || "",
      });
      setEnvios(data || []);
    } catch (err) {
      toast.error(err.message || "No se pudo cargar la lista de envíos. Intenta nuevamente.");
    } finally {
      setCargando(false);
    }
  }, [filtroEstado, sucursal, busqueda, fechaDesde, fechaHasta]);

  useEffect(() => {
    if (!cargandoAlcance) {
      cargarEnvios();
    }
  }, [filtroEstado, sucursal, cargandoAlcance, cargarEnvios]);

  const handleCrear = async (e) => {
    e.preventDefault();
    if (!formCrear.numero_guia) {
      toast.error("El número de guía es obligatorio.");
      return;
    }
    setGuardandoCrear(true);
    try {
      const precioSalidaUnit = Number(formCrear.precio_salida_unitario || 0);
      const cantNum = Math.max(1, Number(formCrear.cantidad_enviada) || 1);
      await CrearEnvio({
        numero_guia: formCrear.numero_guia,
        origen_tipo: formCrear.origen_tipo,
        origen_id: Number(formCrear.origen_id),
        destino_tipo: formCrear.destino_tipo,
        destino_id: Number(formCrear.destino_id),
        chofer_nombre: formCrear.chofer_nombre,
        camion_placa: formCrear.camion_placa,
        receptor_esperado_nombre: formCrear.receptor_esperado_nombre.trim() || null,
        precio_salida_total: Number((precioSalidaUnit * cantNum).toFixed(2)),
        observaciones: formCrear.observaciones,
        detalles: [
          {
            presentacion_id: Number(formCrear.presentacion_id),
            cantidad_enviada: cantNum,
            precio_salida_unitario: precioSalidaUnit,
          }
        ]
      });
      toast.success("Envío a sucursal registrado exitosamente en estado PENDIENTE.");
      setModalCrearAbierto(false);
      cargarEnvios();
    } catch (err) {
      toast.error(err.message || "No se pudo registrar el envío. Intenta nuevamente.");
    } finally {
      setGuardandoCrear(false);
    }
  };

  const handleDespachar = (id, numeroGuia) => {
    setConfirmDespacho({ id, numeroGuia });
  };

  const ejecutarDespacho = async () => {
    if (!confirmDespacho) return;
    setProcesandoDespacho(true);
    try {
      await DespacharEnvio(confirmDespacho.id);
      toast.success(`Envío ${confirmDespacho.numeroGuia} despachado exitosamente (en tránsito).`);
      setConfirmDespacho(null);
      cargarEnvios();
    } catch (err) {
      toast.error(err.message || "Error al despachar el envío.");
    } finally {
      setProcesandoDespacho(false);
    }
  };

  const abrirRecepcionar = (env) => {
    setEnvioRecepcionar(env);
    const iniciales = {};
    const motivos = {};
    env.detalles.forEach((d) => {
      iniciales[d.presentacion_id] = d.cantidad_enviada;
      motivos[d.presentacion_id] = "";
    });
    setCantidadesRecibidas(iniciales);
    setMotivosMermas(motivos);
    setObsRecepcion("");
  };

  const handleConfirmarRecepcion = async (e) => {
    e.preventDefault();
    setGuardandoRecep(true);
    try {
      const items = envioRecepcionar.detalles.map((d) => {
        const pid = d.presentacion_id;
        const cantRecibida = Number(cantidadesRecibidas[pid]);
        return {
          presentacion_id: pid,
          cantidad_recibida: cantRecibida,
          motivo_merma: cantRecibida < Number(d.cantidad_enviada) ? (motivosMermas[pid] || "Merma/Faltante en recepción") : null
        };
      });

      await RecepcionarEnvio(envioRecepcionar.id, {
        items,
        observaciones: obsRecepcion
      });

      toast.success("Envío recepcionado exitosamente en almacén de sucursal.");
      setEnvioRecepcionar(null);
      cargarEnvios();
    } catch (err) {
      toast.error(err.message || "Error al recepcionar el envío.");
    } finally {
      setGuardandoRecep(false);
    }
  };

  const handleAnular = (id, numeroGuia) => {
    setMotivoAnulacion("");
    setConfirmAnular({ id, numeroGuia });
  };

  const ejecutarAnulacion = async () => {
    if (!confirmAnular) return;
    const motivo = motivoAnulacion.trim();
    if (!motivo) {
      toast.error("Debe ingresar el motivo de anulación.");
      return;
    }

    setProcesandoAnular(true);
    try {
      await AnularEnvio(confirmAnular.id, motivo);
      toast.success(`Envío ${confirmAnular.numeroGuia} anulado y stock restituido.`);
      setConfirmAnular(null);
      setMotivoAnulacion("");
      cargarEnvios();
    } catch (err) {
      toast.error(err.message || "Error al anular el envío.");
    } finally {
      setProcesandoAnular(false);
    }
  };

  const renderBadgeEstado = (estado) => {
    return <StatusBadge estado={estado} />;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <PageHeader
        title="Envíos a Sucursales"
        subtitle="Transferencias desde Planta Sucre hacia sucursales del sistema (Potosí, Tarija, etc.) con precio de salida y recepción verificada."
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
        <button
          type="button"
          onClick={() => setModalCrearAbierto(true)}
          className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-semibold rounded transition-colors duration-150 cursor-pointer"
        >
          <PlusCircle size={15} />
          Nueva Guía de Remisión
        </button>
        <button
          type="button"
          onClick={cargarEnvios}
          className="p-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded transition-colors duration-150 cursor-pointer"
          title="Refrescar envíos"
          aria-label="Refrescar envíos"
        >
          <RefreshCw size={15} className={cargando ? "animate-spin" : ""} />
        </button>
      </PageHeader>

      {/* Filtros de Estado + Búsqueda y Fechas */}
      <div className="space-y-2.5">
        <FiltroEstadoPills
          opciones={[
            { id: "TODOS", label: "Todos los Estados", count: envios.length },
            { id: "PENDIENTE", label: "Pendiente", count: envios.filter(e => e.estado === "PENDIENTE").length },
            { id: "EN_TRANSITO", label: "En Tránsito", count: envios.filter(e => e.estado === "EN_TRANSITO").length },
            { id: "RECEPCIONADO", label: "Recepcionado", count: envios.filter(e => e.estado === "RECEPCIONADO").length },
            { id: "ANULADO", label: "Anulado", count: envios.filter(e => e.estado === "ANULADO").length },
          ]}
          valorSeleccionado={filtroEstado}
          alSeleccionar={setFiltroEstado}
        />

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por N° guía, sucursal destino, chofer o receptor..."
              className="w-full h-8 pl-8 pr-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Desde:</span>
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="h-8 px-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Hasta:</span>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="h-8 px-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded"
            />
          </div>
          {(busqueda || fechaDesde || fechaHasta) && (
            <button
              type="button"
              onClick={() => {
                setBusqueda("");
                setFechaDesde("");
                setFechaHasta("");
              }}
              className="h-8 px-2.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded inline-flex items-center gap-1 cursor-pointer"
              title="Limpiar filtros"
            >
              <RotateCcw size={13} />
              <span>Limpiar</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabla de Envíos */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2">N° Guía</th>
                <th className="px-3 py-2">Origen</th>
                <th className="px-3 py-2">Sucursal Destino</th>
                <th className="px-3 py-2">Receptor / Aprobado por</th>
                <th className="px-3 py-2 text-right">Precio Salida</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
              {cargando ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <SkeletonRow key={idx} cols={7} rowIdx={idx} />
                ))
              ) : enviosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-600 dark:text-slate-400">
                    No se encontraron envíos a sucursales con los filtros actuales.
                  </td>
                </tr>
              ) : (
                paginacion.itemsPaginados.map((env) => (
                  <tr key={env.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150">
                    <td className="px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-slate-100">{env.numero_guia}</td>
                    <td className="px-3 py-2 text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{env.origen_nombre || `${env.origen_tipo} #${env.origen_id}`}</span>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{env.destino_nombre || `${env.destino_tipo} #${env.destino_id}`}</span>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {env.chofer_nombre ? `${env.chofer_nombre} (${env.camion_placa || "S/P"})` : "Sin chofer"}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                      <div>
                        <span className="text-[10px] text-slate-400">Esp.: </span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">{env.receptor_esperado_nombre || "Encargado de Sede"}</span>
                      </div>
                      {(env.aprobado_por_nombre || env.recibido_por_nombre) && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                          <UserCheck size={11} />
                          <span>Recibió: {env.aprobado_por_nombre || env.recibido_por_nombre}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {Number(env.precio_salida_total || 0) > 0
                        ? `Bs. ${Number(env.precio_salida_total).toFixed(2)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs text-center">{renderBadgeEstado(env.estado)}</td>
                    <td className="px-3 py-2 text-xs text-right space-x-1 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEnvioDetalle(env)}
                        className="px-2.5 py-1 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded text-xs font-medium transition-colors duration-150 cursor-pointer"
                        title="Ver detalle"
                      >
                        <Eye size={12} className="inline mr-1" />
                        Ver
                      </button>

                      {env.estado === "PENDIENTE" && (
                        <button
                          type="button"
                          onClick={() => handleDespachar(env.id, env.numero_guia)}
                          className="px-2.5 py-1 text-white bg-[#1C96C5] hover:bg-[#157A9E] rounded text-xs font-semibold transition-colors duration-150 cursor-pointer"
                        >
                          <Send size={12} className="inline mr-1" />
                          Despachar
                        </button>
                      )}

                      {env.estado === "EN_TRANSITO" && (
                        <button
                          type="button"
                          onClick={() => abrirRecepcionar(env)}
                          className="px-2.5 py-1 text-white bg-emerald-600 hover:bg-emerald-700 rounded text-xs font-semibold transition-colors duration-150 cursor-pointer"
                        >
                          <PackageCheck size={12} className="inline mr-1" />
                          Recepcionar
                        </button>
                      )}

                      {env.estado !== "RECEPCIONADO" && env.estado !== "ANULADO" && (
                        <button
                          type="button"
                          onClick={() => handleAnular(env.id, env.numero_guia)}
                          className="px-2.5 py-1 text-rose-700 dark:text-rose-300 hover:text-rose-900 dark:hover:text-rose-200 bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded text-xs font-medium transition-colors duration-150 cursor-pointer"
                        >
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginacionTabla {...paginacion} />
      </div>

      {/* MODAL CREAR ENVÍO */}
      <Dialog open={modalCrearAbierto} onOpenChange={(open) => !guardandoCrear && setModalCrearAbierto(open)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText size={18} className="text-[#1C96C5] dark:text-[#38BDF8]" />
              Nueva Guía de Remisión de Inventario
            </DialogTitle>
            <DialogDescription>
              Crea el traslado en estado PENDIENTE. Al despacharlo se descontará el stock en origen.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCrear} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">N° de Guía de Remisión:</label>
              <input
                type="text"
                placeholder="Ej. GUIA-2026-001"
                required
                value={formCrear.numero_guia}
                onChange={(e) => setFormCrear({ ...formCrear, numero_guia: e.target.value })}
                className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                etiqueta="Origen (Planta / Sucursal)"
                value={`${formCrear.origen_tipo}_${formCrear.origen_id}`}
                onValueChange={(val) => {
                  const [tipo, id] = val.split("_");
                  setFormCrear({ ...formCrear, origen_tipo: tipo, origen_id: Number(id) });
                }}
                opciones={[
                  { value: "PLANTA_1", label: "Planta Sucre" },
                  { value: "SUCURSAL_1", label: "Sucursal Sucre" },
                  { value: "SUCURSAL_2", label: "Sucursal Potosí" },
                  { value: "SUCURSAL_3", label: "Sucursal Tarija" },
                ]}
              />
              <SelectField
                etiqueta="Sucursal Destino"
                value={`${formCrear.destino_tipo}_${formCrear.destino_id}`}
                onValueChange={(val) => {
                  const [tipo, id] = val.split("_");
                  setFormCrear({ ...formCrear, destino_tipo: tipo, destino_id: Number(id) });
                }}
                opciones={[
                  { value: "SUCURSAL_2", label: "Sucursal Potosí" },
                  { value: "SUCURSAL_3", label: "Sucursal Tarija" },
                  { value: "SUCURSAL_1", label: "Sucursal Sucre" },
                  { value: "PLANTA_1", label: "Planta Sucre" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Chofer / Transporte:</label>
                <input
                  type="text"
                  placeholder="Ej. Juan Pérez"
                  value={formCrear.chofer_nombre}
                  onChange={(e) => setFormCrear({ ...formCrear, chofer_nombre: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Placa Camión:</label>
                <input
                  type="text"
                  placeholder="Ej. 3456-XYZ"
                  value={formCrear.camion_placa}
                  onChange={(e) => setFormCrear({ ...formCrear, camion_placa: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] font-mono uppercase"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Receptor Esperado en Sede:</label>
                <input
                  type="text"
                  placeholder="Ej. Encargado Almacén Potosí"
                  value={formCrear.receptor_esperado_nombre}
                  onChange={(e) => setFormCrear({ ...formCrear, receptor_esperado_nombre: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Presentación (ID):</label>
                <input
                  type="number"
                  min="1"
                  placeholder="ID presentación (ej. 1)"
                  required
                  value={formCrear.presentacion_id}
                  onChange={(e) => setFormCrear({ ...formCrear, presentacion_id: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Cantidad de Bultos:</label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setFormCrear((p) => ({
                        ...p,
                        cantidad_enviada: Math.max(1, Number(p.cantidad_enviada || 1) - 1),
                      }))
                    }
                    className="h-9 w-9 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 cursor-pointer shrink-0"
                    title="Disminuir cantidad"
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    type="number"
                    min="1"
                    placeholder="Ej. 100"
                    required
                    value={formCrear.cantidad_enviada}
                    onChange={(e) => setFormCrear({ ...formCrear, cantidad_enviada: e.target.value })}
                    className="w-full h-9 px-2 text-center text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setFormCrear((p) => ({
                        ...p,
                        cantidad_enviada: Number(p.cantidad_enviada || 0) + 1,
                      }))
                    }
                    className="h-9 w-9 inline-flex items-center justify-center rounded border bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 cursor-pointer shrink-0"
                    title="Aumentar cantidad"
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Precio Salida Unit. (Bs):</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Ej. 15.00"
                  value={formCrear.precio_salida_unitario}
                  onChange={(e) => setFormCrear({ ...formCrear, precio_salida_unitario: e.target.value })}
                  className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Observaciones:</label>
              <textarea
                rows="2"
                placeholder="Notas adicionales..."
                value={formCrear.observaciones}
                onChange={(e) => setFormCrear({ ...formCrear, observaciones: e.target.value })}
                className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
              />
            </div>

            <DialogFooter className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalCrearAbierto(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors duration-150 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoCrear}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1C96C5] hover:bg-[#157A9E] rounded transition-colors duration-150 cursor-pointer disabled:opacity-50"
              >
                {guardandoCrear ? "Registrando..." : "Guardar Envío"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL RECEPCIONAR CON MERMAS */}
      <Dialog open={Boolean(envioRecepcionar)} onOpenChange={(open) => !open && !guardandoRecep && setEnvioRecepcionar(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          {envioRecepcionar && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <PackageCheck size={18} className="text-emerald-600 dark:text-emerald-400" />
                  Recepción de Mercadería (Guía {envioRecepcionar.numero_guia})
                </DialogTitle>
                <DialogDescription>
                  Verifique las cantidades físicas recibidas. Si hay faltantes, ingrese el motivo de merma en tránsito.
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleConfirmarRecepcion} className="space-y-3">
                <div className="space-y-2.5">
                  {envioRecepcionar.detalles.map((d) => {
                    const pid = d.presentacion_id;
                    const enviada = Number(d.cantidad_enviada);
                    const recibida = Number(cantidadesRecibidas[pid] || 0);
                    const merma = enviada - recibida;

                    return (
                      <div key={pid} className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded space-y-2">
                        <div className="flex justify-between items-center text-xs gap-2">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {d.nombre_producto} ({d.codigo_presentacion} - {d.tipo_contenedor})
                          </span>
                          <span className="text-slate-600 dark:text-slate-400 font-mono shrink-0">Enviado: {enviada}</span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-0.5">Recibido:</label>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setCantidadesRecibidas((prev) => ({
                                    ...prev,
                                    [pid]: Math.max(0, Number(prev[pid] ?? enviada) - 1),
                                  }))
                                }
                                className="h-8 w-8 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 cursor-pointer shrink-0"
                                title="Disminuir recibido"
                              >
                                <Minus size={13} />
                              </button>
                              <input
                                type="number"
                                min="0"
                                max={enviada}
                                required
                                value={cantidadesRecibidas[pid] ?? enviada}
                                onChange={(e) =>
                                  setCantidadesRecibidas({ ...cantidadesRecibidas, [pid]: e.target.value })
                                }
                                className="w-full h-8 px-2 text-center text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded font-mono font-bold focus:outline-none focus:border-[#1C96C5]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setCantidadesRecibidas((prev) => ({
                                    ...prev,
                                    [pid]: Math.min(enviada, Number(prev[pid] ?? enviada) + 1),
                                  }))
                                }
                                className="h-8 w-8 inline-flex items-center justify-center rounded border bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 cursor-pointer shrink-0"
                                title="Aumentar recibido"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-0.5">Diferencia (Merma):</label>
                            <input
                              type="text"
                              readOnly
                              value={merma > 0 ? `${merma} bultos` : "0"}
                              className={`w-full h-8 px-2.5 text-xs border rounded font-mono font-bold ${
                                merma > 0
                                  ? "bg-rose-50 dark:bg-rose-950/70 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
                              }`}
                            />
                          </div>
                        </div>

                        {merma > 0 && (
                          <div>
                            <label className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 block mb-0.5">
                              Motivo del Faltante / Merma:
                            </label>
                            <input
                              type="text"
                              required
                              placeholder="Ej. Bulto roto en viaje, faltante físico..."
                              value={motivosMermas[pid] || ""}
                              onChange={(e) => setMotivosMermas({ ...motivosMermas, [pid]: e.target.value })}
                              className="w-full h-8 px-2.5 text-xs text-slate-900 dark:text-slate-100 border border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/70 rounded focus:outline-none focus:border-rose-500"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Notas de Recepción:</label>
                  <textarea
                    rows="2"
                    placeholder="Observaciones de almacén..."
                    value={obsRecepcion}
                    onChange={(e) => setObsRecepcion(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5]"
                  />
                </div>

                <DialogFooter className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setEnvioRecepcionar(null)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors duration-150 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={guardandoRecep}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors duration-150 cursor-pointer disabled:opacity-50"
                  >
                    {guardandoRecep ? "Recepcionando..." : "Confirmar Recepción"}
                  </button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL VER DETALLE */}
      <Dialog open={Boolean(envioDetalle)} onOpenChange={(open) => !open && setEnvioDetalle(null)}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          {envioDetalle && (
            <>
              <DialogHeader>
                <div className="flex justify-between items-start gap-3 pr-6">
                  <div>
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Detalle de Remisión</span>
                    <DialogTitle className="font-mono mt-0.5">{envioDetalle.numero_guia}</DialogTitle>
                  </div>
                  <div>{renderBadgeEstado(envioDetalle.estado)}</div>
                </div>
              </DialogHeader>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Origen:</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{envioDetalle.origen_nombre}</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Destino:</span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{envioDetalle.destino_nombre}</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Chofer / Placa:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{envioDetalle.chofer_nombre || "-"} ({envioDetalle.camion_placa || "-"})</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Receptor Esperado:</span>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{envioDetalle.receptor_esperado_nombre || "Encargado de Sede"}</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Aprobado / Recibido por:</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {envioDetalle.aprobado_por_nombre || envioDetalle.recibido_por_nombre || "Pendiente de recepción"}
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Precio de Salida Total:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {Number(envioDetalle.precio_salida_total || 0) > 0
                      ? `Bs. ${Number(envioDetalle.precio_salida_total).toFixed(2)}`
                      : "—"}
                  </span>
                </div>
              </div>

              {/* Lista de Ítems */}
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block mb-1.5">Ítems Enviados:</span>
                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden text-xs">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">Código</th>
                          <th className="px-3 py-2">Producto</th>
                          <th className="px-3 py-2 text-right">Precio Salida</th>
                          <th className="px-3 py-2 text-right">Enviado</th>
                          <th className="px-3 py-2 text-right">Recibido</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {envioDetalle.detalles.map((d) => (
                          <tr key={d.id}>
                            <td className="px-3 py-2 text-xs font-mono font-medium text-slate-800 dark:text-slate-200">{d.codigo_presentacion}</td>
                            <td className="px-3 py-2 text-xs">{d.nombre_producto} ({d.tipo_contenedor})</td>
                            <td className="px-3 py-2 text-xs text-right font-mono text-slate-700 dark:text-slate-300">
                              {Number(d.precio_salida_unitario || 0) > 0 ? `Bs. ${Number(d.precio_salida_unitario).toFixed(2)}` : "—"}
                            </td>
                            <td className="px-3 py-2 text-xs text-right font-mono font-bold text-slate-900 dark:text-slate-100">{Number(d.cantidad_enviada).toFixed(0)}</td>
                            <td className="px-3 py-2 text-xs text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">{Number(d.cantidad_recibida).toFixed(0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Mermas si existen */}
              {envioDetalle.mermas && envioDetalle.mermas.length > 0 && (
                <div>
                  <span className="text-xs font-bold text-rose-800 dark:text-rose-300 mb-1 flex items-center gap-1">
                    <AlertTriangle size={14} /> Mermas y Faltantes Registrados:
                  </span>
                  <div className="bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 rounded p-2.5 text-xs space-y-1">
                    {envioDetalle.mermas.map((m) => (
                      <div key={m.id} className="flex justify-between items-center text-rose-950 dark:text-rose-200">
                        <span>{m.codigo_presentacion} - Motivo: {m.motivo}</span>
                        <span className="font-bold font-mono">{Number(m.cantidad_merma).toFixed(0)} bultos</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <DialogFooter className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEnvioDetalle(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors duration-150 cursor-pointer"
                >
                  Cerrar
                </button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* CONFIRM DIALOG: DESPACHAR */}
      <ConfirmDialog
        abierto={Boolean(confirmDespacho)}
        onCerrar={() => setConfirmDespacho(null)}
        onConfirmar={ejecutarDespacho}
        variante="brand"
        cargando={procesandoDespacho}
        titulo={`Despachar Guía ${confirmDespacho?.numeroGuia || ""}`}
        mensaje="¿Confirma el despacho del camión? Se descontará atómicamente el stock del origen y la guía pasará a estado EN TRÁNSITO."
        textoConfirmar="Confirmar Despacho"
      />

      {/* CONFIRM DIALOG: ANULAR */}
      <ConfirmDialog
        abierto={Boolean(confirmAnular)}
        onCerrar={() => {
          setConfirmAnular(null);
          setMotivoAnulacion("");
        }}
        onConfirmar={ejecutarAnulacion}
        variante="danger"
        cargando={procesandoAnular}
        titulo={`Anular Guía ${confirmAnular?.numeroGuia || ""}`}
        mensaje="La guía será anulada y el stock reservado o descontado será restituido."
        textoConfirmar="Anular Guía"
      >
        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
            Motivo de anulación <span className="text-red-600 dark:text-red-400">*</span>
          </label>
          <input
            type="text"
            value={motivoAnulacion}
            onChange={(e) => setMotivoAnulacion(e.target.value)}
            placeholder="Ej. Error en guía, pedido cancelado..."
            className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
