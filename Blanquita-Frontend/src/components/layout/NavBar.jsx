import React, { useState, useEffect, useMemo } from "react";
import {
  Menu,
  ChevronRight,
  LogOut,
  Clock,
  CircleUserRound,
  Icon,
} from "lucide-react";
import { cerrarSesion } from "@/lib/logout-client";
import { RutasNavBar, RutasReportes, RutasSupervisor, RutasContador, RutasAdmin } from "@/constants/NavBarRoutes";
import { PREFIJO_POR_ROL, Roles } from "@/constants/Values";
import { useBranch } from "@/stores/branchStore";
import ThemeToggle from "@/components/layout/ThemeToggle";
import NotificacionesBell from "@/components/common/NotificacionesBell";
import ToastLiveContainer from "@/components/common/ToastLiveContainer";
import HostModalAprobarCarga from "@/components/Logistica/Reparto/HostModalAprobarCarga";
import PanelErrorBoundary from "@/components/common/PanelErrorBoundary";
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import { cn } from "@/lib/utils";

const CLAVE_ES_ADMIN = "blanquita_es_admin";

function formatearHoraBolivia(fecha = new Date()) {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(fecha);
  const map = Object.fromEntries(partes.map((p) => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute}`;
}

function RelojBolivia() {
  const [hora, setHora] = useState(() => formatearHoraBolivia());
  useEffect(() => {
    setHora(formatearHoraBolivia());
    const id = setInterval(() => setHora(formatearHoraBolivia()), 30000);
    return () => clearInterval(id);
  }, []);
  return (
    <div
      data-testid="reloj-bolivia"
      className="hidden sm:flex items-center gap-1.5 px-2.5 h-8 rounded border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 text-xs font-mono tabular-nums"
      title="Hora oficial Bolivia (America/La_Paz)"
    >
      <Clock size={13} className="shrink-0 text-[#1C96C5] dark:text-[#38BDF8]" />
      <span>{hora}</span>
    </div>
  );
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

// Resuelve la información de Breadcrumb (módulo padre y página actual)
function obtenerBreadcrumb(rutas, basePath, prefijo, pathname) {
  const rutaActual = normalizarRuta(pathname);

  for (const item of rutas) {
    if (item.subrutas) {
      for (const sub of item.subrutas) {
        const subUrl = normalizarRuta(resolverRuta(basePath, prefijo, item.ruta, sub.ruta));
        if (rutaActual === subUrl || (sub.ruta !== "" && rutaActual.startsWith(subUrl + "/"))) {
          return {
            padre: item.titulo,
            padreIcono: item,
            actual: sub.titulo,
            actualIcono: sub,
          };
        }
      }
    } else {
      const itemUrl = normalizarRuta(resolverRuta(basePath, prefijo, item.ruta));
      if (rutaActual === itemUrl) {
        return {
          padre: null,
          padreIcono: null,
          actual: item.titulo,
          actualIcono: item,
        };
      }
    }
  }

  // Fallback si no hay coincidencia exacta
  const segmentos = rutaActual.split("/").filter(Boolean);
  const ultimoSegmento = segmentos[segmentos.length - 1] || "Inicio";
  const capitalizado = ultimoSegmento.charAt(0).toUpperCase() + ultimoSegmento.slice(1).replace(/-/g, " ");

  return {
    padre: segmentos.length > 2 ? "Gestión" : null,
    padreIcono: null,
    actual: capitalizado,
    actualIcono: null,
  };
}

export default function NavBar({
  idRol,
  seccion,
  esAdmin: esAdminProp,
  usuario,
  rutaInicial = "/",
}) {
  // Inicialización idéntica en SSR y en el cliente para prevenir Hydration Mismatch
  const [esAdmin, setEsAdmin] = useState(() => Boolean(esAdminProp));

  // Store único y centralizado de alcance de sucursales
  const {
    sucursalActiva,
    puedeVerTodas,
  } = useBranch(usuario);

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

  const prefijo = esAdmin ? "admin" : PREFIJO_POR_ROL[idRol] || "admin";
  const enReportes = seccion === "reportes";
  const basePath = esAdmin ? "admin" : enReportes ? `${prefijo}/reportes` : prefijo;

  const rutas = useMemo(() => {
    if (esAdmin) return RutasAdmin;
    if (enReportes) return RutasReportes;
    if (idRol === Roles.Supervisor) return RutasSupervisor;
    if (idRol === Roles.Contador) return RutasContador;
    return RutasNavBar.filter((item) => !item.isLider || idRol === Roles.Encargado);
  }, [esAdmin, enReportes, idRol]);

  // Ruta actual reactiva que inicia con la ruta del servidor (evita mismatch en breadcrumb)
  const [rutaActual, setRutaActual] = useState(rutaInicial);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.pathname !== rutaActual) {
      setRutaActual(window.location.pathname);
    }

    const handleLocationChange = () => {
      if (typeof window !== "undefined") {
        setRutaActual(window.location.pathname);
      }
    };
    window.addEventListener("popstate", handleLocationChange);
    document.addEventListener("astro:page-load", handleLocationChange);
    document.addEventListener("astro:after-swap", handleLocationChange);
    return () => {
      window.removeEventListener("popstate", handleLocationChange);
      document.removeEventListener("astro:page-load", handleLocationChange);
      document.removeEventListener("astro:after-swap", handleLocationChange);
    };
  }, []);

  const breadcrumb = useMemo(() => {
    return obtenerBreadcrumb(rutas, basePath, prefijo, rutaActual);
  }, [rutas, basePath, prefijo, rutaActual]);

  const [menuMovilAbierto, setMenuMovilAbierto] = useState(false);

  return (
    <header
      className="w-full h-16 bg-slate-100 dark:bg-[#131E32] text-slate-900 dark:text-slate-100 border-t-2 border-t-[#1C96C5] border-b border-slate-300 dark:border-slate-700 shadow-xs transition-colors duration-150 select-none shrink-0"
    >
      <div className="h-full px-4 sm:px-6 md:px-8 flex items-center justify-between gap-4">

        {/* LADO IZQUIERDO: Botón Móvil + Breadcrumbs / Título de Sección */}
        <div className="flex items-center gap-3 min-w-0">

          {/* Botón Drawer Móvil (< md) */}
          <Sheet open={menuMovilAbierto} onOpenChange={setMenuMovilAbierto}>
            <SheetTrigger
              aria-label="Abrir menú de navegación"
              className="md:hidden flex h-10 w-10 items-center justify-center rounded border border-slate-300/90 dark:border-slate-700 bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#1C96C5] dark:hover:text-[#38BDF8] transition-colors duration-150 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5]"
            >
              <Menu size={20} />
            </SheetTrigger>

            <SheetContent
              side="left"
              className="w-72 p-0 bg-slate-100 dark:bg-[#131E32] text-slate-900 dark:text-slate-100 border-r border-slate-300 dark:border-slate-700 border-t-2 border-t-[#1C96C5] shadow-md z-[100]"
            >
              <SheetHeader className="p-4 border-b border-slate-300/80 dark:border-slate-700/80 flex flex-row items-center justify-between">
                <SheetTitle className="sr-only">Menú de Navegación</SheetTitle>
                <div className="flex items-center gap-2">
                  <img
                    src="/LogoBlanquita.webp"
                    alt="Papel Blanquita"
                    className="h-8 w-auto"
                  />
                </div>
              </SheetHeader>

              {/* Lista móvil de rutas */}
              <div className="flex flex-col h-[calc(100%-72px)] justify-between p-3 overflow-y-auto">
                <Accordion type="multiple" className="w-full flex flex-col gap-1">
                  {rutas.map((item, idx) => {
                    if (!item) return null;
                    if (!item.subrutas) {
                      const rutaFinal = resolverRuta(basePath, prefijo, item.ruta);
                      const activo = normalizarRuta(rutaActual) === normalizarRuta(rutaFinal);
                      return (
                        <a
                          key={`nav-simple-${item.titulo || ""}-${item.ruta || idx}`}
                          href={rutaFinal}
                          onClick={() => setMenuMovilAbierto(false)}
                          className={cn(
                            "flex items-center gap-3 rounded px-3 py-2.5 text-sm font-medium transition-colors duration-150",
                            activo
                              ? "bg-[#1C96C5] text-white font-semibold"
                              : "text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                          )}
                        >
                          <IconoItem item={item} size={18} />
                          <span className="truncate">{item.titulo}</span>
                        </a>
                      );
                    }

                    const rutaSubActiva = item.subrutas.some((sub) => {
                      const subUrl = normalizarRuta(resolverRuta(basePath, prefijo, item.ruta, sub.ruta));
                      const actual = normalizarRuta(rutaActual);
                      return actual === subUrl || (sub.ruta !== "" && actual.startsWith(subUrl + "/"));
                    });

                    return (
                      <AccordionItem key={`nav-acc-${item.titulo || ""}-${item.ruta || idx}`} value={item.ruta || String(idx)} className="border-none">
                        <AccordionTrigger
                          className={cn(
                            "rounded px-3 py-2.5 text-sm font-medium hover:no-underline transition-colors duration-150",
                            rutaSubActiva
                              ? "bg-[#1C96C5]/15 dark:bg-[#1C96C5]/20 text-[#0F6B8C] dark:text-[#38BDF8] font-semibold"
                              : "text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800"
                          )}
                        >
                          <span className="flex items-center gap-3 truncate">
                            <IconoItem item={item} size={18} />
                            <span className="truncate">{item.titulo}</span>
                          </span>
                        </AccordionTrigger>
                        <AccordionContent className="pb-1 pt-1">
                          <ul className="ml-4 flex flex-col gap-1 border-l border-slate-300 dark:border-slate-700 pl-3">
                            {item.subrutas.map((sub) => {
                              const subUrl = resolverRuta(basePath, prefijo, item.ruta, sub.ruta);
                              const esSubActivo = normalizarRuta(rutaActual) === normalizarRuta(subUrl);
                              return (
                                <li key={sub.ruta}>
                                  <a
                                    href={subUrl}
                                    onClick={() => setMenuMovilAbierto(false)}
                                    className={cn(
                                      "flex items-center gap-2.5 rounded px-2.5 py-2 text-xs font-medium transition-colors duration-150",
                                      esSubActivo
                                        ? "bg-[#1C96C5] text-white font-semibold"
                                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                                    )}
                                  >
                                    <IconoItem item={sub} size={15} />
                                    <span className="truncate">{sub.titulo}</span>
                                  </a>
                                </li>
                              );
                            })}
                          </ul>
                        </AccordionContent>
                      </AccordionItem>
                    );
                  })}
                </Accordion>

                <div className="pt-3 border-t border-slate-300/80 dark:border-slate-700/80 flex flex-col gap-1.5">
                  <a
                    href="/perfil"
                    onClick={() => setMenuMovilAbierto(false)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded px-3 py-2 text-sm font-medium transition-colors duration-150",
                      normalizarRuta(rutaActual) === "/perfil"
                        ? "bg-[#1C96C5] text-white font-semibold"
                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-800"
                    )}
                  >
                    <CircleUserRound size={18} className="shrink-0" />
                    <span className="truncate">Mi perfil</span>
                  </a>
                  <button
                    type="button"
                    onClick={cerrarSesion}
                    className="flex w-full items-center gap-3 rounded px-3 py-2 text-sm font-medium text-white bg-red-700 hover:bg-red-800 transition-colors duration-150 cursor-pointer"
                  >
                    <LogOut size={18} />
                    Cerrar sesión
                  </button>
                </div>
              </div>
            </SheetContent>
          </Sheet>

          {/* Breadcrumb / Título de barra superior (usa <span> para preservar PageHeader como único <h1>) */}
          <nav aria-label="Ruta de navegación" className="flex items-center gap-1.5 sm:gap-2 min-w-0 text-sm">
            {breadcrumb.padre && (
              <>
                <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 font-medium text-xs sm:text-sm truncate">
                  {breadcrumb.padreIcono && (
                    <span className="text-slate-500 dark:text-slate-400">
                      <IconoItem item={breadcrumb.padreIcono} size={15} />
                    </span>
                  )}
                  <span>{breadcrumb.padre}</span>
                </span>
                <ChevronRight size={14} className="hidden sm:inline-block text-slate-400 dark:text-slate-500 shrink-0" />
              </>
            )}
            <div className="flex items-center gap-2 min-w-0">
              {breadcrumb.actualIcono && (
                <span className="flex h-7 w-7 items-center justify-center rounded bg-[#1C96C5]/10 dark:bg-[#1C96C5]/20 border border-[#1C96C5]/25 dark:border-[#1C96C5]/35 text-[#1C96C5] dark:text-[#38BDF8] shrink-0">
                  <IconoItem item={breadcrumb.actualIcono} size={15} />
                </span>
              )}
              <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight truncate">
                {breadcrumb.actual}
              </span>
            </div>
          </nav>
        </div>

        {/* LADO DERECHO: Reloj Bolivia + Notificaciones + Tema */}
        <div className="flex items-center gap-2 shrink-0">
          <RelojBolivia />

          {/* Campana de Notificaciones en Tiempo Real protegida con Error Boundary */}
          <PanelErrorBoundary titulo="Notificaciones" fallback={null}>
            <NotificacionesBell
              idRol={idRol}
              esAdmin={esAdmin}
              basePath={basePath}
              sucursalActiva={sucursalActiva}
              puedeVerTodas={puedeVerTodas}
            />
          </PanelErrorBoundary>

          {/* Selector de Tema Claro / Oscuro */}
          <ThemeToggle />

        </div>
      </div>

      {/* Contenedor Global de Toasts en Tiempo Real protegido */}
      <PanelErrorBoundary titulo="Notificaciones Emergentes" fallback={null}>
        <ToastLiveContainer basePath={basePath} esAdmin={esAdmin} />
      </PanelErrorBoundary>
      {/* Host Global de Modal de Aprobación de Carga */}
      <PanelErrorBoundary titulo="Aprobación de Carga" fallback={null}>
        <HostModalAprobarCarga />
      </PanelErrorBoundary>
    </header>
  );
}
