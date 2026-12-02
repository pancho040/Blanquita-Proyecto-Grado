import React, { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Wallet,
  Landmark,
  HandCoins,
  Layers,
  Clock,
  RefreshCw,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SkeletonBlock, SkeletonList } from "@/components/common/LoadingStates";
import { formatearMoneda } from "@/utils/moneda";
import { toast } from "sonner";

import {
  ObtenerInicioContableResumen,
} from "@/services/Contabilidad/tesoreriaService";

export default function InicioContador({ usuario }) {
  const { sucursal, setSucursal, sucursalesPermitidas, esMultisede, cargando: cargandoAlcance } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [cajaActual, setCajaActual] = useState(null);
  const [bancos, setBancos] = useState([]);
  const [movimientosRecientes, setMovimientosRecientes] = useState([]);
  const [cartera, setCartera] = useState(null);
  const [cxp, setCxp] = useState(null);
  const [fechaActual, setFechaActual] = useState("");

  const cargarDashboard = useCallback(async (forzar = false) => {
    if (forzar) {
      setRefrescando(true);
    } else {
      setCargando(true);
    }

    try {
      const sidFiltro = sucursal === "todas" ? null : sucursal;
      const sidCaja = sucursal && sucursal !== "todas" ? sucursal : "1";

      const data = await ObtenerInicioContableResumen({
        idSucursal: sidFiltro,
        idCaja: sidCaja,
        limitMovs: 7,
        forceRefresh: forzar,
      });

      setCajaActual(data?.caja_actual || null);
      setBancos(Array.isArray(data?.bancos) ? data.bancos : []);
      setMovimientosRecientes(Array.isArray(data?.movimientos_recientes) ? data.movimientos_recientes : []);
      setCartera(data?.cartera || null);
      setCxp(data?.cxp || null);
    } catch (err) {
      console.error("Error al cargar dashboard contable:", err);
      toast.error("Error al sincronizar datos contables.");
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, [sucursal]);

  useEffect(() => {
    const f = new Intl.DateTimeFormat("es-BO", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date());
    setFechaActual(f.charAt(0).toUpperCase() + f.slice(1));
  }, []);

  useEffect(() => {
    if (!cargandoAlcance) {
      cargarDashboard();
    }
  }, [sucursal, cargandoAlcance, cargarDashboard]);

  const totalBancosBOB = bancos
    .filter((b) => (b.Moneda || b.TipoMoneda || "BOB") === "BOB")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  const totalBancosUSD = bancos
    .filter((b) => (b.Moneda || b.TipoMoneda) === "USD")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  const totalCaja = parseFloat(
    cajaActual?.SaldoActual ?? cajaActual?.Detalle?.SaldoTeorico ?? cajaActual?.TotalEfectivoActual ?? 0
  );
  const totalCartera = parseFloat(cartera?.TotalPorCobrar || cartera?.SaldoPendienteTotal || 0);
  const totalPagar = parseFloat(
    cxp?.TotalDeuda ?? cxp?.TotalSaldoPendiente ?? cxp?.TotalPorPagar ?? 0
  );

  return (
    <div className="space-y-4">
      {/* 1. ENCABEZADO INDUSTRIAL CONTABLE */}
      <PageHeader
        title="Posición Financiera"
        subtitle={fechaActual}
        icono={Landmark}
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
          onClick={() => cargarDashboard(true)}
          disabled={refrescando || cargando}
          className="text-xs border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 h-8 px-2.5 rounded font-medium text-slate-700 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-slate-400 ${refrescando ? "animate-spin" : ""}`} />
          {refrescando ? "Sincronizando..." : "Actualizar"}
        </Button>
        <a href="/contabilidad/caja">
          <Button type="button" size="sm" className="text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white h-8 px-3 rounded font-medium border-0 shadow-none">
            <Wallet className="h-3.5 w-3.5 mr-1.5" />
            Libro de Caja
          </Button>
        </a>
      </PageHeader>

      {/* 2. MATRIZ DE KPIS DE TESORERÍA */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Total Bancos */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Disponibilidad Bancaria
            </span>
            <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <Landmark className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${totalBancosBOB.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{bancos.length} cuentas activas</span>
              {totalBancosUSD > 0 && (
                <span className="tabular-nums font-mono text-[#15803D] dark:text-[#4ADE80] font-semibold">
                  {formatearMoneda(totalBancosUSD, "USD")}
                </span>
              )}
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Fondos en cuenta corriente</span>
            <a href="/contabilidad/bancos" className="text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] flex items-center">
              Bancos <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Caja Física del Día */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Caja Física Operativa
            </span>
            <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <Wallet className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${totalCaja.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>Fondo: Bs. {parseFloat(cajaActual?.MontoApertura || 0).toFixed(2)}</span>
              <span className={`font-mono font-medium ${cajaActual?.Cerrado ? "text-[#B45309] dark:text-[#FBBF24]" : "text-[#15803D] dark:text-[#4ADE80]"}`}>
                {cajaActual?.Cerrado ? "Cerrada" : "Abierta"}
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Efectivo en bóveda</span>
            <a href="/contabilidad/caja" className="text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] flex items-center">
              Movimientos <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Cartera por Cobrar */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Cartera por Cobrar
            </span>
            <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <HandCoins className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${totalCartera.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{cartera?.TotalClientesConDeuda || 0} clientes deudores</span>
              <span className="text-[#B45309] dark:text-[#FBBF24] font-medium font-mono">
                {cartera?.FacturasVencidas || 0} en mora
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Notas de venta pendientes</span>
            <a href="/contabilidad/cuentas-cobrar" className="text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] flex items-center">
              Cobranzas <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Cuentas por Pagar */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Cuentas por Pagar
            </span>
            <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              <Layers className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `Bs. ${totalPagar.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{cxp?.TotalFacturasPendientes || 0} facturas pendientes</span>
              <span className="text-[#B91C1C] dark:text-[#F87171] font-medium font-mono">
                {cxp?.FacturasVencidas || 0} vencidas
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] text-slate-600 dark:text-slate-400">Proveedores e insumos</span>
            <a href="/contabilidad/cuentas-pagar" className="text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] flex items-center">
              Proveedores <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>
      </div>

      {/* 3. DETALLE DE BANCOS Y MOVIMIENTOS RECIENTES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Posición de Cuentas Bancarias */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
          <div className="p-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Cuentas Bancarias Registradas
            </div>
            <a href="/contabilidad/bancos">
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded">
                Conciliación
              </Button>
            </a>
          </div>
          <div>
            {cargando && bancos.length === 0 ? (
              <div className="p-4">
                <SkeletonList rows={4} />
              </div>
            ) : bancos.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                No se tienen cuentas bancarias registradas.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {bancos.map((b) => (
                  <div key={b.IdCuentaBancaria || b.NumeroCuenta} className="p-3 sm:px-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{b.NombreBanco}</span>
                        <span className="text-[10px] px-1.5 py-0.2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded font-mono">
                          {b.Moneda || b.TipoMoneda || "BOB"}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        {b.TipoCuenta || "Cuenta Operativa"} · {b.NumeroCuenta}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {(b.Moneda || b.TipoMoneda) === "USD" ? "$us " : "Bs. "}
                        {parseFloat(b.SaldoActual || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <span className="text-[10px] text-slate-600 dark:text-slate-400">
                        {b.Titular || "Papelera Blanquita"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Movimientos Recientes de Caja */}
        <div className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
          <div className="p-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Flujo de Caja
            </div>
            <a href="/contabilidad/caja">
              <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded">
                Libro diario
              </Button>
            </a>
          </div>
          <div>
            {cargando && movimientosRecientes.length === 0 ? (
              <div className="p-4">
                <SkeletonList rows={4} />
              </div>
            ) : movimientosRecientes.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                No hay movimientos registrados en la sesión actual.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {movimientosRecientes.map((m, idx) => {
                  const esIngreso = m.TipoMovimiento === "Ingreso";
                  return (
                    <div key={m.IdMovimientoCaja || idx} className="p-3 sm:px-4 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <div className="space-y-0.5 min-w-0 pr-3">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {m.Descripcion || m.Glosa || "Movimiento de tesorería"}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2 font-mono">
                          <span>{m.Categoria || "Operativo"}</span>
                          <span>·</span>
                          <span>{m.Solicitante || "Administración"}</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${esIngreso ? "text-[#15803D] dark:text-[#4ADE80]" : "text-[#B91C1C] dark:text-[#F87171]"}`}>
                          {esIngreso ? "+ Bs. " : "- Bs. "}
                          {parseFloat(m.Monto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                        <span className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">
                          {m.FechaMovimiento ? new Date(m.FechaMovimiento).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" }) : "Hoy"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. ATRIBUTOS Y ACCESOS RÁPIDOS CONTABLES */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
        <a
          href="/contabilidad/caja-chica"
          className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#157A9E] dark:group-hover:text-[#38BDF8] transition-colors">Caja Chica</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">Gastos menores y rendiciones</div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors" />
        </a>

        <a
          href="/contabilidad/notas-venta"
          className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#157A9E] dark:group-hover:text-[#38BDF8] transition-colors">Notas de Venta</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">Facturación y despachos</div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors" />
        </a>

        <a
          href="/contabilidad/importacion"
          className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#157A9E] dark:group-hover:text-[#38BDF8] transition-colors">Importación Extractos</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">Conciliación Excel / CSV</div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors" />
        </a>

        <a
          href="/contabilidad/reportes"
          className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#157A9E] dark:group-hover:text-[#38BDF8] transition-colors">Reportes Financieros</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400">Flujo, antigüedad de saldos</div>
          </div>
          <ChevronRight className="h-4 w-4 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors" />
        </a>
      </div>
    </div>
  );
}

