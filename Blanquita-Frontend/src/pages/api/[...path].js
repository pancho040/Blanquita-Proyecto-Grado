export const prerender = false;

import { obtenerAccessTokenValido, limpiarSesion } from "../../lib/auth-server";
import { obtenerHeadersProxy } from "../../lib/proxy-helper";

const BACKEND_URL = import.meta.env.BACKEND_URL;

export const ALL = async (context) => {
  const { request, params, cookies } = context;

  let clientAddress = null;
  try {
    clientAddress = context.clientAddress;
  } catch {
    clientAddress = null;
  }

  const path = params.path || "";
  const esRutaPublica =
    path.startsWith("documentos-firmables/verificar-pdf") ||
    path.startsWith("firma/consentimiento") ||
    path.startsWith("v/");

  const accessToken = await obtenerAccessTokenValido(cookies);

  if (!accessToken && !esRutaPublica) {
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify({ detail: "No autenticado" }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    );
  }

  const url = new URL(request.url);
  const targetUrl = `${BACKEND_URL}/${params.path}${url.search}`;

  const baseHeaders = {};
  if (accessToken) {
    baseHeaders["Authorization"] = `Bearer ${accessToken}`;
  }

  const headers = obtenerHeadersProxy(request, clientAddress, baseHeaders);

  // Reenviar cabeceras del cliente necesarias para autenticación, multi-sucursal y trazabilidad
  // NUNCA reenviar x-forwarded-for ni x-client-ip del cliente (el proxy las sobreescribe con la IP real de conexión)
  const cabecerasAReenviar = [
    "x-sucursal-id",
    "x-idempotency-key",
    "x-request-id",
    "user-agent",
    "accept",
    "x-canal-firma"
  ];
  for (const h of cabecerasAReenviar) {
    const val = request.headers.get(h);
    if (val) headers[h] = val;
  }

  const contentType = request.headers.get("content-type");
  if (contentType) headers["Content-Type"] = contentType;

  const init = {
    method: request.method,
    headers,
    signal: request.signal,
  };

  if (!["GET", "HEAD"].includes(request.method)) {
    init.body = await request.arrayBuffer();
  }

  let backendResponse;
  try {
    backendResponse = await fetch(targetUrl, init);
  } catch (err) {
    if (err?.name === "AbortError" || request.signal?.aborted) {
      return new Response(null, { status: 499 });
    }
    return new Response(
      JSON.stringify({
        detail: "El servidor backend no está disponible en este momento.",
        codigo: "BACKEND_NO_DISPONIBLE",
      }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }

  const responseHeaders = {
    "Content-Type": backendResponse.headers.get("content-type") || "application/json"
  };

  const cacheControl = backendResponse.headers.get("cache-control");
  if (cacheControl) responseHeaders["Cache-Control"] = cacheControl;
  const contentDisp = backendResponse.headers.get("content-disposition");
  if (contentDisp) responseHeaders["Content-Disposition"] = contentDisp;

  return new Response(backendResponse.body, {
    status: backendResponse.status,
    headers: responseHeaders
  });
};