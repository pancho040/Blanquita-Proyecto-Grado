import { defineMiddleware } from "astro/middleware";
import { resolverSesion, limpiarSesion } from "./lib/auth-server";
import { usuarioTieneAccesoRuta, USUARIOS_INICIALES, CLAVE_COOKIE_PERMISOS } from "./constants/RolesPermisos";

const PREFIJO_POR_ROL = {
  1: "/operador",
  2: "/encargado",
  3: "/gerente",
  4: "/contador",
  5: "/supervisor",
  6: "/repartidor"
};

const RUTA_POR_ROL = {
  1: "/operador/inicio",
  2: "/encargado/inicio",
  3: "/gerente/inicio",
  4: "/contador/inicio",
  5: "/supervisor/inicio",
  6: "/repartidor/inicio"
};

const RUTAS_PROTEGIDAS = [
  "/operador",
  "/encargado",
  "/gerente",
  "/contador",
  "/supervisor",
  "/repartidor",
  "/scan",
  "/admin",
  "/contabilidad",
  "/logistica",
  "/rrhh",
  "/administracion",
  "/documentos",
  "/firma",
  "/seguridad",
  "/verificar",
];
const RUTAS_SIN_PREFIJO_ROL = ["/scan", "/admin", "/documentos", "/firma", "/seguridad", "/verificar"];
const RUTAS_SOLO_ADMIN = ["/admin", "/administracion"];
const RUTAS_PUBLICAS_EXENTAS = [];
const RUTAS_PUBLICAS_AUTH = ["/"];

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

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
      const rutaDestino = sesion.IsAdmin ? "/admin/inicio" : (RUTA_POR_ROL[sesion.IdRol] || "/");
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

  const requiereAdmin = RUTAS_SOLO_ADMIN.some((prefijo) =>
    pathname.startsWith(prefijo)
  );

  if (requiereAdmin && !sesion.IsAdmin) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Regla de Seguridad Territorial y RBAC:
  // La administración de roles y permisos territoriales (/admin/roles) es EXCLUSIVA para el Gerente General (IdRol = 3).
  // Ningún usuario con IsAdmin = true de otro rol (ej. Líder de Inventario) puede acceder a esta pantalla.
  if ((pathname.startsWith("/admin/roles") || pathname.startsWith("/administracion/roles")) && sesion.IdRol !== 3) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Permisos de firma: exclusivo para Gerente (Rol 3) o Administrador
  if (pathname.startsWith("/admin/permisos-firma") && sesion.IdRol !== 3 && !sesion.IsAdmin) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Bandeja de documentos: accesible para roles que firman en web (2, 3, 4, 5) o Admin
  if (pathname.startsWith("/documentos") && ![2, 3, 4, 5].includes(sesion.IdRol) && !sesion.IsAdmin) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Regla de Servidor para /contador/* (Exclusivo Contador IdRol=4 o Administrador)
  if (pathname.startsWith("/contador") && sesion.IdRol !== 4 && !sesion.IsAdmin) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Regla de Servidor para /supervisor/* (Exclusivo Supervisor IdRol=5 o Administrador)
  if (pathname.startsWith("/supervisor") && sesion.IdRol !== 5 && !sesion.IsAdmin) {
    return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
  }

  // Hidratar permisos dinámicos del usuario desde Cookie o configuración inicial
  const cookiePermisos = context.cookies.get(`${CLAVE_COOKIE_PERMISOS}_${sesion.IdUsuario}`)?.value;
  if (cookiePermisos) {
    try {
      const parsed = JSON.parse(decodeURIComponent(cookiePermisos));
      if (parsed?.personalizado && parsed?.permisos) {
        sesion.personalizado = true;
        sesion.permisosPersonalizados = parsed.permisos;
      }
    } catch {}
  } else {
    // Buscar si el usuario tiene configuración personalizada predefinida
    const matchInicial = USUARIOS_INICIALES.find((u) => u.id === sesion.IdUsuario);
    if (matchInicial?.personalizado && matchInicial?.permisosPersonalizados) {
      sesion.personalizado = true;
      sesion.permisosPersonalizados = matchInicial.permisosPersonalizados;
    }
  }

  const omitePrefijoRol = RUTAS_SIN_PREFIJO_ROL.some((prefijo) =>
    pathname.startsWith(prefijo)
  );

  // Verificación RBAC granular y dinámica
  if (!omitePrefijoRol && !sesion.IsAdmin) {
    const tieneAcceso = usuarioTieneAccesoRuta(sesion, pathname);
    if (!tieneAcceso) {
      return context.redirect(RUTA_POR_ROL[sesion.IdRol] || "/");
    }
  }

  context.locals.usuario = sesion;

  return next();
});
