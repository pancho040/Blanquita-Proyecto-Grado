import React, { useState, useEffect, useCallback } from "react";
import {
  Search,
  TrendingUp,
  DollarSign,
  AlertCircle,
  Receipt,
  Landmark,
  ShieldCheck,
  Calendar,
  Factory,
  ExternalLink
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
  StatusBadge,
  EstadoVacio,
  SkeletonMetrics,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  BuscarReporteGlobal,
  ObtenerKPIsEjecutivos,
  FirmarDocumentoGerencial,
  ListarFirmasHistorial,
  ConciliarBancoReferencial,
  ObtenerReporteConsolidadoPlanta
} from "@/services/Gerencia/gerenciaService";

export default function DashboardGerencialDonOsvaldo({ usuario }) {
  const {
    sucursal,
    setSucursal,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [seccion, setSeccion] = useState("resumen"); // resumen | bancos | planta | firmas
  const [cargando, setCargando] = useState(false);

  // KPIs
  const [kpis, setKpis] = useState(null);

  // Buscador Numérico de 4 dígitos con Debounce de 250ms y AbortController
  const [resultadoBusqueda, setResultadoBusqueda] = useState(null);
  const [modalBusquedaOpen, setModalBusquedaOpen] = useState(false);

  const realizarBusquedaAsincrona = useCallback(async (termino, { signal }) => {
    const limpio = termino?.trim();
    // Búsqueda automática en Don Osvaldo si se ingresan 4 dígitos o más (o código)
    if (!limpio || limpio.length < 3) {
      return;
    }
    try {
      const res = await BuscarReporteGlobal(limpio, sucursal, { signal });
      if (res) {
        setResultadoBusqueda(res);
        setModalBusquedaOpen(true);
      }
    } catch (err) {
      if (err?.name !== "AbortError" && !signal?.aborted) {
        // En búsqueda automática no saturamos con toasts de error si aún está tipeando
      }
    }
  }, [sucursal]);

  const {
    termino: codigoBusqueda,
    setTermino: setCodigoBusqueda,
    cargando: buscando,
  } = useDebounceSearch(realizarBusquedaAsincrona, 250);

  // Consolidación de Planta
  const [reportePlanta, setReportePlanta] = useState(null);
  const [cargandoPlanta, setCargandoPlanta] = useState(false);

  // Firmas de Gerencia
  const [firmas, setFirmas] = useState([]);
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

  const cargarKPIs = useCallback(async () => {
    try {
      setCargando(true);
      const data = await ObtenerKPIsEjecutivos(sucursal);
      setKpis(data);
    } catch (err) {
      toast.error("Error al cargar KPIs ejecutivos: " + err.message);
    } finally {
      setCargando(false);
    }
  }, [sucursal]);

  useEffect(() => {
    cargarKPIs();
  }, [cargarKPIs]);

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

  const cargarReportePlanta = async () => {
    try {
      setCargandoPlanta(true);
      const data = await ObtenerReporteConsolidadoPlanta();
      setReportePlanta(data);
    } catch (err) {
      toast.error("Error al cargar consolidado de planta: " + err.message);
    } finally {
      setCargandoPlanta(false);
    }
  };

  const cargarFirmas = async () => {
    try {
      const data = await ListarFirmasHistorial(30);
      setFirmas(data || []);
    } catch (err) {
      console.error(err);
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
        observaciones: observacionFirma || "Autorizado y sellado por Don Osvaldo (Gerencia General)"
      });
      toast.success(`¡Documento ${docParaFirmar.codigo} firmado y autorizado!`);
      setModalFirmarOpen(false);
      setModalBusquedaOpen(false);
      setObservacionFirma("");
      await cargarKPIs();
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
    if (isNaN(saldo)) {
      toast.error("Ingrese un monto válido");
      return;
    }
    try {
      setConciliando(true);
      await ConciliarBancoReferencial(bancoParaConciliar.id_cuenta, {
        saldo_conciliado: saldo,
        observaciones: obsConciliacion || "Conciliación semanal manual"
      });
      toast.success(`¡Saldo conciliado de ${bancoParaConciliar.nombre_banco} actualizado!`);
      setModalConciliarOpen(false);
      await cargarKPIs();
    } catch (err) {
      toast.error(err.message || "Error al conciliar banco");
    } finally {
      setConciliando(false);
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* ========================================================================= */}
      {/* CABECERA & CONTROL EJECUTIVO (MODO OPERATE - DON OSVALDO) */}
      {/* ========================================================================= */}
      <PageHeader
        titulo="Panel de Gerencia General"
        subtitulo="Consolidado ejecutivo y balance general."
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
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700">
            <Calendar className="h-4 w-4 text-slate-600 dark:text-slate-400" />
            <span>Fecha operativa:</span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
              {kpis?.fecha_consulta || new Date().toISOString().split("T")[0]}
            </span>
          </div>
        }
      />

      <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3">
        {/* BUSCADOR POR CÓDIGO */}
        <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="buscador-codigo" className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
              Buscar documento (código o N°):
            </label>
            <span className="text-xs text-slate-600 dark:text-slate-400 font-mono hidden sm:inline">
              Vales, notas y recibos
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

        {/* NAVEGACIÓN DE PESTAÑAS */}
        <TabPills
          className="mb-0 pb-0 border-b-0 pt-2 border-t border-slate-200 dark:border-slate-800"
          tabActiva={seccion}
          alCambiarTab={(id) => {
            setSeccion(id);
            if (id === "planta" && !reportePlanta) cargarReportePlanta();
            if (id === "firmas") cargarFirmas();
          }}
          tabs={[
            { id: "resumen", label: "Resumen" },
            { id: "bancos", label: "Bancos" },
            { id: "planta", label: "Planta" },
            { id: "firmas", label: "Firmas" },
          ]}
        />
      </div>

      {/* ========================================================================= */}
      {/* 1. SECCIÓN: RESUMEN EJECUTIVO (TARJETAS MINIMALISTAS CON BORDES SÓLIDOS) */}
      {/* ========================================================================= */}
      {seccion === "resumen" && (
        <div className="space-y-4">
          {/* Alertas Gerenciales */}
          {kpis?.alertas && kpis.alertas.length > 0 && (
            <div className="space-y-2">
              {kpis.alertas.map((alt, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded border flex items-center justify-between gap-3 text-xs font-medium ${
                    alt.severidad === "DANGER"
                      ? "bg-[#FEF2F2] dark:bg-[#450A0A] border-[#FCA5A5] dark:border-[#991B1B] text-[#B91C1C] dark:text-[#F87171]"
                      : "bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-[#B45309] dark:text-[#FBBF24]"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{alt.mensaje}</span>
                  </div>
                  {alt.codigo_referencia === "CAJA_CHICA" && (
                    <a
                      href="/contabilidad/aprobacion-caja-chica"
                      className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 transition-colors"
                    >
                      Revisar Vales
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* CUADRÍCULA DE 4 KPIS MAESTROS CRÍTICOS (CON SKELETON INDUSTRIAL) */}
          {cargando ? (
            <SkeletonMetrics count={4} columnsClass="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" />
          ) : (
            <KpiGrid columnas={4}>
              <KpiCard
                titulo="Ventas Globales Hoy"
                valor={`Bs. ${Number(kpis?.ventas_hoy_monto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                icon={TrendingUp}
                variant="brand"
                subtexto={`${kpis?.ventas_hoy_cantidad || 0} notas de venta registradas`}
              />
              <KpiCard
                titulo="Cartera por Cobrar"
                valor={`Bs. ${Number(kpis?.cuentas_cobrar_saldo_total || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                icon={DollarSign}
                variant={Number(kpis?.cuentas_cobrar_en_mora || 0) > 0 ? "red" : "default"}
                subtexto={`En mora: Bs. ${Number(kpis?.cuentas_cobrar_en_mora || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              />
              <KpiCard
                titulo="Vales por Autorizar"
                valor={`${kpis?.vales_caja_chica_pendientes_cantidad || 0} pendientes`}
                icon={Receipt}
                variant={Number(kpis?.vales_caja_chica_pendientes_cantidad || 0) > 0 ? "amber" : "default"}
                subtexto={`Total por aprobar: Bs. ${Number(kpis?.vales_caja_chica_pendientes_monto || 0).toFixed(2)}`}
              />
              <KpiCard
                titulo="Saldos en Bancos"
                valor={`Bs. ${Number(kpis?.saldos_bancarios_total || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                icon={Landmark}
                variant="emerald"
                subtexto={`${kpis?.bancos?.length || 3} cuentas referenciales activas`}
              />
            </KpiGrid>
          )}

          {/* VISTA RESUMIDA DE LOS 3 BANCOS REFERENCIALES */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div>
                <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100 uppercase tracking-wide">
                  Cuentas Bancarias
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Saldos conciliados por cuenta
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSeccion("bancos")}
                className="h-8 text-xs font-medium"
              >
                Ver Detalle &amp; Conciliar
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {kpis?.bancos?.map((b) => (
                <div
                  key={b.id_cuenta}
                  className="p-3.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2"
                >
                  <div className="flex justify-between items-start gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {b.nombre_banco}
                    </span>
                    <Badge variant="outline" className="rounded text-xs font-bold">
                      {b.sigla}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">{b.numero_cuenta}</p>
                  <Badge variant="secondary" className="rounded text-xs uppercase font-semibold">
                    {b.proposito.replace("_", " ")}
                  </Badge>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-baseline">
                    <span className="text-xs text-slate-600 dark:text-slate-400 font-semibold uppercase">SALDO CONCILIADO:</span>
                    <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      Bs. {Number(b.saldo_conciliado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. SECCIÓN: LOS 3 BANCOS REFERENCIALES & CONCILIACIÓN */}
      {/* ========================================================================= */}
      {seccion === "bancos" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Conciliación y Control de Cuentas Bancarias
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                BMSC (Recaudación Choferes) · Banco Unión (Distribuidores y Clientes) · BNB (Institucional)
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={cargarKPIs}
              className="h-8 px-3 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium rounded"
            >
              Actualizar Saldos
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {kpis?.bancos?.map((b) => (
              <div
                key={b.id_cuenta}
                className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex justify-between items-start border-b border-slate-200 dark:border-slate-800 pb-2.5">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                      {b.nombre_banco}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">{b.numero_cuenta}</p>
                  </div>
                  <Badge variant="outline" className="rounded text-xs font-bold">{b.sigla}</Badge>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Propósito Operativo:</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {b.proposito.replace("_", " ")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Saldo en Sistema:</span>
                    <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                      Bs. {Number(b.saldo_actual || 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <span>Saldo Conciliado:</span>
                    <span>Bs. {Number(b.saldo_conciliado || 0).toFixed(2)}</span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums text-right">
                    Última conciliación: {b.fecha_ultima_conciliacion ? b.fecha_ultima_conciliacion.split("T")[0] : "Pendiente"}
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
                  Conciliar Saldo Extracto
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. SECCIÓN: CONSOLIDACIÓN DE PLANTA (SOLO LECTURA) */}
      {/* ========================================================================= */}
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
                  Inspección formal de Materias Primas y Producto Terminado en Sucre vía <code className="font-mono font-semibold text-slate-900 dark:text-slate-100">PlantaDataReader</code> (100% Solo Lectura)
                </p>
              </div>
            </div>

            <Button
              type="button"
              onClick={cargarReportePlanta}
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
              icono={Factory}
              titulo="Sin informe cargado"
              descripcion='Presione "Actualizar Informe" para generar la consolidación financiera.'
            />
          ) : (
            <div className="space-y-4">
              {/* Tarjetas de Totales Valorizados */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Total Materias Primas:</span>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    Bs. {Number(reportePlanta.total_materias_primas_valor || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase">Total Producto Terminado:</span>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    Bs. {Number(reportePlanta.total_producto_terminado_valor || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="p-4 bg-[#F0FDF4] dark:bg-[#052E16] rounded border border-[#86EFAC] dark:border-[#166534] space-y-1">
                  <span className="text-xs font-bold text-[#15803D] dark:text-[#4ADE80] uppercase tracking-wider">
                    VALOR TOTAL ACTIVOS PLANTA:
                  </span>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                    Bs. {Number(reportePlanta.total_valor_inventario_planta || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              {/* Tabla Materias Primas */}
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
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{mp.categoria}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">{mp.cantidad_unidades}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">{mp.peso_o_medida}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">Bs. {Number(mp.costo_unitario_estimado).toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            Bs. {Number(mp.valor_total_estimado).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Tabla Producto Terminado */}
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
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">{pt.producto_nombre}</td>
                          <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">{pt.presentacion_codigo}</td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{pt.tipo_contenedor}</td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {Number(pt.stock_paquetes).toFixed(0)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            Bs. {Number(pt.precio_referencial).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            Bs. {Number(pt.valor_total_estimado).toFixed(2)}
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

      {/* ========================================================================= */}
      {/* 4. SECCIÓN: HISTORIAL DE FIRMAS & SELLOS */}
      {/* ========================================================================= */}
      {seccion === "firmas" && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 flex justify-between items-center gap-3">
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
              onClick={cargarFirmas}
              className="h-8 text-xs font-medium"
            >
              Actualizar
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
                  {firmas.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                        No hay firmas emitidas recientemente.
                      </td>
                    </tr>
                  ) : (
                    firmas.map((f) => (
                      <tr key={f.IdFirma} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                        <td className="px-3 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {f.FechaFirma?.replace("T", " ").split(".")[0]}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">{f.TipoDocumento}</td>
                        <td className="px-3 py-2 font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {f.CodigoReferencia || `ID-${f.IdRegistroDocumento}`}
                        </td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{f.NombreUsuario || "Gerencia General"}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400 max-w-xs truncate">{f.Observaciones || "-"}</td>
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

      {/* ========================================================================= */}
      {/* MODAL RESULTADO DE BÚSQUEDA GLOBAL */}
      {/* ========================================================================= */}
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

                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {doc.descripcion}
                  </p>

                  <div className="flex justify-between items-center text-xs pt-2 border-t border-slate-200 dark:border-slate-700">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-600 dark:text-slate-400">Estado:</span>
                      <StatusBadge estado={doc.estado} />
                    </div>
                    <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      Bs. {Number(doc.monto || 0).toFixed(2)}
                    </div>
                  </div>

                  {/* Acciones Rápidas */}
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

      {/* ========================================================================= */}
      {/* MODAL FIRMA Y SELLO DIGITAL DE GERENCIA */}
      {/* ========================================================================= */}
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
                Monto: Bs. {Number(docParaFirmar?.monto || 0).toFixed(2)}
              </p>
            </div>

            <div>
              <label htmlFor="obs-firma" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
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

      {/* ========================================================================= */}
      {/* MODAL CONCILIACIÓN REFERENCIAL DE BANCO */}
      {/* ========================================================================= */}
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
              <label htmlFor="saldo-extracto" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Saldo Real según Extracto Bancario (Bs):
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
              <label htmlFor="obs-conciliacion" className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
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
