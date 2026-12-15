import React, { useState, useEffect, useMemo } from "react";
import {
  FileSpreadsheet,
  CheckCircle2,
  RefreshCw,
  Database,
  FileUp,
  Download,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FileUploadField } from "@/components/common";
import { toast } from "sonner";
import {
  DescargarPlantillaContable,
  ValidarExcelContable,
  RevalidarFilasContables,
  ConfirmarFilasContables,
} from "@/services/Contabilidad/importacionService";

export default function ModalImportarExcel({
  abierto,
  onCerrar,
  titulo = "Importar desde Excel",
  descripcion = "",
  archivoPredeterminadoNombre = "Archivo Oficial del Sistema",
  tipoImportacion = null, // "flujo-caja" | "cuentas-cobrar" | "notas-venta" | "proveedores"
  onImportar,
  onCompletado,
}) {
  const [archivo, setArchivo] = useState(null);
  const [procesando, setProcesando] = useState(false);
  const [validando, setValidando] = useState(false);
  const [descargandoPlantilla, setDescargandoPlantilla] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [staging, setStaging] = useState(null); // { columnas, filas, resumen }
  const [edicionesPendientes, setEdicionesPendientes] = useState(false);

  useEffect(() => {
    if (!abierto) {
      setArchivo(null);
      setResultado(null);
      setStaging(null);
      setEdicionesPendientes(false);
    }
  }, [abierto]);

  const handleCerrar = () => {
    if (procesando || validando) return;
    setArchivo(null);
    setResultado(null);
    setStaging(null);
    setEdicionesPendientes(false);
    onCerrar();
  };

  const handleDescargarPlantilla = async () => {
    if (!tipoImportacion) return;
    try {
      setDescargandoPlantilla(true);
      const nombre = await DescargarPlantillaContable(tipoImportacion);
      toast.success(`Plantilla descargada: ${nombre}`);
    } catch (err) {
      toast.error(err.message || "No se pudo descargar la plantilla de prueba");
    } finally {
      setDescargandoPlantilla(false);
    }
  };

  const handleSeleccionarArchivo = async (file) => {
    if (!file) {
      setArchivo(null);
      setStaging(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".xlsx") && !file.name.toLowerCase().endsWith(".xls")) {
      toast.error("Por favor selecciona un archivo Excel (.xlsx o .xls)");
      return;
    }
    setArchivo(file);
    setResultado(null);
    setEdicionesPendientes(false);

    // Pre-validación automática contra BD cuando el modal tiene tipoImportacion
    if (tipoImportacion) {
      try {
        setValidando(true);
        const val = await ValidarExcelContable(tipoImportacion, file);
        setStaging(val);
        if (val?.resumen?.con_errores > 0) {
          toast.warning(`Se detectaron ${val.resumen.con_errores} fila(s) con errores. Puedes corregirlas aquí mismo.`);
        } else if (val?.resumen?.duplicadas > 0) {
          toast.info(`Se detectaron ${val.resumen.duplicadas} registro(s) ya existentes en BD (marcados para omitir).`);
        } else if (val?.resumen?.total === 0) {
          toast.warning("No se encontraron filas con datos en este archivo Excel.");
        }
      } catch (err) {
        toast.error(err.message || "Error al pre-validar el archivo Excel");
        setStaging(null);
      } finally {
        setValidando(false);
      }
    }
  };

  const handleEditarCelda = (idxFila, campoKey, nuevoValor) => {
    setStaging((prev) => {
      if (!prev) return prev;
      const nuevasFilas = prev.filas.map((f, i) => {
        if (i !== idxFila) return f;
        return {
          ...f,
          datos: { ...f.datos, [campoKey]: nuevoValor },
          incluir: true,
        };
      });
      return { ...prev, filas: nuevasFilas };
    });
    setEdicionesPendientes(true);
  };

  const handleToggleIncluir = (idxFila) => {
    setStaging((prev) => {
      if (!prev) return prev;
      const nuevasFilas = prev.filas.map((f, i) =>
        i === idxFila ? { ...f, incluir: !f.incluir } : f
      );
      return { ...prev, filas: nuevasFilas };
    });
  };

  const handleEliminarFila = (idxFila) => {
    setStaging((prev) => {
      if (!prev) return prev;
      const nuevasFilas = prev.filas.filter((_, i) => i !== idxFila);
      return { ...prev, filas: nuevasFilas };
    });
    setEdicionesPendientes(true);
  };

  const handleRevalidar = async () => {
    if (!tipoImportacion || !staging) return;
    try {
      setValidando(true);
      const val = await RevalidarFilasContables(tipoImportacion, staging.filas);
      setStaging(val);
      setEdicionesPendientes(false);
      if (val.resumen.con_errores === 0) {
        toast.success(`Validación correcta: ${val.resumen.validas} fila(s) listas para importar.`);
      } else {
        toast.warning(`Aún quedan ${val.resumen.con_errores} fila(s) con errores por corregir.`);
      }
    } catch (err) {
      toast.error(err.message || "Error al re-validar filas");
    } finally {
      setValidando(false);
    }
  };

  const filasIncluidasValidas = useMemo(() => {
    if (!staging?.filas) return 0;
    return staging.filas.filter((f) => f.incluir && f.estado === "VALIDA").length;
  }, [staging]);

  const filasIncluidasConError = useMemo(() => {
    if (!staging?.filas) return 0;
    return staging.filas.filter((f) => f.incluir && f.estado === "ERROR").length;
  }, [staging]);

  const ejecutarConfirmacionStaging = async () => {
    if (!tipoImportacion || !staging) return;
    try {
      setProcesando(true);
      let filasAEnviar = staging.filas;

      // Si el usuario editó celdas sin pulsar Re-validar, re-validar primero automáticamente
      if (edicionesPendientes) {
        const val = await RevalidarFilasContables(tipoImportacion, staging.filas);
        setStaging(val);
        setEdicionesPendientes(false);
        filasAEnviar = val.filas;
        if (val.filas.some((f) => f.incluir && f.estado === "ERROR")) {
          toast.error("Corrige las filas marcadas en rojo antes de confirmar la importación.");
          return;
        }
      }

      const res = await ConfirmarFilasContables(tipoImportacion, filasAEnviar);
      setResultado(res);
      toast.success(res?.mensaje || "¡Importación completada con éxito!");
      if (onCompletado) await onCompletado(res);
      handleCerrar();
    } catch (err) {
      toast.error(err.message || "Error al confirmar la importación contable");
    } finally {
      setProcesando(false);
    }
  };

  const ejecutarImportacionDirecta = async (usarArchivoSubido = true) => {
    try {
      setProcesando(true);
      setResultado(null);
      const fileToSend = usarArchivoSubido ? archivo : null;
      const res = await onImportar(fileToSend);
      setResultado(res);
      toast.success(res?.mensaje || "¡Importación completada con éxito!");
      if (onCompletado) await onCompletado(res);
      handleCerrar();
    } catch (err) {
      toast.error(err.message || "Error al procesar el archivo Excel");
    } finally {
      setProcesando(false);
    }
  };

  const enModoEditor = Boolean(tipoImportacion && staging && Array.isArray(staging.filas));

  return (
    <Dialog open={abierto} onOpenChange={handleCerrar}>
      <DialogContent
        className={`${
          enModoEditor ? "max-w-[96vw] sm:max-w-5xl" : "max-w-md sm:max-w-lg"
        } max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700 shadow-md p-5 overflow-hidden`}
      >
        <DialogHeader className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] rounded border border-[#86EFAC] dark:border-[#166534] shrink-0">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {titulo}
                </DialogTitle>
                {descripcion && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {descripcion}
                  </p>
                )}
              </div>
            </div>

            {tipoImportacion && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={descargandoPlantilla || procesando}
                onClick={handleDescargarPlantilla}
                className="h-8 px-2.5 text-xs gap-1.5 shrink-0 border-sky-300 dark:border-sky-800 text-[#157A9E] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{descargandoPlantilla ? "Generando..." : "Plantilla demo (.xlsx)"}</span>
              </Button>
            )}
          </div>
        </DialogHeader>

        {/* Contenido Principal */}
        <div className="space-y-3 py-3 overflow-y-auto flex-1 min-h-0">
          <FileUploadField
            etiqueta="Archivo Excel (se pre-valida contra BD antes de guardar)"
            accept=".xlsx,.xls"
            archivo={archivo}
            onSeleccionar={handleSeleccionarArchivo}
            disabled={procesando || validando}
            placeholder="Haz clic o arrastra tu archivo Excel"
            ayuda="Formatos admitidos: .xlsx o .xls · Detección automática de errores y duplicados"
          />

          {validando && (
            <div className="p-3 rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-xs text-sky-800 dark:text-sky-300 flex items-center gap-2">
              <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
              <span>Analizando consistencia contable y verificando duplicados en la base de datos...</span>
            </div>
          )}

          {/* Grilla interactiva tipo Excel cuando hay datos pre-validados */}
          {enModoEditor && !validando && (
            <div className="space-y-2.5">
              {/* Resumen de validación */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-semibold border border-emerald-300 dark:border-emerald-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Válidas: {staging.resumen?.validas ?? 0}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 font-semibold border border-rose-300 dark:border-rose-800">
                    <XCircle className="h-3.5 w-3.5" />
                    Errores: {staging.resumen?.con_errores ?? 0}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-300 font-semibold border border-amber-300 dark:border-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Duplicados en BD: {staging.resumen?.duplicadas ?? 0}
                  </span>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRevalidar}
                  disabled={validando || procesando}
                  className="h-7 px-2.5 text-xs gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{edicionesPendientes ? "Re-validar cambios *" : "Re-validar"}</span>
                </Button>
              </div>

              {/* Tabla editable tipo hoja de cálculo */}
              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-auto max-h-[340px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 sticky top-0 z-10 text-[11px] uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="px-2 py-2 w-8 text-center">Inc.</th>
                      <th className="px-2 py-2 w-10">Fila</th>
                      <th className="px-2 py-2 w-28">Estado</th>
                      {(staging.columnas || []).map((col) => (
                        <th key={col.key} className="px-2 py-2 min-w-[110px]">
                          {col.label}
                        </th>
                      ))}
                      <th className="px-2 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {staging.filas.length === 0 ? (
                      <tr>
                        <td
                          colSpan={(staging.columnas?.length || 0) + 4}
                          className="py-8 text-center text-slate-500"
                        >
                          Sin filas para importar.
                        </td>
                      </tr>
                    ) : (
                      staging.filas.map((filaObj, idxFila) => {
                        const erroresPorCampo = Object.fromEntries(
                          (filaObj.errores || []).map((e) => [e.campo, e.mensaje])
                        );
                        const esError = filaObj.estado === "ERROR";
                        const esDup = filaObj.estado === "DUPLICADO";

                        return (
                          <tr
                            key={`row-${filaObj.fila}-${idxFila}`}
                            className={
                              esError
                                ? "bg-rose-50/70 dark:bg-rose-950/25"
                                : esDup
                                ? "bg-amber-50/70 dark:bg-amber-950/25"
                                : "bg-white dark:bg-slate-900"
                            }
                          >
                            <td className="px-2 py-1.5 text-center align-top">
                              <input
                                type="checkbox"
                                checked={Boolean(filaObj.incluir)}
                                onChange={() => handleToggleIncluir(idxFila)}
                                disabled={esDup}
                                title={esDup ? "Registro duplicado omitido por prevención contable" : "Incluir fila"}
                                className="mt-1.5 accent-[#1C96C5] cursor-pointer"
                              />
                            </td>
                            <td className="px-2 py-2 font-mono text-[11px] text-slate-500 align-top">
                              #{filaObj.fila}
                            </td>
                            <td className="px-2 py-1.5 align-top">
                              {esError ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold">
                                  Error ({filaObj.errores?.length || 1})
                                </span>
                              ) : esDup ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold">
                                    Duplicado
                                  </span>
                                  {filaObj.duplicado_detalle && (
                                    <p className="text-[10px] leading-tight text-amber-800 dark:text-amber-300 max-w-[150px]">
                                      {filaObj.duplicado_detalle}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-semibold">
                                  Válida
                                </span>
                              )}
                            </td>

                            {(staging.columnas || []).map((col) => {
                              const errMsg = erroresPorCampo[col.key];
                              const val = filaObj.datos?.[col.key] ?? "";
                              return (
                                <td key={col.key} className="px-1.5 py-1.5 align-top">
                                  {col.type === "select" ? (
                                    <select
                                      value={String(val)}
                                      onChange={(e) => handleEditarCelda(idxFila, col.key, e.target.value)}
                                      className={`w-full h-7 px-1.5 rounded border text-xs bg-white dark:bg-slate-950 ${
                                        errMsg
                                          ? "border-rose-500 ring-1 ring-rose-400"
                                          : "border-slate-300 dark:border-slate-700"
                                      }`}
                                    >
                                      {(col.options || []).map((op) => (
                                        <option key={op} value={op}>
                                          {op}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type={col.type === "number" ? "number" : col.type === "date" ? "date" : "text"}
                                      step={col.type === "number" ? "0.01" : undefined}
                                      value={String(val)}
                                      onChange={(e) => handleEditarCelda(idxFila, col.key, e.target.value)}
                                      className={`w-full h-7 px-1.5 rounded border text-xs font-mono bg-white dark:bg-slate-950 ${
                                        errMsg
                                          ? "border-rose-500 ring-1 ring-rose-400 text-rose-900 dark:text-rose-200"
                                          : "border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                                      }`}
                                    />
                                  )}
                                  {errMsg && (
                                    <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5 leading-tight">
                                      {errMsg}
                                    </p>
                                  )}
                                </td>
                              );
                            })}

                            <td className="px-1.5 py-1.5 align-top">
                              <button
                                type="button"
                                onClick={() => handleEliminarFila(idxFila)}
                                title="Quitar fila"
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Opción rápida del archivo del servidor (cuando aún no se ha subido archivo manual) */}
          {!enModoEditor && (
            <>
              <div className="relative my-2">
                <div className="absolute inset-0 flex items-center">
                  <span className="w-full border-t border-slate-200 dark:border-slate-800" />
                </div>
                <div className="relative flex justify-center text-[11px] uppercase">
                  <span className="bg-white dark:bg-slate-900 px-2.5 text-slate-600 dark:text-slate-400 font-medium">
                    o sincronizar archivo predeterminado
                  </span>
                </div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Database className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {archivoPredeterminadoNombre}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Archivo oficial precargado
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={procesando}
                  onClick={() => ejecutarImportacionDirecta(false)}
                  className="text-xs h-8 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 font-medium rounded text-slate-700 dark:text-slate-200"
                >
                  Procesar Oficial
                </Button>
              </div>
            </>
          )}

          {resultado && (
            <div className="p-3 bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] rounded text-left space-y-1">
              <div className="flex items-center gap-2 text-[#15803D] dark:text-[#4ADE80] text-xs font-bold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{resultado.mensaje || "Registros procesados exitosamente"}</span>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
          <Button
            type="button"
            variant="ghost"
            onClick={handleCerrar}
            disabled={procesando || validando}
            className="text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs h-8 rounded"
          >
            Cancelar
          </Button>

          {enModoEditor ? (
            <Button
              type="button"
              variant="brand"
              disabled={procesando || validando || (!edicionesPendientes && (filasIncluidasValidas === 0 || filasIncluidasConError > 0))}
              onClick={ejecutarConfirmacionStaging}
              className="text-xs h-8 rounded font-semibold gap-1.5 cursor-pointer"
            >
              {procesando ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Importando...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {edicionesPendientes
                      ? "Validar e Importar cambios"
                      : `Confirmar e Importar (${filasIncluidasValidas} válidas)`}
                  </span>
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              variant="brand"
              disabled={!archivo || procesando || validando}
              onClick={() => ejecutarImportacionDirecta(true)}
              className="text-xs h-8 rounded font-semibold gap-1.5 cursor-pointer"
            >
              {procesando ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <>
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Importar Excel</span>
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
