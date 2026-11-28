// Paleta de Colores Institucional - Blanquita Choferes
// Alineado estrictamente con DESIGN.md y verificado contra WCAG 2.1 AA (contraste mínimo 4.5:1 texto, 3:1 bordes)

export const Colors = {
  isDark: false,

  // Acentos Corporativos Blanquita (DESIGN.md)
  // Nota: #1C96C5 (3.38:1) se reserva para fondos de componentes gráficos, indicadores activos y bordes;
  // para texto interactivo y botones sobre claro se utiliza primaryDark (#157A9E, 4.87:1) y primaryText (#0E6E92, 5.73:1).
  primary: "#1C96C5",       // Azul Primario Blanquita (Marca / Superficies)
  primaryDark: "#157A9E",   // Azul Primario Activo (4.87:1 sobre blanco - WCAG AA)
  primaryText: "#0E6E92",   // Azul para texto y enlaces (5.73:1 sobre blanco - WCAG AA)
  primaryLight: "#F0F9FF",  // Fondo sutil info/marca
  primaryBorder: "#BAE6FD",
  primaryMuted: "rgba(28, 150, 197, 0.12)",

  // Secundarios y Acentos Operativos
  secondary: "#0F172A",     // Slate 900 (17.85:1 - WCAG AAA)
  accent: "#B45309",        // Ámbar industrial (5.02:1 - WCAG AA)
  success: "#15803D",       // Verde éxito (5.02:1 - WCAG AA)
  successLight: "#F0FDF4",
  successBorder: "#86EFAC",
  warning: "#B45309",       // Advertencia ámbar (5.02:1 - WCAG AA)
  warningLight: "#FFFBEB",
  warningBorder: "#FDE68A",
  danger: "#B91C1C",        // Rojo peligro/error (6.47:1 - WCAG AA)
  dangerLight: "#FEF2F2",
  dangerBorder: "#FCA5A5",
  error: "#B91C1C",         // Alias de danger para compatibilidad
  info: "#0369A1",          // Azul info (5.93:1 - WCAG AA)
  infoLight: "#F0F9FF",
  infoBorder: "#BAE6FD",

  // Fondos y Superficies (DESIGN.md - Sin sombras, mate)
  background: "#F8FAFC",    // Fondo aplicación mate (Slate 50)
  backgroundDark: "#F1F5F9",// Fondo sutil (Slate 100)
  surface: "#FFFFFF",       // Superficie pura
  surfaceSubtle: "#F1F5F9", // Superficie secundaria / cabeceras
  card: "#FFFFFF",          // Tarjeta sin sombras
  inputBg: "#FFFFFF",
  tabBarBg: "#FFFFFF",
  modalBackdrop: "rgba(15, 23, 42, 0.65)",

  // Bordes
  border: "#E2E8F0",        // Borde estándar 1px sólido (Slate 200 - DESIGN.md)
  borderMuted: "#94A3B8",   // Slate 400
  borderStrong: "#64748B",  // Borde activo/enfocado (Slate 500, 4.76:1 - WCAG AA >= 3:1)
  borderFocus: "#157A9E",

  // Estados deshabilitados
  disabledBg: "#94A3B8",
  disabledText: "#FFFFFF",

  // Tipografía de Alta Legibilidad
  text: "#0F172A",          // Texto Principal (Slate 900, 17.85:1 - WCAG AAA)
  textPrimary: "#0F172A",
  textSecondary: "#334155", // Texto Secundario (Slate 700, 10.35:1 - WCAG AAA)
  textMuted: "#475569",     // Metadatos (Slate 600, 7.58:1 - WCAG AAA)
  textLight: "#FFFFFF",

  // Estados Logísticos Operativos
  estadoPendiente: "#B45309",  // 5.02:1 - WCAG AA
  estadoEntregado: "#15803D",  // 5.02:1 - WCAG AA
  estadoNoEntregado: "#B91C1C",// 6.47:1 - WCAG AA
  estadoEnCamino: "#0E6E92",   // 5.73:1 - WCAG AA
  estadoOffline: "#475569",    // 7.58:1 - WCAG AA
  estadoOnline: "#15803D",     // 5.02:1 - WCAG AA
};

// Paleta Oficial de Modo Oscuro (DESIGN.md - Escala Slate + #1C96C5 / #38BDF8, WCAG AA)
export const DarkColors = {
  isDark: true,

  // Acentos Corporativos
  primary: "#1C96C5",
  primaryDark: "#38BDF8",
  primaryText: "#38BDF8",
  primaryLight: "#082F49",
  primaryBorder: "#075985",
  primaryMuted: "rgba(56, 189, 248, 0.16)",

  // Secundarios y Acentos Operativos (WCAG AA sobre superficies oscuras)
  secondary: "#F8FAFC",
  accent: "#FBBF24",
  success: "#4ADE80",
  successLight: "#052E16",
  successBorder: "#166534",
  warning: "#FBBF24",
  warningLight: "#451A03",
  warningBorder: "#92400E",
  danger: "#F87171",
  dangerLight: "#450A0A",
  dangerBorder: "#991B1B",
  error: "#F87171",
  info: "#38BDF8",
  infoLight: "#082F49",
  infoBorder: "#075985",

  // Fondos y Superficies Slate Dark (DESIGN.md)
  background: "#020617",    // Slate 950
  backgroundDark: "#1E293B",// Slate 800 (superficie sutil / secundaria)
  surface: "#0F172A",       // Slate 900
  surfaceSubtle: "#1E293B", // Slate 800
  card: "#0F172A",          // Slate 900
  inputBg: "#1E293B",       // Slate 800
  tabBarBg: "#0F172A",      // Slate 900
  modalBackdrop: "rgba(2, 6, 23, 0.80)",

  // Bordes
  border: "#1E293B",        // Slate 800
  borderMuted: "#334155",   // Slate 700
  borderStrong: "#475569",  // Slate 600
  borderFocus: "#38BDF8",

  // Estados deshabilitados
  disabledBg: "#334155",
  disabledText: "#94A3B8",

  // Tipografía de Alta Legibilidad en Modo Oscuro
  text: "#F8FAFC",          // Slate 50
  textPrimary: "#F8FAFC",
  textSecondary: "#CBD5E1", // Slate 300
  textMuted: "#94A3B8",     // Slate 400
  textLight: "#FFFFFF",

  // Estados Logísticos Operativos (WCAG AA en modo oscuro)
  estadoPendiente: "#FBBF24",
  estadoEntregado: "#4ADE80",
  estadoNoEntregado: "#F87171",
  estadoEnCamino: "#38BDF8",
  estadoOffline: "#94A3B8",
  estadoOnline: "#4ADE80",
};

export function getThemeColors(isDark = false) {
  return isDark ? DarkColors : Colors;
}

export const COLORS = Colors;
export default Colors;
