import React from "react";
import BranchFilter from "@/components/common/BranchFilter";

/**
 * Encabezado Estándar de Página (PageHeader) con Espacio Fijo para BranchFilter
 * Cumple con el sistema de diseño (DESIGN.md / impeccable.json):
 * - Altura consistente h-8 / h-9
 * - Bordes de 1px, radio de 4px (rounded)
 * - Posición fija superior derecha para el filtro territorial
 * - Responsive: en móvil pasa a su propia fila horizontal sin romper el layout
 */
export default function PageHeader({
  titulo = null,
  title = null,
  subtitulo = null,
  subtitle = null,
  icono: Icono = null,
  icon: IconoAlias = null,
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
  className = ""
}) {
  const IconoFinal = Icono || IconoAlias;
  const tituloFinal = titulo || title;
  const subtituloFinal = subtitulo || subtitle;
  const accionesFinales = children || acciones || actions;

  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 mb-4 border-b border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 backdrop-blur-xs rounded-t px-1 ${className}`}
    >
      {/* Lado Izquierdo: Icono + Título + Subtítulo */}
      <div className="flex items-center gap-3 min-w-0">
        {IconoFinal && (
          <div className="flex items-center justify-center h-9 w-9 rounded bg-[#1C96C5]/10 dark:bg-[#1C96C5]/20 border border-[#1C96C5]/20 dark:border-[#1C96C5]/30 text-[#1C96C5] dark:text-sky-400 shrink-0">
            <IconoFinal size={18} aria-hidden="true" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight truncate">
              {tituloFinal}
            </h1>
            {badge && <div className="shrink-0">{badge}</div>}
          </div>
          {subtituloFinal && (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtituloFinal}
            </p>
          )}
        </div>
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
