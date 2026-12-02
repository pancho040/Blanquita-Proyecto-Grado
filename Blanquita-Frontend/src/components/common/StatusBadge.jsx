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
        bg: "bg-[var(--status-success-bg)]",
        border: "border-[var(--status-success-border)]",
        text: "text-[var(--status-success-text)]",
        dot: "bg-[var(--status-success-text)]",
      },
      warning: {
        bg: "bg-[var(--status-warning-bg)]",
        border: "border-[var(--status-warning-border)]",
        text: "text-[var(--status-warning-text)]",
        dot: "bg-[var(--status-warning-text)]",
      },
      danger: {
        bg: "bg-[var(--status-danger-bg)]",
        border: "border-[var(--status-danger-border)]",
        text: "text-[var(--status-danger-text)]",
        dot: "bg-[var(--status-danger-text)]",
      },
      info: {
        bg: "bg-[var(--status-info-bg)]",
        border: "border-[var(--status-info-border)]",
        text: "text-[var(--status-info-text)]",
        dot: "bg-[var(--status-info-text)]",
      },
      neutral: {
        bg: "bg-[var(--surface-muted)]",
        border: "border-[var(--border-default)]",
        text: "text-[var(--text-secondary)]",
        dot: "bg-[var(--text-muted)]",
      },
    }[finalVariant] || {
      bg: "bg-[var(--surface-muted)]",
      border: "border-[var(--border-default)]",
      text: "text-[var(--text-secondary)]",
      dot: "bg-[var(--text-muted)]",
    };

  const displayText = label || estado;

  return (
    <span
      data-variant={finalVariant}
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-control)] text-[length:var(--fs-badge)] font-medium border whitespace-nowrap",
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
