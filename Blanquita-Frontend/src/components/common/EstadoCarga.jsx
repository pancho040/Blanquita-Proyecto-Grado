import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * EstadoCarga - Componente de carga sobrio e industrial.
 */
export default function EstadoCarga({
  mensaje = "Cargando información...",
  className = "",
  inline = false,
}) {
  if (inline) {
    return (
      <span className={cn("inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400", className)}>
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1C96C5] dark:text-[#38BDF8]" />
        <span>{mensaje}</span>
      </span>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center p-12 text-center rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900",
        className
      )}
    >
      <Loader2 className="h-6 w-6 animate-spin text-[#1C96C5] dark:text-[#38BDF8] mb-2.5" />
      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{mensaje}</p>
    </div>
  );
}
