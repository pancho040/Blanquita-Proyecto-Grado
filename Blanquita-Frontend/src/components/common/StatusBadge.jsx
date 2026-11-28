import React from "react";
import { cn } from "@/lib/utils";

const ESTADOS_SUCCESS = new Set([
  "APROBADO",
  "APROBADA",
  "FINALIZADO",
  "FINALIZADA",
  "COMPLETADO",
  "COMPLETADA",
  "ACTIVO",
  "ACTIVA",
  "PAGADO",
  "PAGADA",
  "LIQUIDADO",
  "LIQUIDADA",
  "CONCILIADO",
  "CONCILIADA",
  "ENTREGADO",
  "ENTREGADA",
  "RENDIDO",
  "RENDIDA",
  "CONFIRMADO",
  "CONFIRMADA",
  "VERIFICADO",
  "VERIFICADA",
  "RECIBIDO",
  "RECIBIDA",
  "CERRADO",
  "CERRADA",
  "EJECUTADO",
  "EJECUTADA",
  "HABILITADO",
  "HABILITADA",
  "DISPONIBLE",
]);

const ESTADOS_WARNING = new Set([
  "PENDIENTE",
  "PENDIENTE_APROBACION",
  "PENDIENTE_FIRMA",
  "PENDIENTE_CARGA",
  "EN_REVISION",
  "EN_PROCESO",
  "EN_CURSO",
  "OBSERVADO",
  "OBSERVADA",
  "PARCIAL",
  "EN_RUTA",
  "EN_TRANSITO",
  "EN_CAMINO",
  "EN_ESPERA",
  "SOLICITADO",
  "SOLICITADA",
  "PROGRAMADO",
  "PROGRAMADA",
  "DESPACHADO",
  "DESPACHADA",
  "POR_VENCER",
  "ALERTA",
]);

const ESTADOS_DANGER = new Set([
  "RECHAZADO",
  "RECHAZADA",
  "CANCELADO",
  "CANCELADA",
  "ANULADO",
  "ANULADA",
  "INACTIVO",
  "INACTIVA",
  "MORA",
  "EN_MORA",
  "VENCIDO",
  "VENCIDA",
  "FALTANTE",
  "NO_ENTREGADO",
  "NO_ENTREGADA",
  "ERROR",
  "FALLIDO",
  "FALLIDA",
  "BLOQUEADO",
  "BLOQUEADA",
  "DESHABILITADO",
  "SUSPENDIDO",
  "SUSPENDIDA",
  "MERMA",
]);

const ESTADOS_INFO = new Set([
  "FIRMADO",
  "FIRMADA",
  "BANDEO",
  "HISTORIAL",
  "BORRADOR",
  "ENVIADO",
  "ENVIADA",
  "INFORMATIVO",
  "REGISTRADO",
  "REGISTRADA",
  "NUEVO",
  "NUEVA",
  "ABIERTO",
  "ABIERTA",
]);

export function resolverVarianteEstado(estado) {
  const norm = String(estado || "")
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s-]+/g, "_");

  if (ESTADOS_SUCCESS.has(norm)) return "success";
  if (ESTADOS_WARNING.has(norm)) return "warning";
  if (ESTADOS_DANGER.has(norm)) return "danger";
  if (ESTADOS_INFO.has(norm)) return "info";
  return "info";
}

/**
 * StatusBadge - Componente unificado de insignias de estado para Papelera Blanquita.
 * Cumple con DESIGN.md: radio de 4px, texto de 11px, borde de 1px y punto indicador de 6px.
 */
export default function StatusBadge({
  estado = "PENDIENTE",
  label = null,
  variant = null,
  className = "",
  showDot = true,
}) {
  const finalVariant = variant || resolverVarianteEstado(estado);

  const styles =
    {
      success: {
        bg: "bg-[#F0FDF4] dark:bg-emerald-950/60",
        border: "border-[#86EFAC] dark:border-emerald-800",
        text: "text-[#15803D] dark:text-emerald-300",
        dot: "bg-[#15803D] dark:bg-emerald-400",
      },
      warning: {
        bg: "bg-[#FFFBEB] dark:bg-amber-950/60",
        border: "border-[#FDE68A] dark:border-amber-800",
        text: "text-[#B45309] dark:text-amber-300",
        dot: "bg-[#B45309] dark:bg-amber-400",
      },
      danger: {
        bg: "bg-[#FEF2F2] dark:bg-rose-950/60",
        border: "border-[#FCA5A5] dark:border-rose-800",
        text: "text-[#B91C1C] dark:text-rose-300",
        dot: "bg-[#B91C1C] dark:bg-rose-400",
      },
      info: {
        bg: "bg-[#F0F9FF] dark:bg-sky-950/60",
        border: "border-[#BAE6FD] dark:border-sky-800",
        text: "text-[#0369A1] dark:text-sky-300",
        dot: "bg-[#0369A1] dark:bg-sky-400",
      },
      neutral: {
        bg: "bg-slate-100 dark:bg-slate-800",
        border: "border-slate-200 dark:border-slate-700",
        text: "text-slate-700 dark:text-slate-300",
        dot: "bg-slate-500 dark:bg-slate-400",
      },
    }[finalVariant] || {
      bg: "bg-slate-100 dark:bg-slate-800",
      border: "border-slate-200 dark:border-slate-700",
      text: "text-slate-700 dark:text-slate-300",
      dot: "bg-slate-500 dark:bg-slate-400",
    };

  const displayText = label || estado;

  return (
    <span
      data-variant={finalVariant}
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium border whitespace-nowrap",
        styles.bg,
        styles.border,
        styles.text,
        className
      )}
    >
      {showDot && (
        <span
          className={cn("w-1.5 h-1.5 rounded-full shrink-0", styles.dot)}
          aria-hidden="true"
        />
      )}
      <span>{displayText}</span>
    </span>
  );
}
