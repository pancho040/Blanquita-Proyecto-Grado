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
        "bg-[var(--surface-card)] rounded-[var(--radius-card)] border border-[var(--border-default)] overflow-hidden",
        className
      )}
    >
      {(titulo || acciones) && (
        <div className="px-4 py-3 border-b border-[var(--border-default)] flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            {Icono && (
              <Icono className="h-4 w-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              {titulo && (
                <h2 className="text-[length:var(--fs-section-title)] font-bold text-[var(--text-primary)] truncate">
                  {titulo}
                </h2>
              )}
              {subtitulo && (
                <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] truncate">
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
