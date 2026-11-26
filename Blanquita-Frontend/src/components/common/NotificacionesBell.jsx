import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Bell,
  Truck,
  CheckCircle2,
  DollarSign,
  QrCode,
  AlertTriangle,
  Check,
  CheckCheck,
  ExternalLink,
  Trash2,
  Inbox,
  Radio,
  MapPin,
  Clock,
  User,
  Building2,
  Filter
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useBranch } from "@/stores/branchStore";
import { obtenerPermisosEfectivosUsuario, obtenerUsuarioConPermisosGuardados, usuarioTieneAccesoRuta } from "@/constants/RolesPermisos";
import { resolverRutaAprobacionesContabilidad } from "@/utils/rutasAprobaciones";
import { abrirAprobarCarga } from "@/stores/aprobacionCargaStore";

const STORAGE_KEY = "blanquita_notificaciones_v2";

const NOTIFICACIONES_SEMILLA = [
  {
    id: "semilla-carga-101",
    tipo: "solicitud_carga",
    categoria: "CARGA",
    titulo: "Solicitud de Carga de Camión",
    nombreChofer: "Ruta 101 · Carlos Méndez",
    idSucursal: 1, // Sucre
    detalle: "Solicita validación de stock remanente y carga para iniciar Ruta 101.",
    fecha: "Hace 10 min",
    creadoEn: Date.now() - 10 * 60 * 1000,
    leida: false,
    accionUrl: "/logistica/despachos?sucursal=1&tab=aprobaciones",
    accionTexto: "Ver y Aprobar Carga",
    color: "amber",
  },
  {
    id: "semilla-carga-102",
    tipo: "solicitud_carga",
    categoria: "CARGA",
    titulo: "Solicitud de Carga de Camión",
    nombreChofer: "Ruta 202 · Milton Choque",
    idSucursal: 2, // Potosí
    detalle: "Solicita validación de carga para Ruta 202 - Mercado Uyuni y Feria Popular.",
    fecha: "Hace 15 min",
    creadoEn: Date.now() - 15 * 60 * 1000,
    leida: false,
    accionUrl: "/logistica/despachos?sucursal=2&tab=aprobaciones",
    accionTexto: "Ver y Aprobar Carga",
    color: "amber",
  },
  {
    id: "semilla-cobro-202",
    tipo: "operacion_ruta",
    categoria: "COBROS",
    titulo: "Cobro Registrado en Ruta",
    nombreChofer: "Ruta 202 · Milton Choque",
    idSucursal: 2, // Potosí
    detalle: "Cobro registrado · Ruta 202 · Milton Choque · Bs. 125.00 en efectivo.",
    fecha: "Hace 22 min",
    creadoEn: Date.now() - 22 * 60 * 1000,
    leida: false,
    accionUrl: "/contabilidad/aprobaciones?tab=cobros_ruta&sucursal=2",
    accionTexto: "Ir a Revisar / Aprobar",
    color: "emerald",
  },
  {
    id: "semilla-qr-303",
    tipo: "cobro_qr",
    categoria: "COBROS",
    titulo: "Cobro QR Pendiente de Aprobación",
    nombreChofer: "Ruta 201 · Jaime Villegas",
    idSucursal: 2, // Potosí
    detalle: "Cliente Tienda El Sol Potosí realizó abono QR por Bs. 320.00 (Ref #849201). Pendiente de conciliación.",
    fecha: "Hace 45 min",
    creadoEn: Date.now() - 45 * 60 * 1000,
    leida: false,
    accionUrl: "/contabilidad/aprobaciones?tab=qr&sucursal=2",
    accionTexto: "Revisar Cobro QR",
    color: "blue",
  },
  {
    id: "semilla-alerta-404",
    tipo: "alerta_ruta",
    categoria: "ALERTAS",
    titulo: "Alerta: No-Entrega en Parada",
    nombreChofer: "Ruta 101 · Ramiro Gutiérrez",
    idSucursal: 1, // Sucre
    detalle: "Parada #5 reportada como No Entregada. Motivo: Local cerrado temporalmente.",
    fecha: "Hace 1 hora",
    creadoEn: Date.now() - 60 * 60 * 1000,
    leida: false,
    accionUrl: "/logistica/rutas?vista=vivo&sucursal=1",
    accionTexto: "Ver en Rastreo GPS",
    color: "rose",
  },
];

export default function NotificacionesBell({
  idRol,
  esAdmin = false,
  basePath = "supervisor",
  sucursalActiva: propSucursalActiva = null,
  puedeVerTodas: propPuedeVerTodas = null,
}) {
  const branch = useBranch();
  const puedeVerTodas = propPuedeVerTodas !== null ? Boolean(propPuedeVerTodas) : branch.puedeVerTodas;
  const sucursalActiva = propSucursalActiva !== null ? propSucursalActiva : branch.sucursalActiva;
  const sucursalAsignada = branch.sucursalAsignada;
  const sucursalesPermitidas = branch.sucursalesPermitidas;
  const sedeEfectiva = sucursalAsignada ? Number(sucursalAsignada) : null;

  const [abierto, setAbierto] = useState(false);
  const [filtroCategoria, setFiltroCategoria] = useState("TODAS");
  const [filtroSucursal, setFiltroSucursal] = useState("TODAS"); // 'TODAS' | '1' (Sucre) | '2' (Potosí)
  const [notificaciones, setNotificaciones] = useState([]);
  const contenedorRef = useRef(null);

  // 1. Cargar notificaciones persistentes de localStorage o inicializar semillas
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const guardadas = localStorage.getItem(STORAGE_KEY);
      if (guardadas) {
        const parsed = JSON.parse(guardadas);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const normalizadas = parsed.map((n) => {
            const cat = String(n?.categoria || "").toUpperCase();
            const tipo = String(n?.tipo || "").toLowerCase();
            let url = String(n?.accionUrl || "");
            url = url.replace(/^\/supervisor\//, "/logistica/").replace(/^\/contador\//, "/contabilidad/");
            if (cat === "COBROS" || tipo.includes("cobro") || tipo.includes("entrega") || tipo.includes("operacion")) {
              const tab = tipo.includes("qr") ? "qr" : "cobros_ruta";
              url = `/contabilidad/aprobaciones?tab=${tab}${n?.idSucursal ? `&sucursal=${n.idSucursal}` : ""}`;
            } else if (cat === "CARGA" || tipo.includes("carga")) {
              url = `/logistica/despachos?tab=aprobaciones${n?.idSucursal ? `&sucursal=${n.idSucursal}` : ""}`;
            }
            return { ...n, accionUrl: url };
          });
          setNotificaciones(normalizadas);
          return;
        }
      }
      setNotificaciones(NOTIFICACIONES_SEMILLA);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(NOTIFICACIONES_SEMILLA));
    } catch {
      setNotificaciones(NOTIFICACIONES_SEMILLA);
    }
  }, []);

  // 2. Guardar en localStorage ante cambios
  const guardarNotificaciones = useCallback((lista) => {
    setNotificaciones(lista);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
      } catch {}
    }
  }, []);

  // 3. Escuchar nuevas notificaciones emitidas por WebSocket / Toasts / CustomEvents
  useEffect(() => {
    if (typeof window === "undefined") return;

    const manejarNuevaNotificacion = (e) => {
      if (!e?.detail) return;
      const nuevo = e.detail;

      let categoria = "ALERTAS";
      if (nuevo.tipo?.includes("carga")) categoria = "CARGA";
      else if (nuevo.tipo?.includes("cobro") || nuevo.tipo?.includes("entrega") || nuevo.tipo?.includes("operacion")) categoria = "COBROS";
      else if (nuevo.tipo?.includes("ruta") || nuevo.tipo?.includes("ubicacion")) categoria = "ALERTAS";

      // Detectar sede
      const rawSede = nuevo.idSucursal ?? nuevo.id_sucursal ?? nuevo.payload?.id_sucursal ?? nuevo.payload?.IdSucursal;
      const idSede = rawSede != null && rawSede !== "" && rawSede !== "todas" ? Number(rawSede) : null;

      // Aislamiento estricto: si el usuario no es multisede, ignorar notificaciones de otra sucursal
      if (!puedeVerTodas && sedeEfectiva != null && idSede != null && idSede !== sedeEfectiva) {
        return;
      }

      const rutaContabilidad = resolverRutaAprobacionesContabilidad({
        esAdmin,
        idRol: idRol || (basePath === "contador" ? 4 : null),
        tab: categoria === "COBROS" ? "cobros_ruta" : null,
        sucursal: idSede,
      });
      const rutaFallback = basePath === "logistica" ? "/logistica/despachos" : "/logistica/despachos";

      let resolvedAccionUrl = nuevo.accionUrl;
      if (!resolvedAccionUrl || resolvedAccionUrl.includes("/logistica/despachos") || resolvedAccionUrl.includes("/contabilidad/aprobaciones")) {
        if (categoria === "COBROS" && rutaContabilidad) {
          resolvedAccionUrl = rutaContabilidad;
        } else {
          resolvedAccionUrl = rutaContabilidad || rutaFallback;
          if (idSede && !resolvedAccionUrl.includes("sucursal=")) {
            resolvedAccionUrl += `${resolvedAccionUrl.includes("?") ? "&" : "?"}sucursal=${idSede}`;
          }
        }
      }

      const itemFormateado = {
        id: nuevo.id || `notif-${Date.now()}`,
        tipo: nuevo.tipo || "alerta",
        categoria,
        idSucursal: idSede,
        titulo: nuevo.titulo || "Notificación de Logística",
        nombreChofer: nuevo.nombreChofer || "Chofer en ruta",
        detalle: nuevo.detalle || "Nueva actualización en vivo recibida.",
        fecha: "Ahora mismo",
        creadoEn: Date.now(),
        leida: false,
        accionUrl: resolvedAccionUrl,
        accionTexto: nuevo.accionTexto || "Ver Detalles",
        color: nuevo.color || "amber",
        payload: nuevo.payload || nuevo,
      };

      setNotificaciones((prev) => {
        const existe = prev.some((n) => n.id === itemFormateado.id);
        if (existe) return prev;
        const actualizadas = [itemFormateado, ...prev.slice(0, 49)];
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(actualizadas));
        } catch {}
        return actualizadas;
      });
    };

    const handleWsEvent = (e) => {
      const { tipo, datos, payload } = e.detail || {};
      const payloadDatos = datos || payload || {};
      if (tipo === "solicitud_carga_recibida" || tipo === "solicitud_carga_creada") {
        manejarNuevaNotificacion({
          detail: {
            tipo: "solicitud_carga",
            titulo: "Solicitud de Carga de Camión",
            nombreChofer: payloadDatos.nombre_chofer || payloadDatos.chofer || "Chofer en planta",
            detalle: payloadDatos.mensaje || "El chofer solicitó aprobación de carga de inventario para iniciar ruta.",
            idSucursal: payloadDatos.id_sucursal || payloadDatos.IdSucursal || null,
            color: "amber"
          }
        });
      }
    };

    window.addEventListener("blanquita:notificacion-nueva", manejarNuevaNotificacion);
    window.addEventListener("blanquita:ws-event", handleWsEvent);

    return () => {
      window.removeEventListener("blanquita:notificacion-nueva", manejarNuevaNotificacion);
      window.removeEventListener("blanquita:ws-event", handleWsEvent);
    };
  }, [esAdmin, puedeVerTodas, sedeEfectiva]);

  // 4. Cerrar dropdown al hacer clic afuera
  useEffect(() => {
    function handleClickOutside(event) {
      if (contenedorRef.current && !contenedorRef.current.contains(event.target)) {
        setAbierto(false);
      }
    }
    if (abierto) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [abierto]);

  const usuarioActivoPermisos = useMemo(() => {
    const base = { IdRol: idRol, IsAdmin: esAdmin };
    return obtenerUsuarioConPermisosGuardados(base) || base;
  }, [idRol, esAdmin]);

  const tieneModuloNotificacion = useCallback((notif) => {
    if (esAdmin) return true;
    const cat = String(notif?.categoria || "").toUpperCase();
    const tipo = String(notif?.tipo || "").toLowerCase();
    if (cat === "COBROS" || tipo.includes("cobro") || tipo.includes("entrega") || tipo.includes("operacion") || tipo.includes("caja")) {
      return usuarioTieneAccesoRuta(usuarioActivoPermisos, "/contabilidad/aprobaciones");
    }
    if (cat === "CARGA" || tipo.includes("carga")) {
      return usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/despachos");
    }
    if (cat === "ALERTAS" || tipo.includes("ruta") || tipo.includes("ubicacion") || tipo.includes("alerta")) {
      return usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/rutas");
    }
    if (cat === "RRHH" || tipo.includes("rrhh") || tipo.includes("planilla")) {
      return usuarioTieneAccesoRuta(usuarioActivoPermisos, "/rrhh/inicio");
    }
    return true;
  }, [esAdmin, usuarioActivoPermisos]);

  const sucursalesPermitidasIds = useMemo(() => {
    const lista = Array.isArray(sucursalesPermitidas) ? sucursalesPermitidas : [];
    const ids = lista.map((s) => Number(typeof s === "object" ? (s.id ?? s.IdSucursal) : s)).filter((n) => !Number.isNaN(n));
    if (ids.length === 0 && sedeEfectiva != null) return [Number(sedeEfectiva)];
    return ids;
  }, [sucursalesPermitidas, sedeEfectiva]);

  const tieneSucursalNotificacion = useCallback((notif) => {
    if (esAdmin || puedeVerTodas) return true;
    if (notif?.idSucursal == null) return true;
    return sucursalesPermitidasIds.includes(Number(notif.idSucursal));
  }, [esAdmin, puedeVerTodas, sucursalesPermitidasIds]);

  // Cálculo de no leídas (aislado por sucursales permitidas y módulos con permiso)
  const cantidadNoLeidas = useMemo(() => {
    return notificaciones.filter((n) => {
      if (n.leida) return false;
      return tieneSucursalNotificacion(n) && tieneModuloNotificacion(n);
    }).length;
  }, [notificaciones, tieneSucursalNotificacion, tieneModuloNotificacion]);

  // Filtro y Priorización por Sucursal, Módulo y Categoría
  const notificacionesFiltradas = useMemo(() => {
    let lista = notificaciones.filter(
      (n) => tieneSucursalNotificacion(n) && tieneModuloNotificacion(n)
    );

    if (puedeVerTodas && filtroSucursal !== "TODAS") {
      const numFiltro = Number(filtroSucursal);
      lista = lista.filter((n) => Number(n.idSucursal) === numFiltro);
    }

    // Filtro por categoría
    if (filtroCategoria !== "TODAS") {
      lista = lista.filter((n) => n.categoria === filtroCategoria);
    }

    // Prioridad por sucursal activa en la vista si es multisede
    const sedeActivaNum =
      sucursalActiva === "2" || sucursalActiva === 2 ? 2 : (sucursalActiva === "1" || sucursalActiva === 1 ? 1 : null);

    if (puedeVerTodas && sedeActivaNum) {
      lista.sort((a, b) => {
        const sedeA = a.idSucursal != null ? Number(a.idSucursal) : null;
        const sedeB = b.idSucursal != null ? Number(b.idSucursal) : null;
        if (sedeA === sedeActivaNum && sedeB !== sedeActivaNum) return -1;
        if (sedeB === sedeActivaNum && sedeA !== sedeActivaNum) return 1;
        return (b.creadoEn || 0) - (a.creadoEn || 0);
      });
    }

    return lista;
  }, [notificaciones, filtroCategoria, filtroSucursal, sucursalActiva, puedeVerTodas, sedeEfectiva]);

  // Marcar una como leída
  const marcarComoLeida = (id, e) => {
    if (e) e.stopPropagation();
    const actualizadas = notificaciones.map((n) => (n.id === id ? { ...n, leida: true } : n));
    guardarNotificaciones(actualizadas);
  };

  // Marcar todas como leídas
  const marcarTodasComoLeidas = () => {
    const actualizadas = notificaciones.map((n) => ({ ...n, leida: true }));
    guardarNotificaciones(actualizadas);
  };

  // Eliminar una notificación
  const eliminarNotificacion = (id, e) => {
    if (e) e.stopPropagation();
    const actualizadas = notificaciones.filter((n) => n.id !== id);
    guardarNotificaciones(actualizadas);
  };

  // Vaciar todas las notificaciones
  const vaciarNotificaciones = () => {
    guardarNotificaciones([]);
  };

  // Icono por tipo o categoría
  const getIcono = (notif) => {
    if (notif.categoria === "CARGA") return Truck;
    if (notif.tipo === "cobro_qr") return QrCode;
    if (notif.categoria === "COBROS") return DollarSign;
    if (notif.tipo?.includes("ubicacion")) return Radio;
    return AlertTriangle;
  };

  return (
    <div
      className="relative"
      ref={contenedorRef}
      style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      {/* Botón de Campana Blindado contra View Transitions de Astro */}
      <button
        type="button"
        onClick={() => setAbierto((prev) => !prev)}
        aria-label="Campana de notificaciones de logística"
        aria-expanded={abierto}
        title="Notificaciones en tiempo real"
        className="rounded-xl bg-white/90 dark:bg-slate-800 hover:bg-white dark:hover:bg-slate-700 border border-white/40 dark:border-slate-700 transition-all duration-150 cursor-pointer shadow-2xs focus:outline-none focus:ring-2 focus:ring-white/40"
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "40px",
          height: "40px",
          flexShrink: 0,
        }}
      >
        <Bell
          className="text-slate-600 dark:text-slate-400"
          style={{ width: "20px", height: "20px", flexShrink: 0, display: "block" }}
        />

        {/* Badge numérico blindado (solo si noLeidas > 0) */}
        {cantidadNoLeidas > 0 && (
          <span
            style={{
              position: "absolute",
              top: "2px",
              right: "2px",
              transform: "translate(35%, -35%)",
              minWidth: "18px",
              height: "18px",
              padding: "0 4px",
              borderRadius: "9999px",
              backgroundColor: "#dc2626",
              color: "#ffffff",
              fontSize: "10px",
              fontWeight: 700,
              lineHeight: "18px",
              textAlign: "center",
              pointerEvents: "none",
              zIndex: 20,
              boxShadow: "0 0 0 2px #ffffff",
            }}
          >
            {cantidadNoLeidas > 99 ? "99+" : cantidadNoLeidas}
          </span>
        )}
      </button>

      {/* Dropdown Flotante de Notificaciones */}
      {abierto && (
        <div
          className="absolute right-0 top-full mt-2 w-80 sm:w-96 md:w-[420px] rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#A0D9EF] shadow-2xl z-[100] text-slate-800 dark:text-slate-100 overflow-hidden animate-in fade-in zoom-in-95 duration-150 select-text"
          style={{
            boxShadow: "0 20px 45px -10px rgba(28, 150, 197, 0.35), 0 0 1px 1px rgba(0, 0, 0, 0.05)",
          }}
        >
          {/* Cabecera del Dropdown */}
          <div className="p-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#20A7DB] text-white shadow-xs shrink-0">
                <Bell size={15} className="shrink-0" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-none">
                  Notificaciones
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                  {cantidadNoLeidas === 0
                    ? "Al día (0 pendientes)"
                    : `${cantidadNoLeidas} pendiente${cantidadNoLeidas > 1 ? "s" : ""}`}
                </span>
              </div>
            </div>

            {cantidadNoLeidas > 0 && (
              <button
                type="button"
                onClick={marcarTodasComoLeidas}
                className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#1C96C5] hover:text-[#0f6080] hover:bg-sky-50 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                title="Marcar todas las notificaciones como leídas"
              >
                <CheckCheck size={14} className="shrink-0" />
                <span>Marcar leídas</span>
              </button>
            )}
          </div>

          {/* Selector de Sucursal y Categorías */}
          <div className="px-3 pt-2 pb-2 space-y-2 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
            {/* Filtro Sucursal (solo para usuarios multisede) */}
            {puedeVerTodas && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Building2 size={12} className="shrink-0 text-slate-400 dark:text-slate-500" />
                  <span>Sede:</span>
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                  {[
                    { id: "TODAS", label: "Todas" },
                    { id: "1", label: "Sucre" },
                    { id: "2", label: "Potosí" },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setFiltroSucursal(s.id)}
                      className={`px-2 py-0.5 text-[11px] font-bold rounded-md transition-all ${
                        filtroSucursal === s.id
                          ? "bg-[#1C96C5] text-white shadow-2xs"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Pestañas de categoría */}
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {[
                { id: "TODAS", label: "Todas", visible: true },
                { id: "CARGA", label: "Cargas", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/despachos") },
                { id: "COBROS", label: "Cobros/QR", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/contabilidad/aprobaciones") },
                { id: "ALERTAS", label: "Alertas", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/rutas") },
              ].filter((t) => t.visible).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFiltroCategoria(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer shrink-0 ${
                    filtroCategoria === tab.id
                      ? "bg-[#20A7DB] text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Lista de Notificaciones con Scroll suave */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {notificacionesFiltradas.length === 0 ? (
              <div className="py-12 px-4 text-center flex flex-col items-center justify-center text-slate-400 dark:text-slate-500">
                <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-2.5">
                  <Inbox size={22} className="opacity-60 shrink-0" />
                </div>
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No hay notificaciones en este filtro
                </p>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">
                  Las alertas de camiones y choferes aparecerán aquí en vivo.
                </p>
              </div>
            ) : (
              notificacionesFiltradas.map((notif) => {
                const IconoComp = getIcono(notif);
                const noLeida = !notif.leida;
                const esPotosiNotif = Number(notif.idSucursal) === 2;
                const sedeLabel = esPotosiNotif ? "POTOSÍ" : "SUCRE";

                const bgIcono = {
                  amber: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
                  emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
                  blue: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
                  rose: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
                }[notif.color] || "bg-sky-100 text-sky-700";

                return (
                  <div
                    key={notif.id}
                    onClick={() => marcarComoLeida(notif.id)}
                    className={`p-3.5 transition-colors relative flex items-start gap-3 hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800/80 dark:hover:bg-slate-800/60 cursor-pointer ${
                      noLeida
                        ? "bg-sky-50/40 dark:bg-sky-950/20 font-medium"
                        : "bg-white dark:bg-slate-900 opacity-80 hover:opacity-100"
                    }`}
                  >
                    {/* Indicador de no leída */}
                    {noLeida && (
                      <span className="absolute left-1.5 top-5 h-2 w-2 rounded-full bg-[#20A7DB] ring-2 ring-sky-200 dark:ring-sky-900" />
                    )}

                    {/* Icono de tipo */}
                    <div
                      className={`h-9 w-9 shrink-0 rounded-xl flex items-center justify-center shadow-2xs ${bgIcono}`}
                    >
                      <IconoComp size={18} className="shrink-0" />
                    </div>

                    {/* Contenido Principal */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate leading-tight">
                            {notif.titulo}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-[9px] font-extrabold uppercase px-1 py-0 border shrink-0 ${
                              esPotosiNotif
                                ? "border-purple-300 text-purple-700 bg-purple-50"
                                : "border-sky-300 text-sky-700 bg-sky-50"
                            }`}
                          >
                            [{sedeLabel}]
                          </Badge>
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                          {notif.fecha}
                        </span>
                      </div>

                      {notif.nombreChofer && (
                        <p className="text-[11px] font-semibold text-[#1C96C5] dark:text-sky-400 truncate mt-0.5 flex items-center gap-1">
                          <User size={12} className="shrink-0 text-slate-400 dark:text-slate-500" />
                          <span>{notif.nombreChofer}</span>
                        </p>
                      )}

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug mt-1 line-clamp-2">
                        {notif.detalle}
                      </p>

                      {/* Botón de acción rápida directa */}
                      {notif.accionUrl && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {notif.tipo === "solicitud_carga" || notif.categoria === "CARGA" ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                marcarComoLeida(notif.id, e);
                                setAbierto(false);
                                abrirAprobarCarga({
                                  idSolicitud: notif.payload?.id_solicitud || notif.id_solicitud || notif.idSolicitud,
                                  idAsignacion: notif.payload?.id_asignacion || notif.id_asignacion || notif.idAsignacion,
                                  solicitud: notif.payload?.solicitud || notif.solicitud,
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-white bg-[#20A7DB] hover:bg-[#1C96C5] shadow-2xs transition-colors cursor-pointer"
                            >
                              <span>{notif.accionTexto || "Ver y Aprobar Stock"}</span>
                              <ExternalLink size={12} className="shrink-0" />
                            </button>
                          ) : (
                            <a
                              href={notif.accionUrl}
                              onClick={(e) => {
                                marcarComoLeida(notif.id, e);
                                setAbierto(false);
                              }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-white bg-[#20A7DB] hover:bg-[#1C96C5] shadow-2xs transition-colors cursor-pointer"
                            >
                              <span>{notif.accionTexto || "Ver y Gestionar"}</span>
                              <ExternalLink size={12} className="shrink-0" />
                            </a>
                          )}

                          <div className="flex items-center gap-1">
                            {noLeida && (
                              <button
                                type="button"
                                onClick={(e) => marcarComoLeida(notif.id, e)}
                                title="Marcar como leída"
                                className="p-1 rounded-md text-slate-400 dark:text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              >
                                <Check size={14} className="shrink-0" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => eliminarNotificacion(notif.id, e)}
                              title="Eliminar notificación"
                              className="p-1 rounded-md text-slate-400 dark:text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <Trash2 size={13} className="shrink-0" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pie del Dropdown */}
          <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              Conexión activa a flota
            </span>
            {notificaciones.length > 0 && (
              <button
                type="button"
                onClick={vaciarNotificaciones}
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
              >
                Limpiar lista
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
