import { useMemo, useState, useEffect } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export default function SelectForModal({
  id,
  etiqueta = "",
  opciones = [],
  campoValor = "id",
  campoEtiqueta = "nombre",
  campoDescripcion = null,
  valor = "",
  onCambio,
  placeholder = "Selecciona una opción",
  placeholderBusqueda = "Buscar...",
  buscable = undefined,
  debounceMs = 400,
  deshabilitado = false,
  className = "",
  classNameContenido = "",
}) {
  const [busqueda, setBusqueda] = useState("");
  const [busquedaDebounced, setBusquedaDebounced] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setBusquedaDebounced(busqueda.trim().toLowerCase()), debounceMs);
    return () => clearTimeout(t);
  }, [busqueda, debounceMs]);

  const opcionesValidas = useMemo(
    () =>
      (opciones ?? []).filter(
        (o) =>
          o?.[campoValor] !== null &&
          o?.[campoValor] !== undefined &&
          String(o[campoValor]) !== ""
      ),
    [opciones, campoValor]
  );

  const mostrarBuscador =
    buscable !== undefined ? Boolean(buscable) : opcionesValidas.length >= 6;

  const opcionesFiltradas = useMemo(() => {
    if (!mostrarBuscador || !busquedaDebounced) return opcionesValidas;
    return opcionesValidas.filter((o) => {
      const et = String(o[campoEtiqueta] ?? "").toLowerCase();
      const desc = campoDescripcion ? String(o[campoDescripcion] ?? "").toLowerCase() : "";
      return et.includes(busquedaDebounced) || desc.includes(busquedaDebounced);
    });
  }, [opcionesValidas, mostrarBuscador, busquedaDebounced, campoEtiqueta, campoDescripcion]);

  const opcionSeleccionada = opcionesValidas.find(
    (o) => String(o[campoValor]) === String(valor ?? "")
  );

  return (
    <div className="flex flex-col gap-1.5">
      {etiqueta && (
        <Label
          htmlFor={id}
          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
        >
          {etiqueta}
        </Label>
      )}

      <Select
        value={valor === null || valor === undefined ? "" : String(valor)}
        onValueChange={(val) => {
          setBusqueda("");
          setBusquedaDebounced("");
          if (onCambio) onCambio(val);
        }}
        disabled={deshabilitado}
      >
        <SelectTrigger id={id} className={cn("h-10 w-full", className)}>
          <SelectValue placeholder={placeholder}>
            {opcionSeleccionada ? String(opcionSeleccionada[campoEtiqueta]) : null}
          </SelectValue>
        </SelectTrigger>

        <SelectContent
          position="popper"
          className={cn(
            "w-(--radix-select-trigger-width) max-w-none",
            classNameContenido
          )}
        >
          {mostrarBuscador && (
            <div
              className="p-2 border-b border-slate-200 dark:border-slate-800 sticky top-0 bg-white dark:bg-[#0F172A] z-10"
              onKeyDown={(e) => e.stopPropagation()}
            >
              <div className="relative flex items-center">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  placeholder={placeholderBusqueda}
                  className="w-full h-8 pl-8 pr-7 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#1C96C5]"
                />
                {busqueda && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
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
            </div>
          )}

          <SelectGroup>
            {opcionesFiltradas.length === 0 ? (
              <div className="py-4 px-3 text-center text-xs text-slate-500 dark:text-slate-400">
                Sin coincidencias
              </div>
            ) : (
              opcionesFiltradas.map((o) => (
                <SelectItem
                  key={String(o[campoValor])}
                  value={String(o[campoValor])}
                  className="whitespace-normal py-2"
                >
                  <div className="flex flex-col gap-0.5 text-left">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {o[campoEtiqueta]}
                    </span>
                    {campoDescripcion && o[campoDescripcion] && (
                      <span className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {o[campoDescripcion]}
                      </span>
                    )}
                  </div>
                </SelectItem>
              ))
            )}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
