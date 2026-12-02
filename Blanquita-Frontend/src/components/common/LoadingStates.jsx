import React from "react";
import { cn } from "@/lib/utils";

/**
 * LoadingStates - Sistema global y estandarizado de Skeletons para el ERP Blanquita.
 * Consume los tokens globales de `src/styles/tokens.css` (superficies, bordes, radios).
 * Toda carga de datos (páginas, tablas, KPIs, listas y cuerpos de modales) debe usar
 * estos componentes en lugar de spinners o textos "Cargando...".
 */

/**
 * Bloque base de skeleton.
 */
export function SkeletonBlock({ className = "", width, height, style = {} }) {
  return (
    <div
      className={cn(
        "bg-slate-200 dark:bg-slate-800 rounded-[var(--radius-control)] animate-pulse",
        className
      )}
      style={{
        width: width,
        height: height,
        ...style,
      }}
      aria-hidden="true"
    />
  );
}

/**
 * Skeleton para una fila individual dentro de un <tbody> / <TableBody>.
 */
export function SkeletonRow({ cols = 6, rowIdx = 0 }) {
  return (
    <tr className="border-b border-[var(--border-subtle)]">
      {Array.from({ length: cols }).map((_, cIdx) => (
        <td key={cIdx} className="px-[var(--table-cell-x)] py-[var(--table-cell-y)]">
          <SkeletonBlock
            className={cn(
              "h-3.5",
              cIdx === 0
                ? "w-3/4"
                : cIdx === cols - 1
                  ? "w-16 ml-auto"
                  : (cIdx + rowIdx) % 2 === 0
                    ? "w-24"
                    : "w-20"
            )}
          />
        </td>
      ))}
    </tr>
  );
}

/**
 * Múltiples filas skeleton para usar directamente dentro de un <tbody> / <TableBody>.
 */
export function SkeletonRows({ rows = 5, cols = 6 }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <SkeletonRow key={rIdx} cols={cols} rowIdx={rIdx} />
      ))}
    </>
  );
}

/**
 * Skeleton para tablas completas con cabecera y filas.
 */
export function SkeletonTable({
  rows = 5,
  cols = 6,
  headers = null,
  className = "",
}) {
  return (
    <div
      className={cn(
        "w-full border border-[var(--border-default)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface-card)]",
        className
      )}
      aria-busy="true"
      aria-label="Cargando tabla de datos"
    >
      <div className="overflow-x-auto">
        <table className="w-full text-[length:var(--fs-table-cell)] text-left border-collapse">
          <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)]">
            <tr>
              {headers && headers.length === cols
                ? headers.map((h, idx) => (
                    <th
                      key={idx}
                      className={cn(
                        "px-[var(--table-cell-x)] py-[var(--table-cell-y)] text-[length:var(--fs-table-head)] font-semibold text-[var(--text-secondary)] uppercase tracking-wider",
                        idx === cols - 1 ? "text-right" : "text-left"
                      )}
                    >
                      {h}
                    </th>
                  ))
                : Array.from({ length: cols }).map((_, idx) => (
                    <th key={idx} className="px-[var(--table-cell-x)] py-[var(--table-cell-y)]">
                      <SkeletonBlock
                        className={cn(
                          "h-3",
                          idx === cols - 1 ? "w-14 ml-auto" : "w-20"
                        )}
                      />
                    </th>
                  ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            <SkeletonRows rows={rows} cols={cols} />
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Skeleton para cuadrículas de métricas y KPIs ejecutivos.
 */
export function SkeletonMetrics({
  count = 4,
  columnsClass = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  className = "",
}) {
  return (
    <div
      className={cn("grid gap-3", columnsClass, className)}
      aria-busy="true"
      aria-label="Cargando métricas"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-[var(--surface-card)] p-[var(--card-pad)] rounded-[var(--radius-card)] border border-[var(--border-default)] space-y-2.5"
        >
          <div className="flex justify-between items-center">
            <SkeletonBlock className="h-3 w-28" />
            <SkeletonBlock className="h-6 w-6 rounded-[var(--radius-control)]" />
          </div>
          <div className="pt-1">
            <SkeletonBlock className="h-7 w-36" />
          </div>
          <SkeletonBlock className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton para vistas basadas en tarjetas (cards).
 */
export function SkeletonCards({
  count = 3,
  columnsClass = "grid-cols-1 md:grid-cols-2 lg:grid-cols-3",
  className = "",
}) {
  return (
    <div
      className={cn("grid gap-3", columnsClass, className)}
      aria-busy="true"
      aria-label="Cargando tarjetas"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-[var(--surface-card)] p-[var(--card-pad)] rounded-[var(--radius-card)] border border-[var(--border-default)] space-y-3"
        >
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-4 w-32" />
            </div>
            <SkeletonBlock className="h-4 w-16" />
          </div>
          <div className="space-y-2">
            <SkeletonBlock className="h-3 w-full" />
            <SkeletonBlock className="h-3 w-4/5" />
            <SkeletonBlock className="h-3 w-2/3" />
          </div>
          <div className="pt-2 flex justify-between items-center border-t border-[var(--border-subtle)]">
            <SkeletonBlock className="h-3.5 w-20" />
            <SkeletonBlock className="h-6 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton para listas apiladas dentro de tarjetas, dashboards o pestañas.
 */
export function SkeletonList({ rows = 4, className = "" }) {
  return (
    <div
      className={cn("space-y-2.5 py-2", className)}
      aria-busy="true"
      aria-label="Cargando lista"
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-3 py-2 border-b border-[var(--border-subtle)] last:border-b-0"
        >
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonBlock className={idx % 2 === 0 ? "h-3.5 w-2/5" : "h-3.5 w-1/2"} />
            <SkeletonBlock className="h-3 w-3/4" />
          </div>
          <SkeletonBlock className="h-4 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton estándar para cuerpos de modales mientras cargan detalles o formularios.
 */
export function SkeletonModal({ rows = 4, showSummary = true, className = "" }) {
  return (
    <div
      className={cn("space-y-4 py-2", className)}
      aria-busy="true"
      aria-label="Cargando contenido"
    >
      {showSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <div className="p-3 rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-2">
            <SkeletonBlock className="h-2.5 w-16" />
            <SkeletonBlock className="h-5 w-24" />
          </div>
          <div className="p-3 rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-2">
            <SkeletonBlock className="h-2.5 w-20" />
            <SkeletonBlock className="h-5 w-28" />
          </div>
          <div className="p-3 rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-2 hidden sm:block">
            <SkeletonBlock className="h-2.5 w-16" />
            <SkeletonBlock className="h-5 w-20" />
          </div>
        </div>
      )}
      <SkeletonList rows={rows} />
    </div>
  );
}

/**
 * Skeleton estándar para vistas completas (header + métricas opcionales + contenido).
 */
export function SkeletonPage({
  showMetrics = false,
  rows = 5,
  cols = 6,
  mode = "table",
  className = "",
}) {
  return (
    <div
      className={cn("space-y-4", className)}
      aria-busy="true"
      aria-label="Cargando vista"
    >
      <div className="flex items-center justify-between gap-3 p-[var(--card-pad)] rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)]">
        <SkeletonBlock className="h-5 w-48" />
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-[var(--control-height)] w-32" />
          <SkeletonBlock className="h-[var(--control-height)] w-24" />
        </div>
      </div>
      {showMetrics && <SkeletonMetrics count={4} />}
      {mode === "form" ? (
        <div className="p-[var(--card-pad)] rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)] space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {Array.from({ length: rows }).map((_, idx) => (
              <div key={idx} className="space-y-1.5">
                <SkeletonBlock className="h-3 w-28" />
                <SkeletonBlock className="h-[var(--control-height)] w-full" />
              </div>
            ))}
          </div>
        </div>
      ) : mode === "cards" ? (
        <SkeletonCards count={rows} />
      ) : (
        <SkeletonTable rows={rows} cols={cols} />
      )}
    </div>
  );
}

export default {
  SkeletonBlock,
  SkeletonRow,
  SkeletonRows,
  SkeletonTable,
  SkeletonMetrics,
  SkeletonCards,
  SkeletonList,
  SkeletonModal,
  SkeletonPage,
};
