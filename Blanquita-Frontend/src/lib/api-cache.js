/**
 * Sistema de caché ultra-rápido en memoria + sessionStorage para el frontend.
 * Previene llamadas HTTP duplicadas al navegar entre módulos o pestañas,
 * e implementa Request Coalescing (fusión de peticiones simultáneas idénticas).
 */

const DEFAULT_TTL_MS = 45000;

const cacheStore = new Map();
const pendingRequests = new Map();
const invalidationListeners = new Set();
const cacheStats = {
  hits: 0,
  staleHits: 0,
  misses: 0,
  deduped: 0,
};

const PREFIX_SESSION = "bq_cache_";

/**
 * Retorna métricas ligeras de uso de la caché en tiempo de ejecución.
 */
export function obtenerEstadisticasCache() {
  return {
    hits: cacheStats.hits,
    staleHits: cacheStats.staleHits,
    misses: cacheStats.misses,
    deduped: cacheStats.deduped,
    entradasMemoria: cacheStore.size,
    peticionesEnVuelo: pendingRequests.size,
  };
}

/**
 * Reinicia los contadores de estadísticas de caché (útil para diagnóstico o tests).
 */
export function reiniciarEstadisticasCache() {
  cacheStats.hits = 0;
  cacheStats.staleHits = 0;
  cacheStats.misses = 0;
  cacheStats.deduped = 0;
}

/**
 * Registra un listener para ser notificado cuando se invalide la caché.
 */
export function onInvalidate(listener) {
  invalidationListeners.add(listener);
  return () => invalidationListeners.delete(listener);
}

function obtenerDeSession(clave, ahora, ttlMs) {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(PREFIX_SESSION + clave);
    if (!raw) return null;
    const item = JSON.parse(raw);
    if (ahora - item.timestamp < ttlMs) {
      return item;
    }
    window.sessionStorage.removeItem(PREFIX_SESSION + clave);
  } catch {
    /* error de parseo o sessionStorage deshabilitado */
  }
  return null;
}

function guardarEnSession(clave, data, timestamp) {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    // Solo almacenar strings de tamaño moderado (< 500KB) para no saturar sessionStorage
    const str = JSON.stringify({ data, timestamp });
    if (str.length < 500000) {
      window.sessionStorage.setItem(PREFIX_SESSION + clave, str);
    }
  } catch {
    /* quota excedida */
  }
}

function crearRespuestaCache(data) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => JSON.parse(JSON.stringify(data)),
    text: async () => JSON.stringify(data),
    clone: function () {
      return this;
    },
  };
}

/**
 * Realiza un fetch con caché de alto rendimiento para peticiones GET.
 * Fusiona peticiones en vuelo duplicadas para evitar disparar 2 consultas iguales.
 *
 * @param {string} url - URL del endpoint.
 * @param {RequestInit} [opciones] - Opciones de fetch.
 * @param {number} [ttlMs=45000] - Tiempo de vida en ms (por defecto 45s).
 */
export async function fetchConCache(url, opciones = {}, ttlMs = DEFAULT_TTL_MS) {
  const { forceRefresh = false, ...fetchOpciones } = opciones || {};
  const metodo = (fetchOpciones.method || "GET").toUpperCase();

  // Si es una mutación (POST, PUT, DELETE, PATCH), ejecutar e invalidar
  if (metodo !== "GET") {
    const respuesta = await fetch(url, fetchOpciones);
    if (respuesta.ok) {
      // Invalida la raíz del endpoint (ej: /api/rrhh/asistencia/1 -> /api/rrhh)
      const rutaBase = url.split("?")[0].replace(/\/\d+$/, "");
      invalidarCache(rutaBase);
    }
    return respuesta;
  }

  const clave = url;
  const ahora = Date.now();

  if (!forceRefresh) {
    // 0. Bloqueo de tormentas: si dio error 401/403/404 recientemente (< 10s), no repetir la llamada
    if (cacheStore.has(`err:${clave}`)) {
      const errorReciente = cacheStore.get(`err:${clave}`);
      if (ahora - errorReciente.timestamp < 10000) {
        return new Response(JSON.stringify(errorReciente.body || { detail: errorReciente.statusText }), {
          status: errorReciente.status,
          statusText: errorReciente.statusText,
          headers: { "Content-Type": "application/json", "X-Cache": "BLOCKED-AFTER-ERROR" }
        });
      }
      cacheStore.delete(`err:${clave}`);
    }

    // 1. Revisar memoria RAM (0 ms)
    let entrada = cacheStore.get(clave);
    if (!entrada) {
      // 2. Revisar sessionStorage (mantiene caché viva entre cambios de módulo en Astro)
      entrada = obtenerDeSession(clave, ahora, ttlMs * 4);
      if (entrada) {
        cacheStore.set(clave, entrada);
      }
    }

    // Si está completamente fresca (< ttlMs), responder de inmediato
    if (entrada && ahora - entrada.timestamp < ttlMs) {
      cacheStats.hits += 1;
      return crearRespuestaCache(entrada.data);
    }

    // Stale-While-Revalidate (SWR): si tenemos datos útiles (< 3 minutos), devolverlos de inmediato y revalidar en segundo plano
    const esStaleAceptable = entrada && (ahora - entrada.timestamp < Math.max(ttlMs * 4, 180000));
    if (esStaleAceptable) {
      cacheStats.staleHits += 1;
      if (!pendingRequests.has(clave)) {
        const bgPromise = (async () => {
          try {
            const res = await fetch(url, fetchOpciones);
            if (res.ok) {
              const data = await res.clone().json();
              const reg = { data, timestamp: Date.now() };
              cacheStore.set(clave, reg);
              guardarEnSession(clave, data, reg.timestamp);
            }
          } catch {}
        })().finally(() => {
          pendingRequests.delete(clave);
        });
        pendingRequests.set(clave, bgPromise);
      }
      return crearRespuestaCache(entrada.data);
    }

    // 3. Request Coalescing: Si ya hay una petición IDÉNTICA en curso, no disparar otra
    if (pendingRequests.has(clave)) {
      cacheStats.deduped += 1;
      try {
        const dataCompartida = await pendingRequests.get(clave);
        if (dataCompartida !== null && dataCompartida !== undefined) {
          return crearRespuestaCache(dataCompartida);
        }
      } catch {
        /* Reintentar con fetch normal si falló la compartida */
      }
    }
  } else {
    cacheStore.delete(`err:${clave}`);
  }

  cacheStats.misses += 1;
  const urlRed =
    forceRefresh && !/[?&]force_refresh=true\b/.test(url)
      ? `${url}${url.includes("?") ? "&" : "?"}force_refresh=true`
      : url;

  // 4. Disparar fetch único y registrar promesa en vuelo
  let statusError = null;
  let statusTextError = null;
  let bodyError = null;

  const fetchPromise = (async () => {
    try {
      const respuesta = await fetch(urlRed, fetchOpciones);
      if (respuesta.ok) {
        const data = await respuesta.clone().json();
        const registro = { data, timestamp: Date.now() };
        cacheStore.set(clave, registro);
        guardarEnSession(clave, data, registro.timestamp);
        return data;
      }

      // Si es error de cliente/autorización, registrar para no inundar el backend con reintentos
      if ([401, 403, 404].includes(respuesta.status)) {
        statusError = respuesta.status;
        statusTextError = respuesta.statusText;
        try {
          bodyError = await respuesta.clone().json();
        } catch {
          bodyError = { detail: respuesta.statusText };
        }
        cacheStore.set(`err:${clave}`, {
          status: statusError,
          statusText: statusTextError,
          body: bodyError,
          timestamp: Date.now()
        });
      }
    } catch (err) {
      /* ignorar para permitir fallback */
    }
    return null;
  })();

  pendingRequests.set(clave, fetchPromise);

  let dataFinal;
  try {
    dataFinal = await fetchPromise;
  } finally {
    pendingRequests.delete(clave);
  }

  if (dataFinal !== null && dataFinal !== undefined) {
    return crearRespuestaCache(dataFinal);
  }

  // Si dio 401/403/404, devolver la respuesta con el status correspondiente SIN duplicar con otro fetch
  if (statusError) {
    return new Response(JSON.stringify(bodyError || { detail: statusTextError }), {
      status: statusError,
      statusText: statusTextError,
      headers: { "Content-Type": "application/json" }
    });
  }

  // Fallback si no fue JSON o dio error de conexión
  return await fetch(urlRed, fetchOpciones);
}

/**
 * Precarga silenciosamente una URL GET en caché si aún no está fresca ni en vuelo.
 * Retorna de inmediato sin emitir petición de red si ya existe en RAM, sessionStorage o pendingRequests.
 */
export async function prefetchConCache(url, ttlMs = DEFAULT_TTL_MS) {
  if (!url || typeof fetch === "undefined") return null;

  const ahora = Date.now();
  if (cacheStore.has(`err:${url}`)) {
    const errorReciente = cacheStore.get(`err:${url}`);
    if (ahora - errorReciente.timestamp < 10000) return null;
  }

  const entradaRam = cacheStore.get(url);
  if (entradaRam && ahora - entradaRam.timestamp < ttlMs) {
    return entradaRam.data;
  }

  const entradaSession = obtenerDeSession(url, ahora, ttlMs);
  if (entradaSession) {
    cacheStore.set(url, entradaSession);
    return entradaSession.data;
  }

  if (pendingRequests.has(url)) {
    return pendingRequests.get(url);
  }

  try {
    const res = await fetchConCache(url, {}, ttlMs);
    if (res && res.ok) {
      return await res.json();
    }
  } catch {}
  return null;
}

/**
 * Invalida múltiples prefijos de caché de forma selectiva sin limpiar módulos ajenos.
 */
export function invalidarPorPrefijos(prefijos = []) {
  if (!Array.isArray(prefijos) || prefijos.length === 0) return;
  for (const prefijo of prefijos) {
    if (prefijo) {
      invalidarCache(prefijo);
    }
  }
}

/**
 * Invalida entradas de caché que inicien con el prefijo dado.
 * Si no se proporciona prefijo, limpia toda la caché.
 */
export function invalidarCache(prefijo = null) {
  if (!prefijo) {
    cacheStore.clear();
    pendingRequests.clear();
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        Object.keys(window.sessionStorage).forEach((k) => {
          if (k.startsWith(PREFIX_SESSION)) window.sessionStorage.removeItem(k);
        });
      } catch {}
    }
  } else {
    for (const clave of cacheStore.keys()) {
      if (clave.startsWith(prefijo) || clave.includes(prefijo)) {
        cacheStore.delete(clave);
      }
    }
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        Object.keys(window.sessionStorage).forEach((k) => {
          if (k.startsWith(PREFIX_SESSION) && (k.includes(prefijo) || k.startsWith(PREFIX_SESSION + prefijo))) {
            window.sessionStorage.removeItem(k);
          }
        });
      } catch {}
    }
  }

  // Notificar a listeners registrados (ej. cacheService)
  for (const listener of invalidationListeners) {
    try {
      listener(prefijo);
    } catch {}
  }
}

// Limpiar peticiones en vuelo que el navegador cancelará por el swap de documento en View Transitions
if (typeof document !== "undefined") {
  document.addEventListener("astro:before-swap", () => {
    pendingRequests.clear();
  });
}

