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
  CheckCircle2,
  AlertTriangle,
  User,
  ShieldCheck,
  Calendar
} from "lucide-react";
import { toast } from "sonner";
import { SelectField } from "@/components/common";
import { ListarInventarioChofer, ObtenerResumenTodosChoferes } from "@/services/Logistica/InventarioComercialService";
import { ObtenerRepartidores } from "@/services/Logistica/RutaService";

export default function InventarioCamionTab({
  usuario = null,
  choferPreseleccionado = null,
  asignacionPreseleccionada = null,
  alActualizar = null
}) {
  const [repartidores, setRepartidores] = useState([]);
  const [resumenChoferes, setResumenChoferes] = useState([]);
  const [cargandoChoferes, setCargandoChoferes] = useState(true);
  const [choferId, setChoferId] = useState(null);

  const [inventario, setInventario] = useState([]);
  const [cargandoInventario, setCargandoInventario] = useState(false);
  const [errorInventario, setErrorInventario] = useState(null);

  const [busqueda, setBusqueda] = useState("");
  const [filtroStock, setFiltroStock] = useState("TODOS"); // 'TODOS' | 'CON_STOCK' | 'AGOTADOS'

  const esChofer = Number(usuario?.IdRol) === 6;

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

  // 1. Carga inicial de choferes
  useEffect(() => {
    let montado = true;
    async function inicializarChoferes() {
      try {
        setCargandoChoferes(true);
        const lista = await ObtenerRepartidores().catch(() => []);
        if (!montado) return;
        setRepartidores(lista || []);

        // Prioridad de selección: prop > rol chofer > primer repartidor
        let idSeleccionado = null;
        if (choferPreseleccionado) {
          idSeleccionado = Number(choferPreseleccionado);
        } else if (esChofer && usuario?.IdUsuario) {
          idSeleccionado = Number(usuario.IdUsuario);
        } else if (lista && lista.length > 0) {
          idSeleccionado = Number(lista[0].IdUsuario);
        }

        if (idSeleccionado) {
          setChoferId((prev) => prev || idSeleccionado);
        }
      } catch (err) {
        if (montado) {
          toast.error("Error al cargar lista de choferes de reparto.");
        }
      } finally {
        if (montado) {
          setCargandoChoferes(false);
        }
      }
    }

    inicializarChoferes();
    return () => {
      montado = false;
    };
  }, [choferPreseleccionado, esChofer, usuario?.IdUsuario]);

  // 2. Consulta de inventario del chofer
  const cargarInventario = useCallback(async (id) => {
    if (!id) return;
    try {
      setCargandoInventario(true);
      setErrorInventario(null);
      const [data, resTodos] = await Promise.all([
        ListarInventarioChofer(id),
        !esChofer ? ObtenerResumenTodosChoferes(usuario?.IsAdmin ? null : usuario?.IdSucursal).catch(() => []) : Promise.resolve([]),
      ]);
      setInventario(Array.isArray(data) ? data : []);
      if (Array.isArray(resTodos)) setResumenChoferes(resTodos);
    } catch (err) {
      const msg = err.message || "Error al obtener inventario móvil del camión";
      setErrorInventario(msg);
      toast.error(msg);
    } finally {
      setCargandoInventario(false);
    }
  }, [esChofer, usuario?.IsAdmin, usuario?.IdSucursal]);

  useEffect(() => {
    if (choferId) {
      cargarInventario(choferId);
    }
  }, [choferId, cargarInventario]);

  // Información del chofer activo
  const choferSeleccionadoInfo = useMemo(() => {
    if (!choferId) return null;
    return repartidores.find((r) => Number(r.IdUsuario) === Number(choferId)) || null;
  }, [choferId, repartidores]);

  // Métricas KPI resumidas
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

  // Filtrado de ítems
  const itemsFiltrados = useMemo(() => {
    return inventario.filter((item) => {
      const cumpleBusqueda =
        !busqueda ||
        (item.nombre_producto &&
          item.nombre_producto.toLowerCase().includes(busqueda.toLowerCase())) ||
        (item.codigo_presentacion &&
          item.codigo_presentacion.toLowerCase().includes(busqueda.toLowerCase())) ||
        (item.tipo_contenedor &&
          item.tipo_contenedor.toLowerCase().includes(busqueda.toLowerCase()));

      const remanente = Number(item.cantidad_remanente || 0);
      if (filtroStock === "CON_STOCK" && remanente <= 0) return false;
      if (filtroStock === "AGOTADOS" && remanente > 0) return false;

      return cumpleBusqueda;
    });
  }, [inventario, busqueda, filtroStock]);

  const handleImprimir = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* ============================================================== */}
      {/* 1. BARRA SUPERIOR DE CONTROL (OCULTA EN IMPRESIÓN) */}
      {/* ============================================================== */}
      <div className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Selector de Chofer */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Truck className="h-4 w-4 text-slate-500 dark:text-slate-400" strokeWidth={1.75} />
              <span>Chofer de Reparto:</span>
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

          {/* Acciones de Cabecera: Recargar e Imprimir */}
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

        {/* Fila secundaria: Buscador y Filtro de Estado */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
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

      {/* ============================================================== */}
      {/* 2. TARJETA DESTACADA: TOTAL ÚNICO A RENDIR CON DESGLOSE */}
      {/* ============================================================== */}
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

      {/* RESUMEN GLOBAL DE TODOS LOS CHOFERES */}
      {!esChofer && resumenChoferes.length > 0 && (
        <div className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
              Resumen de Todos los Choferes (Stock y Rendición)
            </span>
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Haz clic en un chofer para ver su detalle</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-2">Chofer</th>
                  <th className="px-3 py-2 text-right">Carga Inicial</th>
                  <th className="px-3 py-2 text-right">Entreg. Aprobado</th>
                  <th className="px-3 py-2 text-right">Entreg. Pendiente</th>
                  <th className="px-3 py-2 text-right">Remanente</th>
                  <th className="px-3 py-2 text-right">Valor Rem. (Bs)</th>
                  <th className="px-3 py-2 text-right">Cobrado Aprob.</th>
                  <th className="px-3 py-2 text-right">Cobrado Pend.</th>
                  <th className="px-3 py-2 text-right">Total a Rendir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                {resumenChoferes.map((rc) => {
                  const sel = Number(rc.chofer_id) === Number(choferId);
                  return (
                    <tr
                      key={rc.chofer_id}
                      onClick={() => setChoferId(Number(rc.chofer_id))}
                      className={`cursor-pointer hover:bg-sky-50/60 dark:hover:bg-sky-950/50 transition-colors duration-150 ${sel ? "bg-sky-50 dark:bg-sky-950/60 font-semibold" : ""}`}
                    >
                      <td className="px-3 py-2 text-slate-900 dark:text-slate-100">{rc.chofer_nombre}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{rc.carga_por_unidad || formatearEntero(rc.carga_inicial)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatearEntero(rc.entregado_aprobado)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatearEntero(rc.entregado_pendiente)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">{rc.remanente_por_unidad || formatearEntero(rc.remanente)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">Bs. {formatearBs(rc.valor_remanente)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">Bs. {formatearBs(rc.cobrado_aprobado)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">Bs. {formatearBs(rc.cobrado_pendiente)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">Bs. {formatearBs(rc.total_a_rendir)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 3. RESUMEN KPI COMPACTO DE ALTA DENSIDAD */}
      {/* ============================================================== */}
      <div className="print:hidden grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {/* KPI 1: Remanente Físico Actual */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Remanente en Camión</span>
            <Boxes className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {metricas.remanentePorUnidad}
            </span>
          </div>
        </div>

        {/* KPI 2: Cantidad Vendida en Ruta */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Vendido en Ruta</span>
            <Package className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {metricas.vendidoPorUnidad}
            </span>
          </div>
        </div>

        {/* KPI 3: Stock Cargado Inicial */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs font-medium">
            <span>Carga Inicial Total</span>
            <Truck className="h-4 w-4 text-slate-600 dark:text-slate-400" strokeWidth={1.75} />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="text-base font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {metricas.cargadoPorUnidad}
            </span>
          </div>
        </div>

        {/* KPI 4: Valor Total Remanente (Bs) */}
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

        {/* KPI 5: Valor Revalorizado Vigente */}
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

      {/* ============================================================== */}
      {/* 3. ENCABEZADO FORMAL EXCLUSIVO PARA IMPRESIÓN (@media print) */}
      {/* ============================================================== */}
      <div className="hidden print:block border-b border-slate-400 pb-3 mb-3 text-black">
        <div className="flex justify-between items-start">
          <div>
            <h2 className="text-base font-bold tracking-tight uppercase">Papelera Blanquita S.R.L.</h2>
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase">
              Control de Inventario Móvil y Carga de Camión
            </h3>
            <p className="text-[10px] text-slate-600 dark:text-slate-400">
              Operaciones de Reparto y Distribución Comercial — Sucre / Potosí
            </p>
          </div>
          <div className="text-right text-[11px]">
            <p><span className="font-semibold">Fecha Emisión:</span> {new Date().toLocaleDateString("es-BO")} {new Date().toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" })}</p>
            <p><span className="font-semibold">Chofer:</span> {choferSeleccionadoInfo?.NombreCompleto || `ID ${choferId}`}</p>
            {choferSeleccionadoInfo?.Ci && <p><span className="font-semibold">CI:</span> {choferSeleccionadoInfo.Ci}</p>}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2 pt-2 border-t border-slate-300 dark:border-slate-700 text-[10px]">
          <div><span className="font-semibold">Carga Inicial:</span> {formatearEntero(metricas.totalCargado)} u.</div>
          <div><span className="font-semibold">Vendido en Ruta:</span> {formatearEntero(metricas.totalVendido)} u.</div>
          <div><span className="font-semibold">Remanente Físico:</span> {formatearEntero(metricas.totalRemanente)} u.</div>
          <div><span className="font-semibold">Valor Remanente:</span> Bs. {formatearBs(metricas.valorTotalRemanente)}</div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 4. TABLA OPERATIVA DE ALTA DENSIDAD */}
      {/* ============================================================== */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden print:border-slate-400 print:rounded-none">
        {/* ESTADO: CARGANDO */}
        {cargandoInventario && (
          <div className="p-8 text-center text-slate-600 dark:text-slate-400 space-y-2">
            <RefreshCw className="h-5 w-5 animate-spin mx-auto text-slate-500 dark:text-slate-400" />
            <p className="text-xs font-medium">Consultando inventario físico en tiempo real...</p>
          </div>
        )}

        {/* ESTADO: ERROR */}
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

        {/* ESTADO: LISTA VACÍA */}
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

        {/* TABLA PRINCIPAL DE EXISTENCIAS */}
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
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-800 dark:text-slate-200 print:divide-slate-300">
                {itemsFiltrados.map((item) => {
                  const remanente = Number(item.cantidad_remanente || 0);
                  const cargado = Number(item.cantidad_cargada || 0);
                  const vendido = Number(item.cantidad_vendida || 0);
                  const precioCarga = Number(item.precio_vigente_carga || 0);
                  const precioActual = Number(item.precio_vigente_actual ?? precioCarga);
                  const subtotalReval = Number(item.valor_remanente_revalorizado ?? (remanente * precioActual));
                  const difReval = Number(item.diferencia_revalorizacion_bs ?? ((precioActual - precioCarga) * remanente));
                  const agotado = remanente <= 0;

                  return (
                    <tr
                      key={item.id || item.presentacion_id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150 ${
                        agotado ? "bg-amber-50/30 dark:bg-amber-950/40" : ""
                      }`}
                    >
                      {/* 1. Presentación / Producto */}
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

                      {/* 2. Unidad (BD) */}
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 print:border-none print:p-0">
                          {item.tipo_contenedor || "Paquete"}
                        </span>
                      </td>

                      {/* 3. Stock Inicial Cargado */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatearEntero(cargado)}
                      </td>

                      {/* 4a. Entregado Aprobado */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                        {formatearEntero(item.entregado_aprobado || 0)}
                      </td>

                      {/* 4b. Entregado Pendiente */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                        {formatearEntero(item.entregado_pendiente || 0)}
                      </td>

                      {/* 5. Remanente Físico en Camión (con alerta sutil si remanente = 0) */}
                      <td className="px-3 py-2 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {agotado ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 print:text-black">
                              <AlertTriangle className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 print:hidden" />
                              Agotado en ruta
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

                      {/* 6. Precio Carga (Salida) */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatearBs(precioCarga)}
                      </td>

                      {/* 7. Precio Vigente Sucursal */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatearBs(precioActual)}
                        {difReval !== 0 && (
                          <span className={`block text-[10px] ${difReval > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
                            {difReval > 0 ? "+" : ""}{formatearBs(difReval)} Bs
                          </span>
                        )}
                      </td>

                      {/* 8. Subtotal Revalorizado (Bs) */}
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {formatearBs(subtotalReval)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              {/* PIE DE TABLA CON TOTALES CONSOLIDADOS */}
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
                      itemsFiltrados.reduce((acc, i) => acc + Number(i.cantidad_vendida || 0), 0)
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
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* 5. FIRMAS DE CONFORMIDAD EXCLUSIVAS PARA IMPRESIÓN */}
      {/* ============================================================== */}
      <div className="hidden print:grid grid-cols-2 gap-12 pt-16 mt-8 text-center text-xs">
        <div className="border-t border-black pt-2">
          <p className="font-bold text-black uppercase">Firma y Sello Chofer</p>
          <p className="text-[10px] text-slate-600 dark:text-slate-400">
            {choferSeleccionadoInfo?.NombreCompleto || "Conformidad Chofer de Reparto"}
          </p>
        </div>
        <div className="border-t border-black pt-2">
          <p className="font-bold text-black uppercase">Firma y Sello Supervisor de Despachos</p>
          <p className="text-[10px] text-slate-600 dark:text-slate-400">Control de Almacén y Rutas — Papelera Blanquita</p>
        </div>
      </div>
    </div>
  );
}
