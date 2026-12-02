import React from "react";
import BranchFilter from "@/components/common/BranchFilter";

/**
 * Encabezado Estándar de Página (PageHeader) con Espacio Fijo para BranchFilter.
 * Único <h1> semántico de cada vista (DESIGN.md: 4px radio, superficies sólidas).
 */
export default function PageHeader({
  titulo = null,
  title = null,
  subtitulo = null,
  subtitle = null,
  icono: _Icono = null,
  icon: _IconoAlias = null,
  badge = null,
  mostrarFiltro = true,
  permiteTodas = true,
  sucursal = null,
  setSucursal = null,
  onCambioSucursal = null,
  branchFilter = null,
  acciones = null,
  actions = null,
  children = null,
  className = "",
}) {
  const tituloFinal = titulo || title;
  const subtituloFinal = subtitulo || subtitle;
  const accionesFinales = children || acciones || actions;

  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-[var(--card-pad)] mb-4 rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)] ${className}`}
    >
      {/* Lado Izquierdo: Título + Subtítulo */}
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-[length:var(--fs-page-title)] font-bold text-[var(--text-primary)] tracking-tight truncate">
            {tituloFinal}
          </h1>
          {badge && <div className="shrink-0">{badge}</div>}
        </div>
        {subtituloFinal && (
          <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] truncate mt-0.5">
            {subtituloFinal}
          </p>
        )}
      </div>

      {/* Lado Derecho: BranchFilter en Posición Fija + Acciones */}
      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-between sm:justify-end shrink-0 w-full sm:w-auto">
        {branchFilter ? (
          branchFilter
        ) : (
          mostrarFiltro && (
            <BranchFilter
              permiteTodas={permiteTodas}
              sucursalControlada={sucursal}
              setSucursalControlada={setSucursal}
              onCambio={onCambioSucursal}
            />
          )
        )}
        {accionesFinales && <div className="flex items-center gap-2 shrink-0">{accionesFinales}</div>}
      </div>
    </header>
  );
}
