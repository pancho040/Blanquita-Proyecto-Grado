import React from "react";

/**
 * TabPills: Selector de pestañas estándar tipo cápsula o barra segmentada para módulos web.
 * @param {Array<{ id: string, label: string, icon?: any, count?: number|string, badge?: string, dot?: boolean }>} tabs
 * @param {string} tabActiva
 * @param {(id: string) => void} alCambiarTab
 * @param {"pills"|"bar"} [variant="pills"]
 * @param {React.ReactNode} [rightContent]
 * @param {string} [className]
 */
export default function TabPills({
  tabs = [],
  tabActiva,
  alCambiarTab,
  variant = "pills",
  rightContent = null,
  className = "",
}) {
  if (!tabs || tabs.length === 0) return null;

  const isBar = variant === "bar";
  const contenedorClass = isBar
    ? `flex flex-wrap items-center justify-between gap-2 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg mb-4 shadow-2xs ${className}`
    : `flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5 mb-4 ${className}`;

  return (
    <div className={contenedorClass}>
      <div className="flex flex-wrap items-center gap-1.5" role="tablist">
        {tabs.map((t) => {
          const esActivo = t.id === tabActiva;
          const Icono = t.icon;

          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={esActivo}
              onClick={() => alCambiarTab(t.id)}
              className={`h-8 px-3 text-xs font-semibold rounded border transition-all flex items-center gap-1.5 cursor-pointer select-none ${
                esActivo
                  ? "bg-[#1C96C5] text-white border-[#1C96C5] shadow-2xs"
                  : isBar
                  ? "bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-800 border-transparent"
                  : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700"
              }`}
            >
              {Icono && <Icono className="h-3.5 w-3.5 shrink-0" />}
              <span>{t.label}</span>
              {t.dot && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    esActivo ? "bg-emerald-300" : "bg-emerald-500"
                  }`}
                />
              )}
              {t.count !== undefined && t.count !== null && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[11px] font-mono leading-none ${
                    esActivo
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {t.count}
                </span>
              )}
              {t.badge && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-semibold leading-none ${
                    esActivo
                      ? "bg-white text-[#1C96C5]"
                      : "bg-sky-100 dark:bg-sky-950 text-[#1C96C5] dark:text-sky-400"
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightContent && (
        <div className="text-xs text-slate-500 dark:text-slate-400 pr-2 flex items-center gap-1.5 shrink-0">
          {rightContent}
        </div>
      )}
    </div>
  );
}
