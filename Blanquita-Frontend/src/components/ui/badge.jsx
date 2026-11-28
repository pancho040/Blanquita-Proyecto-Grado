import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5] [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900",
        secondary:
          "border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100",
        destructive:
          "border-[#FCA5A5] dark:border-[#991B1B] bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171]",
        outline:
          "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100",
        success:
          "border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80]",
        warning:
          "border-[#FDE68A] dark:border-[#92400E] bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24]",
        info:
          "border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8]",
        brand:
          "border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] text-[#157A9E] dark:text-[#38BDF8]",
        ghost:
          "border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200",
        link:
          "border-transparent text-[#157A9E] dark:text-[#38BDF8] underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

function Badge({
  className,
  variant = "default",
  render,
  ...props
}) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps({
      className: cn(badgeVariants({ variant }), className),
    }, props),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge, badgeVariants };
