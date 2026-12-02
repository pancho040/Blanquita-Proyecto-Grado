import React from "react";

/**
 * TabPills: Selector de pestañas estándar tipo cápsula o barra segmentada para módulos web.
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
    ? `flex flex-wrap items-center justify-between gap-2 p-1.5 bg-[var(--surface-card)] border border-[var(--border-default)] rounded-[var(--radius-card)] mb-4 ${className}`
    : `flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5 mb-4 ${className}`;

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
              className={`h-[var(--control-height)] px-3 text-[length:var(--fs-control)] font-semibold rounded-[var(--radius-control)] border transition-colors duration-150 flex items-center gap-1.5 cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] ${
                esActivo
                  ? "bg-[var(--brand)] text-[var(--brand-foreground)] border-[var(--brand)]"
                  : isBar
                    ? "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] border-transparent"
                    : "bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)] border-[var(--border-default)]"
              }`}
            >
              {Icono && <Icono className="h-3.5 w-3.5 shrink-0" />}
              <span>{t.label}</span>
              {t.count !== undefined && t.count !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded-[var(--radius-control)] text-[length:var(--fs-badge)] font-mono leading-none ${
                    esActivo
                      ? "bg-white/20 text-[var(--brand-foreground)]"
                      : "bg-[var(--surface-muted)] text-[var(--text-secondary)]"
                  }`}
                >
                  {t.count}
                </span>
              )}
              {t.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded-[var(--radius-control)] text-[length:var(--fs-badge)] font-semibold leading-none ${
                    esActivo
                      ? "bg-[var(--surface-card)] text-[var(--brand-text)]"
                      : "bg-[var(--brand-soft)] text-[var(--brand-text)] border border-[var(--brand-border)]"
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
        <div className="text-[length:var(--fs-control)] text-[var(--text-secondary)] pr-2 flex items-center gap-1.5 shrink-0">
          {rightContent}
        </div>
      )}
    </div>
  );
}
