import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Search,
  TrendingUp,
  TrendingDown,
  DollarSign,
  AlertCircle,
  Receipt,
  Landmark,
  ShieldCheck,
  Calendar,
  Factory,
  ExternalLink,
  Truck,
  Users,
  Wallet,
  CreditCard,
  Printer,
  Clock,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { useDebounceSearch } from "@/hooks/useDebounceSearch";
import {
  PageHeader,
  TabPills,
  KpiCard,
  KpiGrid,
  SectionCard,
  RefreshButton,
  StatusBadge,
  EstadoVacio,
  SkeletonMetrics,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  BuscarReporteGlobal,
  ObtenerDashboardEjecutivo,
  FirmarDocumentoGerencial,
  ListarFirmasHistorial,
  ConciliarBancoReferencial,
  ObtenerReporteConsolidadoPlanta,
} from "@/services/Gerencia/gerenciaService";

const PERIODOS_DISPONIBLES = [
  { dias: 7, label: "7D" },
  { dias: 15, label: "15D" },
  { dias: 30, label: "30D" },
];

function formatearMoneda(valor, moneda = "BOB") {
  const num = Number(valor || 0);
  const prefijo = moneda === "USD" ? "$us " : "Bs. ";
  return `${prefijo}${num.toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatearCompacto(valor) {
  const num = Number(valor || 0);
  if (Math.abs(num) >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (Math.abs(num) >= 1000) return `${(num / 1000).toFixed(1)}k`;
  return num.toFixed(0);
}

function formatearFechaCorta(fechaStr) {
  if (!fechaStr) return "";
  const partes = String(fechaStr).split("T")[0].split("-");
  if (partes.length === 3) {
    return `${partes[2]}/${partes[1]}`;
  }
  return String(fechaStr);
}

function normalizarDashboard(raw) {
  const d = raw || {};
  const ventasHoyMonto = Number(
    d.ventas_hoy?.monto ?? d.ventas_hoy_monto ?? d.kpis?.ventas_hoy_monto ?? 0
  );
  const ventasHoyCantidad = Number(
    d.ventas_hoy?.cantidad ?? d.ventas_hoy_cantidad ?? d.kpis?.ventas_hoy_cantidad ?? 0
  );
  const ventasHoyVar =
    d.ventas_hoy?.variacion_pct ??
    d.ventas_hoy_variacion_pct ??
    d.variacion_ventas_hoy_pct ??
    null;

  const ventasMesMonto = Number(
    d.ventas_mes?.monto ?? d.ventas_mes_monto ?? d.kpis?.ventas_mes_monto ?? 0
  );
  const ventasMesCantidad = Number(
    d.ventas_mes?.cantidad ?? d.ventas_mes_cantidad ?? 0
  );
  const ventasMesVar =
    d.ventas_mes?.variacion_pct ??
    d.ventas_mes_variacion_pct ??
    d.variacion_ventas_mes_pct ??
    null;
  const ticketPromedio = Number(
    d.ventas_mes?.ticket_promedio ??
      d.ticket_promedio_mes ??
      d.ticket_promedio ??
      (ventasMesCantidad > 0 ? ventasMesMonto / ventasMesCantidad : 0)
  );

  const bancosBob = Number(
    d.liquidez?.bancos_bob ?? d.saldos_bancarios_bob ?? d.saldos_bancarios_total ?? 0
  );
  const bancosUsd = Number(
    d.liquidez?.bancos_usd ?? d.saldos_bancarios_usd ?? 0
  );
  const cajaBob = Number(
    d.liquidez?.caja_bob ?? d.caja_actual_bob ?? d.saldo_caja_actual ?? 0
  );
  const liquidezTotalBob = Number(
    d.liquidez?.total_bob ?? d.liquidez_total_bob ?? bancosBob + cajaBob
  );

  const cxcSaldo = Number(
    d.cartera_cxc?.saldo_total ?? d.cuentas_cobrar_saldo_total ?? 0
  );
  const cxcMora = Number(
    d.cartera_cxc?.en_mora ?? d.cuentas_cobrar_en_mora ?? 0
  );
  const cxcMorosidadPct = Number(
    d.cartera_cxc?.morosidad_pct ??
      d.morosidad_pct ??
      (cxcSaldo > 0 ? (cxcMora / cxcSaldo) * 100 : 0)
  );

  const cxpSaldo = Number(
    d.cuentas_pagar?.saldo_total ?? d.cuentas_pagar_saldo_total ?? d.cxp_saldo_total ?? 0
  );
  const cxpVencida = Number(
    d.cuentas_pagar?.monto_vencido ??
      d.cuentas_pagar?.vencida ??
      d.cuentas_pagar_vencida ??
      d.cxp_vencida ??
      0
  );
  const cxpFacturas = Number(
    d.cuentas_pagar?.facturas_pendientes ?? d.cxp_facturas_pendientes ?? 0
  );

  const logisticaBlock = d.logistica_hoy || d.logistica || {};
  const paradasCompletadas = Number(
    logisticaBlock.paradas_completadas ?? d.paradas_completadas_hoy ?? 0
  );
  const paradasProgramadas = Number(
    logisticaBlock.paradas_programadas ?? d.paradas_programadas_hoy ?? 0
  );
  const efectividadLog = Number(
    logisticaBlock.efectividad_pct ??
      d.efectividad_logistica_pct ??
      (paradasProgramadas > 0 ? (paradasCompletadas / paradasProgramadas) * 100 : 0)
  );
  const recaudadoRuta = Number(
    logisticaBlock.recaudado_bob ?? logisticaBlock.recaudado ?? d.recaudado_ruta_hoy ?? 0
  );
  const rutasActivas = Number(logisticaBlock.rutas_activas ?? 0);

  const serieRaw = Array.isArray(d.ventas_diarias)
    ? d.ventas_diarias
    : Array.isArray(d.serie_ventas)
      ? d.serie_ventas
      : [];
  const ventasDiarias = serieRaw.map((item) => ({
    fecha: item.fecha || item.dia || item.label || "",
    monto: Number(item.monto ?? item.total ?? item.ventas ?? 0),
    cantidad: Number(item.cantidad ?? item.notas ?? 0),
  }));

  const flujoIngresos = Number(
    d.flujo_caja?.ingresos ?? d.flujo_caja?.total_ingresos ?? d.ingresos_periodo ?? 0
  );
  const flujoEgresos = Number(
    d.flujo_caja?.egresos ?? d.flujo_caja?.total_egresos ?? d.egresos_periodo ?? 0
  );
  const flujoNeto = Number(
    d.flujo_caja?.neto ?? d.flujo_caja?.flujo_neto ?? flujoIngresos - flujoEgresos
  );

  const pendBlock = d.pendientes_aprobacion || {};
  const pendientes = {
    valesCajaChica: Number(
      pendBlock.vales_caja_chica ?? d.vales_caja_chica_pendientes_cantidad ?? 0
    ),
    valesMonto: Number(
      pendBlock.vales_caja_chica_monto ?? d.vales_caja_chica_pendientes_monto ?? 0
    ),
    pedidosDistribuidores: Number(
      pendBlock.pedidos_distribuidores ?? d.pedidos_distribuidores_pendientes ?? 0
    ),
    documentosPorFirmar: Number(
      pendBlock.documentos_por_firmar ?? d.documentos_pendientes_firma ?? 0
    ),
    solicitudesCarga: Number(
      pendBlock.solicitudes_carga ?? d.solicitudes_carga_pendientes ?? 0
    ),
  };

  const comparativoSucursales = Array.isArray(d.comparativo_sucursales)
    ? d.comparativo_sucursales
    : [];

  const rrhhBlock = d.rrhh || {};
  const rrhh = {
    activos: Number(rrhhBlock.empleados_activos ?? rrhhBlock.TotalEmpleadosActivos ?? 0),
    asistenciasHoy: Number(rrhhBlock.asistencias_hoy ?? rrhhBlock.AsistenciasHoy ?? 0),
    faltasHoy: Number(rrhhBlock.faltas_hoy ?? rrhhBlock.FaltasHoy ?? 0),
    masaSalarial: Number(
      rrhhBlock.masa_salarial_mensual ?? rrhhBlock.MasaSalarialMensual ?? 0
    ),
  };

  return {
    fechaConsulta: d.fecha_consulta || d.fecha || new Date().toISOString().split("T")[0],
    ventasHoy: {
      monto: ventasHoyMonto,
      cantidad: ventasHoyCantidad,
      variacionPct: ventasHoyVar !== null && ventasHoyVar !== undefined ? Number(ventasHoyVar) : null,
    },
    ventasMes: {
      monto: ventasMesMonto,
      cantidad: ventasMesCantidad,
      variacionPct: ventasMesVar !== null && ventasMesVar !== undefined ? Number(ventasMesVar) : null,
      ticketPromedio,
    },
    liquidez: {
      bancosBob,
      bancosUsd,
      cajaBob,
      totalBob: liquidezTotalBob,
    },
    cxc: {
      saldoTotal: cxcSaldo,
      enMora: cxcMora,
      morosidadPct: cxcMorosidadPct,
    },
    cxp: {
      saldoTotal: cxpSaldo,
      vencida: cxpVencida,
      facturasPendientes: cxpFacturas,
    },
    logistica: {
      paradasCompletadas,
      paradasProgramadas,
      efectividadPct: efectividadLog,
      recaudadoRuta,
      rutasActivas,
    },
    ventasDiarias,
    flujoCaja: {
      ingresos: flujoIngresos,
      egresos: flujoEgresos,
      neto: flujoNeto,
    },
    pendientes,
    comparativoSucursales,
    rrhh,
    bancos: Array.isArray(d.bancos) ? d.bancos : [],
    alertas: Array.isArray(d.alertas) ? d.alertas : [],
    firmasRecientes: Array.isArray(d.firmas_recientes) ? d.firmas_recientes : [],
  };
}

function resolverAccionAlerta(alerta) {
  const ref = String(alerta?.codigo_referencia || alerta?.tipo || "").toUpperCase();
  if (ref.includes("CAJA_CHICA") || ref.includes("VALE")) {
    return { label: "Revisar Vales", href: "/contabilidad/aprobacion-caja-chica" };
  }
  if (ref.includes("COBRANZA") || ref.includes("MORA") || ref.includes("CXC")) {
    return { label: "Ir a Cobranzas", href: "/contabilidad/cuentas-cobrar" };
  }
  if (ref.includes("LOGISTICA") || ref.includes("RUTA") || ref.includes("CARGA")) {
    return { label: "Ir a Logística", href: "/logistica/inicio" };
  }
  if (ref.includes("CXP") || ref.includes("PROVEEDOR")) {
    return { label: "Ver Cuentas por Pagar", href: "/contabilidad/cuentas-pagar" };
  }
  if (ref.includes("DISTRIBUIDOR")) {
    return { label: "Ver Pedidos", href: "/logistica/pedidos-distribuidores" };
  }
  return null;
}

function BadgeVariacion({ valor, etiqueta = "vs anterior" }) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return null;
  const positivo = valor >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-mono tabular-nums font-semibold ${
        positivo
          ? "bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]"
          : "bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B]"
      }`}
    >
      {positivo ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {positivo ? `+${valor.toFixed(1)}%` : `${valor.toFixed(1)}%`} {etiqueta}
    </span>
  );
}

function GraficoVentasDiariasSVG({ datos = [], dias = 7 }) {
  const [activoIdx, setActivoIdx] = useState(null);

  if (!datos || datos.length === 0) {
    return (
      <EstadoVacio
        icono={<BarChart3 className="h-7 w-7 text-slate-500 dark:text-slate-400 stroke-[1.5]" />}
        titulo="Sin ventas registradas en el período"
        descripcion="No existen notas de venta emitidas para el rango de fechas seleccionado."
      />
    );
  }

  const totalPeriodo = datos.reduce((acc, d) => acc + (d.monto || 0), 0);
  const promedioDiario = datos.length > 0 ? totalPeriodo / datos.length : 0;
  const maxValor = Math.max(...datos.map((d) => d.monto || 0), promedioDiario, 1);

  const svgWidth = 560;
  const svgHeight = 200;
  const padLeft = 46;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 28;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;
  const step = chartW / datos.length;
  const barW = Math.max(8, Math.min(34, step * 0.62));
  const yProm = padTop + chartH - (promedioDiario / maxValor) * chartH;

  const puntoActivo = activoIdx !== null ? datos[activoIdx] : null;
  const etiquetaPaso = datos.length > 15 ? 4 : datos.length > 8 ? 2 : 1;

  return (
    <div className="space-y-2.5" data-testid="grafico-ventas-diarias">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#1C96C5] inline-block" />
            <span>Ventas ({dias}D):</span>
            <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatearMoneda(totalPeriodo)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 border-t-2 border-dashed border-amber-600 dark:border-amber-400 inline-block" />
            <span>Prom. diario:</span>
            <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatearMoneda(promedioDiario)}
            </strong>
          </span>
        </div>
        {puntoActivo && (
          <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100">
            {formatearFechaCorta(puntoActivo.fecha)}: {formatearMoneda(puntoActivo.monto)} ({puntoActivo.cantidad} notas)
          </span>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-48 select-none"
          role="img"
          aria-label={`Gráfico de tendencia de ventas diarias de los últimos ${dias} días`}
        >
          {/* Líneas guía horizontales */}
          {[0, 0.5, 1].map((ratio) => {
            const y = padTop + chartH - ratio * chartH;
            const val = maxValor * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[9px] font-mono"
                >
                  {formatearCompacto(val)}
                </text>
              </g>
            );
          })}

          {/* Línea de promedio diario */}
          <line
            x1={padLeft}
            y1={yProm}
            x2={svgWidth - padRight}
            y2={yProm}
            className="stroke-amber-600 dark:stroke-amber-400"
            strokeWidth="1.25"
            strokeDasharray="4 3"
          />

          {/* Barras */}
          {datos.map((d, idx) => {
            const h = Math.max(2, ((d.monto || 0) / maxValor) * chartH);
            const x = padLeft + idx * step + (step - barW) / 2;
            const y = padTop + chartH - h;
            const esActivo = activoIdx === idx;
            const mostrarLabel = idx % etiquetaPaso === 0 || idx === datos.length - 1;

            return (
              <g
                key={`${d.fecha}-${idx}`}
                tabIndex={0}
                role="button"
                aria-label={`${formatearFechaCorta(d.fecha)}: ${formatearMoneda(d.monto)}`}
                onMouseEnter={() => setActivoIdx(idx)}
                onMouseLeave={() => setActivoIdx(null)}
                onFocus={() => setActivoIdx(idx)}
                onBlur={() => setActivoIdx(null)}
                className="cursor-pointer focus:outline-none"
              >
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={h}
                  rx="2"
                  fill={esActivo ? "#157A9E" : "#1C96C5"}
                />
                {mostrarLabel && (
                  <text
                    x={x + barW / 2}
                    y={svgHeight - 8}
                    textAnchor="middle"
                    className="fill-slate-600 dark:fill-slate-400 text-[9px] font-mono"
                  >
                    {formatearFechaCorta(d.fecha)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function PanelFlujoCaja({ flujoCaja, pendientes, dias }) {
  const maxBarra = Math.max(flujoCaja.ingresos, flujoCaja.egresos, Math.abs(flujoCaja.neto), 1);
  const filasFlujo = [
    {
      label: `Ingresos (${dias}D)`,
      valor: flujoCaja.ingresos,
      pct: (flujoCaja.ingresos / maxBarra) * 100,
      barClass: "bg-[#15803D] dark:bg-[#4ADE80]",
      textClass: "text-[#15803D] dark:text-[#4ADE80]",
    },
    {
      label: `Egresos (${dias}D)`,
      valor: flujoCaja.egresos,
      pct: (flujoCaja.egresos / maxBarra) * 100,
      barClass: "bg-[#B91C1C] dark:bg-[#F87171]",
      textClass: "text-[#B91C1C] dark:text-[#F87171]",
    },
    {
      label: "Resultado Neto",
      valor: flujoCaja.neto,
      pct: (Math.abs(flujoCaja.neto) / maxBarra) * 100,
      barClass: flujoCaja.neto >= 0 ? "bg-[#1C96C5]" : "bg-[#B91C1C] dark:bg-[#F87171]",
      textClass:
        flujoCaja.neto >= 0
          ? "text-[#157A9E] dark:text-[#38BDF8]"
          : "text-[#B91C1C] dark:text-[#F87171]",
    },
  ];

  const itemsPendientes = [
    {
      label: "Vales Caja Chica",
      count: pendientes.valesCajaChica,
      detalle: pendientes.valesMonto > 0 ? formatearMoneda(pendientes.valesMonto) : null,
      href: "/contabilidad/aprobacion-caja-chica",
    },
    {
      label: "Pedidos Distribuidores",
      count: pendientes.pedidosDistribuidores,
      href: "/logistica/pedidos-distribuidores",
    },
    {
      label: "Documentos por Firmar",
      count: pendientes.documentosPorFirmar,
      href: "/gerencia/reportes",
    },
    {
      label: "Solicitudes de Carga",
      count: pendientes.solicitudesCarga,
      href: "/logistica/inicio",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {filasFlujo.map((f) => (
          <div key={f.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">{f.label}</span>
              <span className={`font-bold font-mono tabular-nums ${f.textClass}`}>
                {formatearMoneda(f.valor)}
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
              <div
                className={`h-2 rounded-sm ${f.barClass}`}
                style={{ width: `${Math.min(100, Math.max(f.valor > 0 ? 3 : 0, f.pct))}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
          Pendientes de Aprobación
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded">
          {itemsPendientes.map((item) => (
            <a
              key={item.label}
              href={item.href}
              className="px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150"
            >
              <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
              <span className="flex items-center gap-2 font-mono tabular-nums">
                {item.detalle && (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{item.detalle}</span>
                )}
                <span
                  className={`px-1.5 py-0.5 rounded border text-[11px] font-bold ${
                    item.count > 0
                      ? "bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border-[#FDE68A] dark:border-[#92400E]"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {item.count}
                </span>
              </span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DashboardGerencialDonOsvaldo({ usuario }) {
  const {
    sucursal,
    setSucursal,
    listoParaConsultar,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [seccion, setSeccion] = useState("resumen"); // resumen | bancos | planta | firmas
  const [periodoDias, setPeriodoDias] = useState(7);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [rawDashboard, setRawDashboard] = useState(null);
  const [ultimaActualizacion, setUltimaActualizacion] = useState("");

  // Buscador Numérico de 4 dígitos con Debounce de 250ms y AbortController
  const [resultadoBusqueda, setResultadoBusqueda] = useState(null);
  const [modalBusquedaOpen, setModalBusquedaOpen] = useState(false);

  const realizarBusquedaAsincrona = useCallback(
    async (termino, { signal }) => {
      const limpio = termino?.trim();
      if (!limpio || limpio.length < 3) return;
      try {
        const res = await BuscarReporteGlobal(limpio, sucursal, { signal });
        if (res) {
          setResultadoBusqueda(res);
          setModalBusquedaOpen(true);
        }
      } catch (err) {
        if (err?.name !== "AbortError" && !signal?.aborted) {
          // Silencioso durante escritura
        }
      }
    },
    [sucursal]
  );

  const {
    termino: codigoBusqueda,
    setTermino: setCodigoBusqueda,
    cargando: buscando,
  } = useDebounceSearch(realizarBusquedaAsincrona, 250);

  // Consolidación de Planta
  const [reportePlanta, setReportePlanta] = useState(null);
  const [cargandoPlanta, setCargandoPlanta] = useState(false);

  // Firmas de Gerencia (usa firmas_recientes inicialmente y carga completo bajo demanda)
  const [firmasCompletas, setFirmasCompletas] = useState(null);
  const [cargandoFirmas, setCargandoFirmas] = useState(false);
  const [modalFirmarOpen, setModalFirmarOpen] = useState(false);
  const [docParaFirmar, setDocParaFirmar] = useState(null);
  const [observacionFirma, setObservacionFirma] = useState("");
  const [firmando, setFirmando] = useState(false);

  // Conciliación Bancaria
  const [modalConciliarOpen, setModalConciliarOpen] = useState(false);
  const [bancoParaConciliar, setBancoParaConciliar] = useState(null);
  const [nuevoSaldoConciliado, setNuevoSaldoConciliado] = useState("");
  const [obsConciliacion, setObsConciliacion] = useState("");
  const [conciliando, setConciliando] = useState(false);

  const cargarDashboard = useCallback(
    async (forceRefresh = false) => {
      if (!listoParaConsultar) return;
      try {
        if (forceRefresh) {
          setRefrescando(true);
        } else {
          setCargando(true);
        }
        const data = await ObtenerDashboardEjecutivo(sucursal, {
          dias: periodoDias,
          forceRefresh,
        });
        setRawDashboard(data);
        const ahora = new Date();
        setUltimaActualizacion(
          `${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`
        );
      } catch (err) {
        toast.error("Error al cargar dashboard ejecutivo: " + (err?.message || "error de red"));
      } finally {
        setCargando(false);
        setRefrescando(false);
      }
    },
    [listoParaConsultar, sucursal, periodoDias]
  );

  useEffect(() => {
    if (!listoParaConsultar) return;
    cargarDashboard(false);
  }, [listoParaConsultar, cargarDashboard]);

  const dashboard = useMemo(() => normalizarDashboard(rawDashboard), [rawDashboard]);
  const firmasMostradas = firmasCompletas !== null ? firmasCompletas : dashboard.firmasRecientes;

  const handleBuscarCodigo = async (e) => {
    if (e) e.preventDefault();
    const codigo = codigoBusqueda.trim();
    if (!codigo) {
      toast.error("Ingrese un código numérico o identificador");
      return;
    }
    try {
      const res = await BuscarReporteGlobal(codigo, sucursal);
      if (res) {
        setResultadoBusqueda(res);
        setModalBusquedaOpen(true);
      } else {
        toast.error("No se encontraron documentos con el código ingresado");
      }
    } catch (err) {
      toast.error(err.message || "No se encontraron documentos");
    }
  };

  const cargarReportePlanta = async (forceRefresh = false) => {
    try {
      setCargandoPlanta(true);
      const data = await ObtenerReporteConsolidadoPlanta({ forceRefresh });
      setReportePlanta(data);
    } catch (err) {
      toast.error("Error al cargar consolidado de planta: " + err.message);
    } finally {
      setCargandoPlanta(false);
    }
  };

  const cargarFirmasCompletas = async (forceRefresh = false) => {
    try {
      setCargandoFirmas(true);
      const data = await ListarFirmasHistorial(30, { forceRefresh });
      setFirmasCompletas(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error("Error al cargar historial de firmas: " + (err?.message || ""));
    } finally {
      setCargandoFirmas(false);
    }
  };

  const handleFirmarDocumento = async () => {
    if (!docParaFirmar) return;
    try {
      setFirmando(true);
      await FirmarDocumentoGerencial({
        tipo_documento: docParaFirmar.tipo_documento,
        id_registro_documento: docParaFirmar.id_registro,
        codigo_referencia: docParaFirmar.codigo,
        observaciones:
          observacionFirma || "Autorizado y sellado por Don Osvaldo (Gerencia General)",
      });
      toast.success(`Documento ${docParaFirmar.codigo} firmado y autorizado`);
      setModalFirmarOpen(false);
      setModalBusquedaOpen(false);
      setObservacionFirma("");
      setFirmasCompletas(null);
      await cargarDashboard(true);
    } catch (err) {
      toast.error(err.message || "Error al registrar firma");
    } finally {
      setFirmando(false);
    }
  };

  const handleConciliarBanco = async (e) => {
    e.preventDefault();
    if (!bancoParaConciliar) return;
    const saldo = parseFloat(nuevoSaldoConciliado);
    if (Number.isNaN(saldo)) {
      toast.error("Ingrese un monto válido");
      return;
    }
    try {
      setConciliando(true);
      await ConciliarBancoReferencial(bancoParaConciliar.id_cuenta, {
        saldo_conciliado: saldo,
        observaciones: obsConciliacion || "Conciliación semanal manual",
      });
      toast.success(`Saldo conciliado de ${bancoParaConciliar.nombre_banco} actualizado`);
      setModalConciliarOpen(false);
      setObsConciliacion("");
      await cargarDashboard(true);
    } catch (err) {
      toast.error(err.message || "Error al conciliar banco");
    } finally {
      setConciliando(false);
    }
  };

  const tasaAsistencia =
    dashboard.rrhh.activos > 0
      ? Math.round((dashboard.rrhh.asistenciasHoy / dashboard.rrhh.activos) * 100)
      : 0;

  return (
    <div className="w-full space-y-4 print:bg-white print:text-black">
      <style>{`
        @media print {
          body { background: #ffffff !important; color: #000000 !important; }
          .print\\:hidden { display: none !important; }
        }
      `}</style>

      {/* 1. CABECERA EJECUTIVA */}
      <PageHeader
        titulo="Panel de Gerencia General"
        subtitulo="Consolidado ejecutivo de ventas, liquidez, cobranzas, logística y control."
        icono={ShieldCheck}
        badge={
          <Badge variant="brand" className="rounded text-xs font-semibold">
            DIRECCIÓN GENERAL
          </Badge>
        }
        permiteTodas={true}
        sucursal={sucursal}
        setSucursal={setSucursal}
        acciones={
          <div className="flex items-center gap-2 flex-wrap">
            {/* Selector de Período */}
            <div
              className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-800 p-0.5 print:hidden"
              role="group"
              aria-label="Selector de período"
            >
              {PERIODOS_DISPONIBLES.map((p) => {
                const activo = periodoDias === p.dias;
                return (
                  <button
                    key={p.dias}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => setPeriodoDias(p.dias)}
                    className={`h-7 px-2.5 text-xs font-mono font-semibold rounded transition-colors duration-150 cursor-pointer ${
                      activo
                        ? "bg-[#1C96C5] text-white"
                        : "bg-transparent text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <RefreshButton
              cargando={refrescando}
              disabled={cargando || refrescando}
              onClick={() => cargarDashboard(true)}
              className="print:hidden"
            />

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => typeof window !== "undefined" && window.print()}
              className="h-8 text-xs font-medium rounded border-slate-300 dark:border-slate-700 print:hidden"
            >
              <Printer className="h-3.5 w-3.5 mr-1.5" />
              Imprimir
            </Button>

            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700">
              <Calendar className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {dashboard.fechaConsulta}
              </span>
              {ultimaActualizacion && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-700 pl-2 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  Actualizado {ultimaActualizacion}
                </span>
              )}
            </div>
          </div>
        }
      />

      {/* 2. BUSCADOR GLOBAL 4 DÍGITOS + TABS */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3 print:hidden">
        <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="buscador-codigo"
              className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
            >
              <Search className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
              Buscar documento (código o N° de 4 dígitos):
            </label>
            <span className="text-xs text-slate-600 dark:text-slate-400 font-mono hidden sm:inline">
              Vales, notas de venta, abonos y pedidos
            </span>
          </div>

          <form onSubmit={handleBuscarCodigo} className="flex gap-2">
            <div className="relative flex-1">
              <input
                id="buscador-codigo"
                type="text"
                placeholder="N° de vale, nota o recibo (ej. 2208, 501)..."
                value={codigoBusqueda}
                onChange={(e) => setCodigoBusqueda(e.target.value)}
                className="w-full h-9 px-3 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 text-sm font-mono tabular-nums font-medium focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] focus:outline-none"
              />
            </div>
            <Button
              type="submit"
              disabled={buscando}
              className="h-9 px-4 bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium text-xs rounded border border-transparent shrink-0"
            >
              <Search className="h-3.5 w-3.5 mr-1.5" />
              {buscando ? "Buscando..." : "Buscar"}
            </Button>
          </form>
        </div>

        <TabPills
          className="mb-0 pb-0 border-b-0 pt-2 border-t border-slate-200 dark:border-slate-800"
          tabActiva={seccion}
          alCambiarTab={(id) => {
            setSeccion(id);
            if (id === "planta" && !reportePlanta) cargarReportePlanta(false);
          }}
          tabs={[
            { id: "resumen", label: "Resumen Ejecutivo" },
            { id: "bancos", label: "Bancos & Tesorería", count: dashboard.bancos.length },
            { id: "planta", label: "Consolidado Planta" },
            { id: "firmas", label: "Firmas & Gobierno", count: firmasMostradas.length },
          ]}
        />
      </div>

      {/* 3. SECCIÓN: RESUMEN EJECUTIVO */}
      {seccion === "resumen" && (
        <div className="space-y-4">
          {cargando ? (
            <SkeletonMetrics count={6} columnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3" />
          ) : (
            <KpiGrid columnas={3} className="sm:grid-cols-2 lg:grid-cols-3">
              {/* 1. Ventas Hoy */}
              <KpiCard
                titulo="Ventas Hoy"
                valor={formatearMoneda(dashboard.ventasHoy.monto)}
                icon={TrendingUp}
                variant="brand"
                subtexto={
                  <span className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono tabular-nums">
                      {dashboard.ventasHoy.cantidad} notas emitidas
                    </span>
                    <BadgeVariacion valor={dashboard.ventasHoy.variacionPct} etiqueta="vs ayer" />
                  </span>
                }
              />

              {/* 2. Ventas del Mes */}
              <KpiCard
                titulo="Ventas del Mes"
                valor={formatearMoneda(dashboard.ventasMes.monto)}
                icon={BarChart3}
                variant="default"
                subtexto={
                  <span className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono tabular-nums">
                      Ticket prom: {formatearMoneda(dashboard.ventasMes.ticketPromedio)}
                    </span>
                    <BadgeVariacion valor={dashboard.ventasMes.variacionPct} etiqueta="vs mes ant." />
                  </span>
                }
              />

              {/* 3. Liquidez Total */}
              <KpiCard
                titulo="Liquidez Total"
                valor={formatearMoneda(dashboard.liquidez.totalBob)}
                icon={Wallet}
                variant="emerald"
                subtexto={
                  <span className="font-mono tabular-nums">
                    Bancos {formatearMoneda(dashboard.liquidez.bancosBob)} · Caja{" "}
                    {formatearMoneda(dashboard.liquidez.cajaBob)}
                    {dashboard.liquidez.bancosUsd > 0
                      ? ` · ${formatearMoneda(dashboard.liquidez.bancosUsd, "USD")}`
                      : ""}
                  </span>
                }
              />

              {/* 4. Cartera por Cobrar */}
              <KpiCard
                titulo="Cartera por Cobrar"
                valor={formatearMoneda(dashboard.cxc.saldoTotal)}
                icon={DollarSign}
                variant={dashboard.cxc.enMora > 0 ? "red" : "default"}
                subtexto={
                  <span className="font-mono tabular-nums">
                    Mora: {formatearMoneda(dashboard.cxc.enMora)} ({dashboard.cxc.morosidadPct.toFixed(1)}%)
                  </span>
                }
              />

              {/* 5. Cuentas por Pagar */}
              <KpiCard
                titulo="Cuentas por Pagar"
                valor={formatearMoneda(dashboard.cxp.saldoTotal)}
                icon={CreditCard}
                variant={dashboard.cxp.vencida > 0 ? "amber" : "default"}
                subtexto={
                  <span className="font-mono tabular-nums">
                    Vencida: {formatearMoneda(dashboard.cxp.vencida)} · {dashboard.cxp.facturasPendientes} fact.
                  </span>
                }
              />

              {/* 6. Logística del Día */}
              <KpiCard
                titulo="Logística del Día"
                valor={`${dashboard.logistica.paradasCompletadas} / ${dashboard.logistica.paradasProgramadas} paradas`}
                icon={Truck}
                variant="sky"
                subtexto={
                  <span className="font-mono tabular-nums">
                    Efectividad {dashboard.logistica.efectividadPct.toFixed(0)}% · Recaudado{" "}
                    {formatearMoneda(dashboard.logistica.recaudadoRuta)}
                  </span>
                }
              />
            </KpiGrid>
          )}

          {/* ANALÍTICA VISUAL (2 PANELES LADO A LADO) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <SectionCard
              className="lg:col-span-7"
              titulo={`Tendencia de Ventas Diarias (${periodoDias}D)`}
              subtitulo="Evolución diaria de facturación y promedio del período"
              icono={BarChart3}
            >
              <GraficoVentasDiariasSVG datos={dashboard.ventasDiarias} dias={periodoDias} />
            </SectionCard>

            <SectionCard
              className="lg:col-span-5"
              titulo="Flujo de Caja & Pendientes"
              subtitulo={`Movimientos del período (${periodoDias}D) y autorizaciones en cola`}
              icono={Receipt}
            >
              <PanelFlujoCaja
                flujoCaja={dashboard.flujoCaja}
                pendientes={dashboard.pendientes}
                dias={periodoDias}
              />
            </SectionCard>
          </div>

          {/* COMPARATIVO MULTI-SUCURSAL (SUCRE VS POTOSÍ) */}
          {dashboard.comparativoSucursales.length > 0 && (
            <SectionCard
              titulo="Comparativo Multi-Sucursal (Sucre vs Potosí)"
              subtitulo="Desempeño comercial, cartera, rutas y caja por sede"
              icono={Building2}
              sinPaddingBody
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2">Sucursal</th>
                      <th className="px-3 py-2 text-right">Ventas Mes</th>
                      <th className="px-3 py-2 text-right">Participación</th>
                      <th className="px-3 py-2 text-right">Cartera CxC</th>
                      <th className="px-3 py-2 text-right">Rutas Hoy</th>
                      <th className="px-3 py-2 text-right">Caja Actual</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dashboard.comparativoSucursales.map((suc, idx) => {
                      const pct = Number(suc.participacion_pct ?? 0);
                      return (
                        <tr
                          key={suc.id_sucursal || suc.nombre || idx}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150"
                        >
                          <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                            {suc.nombre || suc.sucursal}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                            {formatearMoneda(suc.ventas_mes)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <div className="inline-flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden hidden sm:block">
                                <div
                                  className="h-1.5 bg-[#1C96C5]"
                                  style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                />
                              </div>
                              <span className="text-slate-700 dark:text-slate-300 font-semibold">
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatearMoneda(suc.cartera_cxc)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {Number(suc.rutas_hoy || 0)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                            {formatearMoneda(suc.caja_actual)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}

          {/* OPERATIVA RRHH + ALERTAS ACCIONABLES DE GERENCIA */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <SectionCard
              className="lg:col-span-5"
              titulo="Operativa de Personal (RRHH)"
              subtitulo="Asistencia del día y masa salarial mensual"
              icono={Users}
              acciones={
                <a
                  href="/rrhh/inicio"
                  className="text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline inline-flex items-center gap-0.5 print:hidden"
                >
                  Ver RRHH <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              }
            >
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Personal Activo</span>
                  <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {dashboard.rrhh.activos} colaboradores
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Asistencia Hoy</span>
                  <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                    {dashboard.rrhh.asistenciasHoy} / {dashboard.rrhh.activos} ({tasaAsistencia}%)
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Ausencias Hoy</span>
                  <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {dashboard.rrhh.faltasHoy}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Masa Salarial Mensual</span>
                  <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatearMoneda(dashboard.rrhh.masaSalarial)}
                  </span>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              className="lg:col-span-7"
              titulo="Alertas Accionables de Gerencia"
              subtitulo="Desvíos financieros, morosidad y solicitudes pendientes"
              icono={AlertCircle}
            >
              {dashboard.alertas.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 flex flex-col items-center gap-1.5">
                  <CheckCircle2 className="h-5 w-5 text-[#15803D] dark:text-[#4ADE80]" />
                  <span>Sin alertas críticas pendientes en la operación actual.</span>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded">
                  {dashboard.alertas.map((alt, idx) => {
                    const accion = resolverAccionAlerta(alt);
                    const sev = String(alt.severidad || "WARNING").toUpperCase();
                    const badgeEstado =
                      sev === "DANGER" ? "VENCIDO" : sev === "INFO" ? "INFORMATIVO" : "ALERTA";
                    return (
                      <div
                        key={idx}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <StatusBadge estado={badgeEstado} />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {alt.mensaje}
                            </p>
                            {alt.fecha && (
                              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {alt.fecha}
                              </span>
                            )}
                          </div>
                        </div>
                        {accion && (
                          <a
                            href={accion.href}
                            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 transition-colors duration-150 print:hidden"
                          >
                            {accion.label}
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* 4. SECCIÓN: BANCOS & TESORERÍA (0 LLAMADAS EXTRA) */}
      {seccion === "bancos" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Conciliación y Control de Cuentas Bancarias
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Cuentas referenciales y conciliación manual contra extracto bancario (BOB / USD)
              </p>
            </div>
            <RefreshButton
              cargando={refrescando}
              label="Actualizar Saldos"
              onClick={() => cargarDashboard(true)}
            />
          </div>

          {dashboard.bancos.length === 0 ? (
            <EstadoVacio
              icono={<Landmark className="h-7 w-7 text-slate-500 dark:text-slate-400 stroke-[1.5]" />}
              titulo="Sin cuentas bancarias disponibles"
              descripcion="No se encontraron cuentas referenciales activas para la sucursal seleccionada."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {dashboard.bancos.map((b) => {
                const moneda = b.moneda || b.Moneda || b.TipoMoneda || "BOB";
                return (
                  <div
                    key={b.id_cuenta}
                    className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-2.5">
                      <div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          {b.nombre_banco}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                          {b.numero_cuenta}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Badge variant="outline" className="rounded text-xs font-mono font-bold">
                          {moneda}
                        </Badge>
                        {b.sigla && (
                          <Badge variant="outline" className="rounded text-xs font-bold">
                            {b.sigla}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Propósito Operativo:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {String(b.proposito || "GENERAL").replace(/_/g, " ")}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Saldo en Sistema:</span>
                        <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                          {formatearMoneda(b.saldo_actual, moneda)}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                        <span>Saldo Conciliado:</span>
                        <span>{formatearMoneda(b.saldo_conciliado, moneda)}</span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums text-right">
                        Última conciliación:{" "}
                        {b.fecha_ultima_conciliacion
                          ? String(b.fecha_ultima_conciliacion).split("T")[0]
                          : "Pendiente"}
                      </div>
                    </div>

                    <Button
                      type="button"
                      onClick={() => {
                        setBancoParaConciliar(b);
                        setNuevoSaldoConciliado(String(b.saldo_conciliado || b.saldo_actual || ""));
                        setModalConciliarOpen(true);
                      }}
                      className="w-full h-8 bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium text-xs rounded border border-transparent"
                    >
                      Conciliar Saldo
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. SECCIÓN: CONSOLIDADO DE PLANTA (SOLO LECTURA, CACHE 120S) */}
      {seccion === "planta" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200">
                <Factory className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Consolidación Financiera de Inventario en Planta
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Inspección de Materias Primas y Producto Terminado en Sucre vía{" "}
                  <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    PlantaDataReader
                  </code>{" "}
                  (Solo Lectura)
                </p>
              </div>
            </div>

            <Button
              type="button"
              onClick={() => cargarReportePlanta(true)}
              disabled={cargandoPlanta}
              className="h-8 px-3 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium rounded shrink-0"
            >
              {cargandoPlanta ? "Leyendo Planta..." : "Actualizar Informe"}
            </Button>
          </div>

          {cargandoPlanta ? (
            <div className="p-12 text-center text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 font-mono">
              Cargando saldos físicos de planta en modo solo lectura...
            </div>
          ) : !reportePlanta ? (
            <EstadoVacio
              icono={<Factory className="h-7 w-7 text-slate-500 dark:text-slate-400 stroke-[1.5]" />}
              titulo="Sin informe cargado"
              descripcion='Presione "Actualizar Informe" para generar la consolidación financiera.'
            />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">
                    Total Materias Primas:
                  </span>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatearMoneda(reportePlanta.total_materias_primas_valor)}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">
                    Total Producto Terminado:
                  </span>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatearMoneda(reportePlanta.total_producto_terminado_valor)}
                  </div>
                </div>
                <div className="p-4 bg-[#F0FDF4] dark:bg-[#052E16] rounded border border-[#86EFAC] dark:border-[#166534] space-y-1">
                  <span className="text-xs font-bold text-[#15803D] dark:text-[#4ADE80] uppercase tracking-wider">
                    VALOR TOTAL ACTIVOS PLANTA:
                  </span>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                    {formatearMoneda(reportePlanta.total_valor_inventario_planta)}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 font-bold text-xs uppercase text-slate-700 dark:text-slate-200 tracking-wider">
                  I. Materias Primas en Almacén Fábrica (Bobinas y Rodelas)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2">Categoría</th>
                        <th className="px-3 py-2 text-right">Unidades</th>
                        <th className="px-3 py-2 text-right">Peso / Medida</th>
                        <th className="px-3 py-2 text-right">Costo Estimado</th>
                        <th className="px-3 py-2 text-right">Valor Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {reportePlanta.materias_primas?.map((mp, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                        >
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                            {mp.categoria}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {mp.cantidad_unidades}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {mp.peso_o_medida}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatearMoneda(mp.costo_unitario_estimado)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatearMoneda(mp.valor_total_estimado)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 font-bold text-xs uppercase text-slate-700 dark:text-slate-200 tracking-wider">
                  II. Producto Terminado en Fábrica Sucre
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2">Producto</th>
                        <th className="px-3 py-2">Presentación</th>
                        <th className="px-3 py-2">Tipo Contenedor</th>
                        <th className="px-3 py-2 text-right">Stock Disponible</th>
                        <th className="px-3 py-2 text-right">Costo Fábrica</th>
                        <th className="px-3 py-2 text-right">Valor Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {reportePlanta.producto_terminado?.map((pt, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                        >
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                            {pt.producto_nombre}
                          </td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                            {pt.presentacion_codigo}
                          </td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                            {pt.tipo_contenedor}
                          </td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {Number(pt.stock_paquetes).toFixed(0)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {formatearMoneda(pt.precio_referencial)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {formatearMoneda(pt.valor_total_estimado)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 text-center font-mono">
                {reportePlanta.nota_auditoria}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. SECCIÓN: HISTORIAL DE FIRMAS & GOBIERNO (INMEDIATA SIN LLAMADA EXTRA) */}
      {seccion === "firmas" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Historial de Autorizaciones y Firmas Digitales
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Registro auditable de aprobaciones emitidas por Gerencia General
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cargandoFirmas}
              onClick={() => cargarFirmasCompletas(true)}
              className="h-8 text-xs font-medium rounded"
            >
              {cargandoFirmas ? "Cargando..." : "Cargar historial completo (30)"}
            </Button>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2">Fecha y Hora</th>
                    <th className="px-3 py-2">Tipo Documento</th>
                    <th className="px-3 py-2">Código Referencia</th>
                    <th className="px-3 py-2">Firmado Por</th>
                    <th className="px-3 py-2">Observaciones</th>
                    <th className="px-3 py-2 text-center">Sello Digital</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {firmasMostradas.length === 0 ? (
                    <tr>
                      <td
                        colSpan="6"
                        className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono"
                      >
                        No hay firmas emitidas recientemente.
                      </td>
                    </tr>
                  ) : (
                    firmasMostradas.map((f, idx) => (
                      <tr
                        key={f.IdFirma || f.id_firma || idx}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                      >
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {(f.FechaFirma || f.fecha_firma || "")
                            .replace("T", " ")
                            .split(".")[0]}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                          {f.TipoDocumento || f.tipo_documento}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {f.CodigoReferencia ||
                            f.codigo_referencia ||
                            `ID-${f.IdRegistroDocumento || f.id_registro_documento}`}
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                          {f.NombreUsuario || f.firmado_por || "Gerencia General"}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                          {f.Observaciones || f.observaciones || "-"}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <StatusBadge estado="AUTORIZADO" variant="success" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL RESULTADO DE BÚSQUEDA GLOBAL */}
      <Dialog open={modalBusquedaOpen} onOpenChange={setModalBusquedaOpen}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Search className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Resultado de Búsqueda: &quot;{resultadoBusqueda?.codigo_buscado}&quot;
            </DialogTitle>
          </DialogHeader>

          {!resultadoBusqueda || resultadoBusqueda.documentos.length === 0 ? (
            <div className="py-8 text-center text-slate-600 dark:text-slate-400 text-xs font-mono">
              No se encontró ningún documento con el código o número ingresado.
            </div>
          ) : (
            <div className="space-y-3 pt-2">
              <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                Se encontraron {resultadoBusqueda.total_encontrados} documentos vinculados:
              </p>

              {resultadoBusqueda.documentos.map((doc, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 block">
                        {doc.codigo}
                      </span>
                      <h4 className="font-semibold text-xs text-slate-900 dark:text-slate-100">
                        {doc.titulo}
                      </h4>
                    </div>
                    <Badge variant="secondary" className="rounded text-xs font-semibold">
                      {doc.tipo_documento}
                    </Badge>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300">{doc.descripcion}</p>

                  <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-200 dark:border-slate-700">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-600 dark:text-slate-400">Estado:</span>
                      <StatusBadge estado={doc.estado} />
                    </div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatearMoneda(doc.monto)}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setDocParaFirmar(doc);
                        setModalFirmarOpen(true);
                      }}
                      className="flex-1 h-8 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium rounded gap-1.5"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      Firmar y Autorizar
                    </Button>
                    <a
                      href={doc.ruta_acceso}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-3 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded text-xs font-medium inline-flex items-center gap-1 text-slate-800 dark:text-slate-100 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                      Ver Detalle
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL FIRMA Y SELLO DIGITAL DE GERENCIA */}
      <Dialog open={modalFirmarOpen} onOpenChange={setModalFirmarOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Autorización y Firma Digital
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 text-xs pt-1">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded border border-slate-200 dark:border-slate-700 space-y-1">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block">
                DOCUMENTO A AUTORIZAR:
              </span>
              <span className="font-bold text-slate-900 dark:text-slate-100 text-sm block">
                {docParaFirmar?.codigo} - {docParaFirmar?.titulo}
              </span>
              <p className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Monto: {formatearMoneda(docParaFirmar?.monto)}
              </p>
            </div>

            <div>
              <label
                htmlFor="obs-firma"
                className="font-semibold text-slate-700 dark:text-slate-300 block mb-1"
              >
                Observaciones de Autorización:
              </label>
              <Input
                id="obs-firma"
                placeholder="Aprobado y autorizado formalmente por Gerencia General"
                value={observacionFirma}
                onChange={(e) => setObservacionFirma(e.target.value)}
                className="text-xs h-8 rounded"
              />
            </div>

            <Button
              type="button"
              onClick={handleFirmarDocumento}
              disabled={firmando}
              className="w-full h-9 bg-[#1C96C5] hover:bg-[#157A9E] text-white font-semibold text-xs rounded gap-1.5"
            >
              <ShieldCheck className="h-4 w-4" />
              {firmando ? "Registrando Firma..." : "Confirmar Autorización Ejecutiva"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL CONCILIACIÓN REFERENCIAL DE BANCO */}
      <Dialog open={modalConciliarOpen} onOpenChange={setModalConciliarOpen}>
        <DialogContent className="w-full sm:max-w-sm p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-800">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Conciliar {bancoParaConciliar?.nombre_banco}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleConciliarBanco} className="space-y-4 text-xs pt-1">
            <div>
              <label
                htmlFor="saldo-extracto"
                className="font-semibold text-slate-700 dark:text-slate-300 block mb-1"
              >
                Saldo Real según Extracto Bancario:
              </label>
              <Input
                id="saldo-extracto"
                type="number"
                step="0.01"
                value={nuevoSaldoConciliado}
                onChange={(e) => setNuevoSaldoConciliado(e.target.value)}
                required
                className="text-xs h-8 font-mono tabular-nums font-bold rounded"
              />
            </div>

            <div>
              <label
                htmlFor="obs-conciliacion"
                className="font-semibold text-slate-700 dark:text-slate-300 block mb-1"
              >
                Observación / Referencia Extracto:
              </label>
              <Input
                id="obs-conciliacion"
                placeholder="Extracto oficial emitido a fin de mes"
                value={obsConciliacion}
                onChange={(e) => setObsConciliacion(e.target.value)}
                className="text-xs h-8 rounded"
              />
            </div>

            <Button
              type="submit"
              disabled={conciliando}
              className="w-full h-9 bg-[#1C96C5] hover:bg-[#157A9E] text-white font-semibold text-xs rounded"
            >
              {conciliando ? "Guardando..." : "Asentar Conciliación"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
