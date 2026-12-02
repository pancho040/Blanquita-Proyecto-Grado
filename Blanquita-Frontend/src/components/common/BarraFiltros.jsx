import React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * BarraFiltros: Barra unificada de filtros de búsqueda, selects y acciones.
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
        <span className="text-[length:var(--fs-helper)] font-semibold uppercase tracking-wider text-[var(--text-secondary)] whitespace-nowrap">
          {label}
        </span>
      )}
      <select
        value={value}
        onChange={(e) => onChange?.(e.target.value, e)}
        className="h-[var(--control-height)] px-2.5 text-[length:var(--fs-control)] font-medium rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--brand)] focus:border-[var(--brand)] cursor-pointer transition-colors duration-150"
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
        <span className="text-[length:var(--fs-helper)] font-semibold uppercase tracking-wider text-[var(--text-secondary)] whitespace-nowrap">
          {label}
        </span>
      )}
      <Input
        type="date"
        value={value}
        onChange={(e) => onChange?.(e.target.value, e)}
        className="h-[var(--control-height)] w-auto text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--brand)] focus-visible:border-[var(--brand)]"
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
      className={`bg-[var(--surface-card)] rounded-[var(--radius-card)] border border-[var(--border-default)] p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 ${className}`}
    >
      {/* Buscador de texto */}
      <div className="flex-1 flex items-center gap-2.5 flex-wrap min-w-0">
        {alCambiarBusqueda && (
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <Input
              type="text"
              placeholder={placeholderBusqueda}
              value={busqueda}
              onChange={(e) => alCambiarBusqueda(e.target.value)}
              className="pl-8 h-[var(--control-height)] text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--brand)] focus-visible:border-[var(--brand)]"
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
