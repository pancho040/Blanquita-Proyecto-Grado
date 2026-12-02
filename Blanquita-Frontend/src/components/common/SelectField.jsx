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
          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          {labelText}
          {required && <span className="text-red-600 dark:text-red-400 ml-0.5">*</span>}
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
          "h-8 w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100 transition-colors duration-150 focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:opacity-60",
          error && "border-red-500 dark:border-red-500 focus:border-red-600 focus:ring-red-600",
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
