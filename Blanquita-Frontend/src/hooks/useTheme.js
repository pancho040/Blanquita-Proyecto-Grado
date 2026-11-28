/**
 * Re-exportación de compatibilidad hacia el motor único de tema (`@/stores/themeStore`).
 * Mantiene `blanquita_tema` como única fuente de verdad.
 */
export {
  useTheme,
  cambiarTemaGlobal,
  alternarTemaGlobal,
  sincronizarTema,
  obtenerEstadoTema,
} from "@/stores/themeStore";
export {
  CLAVE_TEMA,
  obtenerTemaGuardado as getStoredTheme,
  aplicarTema as applyTheme,
} from "@/lib/theme";
export { default } from "@/stores/themeStore";
