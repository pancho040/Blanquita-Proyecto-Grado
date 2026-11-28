import React from "react";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

/**
 * Componente de barra de paginación para tablas.
 */
export default function PaginacionTabla({
  paginaActual,
  totalPaginas,
  totalItems,
  pageSize,
  indiceInicio,
  indiceFin,
  puedeRetroceder,
  puedeAvanzar,
  cambiarPagina,
  cambiarPageSize,
  opcionesPageSize = [10, 20, 50, 100],
}) {
  if (totalItems === 0) return null;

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
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 select-none print:hidden">
      {/* Información de rango y selector de tamaño */}
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tabular-nums">
          Mostrando <strong className="text-slate-900 dark:text-slate-100">{indiceInicio}</strong> a{" "}
          <strong className="text-slate-900 dark:text-slate-100">{indiceFin}</strong> de{" "}
          <strong className="text-slate-900 dark:text-slate-100">{totalItems}</strong> registros
        </span>

        {cambiarPageSize && (
          <div className="flex items-center gap-1.5 ml-2 border-l border-slate-200 dark:border-slate-800 pl-3">
            <span className="text-slate-600 dark:text-slate-400">Filas:</span>
            <select
              aria-label="Registros por página"
              value={pageSize}
              onChange={(e) => cambiarPageSize(e.target.value)}
              className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] cursor-pointer"
            >
              {opcionesPageSize.map((opt) => (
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
          className="min-h-8 min-w-8 rounded cursor-pointer disabled:cursor-not-allowed"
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
          className="min-h-8 px-2.5 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed gap-1"
        >
          <ChevronLeft size={14} />
          <span className="hidden sm:inline">Anterior</span>
        </Button>

        {/* Números de página */}
        <div className="flex items-center gap-1 px-1">
          {generarPaginas().map((p, idx) => {
            if (p === "...") {
              return (
                <span key={`dots-${idx}`} className="px-1.5 text-slate-500 dark:text-slate-400">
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
                className={`min-h-8 min-w-8 px-2 rounded text-xs font-semibold font-mono tabular-nums transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5] ${
                  esActiva
                    ? "bg-[#1C96C5] text-white border border-[#1C96C5]"
                    : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700"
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
          className="min-h-8 px-2.5 rounded text-xs font-medium cursor-pointer disabled:cursor-not-allowed gap-1"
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
          className="min-h-8 min-w-8 rounded cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronsRight size={14} />
        </Button>
      </div>
    </div>
  );
}
