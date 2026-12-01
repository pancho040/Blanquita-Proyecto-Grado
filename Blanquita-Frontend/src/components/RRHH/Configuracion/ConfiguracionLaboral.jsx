import { useState, useEffect, useMemo } from "react";
import {
  ObtenerConfiguracionLaboral,
  ActualizarConfiguracionLaboralLote,
} from "@/services/RRHH/RRHHService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PageHeader from "@/components/common/PageHeader";
import { toast } from "sonner";
import {
  Settings2,
  Clock,
  Building2,
  Loader2,
  Save,
  Scale,
  Calculator,
  RotateCcw,
} from "lucide-react";

const DEFAULTS_EXCEL = {
  ToleranciaAtrasoMinutos: 10,
  DiasMesComercial: 30,
  HorasJornadaDiaria: 8,
  RecargoHoraExtraPorcentaje: 0,
  PorcentajeAporteAFPVejez: 10.0,
  PorcentajeRiesgoComun: 1.71,
  PorcentajeComisionAFP: 0.5,
  PorcentajeAporteSolidario: 0.5,
  AfpAplicaSobreHorasExtras: 0,
  SalarioMinimoNacional: 2500,
  DiasVacacionesPrimerAnio: 15,
};

export default function ConfiguracionLaboral() {
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [formData, setFormData] = useState(DEFAULTS_EXCEL);

  const cargarConfiguracion = async () => {
    try {
      setCargando(true);
      const data = await ObtenerConfiguracionLaboral();
      if (Array.isArray(data) && data.length > 0) {
        const mapa = {};
        data.forEach((row) => {
          if (row?.Parametro) {
            mapa[row.Parametro] = Number(row.Valor);
          }
        });
        setFormData({
          ToleranciaAtrasoMinutos: mapa.ToleranciaAtrasoMinutos ?? DEFAULTS_EXCEL.ToleranciaAtrasoMinutos,
          DiasMesComercial: mapa.DiasMesComercial ?? DEFAULTS_EXCEL.DiasMesComercial,
          HorasJornadaDiaria: mapa.HorasJornadaDiaria ?? DEFAULTS_EXCEL.HorasJornadaDiaria,
          RecargoHoraExtraPorcentaje: mapa.RecargoHoraExtraPorcentaje ?? DEFAULTS_EXCEL.RecargoHoraExtraPorcentaje,
          PorcentajeAporteAFPVejez: mapa.PorcentajeAporteAFPVejez ?? DEFAULTS_EXCEL.PorcentajeAporteAFPVejez,
          PorcentajeRiesgoComun: mapa.PorcentajeRiesgoComun ?? DEFAULTS_EXCEL.PorcentajeRiesgoComun,
          PorcentajeComisionAFP: mapa.PorcentajeComisionAFP ?? DEFAULTS_EXCEL.PorcentajeComisionAFP,
          PorcentajeAporteSolidario: mapa.PorcentajeAporteSolidario ?? DEFAULTS_EXCEL.PorcentajeAporteSolidario,
          AfpAplicaSobreHorasExtras: mapa.AfpAplicaSobreHorasExtras ?? DEFAULTS_EXCEL.AfpAplicaSobreHorasExtras,
          SalarioMinimoNacional: mapa.SalarioMinimoNacional ?? DEFAULTS_EXCEL.SalarioMinimoNacional,
          DiasVacacionesPrimerAnio: mapa.DiasVacacionesPrimerAnio ?? DEFAULTS_EXCEL.DiasVacacionesPrimerAnio,
        });
      }
    } catch (err) {
      console.error(err);
      toast.error("Error al cargar la configuración laboral");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarConfiguracion();
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? (checked ? 1 : 0) : Number(value),
    }));
  };

  const totalAfpPct = useMemo(() => {
    return Number(
      (
        Number(formData.PorcentajeAporteAFPVejez || 0) +
        Number(formData.PorcentajeRiesgoComun || 0) +
        Number(formData.PorcentajeComisionAFP || 0) +
        Number(formData.PorcentajeAporteSolidario || 0)
      ).toFixed(2)
    );
  }, [
    formData.PorcentajeAporteAFPVejez,
    formData.PorcentajeRiesgoComun,
    formData.PorcentajeComisionAFP,
    formData.PorcentajeAporteSolidario,
  ]);

  const horasMes = useMemo(
    () => Math.max(1, Number(formData.DiasMesComercial || 30) * Number(formData.HorasJornadaDiaria || 8)),
    [formData.DiasMesComercial, formData.HorasJornadaDiaria]
  );

  const factorHoraExtra = useMemo(
    () => Number((1 + Number(formData.RecargoHoraExtraPorcentaje || 0) / 100).toFixed(2)),
    [formData.RecargoHoraExtraPorcentaje]
  );

  const handleRestaurarExcel = () => {
    setFormData(DEFAULTS_EXCEL);
    toast.info("Valores de Planilla Oficial SHEMA restaurados (guarde para confirmar).");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setGuardando(true);
      const parametros = [
        { Parametro: "ToleranciaAtrasoMinutos", Valor: Number(formData.ToleranciaAtrasoMinutos) },
        { Parametro: "DiasMesComercial", Valor: Number(formData.DiasMesComercial) },
        { Parametro: "HorasJornadaDiaria", Valor: Number(formData.HorasJornadaDiaria) },
        { Parametro: "RecargoHoraExtraPorcentaje", Valor: Number(formData.RecargoHoraExtraPorcentaje) },
        { Parametro: "PorcentajeAporteAFPVejez", Valor: Number(formData.PorcentajeAporteAFPVejez) },
        { Parametro: "PorcentajeRiesgoComun", Valor: Number(formData.PorcentajeRiesgoComun) },
        { Parametro: "PorcentajeComisionAFP", Valor: Number(formData.PorcentajeComisionAFP) },
        { Parametro: "PorcentajeAporteSolidario", Valor: Number(formData.PorcentajeAporteSolidario) },
        { Parametro: "PorcentajeAporteAFPGestora", Valor: totalAfpPct },
        { Parametro: "AfpAplicaSobreHorasExtras", Valor: Number(formData.AfpAplicaSobreHorasExtras) },
        { Parametro: "SalarioMinimoNacional", Valor: Number(formData.SalarioMinimoNacional) },
        { Parametro: "DiasVacacionesPrimerAnio", Valor: Number(formData.DiasVacacionesPrimerAnio) },
      ];
      await ActualizarConfiguracionLaboralLote(parametros);
      toast.success("Configuración laboral y fórmulas de planilla guardadas correctamente");
    } catch (err) {
      console.error(err);
      toast.error(err.message || "Error al guardar la configuración");
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) {
    return (
      <div className="py-24 text-center text-slate-600 dark:text-slate-400">
        <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2 text-[#1C96C5]" />
        Cargando parámetros laborales...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Configuración Laboral y Fórmulas de Planilla"
        subtitle="Parámetros oficiales de cálculo salarial para Personal Interno (Asegurado) y Personal Externo."
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRestaurarExcel}
          className="h-8 text-xs rounded border-slate-300 dark:border-slate-700 gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Valores Planilla Oficial
        </Button>
      </PageHeader>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* 1. Jornada y Bases de Cálculo */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Jornada, Días Base y Horas Extras
              </h2>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Base mensual: <strong className="text-slate-900 dark:text-slate-100">{horasMes} hrs</strong> · Factor HE:{" "}
              <strong className="text-[#157A9E] dark:text-[#38BDF8]">{factorHoraExtra}x</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Días Mes Comercial
              </Label>
              <Input
                type="number"
                min="1"
                max="31"
                name="DiasMesComercial"
                value={formData.DiasMesComercial}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Valor Día = Haber / {formData.DiasMesComercial || 30}
              </span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Horas por Jornada Diaria
              </Label>
              <Input
                type="number"
                min="1"
                max="24"
                name="HorasJornadaDiaria"
                value={formData.HorasJornadaDiaria}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Valor Hora = Haber / {horasMes}
              </span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Recargo Hora Extra (%)
              </Label>
              <Input
                type="number"
                step="1"
                min="0"
                max="200"
                name="RecargoHoraExtraPorcentaje"
                value={formData.RecargoHoraExtraPorcentaje}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                0% = hora simple 1.0x (Excel) · 100% = 2.0x LGT
              </span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Tolerancia Atraso (min)
              </Label>
              <Input
                type="number"
                min="0"
                name="ToleranciaAtrasoMinutos"
                value={formData.ToleranciaAtrasoMinutos}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Margen sin descuento en biométrico.
              </span>
            </div>
          </div>
        </div>

        {/* 2. Descuentos de Ley (Personal Interno / Asegurado vs Externo) */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Aportes de Ley Gestora / AFP (Solo Personal Interno Asegurado)
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
              <span className="px-2 py-0.5 rounded bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#075985] font-semibold">
                Interno: {totalAfpPct}%
              </span>
              <span className="px-2 py-0.5 rounded bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#92400E] font-semibold">
                Externo: 0.00%
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Aporte Vejez (%)
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                name="PorcentajeAporteAFPVejez"
                value={formData.PorcentajeAporteAFPVejez}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Estándar: 10.00%</span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Riesgo Común (%)
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                name="PorcentajeRiesgoComun"
                value={formData.PorcentajeRiesgoComun}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Estándar: 1.71%</span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Comisión AFP (%)
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                name="PorcentajeComisionAFP"
                value={formData.PorcentajeComisionAFP}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Estándar: 0.50%</span>
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Aporte Solidario (%)
              </Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                name="PorcentajeAporteSolidario"
                value={formData.PorcentajeAporteSolidario}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Estándar: 0.50%</span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer md:col-span-1">
              <input
                type="checkbox"
                name="AfpAplicaSobreHorasExtras"
                checked={Number(formData.AfpAplicaSobreHorasExtras) > 0}
                onChange={handleChange}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-700"
              />
              <span>Aplicar AFP también sobre Horas Extras</span>
            </label>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Salario Mínimo Nacional (Bs.)
              </Label>
              <Input
                type="number"
                step="10"
                min="0"
                name="SalarioMinimoNacional"
                value={formData.SalarioMinimoNacional}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Días Vacación 1er Año (LGT)
              </Label>
              <Input
                type="number"
                min="0"
                name="DiasVacacionesPrimerAnio"
                value={formData.DiasVacacionesPrimerAnio}
                onChange={handleChange}
                className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono tabular-nums text-right"
              />
            </div>
          </div>
        </div>

        {/* 3. Resumen de Fórmulas Activas del Motor de Planillas */}
        <div className="bg-slate-50 dark:bg-slate-900/70 p-4 sm:p-5 rounded border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <Calculator className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Fórmulas Activas de Liquidación Mensual
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-100">Personal Interno (Asegurado)</p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Haber Ganado = (Haber Básico / {formData.DiasMesComercial}) × Días Trabajados
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Descuentos Ley = {Number(formData.AfpAplicaSobreHorasExtras) > 0 ? "Total Ganado" : "Haber Ganado"} × {totalAfpPct}%
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Horas Extras = Horas × (Haber / {horasMes}) × {factorHoraExtra}
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Líquido = Haber + H. Extras + Bonos − Ley − Faltas − Adelantos − Multas
              </p>
            </div>
            <div className="p-3 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-100">Personal Externo</p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Haber Ganado = (Haber Básico / {formData.DiasMesComercial}) × Días Pagados
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Descuentos Ley (AFP/Gestora) = 0.00 Bs. (Exento)
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Faltas / Atrasos = Días × (Haber / {formData.DiasMesComercial}) + Horas × (Haber / {horasMes})
              </p>
              <p className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                • Líquido = Haber + H. Extras + Bonos/Comis. − Descuentos − Adelantos − Multas
              </p>
            </div>
          </div>
        </div>

        {/* 4. Membrete Oficial para Papeletas de Pago (Excel SHEMA) */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <Building2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Membrete Patronal Oficial (Boletas de Pago)
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-700 dark:text-slate-300">
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Razón Social</span>
              <strong className="text-slate-900 dark:text-slate-100">SHEMA ASOCIADOS S.R.L.</strong>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">NIT / Nº Empleador</span>
              <strong className="font-mono text-slate-900 dark:text-slate-100">335142029 · 060-210-348</strong>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Gerente General</span>
              <strong className="text-slate-900 dark:text-slate-100">OSVALDO TÉLLEZ UGARTE</strong>
            </div>
            <div className="sm:col-span-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Dirección Planta</span>
              <span>Zona Lajastambo, Barrio Villa Tunari S/N · Sucre</span>
            </div>
            <div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Teléfono</span>
              <span className="font-mono">64-55355</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="brand"
            disabled={guardando}
            className="text-xs font-medium px-4 h-8 rounded flex items-center gap-1.5 cursor-pointer"
          >
            {guardando ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Guardando Parámetros...
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                Guardar Configuración
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
