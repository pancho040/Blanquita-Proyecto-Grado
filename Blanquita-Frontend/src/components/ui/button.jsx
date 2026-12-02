import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-transparent bg-clip-padding text-[length:var(--fs-control)] font-medium whitespace-nowrap transition-colors duration-150 outline-none select-none focus-visible:border-[var(--brand)] focus-visible:ring-2 focus-visible:ring-[var(--brand)]/40 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        default:
          "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 border-transparent",
        brand:
          "bg-[var(--brand)] text-[var(--brand-foreground)] hover:bg-[var(--brand-hover)] border-transparent",
        success:
          "bg-[var(--status-success-solid)] text-white hover:bg-[var(--status-success-solid-hover)] border-transparent",
        danger:
          "bg-[var(--status-danger-solid)] text-white hover:bg-[var(--status-danger-solid-hover)] border-transparent",
        outline:
          "border-[var(--border-input)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-[var(--surface-muted)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] border-[var(--border-default)]",
        ghost:
          "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] border-[var(--status-danger-border)] hover:opacity-90 focus-visible:border-destructive/40 focus-visible:ring-destructive/20",
        link:
          "text-[var(--brand-text)] underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-[var(--control-height)] gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 text-[length:var(--fs-control)]",
        xs: "h-6 gap-1 rounded-[var(--radius-control)] px-2 text-[length:var(--fs-helper)] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[var(--control-height-sm)] gap-1 rounded-[var(--radius-control)] px-2.5 text-[length:var(--fs-control)] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-[var(--control-height-lg)] gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 text-[length:var(--fs-control)]",
        icon: "size-[var(--control-height)] rounded-[var(--radius-control)]",
        "icon-xs":
          "size-6 rounded-[var(--radius-control)] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-[var(--control-height-sm)] rounded-[var(--radius-control)]",
        "icon-lg": "size-[var(--control-height-lg)] rounded-[var(--radius-control)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
