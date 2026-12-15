import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { EditarDetallePlanilla } from "@/services/RRHH/RRHHService";
import { 
  CheckCircle2, 
  Loader2, 
  Calculator,
} from "lucide-react";

export default function ModalEditarDetallePlanilla({ detalle, abierto, onCerrar, onGuardado }) {
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({
    DiasTrabajados: 30,
    EsAsegurado: true,
    HaberBasico: 0,
    BonoAntiguedad: 0,
    HorasExtrasMonto: 0,
    OtrosBonos: 0,
    DescuentoAFP: 0,
    DescuentoAtrasos: 0,
    DescuentoFaltas: 0,
    Anticipos: 0,
    FaltantesVentas: 0,
    OtrosDescuentos: 0,
    Observaciones: ""
  });

  useEffect(() => {
    if (detalle) {
      const esAseg = detalle.EsAsegurado ?? true;
      setFormData({
        DiasTrabajados: detalle.DiasTrabajados ?? 30,
        EsAsegurado: esAseg,
        HaberBasico: Number(detalle.HaberBasico) || 0,
        BonoAntiguedad: Number(detalle.BonoAntiguedad) || 0,
        HorasExtrasMonto: Number(detalle.HorasExtrasMonto) || 0,
        OtrosBonos: Number(detalle.OtrosBonos) || 0,
        DescuentoAFP: esAseg ? (Number(detalle.DescuentoAFP) || 0) : 0,
        DescuentoAtrasos: Number(detalle.DescuentoAtrasos) || 0,
        DescuentoFaltas: Number(detalle.DescuentoFaltas) || 0,
        Anticipos: Number(detalle.Anticipos) || 0,
        FaltantesVentas: Number(detalle.FaltantesVentas) || 0,
        OtrosDescuentos: Number(detalle.OtrosDescuentos) || 0,
        Observaciones: detalle.Observaciones || ""
      });
    }
  }, [detalle, abierto]);

  const resolverDiasTrabajados = (val) => (val === "" || val == null ? 30 : Number(val));

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === "checkbox") {
      setFormData(prev => {
        const nextEsAseg = checked;
        const dias = resolverDiasTrabajados(prev.DiasTrabajados);
        const haberProp = Number(((Number(prev.HaberBasico || 0) / 30) * dias).toFixed(2));
        return {
          ...prev,
          EsAsegurado: nextEsAseg,
          DescuentoAFP: nextEsAseg ? Number((haberProp * 0.1271).toFixed(2)) : 0
        };
      });
    } else {
      const nextVal = name === "Observaciones" ? value : (value === "" ? "" : Number(value));
      setFormData(prev => {
        const next = { ...prev, [name]: nextVal };
        if (name === "HaberBasico" || name === "DiasTrabajados") {
          const dias = resolverDiasTrabajados(next.DiasTrabajados);
          const haberProp = Number(((Number(next.HaberBasico || 0) / 30) * dias).toFixed(2));
          next.DescuentoAFP = next.EsAsegurado ? Number((haberProp * 0.1271).toFixed(2)) : 0;
        }
        return next;
      });
    }
  };

  // Cálculo en tiempo real de subtotales (fórmula oficial Excel: Haber Proporcional = (Haber/30) * Días)
  const diasTrabajadosEfectivos = resolverDiasTrabajados(formData.DiasTrabajados);
  const haberProporcional = Number(((Number(formData.HaberBasico || 0) / 30) * diasTrabajadosEfectivos).toFixed(2));
  const totalGanado = Number((
    haberProporcional +
    Number(formData.BonoAntiguedad || 0) +
    Number(formData.HorasExtrasMonto || 0) +
    Number(formData.OtrosBonos || 0)
  ).toFixed(2));

  const totalDescuentos = Number((
    Number(formData.DescuentoAFP || 0) +
    Number(formData.DescuentoAtrasos || 0) +
    Number(formData.DescuentoFaltas || 0) +
    Number(formData.Anticipos || 0) +
    Number(formData.FaltantesVentas || 0) +
    Number(formData.OtrosDescuentos || 0)
  ).toFixed(2));

  const liquidoPagable = Number((totalGanado - totalDescuentos).toFixed(2));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!detalle?.IdDetallePlanilla) return;

    try {
      setLoading(true);
      await EditarDetallePlanilla(detalle.IdDetallePlanilla, {
        ...formData,
        DiasTrabajados: diasTrabajadosEfectivos,
        EsAsegurado: Boolean(formData.EsAsegurado),
        HaberBasico: Number(formData.HaberBasico),
        SueldoBasico: Number(formData.HaberBasico),
        BonoAntiguedad: Number(formData.BonoAntiguedad),
        HorasExtrasMonto: Number(formData.HorasExtrasMonto),
        MontoHorasExtra: Number(formData.HorasExtrasMonto),
        OtrosBonos: Number(formData.OtrosBonos),
        DescuentoAFP: Number(formData.DescuentoAFP),
        AporteAFP: Number(formData.DescuentoAFP),
        DescuentoAtrasos: Number(formData.DescuentoAtrasos),
        DescuentoFaltas: Number(formData.DescuentoFaltas),
        Anticipos: Number(formData.Anticipos),
        FaltantesVentas: Number(formData.FaltantesVentas),
        OtrosDescuentos: Number(formData.OtrosDescuentos),
        OtrasDeducciones: Number(formData.OtrosDescuentos),
        TotalGanado: totalGanado,
        TotalDescuento: totalDescuentos,
        TotalDescuentos: totalDescuentos,
        LiquidoPagable: liquidoPagable
      });

      toast.success("Línea de planilla actualizada correctamente");
      if (onGuardado) onGuardado();
      onCerrar();
    } catch (err) {
      console.error(err);
      toast.error(err.message || "Error al actualizar la planilla");
    } finally {
      setLoading(false);
    }
  };

  if (!abierto || !detalle) return null;

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 shadow-md rounded">
        <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              <Calculator className="h-6 w-6" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-800 dark:text-slate-100">
                Edición de Haberes y Descuentos
              </DialogTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {detalle.NombreEmpleado || detalle.NombreCompleto || `${detalle.PrimerNombre || ''} ${detalle.ApellidoPaterno || ''}`} — CI: {detalle.CI || detalle.Ci} ({detalle.Cargo || 'Operador'})
              </p>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Días trabajados y Régimen Salarial */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800">
            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Días Trabajados en el Mes
              </Label>
              <Input
                type="number"
                min="0"
                max="31"
                name="DiasTrabajados"
                value={formData.DiasTrabajados}
                onChange={handleChange}
                className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
              />
            </div>

            <div className="flex flex-col justify-center">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Régimen Laboral
              </Label>
              <label className="flex items-center gap-2 text-xs cursor-pointer font-medium text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  name="EsAsegurado"
                  checked={formData.EsAsegurado}
                  onChange={handleChange}
                  className="rounded border-slate-300 dark:border-slate-700 text-[#1C96C5] focus:ring-[#1C96C5] h-4 w-4"
                />
                <span>
                  {formData.EsAsegurado ? "Personal Asegurado (Aplica Gestora 12.71%)" : "Personal Externo (0% Gestora / AFP)"}
                </span>
              </label>
            </div>
          </div>

          {/* Dos columnas: Haberes vs Descuentos */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Columna Ingresos */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider flex items-center justify-between">
                <span>Ingresos / Haberes</span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  Bs. {totalGanado.toFixed(2)}
                </span>
              </h3>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Haber Básico (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="HaberBasico"
                  value={formData.HaberBasico}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Bono Antigüedad (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="BonoAntiguedad"
                  value={formData.BonoAntiguedad}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Horas Extras Monto (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="HorasExtrasMonto"
                  value={formData.HorasExtrasMonto}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Otros Bonos / Recargos (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="OtrosBonos"
                  value={formData.OtrosBonos}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>
            </div>

            {/* Columna Descuentos */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-bold text-rose-800 dark:text-rose-300 uppercase tracking-wider flex items-center justify-between">
                <span>Descuentos y Deducciones</span>
                <span className="text-rose-700 dark:text-rose-400">
                  Bs. {totalDescuentos.toFixed(2)}
                </span>
              </h3>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Aporte Gestora / AFP (12.71% Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="DescuentoAFP"
                  value={formData.DescuentoAFP}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Descuento Atrasos (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="DescuentoAtrasos"
                  value={formData.DescuentoAtrasos}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Descuento Faltas (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="DescuentoFaltas"
                  value={formData.DescuentoFaltas}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Anticipos / Préstamos (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="Anticipos"
                  value={formData.Anticipos}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Faltantes en Ventas / Cobranzas (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="FaltantesVentas"
                  value={formData.FaltantesVentas}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>

              <div>
                <Label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Otros Descuentos (Bs.)</Label>
                <Input
                  type="number"
                  step="0.01"
                  name="OtrosDescuentos"
                  value={formData.OtrosDescuentos}
                  onChange={handleChange}
                  className="mt-1 h-8 text-xs bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 rounded font-mono tabular-nums text-right"
                />
              </div>
            </div>
          </div>

          {/* Resultado Líquido Pagable */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-300 dark:border-slate-700 flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider block">
                Líquido Pagable Calculado:
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Total Ganado ({totalGanado.toFixed(2)}) - Total Descuentos ({totalDescuentos.toFixed(2)})
              </span>
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              Bs. {liquidoPagable.toFixed(2)}
            </div>
          </div>

          {/* Observaciones */}
          <div>
            <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Observaciones / Justificación de Ajuste
            </Label>
            <Input
              name="Observaciones"
              value={formData.Observaciones}
              onChange={handleChange}
              placeholder="Ej. Ajuste manual autorizado por gerencia general..."
              className="mt-1 h-8 text-xs"
            />
          </div>

          <DialogFooter className="border-t border-slate-100 dark:border-slate-800 pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onCerrar}
              disabled={loading}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="brand"
              disabled={loading}
              className="text-xs font-semibold px-4 flex items-center gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Guardando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Guardar Ajustes
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
