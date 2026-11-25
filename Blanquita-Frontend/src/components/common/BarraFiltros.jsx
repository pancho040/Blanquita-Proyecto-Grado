import React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * BarraFiltros: Barra unificada de filtros de búsqueda, selects y acciones.
 * @param {string} [busqueda]
 * @param {(val: string) => void} [alCambiarBusqueda]
 * @param {string} [placeholderBusqueda="Buscar..."]
 * @param {React.ReactNode} [filtros]
 * @param {React.ReactNode} [acciones]
 * @param {string} [className]
 */
export function FilterSelect({
  value,
  onChange,
  options = [],
  label = null,
  className = "",
  ...props
}) {
  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      {label && (
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {label}
        </span>
      )}
      <select
        value={value}
        onChange={(e) => onChange?.(e.target.value, e)}
        className="h-8 px-2.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:ring-1 focus:ring-[#1C96C5] focus:border-[#1C96C5] cursor-pointer transition-colors"
        {...props}
      >
        {options.map((op) => (
          <option key={String(op.value)} value={op.value}>
            {op.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterDateInput({
  value,
  onChange,
  label = null,
  className = "",
  ...props
}) {
  return (
    <div className={`inline-flex items-center gap-1.5 ${className}`}>
      {label && (
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {label}
        </span>
      )}
      <Input
        type="date"
        value={value}
        onChange={(e) => onChange?.(e.target.value, e)}
        className="h-8 w-auto text-xs rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
        {...props}
      />
    </div>
  );
}

export default function BarraFiltros({
  busqueda = "",
  alCambiarBusqueda,
  placeholderBusqueda = "Buscar por código, nombre o descripción...",
  filtros = null,
  acciones = null,
  className = "",
}) {
  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-2xs ${className}`}
    >
      {/* Buscador de texto */}
      <div className="flex-1 flex items-center gap-2.5 flex-wrap min-w-0">
        {alCambiarBusqueda && (
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <Input
              type="text"
              placeholder={placeholderBusqueda}
              value={busqueda}
              onChange={(e) => alCambiarBusqueda(e.target.value)}
              className="pl-8 h-8 text-xs rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus-visible:ring-1 focus-visible:ring-[#1C96C5]"
            />
          </div>
        )}
        {filtros && <div className="flex items-center gap-2 flex-wrap">{filtros}</div>}
      </div>

      {/* Acciones del lado derecho */}
      {acciones && (
        <div className="flex items-center gap-2 shrink-0 justify-end flex-wrap">
          {acciones}
        </div>
      )}
    </div>
  );
}
