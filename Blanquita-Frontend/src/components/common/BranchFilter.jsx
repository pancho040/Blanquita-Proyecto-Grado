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
  sucursalSeleccionada = null,
  setSucursalControlada = null,
  setSucursal = null,
  alCambiarSucursal = null,
  esMultisede = null,
  sucursales = null,
  sucursalesPermitidas = null,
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
  const sucursalesProp = Array.isArray(sucursales) && sucursales.length > 0
    ? sucursales
    : (Array.isArray(sucursalesPermitidas) && sucursalesPermitidas.length > 0 ? sucursalesPermitidas : null);
  const listaSucursales = sucursalesProp || (store.sucursalesPermitidas || []);

  if (!mounted || !multisedeEfectivo) {
    return null;
  }

  const sucursalProp = sucursalControlada !== null
    ? sucursalControlada
    : (sucursal !== null ? sucursal : sucursalSeleccionada);
  const sucursalActual = sucursalProp !== null ? String(sucursalProp) : String(store.sucursalActiva);

  const handleChange = (e) => {
    const val = e.target.value;
    const handler = setSucursalControlada || setSucursal || alCambiarSucursal;
    if (handler) {
      handler(val);
    } else if (!onChange && !onCambio) {
      store.cambiarSucursal(val);
    }
    if (onCambio) onCambio(val);
    if (onChange) onChange(val);
  };

  const alturaClase =
    tamaño === "sm"
      ? "h-[var(--control-height)] text-[length:var(--fs-control)]"
      : "h-[var(--control-height-lg)] text-[length:var(--fs-control)]";

  return (
    <div
      className={`inline-flex items-center gap-1.5 p-0.5 bg-[var(--surface-card)] border border-[var(--border-input)] rounded-[var(--radius-control)] text-[var(--text-primary)] shadow-2xs ${className}`}
      role="group"
      aria-label="Filtro de sucursal de operación"
    >
      <div className="flex items-center gap-1 pl-1.5 text-[var(--text-secondary)] text-[length:var(--fs-helper)] font-semibold uppercase tracking-wider select-none">
        <Building2 size={13} className="text-[var(--brand)]" aria-hidden="true" />
        <span>{etiqueta}</span>
      </div>

      <select
        value={sucursalActual}
        onChange={handleChange}
        aria-label="Seleccionar sucursal"
        className={`${alturaClase} px-2.5 bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-[var(--radius-control)] font-medium text-[var(--text-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--brand)] focus:border-[var(--brand)] focus:bg-[var(--surface-card)] cursor-pointer transition-colors`}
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
