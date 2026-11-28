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
        "h-8 w-full min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-base text-slate-900 dark:text-slate-100 transition-colors duration-150 outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-xs file:font-medium file:text-slate-800 dark:file:text-slate-200 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus-visible:border-[#1C96C5] focus-visible:ring-1 focus-visible:ring-[#1C96C5] disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 md:text-xs",
        className
      )}
      {...props}
    />
  );
}

export { Input };
