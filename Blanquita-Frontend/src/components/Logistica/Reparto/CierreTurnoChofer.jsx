import React, { useState, useEffect, useMemo } from "react";
import { 
  CheckCircle2, 
  AlertTriangle, 
  DollarSign, 
  Package, 
  Clock, 
  UserCheck, 
  Loader2, 
  X, 
  Truck, 
  RotateCcw,
  Printer,
  FileText,
  AlertCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, StatusBadge, SelectField } from "@/components/common";
import { SkeletonPage, SkeletonBlock } from "@/components/common/LoadingStates";
import { toast } from "sonner";
import { ListarInventarioChofer } from "@/services/Logistica/InventarioComercialService";
import { CierreTurnoChofer } from "@/services/Contabilidad/cuentasCobrarService";
import { ObtenerRepartidores } from "@/services/Logistica/RutaService";
import { useBranch } from "@/stores/branchStore";

export default function CierreTurnoChoferComponent({ 
  usuario, 
  sucursalProp = null,
  choferPreseleccionado = null,
  enModal = false,
  alCompletar = null,
  onCerrar = null
}) {
  const { sucursalActiva } = useBranch();
  const sucursalEfectiva = sucursalProp ?? sucursalActiva;
  const sidFiltro =
    sucursalEfectiva && sucursalEfectiva !== "todas"
      ? Number(sucursalEfectiva) || null
      : (usuario?.IsAdmin ? null : (usuario?.IdSucursal || null));
  const [stockCamion, setStockCamion] = useState([]);
  const [repartidores, setRepartidores] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [cargandoStock, setCargandoStock] = useState(false);
  const [devolucionFisica, setDevolucionFisica] = useState({});
  const [efectivoEntregado, setEfectivoEntregado] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [resultadoCierre, setResultadoCierre] = useState(null);
  const [enviando, setEnviando] = useState(false);

  const esChofer = Number(usuario?.IdRol) === 6;
  const [choferId, setChoferId] = useState(() => {
    if (choferPreseleccionado) return Number(choferPreseleccionado);
    if (esChofer && usuario?.IdUsuario) return Number(usuario.IdUsuario);
    return null;
  });

  const choferSeleccionadoObj = useMemo(
    () => repartidores.find((r) => Number(r.IdUsuario) === Number(choferId)) || null,
    [repartidores, choferId]
  );
  const sucursalId =
    Number(choferSeleccionadoObj?.IdSucursal) ||
    sidFiltro ||
    Number(usuario?.IdSucursal) ||
    1;

  useEffect(() => {
    cargarCatalogosYChoferes();
  }, [sidFiltro, choferPreseleccionado]);

  const cargarCatalogosYChoferes = async () => {
    try {
      setCargando(true);
      const reps = await ObtenerRepartidores(sidFiltro).catch(() => []);
      const listaLimpia = Array.isArray(reps) ? reps : [];
      setRepartidores(listaLimpia);

      let idInicial =
        choferPreseleccionado && listaLimpia.some((r) => Number(r.IdUsuario) === Number(choferPreseleccionado))
          ? Number(choferPreseleccionado)
          : null;
      if (!idInicial && esChofer && usuario?.IdUsuario) {
        idInicial = Number(usuario.IdUsuario);
      }
      if (!idInicial && listaLimpia.length > 0) {
        idInicial = Number(listaLimpia[0].IdUsuario);
      }
      setChoferId(idInicial);
      setResultadoCierre(null);

      if (idInicial) {
        await cargarStock(idInicial);
      } else {
        setStockCamion([]);
        setDevolucionFisica({});
      }
    } catch (err) {
      toast.error("No se pudo cargar la lista de repartidores. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargando(false);
    }
  };

  const cargarStock = async (cid) => {
    try {
      setCargandoStock(true);
      const res = await ListarInventarioChofer(cid).catch(() => []);
      setStockCamion(res || []);
      const initDev = {};
      (res || []).forEach((item) => {
        initDev[item.presentacion_id] = Number(item.cantidad_remanente) || 0;
      });
      setDevolucionFisica(initDev);
    } catch (err) {
      toast.error("Error al cargar inventario del camión");
    } finally {
      setCargandoStock(false);
    }
  };

  const handleCambioChofer = async (nuevoId) => {
    const numId = Number(nuevoId);
    setChoferId(numId);
    setResultadoCierre(null);
    await cargarStock(numId);
  };

  const handleDevolucionChange = (presId, val) => {
    setDevolucionFisica({
      ...devolucionFisica,
      [presId]: val === "" ? "" : Number(val)
    });
  };

  const choferActualNombre = useMemo(() => {
    const c = repartidores.find((r) => Number(r.IdUsuario) === Number(choferId));
    if (c) return c.NombreCompleto;
    if (esChofer && usuario?.NombreCompleto) return usuario.NombreCompleto;
    return "Chofer Asignado";
  }, [repartidores, choferId, esChofer, usuario]);

  const handleCerrarTurno = async (e) => {
    e.preventDefault();
    if (!choferId) {
      toast.error("Seleccione el chofer que rinde cuentas");
      return;
    }

    try {
      setEnviando(true);
      const payload = {
        IdUsuarioRepartidor: Number(choferId),
        IdSucursal: sucursalId,
        StockDevueltoFisico: Object.fromEntries(
          Object.entries(devolucionFisica).map(([k, v]) => [k, Number(v) || 0])
        ),
        MontoEfectivoEntregado: Number(efectivoEntregado || 0),
        Observaciones: observaciones || `Cierre liquidado por supervisor (${usuario?.NombreCompleto || "Admin"})`
      };

      const res = await CierreTurnoChofer(payload);
      setResultadoCierre(res);
      toast.success("Cierre de turno diario procesado exitosamente");
      if (alCompletar) {
        alCompletar(res);
      }
    } catch (err) {
      toast.error("Error al procesar cierre de turno: " + (err.message || "Ocurrió un error inesperado"));
    } finally {
      setEnviando(false);
    }
  };

  const imprimirActa = () => {
    window.print();
  };

  if (cargando) {
    return <SkeletonPage mode="form" rows={5} />;
  }

  const hoyFormateado = new Date().toLocaleDateString("es-BO", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });

  return (
    <div className={`space-y-4 ${enModal ? "p-1" : "w-full max-w-4xl mx-auto"}`}>
      {/* Cabecera Sólida Industrial */}
      {enModal ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 no-print">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 bg-[#1C96C5]/10 dark:bg-[#1C96C5]/20 border border-[#1C96C5]/25 dark:border-[#1C96C5]/35 rounded flex items-center justify-center text-[#1C96C5] dark:text-[#38BDF8] shrink-0 mt-0.5">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Cierre Diario de Turno & Rendición
                </h2>
                <StatusBadge estado="INFORMATIVO" label="Liquidación Oficial" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Conteo físico de existencias devueltas a bodega, reintegro al almacén y arqueo de caja.
              </p>
            </div>
          </div>

          {onCerrar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCerrar}
              className="h-8 px-2.5 text-xs rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5 mr-1" /> Cerrar
            </Button>
          )}
        </div>
      ) : (
        <PageHeader
          titulo="Cierre Diario de Turno & Rendición"
          subtitulo="Conteo físico de existencias devueltas a bodega, reintegro al almacén y arqueo de caja."
          icono={Clock}
          badge={<StatusBadge estado="INFORMATIVO" label="Liquidación Oficial" />}
          mostrarFiltro={false}
          className="no-print"
        >
          {onCerrar && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onCerrar}
              className="h-8 px-2.5 text-xs rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5 mr-1" /> Cerrar
            </Button>
          )}
        </PageHeader>
      )}

      {!resultadoCierre ? (
        <form onSubmit={handleCerrarTurno} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4 space-y-4">
          {/* PASO 1: Selección de Repartidor & Estado del Camión */}
          <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded p-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="w-full sm:w-1/2">
              {esChofer ? (
                <>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider block mb-1">
                    Paso 1: Chofer a Liquidar
                  </label>
                  <div className="h-8 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 rounded flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                    <span>{usuario?.NombreCompleto || "Chofer"}</span>
                  </div>
                </>
              ) : (
                <SelectField
                  etiqueta="Paso 1: Chofer a Liquidar"
                  required
                  value={choferId || ""}
                  onValueChange={handleCambioChofer}
                  selectClassName="h-8"
                  opciones={repartidores.map((r) => ({
                    value: r.IdUsuario,
                    label: `${r.NombreCompleto}${r.Ci ? ` (CI: ${r.Ci})` : ""}`,
                  }))}
                />
              )}
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2">
              {cargandoStock ? (
                <SkeletonBlock className="h-4 w-28" />
              ) : (
                <span className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                  Presentaciones en Camión: <strong className="text-slate-900 dark:text-slate-100">{stockCamion.length}</strong>
                </span>
              )}
            </div>
          </div>

          {/* PASO 2: Conteo Físico de Retorno al Almacén */}
          <div className="space-y-1.5">
            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                Paso 2: Conteo Físico de Retorno a Bodega
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-400">
                Verifica las unidades descargadas físicamente del vehículo.
              </span>
            </div>

            {stockCamion.length === 0 ? (
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                El repartidor <strong className="text-slate-900 dark:text-slate-100">{choferActualNombre}</strong> no registra existencias pendientes en su vehículo.
                Si cobró notas de venta en ruta, ingrese el efectivo a rendir en el Paso 3.
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2">Producto / Presentación</th>
                        <th className="px-3 py-2 text-center w-24">Cargado</th>
                        <th className="px-3 py-2 text-center w-24">Vendido</th>
                        <th className="px-3 py-2 text-center w-24">Teórico</th>
                        <th className="px-3 py-2 text-center w-32">Físico Devuelto</th>
                        <th className="px-3 py-2 text-center w-28">Diferencia</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {stockCamion.map((stk) => {
                        const presId = stk.presentacion_id;
                        const devuelto = devolucionFisica[presId] ?? stk.cantidad_remanente;
                        const remanenteTeorico = Number(stk.cantidad_remanente) || 0;
                        const devueltoNum = Number(devuelto || 0);
                        const faltante = Math.max(0, remanenteTeorico - devueltoNum);
                        const sobrante = Math.max(0, devueltoNum - remanenteTeorico);

                        return (
                          <tr key={presId} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70 transition-colors duration-150">
                            <td className="px-3 py-2">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                                {stk.nombre_producto || stk.producto_nombre || "Producto"}
                              </span>
                              <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                                {stk.tipo_contenedor || stk.codigo_presentacion || "Presentación"}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-center font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {stk.cantidad_cargada}
                            </td>
                            <td className="px-3 py-2 text-center font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                              {stk.cantidad_vendida}
                            </td>
                            <td className="px-3 py-2 text-center font-mono tabular-nums text-slate-900 dark:text-slate-100 font-bold">
                              {remanenteTeorico}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <Input
                                type="number"
                                min="0"
                                value={devuelto}
                                onChange={(e) => handleDevolucionChange(presId, e.target.value)}
                                className="w-20 mx-auto text-center font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 h-8 text-xs bg-white dark:bg-slate-900 rounded border-slate-300 dark:border-slate-700"
                                required
                              />
                            </td>
                            <td className="px-3 py-2 text-center">
                              {faltante > 0 ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border border-[#FCA5A5] dark:border-[#991B1B]">
                                  -{faltante} u. (Faltante)
                                </span>
                              ) : sobrante > 0 ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#075985]">
                                  +{sobrante} u. (Sobrante)
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border border-[#86EFAC] dark:border-[#166534]">
                                  Exacto (0)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* PASO 3: Rendición de Efectivo y Cobros en Caja */}
          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Paso 3: Rendición de Valores en Caja
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded p-3">
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Monto Efectivo Entregado en Caja (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  placeholder="0.00"
                  value={efectivoEntregado}
                  onChange={(e) => setEfectivoEntregado(e.target.value)}
                  className="h-8 text-xs font-mono tabular-nums text-right bg-white dark:bg-slate-900 rounded border-slate-300 dark:border-slate-700"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones de Cierre / Reporte de Mermas
                </label>
                <Input
                  placeholder="Sin novedades, empaques dañados, etc."
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  className="h-8 text-xs bg-white dark:bg-slate-900 rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
          </div>

          {/* Botón de Envío */}
          <Button
            type="submit"
            disabled={enviando}
            className="w-full bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium h-9 text-xs rounded flex items-center justify-center gap-2 transition-colors duration-150"
          >
            {enviando ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Liquidando Turno y Verificando Arqueo...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Procesar y Liquidar Turno Diario</span>
              </>
            )}
          </Button>
        </form>
      ) : (
        /* PANTALLA OFICIAL: ACTA DE CIERRE DIARIO Y ARQUEO */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-6 space-y-6">
          {/* Encabezado del Acta */}
          <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-slate-800 dark:text-slate-200" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight uppercase">
                  Acta Oficial de Cierre Diario & Rendición de Reparto
                </h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Papelera Blanquita — Sucursal Sucre • Fecha: {hoyFormateado}
              </p>
            </div>
            <div className="no-print flex items-center gap-2">
              <Button
                type="button"
                onClick={imprimirActa}
                variant="outline"
                size="sm"
                className="h-8 text-xs px-3 rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" /> Imprimir Acta
              </Button>
            </div>
          </div>

          {/* Estado de Conciliación */}
          <div
            className={`p-3.5 rounded border flex items-start gap-3 ${
              resultadoCierre.EstadoConciliacion === "CONCILIADO"
                ? "bg-[#F0FDF4] dark:bg-[#052E16] border-[#86EFAC] dark:border-[#166534] text-[#15803D] dark:text-[#4ADE80]"
                : "bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-[#B45309] dark:text-[#FBBF24]"
            }`}
          >
            {resultadoCierre.EstadoConciliacion === "CONCILIADO" ? (
              <CheckCircle2 className="w-5 h-5 text-[#15803D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-[#B45309] dark:text-[#FBBF24] shrink-0 mt-0.5" />
            )}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-xs uppercase tracking-wider">
                  Estado de Conciliación:
                </span>
                <StatusBadge
                  estado={resultadoCierre.EstadoConciliacion}
                  variant={resultadoCierre.EstadoConciliacion === "CONCILIADO" ? "success" : "warning"}
                />
              </div>
              <p className="text-xs mt-1 text-slate-800 dark:text-slate-200">
                {resultadoCierre.EstadoConciliacion === "CONCILIADO"
                  ? "Las existencias devueltas coinciden plenamente con el saldo de camión y los valores en efectivo fueron rendidos a satisfacción."
                  : `Se registraron faltantes físicos o descuadres de caja por un importe total imputable de Bs. ${Number(resultadoCierre.MontoTotalFaltante || 0).toFixed(2)}.`}
              </p>
            </div>
          </div>

          {/* Tarjetas Métricas de Arqueo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-center">
              <span className="text-[11px] text-slate-600 dark:text-slate-400 font-medium uppercase tracking-wider block">
                Total Ventas Registradas
              </span>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                Bs. {Number(resultadoCierre.TotalVentasBs || 0).toFixed(2)}
              </p>
            </div>
            <div className="p-3 bg-[#F0FDF4] dark:bg-[#052E16] rounded border border-[#86EFAC] dark:border-[#166534] text-center">
              <span className="text-[11px] text-[#15803D] dark:text-[#4ADE80] font-medium uppercase tracking-wider block">
                Efectivo Rendido en Caja
              </span>
              <p className="text-base font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80] mt-1">
                Bs. {Number(resultadoCierre.MontoEfectivoEntregado || 0).toFixed(2)}
              </p>
            </div>
            <div className="p-3 bg-[#FEF2F2] dark:bg-[#450A0A] rounded border border-[#FCA5A5] dark:border-[#991B1B] text-center">
              <span className="text-[11px] text-[#B91C1C] dark:text-[#F87171] font-medium uppercase tracking-wider block">
                Faltante Imputable
              </span>
              <p className="text-base font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171] mt-1">
                Bs. {Number(resultadoCierre.MontoTotalFaltante || 0).toFixed(2)}
              </p>
            </div>
          </div>

          {/* Firmas de Conformidad del Acta para Impresión */}
          <div className="pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-8 text-center text-xs text-slate-600 dark:text-slate-400">
            <div className="space-y-1">
              <div className="border-b border-slate-300 dark:border-slate-700 w-48 mx-auto h-12" />
              <p className="font-semibold text-slate-900 dark:text-slate-100">{choferActualNombre}</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">Chofer Repartidor Responsable</p>
            </div>
            <div className="space-y-1">
              <div className="border-b border-slate-300 dark:border-slate-700 w-48 mx-auto h-12" />
              <p className="font-semibold text-slate-900 dark:text-slate-100">{usuario?.NombreCompleto || "Administrador / Supervisor"}</p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">Supervisor de Distribución / Caja</p>
            </div>
          </div>

          {/* Acciones Finales */}
          <div className="no-print flex flex-col sm:flex-row gap-2 pt-2">
            <Button
              type="button"
              onClick={() => {
                setResultadoCierre(null);
                setEfectivoEntregado("");
                setObservaciones("");
                if (choferId) cargarStock(choferId);
              }}
              variant="outline"
              className="flex-1 h-8 text-xs rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Realizar Otro Cierre
            </Button>
            {onCerrar && (
              <Button 
                type="button" 
                onClick={onCerrar} 
                className="flex-1 h-8 text-xs rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white"
              >
                Finalizar y Salir
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
