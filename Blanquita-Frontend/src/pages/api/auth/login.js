export const prerender = false;

import { verificarAccessToken, guardarSesion, limpiarSesion } from "../../../lib/auth-server";
import { extraerIpCliente } from "../../../lib/proxy-helper";
import { login } from "../../../services/Usuario/Auth";
import { SesionUsuario } from "../../../models/Usuario/Auth";

const RUTA_POR_ROL = {
  1: "/operador/inicio",
  2: "/encargado/inicio",
  3: "/gerencia/inicio",
  4: "/contabilidad/inicio",
  5: "/logistica/inicio",
  6: "/repartidor/inicio"
};

export async function POST({ request, cookies, clientAddress }) {
  let Ci, Clave;

  try {
    ({ Ci, Clave } = await request.json());
  } catch {
    return new Response(
      JSON.stringify({ detail: "Cuerpo de la petición inválido" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  if (!Ci || !Clave) {
    return new Response(
      JSON.stringify({ detail: "Ci y Clave son requeridos" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const ip = extraerIpCliente(request, clientAddress);
  const userAgent = request.headers.get("user-agent");

  let resultado;
  try {
    resultado = await login(Ci, Clave, ip, userAgent);
  } catch (error) {
    return new Response(
      JSON.stringify({ detail: error.message || "Error al iniciar sesión" }),
      { status: error.status || 500, headers: { "Content-Type": "application/json" } }
    );
  }

  let payload;
  try {
    payload = await verificarAccessToken(resultado.AccessToken);
  } catch {
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify({ detail: "Token recibido inválido" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  const sesion = SesionUsuario(payload);

  if (!sesion.IdUsuario || !sesion.IdRol) {
    limpiarSesion(cookies);
    return new Response(
      JSON.stringify({ detail: "Usuario no habilitado para operar el sistema" }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  guardarSesion(cookies, resultado);

  const rutaDestino = sesion.IsAdmin 
    ? "/administracion/inicio" 
    : (RUTA_POR_ROL[sesion.IdRol] || "/");

  return new Response(
    JSON.stringify({
      ...sesion,
      rutaRedirect: rutaDestino
    }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}
