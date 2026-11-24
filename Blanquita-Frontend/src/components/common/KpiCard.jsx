import React from "react";

/**
 * KpiCard: Tarjeta de métrica ejecutiva unificada.
 * @param {string} titulo
 * @param {string|number} valor
 * @param {any} [icon]
 * @param {"default"|"sky"|"emerald"|"amber"|"red"} [variant="default"]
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
  const styles = {
    default: {
      card: "bg-white border-slate-200",
      titulo: "text-slate-600",
      valor: "text-slate-900",
      icon: "text-slate-400 bg-slate-50 border-slate-200",
    },
    sky: {
      card: "bg-white border-sky-200",
      titulo: "text-sky-800",
      valor: "text-[#1C96C5]",
      icon: "text-[#1C96C5] bg-sky-50 border-sky-100",
    },
    emerald: {
      card: "bg-white border-emerald-200",
      titulo: "text-emerald-800",
      valor: "text-emerald-700",
      icon: "text-emerald-600 bg-emerald-50 border-emerald-100",
    },
    amber: {
      card: "bg-white border-amber-200",
      titulo: "text-amber-800",
      valor: "text-amber-700",
      icon: "text-amber-600 bg-amber-50 border-amber-100",
    },
    red: {
      card: "bg-white border-rose-200",
      titulo: "text-rose-800",
      valor: "text-rose-700",
      icon: "text-rose-600 bg-rose-50 border-rose-100",
    },
  };

  const estilo = styles[variant] || styles.default;

  return (
    <div className={`p-4 rounded-xl border shadow-2xs ${estilo.card} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <span className={`text-xs font-semibold uppercase tracking-wider block ${estilo.titulo}`}>
          {titulo}
        </span>
        {Icono && (
          <div className={`h-7 w-7 rounded-lg border flex items-center justify-center shrink-0 ${estilo.icon}`}>
            {React.isValidElement(Icono) ? Icono : <Icono className="h-4 w-4" />}
          </div>
        )}
      </div>
      <p className={`text-2xl font-bold font-mono tracking-tight mt-1 tabular-nums ${estilo.valor}`}>
        {valor}
      </p>
      {subtexto && (
        <span className="text-[11px] text-slate-500 mt-1 block truncate">
          {subtexto}
        </span>
      )}
    </div>
  );
}
