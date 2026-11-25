import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export default function InputForModal({
  id,
  etiqueta = "",
  opcional = false,
  valor = "",
  onCambio,
  error = "",
  className = "",
  classNameInput = "",
  ...props
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {etiqueta && (
        <Label
          htmlFor={id}
          className="flex items-center gap-1 whitespace-nowrap text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400"
        >
          {etiqueta}
          {opcional && (
            <span className="font-semibold normal-case text-slate-400 dark:text-slate-500">
              (opcional)
            </span>
          )}
        </Label>
      )}

      <Input
        id={id}
        value={valor ?? ""}
        onChange={(e) => onCambio(e.target.value)}
        aria-invalid={Boolean(error)}
        className={cn("h-11", classNameInput)}
        {...props}
      />

      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
