import React, { useId, useRef, useState } from "react";
import { FileText, Upload, X } from "lucide-react";
import { cn } from "@/lib/utils";

function formatearTamano(bytes) {
  if (typeof bytes !== "number" || Number.isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * FileUploadField - Campo canónico de carga de archivos con soporte drag & drop y modo oscuro.
 */
export default function FileUploadField({
  id = null,
  accept = undefined,
  archivo = null,
  onSeleccionar,
  etiqueta = null,
  ayuda = null,
  error = null,
  disabled = false,
  multiple = false,
  placeholder = "Haz clic o arrastra un archivo aquí",
  className = "",
}) {
  const autoId = useId();
  const inputId = id || autoId;
  const inputRef = useRef(null);
  const [arrastrando, setArrastrando] = useState(false);

  const nombreArchivo =
    typeof archivo === "string"
      ? archivo
      : archivo && typeof archivo === "object"
        ? archivo.name
        : null;
  const tamanoArchivo =
    archivo && typeof archivo === "object" && typeof archivo.size === "number"
      ? formatearTamano(archivo.size)
      : "";

  const emitirArchivo = (files) => {
    if (!files || files.length === 0) return;
    if (multiple) {
      onSeleccionar?.(Array.from(files));
    } else {
      onSeleccionar?.(files[0]);
    }
  };

  const handleInputChange = (e) => {
    emitirArchivo(e.target.files);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setArrastrando(false);
    if (disabled) return;
    emitirArchivo(e.dataTransfer?.files);
  };

  const limpiar = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (inputRef.current) {
      inputRef.current.value = "";
    }
    onSeleccionar?.(null);
  };

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {etiqueta && (
        <label
          htmlFor={inputId}
          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          {etiqueta}
        </label>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setArrastrando(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setArrastrando(false);
        }}
        onDrop={handleDrop}
        className={cn(
          "relative flex items-center justify-between gap-3 rounded border border-dashed px-3 py-3 text-xs transition-colors duration-150",
          "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200",
          !disabled &&
            "hover:border-[#1C96C5] dark:hover:border-[#38BDF8] hover:bg-[#1C96C5]/5 dark:hover:bg-[#1C96C5]/10",
          arrastrando &&
            "border-[#1C96C5] dark:border-[#38BDF8] bg-[#1C96C5]/10 dark:bg-[#1C96C5]/15",
          error && "border-red-500 dark:border-red-500",
          disabled && "opacity-60 cursor-not-allowed bg-slate-100 dark:bg-slate-800"
        )}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          onChange={handleInputChange}
          className="sr-only"
        />

        <label
          htmlFor={inputId}
          className={cn(
            "flex flex-1 items-center gap-2.5 min-w-0",
            disabled ? "cursor-not-allowed" : "cursor-pointer"
          )}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[#1C96C5] dark:text-[#38BDF8]">
            {nombreArchivo ? <FileText className="h-4 w-4" /> : <Upload className="h-4 w-4" />}
          </span>
          <span className="min-w-0 flex-1">
            {nombreArchivo ? (
              <>
                <span className="block truncate font-semibold text-slate-900 dark:text-slate-100">
                  {nombreArchivo}
                </span>
                {tamanoArchivo && (
                  <span className="block text-[11px] font-mono text-slate-600 dark:text-slate-400">
                    {tamanoArchivo}
                  </span>
                )}
              </>
            ) : (
              <span className="block truncate font-medium text-slate-600 dark:text-slate-300">
                {placeholder}
              </span>
            )}
          </span>
        </label>

        {nombreArchivo && !disabled && (
          <button
            type="button"
            onClick={limpiar}
            aria-label="Quitar archivo seleccionado"
            title="Quitar archivo"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 transition-colors duration-150 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {error ? (
        <p className="text-[11px] font-medium text-[#B91C1C] dark:text-[#F87171]">
          {error}
        </p>
      ) : (
        ayuda && <p className="text-[11px] text-slate-600 dark:text-slate-400">{ayuda}</p>
      )}
    </div>
  );
}
