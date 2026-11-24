import React from "react";

/**
 * TabPills: Selector de pestañas estándar tipo cápsula para módulos web.
 * @param {Array<{ id: string, label: string, icon?: any, count?: number|string, badge?: string }>} tabs
 * @param {string} tabActiva
 * @param {(id: string) => void} alCambiarTab
 * @param {string} [className]
 */
export default function TabPills({
  tabs = [],
  tabActiva,
  alCambiarTab,
  className = "",
}) {
  if (!tabs || tabs.length === 0) return null;

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2.5 mb-4 ${className}`}
    >
      {tabs.map((t) => {
        const esActivo = t.id === tabActiva;
        const Icono = t.icon;

        return (
          <button
            key={t.id}
            type="button"
            onClick={() => alCambiarTab(t.id)}
            className={`h-8 px-3 text-xs font-semibold rounded border transition-all flex items-center gap-1.5 cursor-pointer select-none ${
              esActivo
                ? "bg-[#1C96C5] text-white border-[#1C96C5] shadow-2xs"
                : "bg-white text-slate-700 hover:bg-slate-50 border-slate-200"
            }`}
          >
            {Icono && <Icono className="h-3.5 w-3.5 shrink-0" />}
            <span>{t.label}</span>
            {t.count !== undefined && t.count !== null && (
              <span
                className={`px-1.5 py-0.2 rounded text-[11px] font-mono leading-none ${
                  esActivo ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {t.count}
              </span>
            )}
            {t.badge && (
              <span
                className={`px-1.5 py-0.2 rounded text-[10px] font-semibold leading-none ${
                  esActivo ? "bg-white text-[#1C96C5]" : "bg-sky-100 text-[#1C96C5]"
                }`}
              >
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
