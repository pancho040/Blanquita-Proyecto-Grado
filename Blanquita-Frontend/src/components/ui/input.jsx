import * as React from "react";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "@/lib/utils";

function Input({
  className,
  type,
  value,
  ...props
}) {
  const safeValue =
    (typeof value === "number" && Number.isNaN(value)) || value === null || value === undefined
      ? ""
      : value;
  return (
    <InputPrimitive
      type={type}
      value={safeValue}
      data-slot="input"
      className={cn(
        "h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 py-1 text-[length:var(--fs-control)] text-[var(--text-primary)] transition-colors duration-150 outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-[length:var(--fs-control)] file:font-medium file:text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:border-[var(--brand)] focus-visible:ring-1 focus-visible:ring-[var(--brand)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:opacity-60 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  );
}

export { Input };
