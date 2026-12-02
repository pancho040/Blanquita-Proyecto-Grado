import React, { useState, useEffect } from "react";
import {
  Wallet,
  Landmark,
  Truck,
  Users,
  ShieldCheck,
  RefreshCw,
  Clock,
  ChevronRight,
  HandCoins,
  MapPin
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/stores/branchStore";
import { SkeletonBlock, SkeletonList } from "@/components/common/LoadingStates";
import { formatearMoneda } from "@/utils/moneda";

// Servicios
import { ObtenerAdminDashboardResumen } from "@/services/Gerencia/gerenciaService";

export default function DashboardGerencial({ usuario = null }) {
  const {
    sucursal,
    setSucursal,
    esMultisede,
    listoParaConsultar,
    sucursalesPermitidas
  } = usePaginaSucursal({
    permiteTodas: true,
    usuario
  });

  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [fechaActual, setFechaActual] = useState("");

  // Estados de datos
  const [kpisTesoreria, setKpisTesoreria] = useState(null);
  const [bancos, setBancos] = useState([]);
  const [caja, setCaja] = useState(null);
  const [cartera, setCartera] = useState(null);
  const [kpisCxP, setKpisCxP] = useState(null);
  const [rrhh, setRrhh] = useState(null);
  const [asignaciones, setAsignaciones] = useState([]);
  const [repartidores, setRepartidores] = useState([]);
  const [auditorias, setAuditorias] = useState([]);

  useEffect(() => {
    const f = new Intl.DateTimeFormat("es-BO", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date());
    setFechaActual(f.charAt(0).toUpperCase() + f.slice(1));
  }, []);

  const cargarDatosGenerales = async (forzar = false) => {
    if (!listoParaConsultar) return;
    if (forzar) {
      setRefrescando(true);
    } else {
      setCargando(true);
    }

    try {
      const sid = sucursal === "todas" ? null : Number(sucursal);
      const data = await ObtenerAdminDashboardResumen(sid, { forceRefresh: forzar });

      setKpisTesoreria(data?.kpis_tesoreria || null);
      setBancos(Array.isArray(data?.bancos) ? data.bancos : []);
      setCaja(data?.caja || null);
      setCartera(data?.cartera || null);
      setKpisCxP(data?.kpis_cxp || null);
      setRrhh(data?.rrhh || null);
      setAsignaciones(Array.isArray(data?.asignaciones) ? data.asignaciones : []);
      setRepartidores(Array.isArray(data?.repartidores) ? data.repartidores : []);
      setAuditorias(Array.isArray(data?.auditorias) ? data.auditorias : []);
    } catch (err) {
      console.error("Error al consolidar métricas gerenciales:", err);
      toast.error("Hubo un inconveniente al cargar algunas métricas generales.");
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  };

  useEffect(() => {
    if (listoParaConsultar) {
      cargarDatosGenerales();
    }
  }, [sucursal, listoParaConsultar]);

  // Cálculos consolidados
  const totalBancosBOB = bancos
    .filter((b) => (b.Moneda || b.TipoMoneda || "BOB") === "BOB")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  const totalBancosUSD = bancos
    .filter((b) => (b.Moneda || b.TipoMoneda) === "USD")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  const totalCajaFisica = parseFloat(
    caja?.SaldoActual ?? caja?.Detalle?.SaldoTeorico ?? caja?.TotalEfectivoActual ?? 0
  );
  const liquidezTotalBOB = totalBancosBOB + totalCajaFisica;

  const totalCarteraPendiente = parseFloat(cartera?.TotalPorCobrar || cartera?.SaldoPendienteTotal || 0);
  const totalCxPPendiente = parseFloat(
    kpisCxP?.TotalDeuda ?? kpisCxP?.TotalSaldoPendiente ?? kpisCxP?.TotalPorPagar ?? 0
  );

  const repartidoresEnCalle = repartidores.filter((r) => r.Estado === "EN_RUTA" || r.IdEstadoRepartidor === 2).length;
  const asignacionesHoy = asignaciones.length;
  const entregadasHoy = asignaciones.filter((a) => a.Estado === "ENTREGADO" || a.Completado).length;

  return (
    <div className="space-y-4">
      {/* 1. HEADER GERENCIAL CON PAGEHEADER Y BRANCHFILTER */}
      <PageHeader
        title="Panel Gerencial"
        subtitle={fechaActual}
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
          variant="outline"
          size="sm"
          onClick={() => cargarDatosGenerales(true)}
          disabled={refrescando || cargando}
          className="h-8 text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium rounded"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-slate-400 ${refrescando ? "animate-spin text-[#1C96C5]" : ""}`} />
          {refrescando ? "Sincronizando..." : "Actualizar datos"}
        </Button>
      </PageHeader>

      {/* 2. MATRIZ DE KPIS PRINCIPALES (4 PILARES) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* KPI 1: LIQUIDEZ CONSOLIDADA */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Liquidez Inmediata
              </span>
              <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${liquidezTotalBOB.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1 font-mono tabular-nums">
                <span>En Bancos: Bs. {totalBancosBOB.toLocaleString("es-BO", { maximumFractionDigits: 0 })}</span>
                {totalBancosUSD > 0 && (
                  <span className="text-[#15803D] dark:text-[#4ADE80] font-semibold">
                    {formatearMoneda(totalBancosUSD, "USD")}
                  </span>
                )}
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                Caja {caja?.Cerrado ? "Cerrada" : "Abierta"}: Bs. {totalCajaFisica.toFixed(2)}
              </span>
              <a href="/contabilidad/inicio" className="text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
                Tesorería <ChevronRight className="h-3 w-3 ml-0.5" />
              </a>
            </div>
          </CardContent>
        </Card>

        {/* KPI 2: CARTERA Y COBRANZAS */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Cuentas por Cobrar
              </span>
              <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                <HandCoins className="h-4 w-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${totalCarteraPendiente.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1 font-mono tabular-nums">
                <span>{cartera?.TotalClientesConDeuda || 0} clientes</span>
                <span className="text-[#B45309] dark:text-[#FBBF24] font-medium">
                  {cartera?.FacturasVencidas || 0} vencidas
                </span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                CxP: Bs. {totalCxPPendiente.toLocaleString("es-BO", { maximumFractionDigits: 0 })}
              </span>
              <a href="/contabilidad/cuentas-cobrar" className="text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
                Detalle <ChevronRight className="h-3 w-3 ml-0.5" />
              </a>
            </div>
          </CardContent>
        </Card>

        {/* KPI 3: OPERATIVA LOGÍSTICA */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Distribución Hoy
              </span>
              <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                <Truck className="h-4 w-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${asignacionesHoy} despachos`}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1 font-mono tabular-nums">
                <span>{repartidoresEnCalle} repartidores en ruta</span>
                <span className="text-[#15803D] dark:text-[#4ADE80] font-medium">
                  {entregadasHoy} concluidos
                </span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {repartidores.length} choferes de flota
              </span>
              <a href="/logistica/inicio" className="text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
                Logística <ChevronRight className="h-3 w-3 ml-0.5" />
              </a>
            </div>
          </CardContent>
        </Card>

        {/* KPI 4: RECURSOS HUMANOS */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
          <CardContent className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Fuerza Laboral
              </span>
              <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${rrhh?.TotalEmpleadosActivos || 0} activos`}
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1 font-mono tabular-nums">
                <span>{rrhh?.AsistenciasHoy || 0} marcaciones</span>
                <span className="text-slate-600 dark:text-slate-400">
                  {rrhh?.FaltasHoy || 0} ausencias
                </span>
              </div>
            </div>
            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {rrhh?.TotalTurnosConfigurados || 4} turnos fábrica
              </span>
              <a href="/rrhh/inicio" className="text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
                Personal <ChevronRight className="h-3 w-3 ml-0.5" />
              </a>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. BLOQUE CENTRAL EN 2 COLUMNAS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* COLUMNA IZQUIERDA: TESORERÍA & LOGÍSTICA */}
        <div className="space-y-4">
          {/* Posición Bancaria Detallada */}
          <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
            <CardHeader className="p-3.5 sm:px-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 uppercase tracking-wide">
                    <Landmark className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                    Posición Bancaria
                  </CardTitle>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Cuentas operativas de la empresa
                  </p>
                </div>
                <a href="/contabilidad/bancos">
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-700 dark:text-slate-300 rounded">
                    Ver todos
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {cargando ? (
                <div className="p-4">
                  <SkeletonList rows={4} />
                </div>
              ) : bancos.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                  No hay cuentas bancarias registradas.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {bancos.slice(0, 4).map((b) => (
                    <div key={b.IdCuentaBancaria || b.NumeroCuenta} className="p-3 sm:px-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {b.NombreBanco}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {b.TipoCuenta || "Cta. Corriente"} · N° {b.NumeroCuenta}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {(b.Moneda || b.TipoMoneda) === "USD" ? "$us " : "Bs. "}
                          {parseFloat(b.SaldoActual || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          {b.Moneda || b.TipoMoneda || "BOB"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Despachos y Flota en Ruta */}
          <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
            <CardHeader className="p-3.5 sm:px-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 uppercase tracking-wide">
                    <Truck className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                    Rastreo de Rutas y Despachos
                  </CardTitle>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Actividad de distribución del día
                  </p>
                </div>
                <a href="/logistica/asignaciones">
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-700 dark:text-slate-300 rounded">
                    Ver despachos
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {cargando ? (
                <div className="p-4">
                  <SkeletonList rows={4} />
                </div>
              ) : asignaciones.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                  No se han programado despachos para la fecha.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {asignaciones.slice(0, 4).map((a) => (
                    <div key={a.IdAsignacionRuta || Math.random()} className="p-3 sm:px-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                          <span>{a.Repartidor || a.NombreRepartidor || "Repartidor Asignado"}</span>
                          <Badge variant="outline" className="rounded text-xs font-mono tabular-nums">
                            {a.Placa || a.Vehiculo || "Vehículo"}
                          </Badge>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                          <span>{a.NombreRuta || a.Zona || "Ruta de distribución"}</span>
                        </div>
                      </div>
                      <div className="text-right space-y-1">
                        <Badge
                          variant={a.Estado === "ENTREGADO" || a.Completado ? "success" : "info"}
                          className="rounded text-xs font-medium"
                        >
                          {a.Estado || "EN RUTA"}
                        </Badge>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {a.TotalParadas ? `${a.ParadasCompletadas || 0}/${a.TotalParadas} paradas` : "En tránsito"}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* COLUMNA DERECHA: RECURSOS HUMANOS & AUDITORÍA */}
        <div className="space-y-4">
          {/* Estado de Recursos Humanos & Planta */}
          <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
            <CardHeader className="p-3.5 sm:px-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 uppercase tracking-wide">
                    <Users className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                    Capital Humano &amp; Jornada Laboral
                  </CardTitle>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Resumen del personal operativo y administrativo
                  </p>
                </div>
                <a href="/rrhh/inicio">
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-700 dark:text-slate-300 rounded">
                    Panel RRHH
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <span className="text-xs uppercase font-semibold text-slate-600 dark:text-slate-400 tracking-wider block">
                    Asistencia del Día
                  </span>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {rrhh?.AsistenciasHoy || 0} marcaciones
                  </div>
                  <p className="text-xs text-[#15803D] dark:text-[#4ADE80] font-mono tabular-nums font-medium">
                    {rrhh?.TotalEmpleadosActivos
                      ? `${Math.round(((rrhh.AsistenciasHoy || 0) / rrhh.TotalEmpleadosActivos) * 100)}% de cobertura hoy`
                      : "Jornada en curso"}
                  </p>
                </div>

                <div className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-1">
                  <span className="text-xs uppercase font-semibold text-slate-600 dark:text-slate-400 tracking-wider block">
                    Masa Salarial Mensual
                  </span>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    Bs. {parseFloat(rrhh?.MasaSalarialMensual || 0).toLocaleString("es-BO", { maximumFractionDigits: 0 })}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    Presupuesto base mensual
                  </p>
                </div>
              </div>

              <div className="p-3 rounded border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <Clock className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  <span>Turnos de Producción Configurados</span>
                </div>
                <span className="font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {rrhh?.TotalTurnosConfigurados || 4} horarios
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Registro de Auditoría y Seguridad Reciente */}
          <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 shadow-none">
            <CardHeader className="p-3.5 sm:px-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2 uppercase tracking-wide">
                    <ShieldCheck className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                    Auditoría de Operaciones Críticas
                  </CardTitle>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Modificaciones sensibles registradas en el sistema
                  </p>
                </div>
                <a href="/administracion/auditoria">
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-700 dark:text-slate-300 rounded">
                    Bitácora completa
                  </Button>
                </a>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {cargando ? (
                <div className="p-4">
                  <SkeletonList rows={4} />
                </div>
              ) : auditorias.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                  No hay registros de auditoría recientes.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditorias.slice(0, 5).map((log) => (
                    <div key={log.IdAuditLog || log.Id || Math.random()} className="p-2.5 sm:px-4 flex items-start justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {log.Detalle || log.Descripcion || `${log.Accion} en ${log.TablaAfectada}`}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
                          <span>{log.Usuario || log.NombreUsuario || "Usuario"}</span>
                          <span>·</span>
                          <span>{log.TablaAfectada || "Sistema"}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {log.FechaHora ? new Date(log.FechaHora).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" }) : "Hoy"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 4. ATRIBUTOS Y ACCESOS RÁPIDOS A MÓDULOS DE GESTIÓN */}
      <div className="pt-2">
        <div className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2.5">
          Módulos del Ecosistema Papelera Blanquita
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <a
            href="/contabilidad/inicio"
            className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors group flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Contabilidad</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Bancos, Caja &amp; Facturas</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
          </a>

          <a
            href="/logistica/inicio"
            className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors group flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <Truck className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Logística</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Rutas, Choferes &amp; Ventas</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
          </a>

          <a
            href="/rrhh/inicio"
            className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors group flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <Users className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Recursos Humanos</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Nómina &amp; Turnos</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
          </a>

          <a
            href="/administracion/auditoria"
            className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors group flex items-center justify-between"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Auditoría &amp; Roles</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Control de Accesos &amp; Logs</div>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
          </a>
        </div>
      </div>
    </div>
  );
}
