import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({
  className,
  ...props
}) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full max-w-full [overflow-wrap:anywhere] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-sm text-slate-900 dark:text-slate-100 transition-colors duration-150 outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400 focus-visible:border-[#1C96C5] focus-visible:ring-1 focus-visible:ring-[#1C96C5] disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 md:text-xs",
        className
      )}
      {...props}
    />
  );
}

export { Textarea };
