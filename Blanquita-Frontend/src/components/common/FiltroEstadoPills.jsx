import React from "react";

/**
 * FiltroEstadoPills: Filtros de estado en cápsula para tablas de datos.
 * @param {Array<{ id: string, label: string, count?: number|string, color?: string }>} opciones
 * @param {string} valorSeleccionado
 * @param {(id: string) => void} alSeleccionar
 * @param {string} [className]
 */
export default function FiltroEstadoPills({
  opciones = [],
  valorSeleccionado,
  alSeleccionar,
  className = "",
}) {
  if (!opciones || opciones.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 py-1 ${className}`}>
      {opciones.map((op) => {
        const activo = op.id === valorSeleccionado;
        return (
          <button
            key={op.id}
            type="button"
            onClick={() => alSeleccionar(op.id)}
            className={`h-7 px-2.5 text-xs rounded border transition-all flex items-center gap-1.5 cursor-pointer select-none ${
              activo
                ? "bg-slate-900 dark:bg-[#1C96C5] text-white border-slate-900 dark:border-[#1C96C5] font-semibold shadow-2xs"
                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 font-medium"
            }`}
          >
            <span>{op.label}</span>
            {op.count !== undefined && op.count !== null && (
              <span
                className={`px-1 rounded text-[10px] font-mono leading-none ${
                  activo ? "bg-white/20 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                {op.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
