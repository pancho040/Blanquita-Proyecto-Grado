import React from "react";
import { cn } from "@/lib/utils";
import { SkeletonBlock, SkeletonList } from "./LoadingStates";

/**
 * EstadoCarga - Wrapper estandarizado de carga basado en Skeletons (sin spinners ni texto de relleno).
 */
export default function EstadoCarga({
  className = "",
  inline = false,
  rows = 4,
}) {
  if (inline) {
    return (
      <span className={cn("inline-flex items-center", className)} aria-busy="true">
        <SkeletonBlock className="h-3.5 w-24" />
      </span>
    );
  }

  return (
    <div
      className={cn(
        "p-[var(--card-pad)] rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)]",
        className
      )}
      aria-busy="true"
    >
      <SkeletonList rows={rows} />
    </div>
  );
}
