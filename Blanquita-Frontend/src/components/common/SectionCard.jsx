import React from "react";
import { cn } from "@/lib/utils";

/**
 * SectionCard: Plantilla unificada de tarjeta/contenedor de sección con soporte completo para modo oscuro.
 */
export default function SectionCard({
  titulo = null,
  subtitulo = null,
  icono: Icono = null,
  acciones = null,
  children,
  className = "",
  bodyClassName = "",
  sinPaddingBody = false,
}) {
  return (
    <section
      className={cn(
        "bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden",
        className
      )}
    >
      {(titulo || acciones) && (
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-900/80">
          <div className="flex items-center gap-2 min-w-0">
            {Icono && (
              <Icono className="h-4 w-4 text-[#1C96C5] dark:text-sky-400 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              {titulo && (
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {titulo}
                </h2>
              )}
              {subtitulo && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {subtitulo}
                </p>
              )}
            </div>
          </div>
          {acciones && <div className="flex items-center gap-2 shrink-0">{acciones}</div>}
        </div>
      )}
      <div className={cn(sinPaddingBody ? "" : "p-4", bodyClassName)}>{children}</div>
    </section>
  );
}
