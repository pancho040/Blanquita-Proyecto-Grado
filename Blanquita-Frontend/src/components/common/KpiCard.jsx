import React from "react";

/**
 * KpiCard: Tarjeta de métrica ejecutiva unificada (DESIGN.md: 4px radio, 1px borde, tabular-nums).
 * @param {string} titulo
 * @param {string|number} valor
 * @param {any} [icon]
 * @param {"default"|"sky"|"brand"|"emerald"|"amber"|"red"} [variant="default"]
 * @param {string} [subtexto]
 * @param {string} [className]
 */
export default function KpiCard({
  titulo,
  valor,
  icon: Icono = null,
  variant = "default",
  subtexto = "",
  className = "",
}) {
  const skyStyle = {
    card: "bg-[var(--surface-card)] border-[var(--brand-border)]",
    titulo: "text-[var(--brand-text)]",
    valor: "text-[var(--brand-text)]",
    icon: "text-[var(--brand-text)] bg-[var(--brand-soft)] border-[var(--brand-border)]",
  };

  const styles = {
    default: {
      card: "bg-[var(--surface-card)] border-[var(--border-default)]",
      titulo: "text-[var(--text-secondary)]",
      valor: "text-[var(--text-primary)]",
      icon: "text-[var(--text-secondary)] bg-[var(--surface-subtle)] border-[var(--border-default)]",
    },
    sky: skyStyle,
    brand: skyStyle,
    emerald: {
      card: "bg-[var(--surface-card)] border-[var(--status-success-border)]",
      titulo: "text-[var(--status-success-text)]",
      valor: "text-[var(--status-success-text)]",
      icon: "text-[var(--status-success-text)] bg-[var(--status-success-bg)] border-[var(--status-success-border)]",
    },
    amber: {
      card: "bg-[var(--surface-card)] border-[var(--status-warning-border)]",
      titulo: "text-[var(--status-warning-text)]",
      valor: "text-[var(--status-warning-text)]",
      icon: "text-[var(--status-warning-text)] bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]",
    },
    red: {
      card: "bg-[var(--surface-card)] border-[var(--status-danger-border)]",
      titulo: "text-[var(--status-danger-text)]",
      valor: "text-[var(--status-danger-text)]",
      icon: "text-[var(--status-danger-text)] bg-[var(--status-danger-bg)] border-[var(--status-danger-border)]",
    },
  };

  const estilo = styles[variant] || styles.default;

  return (
    <div className={`p-[var(--card-pad)] rounded-[var(--radius-card)] border ${estilo.card} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[length:var(--fs-table-head)] font-semibold uppercase tracking-wider block ${estilo.titulo}`}>
          {titulo}
        </span>
        {Icono && (
          <div className={`h-7 w-7 rounded-[var(--radius-control)] border flex items-center justify-center shrink-0 ${estilo.icon}`}>
            {React.isValidElement(Icono) ? Icono : <Icono className="h-4 w-4" />}
          </div>
        )}
      </div>
      <p className={`text-[length:var(--fs-kpi-value)] font-bold font-mono tracking-tight mt-1 tabular-nums ${estilo.valor}`}>
        {valor}
      </p>
      {subtexto && (
        <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-1 block truncate">
          {subtexto}
        </span>
      )}
    </div>
  );
}
