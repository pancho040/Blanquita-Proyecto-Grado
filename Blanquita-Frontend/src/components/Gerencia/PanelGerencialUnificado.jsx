import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  Wallet,
  Landmark,
  Truck,
  Users,
  FileSpreadsheet,
  RefreshCw,
  Download,
  Printer,
  AlertTriangle,
  Building2,
  Calendar,
  ArrowUpRight,
  Clock,
  CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { notificarError } from "@/utils/validators";
import { formatearMoneda } from "@/utils/moneda";
import {
  ObtenerAnaliticaTab,
  ConstruirUrlExportarAnalitica,
} from "@/services/Gerencia/gerenciaService";

const TABS = [
  { id: "resumen", label: "Resumen Ejecutivo", icon: BarChart3 },
  { id: "comercial", label: "Análisis Comercial", icon: TrendingUp },
  { id: "tesoreria", label: "Tesorería y Cartera", icon: Wallet },
  { id: "operaciones", label: "Logística y RR. HH.", icon: Truck },
  { id: "reportes", label: "Reportes Exportables", icon: FileSpreadsheet },
];

const PRESETS = [
  { id: "hoy", label: "Hoy", dias: 1 },
  { id: "7d", label: "7 días", dias: 7 },
  { id: "30d", label: "30 días", dias: 30 },
  { id: "mes", label: "Este mes", dias: null },
  { id: "90d", label: "90 días", dias: 90 },
];

const REPORTES_CATALOGO = [
  {
    tipo: "ventas",
    titulo: "Ventas diarias por sucursal",
    descripcion: "Notas emitidas, venta bruta, descuentos, venta neta, cobrado y mezcla Efectivo/QR/Crédito.",
  },
  {
    tipo: "productos",
    titulo: "Ranking comercial de productos",
    descripcion: "Volumen vendido y monto recaudado por producto y sucursal (sin bonificaciones de bandeo).",
  },
  {
    tipo: "cartera",
    titulo: "Cartera por cobrar y antigüedad (Aging)",
    descripcion: "Saldos pendientes por cliente, días de mora y clasificación en tramos 0-15, 16-30, 31-60 y >60 días.",
  },
  {
    tipo: "flujo_caja",
    titulo: "Flujo de caja por categoría",
    descripcion: "Ingresos y egresos activos agrupados por fecha, sucursal, categoría contable y método de pago.",
  },
  {
    tipo: "logistica",
    titulo: "Rendimiento logístico y rutas",
    descripcion: "Rutas asignadas, estado de cumplimiento, montos cobrados en campo, efectivo, QR y faltantes.",
  },
  {
    tipo: "rrhh",
    titulo: "Resumen de planillas de sueldos",
    descripcion: "Histórico mensual por sucursal con empleados, haber bruto, horas extra, deducciones y líquido pagable.",
  },
  {
    tipo: "cxp",
    titulo: "Cuentas por pagar a proveedores",
    descripcion: "Obligaciones pendientes por proveedor, fecha de recepción y alerta de vencimiento mayor a 30 días.",
  },
];

function hoyIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function sumarDiasIso(diasAtras) {
  const d = new Date();
  d.setDate(d.getDate() - diasAtras);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function primerDiaMesIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

function DeltaPill({ value, invert = false }) {
  if (value === null || value === undefined) {
    return <span className="text-[11px] text-slate-400 dark:text-slate-500">Sin base previa</span>;
  }
  const positivo = invert ? value <= 0 : value >= 0;
  const Icono = value >= 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${
        positivo
          ? "text-emerald-700 dark:text-emerald-400"
          : "text-red-700 dark:text-red-400"
      }`}
    >
      <Icono className="h-3 w-3" />
      {value > 0 ? `+${value}%` : `${value}%`} vs. anterior
    </span>
  );
}

function KpiTile({ label, value, sub, delta, invertDelta = false, tone = "default" }) {
  const valueClass =
    tone === "danger"
      ? "text-red-700 dark:text-red-400"
      : tone === "brand"
      ? "text-[#0E6E92] dark:text-[#38BDF8]"
      : "text-slate-900 dark:text-slate-100";

  return (
    <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4 flex flex-col justify-between gap-2">
      <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
      <div className={`text-xl font-bold tracking-tight tabular-nums ${valueClass}`}>{value}</div>
      <div className="flex items-center justify-between gap-2 min-h-[16px]">
        {delta !== undefined ? (
          <DeltaPill value={delta} invert={invertDelta} />
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{sub || ""}</span>
        )}
        {delta !== undefined && sub && (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{sub}</span>
        )}
      </div>
    </div>
  );
}

function EmptyBox({ text }) {
  return (
    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
      {text}
    </div>
  );
}

function SkeletonGrid() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[1, 2, 3, 4, 5].map((n) => (
          <div
            key={n}
            className="h-24 rounded border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 h-64 rounded border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900" />
        <div className="h-64 rounded border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900" />
      </div>
    </div>
  );
}

function GraficoSerieDiaria({ serie = [] }) {
  const [modo, setModo] = useState("ventas");
  const datos = useMemo(() => {
    if (!Array.isArray(serie) || serie.length === 0) return [];
    // Si hay mas de 31 dias, mostramos los ultimos 31 para legibilidad
    return serie.length > 35 ? serie.slice(-35) : serie;
  }, [serie]);

  if (datos.length === 0) {
    return <EmptyBox text="Sin movimientos registrados en el período seleccionado." />;
  }

  const maxVal = Math.max(
    1,
    ...datos.map((d) =>
      modo === "ventas"
        ? Number(d.ventas || 0)
        : Math.max(Number(d.ingresos || 0), Number(d.egresos || 0))
    )
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setModo("ventas")}
            className={`px-2.5 py-1 text-xs rounded border cursor-pointer transition-colors ${
              modo === "ventas"
                ? "bg-[#1C96C5] text-white border-[#1C96C5] font-medium"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            Ventas netas
          </button>
          <button
            type="button"
            onClick={() => setModo("flujo")}
            className={`px-2.5 py-1 text-xs rounded border cursor-pointer transition-colors ${
              modo === "flujo"
                ? "bg-[#1C96C5] text-white border-[#1C96C5] font-medium"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            Ingresos vs. Egresos
          </button>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
          {modo === "ventas" ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-[#1C96C5]" /> Ventas (Bs)
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" /> Ingresos
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-red-600" /> Egresos
              </span>
            </>
          )}
        </div>
      </div>

      <div className="h-48 flex items-end gap-1 pt-4 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        {datos.map((d) => {
          const fechaCorta = String(d.fecha || "").slice(5);
          if (modo === "ventas") {
            const val = Number(d.ventas || 0);
            const hPct = val > 0 ? Math.max(4, Math.round((val / maxVal) * 100)) : 1;
            return (
              <div
                key={d.fecha}
                className="flex-1 min-w-[14px] h-full flex flex-col justify-end items-center group relative"
                title={`${d.fecha}: ${formatearMoneda(val)}`}
              >
                <div
                  className="w-full max-w-[26px] rounded-t-xs bg-[#1C96C5] hover:bg-[#157A9E] transition-colors"
                  style={{ height: `${hPct}%` }}
                />
              </div>
            );
          }
          const ing = Number(d.ingresos || 0);
          const egr = Number(d.egresos || 0);
          const hIng = ing > 0 ? Math.max(3, Math.round((ing / maxVal) * 100)) : 1;
          const hEgr = egr > 0 ? Math.max(3, Math.round((egr / maxVal) * 100)) : 1;
          return (
            <div
              key={d.fecha}
              className="flex-1 min-w-[18px] h-full flex items-end justify-center gap-0.5"
              title={`${fechaCorta} · Ingresos: ${formatearMoneda(ing)} | Egresos: ${formatearMoneda(egr)}`}
            >
              <div className="w-2.5 rounded-t-xs bg-emerald-600" style={{ height: `${hIng}%` }} />
              <div className="w-2.5 rounded-t-xs bg-red-600" style={{ height: `${hEgr}%` }} />
            </div>
          );
        })}
      </div>

      <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        <span>{datos[0]?.fecha}</span>
        <span>Máx: {formatearMoneda(maxVal)}</span>
        <span>{datos[datos.length - 1]?.fecha}</span>
      </div>
    </div>
  );
}

export default function PanelGerencialUnificado({ usuario = null }) {
  const [tabActiva, setTabActiva] = useState("resumen");
  const [preset, setPreset] = useState("30d");
  const [fechaInicio, setFechaInicio] = useState(() => sumarDiasIso(29));
  const [fechaFin, setFechaFin] = useState(() => hoyIso());
  const [idSucursal, setIdSucursal] = useState("todas");

  const [sucursales, setSucursales] = useState([]);
  const [datosPorTab, setDatosPorTab] = useState({});
  const [errorPorTab, setErrorPorTab] = useState({});
  const [cargandoTab, setCargandoTab] = useState(true);
  const [refrescando, setRefrescando] = useState(false);

  const aplicarPreset = (p) => {
    setPreset(p.id);
    const fin = hoyIso();
    setFechaFin(fin);
    if (p.id === "mes") {
      setFechaInicio(primerDiaMesIso());
    } else {
      setFechaInicio(sumarDiasIso(Math.max(0, p.dias - 1)));
    }
  };

  const cargarTab = useCallback(
    async (tab, forceRefresh = false) => {
      if (tab === "reportes") {
        setCargandoTab(false);
        return;
      }
      if (forceRefresh) {
        setRefrescando(true);
      } else {
        setCargandoTab(true);
      }
      setErrorPorTab((prev) => ({ ...prev, [tab]: null }));
      try {
        const data = await ObtenerAnaliticaTab(tab, {
          fechaInicio,
          fechaFin,
          idSucursal,
          forceRefresh,
        });
        setDatosPorTab((prev) => ({ ...prev, [tab]: data }));
        if (tab === "resumen" && Array.isArray(data?.sucursales)) {
          setSucursales(data.sucursales);
        }
      } catch (err) {
        console.error(`Error cargando analitica (${tab}):`, err);
        const msg = notificarError(err, "cargar");
        setErrorPorTab((prev) => ({
          ...prev,
          [tab]: msg || "No se pudo cargar la información del panel gerencial.",
        }));
      } finally {
        setCargandoTab(false);
        setRefrescando(false);
      }
    },
    [fechaInicio, fechaFin, idSucursal]
  );

  // Cuando cambian filtros globales, limpiamos cache local de tabs inactivas y cargamos la activa
  useEffect(() => {
    setDatosPorTab({});
    setErrorPorTab({});
    cargarTab(tabActiva, false);
  }, [fechaInicio, fechaFin, idSucursal]);

  // Carga perezosa al cambiar de pestana
  useEffect(() => {
    if (tabActiva !== "reportes" && !datosPorTab[tabActiva]) {
      cargarTab(tabActiva, false);
    }
  }, [tabActiva]);

  const resumen = datosPorTab.resumen;
  const comercial = datosPorTab.comercial;
  const tesoreria = datosPorTab.tesoreria;
  const operaciones = datosPorTab.operaciones;

  const descargarReporte = (tipo) => {
    const url = ConstruirUrlExportarAnalitica(tipo, { fechaInicio, fechaFin, idSucursal });
    window.open(url, "_blank");
  };

  return (
    <div className="space-y-4">
      {/* Encabezado y controles globales */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Panel Gerencial y Análisis de Datos
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Indicadores consolidados de ventas, tesorería, cartera, logística y recursos humanos
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Selector dinamico de sucursal */}
            <div className="inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 rounded px-2.5 h-8 bg-white dark:bg-slate-900">
              <Building2 className="h-3.5 w-3.5 text-slate-500" />
              <select
                aria-label="Filtrar por sucursal"
                value={idSucursal}
                onChange={(e) => setIdSucursal(e.target.value)}
                className="text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
              >
                <option value="todas" className="dark:bg-slate-900">
                  Todas las sucursales
                </option>
                {sucursales.map((s) => (
                  <option key={s.id} value={String(s.id)} className="dark:bg-slate-900">
                    {s.nombre}
                  </option>
                ))}
              </select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refrescando || cargandoTab}
              onClick={() => cargarTab(tabActiva, true)}
              className="h-8 text-xs cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refrescando ? "animate-spin" : ""}`} />
              Actualizar
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              className="h-8 text-xs cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimir
            </Button>
          </div>
        </div>

        {/* Barra de rango de fechas */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1 flex-wrap">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => aplicarPreset(p)}
                className={`px-2.5 py-1 text-xs rounded border cursor-pointer transition-colors ${
                  preset === p.id
                    ? "bg-[#1C96C5] text-white border-[#1C96C5] font-medium"
                    : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              aria-label="Fecha de inicio"
              value={fechaInicio}
              onChange={(e) => {
                setPreset("custom");
                setFechaInicio(e.target.value);
              }}
              className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              aria-label="Fecha de fin"
              value={fechaFin}
              onChange={(e) => {
                setPreset("custom");
                setFechaFin(e.target.value);
              }}
              className="h-7 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Navegacion por pestanas */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t) => {
          const Icono = t.icon;
          const activa = tabActiva === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTabActiva(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                activa
                  ? "border-[#1C96C5] text-[#0E6E92] dark:text-[#38BDF8]"
                  : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Icono className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* CONTENIDO DE CADA PESTANA */}
      {cargandoTab && tabActiva !== "reportes" && !datosPorTab[tabActiva] ? (
        <SkeletonGrid />
      ) : null}

      {!cargandoTab && tabActiva !== "reportes" && !datosPorTab[tabActiva] && errorPorTab[tabActiva] ? (
        <div className="bg-white dark:bg-[#0F172A] border border-red-200 dark:border-red-900/60 rounded p-6 flex flex-col items-center justify-center text-center gap-3">
          <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400" />
          <div className="space-y-1 max-w-md">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No se pudieron cargar los datos de esta vista
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {errorPorTab[tabActiva]}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => cargarTab(tabActiva, true)}
            className="h-8 text-xs cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      ) : null}

      {/* 1. RESUMEN EJECUTIVO */}
      {tabActiva === "resumen" && resumen && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiTile
              label="Ventas netas"
              value={formatearMoneda(resumen.kpis.ventas_netas)}
              delta={resumen.kpis.ventas_variacion_pct}
              sub={`${resumen.kpis.cantidad_notas} notas`}
              tone="brand"
            />
            <KpiTile
              label="Cobranza en ventas"
              value={formatearMoneda(resumen.kpis.cobranza_ventas)}
              delta={resumen.kpis.cobranza_variacion_pct}
            />
            <KpiTile
              label="Liquidez total (BOB)"
              value={formatearMoneda(resumen.kpis.liquidez_total_bob)}
              sub={`Bancos ${formatearMoneda(resumen.kpis.bancos_bob)} · Caja ${formatearMoneda(resumen.kpis.saldo_caja)}`}
            />
            <KpiTile
              label="Cartera vencida (>15d)"
              value={formatearMoneda(resumen.kpis.cartera_mora)}
              sub={`${resumen.kpis.clientes_mora} clientes · Total ${formatearMoneda(resumen.kpis.cartera_pendiente)}`}
              tone={resumen.kpis.cartera_mora > 0 ? "danger" : "default"}
            />
            <KpiTile
              label="Egresos de caja"
              value={formatearMoneda(resumen.kpis.egresos_caja)}
              delta={resumen.kpis.egresos_variacion_pct}
              invertDelta
              sub={`CxP: ${formatearMoneda(resumen.kpis.cxp_pendiente)}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Evolución diaria del período
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {resumen.periodo.fecha_inicio} al {resumen.periodo.fecha_fin}
                </span>
              </div>
              <GraficoSerieDiaria serie={resumen.serie_diaria} />
            </div>

            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4 flex flex-col gap-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Alertas y focos de atención
              </h2>
              {resumen.alertas.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 py-6">
                  <CheckCircle2 className="h-4 w-4" />
                  Sin alertas pendientes en este período.
                </div>
              ) : (
                <div className="space-y-2">
                  {resumen.alertas.map((a, idx) => (
                    <a
                      key={idx}
                      href={a.ruta}
                      className="flex items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            a.nivel === "danger"
                              ? "text-red-600 dark:text-red-400"
                              : a.nivel === "warning"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-[#1C96C5]"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-snug">
                            {a.titulo}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                            {formatearMoneda(a.valor)}
                          </div>
                        </div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    </a>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Saldos bancarios ({resumen.bancos.length})
                </div>
                <div className="space-y-1.5">
                  {resumen.bancos.map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400 truncate">{b.banco}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {b.moneda === "USD" ? `$us ${Number(b.saldo).toFixed(2)}` : formatearMoneda(b.saldo)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Comparativo dinamico entre todas las sucursales + Auditoria reciente */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Comparativo por sucursal
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {resumen.comparativo_sucursales.length} sucursales activas
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                      <th className="py-2 pr-3 font-medium">Sucursal</th>
                      <th className="py-2 px-2 font-medium text-right">Notas</th>
                      <th className="py-2 px-2 font-medium text-right">Ventas</th>
                      <th className="py-2 px-2 font-medium text-right">Cobrado</th>
                      <th className="py-2 px-2 font-medium text-right">Cartera</th>
                      <th className="py-2 pl-2 font-medium text-right">Mora</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {resumen.comparativo_sucursales.map((s) => (
                      <tr key={s.id_sucursal}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {s.nombre}
                          <span className="block text-[11px] font-normal text-slate-500">{s.ciudad}</span>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {s.notas}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatearMoneda(s.ventas)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatearMoneda(s.cobrado)}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatearMoneda(s.cartera_pendiente)}
                        </td>
                        <td className="py-2.5 pl-2 text-right tabular-nums text-red-700 dark:text-red-400">
                          {formatearMoneda(s.cartera_mora)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Actividad reciente
                </h2>
                <a
                  href="/administracion/auditoria"
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline"
                >
                  Ver auditoría
                </a>
              </div>
              {resumen.auditoria.length === 0 ? (
                <EmptyBox text="Sin eventos recientes." />
              ) : (
                <div className="space-y-2">
                  {resumen.auditoria.slice(0, 6).map((a) => (
                    <div
                      key={a.id}
                      className="text-xs pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {a.accion} · {a.tabla}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0 inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {String(a.fecha_hora || "").slice(5, 16).replace("T", " ")}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {a.usuario || "Sistema"}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. ANALISIS COMERCIAL */}
      {tabActiva === "comercial" && comercial && (
        <div className="space-y-4">
          {/* Mezcla de pago */}
          {(() => {
            const mp = comercial.mezcla_pago || {};
            const total = Math.max(1, Number(mp.efectivo || 0) + Number(mp.qr || 0) + Number(mp.credito || 0));
            const pEf = Math.round((Number(mp.efectivo || 0) / total) * 100);
            const pQr = Math.round((Number(mp.qr || 0) / total) * 100);
            const pCr = Math.round((Number(mp.credito || 0) / total) * 100);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <KpiTile label="Ventas en efectivo" value={formatearMoneda(mp.efectivo || 0)} sub={`${pEf}% del total`} />
                <KpiTile label="Ventas por QR" value={formatearMoneda(mp.qr || 0)} sub={`${pQr}% del total`} tone="brand" />
                <KpiTile label="Ventas a crédito" value={formatearMoneda(mp.credito || 0)} sub={`${pCr}% del total`} />
              </div>
            );
          })()}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top productos con Pareto */}
            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Top productos (Análisis Pareto)
                </h2>
                <button
                  type="button"
                  onClick={() => descargarReporte("productos")}
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
              {comercial.top_productos.length === 0 ? (
                <EmptyBox text="Sin ventas de productos en el período." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Producto</th>
                        <th className="py-2 px-2 font-medium text-right">Cant.</th>
                        <th className="py-2 px-2 font-medium text-right">Monto</th>
                        <th className="py-2 pl-2 font-medium text-right">Acum.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {comercial.top_productos.map((p, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                            {p.producto}
                            <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded mt-1 overflow-hidden">
                              <div
                                className="h-full bg-[#1C96C5]"
                                style={{ width: `${Math.min(100, p.participacion_pct)}%` }}
                              />
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {Number(p.cantidad).toLocaleString("es-BO")}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatearMoneda(p.monto)}
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums text-slate-500">
                            {p.pareto_acumulado_pct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Top clientes */}
            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Principales clientes del período
              </h2>
              {comercial.top_clientes.length === 0 ? (
                <EmptyBox text="Sin ventas a clientes en el período." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Cliente</th>
                        <th className="py-2 px-2 font-medium text-right">Notas</th>
                        <th className="py-2 px-2 font-medium text-right">Comprado</th>
                        <th className="py-2 pl-2 font-medium text-right">Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {comercial.top_clientes.map((c, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200 truncate max-w-[180px]">
                            {c.cliente}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {c.notas}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatearMoneda(c.monto_ventas)}
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums text-red-700 dark:text-red-400">
                            {Number(c.saldo_pendiente) > 0 ? formatearMoneda(c.saldo_pendiente) : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Rendimiento por vendedor / chofer */}
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Rendimiento por vendedor / repartidor
            </h2>
            {comercial.vendedores.length === 0 ? (
              <EmptyBox text="Sin registros de vendedores en el período." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                      <th className="py-2 pr-3 font-medium">Responsable</th>
                      <th className="py-2 px-2 font-medium text-right">Notas</th>
                      <th className="py-2 px-2 font-medium text-right">Venta neta</th>
                      <th className="py-2 px-2 font-medium text-right">Cobrado</th>
                      <th className="py-2 pl-2 font-medium text-right">% Cobranza</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {comercial.vendedores.map((v, idx) => {
                      const pct =
                        Number(v.monto_ventas) > 0
                          ? Math.round((Number(v.cobrado) / Number(v.monto_ventas)) * 100)
                          : 0;
                      return (
                        <tr key={idx}>
                          <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">{v.vendedor}</td>
                          <td className="py-2 px-2 text-right tabular-nums">{v.notas}</td>
                          <td className="py-2 px-2 text-right tabular-nums font-semibold">
                            {formatearMoneda(v.monto_ventas)}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatearMoneda(v.cobrado)}
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums">{pct}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. TESORERIA Y CARTERA (AGING) */}
      {tabActiva === "tesoreria" && tesoreria && (
        <div className="space-y-4">
          {/* 4 tramos de antiguedad de cartera */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {tesoreria.aging_cartera.map((a, i) => (
              <KpiTile
                key={a.tramo}
                label={`Cartera ${a.tramo}`}
                value={formatearMoneda(a.monto)}
                sub={`${a.cuentas} cuentas`}
                tone={i >= 2 && a.monto > 0 ? "danger" : i === 0 ? "brand" : "default"}
              />
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top clientes con saldo pendiente */}
            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Mayores saldos por cobrar
                </h2>
                <button
                  type="button"
                  onClick={() => descargarReporte("cartera")}
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
              {tesoreria.top_morosos.length === 0 ? (
                <EmptyBox text="No existen cuentas por cobrar pendientes." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Cliente</th>
                        <th className="py-2 px-2 font-medium">Sucursal</th>
                        <th className="py-2 px-2 font-medium text-right">Máx. días</th>
                        <th className="py-2 pl-2 font-medium text-right">Saldo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {tesoreria.top_morosos.map((m, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                            {m.cliente_nombre}
                          </td>
                          <td className="py-2 px-2 text-slate-500 dark:text-slate-400">{m.sucursal_nombre}</td>
                          <td
                            className={`py-2 px-2 text-right tabular-nums ${
                              m.max_dias > 15 ? "text-red-700 dark:text-red-400 font-semibold" : "text-slate-600"
                            }`}
                          >
                            {m.max_dias} d
                          </td>
                          <td className="py-2 pl-2 text-right tabular-nums font-semibold">
                            {formatearMoneda(m.saldo_total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Flujo de caja por categoria */}
            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Flujo de caja por categoría
                </h2>
                <button
                  type="button"
                  onClick={() => descargarReporte("flujo_caja")}
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
              {tesoreria.flujo_categorias.length === 0 ? (
                <EmptyBox text="Sin movimientos de caja en este período." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Categoría</th>
                        <th className="py-2 px-2 font-medium">Tipo</th>
                        <th className="py-2 px-2 font-medium text-right">Movs.</th>
                        <th className="py-2 pl-2 font-medium text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {tesoreria.flujo_categorias.map((c, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">{c.categoria}</td>
                          <td className="py-2 px-2">
                            <span
                              className={`text-[11px] font-medium ${
                                c.tipo_movimiento === "Ingreso"
                                  ? "text-emerald-700 dark:text-emerald-400"
                                  : "text-red-700 dark:text-red-400"
                              }`}
                            >
                              {c.tipo_movimiento}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums">{c.movimientos}</td>
                          <td className="py-2 pl-2 text-right tabular-nums font-semibold">
                            {formatearMoneda(c.monto)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Cuentas por pagar a proveedores */}
          <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cuentas por pagar pendientes por proveedor
              </h2>
              <button
                type="button"
                onClick={() => descargarReporte("cxp")}
                className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="h-3 w-3" /> CSV
              </button>
            </div>
            {tesoreria.cxp_proveedores.length === 0 ? (
              <EmptyBox text="No hay cuentas por pagar pendientes." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                      <th className="py-2 pr-2 font-medium">Proveedor</th>
                      <th className="py-2 px-2 font-medium">Sucursal</th>
                      <th className="py-2 px-2 font-medium text-right">Docs.</th>
                      <th className="py-2 px-2 font-medium text-right">Vencidos &gt;30d</th>
                      <th className="py-2 pl-2 font-medium text-right">Saldo pendiente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {tesoreria.cxp_proveedores.map((p, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                          {p.proveedor_nombre}
                        </td>
                        <td className="py-2 px-2 text-slate-500">{p.sucursal_nombre}</td>
                        <td className="py-2 px-2 text-right tabular-nums">{p.documentos}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-red-700 dark:text-red-400">
                          {p.vencidos}
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums font-semibold">
                          {formatearMoneda(p.saldo_pendiente)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. LOGISTICA Y RRHH */}
      {tabActiva === "operaciones" && operaciones && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile
              label="Cumplimiento de rutas"
              value={`${operaciones.logistica_kpis.tasa_cumplimiento_pct || 0}%`}
              sub={`${operaciones.logistica_kpis.completadas || 0} de ${operaciones.logistica_kpis.total_rutas || 0} rutas`}
              tone="brand"
            />
            <KpiTile
              label="Cobrado en rutas"
              value={formatearMoneda(operaciones.logistica_kpis.cobrado_total || 0)}
              sub={`Faltantes: ${formatearMoneda(operaciones.logistica_kpis.faltantes_total || 0)}`}
            />
            <KpiTile
              label="Faltas y atrasos (RR. HH.)"
              value={`${operaciones.asistencia_kpis.faltas || 0} / ${operaciones.asistencia_kpis.atrasos || 0}`}
              sub={`${operaciones.asistencia_kpis.minutos_atraso || 0} min atraso`}
            />
            <KpiTile
              label="Horas extra registradas"
              value={`${Number(operaciones.asistencia_kpis.horas_extra || 0).toFixed(1)} h`}
              sub={`${operaciones.asistencia_kpis.registros || 0} marcaciones`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Rutas recientes
                </h2>
                <button
                  type="button"
                  onClick={() => descargarReporte("logistica")}
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
              {operaciones.rutas_recientes.length === 0 ? (
                <EmptyBox text="Sin rutas registradas en el período." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Fecha</th>
                        <th className="py-2 px-2 font-medium">Ruta / Repartidor</th>
                        <th className="py-2 px-2 font-medium">Estado</th>
                        <th className="py-2 pl-2 font-medium text-right">Cobrado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {operaciones.rutas_recientes.map((r, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 tabular-nums text-slate-500">{r.fecha}</td>
                          <td className="py-2 px-2">
                            <div className="font-medium text-slate-800 dark:text-slate-200">{r.nombre_ruta}</div>
                            <div className="text-[11px] text-slate-500">{r.repartidor_nombre} · {r.sucursal_nombre}</div>
                          </td>
                          <td className="py-2 px-2 text-[11px]">{r.estado_ruta}</td>
                          <td className="py-2 pl-2 text-right tabular-nums font-semibold">
                            {formatearMoneda(r.cobrado_ruta)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Histórico de planillas de nómina
                </h2>
                <button
                  type="button"
                  onClick={() => descargarReporte("rrhh")}
                  className="text-[11px] font-medium text-[#0E6E92] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> CSV
                </button>
              </div>
              {operaciones.planillas.length === 0 ? (
                <EmptyBox text="Sin planillas generadas." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-2 font-medium">Período</th>
                        <th className="py-2 px-2 font-medium">Sucursal</th>
                        <th className="py-2 px-2 font-medium text-right">Pers.</th>
                        <th className="py-2 pl-2 font-medium text-right">Líquido</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {operaciones.planillas.map((pl, idx) => (
                        <tr key={idx}>
                          <td className="py-2 pr-2 tabular-nums font-medium">
                            {pl.mes}/{pl.anio}
                          </td>
                          <td className="py-2 px-2 text-slate-600 dark:text-slate-300">
                            {pl.sucursal_nombre}
                            <span className="block text-[10px] text-slate-400">
                              {pl.aprobada ? "Aprobada" : "Borrador"}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums">{pl.total_empleados}</td>
                          <td className="py-2 pl-2 text-right tabular-nums font-semibold">
                            {formatearMoneda(pl.total_liquido)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. CENTRO DE REPORTES EXPORTABLES */}
      {tabActiva === "reportes" && (
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Exportación directa de reportes (Excel / CSV)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cada descarga aplica automáticamente el rango de fechas ({fechaInicio} a {fechaFin}) y la sucursal seleccionada.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {REPORTES_CATALOGO.map((rep) => (
              <div
                key={rep.tipo}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {rep.titulo}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {rep.descripcion}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  onClick={() => descargarReporte(rep.tipo)}
                  className="h-8 text-xs shrink-0 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Descargar CSV
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
