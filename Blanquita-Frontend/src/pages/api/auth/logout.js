export const prerender = false;

import { obtenerAccessTokenValido, limpiarSesion } from "../../../lib/auth-server";
import { extraerIpCliente } from "../../../lib/proxy-helper";
import { logoutTodos } from "../../../services/Usuario/Auth";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};

export async function POST({ request, cookies, clientAddress }) {
  const accessToken = await obtenerAccessTokenValido(cookies);

  if (!accessToken) {
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify({ detail: "No hay sesión activa" }),
      { status: 401, headers: HEADERS }
    );
  }

  const ip = extraerIpCliente(request, clientAddress);
  try {
    const resultado = await logoutTodos(accessToken, ip);
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify(resultado),
      { status: 200, headers: HEADERS }
    );
  } catch (error) {
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify({ detail: error.message || "Error al cerrar sesión" }),
      { status: error.status || 500, headers: HEADERS }
    );
  }
}
