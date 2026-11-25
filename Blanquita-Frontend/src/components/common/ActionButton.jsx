import React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * ActionButton: Botón estándar unificado para todos los módulos (altura h-8, text-xs, rounded).
 */
export default function ActionButton({
  variant = "brand",
  size = "default",
  icono: Icono = null,
  cargando = false,
  children,
  className = "",
  ...props
}) {
  return (
    <Button
      variant={variant}
      size={size}
      disabled={cargando || props.disabled}
      className={cn("font-semibold cursor-pointer", className)}
      {...props}
    >
      {Icono && (
        <Icono
          className={cn("h-3.5 w-3.5 shrink-0", cargando && "animate-spin")}
          aria-hidden="true"
        />
      )}
      {children}
    </Button>
  );
}

export function RefreshButton({ cargando = false, label = "Actualizar", onClick, className = "", ...props }) {
  return (
    <ActionButton
      variant="outline"
      icono={RefreshCw}
      cargando={cargando}
      onClick={onClick}
      className={className}
      {...props}
    >
      {label}
    </ActionButton>
  );
}
