import React, { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * SelectField - Selector nativo canónico del sistema de diseño Papelera Blanquita.
 * Altura h-8 (32px), radio de 4px (rounded), borde de 1px y soporte completo para modo oscuro.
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
          : listaOpciones.map((op) => {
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
