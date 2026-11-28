/**
 * Store reactivo único de tema (claro / oscuro / sistema) respaldado por `blanquita_tema`.
 * Compatible con islas independientes de Astro (`transition:persist`) y SSR seguro.
 */
import { useState, useEffect, useCallback } from "react";
import {
  CLAVE_TEMA,
  obtenerTemaGuardado,
  resolverTemaEfectivo,
  aplicarTema,
  guardarYAplicarTema,
} from "@/lib/theme";

export const EVENTO_CAMBIO_TEMA = "blanquita-tema-change";

const STORE_KEY = Symbol.for("blanquita.themeStore");
const g = typeof globalThis !== "undefined" ? globalThis : {};

if (!g[STORE_KEY]) {
  g[STORE_KEY] = {
    estado: {
      tema: "system",
      temaResuelto: "light",
    },
    suscriptores: new Set(),
    listenersRegistrados: false,
  };
}

const storeGlobal = g[STORE_KEY];

function leerEstadoDesdeEntorno() {
  const guardado = obtenerTemaGuardado();
  const tema = guardado || "system";
  const temaResuelto = resolverTemaEfectivo();
  return { tema, temaResuelto };
}

function notificar() {
  storeGlobal.suscriptores.forEach((cb) => {
    try {
      cb(storeGlobal.estado);
    } catch {
      /* noop */
    }
  });
}

function actualizarEstadoInterno(siguienteEstado, { emitirEvento = false } = {}) {
  const cambio =
    storeGlobal.estado.tema !== siguienteEstado.tema ||
    storeGlobal.estado.temaResuelto !== siguienteEstado.temaResuelto;
  storeGlobal.estado = siguienteEstado;

  if (cambio) {
    notificar();
  }

  if (emitirEvento && typeof window !== "undefined") {
    try {
      window.dispatchEvent(
        new CustomEvent(EVENTO_CAMBIO_TEMA, { detail: siguienteEstado })
      );
    } catch {
      /* noop */
    }
  }
}

export function sincronizarTema({ aplicar = true } = {}) {
  const siguiente = leerEstadoDesdeEntorno();
  if (aplicar) {
    aplicarTema(siguiente.temaResuelto);
  }
  actualizarEstadoInterno(siguiente);
  return siguiente;
}

export function cambiarTemaGlobal(nuevoTema) {
  const valido =
    nuevoTema === "dark" || nuevoTema === "light" || nuevoTema === "system"
      ? nuevoTema
      : "system";
  const temaResuelto = guardarYAplicarTema(valido);
  const siguiente = { tema: valido, temaResuelto };
  actualizarEstadoInterno(siguiente, { emitirEvento: true });
  return siguiente;
}

export function alternarTemaGlobal() {
  const actual = leerEstadoDesdeEntorno();
  const siguiente = actual.temaResuelto === "dark" ? "light" : "dark";
  return cambiarTemaGlobal(siguiente);
}

export function obtenerEstadoTema() {
  return storeGlobal.estado;
}

export function suscribirTema(callback) {
  storeGlobal.suscriptores.add(callback);
  return () => {
    storeGlobal.suscriptores.delete(callback);
  };
}

function registrarListenersGlobales() {
  if (typeof window === "undefined" || storeGlobal.listenersRegistrados) return;
  storeGlobal.listenersRegistrados = true;

  const onStorage = (e) => {
    if (!e || e.key === CLAVE_TEMA || e.key === null) {
      sincronizarTema({ aplicar: true });
    }
  };

  const onCustomEvent = () => {
    sincronizarTema({ aplicar: false });
  };

  const onAstroSwap = () => {
    sincronizarTema({ aplicar: true });
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENTO_CAMBIO_TEMA, onCustomEvent);
  if (typeof document !== "undefined") {
    document.addEventListener("astro:after-swap", onAstroSwap);
  }

  try {
    if (typeof window.matchMedia === "function") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onMediaChange = () => {
        if (!obtenerTemaGuardado()) {
          sincronizarTema({ aplicar: true });
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onMediaChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onMediaChange);
      }
    }
  } catch {
    /* noop */
  }
}

/**
 * Hook reactivo seguro para SSR: no lee `localStorage` en el render inicial,
 * sincroniza en `useEffect` y reacciona a cambios entre islas y pestañas.
 */
export function useTheme() {
  const [estado, setEstado] = useState({
    tema: "system",
    temaResuelto: "light",
  });

  useEffect(() => {
    registrarListenersGlobales();
    const inicial = sincronizarTema({ aplicar: true });
    setEstado(inicial);

    const desuscribir = suscribirTema((nuevoEstado) => {
      setEstado(nuevoEstado);
    });

    return () => {
      desuscribir();
    };
  }, []);

  const cambiarTema = useCallback((nuevoTema) => {
    const res = cambiarTemaGlobal(nuevoTema);
    setEstado(res);
    return res;
  }, []);

  const alternarTema = useCallback(() => {
    const res = alternarTemaGlobal();
    setEstado(res);
    return res;
  }, []);

  const esOscuro = estado.temaResuelto === "dark";

  return {
    tema: estado.tema,
    temaResuelto: estado.temaResuelto,
    esOscuro,
    cambiarTema,
    alternarTema,
    // Compatibilidad con firmas previas (next-themes / hooks/useTheme)
    theme: estado.tema,
    resolvedTheme: estado.temaResuelto,
    setTheme: cambiarTema,
  };
}

export default useTheme;
