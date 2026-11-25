export const CLAVE_TEMA = "blanquita_tema";

export function obtenerTemaGuardado() {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    const val = window.localStorage.getItem(CLAVE_TEMA);
    return val === "dark" || val === "light" ? val : null;
  } catch {
    return null;
  }
}

export function resolverTemaEfectivo() {
  const guardado = obtenerTemaGuardado();
  if (guardado) return guardado;
  try {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
  } catch {
    /* noop */
  }
  return "light";
}

export function aplicarTema(tema) {
  const efectivo = tema === "dark" || tema === "light" ? tema : resolverTemaEfectivo();
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.classList.toggle("dark", efectivo === "dark");
    document.documentElement.setAttribute("data-theme", efectivo);
  }
  return efectivo;
}

export function guardarYAplicarTema(tema) {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      if (tema === "system") {
        window.localStorage.removeItem(CLAVE_TEMA);
      } else if (tema === "dark" || tema === "light") {
        window.localStorage.setItem(CLAVE_TEMA, tema);
      }
    }
  } catch {
    /* noop */
  }
  return aplicarTema(tema === "system" ? resolverTemaEfectivo() : tema);
}
