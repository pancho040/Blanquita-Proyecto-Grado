import React, { useId, useState, useEffect, useMemo } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * SelectField - Selector canónico del sistema de diseño Papelera Blanquita.
 * Incluye búsqueda con debounce (400 ms) cuando `buscable={true}` o automáticamente
 * en listas largas (>= 8 opciones) salvo que se indique `buscable={false}`.
 */
export default function SelectField({
  id = null,
  name = undefined,
  label = null,
  etiqueta = null,
  value,
  onChange = null,
  onValueChange = null,
  options = null,
  opciones = null,
  placeholder = null,
  placeholderBusqueda = "Buscar opción...",
  buscable = undefined,
  debounceMs = 400,
  error = null,
  ayuda = null,
  helperText = null,
  required = false,
  disabled = false,
  className = "",
  selectClassName = "",
  children = null,
  ...props
}) {
  const autoId = useId();
  const fieldId = id || autoId;
  const labelText = etiqueta || label;
  const helpText = ayuda || helperText;
  const listaOpciones = opciones || options || [];

  const [busqueda, setBusqueda] = useState("");
  const [busquedaDebounced, setBusquedaDebounced] = useState("");

  const mostrarBuscador =
    !children &&
    (buscable !== undefined ? Boolean(buscable) : listaOpciones.length >= 8);

  useEffect(() => {
    if (!mostrarBuscador) return;
    const t = setTimeout(() => setBusquedaDebounced(busqueda.trim().toLowerCase()), debounceMs);
    return () => clearTimeout(t);
  }, [busqueda, debounceMs, mostrarBuscador]);

  const opcionesFiltradas = useMemo(() => {
    if (!mostrarBuscador || !busquedaDebounced) return listaOpciones;
    return listaOpciones.filter((op) => {
      const item =
        typeof op === "object" && op !== null
          ? op
          : { value: op, label: String(op) };
      if (String(item.value) === String(value ?? "")) return true;
      return String(item.label ?? "").toLowerCase().includes(busquedaDebounced);
    });
  }, [listaOpciones, mostrarBuscador, busquedaDebounced, value]);

  const handleChange = (e) => {
    if (onChange) onChange(e);
    if (onValueChange) onValueChange(e.target.value, e);
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {labelText && (
        <label
          htmlFor={fieldId}
          className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]"
        >
          {labelText}
          {required && <span className="text-[var(--status-danger-text)] ml-0.5">*</span>}
        </label>
      )}

      {mostrarBuscador && (
        <div className="relative flex items-center">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            disabled={disabled}
            placeholder={placeholderBusqueda}
            aria-label={`Buscar en ${labelText || "lista"}`}
            className="h-7 w-full rounded-[var(--radius-control)] border border-[var(--border-input)] bg-slate-50 dark:bg-slate-900 pl-8 pr-7 text-[11px] text-[var(--text-primary)] focus:border-[var(--brand)] focus:outline-none disabled:opacity-60"
          />
          {busqueda && (
            <button
              type="button"
              onClick={() => {
                setBusqueda("");
                setBusquedaDebounced("");
              }}
              className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <select
        id={fieldId}
        name={name}
        value={value}
        onChange={handleChange}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        className={cn(
          "h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 text-[length:var(--fs-control)] text-[var(--text-primary)] transition-colors duration-150 focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)] focus:outline-none disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:opacity-60",
          error && "border-[var(--status-danger-text)] focus:border-[var(--status-danger-text)] focus:ring-[var(--status-danger-text)]",
          selectClassName
        )}
        {...props}
      >
        {placeholder && (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        )}
        {children
          ? children
          : opcionesFiltradas.map((op) => {
              const item =
                typeof op === "object" && op !== null
                  ? op
                  : { value: op, label: String(op) };
              return (
                <option
                  key={String(item.value)}
                  value={item.value}
                  disabled={item.disabled}
                >
                  {item.label}
                </option>
              );
            })}
      </select>
      {error ? (
        <p className="text-[11px] font-medium text-[#B91C1C] dark:text-[#F87171]">
          {error}
        </p>
      ) : (
        helpText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-400">{helpText}</p>
        )
      )}
    </div>
  );
}
