import React from "react";
import { FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * EstadoVacio - Vista de estado vacío minimalista industrial sin emojis.
 */
export default function EstadoVacio({
  icono = null,
  titulo = "No se encontraron registros",
  descripcion = "No hay datos disponibles para mostrar con los filtros aplicados.",
  accionTexto = null,
  onAccion = null,
  className = "",
}) {
  const IconoComponent = icono || (
    <FolderOpen className="h-8 w-8 text-slate-500 dark:text-slate-400 stroke-[1.5]" />
  );

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900",
        className
      )}
    >
      <div className="p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-slate-600 dark:text-slate-400 mb-3">
        {IconoComponent}
      </div>
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
        {titulo}
      </h3>
      {descripcion && (
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-sm">
          {descripcion}
        </p>
      )}
      {accionTexto && onAccion && (
        <Button
          onClick={onAccion}
          variant="outline"
          size="sm"
          className="mt-4 rounded cursor-pointer"
        >
          {accionTexto}
        </Button>
      )}
    </div>
  );
}
