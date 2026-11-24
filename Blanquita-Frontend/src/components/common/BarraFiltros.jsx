import React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

/**
 * BarraFiltros: Barra unificada de filtros de búsqueda, selects y acciones.
 * @param {string} [busqueda]
 * @param {(val: string) => void} [alCambiarBusqueda]
 * @param {string} [placeholderBusqueda="Buscar..."]
 * @param {React.ReactNode} [filtros]
 * @param {React.ReactNode} [acciones]
 * @param {string} [className]
 */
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
      className={`bg-white rounded-lg border border-slate-200 p-3 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-2xs ${className}`}
    >
      {/* Buscador de texto */}
      <div className="flex-1 flex items-center gap-2.5 min-w-0">
        {alCambiarBusqueda && (
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              type="text"
              placeholder={placeholderBusqueda}
              value={busqueda}
              onChange={(e) => alCambiarBusqueda(e.target.value)}
              className="pl-8 h-8 text-xs rounded border-slate-300 bg-white focus-visible:ring-1 focus-visible:ring-[#1C96C5]"
            />
          </div>
        )}
        {filtros && <div className="flex items-center gap-2 flex-wrap">{filtros}</div>}
      </div>

      {/* Acciones del lado derecho */}
      {acciones && (
        <div className="flex items-center gap-2 shrink-0 justify-end">
          {acciones}
        </div>
      )}
    </div>
  );
}
