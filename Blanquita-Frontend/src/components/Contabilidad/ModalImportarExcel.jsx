import React, { useState } from "react";
import {
  FileSpreadsheet,
  CheckCircle2,
  RefreshCw,
  Database,
  FileUp,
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

export default function ModalImportarExcel({
  abierto,
  onCerrar,
  titulo = "Importar Datos desde Excel",
  descripcion = "Sube un archivo de cálculo (.xlsx) o procesa el archivo oficial del sistema.",
  archivoPredeterminadoNombre = "Archivo Oficial del Sistema (.xlsx)",
  onImportar,
  onCompletado,
}) {
  const [archivo, setArchivo] = useState(null);
  const [procesando, setProcesando] = useState(false);
  const [resultado, setResultado] = useState(null);

  const handleCerrar = () => {
    if (procesando) return;
    setArchivo(null);
    setResultado(null);
    onCerrar();
  };

  const handleSeleccionarArchivo = (file) => {
    if (!file) {
      setArchivo(null);
      return;
    }
    if (!file.name.endsWith(".xlsx") && !file.name.endsWith(".xls")) {
      toast.error("Por favor selecciona un archivo Excel (.xlsx o .xls)");
      return;
    }
    setArchivo(file);
    setResultado(null);
  };

  const ejecutarImportacion = async (usarArchivoSubido = true) => {
    try {
      setProcesando(true);
      setResultado(null);
      const fileToSend = usarArchivoSubido ? archivo : null;
      const res = await onImportar(fileToSend);
      setResultado(res);
      toast.success(res?.mensaje || "¡Importación completada con éxito!");
      if (onCompletado) {
        onCompletado(res);
      }
    } catch (err) {
      toast.error(err.message || "Error al procesar el archivo Excel");
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={handleCerrar}>
      <DialogContent className="max-w-md sm:max-w-lg bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700 shadow-md p-5">
        <DialogHeader className="space-y-1 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] rounded border border-[#86EFAC] dark:border-[#166534]">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100">
                {titulo}
              </DialogTitle>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {descripcion}
              </p>
            </div>
          </div>
        </DialogHeader>

        {/* Contenido Principal */}
        <div className="space-y-3 py-2">
          <FileUploadField
            etiqueta="Archivo Excel"
            accept=".xlsx,.xls"
            archivo={archivo}
            onSeleccionar={handleSeleccionarArchivo}
            disabled={procesando}
            placeholder="Haz clic o arrastra tu archivo Excel (.xlsx o .xls)"
            ayuda="Formatos admitidos: .XLSX o .XLS"
          />

          {/* Opción rápida del archivo del servidor */}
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
              onClick={() => ejecutarImportacion(false)}
              className="text-xs h-8 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 font-medium rounded text-slate-700 dark:text-slate-200"
            >
              Procesar Oficial
            </Button>
          </div>

          {/* Resultado de la Importación */}
          {resultado && (
            <div className="p-3 bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] rounded text-left space-y-1">
              <div className="flex items-center gap-2 text-[#15803D] dark:text-[#4ADE80] text-xs font-bold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{resultado.mensaje || "Registros procesados exitosamente"}</span>
              </div>
              {resultado.detalle && (
                <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5 pl-6 font-mono">
                  {Object.entries(resultado.detalle)
                    .filter(([k]) => k !== "Archivo")
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between">
                        <span className="text-slate-600 dark:text-slate-400">{k}:</span>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{String(v)}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <Button
            type="button"
            variant="ghost"
            onClick={handleCerrar}
            disabled={procesando}
            className="text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs h-8 rounded"
          >
            {resultado ? "Cerrar" : "Cancelar"}
          </Button>

          {archivo && (
            <Button
              type="button"
              onClick={() => ejecutarImportacion(true)}
              disabled={procesando}
              className="bg-[#15803D] hover:bg-green-800 text-white text-xs h-8 flex items-center gap-1.5 rounded font-medium border-0"
            >
              {procesando ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Procesando...</span>
                </>
              ) : (
                <>
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Subir e Importar</span>
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
