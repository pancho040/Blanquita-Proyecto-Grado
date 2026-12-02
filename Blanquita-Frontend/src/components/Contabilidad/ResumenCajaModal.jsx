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
      <DialogContent size="lg" className="print:border-none print:p-0">
        <DialogHeader className="border-b border-[var(--border-default)] pb-3 flex flex-row items-center justify-between print:hidden">
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[var(--brand)]" />
            <span>Informe de Cierre de Caja</span>
          </DialogTitle>
          <Button
            type="button"
            onClick={() => window.print()}
            className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] gap-1.5 h-[var(--control-height)] text-[length:var(--fs-control)] font-medium px-3 rounded-[var(--radius-control)] border-0"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir</span>
          </Button>
        </DialogHeader>

        <div className="space-y-4 print:p-4 print:space-y-4">
          {/* MEMBRETE FORMAL */}
          <div className="border-b-2 border-[var(--text-primary)] print:border-slate-900 pb-3 flex justify-between items-start">
            <div>
              <h2 className="text-lg font-bold uppercase tracking-wider text-[var(--text-primary)]">
                Papelera Blanquita
              </h2>
              <p className="text-[length:var(--fs-label)] font-semibold text-[var(--text-secondary)] uppercase">
                Shema Asociados S.R.L. • Contabilidad y Tesorería
              </p>
              <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-0.5">
                Planta Parque Industrial Mz-4 • Resumen Diario de Tesorería para Gerencia
              </p>
            </div>
            <div className="text-right">
              <span className="text-[length:var(--fs-helper)] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                ARQUEO / CIERRE N°
              </span>
              <span className="text-base font-bold font-mono text-[var(--brand-text)]">
                {caja.NumeroArqueo || `CJ-${caja.IdAperturaCierreCaja || caja.IdCaja}`}
              </span>
              <span className="text-[length:var(--fs-label)] font-medium font-mono text-[var(--text-secondary)] block mt-0.5">
                {caja.FechaApertura ? new Date(caja.FechaApertura).toLocaleDateString("es-BO") : new Date().toLocaleDateString("es-BO")}
              </span>
            </div>
          </div>

          {/* DATOS DE LA JORNADA */}
          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-[var(--radius-card)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-[length:var(--fs-label)]">
            <div>
              <span className="text-[var(--text-secondary)] block font-medium">Responsable Turno:</span>
              <span className="font-bold text-[var(--text-primary)] mt-0.5 block">
                {caja.NombreUsuarioApertura || "Cajero Central"}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block font-medium">Estado de Caja:</span>
              <div className="mt-0.5">
                <StatusBadge
                  estado={caja.FechaCierre ? "COMPLETADO" : "PENDIENTE"}
                  label={caja.FechaCierre ? "Cerrada y Conciliada" : "Abierta en Operación"}
                />
              </div>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block font-medium">Hora de Apertura:</span>
              <span className="font-bold font-mono text-[var(--text-primary)] mt-0.5 block">
                {caja.FechaApertura ? new Date(caja.FechaApertura).toLocaleTimeString("es-BO") : "-"}
              </span>
            </div>
            <div>
              <span className="text-[var(--text-secondary)] block font-medium">Hora de Cierre:</span>
              <span className="font-bold font-mono text-[var(--text-primary)] mt-0.5 block">
                {caja.FechaCierre ? new Date(caja.FechaCierre).toLocaleTimeString("es-BO") : "En curso"}
              </span>
            </div>
          </div>

          {/* RESUMEN FINANCIERO */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[var(--radius-card)]">
              <span className="text-[length:var(--fs-helper)] font-medium text-[var(--text-secondary)] uppercase tracking-wide block">Saldo Inicial</span>
              <span className="text-base font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1 block">
                {formatearMonto(saldoInicial)}
              </span>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-0.5 block">Fondo de apertura</span>
            </div>

            <div className="p-3 bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-[var(--radius-card)]">
              <span className="text-[length:var(--fs-helper)] font-semibold text-[var(--status-success-text)] uppercase tracking-wide block">Total Ingresos</span>
              <span className="text-base font-bold font-mono tabular-nums text-[var(--status-success-text)] mt-1 block">
                +{formatearMonto(totalIngresos)}
              </span>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5 block">{ingresos.length} operaciones</span>
            </div>

            <div className="p-3 bg-[var(--status-danger-bg)] border border-[var(--status-danger-border)] rounded-[var(--radius-card)]">
              <span className="text-[length:var(--fs-helper)] font-semibold text-[var(--status-danger-text)] uppercase tracking-wide block">Total Egresos</span>
              <span className="text-base font-bold font-mono tabular-nums text-[var(--status-danger-text)] mt-1 block">
                -{formatearMonto(totalEgresos)}
              </span>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5 block">{egresos.length} egresos</span>
            </div>

            <div className="p-3 bg-[var(--status-info-bg)] border border-[var(--status-info-border)] rounded-[var(--radius-card)]">
              <span className="text-[length:var(--fs-helper)] font-semibold text-[var(--status-info-text)] uppercase tracking-wide block">Saldo Neto en Caja</span>
              <span className="text-base font-bold font-mono tabular-nums text-[var(--status-info-text)] mt-1 block">
                {formatearMonto(saldoReal)}
              </span>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5 block">Efectivo físico</span>
            </div>
          </div>

          {/* AUDITORÍA Y CONCILIACIÓN */}
          <div
            className={`p-3 rounded-[var(--radius-card)] border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
              Math.abs(diferencia) < 0.01
                ? "bg-[var(--status-success-bg)] border-[var(--status-success-border)] text-[var(--text-primary)]"
                : diferencia > 0
                ? "bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--text-primary)]"
                : "bg-[var(--status-danger-bg)] border-[var(--status-danger-border)] text-[var(--text-primary)]"
            }`}
          >
            <div className="flex items-center gap-2">
              {Math.abs(diferencia) < 0.01 ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)] shrink-0" />
              ) : (
                <AlertTriangle className={`h-4 w-4 shrink-0 ${diferencia > 0 ? "text-[var(--status-warning-text)]" : "text-[var(--status-danger-text)]"}`} />
              )}
              <div>
                <span className="text-[length:var(--fs-label)] font-bold block">
                  {Math.abs(diferencia) < 0.01
                    ? "Cuadre Conforme (Saldo Físico coincide con Sistema al 100%)"
                    : diferencia > 0
                    ? `Sobrante Detectado: +${formatearMonto(diferencia)}`
                    : `Faltante de Caja: ${formatearMonto(diferencia)}`}
                </span>
                <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] block font-mono">
                  Saldo Teórico: {formatearMonto(saldoTeorico)} | Físico Recontado: {formatearMonto(saldoReal)}
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="text-[length:var(--fs-helper)] font-semibold text-[var(--text-secondary)] block uppercase">Diferencia:</span>
              <span className={`text-sm font-bold font-mono tabular-nums ${
                Math.abs(diferencia) < 0.01
                  ? "text-[var(--status-success-text)]"
                  : diferencia > 0
                  ? "text-[var(--status-warning-text)]"
                  : "text-[var(--status-danger-text)]"
              }`}>
                {diferencia >= 0 ? "+" : ""}
                {diferencia.toFixed(2)} Bs.
              </span>
            </div>
          </div>

          {/* FIRMAS FORMALES DE CIERRE */}
          <div className="pt-8 border-t border-[var(--border-strong)] grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 text-center text-[length:var(--fs-label)] text-[var(--text-secondary)]">
            <div className="border-t border-[var(--border-strong)] pt-2">
              <p className="font-bold text-[var(--text-primary)]">Cajero / Contador Responsable</p>
              <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-0.5">Elaboración y Arqueo Físico</p>
            </div>
            <div className="border-t border-[var(--border-strong)] pt-2">
              <p className="font-bold text-[var(--text-primary)]">Gerencia General / Auditoría</p>
              <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-0.5">Aprobación y Visto Bueno</p>
            </div>
          </div>
        </div>

        <DialogFooter className="print:hidden">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
          >
            Cerrar Informe
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
