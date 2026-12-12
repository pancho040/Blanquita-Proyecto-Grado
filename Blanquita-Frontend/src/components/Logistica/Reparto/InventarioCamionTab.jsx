import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  Truck,
  Printer,
  RefreshCw,
  AlertCircle,
  Package,
  Boxes,
  DollarSign,
  Search,
  AlertTriangle,
  User,
  ShieldCheck,
  ArrowLeft,
  ChevronRight,
  Users,
  Clock
} from "lucide-react";
import { toast } from "sonner";
import { SelectField, PaginacionTabla } from "@/components/common";
import { SkeletonTable } from "@/components/common/LoadingStates";
import { usePaginacion } from "@/hooks/usePaginacion";
import { ListarInventarioChofer, ObtenerResumenTodosChoferes } from "@/services/Logistica/InventarioComercialService";
import { ObtenerRepartidores } from "@/services/Logistica/RutaService";
import { useBranch } from "@/stores/branchStore";

export default function InventarioCamionTab({
  usuario = null,
  sucursalProp = null,
  choferPreseleccionado = null,
  asignacionPreseleccionada = null,
  alActualizar = null
}) {
  const { sucursalActiva } = useBranch();
  const sucursalEfectiva = sucursalProp ?? sucursalActiva;
  const sidNumerico =
    sucursalEfectiva && sucursalEfectiva !== "todas"
      ? Number(sucursalEfectiva) || null
      : (usuario?.IsAdmin ? null : (usuario?.IdSucursal || null));

  const esChofer = Number(usuario?.IdRol) === 6;

  // Navegación Maestro (flota paginada) -> Detalle (camión de un chofer)
  const [modoVista, setModoVista] = useState(
    esChofer || choferPreseleccionado ? "detalle" : "resumen"
  );

  const [repartidores, setRepartidores] = useState([]);
  const [resumenChoferes, setResumenChoferes] = useState([]);
  const [cargandoChoferes, setCargandoChoferes] = useState(true);
  const [choferId, setChoferId] = useState(
    choferPreseleccionado ? Number(choferPreseleccionado) : null
  );

  // Filtros de vista maestra (flota de choferes)
  const [busquedaChoferInput, setBusquedaChoferInput] = useState("");
  const [busquedaChofer, setBusquedaChofer] = useState("");
  const [filtroChoferEstado, setFiltroChoferEstado] = useState("TODOS"); // 'TODOS' | 'CON_STOCK' | 'CON_PENDIENTES' | 'SIN_CARGA'

  // Estado del detalle de un chofer
  const [inventario, setInventario] = useState([]);
  const [cargandoInventario, setCargandoInventario] = useState(false);
  const [errorInventario, setErrorInventario] = useState(null);
  const [busquedaInput, setBusquedaInput] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtroStock, setFiltroStock] = useState("TODOS"); // 'TODOS' | 'CON_STOCK' | 'AGOTADOS'

  // Debounce de búsquedas (350 ms) para evitar re-renderizados por cada tecla
  useEffect(() => {
    const t = setTimeout(() => setBusquedaChofer(busquedaChoferInput.trim()), 350);
    return () => clearTimeout(t);
  }, [busquedaChoferInput]);

  useEffect(() => {
    const t = setTimeout(() => setBusqueda(busquedaInput.trim()), 350);
    return () => clearTimeout(t);
  }, [busquedaInput]);

  // Formateadores numéricos de precisión boliviana
  const formatearBs = (val) =>
    Number(val || 0).toLocaleString("es-BO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

  const formatearEntero = (val) =>
    Number(val || 0).toLocaleString("es-BO", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });

  // 1. Carga de choferes y resumen de flota (reactivo a la sucursal activa)
  const cargarFlota = useCallback(async () => {
    try {
      setCargandoChoferes(true);
      const [lista, resTodos] = await Promise.all([
        ObtenerRepartidores(sidNumerico).catch(() => []),
        !esChofer ? ObtenerResumenTodosChoferes(sidNumerico).catch(() => []) : Promise.resolve([]),
      ]);
      const listaLimpia = Array.isArray(lista) ? lista : [];
      setRepartidores(listaLimpia);
      setResumenChoferes(Array.isArray(resTodos) ? resTodos : []);

      let idSeleccionado = null;
      if (choferPreseleccionado && listaLimpia.some((r) => Number(r.IdUsuario) === Number(choferPreseleccionado))) {
        idSeleccionado = Number(choferPreseleccionado);
      } else if (esChofer && usuario?.IdUsuario) {
        idSeleccionado = Number(usuario.IdUsuario);
      } else if (listaLimpia.length > 0) {
        idSeleccionado = Number(listaLimpia[0].IdUsuario);
      }

      setChoferId((prev) => {
        if (prev && listaLimpia.some((r) => Number(r.IdUsuario) === Number(prev))) {
          return prev;
        }
        return idSeleccionado;
      });

      if (!idSeleccionado) {
        setInventario([]);
      }
    } catch {
      toast.error("No se pudo cargar la lista de choferes. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargandoChoferes(false);
    }
  }, [choferPreseleccionado, esChofer, usuario?.IdUsuario, sidNumerico]);

  useEffect(() => {
    // Al cambiar de sucursal, volver a la vista de flota (excepto rol chofer) y limpiar filtros
    if (!esChofer && !choferPreseleccionado) {
      setModoVista("resumen");
    }
    setBusquedaChoferInput("");
    setBusquedaChofer("");
    setFiltroChoferEstado("TODOS");
    cargarFlota();
  }, [cargarFlota, esChofer, choferPreseleccionado]);

  // 2. Consulta de inventario detallado de un chofer
  const cargarInventario = useCallback(async (id) => {
    if (!id) {
      setInventario([]);
      return;
    }
    try {
      setCargandoInventario(true);
      setErrorInventario(null);
      const data = await ListarInventarioChofer(id);
      setInventario(Array.isArray(data) ? data : []);
    } catch (err) {
      const msg = err.message || "No se pudo obtener el stock del camión. Intenta nuevamente o contacta a soporte.";
      setErrorInventario(msg);
      toast.error(msg);
    } finally {
      setCargandoInventario(false);
    }
  }, []);

  useEffect(() => {
    if (modoVista === "detalle" && choferId) {
      cargarInventario(choferId);
    }
  }, [modoVista, choferId, cargarInventario]);

  const abrirDetalleChofer = (id) => {
    setChoferId(Number(id));
    setBusquedaInput("");
    setBusqueda("");
    setFiltroStock("TODOS");
    setModoVista("detalle");
  };

  // Enriquecer resumen de choferes con CI si existe en repartidores
  const choferesEnriquecidos = useMemo(() => {
    const mapaRep = new Map(repartidores.map((r) => [Number(r.IdUsuario), r]));
    return resumenChoferes.map((rc) => {
      const rep = mapaRep.get(Number(rc.chofer_id));
      return {
        ...rc,
        ci: rep?.Ci || "",
      };
    });
  }, [resumenChoferes, repartidores]);

  // Contadores rápidos y totales consolidados de flota
  const resumenFlota = useMemo(() => {
    let conStock = 0;
    let conPendientes = 0;
    let sinCarga = 0;
    let valorRemanenteTotal = 0;
    let cobradoAprobadoTotal = 0;
    let cobradoPendienteTotal = 0;
    let totalRendirFlota = 0;

    for (const ch of choferesEnriquecidos) {
      const rem = Number(ch.remanente || 0);
      const carga = Number(ch.carga_inicial || 0);
      const entPend = Number(ch.entregado_pendiente || 0);
      const cobPend = Number(ch.cobrado_pendiente || 0);

      if (rem > 0) conStock += 1;
      if (entPend > 0 || cobPend > 0) conPendientes += 1;
      if (carga <= 0) sinCarga += 1;

      valorRemanenteTotal += Number(ch.valor_remanente || 0);
      cobradoAprobadoTotal += Number(ch.cobrado_aprobado || 0);
      cobradoPendienteTotal += cobPend;
      totalRendirFlota += Number(ch.total_a_rendir || 0);
    }

    return {
      totalChoferes: choferesEnriquecidos.length,
      conStock,
      conPendientes,
      sinCarga,
      valorRemanenteTotal,
      cobradoAprobadoTotal,
      cobradoPendienteTotal,
      totalRendirFlota,
    };
  }, [choferesEnriquecidos]);

  // Filtrado de choferes en vista maestra
  const choferesFiltrados = useMemo(() => {
    const q = busquedaChofer.toLowerCase();
    return choferesEnriquecidos.filter((ch) => {
      if (q) {
        const nombre = String(ch.chofer_nombre || "").toLowerCase();
        const ci = String(ch.ci || "").toLowerCase();
        if (!nombre.includes(q) && !ci.includes(q)) return false;
      }
      if (filtroChoferEstado === "CON_STOCK" && Number(ch.remanente || 0) <= 0) return false;
      if (
        filtroChoferEstado === "CON_PENDIENTES" &&
        Number(ch.entregado_pendiente || 0) <= 0 &&
        Number(ch.cobrado_pendiente || 0) <= 0
      ) {
        return false;
      }
      if (filtroChoferEstado === "SIN_CARGA" && Number(ch.carga_inicial || 0) > 0) return false;
      return true;
    });
  }, [choferesEnriquecidos, busquedaChofer, filtroChoferEstado]);

  const paginacionChoferes = usePaginacion(choferesFiltrados, 8);

  // Información del chofer activo en detalle
  const choferSeleccionadoInfo = useMemo(() => {
    if (!choferId) return null;
    return repartidores.find((r) => Number(r.IdUsuario) === Number(choferId)) || null;
  }, [choferId, repartidores]);

  // Métricas KPI del chofer en detalle
  const metricas = useMemo(() => {
    let totalCargado = 0;
    let totalVendido = 0;
    let totalRemanente = 0;
    let valorTotalRemanente = 0;
    let valorTotalRevalorizado = 0;
    let ajusteRevalorizacionTotal = 0;
    let valorTotalVendidoSalida = 0;
    let itemsAgotados = 0;

    for (const item of inventario) {
      const cargado = Number(item.cantidad_cargada || 0);
      const vendido = Number(item.cantidad_vendida || 0);
      const remanente = Number(item.cantidad_remanente || 0);
      const precio = Number(item.precio_vigente_carga || 0);
      const precioActual = Number(item.precio_vigente_actual ?? precio);
      const valor = Number(item.valor_remanente ?? (remanente * precio));
      const valorReval = Number(item.valor_remanente_revalorizado ?? (remanente * precioActual));
      const ajuste = Number(item.diferencia_revalorizacion_bs ?? (valorReval - valor));

      totalCargado += cargado;
      totalVendido += vendido;
      totalRemanente += remanente;
      valorTotalRemanente += valor;
      valorTotalRevalorizado += valorReval;
      ajusteRevalorizacionTotal += ajuste;
      valorTotalVendidoSalida += (vendido * precio);

      if (remanente <= 0) {
        itemsAgotados += 1;
      }
    }

    const fmtDesglose = (campo) => {
      const mapa = {};
      for (const item of inventario) {
        const u = item.tipo_contenedor || "Paquete";
        mapa[u] = (mapa[u] || 0) + Number(item[campo] || 0);
      }
      return Object.entries(mapa)
        .filter(([, q]) => q > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([u, q]) => `${Math.round(q)} ${u}`)
        .join(" · ") || "0";
    };

    const totalUnicoRendir = valorTotalVendidoSalida + valorTotalRevalorizado;

    return {
      totalCargado,
      totalVendido,
      totalRemanente,
      cargadoPorUnidad: fmtDesglose("cantidad_cargada"),
      vendidoPorUnidad: fmtDesglose("cantidad_vendida"),
      remanentePorUnidad: fmtDesglose("cantidad_remanente"),
      valorTotalRemanente,
      valorTotalRevalorizado,
      ajusteRevalorizacionTotal,
      valorTotalVendidoSalida,
      totalUnicoRendir,
      itemsAgotados,
      totalItems: inventario.length
    };
  }, [inventario]);

  // Filtrado de ítems en vista detalle
  const itemsFiltrados = useMemo(() => {
    const q = busqueda.toLowerCase();
    return inventario.filter((item) => {
      const cumpleBusqueda =
        !q ||
        (item.nombre_producto && item.nombre_producto.toLowerCase().includes(q)) ||
        (item.codigo_presentacion && item.codigo_presentacion.toLowerCase().includes(q)) ||
        (item.tipo_contenedor && item.tipo_contenedor.toLowerCase().includes(q));

      const remanente = Number(item.cantidad_remanente || 0);
      if (filtroStock === "CON_STOCK" && remanente <= 0) return false;
      if (filtroStock === "AGOTADOS" && remanente > 0) return false;

      return cumpleBusqueda;
    });
  }, [inventario, busqueda, filtroStock]);

  const paginacion = usePaginacion(itemsFiltrados, 10);

  const renderFilaStock = (item, keyPrefix = "") => {
    const remanente = Number(item.cantidad_remanente || 0);
    const cargado = Number(item.cantidad_cargada || 0);
    const precioCarga = Number(item.precio_vigente_carga || 0);
    const precioActual = Number(item.precio_vigente_actual ?? precioCarga);
    const subtotalReval = Number(item.valor_remanente_revalorizado ?? (remanente * precioActual));
    const difReval = Number(item.diferencia_revalorizacion_bs ?? ((precioActual - precioCarga) * remanente));
    const agotado = remanente <= 0;

    return (
      <tr
        key={`${keyPrefix}${item.id || item.presentacion_id}`}
        className={`hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150 ${
          agotado ? "bg-amber-50/30 dark:bg-amber-950/40" : ""
        }`}
      >
        <td className="px-3 py-2">
          <div className="flex flex-col">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {item.nombre_producto || "Producto"}
            </span>
            <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
              {item.codigo_presentacion || "S/C"}
            </span>
          </div>
        </td>

        <td className="px-3 py-2">
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 print:border-none print:p-0">
            {item.tipo_contenedor || "Paquete"}
          </span>
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
          {formatearEntero(cargado)}
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
          {formatearEntero(item.entregado_aprobado || 0)}
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
          {formatearEntero(item.entregado_pendiente || 0)}
        </td>

        <td className="px-3 py-2 text-right">
          <div className="flex items-center justify-end gap-1.5">
            {agotado ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 print:text-black">
                <AlertTriangle className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 print:hidden" />
                Agotado
              </span>
            ) : null}
            <span
              className={`font-mono tabular-nums font-bold ${
                agotado ? "text-amber-800 dark:text-amber-300" : "text-slate-900 dark:text-slate-100"
              }`}
            >
              {formatearEntero(remanente)}
            </span>
          </div>
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
          {formatearBs(precioCarga)}
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
          {formatearBs(precioActual)}
          {difReval !== 0 && (
            <span className={`block text-[10px] ${difReval > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
              {difReval > 0 ? "+" : ""}{formatearBs(difReval)} Bs
            </span>
          )}
        </td>

        <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
          {formatearBs(subtotalReval)}
        </td>
      </tr>
    );
  };

  const handleImprimir = () => {
    window.print();
  };

  // =========================================================================
  // VISTA MAESTRA: FLOTA DE CHOFERES (ESCALABLE CON BÚSQUEDA Y PAGINACIÓN)
  // =========================================================================
  if (!esChofer && modoVista === "resumen") {
    return (
      <div className="space-y-4">
        {/* KPIs Consolidados de la Flota en la Sede */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
              <span>Choferes con Stock</span>
              <Users className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" strokeWidth={1.75} />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {resumenFlota.conStock}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                de {resumenFlota.totalChoferes} en sede
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
              <span>Valor Remanente en Ruta</span>
              <Boxes className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" strokeWidth={1.75} />
            </div>
            <div className="mt-1.5">
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Bs. {formatearBs(resumenFlota.valorRemanenteTotal)}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
              <span>Cobrado Aprobado</span>
              <DollarSign className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
            </div>
            <div className="mt-1.5">
              <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                Bs. {formatearBs(resumenFlota.cobradoAprobadoTotal)}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3">
            <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
              <span>Total a Rendir (Flota)</span>
              <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Bs. {formatearBs(resumenFlota.totalRendirFlota)}
              </span>
              {resumenFlota.cobradoPendienteTotal > 0 && (
                <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                  Pend: Bs. {formatearBs(resumenFlota.cobradoPendienteTotal)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Barra de Búsqueda y Filtros de Choferes */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={busquedaChoferInput}
              onChange={(e) => setBusquedaChoferInput(e.target.value)}
              placeholder="Buscar chofer por nombre o CI..."
              className="w-full h-8 pl-8 pr-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFiltroChoferEstado("TODOS")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                filtroChoferEstado === "TODOS"
                  ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Todos ({resumenFlota.totalChoferes})
            </button>
            <button
              type="button"
              onClick={() => setFiltroChoferEstado("CON_STOCK")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                filtroChoferEstado === "CON_STOCK"
                  ? "bg-emerald-700 text-white border-emerald-700"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Con Stock ({resumenFlota.conStock})
            </button>
            <button
              type="button"
              onClick={() => setFiltroChoferEstado("CON_PENDIENTES")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                filtroChoferEstado === "CON_PENDIENTES"
                  ? "bg-amber-700 text-white border-amber-700"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Con Pendientes ({resumenFlota.conPendientes})
            </button>
            <button
              type="button"
              onClick={() => setFiltroChoferEstado("SIN_CARGA")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                filtroChoferEstado === "SIN_CARGA"
                  ? "bg-slate-700 text-white border-slate-700"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Sin Carga ({resumenFlota.sinCarga})
            </button>

            <button
              type="button"
              onClick={cargarFlota}
              disabled={cargandoChoferes}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-slate-600 dark:text-slate-400 ${cargandoChoferes ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Tabla Paginada de Choferes */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          {cargandoChoferes ? (
            <SkeletonTable rows={6} cols={9} />
          ) : choferesFiltrados.length === 0 ? (
            <div className="p-10 text-center text-slate-600 dark:text-slate-400 space-y-2">
              <Truck className="h-8 w-8 mx-auto text-slate-400 dark:text-slate-500" strokeWidth={1.5} />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                No se encontraron choferes con estos criterios
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {choferesEnriquecidos.length === 0
                  ? "No hay repartidores activos registrados en esta sucursal."
                  : "Prueba limpiando la búsqueda o cambiando el filtro de estado."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2.5">Chofer</th>
                    <th className="px-3 py-2.5 text-right">Carga Inicial</th>
                    <th className="px-3 py-2.5 text-right">Entreg. Aprob.</th>
                    <th className="px-3 py-2.5 text-right">Entreg. Pend.</th>
                    <th className="px-3 py-2.5 text-right">Remanente</th>
                    <th className="px-3 py-2.5 text-right">Valor Rem. (Bs)</th>
                    <th className="px-3 py-2.5 text-right">Cobrado Aprob.</th>
                    <th className="px-3 py-2.5 text-right">Cobrado Pend.</th>
                    <th className="px-3 py-2.5 text-right">Total a Rendir</th>
                    <th className="px-3 py-2.5 text-right">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                  {paginacionChoferes.itemsPaginados.map((rc) => (
                    <tr
                      key={rc.chofer_id}
                      onClick={() => abrirDetalleChofer(rc.chofer_id)}
                      className="cursor-pointer hover:bg-sky-50/60 dark:hover:bg-sky-950/40 transition-colors duration-150"
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {rc.chofer_nombre}
                          </span>
                          {rc.ci && (
                            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                              CI: {rc.ci}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {rc.carga_por_unidad || formatearEntero(rc.carga_inicial)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatearEntero(rc.entregado_aprobado)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {formatearEntero(rc.entregado_pendiente)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {rc.remanente_por_unidad || formatearEntero(rc.remanente)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        Bs. {formatearBs(rc.valor_remanente)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        Bs. {formatearBs(rc.cobrado_aprobado)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        Bs. {formatearBs(rc.cobrado_pendiente)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        Bs. {formatearBs(rc.total_a_rendir)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-[#1C96C5] dark:text-[#38BDF8] border border-slate-200 dark:border-slate-700">
                          <span>Ver stock</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginacionTabla {...paginacionChoferes} />
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VISTA DETALLE: STOCK A BORDO DE UN CHOFER ESPECÍFICO
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* 1. BARRA SUPERIOR DE CONTROL (OCULTA EN IMPRESIÓN) */}
      <div className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {!esChofer && !choferPreseleccionado && (
              <button
                type="button"
                onClick={() => {
                  setModoVista("resumen");
                  cargarFlota();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Volver a choferes</span>
              </button>
            )}

            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Truck className="h-4 w-4 text-slate-500 dark:text-slate-400" strokeWidth={1.75} />
              <span>Chofer:</span>
            </label>

            {esChofer ? (
              <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-xs font-semibold text-slate-800 dark:text-slate-200">
                <User className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                <span>{usuario?.NombreCompleto || "Mi Camión Asignado"}</span>
                <span className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">(ID: {usuario?.IdUsuario})</span>
              </div>
            ) : (
              <SelectField
                aria-label="Chofer de Reparto"
                value={choferId || ""}
                onValueChange={(val) => setChoferId(Number(val))}
                disabled={cargandoChoferes}
                className="min-w-[240px]"
                selectClassName="h-8"
                placeholder={
                  cargandoChoferes
                    ? "Cargando choferes..."
                    : repartidores.length === 0
                      ? "No hay choferes disponibles"
                      : null
                }
                opciones={repartidores.map((c) => ({
                  value: c.IdUsuario,
                  label: `${c.NombreCompleto || `Chofer #${c.IdUsuario}`}${c.Ci ? ` (CI: ${c.Ci})` : ""}`,
                }))}
              />
            )}

            {asignacionPreseleccionada?.Placa && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-mono text-slate-700 dark:text-slate-300">
                Placa: {asignacionPreseleccionada.Placa}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => choferId && cargarInventario(choferId)}
              disabled={cargandoInventario || !choferId}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium transition-colors duration-150 cursor-pointer disabled:opacity-50"
              title="Actualizar existencias en tiempo real"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-slate-600 dark:text-slate-400 ${cargandoInventario ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              <span>Actualizar</span>
            </button>

            <button
              type="button"
              onClick={handleImprimir}
              disabled={inventario.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1C96C5] text-white hover:bg-[#157A9E] border border-transparent rounded text-xs font-medium transition-colors duration-150 cursor-pointer disabled:opacity-50"
              title="Imprimir hoja de control de carga"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Imprimir Carga</span>
            </button>
          </div>
        </div>

        {/* Buscador y Filtro de Productos */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={busquedaInput}
              onChange={(e) => setBusquedaInput(e.target.value)}
              placeholder="Buscar por código, presentación o producto..."
              className="w-full h-8 pl-8 pr-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 flex-wrap">
            <span className="font-semibold text-slate-600 dark:text-slate-400">Filtrar:</span>
            <button
              type="button"
              onClick={() => setFiltroStock("TODOS")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                filtroStock === "TODOS"
                  ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Todos ({metricas.totalItems})
            </button>
            <button
              type="button"
              onClick={() => setFiltroStock("CON_STOCK")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                filtroStock === "CON_STOCK"
                  ? "bg-emerald-700 text-white border-emerald-700"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Con Remanente ({metricas.totalItems - metricas.itemsAgotados})
            </button>
            <button
              type="button"
              onClick={() => setFiltroStock("AGOTADOS")}
              className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors duration-150 cursor-pointer ${
                filtroStock === "AGOTADOS"
                  ? "bg-amber-700 text-white border-amber-700"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              Agotados ({metricas.itemsAgotados})
            </button>
          </div>
        </div>
      </div>

      {/* 2. TARJETA DESTACADA: TOTAL ÚNICO A RENDIR */}
      <div className="print:hidden bg-slate-900 border border-slate-800 text-white rounded p-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[#38BDF8] text-xs font-bold uppercase tracking-wider">
              <DollarSign className="h-4 w-4" />
              <span>Total Único a Rendir (Liquidación de Turno)</span>
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-white mt-1">
              Bs. {formatearBs(metricas.totalUnicoRendir)}
            </div>
          </div>
          <div className="flex flex-col sm:items-end gap-1 text-xs border-t sm:border-t-0 sm:border-l border-slate-800 pt-2 sm:pt-0 sm:pl-4">
            <div className="flex items-center justify-between sm:justify-end gap-2 text-slate-300">
              <span>Ventas en ruta (a precio salida):</span>
              <span className="font-mono font-bold text-white">Bs. {formatearBs(metricas.valorTotalVendidoSalida)}</span>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-2 text-slate-300">
              <span>Sobrante en camión (a precio vigente):</span>
              <span className="font-mono font-bold text-[#38BDF8]">Bs. {formatearBs(metricas.valorTotalRevalorizado)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. RESUMEN KPI DEL CHOFER */}
      <div className="print:hidden grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Remanente en Camión</span>
            <Boxes className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5">
            <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {metricas.remanentePorUnidad}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Vendido en Ruta</span>
            <Package className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5">
            <span className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {metricas.vendidoPorUnidad}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Carga Inicial Total</span>
            <Truck className="h-4 w-4 text-slate-600 dark:text-slate-400" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5">
            <span className="text-base font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {metricas.cargadoPorUnidad}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Valor Remanente (Salida)</span>
            <DollarSign className="h-4 w-4 text-slate-600 dark:text-slate-400" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              Bs. {formatearBs(metricas.valorTotalRemanente)}
            </span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">precio carga</span>
          </div>
        </div>

        {/* Banda de Revalorización */}
        <div className="col-span-2 sm:col-span-4 bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] rounded p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80] shrink-0" strokeWidth={2} />
            <div>
              <span className="text-xs font-bold text-[#15803D] dark:text-[#4ADE80]">
                Valoración a Precio Vigente de Sucursal (Revalorización):
              </span>
              <p className="text-[11px] text-emerald-800 dark:text-emerald-200">
                Al cierre de turno o traspaso al día siguiente, el sobrante se rinde al precio vigente.
              </p>
            </div>
          </div>
          <div className="flex items-baseline gap-3 self-end sm:self-auto">
            <div className="text-right">
              <span className="text-xs text-slate-600 dark:text-slate-300 mr-1.5">Ajuste Neto:</span>
              <span className={`text-xs font-mono font-bold ${metricas.ajusteRevalorizacionTotal >= 0 ? "text-[#15803D] dark:text-[#4ADE80]" : "text-[#B91C1C] dark:text-[#F87171]"}`}>
                {metricas.ajusteRevalorizacionTotal >= 0 ? "+" : ""}Bs. {formatearBs(metricas.ajusteRevalorizacionTotal)}
              </span>
            </div>
            <div className="text-right">
              <span className="text-sm font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                Bs. {formatearBs(metricas.valorTotalRevalorizado)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ENCABEZADO FORMAL PARA IMPRESIÓN */}
      <div className="hidden print:block border-b border-slate-400 pb-3 mb-3 text-black">
        <div className="flex justify-between items-start">
          <div>
            <h2 className="text-base font-bold tracking-tight uppercase">Papelera Blanquita S.R.L.</h2>
            <h3 className="text-xs font-bold text-slate-700 uppercase">
              Control de Inventario Móvil y Carga de Camión
            </h3>
            <p className="text-[10px] text-slate-600">
              Operaciones de Reparto y Distribución Comercial
            </p>
          </div>
          <div className="text-right text-[11px]">
            <p><span className="font-semibold">Fecha Emisión:</span> {new Date().toLocaleDateString("es-BO")} {new Date().toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })}</p>
            <p><span className="font-semibold">Chofer:</span> {choferSeleccionadoInfo?.NombreCompleto || `ID ${choferId}`}</p>
            {choferSeleccionadoInfo?.Ci && <p><span className="font-semibold">CI:</span> {choferSeleccionadoInfo.Ci}</p>}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 pt-2 border-t border-slate-300 text-[10px]">
          <div><span className="font-semibold">Carga Inicial:</span> {formatearEntero(metricas.totalCargado)} u.</div>
          <div><span className="font-semibold">Vendido en Ruta:</span> {formatearEntero(metricas.totalVendido)} u.</div>
          <div><span className="font-semibold">Remanente Físico:</span> {formatearEntero(metricas.totalRemanente)} u.</div>
          <div><span className="font-semibold">Valor Remanente:</span> Bs. {formatearBs(metricas.valorTotalRemanente)}</div>
        </div>
      </div>

      {/* 4. TABLA DE EXISTENCIAS DEL CHOFER */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden print:border-slate-400 print:rounded-none">
        {cargandoInventario && <SkeletonTable rows={5} cols={9} />}

        {!cargandoInventario && errorInventario && (
          <div className="p-6 text-center text-red-700 dark:text-rose-300 bg-red-50 dark:bg-rose-950/70 border-b border-red-200 dark:border-rose-800 space-y-2">
            <AlertCircle className="h-5 w-5 mx-auto text-red-600 dark:text-rose-400" />
            <p className="text-xs font-semibold">{errorInventario}</p>
            <button
              type="button"
              onClick={() => choferId && cargarInventario(choferId)}
              className="px-3 py-1 bg-red-700 text-white rounded text-xs font-medium hover:bg-red-800 transition-colors cursor-pointer"
            >
              Reintentar Consulta
            </button>
          </div>
        )}

        {!cargandoInventario && !errorInventario && itemsFiltrados.length === 0 && (
          <div className="p-10 text-center text-slate-600 dark:text-slate-400 space-y-2">
            <Boxes className="h-8 w-8 mx-auto text-slate-400 dark:text-slate-500" strokeWidth={1.5} />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">No se registraron productos en el camión</p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
              {inventario.length === 0
                ? "Este chofer no tiene despacho de mercadería activo para hoy o su carga ya fue liquidada."
                : "No hay productos que coincidan con el filtro o búsqueda aplicada."}
            </p>
          </div>
        )}

        {!cargandoInventario && !errorInventario && itemsFiltrados.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 print:bg-slate-100 print:border-slate-400">
                <tr>
                  <th className="px-3 py-2 text-left">Presentación / Producto</th>
                  <th className="px-3 py-2 text-left">Unidad (BD)</th>
                  <th className="px-3 py-2 text-right">Carga Inicial</th>
                  <th className="px-3 py-2 text-right">Entreg. Aprobado</th>
                  <th className="px-3 py-2 text-right">Entreg. Pendiente</th>
                  <th className="px-3 py-2 text-right">Remanente Camión</th>
                  <th className="px-3 py-2 text-right">P. Salida (Bs)</th>
                  <th className="px-3 py-2 text-right">P. Vigente (Bs)</th>
                  <th className="px-3 py-2 text-right">Subtotal Revalorizado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-800 dark:text-slate-200 print:hidden">
                {paginacion.itemsPaginados.map((item) => renderFilaStock(item))}
              </tbody>
              <tbody className="hidden print:table-row-group divide-y divide-slate-300 text-slate-800">
                {itemsFiltrados.map((item) => renderFilaStock(item, "print-"))}
              </tbody>

              <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-300 dark:border-slate-700 font-semibold text-slate-900 dark:text-slate-100 print:bg-slate-100">
                <tr>
                  <td colSpan={2} className="px-3 py-2 text-left uppercase text-[11px] tracking-wider text-slate-600 dark:text-slate-400">
                    Total General en Camión ({itemsFiltrados.length} líneas)
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {formatearEntero(
                      itemsFiltrados.reduce((acc, i) => acc + Number(i.cantidad_cargada || 0), 0)
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatearEntero(
                      itemsFiltrados.reduce((acc, i) => acc + Number(i.entregado_aprobado || 0), 0)
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {formatearEntero(
                      itemsFiltrados.reduce((acc, i) => acc + Number(i.entregado_pendiente || 0), 0)
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-bold">
                    {formatearEntero(
                      itemsFiltrados.reduce((acc, i) => acc + Number(i.cantidad_remanente || 0), 0)
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400 font-mono text-[11px]">-</td>
                  <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400 font-mono text-[11px]">-</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-400">
                    Bs. {formatearBs(
                      itemsFiltrados.reduce(
                        (acc, i) =>
                          acc +
                          Number(
                            i.valor_remanente_revalorizado ??
                              (Number(i.cantidad_remanente || 0) * Number(i.precio_vigente_actual ?? i.precio_vigente_carga ?? 0))
                          ),
                        0
                      )
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
            <PaginacionTabla {...paginacion} />
          </div>
        )}
      </div>

      {/* FIRMAS DE CONFORMIDAD PARA IMPRESIÓN */}
      <div className="hidden print:grid grid-cols-2 gap-12 pt-16 mt-8 text-center text-xs">
        <div className="border-t border-black pt-2">
          <p className="font-bold text-black uppercase">Firma y Sello Chofer</p>
          <p className="text-[10px] text-slate-600">
            {choferSeleccionadoInfo?.NombreCompleto || "Conformidad Chofer de Reparto"}
          </p>
        </div>
        <div className="border-t border-black pt-2">
          <p className="font-bold text-black uppercase">Firma y Sello Supervisor de Despachos</p>
          <p className="text-[10px] text-slate-600">Control de Almacén y Rutas — Papelera Blanquita</p>
        </div>
      </div>
    </div>
  );
}
