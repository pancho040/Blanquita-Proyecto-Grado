import React from "react";
import { AlertTriangle, Info, Loader2, ShieldAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const CONFIG_VARIANTE = {
  danger: {
    icon: ShieldAlert,
    iconBox:
      "bg-[var(--status-danger-bg)] border-[var(--status-danger-border)] text-[var(--status-danger-text)]",
    buttonVariant: "danger",
    buttonClass: "",
  },
  warning: {
    icon: AlertTriangle,
    iconBox:
      "bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--status-warning-text)]",
    buttonVariant: "default",
    buttonClass:
      "bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-600 dark:hover:bg-amber-700 dark:text-white",
  },
  brand: {
    icon: Info,
    iconBox:
      "bg-[var(--brand-soft)] border-[var(--brand-border)] text-[var(--brand-text)]",
    buttonVariant: "brand",
    buttonClass: "",
  },
};

/**
 * ConfirmDialog - Modal canónico de confirmación para operaciones críticas (reemplaza window.confirm).
 */
export default function ConfirmDialog({
  abierto = false,
  onCerrar,
  onConfirmar,
  titulo = "Confirmar acción",
  mensaje = "¿Deseas continuar con esta operación?",
  textoConfirmar = "Confirmar",
  textoCancelar = "Cancelar",
  variante = "danger",
  cargando = false,
  children = null,
}) {
  const cfg = CONFIG_VARIANTE[variante] || CONFIG_VARIANTE.danger;
  const Icono = cfg.icon;

  return (
    <Dialog
      open={Boolean(abierto)}
      onOpenChange={(open) => {
        if (!open && !cargando) {
          onCerrar?.();
        }
      }}
    >
      <DialogContent size="sm" showCloseButton={!cargando}>
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border",
                cfg.iconBox
              )}
              aria-hidden="true"
            >
              <Icono className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <DialogTitle>{titulo}</DialogTitle>
              {mensaje && <DialogDescription>{mensaje}</DialogDescription>}
            </div>
          </div>
        </DialogHeader>

        {children && (
          <div className="text-[length:var(--fs-body)] text-[var(--text-secondary)]">{children}</div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onCerrar?.()}
            disabled={cargando}
            className="cursor-pointer"
          >
            {textoCancelar}
          </Button>
          <Button
            type="button"
            variant={cfg.buttonVariant}
            onClick={() => onConfirmar?.()}
            disabled={cargando}
            className={cn("cursor-pointer", cfg.buttonClass)}
          >
            {cargando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{textoConfirmar}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
