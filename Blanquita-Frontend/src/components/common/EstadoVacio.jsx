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
    <FolderOpen className="h-8 w-8 text-[var(--text-muted)] stroke-[1.5]" />
  );

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center p-8 sm:p-12 text-center rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)]",
        className
      )}
    >
      <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-[var(--radius-control)] text-[var(--text-secondary)] mb-3">
        {IconoComponent}
      </div>
      <h3 className="text-[length:var(--fs-section-title)] font-semibold text-[var(--text-primary)] tracking-tight">
        {titulo}
      </h3>
      {descripcion && (
        <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-1 max-w-sm">
          {descripcion}
        </p>
      )}
      {accionTexto && onAccion && (
        <Button
          onClick={onAccion}
          variant="outline"
          size="sm"
          className="mt-4 rounded-[var(--radius-control)] cursor-pointer"
        >
          {accionTexto}
        </Button>
      )}
    </div>
  );
}
