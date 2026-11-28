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
    card: "bg-white dark:bg-slate-900 border-sky-200 dark:border-sky-900/60",
    titulo: "text-[#157A9E] dark:text-[#38BDF8]",
    valor: "text-[#157A9E] dark:text-[#38BDF8]",
    icon: "text-[#1C96C5] dark:text-[#38BDF8] bg-[#F0F9FF] dark:bg-[#082F49] border-[#BAE6FD] dark:border-[#075985]",
  };

  const styles = {
    default: {
      card: "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800",
      titulo: "text-slate-600 dark:text-slate-400",
      valor: "text-slate-900 dark:text-slate-100",
      icon: "text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700",
    },
    sky: skyStyle,
    brand: skyStyle,
    emerald: {
      card: "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-900/60",
      titulo: "text-emerald-800 dark:text-emerald-300",
      valor: "text-emerald-700 dark:text-emerald-400",
      icon: "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-900/60",
    },
    amber: {
      card: "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-900/60",
      titulo: "text-amber-800 dark:text-amber-300",
      valor: "text-amber-700 dark:text-amber-400",
      icon: "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-900/60",
    },
    red: {
      card: "bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-900/60",
      titulo: "text-rose-800 dark:text-rose-300",
      valor: "text-rose-700 dark:text-rose-400",
      icon: "text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-900/60",
    },
  };

  const estilo = styles[variant] || styles.default;

  return (
    <div className={`p-4 rounded border ${estilo.card} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold uppercase tracking-wider block ${estilo.titulo}`}>
          {titulo}
        </span>
        {Icono && (
          <div className={`h-7 w-7 rounded border flex items-center justify-center shrink-0 ${estilo.icon}`}>
            {React.isValidElement(Icono) ? Icono : <Icono className="h-4 w-4" />}
          </div>
        )}
      </div>
      <p className={`text-2xl font-bold font-mono tracking-tight mt-1 tabular-nums ${estilo.valor}`}>
        {valor}
      </p>
      {subtexto && (
        <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 block truncate">
          {subtexto}
        </span>
      )}
    </div>
  );
}
