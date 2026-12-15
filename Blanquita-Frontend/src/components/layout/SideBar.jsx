import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Icon, ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, CircleUserRound, Wallet, Truck, Factory, Fingerprint } from "lucide-react";
import { cn } from "@/lib/utils";
import { RutasNavBar, RutasReportes, RutasSupervisor, RutasContador, RutasAdmin, OCULTAR_MODULO_PLANTA } from "@/constants/NavBarRoutes";
import { esUsuarioGeneral } from "@/lib/sucursalContext";
import { PREFIJO_POR_ROL, Roles } from "@/constants/Values";
import { usuarioTieneAccesoRuta, obtenerPermisosEfectivosUsuario, obtenerUsuarioConPermisosGuardados } from "@/constants/RolesPermisos";
import { cerrarSesion } from "@/lib/logout-client";
import { fetchConCache, prefetchConCache } from "@/lib/api-cache";

const ANCHO_EXPANDIDO = "17rem";
const ANCHO_COLAPSADO = "4.5rem";
const CLAVE_ESTADO = "blanquita_sidebar_abierto";
const CLAVE_ESTADO_LEGADO = "sidebar-abierto";
const CLAVE_ES_ADMIN = "blanquita_es_admin";
const CLAVE_SCROLL_SIDEBAR = "blanquita_sidebar_scroll_top";
const CLAVE_GRUPOS_ABIERTOS = "blanquita_sidebar_grupos_abiertos";

function setCookie(nombre, valor, dias = 365) {
  try {
    const d = new Date();
    d.setTime(d.getTime() + dias * 24 * 60 * 60 * 1000);
    document.cookie = `${nombre}=${encodeURIComponent(valor)};expires=${d.toUTCString()};path=/;SameSite=Lax`;
  } catch {}
}

function getCookie(nombre) {
  try {
    const match = document.cookie.match(new RegExp("(^| )" + nombre + "=([^;]+)"));
    if (match) return decodeURIComponent(match[2]);
  } catch {}
  return null;
}

function obtenerGruposAbiertos() {
  try {
    const raw = window.sessionStorage.getItem(CLAVE_GRUPOS_ABIERTOS);
    if (raw) return JSON.parse(raw);
    const cookieRaw = getCookie("blanquita_sidebar_grupos");
    if (cookieRaw) return JSON.parse(cookieRaw);
    return {};
  } catch {
    return {};
  }
}

function guardarGrupoAbierto(clave, estado) {
  try {
    const actuales = obtenerGruposAbiertos();
    actuales[clave] = estado;
    const str = JSON.stringify(actuales);
    window.sessionStorage.setItem(CLAVE_GRUPOS_ABIERTOS, str);
    setCookie("blanquita_sidebar_grupos", str);
  } catch {}
}

function guardarScrollSidebar() {
  try {
    const nav = document.querySelector("nav[data-sidebar-nav]");
    if (nav) {
      window.sessionStorage.setItem(CLAVE_SCROLL_SIDEBAR, String(nav.scrollTop));
    }
  } catch {}
}

function normalizarRuta(p) {
  if (!p) return "/";
  return p.split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
}

function IconoItem({ item, size = 18 }) {
  if (!item || !item.icono) return null;
  if (item.esIconoLab || Array.isArray(item.icono)) {
    return <span className="inline-flex"><Icon iconNode={item.icono} size={size} /></span>;
  }
  const IconoComp = item.icono;
  return <IconoComp size={size} />;
}

// Resolver URL de manera unificada
function resolverRuta(basePath, prefijo, rutaItem, rutaSub = null) {
  if (rutaSub && rutaSub.startsWith("/")) {
    return rutaSub.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
  }
  if (rutaItem && rutaItem.startsWith("/") && rutaSub === null) {
    return rutaItem.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
  }

  const limpioItem = (rutaItem || "").replace(/^\/+/, "");
  const prefijosConocidos = [
    "admin",
    "administracion",
    "supervisor",
    "logistica",
    "contador",
    "contabilidad",
    "rrhh",
    "encargado",
    "operador",
    "gerencia",
    "documentos",
    "firma",
    "seguridad",
  ];
  const tienePrefijo = prefijosConocidos.some((p) => limpioItem.startsWith(p));

  let base = limpioItem;
  if (!tienePrefijo) {
    base = limpioItem === "" ? `${prefijo}/inicio` : `${basePath}/${limpioItem}`;
  }

  if (rutaSub !== null) {
    const limpioSub = (rutaSub || "").replace(/^\/+/, "");
    return `/${base}/${limpioSub}`.replace(/\/+/g, "/").replace(/\/$/, "");
  }
  return `/${base}`.replace(/\/+/g, "/").replace(/\/$/, "");
}

const obtenerHoyIso = () => new Date().toISOString().split("T")[0];

const MAPA_PRECARGA = {
  "/gerencia": () => [{ url: "/api/gerencia/dashboard-ejecutivo?dias=7", ttl: 60000 }],
  "/gerencia/inicio": () => [{ url: "/api/gerencia/dashboard-ejecutivo?dias=7", ttl: 60000 }],
  "/administracion": () => [{ url: "/api/gerencia/admin-resumen", ttl: 45000 }],
  "/administracion/inicio": () => [{ url: "/api/gerencia/admin-resumen", ttl: 45000 }],
  "/rrhh": () => [{ url: `/api/rrhh/inicio-resumen?fecha=${obtenerHoyIso()}`, ttl: 60000 }],
  "/rrhh/inicio": () => [{ url: `/api/rrhh/inicio-resumen?fecha=${obtenerHoyIso()}`, ttl: 60000 }],
  "/rrhh/empleados": ["/api/rrhh/empleados"],
  "/rrhh/planillas": ["/api/rrhh/periodos"],
  "/rrhh/asistencia": ["/api/rrhh/empleados"],
  "/rrhh/turnos": ["/api/rrhh/turnos"],
  "/contabilidad/inicio": () => [
    { url: "/api/tesoreria/inicio-resumen?id_caja=1&limit_movs=7", ttl: 45000 },
  ],
  "/contabilidad/caja": ["/api/tesoreria/categorias-caja"],
  "/contabilidad/bancos": ["/api/tesoreria/bancos?solo_activas=true"],
  "/contabilidad/cuentas-cobrar": ["/api/cxc/cartera-resumen"],
  "/contabilidad/inventario-precios": ["/api/logistica/repartidores", "/api/logistica/precios?id_sucursal=1"],
  "/contabilidad/cierre-ruta": ["/api/logistica/repartidores"],
  "/contabilidad/precios": ["/api/logistica/precios?id_sucursal=1"],
  "/contabilidad/inventario-camion": ["/api/logistica/repartidores"],
  "/contabilidad/inventario-comercial": ["/api/logistica/inventario/sucursal/1"],
  "/contabilidad/cuentas-pagar": ["/api/cxp/kpis-resumen"],
  "/contabilidad/contabilidad-general": ["/api/contabilidad-general/gestiones", "/api/contabilidad-general/plan-cuentas"],
  "/logistica/inicio": () => [
    { url: `/api/logistica/inicio-resumen?fecha=${obtenerHoyIso()}`, ttl: 30000 },
  ],
  "/logistica/despachos": ["/api/logistica/repartidores"],
  "/logistica/inventario-precios": ["/api/logistica/inventario/sucursal/1"],
  "/logistica/rutas": ["/api/logistica/rutas", "/api/logistica/zonas"],
  "/logistica/clientes": ["/api/logistica/clientes/simple"],
};

let _timerPrecarga = null;
function precargarDatosRuta(ruta, rutaActual = "") {
  if (typeof window === "undefined" || !ruta) return;
  const normalizada = normalizarRuta(ruta);
  if (rutaActual && normalizada === normalizarRuta(rutaActual)) return;
  if (_timerPrecarga) clearTimeout(_timerPrecarga);
  const entrada = MAPA_PRECARGA[normalizada];
  const items = typeof entrada === "function" ? entrada() : entrada;
  if (Array.isArray(items)) {
    items.forEach((item) => {
      const ep = typeof item === "string" ? item : item?.url;
      const ttl = typeof item === "string" ? 45000 : item?.ttl || 45000;
      if (ep) {
        prefetchConCache(ep, ttl).catch(() => {});
      }
    });
  }
}

const EntradaSimple = React.memo(function EntradaSimple({ item, basePath, prefijo, colapsado, rutaActual, pendientesFirma = 0 }) {
  const rutaFinal = resolverRuta(basePath, prefijo, item.ruta);
  const activo = normalizarRuta(rutaActual) === normalizarRuta(rutaFinal);
  const mostrarBadge = item.titulo === "Reportes" && pendientesFirma > 0;

  return (
    <li>
      <a
        href={rutaFinal}
        data-astro-prefetch="tap"
        onMouseDown={() => precargarDatosRuta(rutaFinal, rutaActual)}
        title={item.titulo}
        onClick={guardarScrollSidebar}
        className={cn(
          "flex items-center rounded font-medium select-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]",
          activo
            ? "bg-[#1C96C5] text-white font-semibold"
            : "bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white",
          colapsado
            ? "h-10 w-10 mx-auto justify-center p-0"
            : "h-9 px-3 gap-3 text-sm w-full justify-start"
        )}
      >
        <div
          className={cn(
            "shrink-0 flex items-center justify-center",
            activo ? "text-white" : "text-slate-500 dark:text-slate-400"
          )}
        >
          <IconoItem item={item} size={colapsado ? 20 : 18} />
        </div>
        {!colapsado && (
          <span className="truncate whitespace-nowrap flex-1">{item.titulo}</span>
        )}
        {!colapsado && mostrarBadge && (
          <span
            data-testid="sidebar-reportes-badge"
            className="ml-auto px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-400 text-slate-950"
          >
            {pendientesFirma}
          </span>
        )}
      </a>
    </li>
  );
});

const GrupoColapsable = React.memo(function GrupoColapsable({
  item,
  basePath,
  prefijo,
  colapsado,
  rutaActual,
  alExpandirSidebar,
  gruposIniciales = {},
}) {
  // Comprueba si este grupo contiene la ruta actualmente activa
  const estaActivoElGrupo = useMemo(() => {
    if (!item || !Array.isArray(item.subrutas)) return false;
    const actual = normalizarRuta(rutaActual);
    return item.subrutas.some((sub) => {
      if (!sub) return false;
      const subUrl = normalizarRuta(resolverRuta(basePath, prefijo, item.ruta, sub.ruta));
      return actual === subUrl || (Boolean(sub.ruta) && actual.startsWith(subUrl + "/"));
    });
  }, [item, basePath, prefijo, rutaActual]);

  const [desplegado, setDesplegado] = useState(() => {
    if (estaActivoElGrupo) return true;
    if (gruposIniciales && gruposIniciales[item.ruta] !== undefined) {
      return Boolean(gruposIniciales[item.ruta]);
    }
    if (typeof window !== "undefined") {
      const guardados = obtenerGruposAbiertos();
      if (guardados[item.ruta] !== undefined) {
        return Boolean(guardados[item.ruta]);
      }
    }
    return false;
  });

  // Al navegar, si la nueva ruta pertenece a este grupo, abrirlo automáticamente
  useEffect(() => {
    if (estaActivoElGrupo) {
      setDesplegado(true);
      guardarGrupoAbierto(item.ruta, true);
    }
  }, [estaActivoElGrupo, item.ruta]);

  const handleToggle = () => {
    if (colapsado) {
      alExpandirSidebar();
      setDesplegado(true);
      guardarGrupoAbierto(item.ruta, true);
    } else {
      setDesplegado((v) => {
        const sig = !v;
        guardarGrupoAbierto(item.ruta, sig);
        return sig;
      });
    }
  };

  return (
    <li className="flex flex-col">
      <button
        type="button"
        onClick={handleToggle}
        title={item.titulo}
        aria-expanded={desplegado && !colapsado}
        className={cn(
          "flex items-center rounded font-medium select-none w-full transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]",
          estaActivoElGrupo
            ? "bg-[#1C96C5]/15 dark:bg-[#1C96C5]/20 text-[#0F6B8C] dark:text-[#38BDF8] font-semibold border border-[#1C96C5]/30 dark:border-[#1C96C5]/35"
            : desplegado && !colapsado
            ? "bg-slate-200/70 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100"
            : "bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white",
          colapsado
            ? "h-10 w-10 mx-auto justify-center p-0"
            : "h-9 px-3 gap-3 text-sm justify-start"
        )}
      >
        <div
          className={cn(
            "shrink-0 flex items-center justify-center",
            estaActivoElGrupo
              ? "text-[#1C96C5] dark:text-[#38BDF8]"
              : "text-slate-500 dark:text-slate-400"
          )}
        >
          <IconoItem item={item} size={colapsado ? 20 : 18} />
        </div>
        {!colapsado && (
          <>
            <span className="flex-1 text-left truncate whitespace-nowrap">{item.titulo}</span>
            <ChevronDown
              size={15}
              className={cn(
                "shrink-0 transition-transform duration-150 text-slate-400 dark:text-slate-500",
                desplegado && "rotate-180"
              )}
            />
          </>
        )}
      </button>

      {!colapsado && desplegado && (
        <ul className="mt-1 ml-4 pl-2.5 border-l border-slate-300 dark:border-slate-700 flex flex-col gap-0.5 py-0.5">
          {item.subrutas.map((sub, sIdx) => {
            if (!sub) return null;
            const subUrl = normalizarRuta(resolverRuta(basePath, prefijo, item.ruta, sub.ruta));
            const actual = normalizarRuta(rutaActual);
            const esSubActivo = actual === subUrl || (Boolean(sub.ruta) && actual.startsWith(subUrl + "/"));

            return (
              <li key={`sub-${sub.titulo || ""}-${sub.ruta || sIdx}`}>
                <a
                  href={subUrl}
                  data-astro-prefetch="tap"
                  onMouseDown={() => precargarDatosRuta(subUrl, rutaActual)}
                  title={sub.titulo}
                  onClick={guardarScrollSidebar}
                  className={cn(
                    "flex items-center gap-2.5 rounded px-2.5 py-1.5 text-xs font-medium select-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]",
                    esSubActivo
                      ? "bg-[#1C96C5] text-white font-semibold"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  <span className={cn("shrink-0", esSubActivo ? "text-white" : "text-slate-400 dark:text-slate-500")}>
                    <IconoItem item={sub} size={15} />
                  </span>
                  <span className="truncate">{sub.titulo}</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
});

export default function SideBar({
  usuario: usuarioProp = null,
  idRol,
  seccion,
  esAdmin: esAdminProp,
  rutaInicial = "",
  gruposIniciales = {},
  abiertoInicial = true,
}) {
  // Inicialización idéntica en SSR y en el cliente para prevenir Hydration Mismatch
  const [esAdmin, setEsAdmin] = useState(() => Boolean(esAdminProp));

  useEffect(() => {
    if (esAdminProp !== undefined) {
      const boolVal = Boolean(esAdminProp);
      setEsAdmin(boolVal);
      try {
        if (boolVal) {
          window.localStorage.setItem(CLAVE_ES_ADMIN, "true");
        } else {
          window.localStorage.removeItem(CLAVE_ES_ADMIN);
        }
      } catch {
        /* noop */
      }
    } else if (typeof window !== "undefined") {
      const guardado = window.localStorage.getItem(CLAVE_ES_ADMIN) === "true";
      setEsAdmin(guardado);
    }
  }, [esAdminProp]);

  // Usuario con permisos activos (hidratados de localStorage si fueron editados en vivo)
  const usuarioActivo = useMemo(() => {
    const base = usuarioProp || { IdRol: idRol, IsAdmin: esAdmin };
    return obtenerUsuarioConPermisosGuardados(base) || base;
  }, [usuarioProp, idRol, esAdmin]);

  const prefijo = esAdmin ? "administracion" : PREFIJO_POR_ROL[idRol] || "administracion";
  const enReportes = seccion === "reportes";
  const basePath = esAdmin ? "administracion" : enReportes ? `${prefijo}/reportes` : prefijo;

  const rutas = useMemo(() => {
    if (esAdmin) {
      if (idRol !== Roles.GerenteGeneral) {
        return RutasAdmin.filter((item) => item.ruta !== "gerencia/inicio").map((item) => {
          if (item.subrutas && (item.ruta === "administracion" || item.ruta === "admin")) {
            const subrutasFiltradas = item.subrutas.filter((sub) => sub.ruta !== "roles");
            return { ...item, subrutas: subrutasFiltradas };
          }
          return item;
        });
      }
      return RutasAdmin;
    }
    if (enReportes) return RutasReportes;

    // Construcción RBAC granular dinámica multi-módulo para usuarios regulares o híbridos
    const permisosEfectivos = obtenerPermisosEfectivosUsuario(usuarioActivo);
    const esMulti = esUsuarioGeneral(usuarioActivo) || usuarioActivo?.IsAdmin;

    const inicioItem =
      (idRol === Roles.Supervisor
        ? RutasSupervisor
        : idRol === Roles.Contador
          ? RutasContador
          : RutasNavBar
      ).find((r) => r.ruta === "inicio" || r.ruta === "") || {
        titulo: "Inicio",
        icono: idRol === Roles.Supervisor ? Truck : idRol === Roles.Contador ? Wallet : Factory,
        ruta: "inicio",
      };

    const subrutasLog = RutasSupervisor.filter((item) => {
      if (item.ruta === "inicio" || item.ruta === "perfil") return false;
      return usuarioTieneAccesoRuta(usuarioActivo, "/logistica/" + item.ruta);
    });

    const subrutasConta = RutasContador.filter((item) => {
      if (item.ruta === "inicio" || item.ruta === "perfil") return false;
      if (!esMulti && (item.ruta === "bancos" || item.ruta === "cuentas-pagar")) {
        return false;
      }
      return usuarioTieneAccesoRuta(usuarioActivo, "/contabilidad/" + item.ruta);
    });

    const grupoRrhhAdmin = RutasAdmin.find((r) => r.ruta === "rrhh");
    const subrutasRrhh = (grupoRrhhAdmin?.subrutas || []).filter((sub) =>
      usuarioTieneAccesoRuta(usuarioActivo, "/rrhh/" + sub.ruta)
    );

    const subrutasPlanta = [];
    RutasNavBar.forEach((item) => {
      if (item.ruta === "" || item.ruta === "inicio" || item.ruta === "perfil") return;
      if (item.isLider && idRol !== Roles.Encargado && !permisosEfectivos?.produccion?.accesoTotal) {
        return;
      }
      if (Array.isArray(item.subrutas) && item.subrutas.length > 0) {
        item.subrutas.forEach((sub) => {
          const rutaComp = `${item.ruta}/${sub.ruta}`;
          if (usuarioTieneAccesoRuta(usuarioActivo, "/encargado/" + rutaComp)) {
            subrutasPlanta.push({
              titulo: `${item.titulo} · ${sub.titulo}`,
              icono: sub.icono || item.icono,
              esIconoLab: !sub.icono && item.esIconoLab,
              ruta: rutaComp,
            });
          }
        });
      } else if (usuarioTieneAccesoRuta(usuarioActivo, "/encargado/" + item.ruta)) {
        subrutasPlanta.push(item);
      }
    });

    const agrupadas = [inicioItem];
    if (subrutasLog.length > 0) {
      agrupadas.push({
        titulo: "Logística",
        icono: Truck,
        ruta: "logistica",
        subrutas: subrutasLog,
      });
    }
    if (subrutasConta.length > 0) {
      agrupadas.push({
        titulo: "Contabilidad",
        icono: Wallet,
        ruta: "contabilidad",
        subrutas: subrutasConta,
      });
    }
    if (subrutasRrhh.length > 0) {
      agrupadas.push({
        titulo: "Recursos Humanos",
        icono: Fingerprint,
        ruta: "rrhh",
        subrutas: subrutasRrhh,
      });
    }
    if (!OCULTAR_MODULO_PLANTA && subrutasPlanta.length > 0 && (idRol === Roles.Encargado || idRol === Roles.Operador || usuarioActivo?.personalizado)) {
      agrupadas.push({
        titulo: "Planta & Producción",
        icono: Factory,
        ruta: "encargado",
        subrutas: subrutasPlanta,
      });
    }

    return agrupadas;
  }, [esAdmin, enReportes, idRol, usuarioActivo]);

  // Estado abierto/cerrado alimentado por prop de SSR o cookie/storage
  const [abierto, setAbierto] = useState(() => Boolean(abiertoInicial));
  // Desactivar animación de ancho al montar o navegar; solo animar cuando el usuario hace clic en el botón
  const [animarAncho, setAnimarAncho] = useState(false);

  // Sincronizar estado abierto guardado tras la hidratación segura en cliente
  useEffect(() => {
    try {
      let guardado = window.localStorage.getItem(CLAVE_ESTADO);
      if (guardado === null) {
        const legado = window.localStorage.getItem(CLAVE_ESTADO_LEGADO);
        if (legado !== null) {
          guardado = legado;
          window.localStorage.setItem(CLAVE_ESTADO, legado);
        }
      }
      if (guardado !== null) {
        const esAbierto = guardado !== "false";
        setAbierto(esAbierto);
        document.documentElement.style.setProperty(
          "--hueco-sidebar",
          esAbierto ? ANCHO_EXPANDIDO : ANCHO_COLAPSADO
        );
      }
    } catch {}
  }, []);

  // Ruta actual reactiva para Astro View Transitions
  const [rutaActual, setRutaActual] = useState(rutaInicial);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.pathname !== rutaActual) {
      setRutaActual(window.location.pathname);
    }

    const actualizarRuta = () => {
      setRutaActual(window.location.pathname);
    };

    window.addEventListener("popstate", actualizarRuta);
    document.addEventListener("astro:page-load", actualizarRuta);
    document.addEventListener("astro:after-swap", actualizarRuta);

    return () => {
      window.removeEventListener("popstate", actualizarRuta);
      document.removeEventListener("astro:page-load", actualizarRuta);
      document.removeEventListener("astro:after-swap", actualizarRuta);
    };
  }, []);

  const alternar = useCallback(() => {
    setAnimarAncho(true);
    setAbierto((v) => {
      const siguiente = !v;
      try {
        window.localStorage.setItem(CLAVE_ESTADO, String(siguiente));
        setCookie(CLAVE_ESTADO, String(siguiente));
      } catch {
        /* noop */
      }
      return siguiente;
    });
  }, []);

  const expandir = useCallback(() => {
    setAnimarAncho(true);
    setAbierto(true);
    try {
      window.localStorage.setItem(CLAVE_ESTADO, "true");
      setCookie(CLAVE_ESTADO, "true");
    } catch {
      /* noop */
    }
  }, []);

  // Sincronizar el margen izquierdo del contenido con el ancho del sidebar
  useEffect(() => {
    const raiz = document.documentElement;
    const anchoActual = abierto ? ANCHO_EXPANDIDO : ANCHO_COLAPSADO;
    raiz.style.setProperty("--hueco-sidebar", anchoActual);
  }, [abierto]);

  const navRef = useRef(null);

  // Restaurar y mantener fija la posición del scroll de la sidebar
  useEffect(() => {
    const restaurar = () => {
      try {
        const guardado = window.sessionStorage.getItem(CLAVE_SCROLL_SIDEBAR);
        if (guardado !== null && navRef.current) {
          navRef.current.scrollTop = parseInt(guardado, 10);
        }
      } catch {}
    };

    restaurar();
    const t1 = setTimeout(restaurar, 25);
    const t2 = setTimeout(restaurar, 120);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [rutaActual, abierto]);

  const anchoSidebar = abierto ? ANCHO_EXPANDIDO : ANCHO_COLAPSADO;
  const [pendientesFirma, setPendientesFirma] = useState(0);

  useEffect(() => {
    let cancelado = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchConCache(
        "/api/documentos-firmables?solo_pendientes_mi_firma=true",
        { signal: controller.signal },
        180000
      )
        .then((r) => (r.ok ? r.json() : []))
        .then((d) => {
          if (cancelado) return;
          const lista = Array.isArray(d) ? d : d?.documentos || [];
          setPendientesFirma(lista.length);
        })
        .catch(() => {});
    }, 1200);
    return () => {
      cancelado = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return (
    <aside
      aria-label="Menú lateral"
      className="fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-100 select-none overflow-hidden transition-colors duration-150"
      style={{
        width: anchoSidebar,
        transition: animarAncho ? "width 0.15s cubic-bezier(0.4, 0, 0.2, 1)" : "none",
      }}
    >
      {/* Encabezado: Logo y botón contraer/expandir */}
      <div className="h-16 flex items-center border-b border-slate-200 dark:border-slate-800 shrink-0 overflow-hidden px-3">
        {abierto ? (
          <div className="flex items-center justify-between w-full gap-2">
            <a
              href={`/${basePath}/inicio`}
              className="flex items-center gap-2.5 hover:opacity-90 transition-opacity min-w-0"
            >
              <img
                src="/LogoBlanquita.webp"
                alt="Papelera Blanquita"
                className="h-11 w-auto object-contain"
              />
            </a>
            <button
              type="button"
              onClick={alternar}
              aria-label="Contraer menú lateral"
              title="Contraer menú lateral"
              className="flex h-9 w-9 items-center justify-center rounded border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-[#1C96C5] dark:hover:text-[#38BDF8] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5] shrink-0 cursor-pointer"
            >
              <PanelLeftClose size={18} />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center w-full">
            <button
              type="button"
              onClick={alternar}
              aria-label="Expandir menú lateral"
              title="Expandir menú lateral"
              className="flex h-10 w-10 items-center justify-center rounded border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 hover:bg-[#1C96C5]/10 text-[#1C96C5] dark:text-[#38BDF8] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5] cursor-pointer"
            >
              <PanelLeftOpen size={19} />
            </button>
          </div>
        )}
      </div>

      {/* Lista de navegación con scroll independiente */}
      <nav
        ref={navRef}
        data-sidebar-nav="true"
        onScroll={(e) => {
          try {
            window.sessionStorage.setItem(CLAVE_SCROLL_SIDEBAR, String(e.currentTarget.scrollTop));
          } catch {}
        }}
        className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700"
      >
        <ul className="flex flex-col gap-1">
          {rutas.map((item, idx) =>
            item.subrutas ? (
              <GrupoColapsable
                key={`grupo-${item.titulo || ""}-${item.ruta || idx}`}
                item={item}
                basePath={basePath}
                prefijo={prefijo}
                colapsado={!abierto}
                rutaActual={rutaActual}
                alExpandirSidebar={expandir}
                gruposIniciales={gruposIniciales}
              />
            ) : (
              <EntradaSimple
                key={`simple-${item.titulo || ""}-${item.ruta || idx}`}
                item={item}
                basePath={basePath}
                prefijo={prefijo}
                colapsado={!abierto}
                rutaActual={rutaActual}
                pendientesFirma={pendientesFirma}
              />
            )
          )}
        </ul>
      </nav>

      {/* Pie con enlace al Perfil del usuario (solo nombre, sin rol) + Cerrar Sesión */}
      <div className="border-t border-slate-300/80 dark:border-slate-700/80 p-2.5 shrink-0 flex flex-col gap-1 bg-slate-200/45 dark:bg-[#0F1829]">
        <a
          href="/perfil"
          title="Mi perfil"
          data-testid="sidebar-perfil-link"
          className={cn(
            "flex items-center rounded font-medium transition-colors duration-150 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]",
            normalizarRuta(rutaActual) === "/perfil"
              ? "bg-[#1C96C5] text-white font-semibold"
              : "bg-transparent text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white",
            !abierto
              ? "h-10 w-10 mx-auto justify-center p-0"
              : "h-9 px-3 gap-3 text-sm w-full justify-start"
          )}
        >
          <CircleUserRound
            size={!abierto ? 20 : 18}
            className={cn(
              "shrink-0",
              normalizarRuta(rutaActual) === "/perfil"
                ? "text-white"
                : "text-[#1C96C5] dark:text-[#38BDF8]"
            )}
          />
          {abierto && (
            <span className="truncate">
              {`${usuarioActivo?.PrimerNombre || ""} ${usuarioActivo?.ApellidoPaterno || ""}`.trim() ||
                usuarioActivo?.Nombre ||
                usuarioActivo?.Usuario ||
                "Mi perfil"}
            </span>
          )}
        </a>
        <button
          type="button"
          onClick={cerrarSesion}
          title="Cerrar sesión"
          className={cn(
            "flex items-center rounded font-medium text-slate-700 dark:text-slate-300 transition-colors duration-150 select-none cursor-pointer",
            "hover:bg-red-50 dark:hover:bg-red-950/60 hover:text-red-700 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]",
            !abierto
              ? "h-10 w-10 mx-auto justify-center p-0"
              : "h-9 px-3 gap-3 text-sm w-full justify-start"
          )}
        >
          <LogOut size={!abierto ? 20 : 18} className="shrink-0" />
          {abierto && <span className="truncate">Cerrar sesión</span>}
        </button>
      </div>
    </aside>
  );
}
