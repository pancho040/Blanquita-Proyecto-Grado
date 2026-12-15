import { useState, useEffect, useMemo, useCallback } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  ObtenerClientes,
  SugerirRutasPorUbicacion,
  AprobarClienteYAsignarRuta,
} from "@/services/Logistica/ClienteService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import StatusBadge from "@/components/common/StatusBadge";
import { toast } from "sonner";
import { 
  Plus, 
  Search, 
  Store, 
  Edit2, 
  Loader2, 
  Users, 
  RotateCcw,
  CheckCircle,
  Clock,
  Building2,
  Phone,
  AlertCircle,
  ShieldAlert,
  Route,
  UserCheck,
  X,
} from "lucide-react";
import ModalCliente from "./ModalCliente";
import DetalleClienteModal from "./DetalleClienteModal";
import KpiCard from "@/components/common/KpiCard";
import { usePaginacion } from "@/hooks/usePaginacion";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import { SkeletonTable } from "@/components/common/LoadingStates";
import { useDebounceSearch } from "@/hooks/useDebounceSearch";
import { cache } from "@/lib/cacheService";

export default function TablaClientes({ usuario = null }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede,
    cargando: cargandoAlcance,
    listoParaConsultar,
    errorAlcance,
    reintentar
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [clientes, setClientes] = useState([]);
  const [loading, setLoading] = useState(true);

  // Hook de búsqueda con debounce de 250 ms y AbortController
  const {
    termino: busqueda,
    setTermino: setBusqueda,
    debouncedTermino: debouncedBusqueda,
    limpiar: limpiarBusqueda,
  } = useDebounceSearch(null, 250);
  
  // Filtros avanzados
  const [filtroMora, setFiltroMora] = useState("TODOS");
  const [filtroAprobacion, setFiltroAprobacion] = useState("TODOS");
  const [orden, setOrden] = useState("NOMBRE_ASC");

  // Modales con renderizado bajo demanda (Lazy Rendering)
  const [modalNuevoAbierto, setModalNuevoAbierto] = useState(false);
  const [clienteEditar, setClienteEditar] = useState(null);
  const [clienteDetalleId, setClienteDetalleId] = useState(null);

  // Modal de aprobación rápida y asignación a ruta
  const [clienteAprobar, setClienteAprobar] = useState(null);
  const [rutasSugeridasAprob, setRutasSugeridasAprob] = useState([]);
  const [zonaDetectadaAprob, setZonaDetectadaAprob] = useState("");
  const [idRutaSeleccionadaAprob, setIdRutaSeleccionadaAprob] = useState("");
  const [obsAprobacion, setObsAprobacion] = useState("");
  const [cargandoRutasAprob, setCargandoRutasAprob] = useState(false);
  const [aprobandoCliente, setAprobandoCliente] = useState(false);

  const esPendienteAprobacion = (c) => {
    const est = String(c?.estado_aprobacion_web || c?.EstadoAprobacionWeb || "").toUpperCase();
    return est === "PENDIENTE" || est === "PENDIENTE_APROBACION";
  };

  const abrirModalAprobacion = async (cliente) => {
    setClienteAprobar(cliente);
    setObsAprobacion("");
    setIdRutaSeleccionadaAprob("");
    setZonaDetectadaAprob(cliente.nombre_zona_detectada || cliente.NombreZona || "");

    const rutasGuardadas = Array.isArray(cliente.rutas_sugeridas_json)
      ? cliente.rutas_sugeridas_json
      : [];
    setRutasSugeridasAprob(rutasGuardadas);
    if (rutasGuardadas.length > 0) {
      setIdRutaSeleccionadaAprob(String(rutasGuardadas[0].IdRutaDistribucion || rutasGuardadas[0].id || ""));
    }

    if (cliente.Latitud && cliente.Longitud) {
      try {
        setCargandoRutasAprob(true);
        const res = await SugerirRutasPorUbicacion(cliente.Latitud, cliente.Longitud, cliente.IdSucursal);
        const rutas = res?.rutas_sugeridas || res?.rutas || [];
        if (rutas.length > 0) {
          setRutasSugeridasAprob(rutas);
          setIdRutaSeleccionadaAprob(String(rutas[0].IdRutaDistribucion || rutas[0].id || ""));
        }
        if (res?.zona_detectada?.NombreZona || res?.zona?.NombreZona) {
          setZonaDetectadaAprob(res.zona_detectada?.NombreZona || res.zona?.NombreZona);
        }
      } catch {
        /* mantener rutas guardadas si existen */
      } finally {
        setCargandoRutasAprob(false);
      }
    }
  };

  const handleConfirmarAprobacion = async (idRutaOverride = null) => {
    if (!clienteAprobar) return;
    const rutaId = idRutaOverride ?? (idRutaSeleccionadaAprob ? Number(idRutaSeleccionadaAprob) : null);
    try {
      setAprobandoCliente(true);
      await AprobarClienteYAsignarRuta(clienteAprobar.IdCliente, rutaId, obsAprobacion);
      toast.success(
        rutaId
          ? `Cliente "${clienteAprobar.RazonSocial}" aprobado y asignado a la ruta.`
          : `Cliente "${clienteAprobar.RazonSocial}" aprobado correctamente.`
      );
      setClienteAprobar(null);
      cache.invalidateLogistica();
      cargarClientes(true);
    } catch (err) {
      toast.error(err.message || "No se pudo aprobar el cliente. Intenta nuevamente.");
    } finally {
      setAprobandoCliente(false);
    }
  };

  // Carga inicial y reactiva para no parpadear con soporte de caché
  const cargarClientes = useCallback(async (forzar = false) => {
    const sid = sucursal === "todas" ? null : sucursal;
    const cacheKey = `logistica:clientes:${sid || "todas"}`;
    try {
      if (!forzar) {
        const enCache = cache.get(cacheKey);
        if (enCache) {
          setClientes(enCache);
          setLoading(false);
          return;
        }
      }
      setLoading(true);
      const data = await ObtenerClientes("", null, sid);
      const lista = data || [];
      setClientes(lista);
      cache.set(cacheKey, lista, 300);
    } catch (err) {
      toast.error(err.message || "Error al cargar la lista de clientes");
    } finally {
      setLoading(false);
    }
  }, [sucursal]);

  useEffect(() => {
    if (listoParaConsultar) {
      cargarClientes();
    }
  }, [sucursal, listoParaConsultar, cargarClientes]);

  // Filtrado y ordenación instantáneos en memoria
  const clientesFiltrados = useMemo(() => {
    let result = [...clientes];

    // Búsqueda en texto con valor con debounce
    if (debouncedBusqueda.trim()) {
      const q = debouncedBusqueda.toLowerCase().trim();
      result = result.filter(c => 
        c.RazonSocial?.toLowerCase().includes(q) ||
        c.NombreComercial?.toLowerCase().includes(q) ||
        c.NitCi?.toLowerCase().includes(q) ||
        c.Telefono?.toLowerCase().includes(q)
      );
    }

    // Filtro Mora
    if (filtroMora === "AL_DIA") {
      result = result.filter(c => !c.BloqueadoPorMora);
    } else if (filtroMora === "CON_MORA") {
      result = result.filter(c => c.BloqueadoPorMora);
    }

    // Filtro Aprobación Web
    if (filtroAprobacion === "PENDIENTES") {
      result = result.filter(c => esPendienteAprobacion(c));
    } else if (filtroAprobacion === "APROBADOS") {
      result = result.filter(c => !esPendienteAprobacion(c));
    }

    // Ordenación
    if (orden === "NOMBRE_ASC") {
      result.sort((a, b) => (a.RazonSocial || "").localeCompare(b.RazonSocial || ""));
    } else if (orden === "TIENDAS_DESC") {
      result.sort((a, b) => (b.TotalPuntosVenta || 1) - (a.TotalPuntosVenta || 1));
    } else if (orden === "PENDIENTES_PRIMERO") {
      result.sort((a, b) => Number(esPendienteAprobacion(b)) - Number(esPendienteAprobacion(a)));
    }

    return result;
  }, [clientes, debouncedBusqueda, filtroMora, filtroAprobacion, orden]);

  // Paginación optimizada
  const paginacion = usePaginacion(clientesFiltrados, 10);

  const handleEditar = (cliente) => {
    setClienteEditar(cliente);
    setModalNuevoAbierto(true);
  };

  const handleCrearNuevo = () => {
    setClienteEditar(null);
    setModalNuevoAbierto(true);
  };

  return (
    <div className="space-y-4">
      {/* 1. Header con métricas y botón crear */}
      <PageHeader
        title="Clientes"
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
          onClick={handleCrearNuevo}
          className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-2 h-8 px-3 font-semibold rounded text-xs shadow-none"
        >
          <Plus className="h-4 w-4" />
          <span>Nuevo Cliente</span>
        </Button>
      </PageHeader>

      {/* 2. Tarjetas KPI Reutilizables de Clientes */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard
          titulo="Total Clientes"
          valor={clientes.length}
          icon={<Users className="h-4 w-4" />}
          variant="default"
          subtexto="Cartera registrada"
        />
        <KpiCard
          titulo="Cartera al Día"
          valor={clientes.filter(c => !c.BloqueadoPorMora).length}
          icon={<CheckCircle className="h-4 w-4" />}
          variant="emerald"
          subtexto="Sin bloqueo de mora"
        />
        <KpiCard
          titulo="Bloqueados (Mora > 30d)"
          valor={clientes.filter(c => c.BloqueadoPorMora).length}
          icon={<ShieldAlert className="h-4 w-4" />}
          variant="red"
          subtexto="Ventas restringidas"
        />
        <KpiCard
          titulo="Pendientes de Aprobación"
          valor={clientes.filter(c => esPendienteAprobacion(c)).length}
          icon={<Clock className="h-4 w-4" />}
          variant="sky"
          subtexto="Altas desde ruta móvil"
        />
      </div>

      {/* 3. Panel con Filtros y Tabla */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 w-full md:w-auto flex-1">
            {/* Buscador reactivo en memoria */}
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <Input
                placeholder="Buscar razón social, NIT..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="pl-8 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded"
              />
            </div>

            {/* Filtro Mora */}
            <div>
              <select
                value={filtroMora}
                onChange={(e) => setFiltroMora(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Estado Mora: Todos</option>
                <option value="AL_DIA">Cartera al día</option>
                <option value="CON_MORA">Bloqueados (Mora &gt; 30 días)</option>
              </select>
            </div>

            {/* Filtro Aprobación Web */}
            <div>
              <select
                value={filtroAprobacion}
                onChange={(e) => setFiltroAprobacion(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="TODOS">Aprobación: Todos</option>
                <option value="PENDIENTES">Pendientes de Aprobación Web</option>
                <option value="APROBADOS">Aprobados</option>
              </select>
            </div>

            {/* Ordenar por */}
            <div className="flex items-center gap-1.5">
              <select
                value={orden}
                onChange={(e) => setOrden(e.target.value)}
                className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="NOMBRE_ASC">Nombre (A-Z)</option>
                <option value="PENDIENTES_PRIMERO">Pendientes primero</option>
                <option value="TIENDAS_DESC">Más puntos de entrega</option>
              </select>

              {(filtroMora !== "TODOS" || filtroAprobacion !== "TODOS" || busqueda) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFiltroMora("TODOS");
                    setFiltroAprobacion("TODOS");
                    limpiarBusqueda();
                    setOrden("NOMBRE_ASC");
                  }}
                  className="h-8 px-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded"
                  title="Restablecer filtros"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
            Mostrando <strong className="text-slate-900 dark:text-slate-100 font-mono">{clientesFiltrados.length}</strong> de {clientes.length} clientes
          </div>
        </div>

        <div>
          {errorAlcance ? (
            <div className="p-8 text-center bg-red-50/50 dark:bg-red-950/30 rounded border border-red-200 dark:border-red-800 m-3">
              <AlertCircle className="mx-auto h-8 w-8 text-red-600 dark:text-red-400 mb-2" />
              <p className="text-sm font-semibold text-red-800 dark:text-red-200">No se pudo cargar tu sede</p>
              <p className="text-xs text-red-700 dark:text-red-300 mt-1 mb-3">Ocurrió un error al verificar tu alcance territorial de sucursales.</p>
              <Button type="button" onClick={reintentar} size="sm" variant="outline" className="gap-2">
                <RotateCcw className="h-3.5 w-3.5" />
                Reintentar
              </Button>
            </div>
          ) : loading ? (
            <div className="p-3">
              <SkeletonTable
                rows={6}
                cols={7}
                headers={[
                  "Razón Social & Letrero",
                  "NIT / CI",
                  "Teléfono / WhatsApp",
                  "Puntos Entrega",
                  "Dirección / Zona",
                  "Estado Cartera",
                  "Acciones",
                ]}
              />
            </div>
          ) : clientesFiltrados.length === 0 ? (
            <div className="text-center py-16 px-4">
              <Users className="mx-auto h-10 w-10 text-slate-400 dark:text-slate-500 mb-2" />
              <p className="text-slate-800 dark:text-slate-200 font-semibold text-sm">No se encontraron clientes</p>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-4">
                Puedes ajustar los criterios de búsqueda o registrar un nuevo cliente con el botón superior.
              </p>
              <Button type="button" onClick={handleCrearNuevo} size="sm" className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-2 h-8 text-xs rounded">
                <Plus className="h-4 w-4" />
                <span>Registrar Cliente</span>
              </Button>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Razón Social & Letrero</th>
                      <th className="px-3 py-2">NIT / CI</th>
                      <th className="px-3 py-2">Teléfono / WhatsApp</th>
                      <th className="px-3 py-2 text-center">Puntos Entrega</th>
                      <th className="px-3 py-2">Dirección / Zona</th>
                      <th className="px-3 py-2 text-center">Estado Cartera</th>
                      <th className="px-3 py-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginacion.itemsPaginados.map((c) => (
                      <tr key={c.IdCliente} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150">
                        <td className="px-3 py-2 text-xs">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{c.RazonSocial}</div>
                          {c.NombreComercial && (
                            <div className="text-[11px] text-[#157A9E] dark:text-[#38BDF8] font-medium mt-0.5">"{c.NombreComercial}"</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300">{c.NitCi}</td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                          {c.Telefono ? (
                            <a
                              href={`https://wa.me/591${c.Telefono.replace(/[^0-9]/g, "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                            >
                              <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              <span>{c.Telefono}</span>
                            </a>
                          ) : (
                            <span className="text-xs text-slate-600 dark:text-slate-400 italic">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setClienteDetalleId(c.IdCliente)}
                            className="h-7 text-xs text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 gap-1.5 font-medium rounded"
                            title="Ver sucursales y ficha técnica"
                          >
                            <Store className="h-3.5 w-3.5" />
                            <span>{c.TotalPuntosVenta || 1} tiendas</span>
                          </Button>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300 max-w-[210px]">
                          <div className="truncate">{c.Direccion || "Sin dirección registrada"}</div>
                          {(c.nombre_zona_detectada || c.NombreZona) && (
                            <div className="text-[11px] text-[#157A9E] dark:text-[#38BDF8] truncate">
                              {c.nombre_zona_detectada || c.NombreZona}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          <div className="flex flex-col items-center gap-1">
                            {c.BloqueadoPorMora ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-red-50 text-red-700 border border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 whitespace-nowrap">
                                <ShieldAlert className="h-3 w-3" />
                                Bloqueado (Mora &gt; 30 días)
                              </span>
                            ) : (
                              <StatusBadge estado={c.NombreEstado || "ACTIVO"} />
                            )}
                            {esPendienteAprobacion(c) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
                                <Clock className="h-3 w-3" />
                                Pendiente de Aprobación Web
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-xs text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {esPendienteAprobacion(c) && (
                              <Button
                                type="button"
                                variant="brand"
                                size="sm"
                                onClick={() => abrirModalAprobacion(c)}
                                className="h-7 px-2.5 text-xs gap-1 font-semibold rounded cursor-pointer"
                                title="Aprobar cliente y asignar a ruta de su zona"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Aprobar y Asignar a Ruta</span>
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleEditar(c)}
                              className="h-7 px-2.5 text-xs text-slate-700 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] hover:border-[#1C96C5] dark:hover:border-[#38BDF8] gap-1 font-medium rounded cursor-pointer"
                              title="Editar Datos del Cliente"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>Editar</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Paginación de clientes */}
              <PaginacionTabla {...paginacion} />
            </>
          )}
        </div>
      </div>

      {/* Modales con Renderizado Condicional Bajo Demanda (Lazy DOM) */}
      {modalNuevoAbierto && (
        <ModalCliente
          abierto={modalNuevoAbierto}
          onCerrar={() => {
            setModalNuevoAbierto(false);
            setClienteEditar(null);
          }}
          clienteEditar={clienteEditar}
          sucursalActiva={sucursal}
          sucursalesPermitidas={sucursalesPermitidas}
          onGuardado={() => {
            cache.invalidateLogistica();
            cargarClientes(true);
            setClienteEditar(null);
          }}
        />
      )}

      {clienteDetalleId !== null && (
        <DetalleClienteModal
          idCliente={clienteDetalleId}
          abierto={clienteDetalleId !== null}
          onCerrar={() => setClienteDetalleId(null)}
        />
      )}

      {/* Modal Aprobación Rápida + Asignación a Ruta */}
      {clienteAprobar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-[#1C96C5]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Aprobar Cliente y Asignar a Ruta
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setClienteAprobar(null)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                <div className="font-bold text-slate-900 dark:text-slate-100">{clienteAprobar.RazonSocial}</div>
                {clienteAprobar.Direccion && (
                  <div className="text-slate-600 dark:text-slate-400 mt-0.5">{clienteAprobar.Direccion}</div>
                )}
                {zonaDetectadaAprob && (
                  <div className="text-[#157A9E] dark:text-[#38BDF8] font-medium mt-1">
                    Zona detectada: {zonaDetectadaAprob}
                  </div>
                )}
              </div>

              <div>
                <div className="font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <Route className="h-3.5 w-3.5 text-[#1C96C5]" />
                  <span>Rutas sugeridas de la zona (1 clic para asignar):</span>
                </div>
                {cargandoRutasAprob ? (
                  <div className="py-3 flex items-center gap-2 text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Buscando rutas sugeridas...
                  </div>
                ) : rutasSugeridasAprob.length > 0 ? (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {rutasSugeridasAprob.map((r) => {
                      const rid = String(r.IdRutaDistribucion || r.id);
                      const seleccionada = idRutaSeleccionadaAprob === rid;
                      return (
                        <button
                          key={rid}
                          type="button"
                          onClick={() => setIdRutaSeleccionadaAprob(rid)}
                          className={`w-full text-left px-3 py-2 rounded border transition-colors flex items-center justify-between cursor-pointer ${
                            seleccionada
                              ? "border-[#1C96C5] bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-100 font-semibold"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          }`}
                        >
                          <span>{r.NombreRuta || r.nombre_ruta}</span>
                          {(r.DiaNombre || r.dia_nombre) && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {r.DiaNombre || r.dia_nombre}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-slate-500 dark:text-slate-400 italic">
                    No se encontraron rutas sugeridas para esta ubicación. Puedes aprobar el cliente sin ruta por ahora.
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Observación (opcional)
                </label>
                <Input
                  value={obsAprobacion}
                  onChange={(e) => setObsAprobacion(e.target.value)}
                  placeholder="Nota de aprobación..."
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setClienteAprobar(null)}
                disabled={aprobandoCliente}
                className="h-8 text-xs rounded cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={aprobandoCliente}
                onClick={() => handleConfirmarAprobacion()}
                className="h-8 text-xs rounded gap-1.5 cursor-pointer"
              >
                {aprobandoCliente ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Aprobando...
                  </>
                ) : (
                  <>
                    <CheckCircle className="h-3.5 w-3.5" />
                    {idRutaSeleccionadaAprob ? "Aprobar y Asignar" : "Aprobar Cliente"}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
