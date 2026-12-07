import { defineMiddleware } from "astro/middleware";
import { resolverSesion, limpiarSesion } from "./lib/auth-server";
import { usuarioTieneAccesoRuta, USUARIOS_INICIALES, CLAVE_COOKIE_PERMISOS } from "./constants/RolesPermisos";

const PREFIJO_POR_ROL = {
  1: "/operador",
  2: "/encargado",
  3: "/gerencia",
  4: "/contabilidad",
  5: "/logistica",
  6: "/repartidor"
};

const RUTA_POR_ROL = {
  1: "/operador/inicio",
  2: "/encargado/inicio",
  3: "/gerencia/inicio",
  4: "/contabilidad/inicio",
  5: "/logistica/inicio",
  6: "/repartidor/inicio"
};

const RUTAS_PROTEGIDAS = [
  "/operador",
  "/encargado",
  "/gerencia",
  "/contabilidad",
  "/logistica",
  "/repartidor",
  "/scan",
  "/administracion",
  "/contabilidad",
  "/logistica",
  "/rrhh",
  "/administracion",
  "/documentos",
  "/firma",
  "/seguridad",
  "/verificar",
  "/perfil",
];
const RUTAS_SIN_PREFIJO_ROL = ["/scan", "/administracion", "/documentos", "/firma", "/seguridad", "/verificar", "/perfil"];
const RUTAS_SOLO_ADMIN = ["/administracion", "/administracion"];
const RUTAS_PUBLICAS_EXENTAS = [];
const RUTAS_PUBLICAS_AUTH = ["/"];

function escaparHtml(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const CSP_HEADER_ERP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' https: wss: ws: http://127.0.0.1:8000 http://localhost:8000; frame-ancestors 'self'";

function crearRespuesta403(motivo, ruta, idRol, acceptHeader = "") {
  const esJson = acceptHeader.includes("application/json") || ruta.startsWith("/api/");
  if (esJson) {
    return new Response(
      JSON.stringify({
        detail: motivo || "Acceso denegado",
        codigo: "ACCESO_DENEGADO",
        ruta,
        rol: idRol
      }),
      {
        status: 403,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Error-Code": "ACCESO_DENEGADO"
        }
      }
    );
  }

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>403 - Acceso Denegado | Papelera Blanquita</title>
  <style>
    body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background-color: #f8fafc; color: #1e293b; }
    .card { background: white; border: 1px solid #e2e8f0; border-radius: 0.5rem; padding: 2rem; max-width: 28rem; width: 100%; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); }
    h1 { color: #dc2626; font-size: 1.5rem; margin-top: 0; }
    p { margin: 0.5rem 0; font-size: 0.875rem; color: #475569; }
    .motivo { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 0.75rem; border-radius: 0.375rem; font-weight: 500; margin: 1rem 0; }
    a { display: inline-block; margin-top: 1rem; color: #0284c7; text-decoration: none; font-weight: 500; font-size: 0.875rem; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="card">
    <h1>403 - Acceso Denegado</h1>
    <div class="motivo">${escaparHtml(motivo || "No tienes permisos para acceder a esta ruta.")}</div>
    <p><strong>Ruta solicitada:</strong> ${escaparHtml(ruta)}</p>
    <p><strong>Tu rol:</strong> ${escaparHtml(idRol || "Desconocido")}</p>
    <a href="/">Volver al Inicio</a>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: 403,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Error-Code": "ACCESO_DENEGADO",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    }
  });
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  const acceptHeader = context.request.headers.get("accept") || "";

  // Compatibilidad con URLs heredadas basadas en rol (/supervisor/*, /contador/*, /admin/*, /gerente/*)
  if (!acceptHeader.includes("application/json")) {
    const search = context.url.search || "";
    if (pathname.startsWith("/supervisor/")) {
      const dest = pathname === "/supervisor/perfil" ? "/perfil" : pathname.replace(/^\/supervisor\//, "/logistica/");
      return context.redirect(dest + search);
    }
    if (pathname === "/supervisor") return context.redirect("/logistica/inicio" + search);
    if (pathname.startsWith("/contador/")) {
      let dest = pathname.replace(/^\/contador\//, "/contabilidad/");
      if (pathname === "/contador/perfil") dest = "/perfil";
      else if (pathname === "/contador/firma/mi-firma") dest = "/firma/mi-firma";
      else if (pathname === "/contador/seguridad/mfa") dest = "/seguridad/mfa";
      return context.redirect(dest + search);
    }
    if (pathname === "/contador") return context.redirect("/contabilidad/inicio" + search);
    if (pathname.startsWith("/admin/")) {
      let dest = pathname.replace(/^\/admin\//, "/administracion/");
      if (pathname.startsWith("/admin/rrhh")) dest = pathname.replace(/^\/admin\/rrhh/, "/rrhh");
      else if (pathname.startsWith("/admin/gerencia")) dest = pathname.replace(/^\/admin\/gerencia/, "/gerencia");
      else if (pathname === "/admin/despachos") dest = "/logistica/despachos";
      else if (pathname === "/admin/aprobaciones") dest = "/contabilidad/aprobaciones";
      return context.redirect(dest + search);
    }
    if (pathname === "/admin") return context.redirect("/administracion/inicio" + search);
    if (pathname.startsWith("/gerente/")) {
      return context.redirect(pathname.replace(/^\/gerente\//, "/gerencia/") + search);
    }
  }

  // Exención explícita de autenticación UNICAMENTE para verificador público /v/{codigo} (A5)
  if (pathname.startsWith("/v/")) {
    return next();
  }

  const esRutaProtegida = RUTAS_PROTEGIDAS.some((prefijo) =>
    pathname.startsWith(prefijo)
  );
  const esRutaPublicaAuth = RUTAS_PUBLICAS_AUTH.includes(pathname);

  if (!esRutaProtegida && !esRutaPublicaAuth) {
    return next();
  }

  const sesion = await resolverSesion(context.cookies);

  if (esRutaPublicaAuth) {
    if (sesion) {
      const rutaDestino = sesion.IsAdmin ? "/administracion/inicio" : (RUTA_POR_ROL[sesion.IdRol] || "/");
      return context.redirect(rutaDestino);
    }
    limpiarSesion(context.cookies);
    return next();
  }

  if (!sesion) {
    limpiarSesion(context.cookies);
    const destino = encodeURIComponent(pathname + context.url.search);
    return context.redirect(`/?redirigir=${destino}`);
  }

  sesion.IdRol = Number(sesion.IdRol);
  sesion.IdUsuario = Number(sesion.IdUsuario);
  const esAdmin = Boolean(sesion.IsAdmin || sesion.IdRol === 3);

  const requiereAdmin = RUTAS_SOLO_ADMIN.some((prefijo) =>
    pathname.startsWith(prefijo)
  );

  if (requiereAdmin && !esAdmin) {
    return crearRespuesta403("Esta sección requiere permisos de Administrador.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Seguridad Territorial y RBAC:
  // La administración de roles y permisos territoriales (/administracion/roles) es EXCLUSIVA para el Gerente General (IdRol = 3).
  // Ningún usuario con IsAdmin = true de otro rol (ej. Líder de Inventario) puede acceder a esta pantalla.
  if ((pathname.startsWith("/administracion/roles") || pathname.startsWith("/administracion/roles")) && sesion.IdRol !== 3) {
    return crearRespuesta403("La administración de roles es exclusiva de la Gerencia General.", pathname, sesion.IdRol, acceptHeader);
  }

  // Permisos de firma: exclusivo para Gerente (Rol 3) o Administrador
  if (pathname.startsWith("/administracion/permisos-firma") && sesion.IdRol !== 3 && !esAdmin) {
    return crearRespuesta403("La gestión de permisos de firma es exclusiva de Gerencia o Administrador.", pathname, sesion.IdRol, acceptHeader);
  }

  // Bandeja de documentos: accesible para roles que firman en web (2, 3, 4, 5) o Admin
  if (pathname.startsWith("/documentos") && ![2, 3, 4, 5].includes(sesion.IdRol) && !esAdmin) {
    return crearRespuesta403("No tienes un rol habilitado para la bandeja de documentos firmables.", pathname, sesion.IdRol, acceptHeader);
  }

  // Hidratar permisos dinámicos del usuario EXCLUSIVAMENTE desde servidor (/Usuario/mis-permisos)
  // usando la cookie HttpOnly "token" (nunca confiar en cookies editables por el cliente para RBAC).
  let hidratadoDesdeBd = false;
  const accessToken = context.cookies.get("token")?.value;
  if (accessToken) {
    try {
      const backendUrl = (
        import.meta.env?.BACKEND_INTERNAL_URL ||
        import.meta.env?.BACKEND_URL ||
        import.meta.env?.PUBLIC_API_URL ||
        "http://127.0.0.1:8000"
      ).replace(/\/+$/, "");
      const respPerm = await fetch(`${backendUrl}/Usuario/mis-permisos`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(1500),
      });
      if (respPerm.ok) {
        const permBd = await respPerm.json();
        hidratadoDesdeBd = true;
        if (permBd?.personalizado && permBd?.permisos) {
          sesion.personalizado = true;
          sesion.permisosPersonalizados = permBd.permisos;
        }
      }
    } catch {}
  }
  if (!hidratadoDesdeBd) {
    const matchInicial = USUARIOS_INICIALES.find((u) => u.id === sesion.IdUsuario);
    if (matchInicial?.personalizado && matchInicial?.permisosPersonalizados) {
      sesion.personalizado = true;
      sesion.permisosPersonalizados = matchInicial.permisosPersonalizados;
    }
  }

  const tieneAccesoPersonalizado = (ruta) =>
    Boolean(sesion.personalizado && usuarioTieneAccesoRuta(sesion, ruta));

  // Regla de Servidor para /contabilidad/* (Contador IdRol=4, Admin, o permiso personalizado explícito)
  if (pathname.startsWith("/contabilidad") && sesion.IdRol !== 4 && !esAdmin && !tieneAccesoPersonalizado(pathname)) {
    return crearRespuesta403("El módulo de contabilidad es exclusivo para usuarios con rol Contador o permiso asignado.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Servidor para /logistica/* (Supervisor IdRol=5, Admin, o permiso personalizado explícito)
  if (pathname.startsWith("/logistica") && sesion.IdRol !== 5 && !esAdmin && !tieneAccesoPersonalizado(pathname)) {
    return crearRespuesta403("El módulo de logística es exclusivo para usuarios con rol Supervisor o permiso asignado.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Servidor para /encargado/* (Encargado IdRol=2, Admin, o permiso personalizado explícito)
  if (pathname.startsWith("/encargado") && sesion.IdRol !== 2 && !esAdmin && !tieneAccesoPersonalizado(pathname)) {
    return crearRespuesta403("El módulo de producción es exclusivo para usuarios con rol Encargado o permiso asignado.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Servidor para /operador/* (Operador IdRol=1, Admin, o permiso personalizado explícito)
  if (pathname.startsWith("/operador") && sesion.IdRol !== 1 && !esAdmin && !tieneAccesoPersonalizado(pathname)) {
    return crearRespuesta403("El módulo de operaciones es exclusivo para usuarios con rol Operador o permiso asignado.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Servidor para /repartidor/* (Exclusivo Repartidor IdRol=6 o Administrador)
  if (pathname.startsWith("/repartidor") && sesion.IdRol !== 6 && !esAdmin) {
    return crearRespuesta403("El módulo de reparto es exclusivo para usuarios con rol Repartidor.", pathname, sesion.IdRol, acceptHeader);
  }

  // Regla de Servidor para /gerente/* (Exclusivo Gerente IdRol=3 o Administrador)
  if (pathname.startsWith("/gerencia") && sesion.IdRol !== 3 && !esAdmin && !tieneAccesoPersonalizado(pathname)) {
    return crearRespuesta403("El módulo gerencial es exclusivo para usuarios con rol Gerente General.", pathname, sesion.IdRol, acceptHeader);
  }

  const omitePrefijoRol = RUTAS_SIN_PREFIJO_ROL.some((prefijo) =>
    pathname.startsWith(prefijo)
  );

  // Verificación RBAC granular y dinámica
  if (!omitePrefijoRol && !esAdmin) {
    const tieneAcceso = usuarioTieneAccesoRuta(sesion, pathname);
    if (!tieneAcceso) {
      return crearRespuesta403("No tienes permisos suficientes asignados para acceder a esta ruta.", pathname, sesion.IdRol, acceptHeader);
    }
  }

  context.locals.usuario = sesion;
  context.locals.rutaActual = pathname;

  const response = await next();
  if (!response.headers.has("X-Content-Type-Options")) {
    response.headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!response.headers.has("X-Frame-Options")) {
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
  }
  if (!response.headers.has("Referrer-Policy")) {
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!response.headers.has("Content-Security-Policy") && !pathname.startsWith("/api/")) {
    response.headers.set("Content-Security-Policy", CSP_HEADER_ERP);
  }
  return response;
});
