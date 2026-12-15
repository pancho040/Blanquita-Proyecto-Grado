import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Coins, Banknote, Calculator, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { toast } from "sonner";
import { CerrarCaja } from "@/services/Contabilidad/tesoreriaService";

const CORTES_BILLETES = [200, 100, 50, 20, 10];
const CORTES_MONEDAS = [5, 2, 1, 0.5, 0.2, 0.1];

export default function ArqueoCajaModal({ isOpen, onClose, cajaActual, onCajaCerrada }) {
  const [cantidades, setCantidades] = useState({});
  const [observaciones, setObservaciones] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Inicializar cortes en 0
  useEffect(() => {
    if (isOpen) {
      const inicial = {};
      [...CORTES_BILLETES, ...CORTES_MONEDAS].forEach((corte) => {
        inicial[corte] = 0;
      });
      setCantidades(inicial);
      setObservaciones("");
    }
  }, [isOpen]);

  if (!isOpen || !cajaActual) return null;

  const handleCantidadChange = (corte, valor) => {
    const num = parseInt(valor, 10);
    setCantidades((prev) => ({
      ...prev,
      [corte]: isNaN(num) || num < 0 ? 0 : num,
    }));
  };

  // Calcular subtotales
  const subtotalBilletes = Number(
    CORTES_BILLETES.reduce(
      (acc, corte) => acc + corte * (cantidades[corte] || 0),
      0
    ).toFixed(2)
  );

  const subtotalMonedas = Number(
    CORTES_MONEDAS.reduce(
      (acc, corte) => acc + corte * (cantidades[corte] || 0),
      0
    ).toFixed(2)
  );

  const totalFisico = Number((subtotalBilletes + subtotalMonedas).toFixed(2));
  const saldoTeorico = Number(cajaActual?.SaldoFinalTeorico ?? cajaActual?.SaldoInicial ?? 0);
  const diferencia = Number((totalFisico - saldoTeorico).toFixed(2));
  const tieneDiferencia = Math.abs(diferencia) >= 0.01;

  const handleConfirmarCierre = async () => {
    if (!cajaActual?.IdAperturaCierre) {
      toast.error("No se encontró una caja abierta para cerrar");
      return;
    }

    if (tieneDiferencia && (!observaciones || observaciones.trim().length < 5)) {
      toast.warning("Existe una diferencia de arqueo. Debe ingresar una justificación detallada (mínimo 5 caracteres)");
      return;
    }

    try {
      setGuardando(true);
      const arqueoDetalle = [
        ...CORTES_BILLETES.map((corte) => ({
          tipo_corte: "Billete",
          denominacion: corte,
          cantidad: cantidades[corte] || 0,
        })),
        ...CORTES_MONEDAS.map((corte) => ({
          tipo_corte: "Moneda",
          denominacion: corte,
          cantidad: cantidades[corte] || 0,
        })),
      ];

      await CerrarCaja({
        id_apertura_cierre: cajaActual.IdAperturaCierre,
        saldo_final_real: totalFisico,
        observaciones_cierre: observaciones.trim() || "Cierre de jornada regular",
        autorizado_contador: true,
        justificativo_diferencia: observaciones.trim(),
        arqueo_detalle: arqueoDetalle,
      });

      toast.success("¡Caja cerrada y arqueo registrado exitosamente!");
      if (onCajaCerrada) onCajaCerrada();
      onClose();
    } catch (err) {
      toast.error(err.message || "Error al registrar el cierre de caja");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
        <DialogHeader className="pb-3 border-b border-slate-200 dark:border-slate-800">
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Calculator className="h-5 w-5 text-[#1C96C5] dark:text-[#38BDF8]" />
            Arqueo y Cierre de Caja
          </DialogTitle>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Conteo de billetes y monedas. Verificación física vs. saldo teórico del sistema.
          </p>
        </DialogHeader>

        {/* Comparativa Teórica vs Real */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 my-3 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
          <div className="flex flex-col">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Saldo Teórico en Sistema
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
              Bs. {saldoTeorico.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Total Físico Arqueado
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#157A9E] dark:text-[#38BDF8] mt-0.5">
              Bs. {totalFisico.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="flex flex-col">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Diferencia de Caja
            </span>
            <div className="mt-1 flex items-center gap-2">
              {Math.abs(diferencia) < 0.01 ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-semibold border bg-[#F0FDF4] dark:bg-[#052E16] border-[#86EFAC] dark:border-[#166534] text-[#15803D] dark:text-[#4ADE80]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Cuadrado (0.00)
                </span>
              ) : diferencia > 0 ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-semibold border bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-[#B45309] dark:text-[#FBBF24]">
                  <AlertTriangle className="h-3.5 w-3.5" /> Sobrante +Bs. {diferencia.toFixed(2)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-mono font-semibold border bg-[#FEF2F2] dark:bg-[#450A0A] border-[#FCA5A5] dark:border-[#991B1B] text-[#B91C1C] dark:text-[#F87171]">
                  <XCircle className="h-3.5 w-3.5" /> Faltante -Bs. {Math.abs(diferencia).toFixed(2)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Tablas de Cortes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-1">
          {/* Billetes */}
          <div className="border border-slate-200 dark:border-slate-800 rounded p-3 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-800 mb-2.5">
              <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-semibold text-xs">
                <Banknote className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" />
                <span className="uppercase tracking-wide">Billetes</span>
              </div>
              <span className="text-xs font-mono tabular-nums font-bold text-[#15803D] dark:text-[#4ADE80] bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] px-2 py-0.5 rounded">
                Subtotal: Bs. {subtotalBilletes.toFixed(2)}
              </span>
            </div>

            <div className="space-y-2">
              {CORTES_BILLETES.map((corte) => (
                <div key={corte} className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-mono font-medium text-slate-700 dark:text-slate-300 w-16">Bs. {corte}</span>
                  <div className="flex items-center gap-1.5 flex-1">
                    <span className="text-xs text-slate-600 dark:text-slate-400">×</span>
                    <Input
                      type="number"
                      min="0"
                      value={cantidades[corte] || ""}
                      onChange={(e) => handleCantidadChange(corte, e.target.value)}
                      placeholder="0"
                      className="h-7 text-right font-mono tabular-nums font-medium rounded border-slate-300 dark:border-slate-700 px-2 text-xs"
                    />
                  </div>
                  <span className="w-24 text-right font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                    Bs. {((cantidades[corte] || 0) * corte).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Monedas */}
          <div className="border border-slate-200 dark:border-slate-800 rounded p-3 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-800 mb-2.5">
              <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-200 font-semibold text-xs">
                <Coins className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" />
                <span className="uppercase tracking-wide">Monedas</span>
              </div>
              <span className="text-xs font-mono tabular-nums font-bold text-[#B45309] dark:text-[#FBBF24] bg-[#FFFBEB] dark:bg-[#451A03] border border-[#FDE68A] dark:border-[#92400E] px-2 py-0.5 rounded">
                Subtotal: Bs. {subtotalMonedas.toFixed(2)}
              </span>
            </div>

            <div className="space-y-2">
              {CORTES_MONEDAS.map((corte) => (
                <div key={corte} className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-mono font-medium text-slate-700 dark:text-slate-300 w-16">Bs. {corte.toFixed(2)}</span>
                  <div className="flex items-center gap-1.5 flex-1">
                    <span className="text-xs text-slate-600 dark:text-slate-400">×</span>
                    <Input
                      type="number"
                      min="0"
                      value={cantidades[corte] || ""}
                      onChange={(e) => handleCantidadChange(corte, e.target.value)}
                      placeholder="0"
                      className="h-7 text-right font-mono tabular-nums font-medium rounded border-slate-300 dark:border-slate-700 px-2 text-xs"
                    />
                  </div>
                  <span className="w-24 text-right font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                    Bs. {((cantidades[corte] || 0) * corte).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Observaciones y Justificación */}
        <div className="mt-3">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
            Observaciones y Justificación del Arqueo
            {tieneDiferencia && (
              <span className="text-[#B91C1C] dark:text-[#F87171] ml-1 font-bold">
                (Obligatorio si existe diferencia)
              </span>
            )}
          </label>
          <Textarea
            rows={2}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Detalle motivos de diferencias, billetes deteriorados o cualquier novedad al cierre..."
            className="text-xs rounded border-slate-300 dark:border-slate-700"
          />
        </div>

        <DialogFooter className="mt-4 gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={guardando}
            className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleConfirmarCierre}
            disabled={guardando}
            className="h-8 px-3 rounded text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium border-0"
          >
            {guardando ? "Cerrando Caja..." : "Confirmar Cierre y Arqueo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
