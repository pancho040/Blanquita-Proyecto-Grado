/**
 * Helper centralizado para reenvío seguro de IP real y secreto proxy interno (Astro SSR -> FastAPI Backend)
 * Fuentes restringidas estrictamente por entorno:
 * - Vercel: x-vercel-forwarded-for y, si falta, clientAddress.
 * - Node adapter / local (no Vercel): únicamente clientAddress.
 * Cabeceras descartadas por inseguras: x-real-ip, cf-connecting-ip, x-forwarded-for, X-Client-IP.
 */

export function extraerIpCliente(request, clientAddress = null) {
  const isVercel = Boolean(
    (typeof process !== "undefined" && (process.env?.VERCEL === "1" || process.env?.VERCEL === true || process.env?.VERCEL)) ||
    (typeof import.meta !== "undefined" && (import.meta.env?.VERCEL === "1" || import.meta.env?.VERCEL === true || import.meta.env?.VERCEL))
  );

  if (isVercel && request?.headers) {
    const vercelForwarded = request.headers.get("x-vercel-forwarded-for");
    if (vercelForwarded && vercelForwarded.trim()) {
      return vercelForwarded.split(",")[0].trim();
    }
  }

  try {
    return clientAddress ?? null;
  } catch {
    return null;
  }
}

export function obtenerHeadersProxy(request, clientAddress = null, headersBase = {}) {
  const headers = { ...headersBase };
  const clientIp = extraerIpCliente(request, clientAddress);
  const proxySecret =
    (typeof process !== "undefined" && (process.env?.INTERNAL_PROXY_SECRET || process.env?.INTERNAL_SECRET)) ||
    (typeof import.meta !== "undefined" && (import.meta.env?.INTERNAL_PROXY_SECRET || import.meta.env?.INTERNAL_SECRET)) ||
    "";

  // Descartar cabeceras previas de IP que el cliente pudiera haber inyectado
  delete headers["x-forwarded-for"];
  delete headers["X-Forwarded-For"];
  delete headers["x-client-ip"];
  delete headers["X-Client-IP"];

  // Sobreescribir X-Forwarded-For y X-Client-IP exclusivamente con la IP real de conexión
  if (clientIp) {
    headers["X-Client-IP"] = clientIp;
    headers["X-Forwarded-For"] = clientIp;
  }
  if (proxySecret) {
    headers["X-Internal-Proxy-Secret"] = proxySecret;
    headers["X-Internal-Secret"] = proxySecret;
  }

  return headers;
}
