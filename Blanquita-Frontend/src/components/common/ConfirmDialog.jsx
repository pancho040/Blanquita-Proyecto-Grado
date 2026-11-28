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
      "bg-[#FEF2F2] dark:bg-[#450A0A] border-[#FCA5A5] dark:border-[#991B1B] text-[#B91C1C] dark:text-[#F87171]",
    buttonVariant: "danger",
    buttonClass: "",
  },
  warning: {
    icon: AlertTriangle,
    iconBox:
      "bg-[#FFFBEB] dark:bg-[#451A03] border-[#FDE68A] dark:border-[#92400E] text-[#B45309] dark:text-[#FBBF24]",
    buttonVariant: "default",
    buttonClass:
      "bg-amber-600 hover:bg-amber-700 text-white dark:bg-amber-600 dark:hover:bg-amber-700 dark:text-white",
  },
  brand: {
    icon: Info,
    iconBox:
      "bg-[#F0F9FF] dark:bg-[#082F49] border-[#BAE6FD] dark:border-[#075985] text-[#157A9E] dark:text-[#38BDF8]",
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
      <DialogContent className="sm:max-w-md" showCloseButton={!cargando}>
        <DialogHeader>
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded border",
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
          <div className="text-xs text-slate-700 dark:text-slate-300">{children}</div>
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
