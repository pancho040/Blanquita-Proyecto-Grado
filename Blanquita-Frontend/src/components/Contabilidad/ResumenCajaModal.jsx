import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/common/StatusBadge";
import { FileText, Printer, CheckCircle2, AlertTriangle } from "lucide-react";

export default function ResumenCajaModal({ isOpen, onClose, caja, movimientos = [] }) {
  if (!isOpen || !caja) return null;

  const ingresos = movimientos.filter((m) => m.TipoMovimiento === "Ingreso");
  const egresos = movimientos.filter((m) => m.TipoMovimiento === "Egreso");

  const totalIngresos = ingresos.reduce((sum, m) => sum + parseFloat(m.Monto || 0), 0);
  const totalEgresos = egresos.reduce((sum, m) => sum + parseFloat(m.Monto || 0), 0);
  const saldoInicial = parseFloat(caja.SaldoInicial || 0);
  const saldoTeorico = saldoInicial + totalIngresos - totalEgresos;
  const saldoReal = caja.SaldoReal !== null && caja.SaldoReal !== undefined ? parseFloat(caja.SaldoReal) : saldoTeorico;
  const diferencia = saldoReal - saldoTeorico;

  const formatearMonto = (val) =>
    new Intl.NumberFormat("es-BO", { style: "currency", currency: "BOB" }).format(val || 0);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 print:border-none print:p-0">
        <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-row items-center justify-between print:hidden">
          <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-bold">
            <FileText className="h-5 w-5 text-[#1C96C5] dark:text-[#38BDF8]" />
            <span>Informe de Cierre de Caja</span>
          </DialogTitle>
          <Button
            type="button"
            onClick={() => window.print()}
            className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 h-8 text-xs font-medium px-3 rounded border-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir</span>
          </Button>
        </DialogHeader>

        <div className="space-y-4 print:p-4 print:space-y-4">
          {/* MEMBRETE FORMAL */}
          <div className="border-b-2 border-slate-900 dark:border-slate-200 print:border-slate-900 pb-3 flex justify-between items-start">
            <div>
              <h2 className="text-lg font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
                Papelera Blanquita
              </h2>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase">
                Shema Asociados S.R.L. • Contabilidad y Tesorería
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                Planta Parque Industrial Mz-4 • Resumen Diario de Tesorería para Gerencia
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
                ARQUEO / CIERRE N°
              </span>
              <span className="text-base font-bold font-mono text-[#157A9E] dark:text-[#38BDF8]">
                {caja.NumeroArqueo || `CJ-${caja.IdAperturaCierreCaja || caja.IdCaja}`}
              </span>
              <span className="text-xs font-medium font-mono text-slate-700 dark:text-slate-300 block mt-0.5">
                {caja.FechaApertura ? new Date(caja.FechaApertura).toLocaleDateString("es-BO") : new Date().toLocaleDateString("es-BO")}
              </span>
            </div>
          </div>

          {/* DATOS DE LA JORNADA */}
          <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-600 dark:text-slate-400 block font-medium">Responsable Turno:</span>
              <span className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                {caja.NombreUsuarioApertura || "Cajero Central"}
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block font-medium">Estado de Caja:</span>
              <div className="mt-0.5">
                <StatusBadge
                  estado={caja.FechaCierre ? "COMPLETADO" : "PENDIENTE"}
                  label={caja.FechaCierre ? "Cerrada y Conciliada" : "Abierta en Operación"}
                />
              </div>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block font-medium">Hora de Apertura:</span>
              <span className="font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5 block">
                {caja.FechaApertura ? new Date(caja.FechaApertura).toLocaleTimeString("es-BO") : "-"}
              </span>
            </div>
            <div>
              <span className="text-slate-600 dark:text-slate-400 block font-medium">Hora de Cierre:</span>
              <span className="font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5 block">
                {caja.FechaCierre ? new Date(caja.FechaCierre).toLocaleTimeString("es-BO") : "En curso"}
              </span>
            </div>
          </div>

          {/* RESUMEN FINANCIERO */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded">
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wide block">Saldo Inicial</span>
              <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1 block">
                {formatearMonto(saldoInicial)}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">Fondo de apertura</span>
            </div>

            <div className="p-3 bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] rounded">
              <span className="text-[11px] font-semibold text-[#15803D] dark:text-[#4ADE80] uppercase tracking-wide block">Total Ingresos</span>
              <span className="text-base font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80] mt-1 block">
                +{formatearMonto(totalIngresos)}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 block">{ingresos.length} operaciones</span>
            </div>

            <div className="p-3 bg-[#FEF2F2] dark:bg-[#450A0A] border border-[#FCA5A5] dark:border-[#991B1B] rounded">
              <span className="text-[11px] font-semibold text-[#B91C1C] dark:text-[#F87171] uppercase tracking-wide block">Total Egresos</span>
              <span className="text-base font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171] mt-1 block">
                -{formatearMonto(totalEgresos)}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 block">{egresos.length} egresos</span>
            </div>

            <div className="p-3 bg-[#F0F9FF] dark:bg-[#082F49] border border-[#BAE6FD] dark:border-[#075985] rounded">
              <span className="text-[11px] font-semibold text-[#0369A1] dark:text-[#38BDF8] uppercase tracking-wide block">Saldo Neto en Caja</span>
              <span className="text-base font-bold font-mono tabular-nums text-[#0369A1] dark:text-[#38BDF8] mt-1 block">
                {formatearMonto(saldoReal)}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 block">Efectivo físico</span>
            </div>
          </div>

          {/* AUDITORÍA Y CONCILIACIÓN */}
          <div
            className={`p-3 rounded border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
              Math.abs(diferencia) < 0.01
                ? "bg-[#F0FDF4] dark:bg-[#052E16] border-[#86EFAC] dark:border-[#166534] text-slate-800 dark:text-slate-100"
                : diferencia > 0
                ? "bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-slate-800 dark:text-slate-100"
                : "bg-[#FEF2F2] dark:bg-[#450A0A] border-[#FCA5A5] dark:border-[#991B1B] text-slate-800 dark:text-slate-100"
            }`}
          >
            <div className="flex items-center gap-2">
              {Math.abs(diferencia) < 0.01 ? (
                <CheckCircle2 className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80] shrink-0" />
              ) : (
                <AlertTriangle className={`h-4 w-4 shrink-0 ${diferencia > 0 ? "text-[#B45309] dark:text-[#FBBF24]" : "text-[#B91C1C] dark:text-[#F87171]"}`} />
              )}
              <div>
                <span className="text-xs font-bold block">
                  {Math.abs(diferencia) < 0.01
                    ? "Cuadre Conforme (Saldo Físico coincide con Sistema al 100%)"
                    : diferencia > 0
                    ? `Sobrante Detectado: +${formatearMonto(diferencia)}`
                    : `Faltante de Caja: ${formatearMonto(diferencia)}`}
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-300 block font-mono">
                  Saldo Teórico: {formatearMonto(saldoTeorico)} | Físico Recontado: {formatearMonto(saldoReal)}
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block uppercase">Diferencia:</span>
              <span className={`text-sm font-bold font-mono tabular-nums ${
                Math.abs(diferencia) < 0.01
                  ? "text-[#15803D] dark:text-[#4ADE80]"
                  : diferencia > 0
                  ? "text-[#B45309] dark:text-[#FBBF24]"
                  : "text-[#B91C1C] dark:text-[#F87171]"
              }`}>
                {diferencia >= 0 ? "+" : ""}
                {diferencia.toFixed(2)} Bs.
              </span>
            </div>
          </div>

          {/* FIRMAS FORMALES DE CIERRE */}
          <div className="pt-8 border-t border-slate-300 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 text-center text-xs text-slate-700 dark:text-slate-300">
            <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
              <p className="font-bold text-slate-900 dark:text-slate-100">Cajero / Contador Responsable</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Elaboración y Arqueo Físico</p>
            </div>
            <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
              <p className="font-bold text-slate-900 dark:text-slate-100">Gerencia General / Auditoría</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Aprobación y Visto Bueno</p>
            </div>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 print:hidden">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cerrar Informe
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
