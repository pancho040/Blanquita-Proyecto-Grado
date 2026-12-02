import React from "react";
import { Button } from "@/components/ui/button";
import { PAGINATION } from "@/styles/designTokens";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

/**
 * Componente de barra de paginación estandarizado para todas las tablas del ERP.
 */
export default function PaginacionTabla({
  paginaActual,
  totalPaginas,
  totalItems,
  pageSize = PAGINATION.defaultSize,
  indiceInicio,
  indiceFin,
  puedeRetroceder,
  puedeAvanzar,
  cambiarPagina,
  cambiarPageSize,
  opcionesPageSize = PAGINATION.options,
}) {
  if (totalItems === 0) return null;

  const opcionesEfectivas = opcionesPageSize.includes(Number(pageSize))
    ? opcionesPageSize
    : [...opcionesPageSize, Number(pageSize)].filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);

  // Generar páginas a mostrar con elipsis si son muchas
  const generarPaginas = () => {
    const paginas = [];
    const delta = 1;

    const rangoIzq = Math.max(2, paginaActual - delta);
    const rangoDer = Math.min(totalPaginas - 1, paginaActual + delta);

    paginas.push(1);

    if (rangoIzq > 2) {
      paginas.push("...");
    }

    for (let i = rangoIzq; i <= rangoDer; i++) {
      paginas.push(i);
    }

    if (rangoDer < totalPaginas - 1) {
      paginas.push("...");
    }

    if (totalPaginas > 1) {
      paginas.push(totalPaginas);
    }

    return paginas;
  };

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-[var(--surface-card)] border-t border-[var(--border-default)] text-[length:var(--fs-control)] text-[var(--text-secondary)] select-none print:hidden">
      {/* Información de rango y selector de tamaño */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tabular-nums">
          Mostrando <strong className="text-[var(--text-primary)]">{indiceInicio}</strong> a{" "}
          <strong className="text-[var(--text-primary)]">{indiceFin}</strong> de{" "}
          <strong className="text-[var(--text-primary)]">{totalItems}</strong> registros
        </span>

        {cambiarPageSize && (
          <div className="flex items-center gap-1.5 ml-2 border-l border-[var(--border-default)] pl-3">
            <span className="text-[var(--text-secondary)]">Filas:</span>
            <select
              aria-label="Registros por página"
              value={pageSize}
              onChange={(e) => cambiarPageSize(e.target.value)}
              className="h-[var(--control-height)] px-2 rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] text-[length:var(--fs-control)] font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)] cursor-pointer"
            >
              {opcionesEfectivas.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Controles de navegación */}
      <div className="flex items-center gap-1">
        {/* Ir a la primera página */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={!puedeRetroceder}
          onClick={() => cambiarPagina(1)}
          title="Primera página"
          aria-label="Primera página"
          className="h-[var(--control-height)] w-[var(--control-height)] rounded-[var(--radius-control)] cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronsLeft size={14} />
        </Button>

        {/* Anterior */}
        <Button
          type="button"
          variant="outline"
          size="default"
          disabled={!puedeRetroceder}
          onClick={() => cambiarPagina(paginaActual - 1)}
          className="h-[var(--control-height)] px-2.5 rounded-[var(--radius-control)] text-[length:var(--fs-control)] font-medium cursor-pointer disabled:cursor-not-allowed gap-1"
        >
          <ChevronLeft size={14} />
          <span className="hidden sm:inline">Anterior</span>
        </Button>

        {/* Números de página */}
        <div className="flex items-center gap-1 px-1">
          {generarPaginas().map((p, idx) => {
            if (p === "...") {
              return (
                <span key={`dots-${idx}`} className="px-1.5 text-[var(--text-muted)]">
                  ...
                </span>
              );
            }
            const esActiva = p === paginaActual;
            return (
              <button
                key={`page-${p}`}
                type="button"
                aria-current={esActiva ? "page" : undefined}
                onClick={() => cambiarPagina(p)}
                className={`min-h-[var(--control-height)] min-w-[var(--control-height)] px-2 rounded-[var(--radius-control)] text-[length:var(--fs-control)] font-semibold font-mono tabular-nums transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                  esActiva
                    ? "bg-[var(--brand)] text-[var(--brand-foreground)] border border-[var(--brand)]"
                    : "bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] border border-[var(--border-default)]"
                }`}
              >
                {p}
              </button>
            );
          })}
        </div>

        {/* Siguiente */}
        <Button
          type="button"
          variant="outline"
          size="default"
          disabled={!puedeAvanzar}
          onClick={() => cambiarPagina(paginaActual + 1)}
          className="h-[var(--control-height)] px-2.5 rounded-[var(--radius-control)] text-[length:var(--fs-control)] font-medium cursor-pointer disabled:cursor-not-allowed gap-1"
        >
          <span className="hidden sm:inline">Siguiente</span>
          <ChevronRight size={14} />
        </Button>

        {/* Ir a la última página */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={!puedeAvanzar}
          onClick={() => cambiarPagina(totalPaginas)}
          title="Última página"
          aria-label="Última página"
          className="h-[var(--control-height)] w-[var(--control-height)] rounded-[var(--radius-control)] cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronsRight size={14} />
        </Button>
      </div>
    </div>
  );
}
