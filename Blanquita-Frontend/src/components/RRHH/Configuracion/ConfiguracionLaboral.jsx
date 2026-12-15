import { useState, useEffect, useMemo } from "react";
import {
  ObtenerConfiguracionLaboral,
  ActualizarConfiguracionLaboralLote,
  ObtenerFormulasPlanilla,
  CrearFormulaPlanilla,
  ActualizarFormulaPlanilla,
  EliminarFormulaPlanilla,
} from "@/services/RRHH/RRHHService";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import PageHeader from "@/components/common/PageHeader";
import { SkeletonPage } from "@/components/common/LoadingStates";
import { toast } from "sonner";
import {
  Clock,
  Building2,
  Loader2,
  Save,
  Scale,
  Calculator,
  RotateCcw,
  Plus,
  Pencil,
  Trash2,
  X,
  Search,
} from "lucide-react";

const FORMULA_VACIA = {
  codigo: "",
  nombre: "",
  tipo_personal: "AMBOS",
  categoria: "CALCULO",
  expresion: "",
  descripcion: "",
  orden: 10,
  activa: true,
};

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

  // Gestor de fórmulas dinámicas
  const [formulas, setFormulas] = useState([]);
  const [cargandoFormulas, setCargandoFormulas] = useState(false);
  const [filtroTipoFormula, setFiltroTipoFormula] = useState("TODAS");
  const [busquedaFormula, setBusquedaFormula] = useState("");
  const [modalFormulaAbierto, setModalFormulaAbierto] = useState(false);
  const [formulaEditandoId, setFormulaEditandoId] = useState(null);
  const [formulaForm, setFormulaForm] = useState(FORMULA_VACIA);
  const [guardandoFormula, setGuardandoFormula] = useState(false);
  const [eliminandoFormulaId, setEliminandoFormulaId] = useState(null);

  const cargarFormulas = async () => {
    try {
      setCargandoFormulas(true);
      const res = await ObtenerFormulasPlanilla();
      const lista = Array.isArray(res) ? res : res?.formulas || res?.data || [];
      setFormulas(lista);
    } catch (err) {
      console.error(err);
      toast.error("No se pudieron cargar las fórmulas de planilla. Intenta nuevamente.");
    } finally {
      setCargandoFormulas(false);
    }
  };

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
    cargarFormulas();
  }, []);

  const formulasFiltradas = useMemo(() => {
    const q = busquedaFormula.trim().toLowerCase();
    return formulas.filter((f) => {
      const tipo = (f.tipo_personal || "AMBOS").toUpperCase();
      if (filtroTipoFormula !== "TODAS" && tipo !== filtroTipoFormula) return false;
      if (!q) return true;
      return (
        (f.nombre || "").toLowerCase().includes(q) ||
        (f.codigo || "").toLowerCase().includes(q) ||
        (f.expresion || "").toLowerCase().includes(q) ||
        (f.descripcion || "").toLowerCase().includes(q)
      );
    });
  }, [formulas, filtroTipoFormula, busquedaFormula]);

  const abrirNuevaFormula = () => {
    setFormulaEditandoId(null);
    setFormulaForm({ ...FORMULA_VACIA, orden: (formulas.length + 1) * 10 });
    setModalFormulaAbierto(true);
  };

  const abrirEditarFormula = (f) => {
    setFormulaEditandoId(f.id);
    setFormulaForm({
      codigo: f.codigo || "",
      nombre: f.nombre || "",
      tipo_personal: (f.tipo_personal || "AMBOS").toUpperCase(),
      categoria: (f.categoria || "CALCULO").toUpperCase(),
      expresion: f.expresion || "",
      descripcion: f.descripcion || "",
      orden: Number(f.orden ?? 10),
      activa: f.activa !== false,
    });
    setModalFormulaAbierto(true);
  };

  const handleGuardarFormula = async () => {
    if (!formulaForm.nombre.trim() || !formulaForm.codigo.trim() || !formulaForm.expresion.trim()) {
      toast.error("Completa el código, el nombre y la expresión de la fórmula.");
      return;
    }
    try {
      setGuardandoFormula(true);
      const payload = {
        codigo: formulaForm.codigo.trim().toUpperCase().replace(/\s+/g, "_"),
        nombre: formulaForm.nombre.trim(),
        tipo_personal: formulaForm.tipo_personal,
        categoria: formulaForm.categoria,
        expresion: formulaForm.expresion.trim(),
        descripcion: formulaForm.descripcion.trim(),
        orden: Number(formulaForm.orden || 10),
        activa: Boolean(formulaForm.activa),
      };
      if (formulaEditandoId) {
        await ActualizarFormulaPlanilla(formulaEditandoId, payload);
        toast.success("Fórmula actualizada correctamente.");
      } else {
        await CrearFormulaPlanilla(payload);
        toast.success("Fórmula agregada correctamente.");
      }
      setModalFormulaAbierto(false);
      await cargarFormulas();
    } catch (err) {
      console.error(err);
      toast.error("No se pudo guardar la fórmula. Verifica los datos o intenta nuevamente.");
    } finally {
      setGuardandoFormula(false);
    }
  };

  const handleEliminarFormula = async (f) => {
    try {
      setEliminandoFormulaId(f.id);
      await EliminarFormulaPlanilla(f.id);
      toast.success(`Fórmula "${f.nombre}" eliminada.`);
      await cargarFormulas();
    } catch (err) {
      console.error(err);
      toast.error("No se pudo eliminar la fórmula. Intenta nuevamente.");
    } finally {
      setEliminandoFormulaId(null);
    }
  };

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
    return <SkeletonPage mode="form" rows={6} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Configuración"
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

        {/* 3. Gestor Interactivo de Fórmulas Activas del Motor de Planillas */}
        <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              <div>
                <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Fórmulas Activas de Liquidación Mensual
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Administra, agrega o personaliza las fórmulas de cálculo de planillas por tipo de personal.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="brand"
              size="sm"
              onClick={abrirNuevaFormula}
              className="h-8 text-xs rounded gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Agregar Fórmula
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: "TODAS", label: "Todas" },
                { id: "INTERNO", label: "Personal Interno" },
                { id: "EXTERNO", label: "Personal Externo" },
                { id: "AMBOS", label: "Ambos" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFiltroTipoFormula(tab.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors cursor-pointer ${
                    filtroTipoFormula === tab.id
                      ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                value={busquedaFormula}
                onChange={(e) => setBusquedaFormula(e.target.value)}
                placeholder="Buscar fórmula o código..."
                className="pl-8 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          {cargandoFormulas ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#1C96C5]" />
              Cargando fórmulas de planilla...
            </div>
          ) : formulasFiltradas.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded">
              No se encontraron fórmulas para el filtro seleccionado.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {formulasFiltradas.map((f) => {
                const tipo = (f.tipo_personal || "AMBOS").toUpperCase();
                const categoria = (f.categoria || "CALCULO").toUpperCase();
                const badgeTipo =
                  tipo === "INTERNO"
                    ? "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800"
                    : tipo === "EXTERNO"
                    ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                    : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
                const badgeCat =
                  categoria === "INGRESO"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                    : categoria === "DESCUENTO"
                    ? "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800"
                    : categoria === "LIQUIDO"
                    ? "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800"
                    : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
                return (
                  <div
                    key={f.id || f.codigo}
                    className={`p-3 rounded bg-slate-50/70 dark:bg-slate-950/50 border space-y-2 ${
                      f.activa === false
                        ? "border-slate-200/60 dark:border-slate-800/60 opacity-60"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {f.nombre}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {f.codigo}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badgeTipo}`}>
                            {tipo}
                          </span>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badgeCat}`}>
                            {categoria}
                          </span>
                          {f.activa === false && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                              Inactiva
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => abrirEditarFormula(f)}
                          title="Editar fórmula"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#1C96C5] hover:text-[#1C96C5] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminarFormula(f)}
                          disabled={eliminandoFormulaId === f.id}
                          title="Eliminar fórmula"
                          className="p-1.5 rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/60 cursor-pointer disabled:opacity-50"
                        >
                          {eliminandoFormulaId === f.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 break-all">
                      {f.expresion}
                    </div>
                    {f.descripcion && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {f.descripcion}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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

      {/* Modal Agregar / Editar Fórmula de Planilla */}
      {modalFormulaAbierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md shadow-xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Calculator className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {formulaEditandoId ? "Editar Fórmula de Planilla" : "Nueva Fórmula de Planilla"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalFormulaAbierto(false)}
                className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Código *
                  </Label>
                  <Input
                    value={formulaForm.codigo}
                    onChange={(e) => setFormulaForm((p) => ({ ...p, codigo: e.target.value }))}
                    placeholder="Ej: BONO_ANTIGUEDAD"
                    className="mt-1 h-8 text-xs font-mono uppercase rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nombre *
                  </Label>
                  <Input
                    value={formulaForm.nombre}
                    onChange={(e) => setFormulaForm((p) => ({ ...p, nombre: e.target.value }))}
                    placeholder="Ej: Bono de Antigüedad"
                    className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tipo de Personal
                  </Label>
                  <select
                    value={formulaForm.tipo_personal}
                    onChange={(e) => setFormulaForm((p) => ({ ...p, tipo_personal: e.target.value }))}
                    className="mt-1 w-full h-8 px-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="AMBOS">Ambos</option>
                    <option value="INTERNO">Interno (Asegurado)</option>
                    <option value="EXTERNO">Externo</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Categoría
                  </Label>
                  <select
                    value={formulaForm.categoria}
                    onChange={(e) => setFormulaForm((p) => ({ ...p, categoria: e.target.value }))}
                    className="mt-1 w-full h-8 px-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="CALCULO">Cálculo Base</option>
                    <option value="INGRESO">Ingreso</option>
                    <option value="DESCUENTO">Descuento</option>
                    <option value="LIQUIDO">Líquido Pagable</option>
                  </select>
                </div>
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Orden
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={formulaForm.orden}
                    onChange={(e) => setFormulaForm((p) => ({ ...p, orden: e.target.value }))}
                    className="mt-1 h-8 text-xs font-mono rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Expresión Matemática / Regla *
                </Label>
                <textarea
                  rows={3}
                  value={formulaForm.expresion}
                  onChange={(e) => setFormulaForm((p) => ({ ...p, expresion: e.target.value }))}
                  placeholder="Ej: (haber_basico / dias_mes) * dias_trabajados"
                  className="mt-1 w-full p-2 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1C96C5]"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Variables comunes: haber_basico, dias_mes, horas_jornada, dias_trabajados, valor_dia, valor_hora, horas_extra, porcentaje_afp.
                </p>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Descripción
                </Label>
                <Input
                  value={formulaForm.descripcion}
                  onChange={(e) => setFormulaForm((p) => ({ ...p, descripcion: e.target.value }))}
                  placeholder="Explica qué calcula esta fórmula..."
                  className="mt-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(formulaForm.activa)}
                  onChange={(e) => setFormulaForm((p) => ({ ...p, activa: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-700"
                />
                <span>Fórmula activa en el motor de liquidación</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalFormulaAbierto(false)}
                className="h-8 text-xs rounded cursor-pointer"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                disabled={guardandoFormula}
                onClick={handleGuardarFormula}
                className="h-8 text-xs rounded gap-1.5 cursor-pointer"
              >
                {guardandoFormula ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    {formulaEditandoId ? "Guardar Cambios" : "Agregar Fórmula"}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
