/**
 * Constantes canónicas del sistema de diseño Papelera Blanquita ERP.
 * Espejo en JS de `src/styles/tokens.css` para que vistas y modales compartan
 * exactamente las mismas tallas, contenedores y clases de superficie.
 */

export const MODAL_SIZES = {
  sm: "sm:max-w-md",
  md: "sm:max-w-2xl",
  lg: "sm:max-w-4xl",
};

export const PAGINATION = {
  defaultSize: 10,
  options: [10, 20, 50, 100],
};

export const ERP_CLASSES = {
  page: "space-y-4",
  card: "rounded-[var(--radius-card)] border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-primary)]",
  thead:
    "bg-[var(--surface-subtle)] border-b border-[var(--border-default)] text-[length:var(--fs-table-head)] font-semibold uppercase tracking-wider text-[var(--text-secondary)]",
  th: "px-3 py-2 text-left whitespace-nowrap",
  td: "px-3 py-2 text-[length:var(--fs-table-cell)] text-[var(--text-primary)]",
  control:
    "h-[var(--control-height)] rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 text-[length:var(--fs-control)] text-[var(--text-primary)] transition-colors duration-150 focus:border-[var(--brand)] focus:ring-1 focus:ring-[var(--brand)] focus:outline-none",
};
