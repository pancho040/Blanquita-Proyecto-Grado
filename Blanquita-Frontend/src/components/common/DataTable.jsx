import React from "react";
import { cn } from "@/lib/utils";
import { SkeletonTable } from "./LoadingStates";
import EstadoVacio from "./EstadoVacio";
import EstadoError from "./EstadoError";
import PaginacionTabla from "./PaginacionTabla";

/**
 * Helper de alineación de celdas según DESIGN.md:
 * - Textos descriptivos: izquierda
 * - Fechas, códigos y estados: centro
 * - Cantidades, montos y saldos (`numeric`): derecha con `font-mono tabular-nums`
 */
export function alinearCeldaTabla(align = "left", numeric = false) {
  if (numeric || align === "right") {
    return "text-right font-mono tabular-nums";
  }
  if (align === "center") {
    return "text-center";
  }
  return "text-left";
}

/**
 * DataTable - Tabla operativa canónica para Papelera Blanquita ERP.
 * Incluye contenedor responsivo (`overflow-x-auto`), bordes de 1px, radio de 4px,
 * estados integrados de carga/error/vacío y soporte opcional de PaginacionTabla.
 */
export default function DataTable({
  columnas = null,
  columns = null,
  datos = null,
  data = null,
  getRowKey = null,
  onRowClick = null,
  cargando = false,
  loading = false,
  skeletonRows = 5,
  error = null,
  onReintentar = null,
  vacioTitulo = "No se encontraron registros",
  vacioDescripcion = "No hay datos disponibles para mostrar con los filtros aplicados.",
  vacioAccionTexto = null,
  onVacioAccion = null,
  paginacion = null,
  zebra = true,
  caption = null,
  footer = null,
  className = "",
  tableClassName = "",
}) {
  const cols = columnas || columns || [];
  const rows = datos || data || [];
  const estaCargando = Boolean(cargando || loading);

  if (estaCargando) {
    return (
      <SkeletonTable
        rows={skeletonRows}
        cols={Math.max(cols.length, 4)}
        headers={cols.length > 0 ? cols.map((c) => c.header || c.titulo || "") : null}
        className={className}
      />
    );
  }

  if (error) {
    const mensajeError = typeof error === "string" ? error : error?.message;
    return (
      <EstadoError
        mensaje={mensajeError}
        onReintentar={onReintentar}
        className={className}
      />
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <EstadoVacio
        titulo={vacioTitulo}
        descripcion={vacioDescripcion}
        accionTexto={vacioAccionTexto}
        onAccion={onVacioAccion}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        "w-full rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)] overflow-hidden",
        className
      )}
    >
      <div className="w-full overflow-x-auto">
        <table className={cn("w-full border-collapse text-[length:var(--fs-table-cell)]", tableClassName)}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)]">
            <tr>
              {cols.map((col, idx) => {
                const headerLabel = col.header ?? col.titulo ?? col.label ?? "";
                const alignClass = alinearCeldaTabla(col.align, col.numeric);
                return (
                  <th
                    key={col.key || `col-${idx}`}
                    scope="col"
                    className={cn(
                      "px-[var(--table-cell-x)] py-[var(--table-cell-y)] text-[length:var(--fs-table-head)] font-semibold uppercase tracking-wider text-[var(--text-secondary)] whitespace-nowrap",
                      alignClass,
                      col.headerClassName
                    )}
                  >
                    {headerLabel}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.map((row, rowIdx) => {
              const rowKey = getRowKey
                ? getRowKey(row, rowIdx)
                : row?.id ?? row?.Id ?? row?.ID ?? `row-${rowIdx}`;

              return (
                <tr
                  key={rowKey}
                  onClick={onRowClick ? () => onRowClick(row, rowIdx) : undefined}
                  className={cn(
                    "transition-colors duration-150 hover:bg-[var(--surface-hover)]",
                    zebra && "even:bg-[var(--surface-subtle)]",
                    onRowClick && "cursor-pointer"
                  )}
                >
                  {cols.map((col, colIdx) => {
                    const alignClass = alinearCeldaTabla(col.align, col.numeric);
                    const content = col.render
                      ? col.render(row, rowIdx)
                      : row?.[col.key] ?? "—";

                    return (
                      <td
                        key={col.key || `cell-${rowIdx}-${colIdx}`}
                        className={cn(
                          "px-[var(--table-cell-x)] py-[var(--table-cell-y)] text-[length:var(--fs-table-cell)] text-[var(--text-primary)] align-middle",
                          alignClass,
                          col.className
                        )}
                      >
                        {content}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {footer && (
            <tfoot className="bg-[var(--surface-subtle)] border-t border-[var(--border-default)] font-semibold text-[var(--text-primary)]">
              {footer}
            </tfoot>
          )}
        </table>
      </div>

      {paginacion && <PaginacionTabla {...paginacion} />}
    </div>
  );
}
