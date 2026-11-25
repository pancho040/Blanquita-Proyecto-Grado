import React, { useState, useEffect } from "react";
import { Building2 } from "lucide-react";
import { useBranch } from "@/stores/branchStore";

/**
 * Componente común de Selección y Filtrado de Sucursal para pantallas Multi-sucursal.
 *
 * Propiedades:
 * - permiteTodas: bool (default: true) -> Si la pantalla admite consolidado ("Todas")
 * - sucursalControlada: string opcional ("todas" | "1" | "2")
 * - setSucursalControlada: callback opcional para actualizar
 * - etiqueta: string (default: "Sucursal:")
 * - tamaño: "sm" | "md" (default: "sm")
 * - onCambio: callback opcional al cambiar de sucursal
 * - className: clases adicionales
 */
export default function BranchFilter({
  permiteTodas = true,
  sucursalControlada = null,
  sucursal = null,
  setSucursalControlada = null,
  esMultisede = null,
  sucursales = null,
  etiqueta = "Sucursal:",
  tamaño = "sm",
  onCambio = null,
  onChange = null,
  className = ""
}) {
  const [mounted, setMounted] = useState(false);
  const store = useBranch();

  useEffect(() => {
    setMounted(true);
  }, []);

  const multisedeEfectivo = esMultisede !== null ? Boolean(esMultisede) : store.esMultisede;
  const listaSucursales = Array.isArray(sucursales) && sucursales.length > 0 ? sucursales : (store.sucursalesPermitidas || []);

  if (!mounted || !multisedeEfectivo) {
    return null;
  }

  const sucursalProp = sucursalControlada !== null ? sucursalControlada : sucursal;
  const sucursalActual = sucursalProp !== null ? String(sucursalProp) : String(store.sucursalActiva);

  const handleChange = (e) => {
    const val = e.target.value;
    if (setSucursalControlada) {
      setSucursalControlada(val);
    } else if (!onChange && !onCambio) {
      store.cambiarSucursal(val);
    }
    if (onCambio) onCambio(val);
    if (onChange) onChange(val);
  };

  const alturaClase = tamaño === "sm" ? "h-8 text-xs" : "h-9 text-xs";

  return (
    <div
      className={`inline-flex items-center gap-1.5 p-0.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-700 dark:text-slate-200 shadow-2xs ${className}`}
      role="group"
      aria-label="Filtro de sucursal de operación"
    >
      <div className="flex items-center gap-1 pl-1.5 text-slate-500 dark:text-slate-400 text-[11px] font-semibold uppercase tracking-wider select-none">
        <Building2 size={13} className="text-[#1C96C5] dark:text-sky-400" aria-hidden="true" />
        <span>{etiqueta}</span>
      </div>

      <select
        value={sucursalActual}
        onChange={handleChange}
        aria-label="Seleccionar sucursal"
        className={`${alturaClase} px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#1C96C5] focus:bg-white dark:focus:bg-slate-800 cursor-pointer transition-colors`}
      >
        {store.puedeVerTodas && permiteTodas && (
          <option value="todas">Todas las Sedes</option>
        )}
        {listaSucursales.map((s) => (
          <option key={`branch-opt-${s.id}`} value={String(s.id)}>
            {s.nombre || `Sucursal ${s.id}`}
          </option>
        ))}
      </select>
    </div>
  );
}
