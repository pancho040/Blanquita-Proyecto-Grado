import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Bell,
  Truck,
  DollarSign,
  QrCode,
  AlertTriangle,
  XCircle,
  Check,
  CheckCheck,
  Trash2,
  Inbox,
  Radio,
  ArrowUpRight,
  ArrowRight,
} from "lucide-react";
import { useBranch } from "@/stores/branchStore";
import {
  obtenerUsuarioConPermisosGuardados,
  usuarioTieneAccesoRuta,
} from "@/constants/RolesPermisos";
import { abrirAprobarCarga } from "@/stores/aprobacionCargaStore";

const STORAGE_KEY = "blanquita_notificaciones_v2";
const READ_IDS_KEY = "blanquita_notif_leidas_v1";
const HIDDEN_IDS_KEY = "blanquita_notif_ocultas_v1";
const PEEK_SESSION_KEY = "blanquita_bell_peek_vistos_v1";

function esRutaDeRutas(pathname = "") {
  return /^\/(logistica\/rutas|supervisor\/rutas|rutas)(\/|$)/i.test(String(pathname || ""));
}

function obtenerNombreSede(idSucursal) {
  if (idSucursal == null || idSucursal === "") return null;
  const num = Number(idSucursal);
  if (num === 1) return "Sucre";
  if (num === 2) return "Potosí";
  if (num === 3) return "Tarija";
  return null;
}

function leerSessionSet(key) {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") return new Set();
  try {
    const raw = sessionStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function guardarSessionSet(key, set) {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(Array.from(set).slice(-100)));
  } catch {}
}

function parsearTimestampMs(valor) {
  if (valor == null || valor === "") return null;
  if (typeof valor === "number" && Number.isFinite(valor)) {
    return valor > 1e12 ? valor : valor * 1000;
  }
  const texto = String(valor).trim();
  if (!texto) return null;
  const parsed = Date.parse(texto);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatearTiempoRelativo(creadoEn, ahoraMs = Date.now()) {
  const ts = parsearTimestampMs(creadoEn);
  if (ts == null) return "";

  const diffMs = Math.max(0, ahoraMs - ts);
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Ahora";
  if (diffMin < 60) return `Hace ${diffMin} min`;

  const diffHoras = Math.floor(diffMin / 60);
  if (diffHoras < 24) return `Hace ${diffHoras} h`;

  const diffDias = Math.floor(diffHoras / 24);
  if (diffDias === 1) return "Ayer";
  if (diffDias < 7) return `Hace ${diffDias} días`;

  const fechaObj = new Date(ts);
  const mismoAnio = fechaObj.getFullYear() === new Date(ahoraMs).getFullYear();
  return fechaObj.toLocaleDateString("es-BO", {
    day: "numeric",
    month: "short",
    ...(mismoAnio ? {} : { year: "numeric" }),
  });
}

function leerConjuntoStorage(key) {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function guardarConjuntoStorage(key, set) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-200)));
  } catch {}
}

function normalizarNotificacion(n) {
  const cat = String(n?.categoria || "").toUpperCase();
  const tipo = String(n?.tipo || "").toLowerCase();
  let categoria = cat || "ALERTAS";
  if (!cat) {
    if (tipo.includes("carga")) categoria = "CARGA";
    else if (tipo.includes("cobro") || tipo.includes("entrega") || tipo.includes("operacion")) categoria = "COBROS";
    else categoria = "ALERTAS";
  }

  let url = String(n?.accionUrl || "");
  url = url.replace(/^\/supervisor\//, "/logistica/").replace(/^\/contador\//, "/contabilidad/");
  if (!url) {
    if (categoria === "COBROS" || tipo.includes("cobro") || tipo.includes("entrega") || tipo.includes("operacion")) {
      const tab = tipo.includes("qr") ? "qr" : "cobros_ruta";
      url = `/contabilidad/aprobaciones?tab=${tab}${n?.idSucursal ? `&sucursal=${n.idSucursal}` : ""}`;
    } else if (categoria === "CARGA" || tipo.includes("carga")) {
      url = `/logistica/despachos?tab=aprobaciones${n?.idSucursal ? `&sucursal=${n.idSucursal}` : ""}`;
    }
  }

  const tsMs = parsearTimestampMs(n?.creadoEn ?? n?.fecha_creacion ?? n?.fecha_solicitud);

  return {
    ...n,
    categoria,
    accionUrl: url,
    creadoEn: tsMs ?? null,
  };
}

export default function NotificacionesBell({
  idRol,
  esAdmin = false,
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
  const [filtroSucursal, setFiltroSucursal] = useState("TODAS");
  const [notificaciones, setNotificaciones] = useState([]);
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  const [peekNotif, setPeekNotif] = useState(null);
  const [peekPausado, setPeekPausado] = useState(false);
  const [campanaAnim, setCampanaAnim] = useState(null);
  const contenedorRef = useRef(null);
  const fetchAbortRef = useRef(null);
  const peekTimersRef = useRef([]);
  const peekColaRef = useRef([]);
  const peekActivaRef = useRef(false);
  const lanzarPeekRef = useRef(null);
  const abiertoRef = useRef(false);
  abiertoRef.current = abierto;

  const limpiarTimersPeek = useCallback(() => {
    peekTimersRef.current.forEach((t) => clearTimeout(t));
    peekTimersRef.current = [];
  }, []);

  const programarAbsorcionPeek = useCallback(
    (esperaMs = 4200) => {
      limpiarTimersPeek();
      const tAbsorb = setTimeout(() => {
        setPeekNotif((prev) => (prev ? { ...prev, fase: "entrando" } : null));
        const tPulse = setTimeout(() => {
          setCampanaAnim("absorber");
        }, 360);
        const tHide = setTimeout(() => {
          peekActivaRef.current = false;
          setPeekNotif(null);
          setPeekPausado(false);
          if (!abiertoRef.current && peekColaRef.current.length > 0 && lanzarPeekRef.current) {
            const siguiente = peekColaRef.current.shift();
            const tSig = setTimeout(() => {
              lanzarPeekRef.current?.(siguiente.notif, siguiente.extras);
            }, 180);
            peekTimersRef.current.push(tSig);
          }
        }, 500);
        const tResetAnim = setTimeout(() => {
          setCampanaAnim(null);
        }, 1020);
        peekTimersRef.current.push(tPulse, tHide, tResetAnim);
      }, esperaMs);
      peekTimersRef.current.push(tAbsorb);
    },
    [limpiarTimersPeek]
  );

  const lanzarPeekCampana = useCallback(
    (notif, extras = 0) => {
      if (!notif || abiertoRef.current) return;
      limpiarTimersPeek();
      peekActivaRef.current = true;
      setPeekPausado(false);
      setCampanaAnim("expulsar");
      setPeekNotif({ notif, fase: "saliendo", extras });

      const tVisible = setTimeout(() => {
        setPeekNotif((prev) => (prev ? { ...prev, fase: "visible" } : null));
        setCampanaAnim(null);
      }, 480);

      peekTimersRef.current.push(tVisible);

      const tAuto = setTimeout(() => {
        programarAbsorcionPeek(4200);
      }, 480);
      peekTimersRef.current.push(tAuto);
    },
    [limpiarTimersPeek, programarAbsorcionPeek]
  );
  lanzarPeekRef.current = lanzarPeekCampana;

  const encolarOLanzarPeek = useCallback(
    (notif, extras = 0) => {
      if (!notif || abiertoRef.current) return;
      if (peekActivaRef.current) {
        const yaEnCola = peekColaRef.current.some((x) => String(x.notif?.id) === String(notif.id));
        if (!yaEnCola) {
          peekColaRef.current = [...peekColaRef.current.slice(-4), { notif, extras }];
        }
        return;
      }
      lanzarPeekCampana(notif, extras);
    },
    [lanzarPeekCampana]
  );

  useEffect(() => {
    if (abierto) {
      limpiarTimersPeek();
      peekColaRef.current = [];
      peekActivaRef.current = false;
      setPeekNotif(null);
      setPeekPausado(false);
    }
  }, [abierto, limpiarTimersPeek]);

  useEffect(() => {
    return () => {
      limpiarTimersPeek();
      peekColaRef.current = [];
      peekActivaRef.current = false;
    };
  }, [limpiarTimersPeek]);

  // 1. Cargar notificaciones locales (excluyendo semillas heredadas de versiones anteriores)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const guardadas = localStorage.getItem(STORAGE_KEY);
      if (guardadas) {
        const parsed = JSON.parse(guardadas);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const ocultas = leerConjuntoStorage(HIDDEN_IDS_KEY);
          const leidas = leerConjuntoStorage(READ_IDS_KEY);
          const limpias = parsed
            .filter((n) => {
              if (!n) return false;
              const idStr = String(n.id || "");
              const tipoStr = String(n.tipo || "").toLowerCase();
              if (idStr.startsWith("semilla-") || ocultas.has(idStr)) return false;
              // Purgar notificaciones fantasma heredadas de cargas ya aprobadas
              if (tipoStr === "carga_aprobada" || (idStr.startsWith("toast-") && tipoStr.includes("carga"))) {
                return false;
              }
              return true;
            })
            .map((n) => ({
              ...normalizarNotificacion(n),
              leida: Boolean(n.leida) || leidas.has(String(n.id)),
            }));
          setNotificaciones(limpias);
          if (limpias.length !== parsed.length) {
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(limpias));
            } catch {}
          }
        }
      }
    } catch {
      setNotificaciones([]);
    }
  }, []);

  // 2. Consultar notificaciones reales del servidor (cargas pendientes, cobros/QR pendientes y alertas internas)
  const cargarNotificacionesServidor = useCallback(async () => {
    if (typeof window === "undefined" || typeof fetch !== "function") return;

    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
    }
    const ac = new AbortController();
    fetchAbortRef.current = ac;

    try {
      const res = await fetch("/api/logistica/notificaciones-web", {
        credentials: "include",
        signal: ac.signal,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (ac.signal.aborted) return;

      const serverItems = Array.isArray(data?.items) ? data.items : [];
      const ocultas = leerConjuntoStorage(HIDDEN_IDS_KEY);
      const leidasLocales = leerConjuntoStorage(READ_IDS_KEY);

      const normalizadosServidor = serverItems
        .filter((item) => item && !ocultas.has(String(item.id)))
        .map((item) => {
          const norm = normalizarNotificacion(item);
          return {
            ...norm,
            leida: Boolean(norm.leida) || leidasLocales.has(String(norm.id)),
            origenServidor: true,
          };
        });

      const serverIds = new Set(normalizadosServidor.map((i) => String(i.id)));

      setNotificaciones((prev) => {
        // Mantener eventos locales/en vivo que no sean cargas/cobros ya resueltos en servidor
        const localesVigentes = prev.filter((item) => {
          const idStr = String(item.id || "");
          if (serverIds.has(idStr)) return false;
          if (idStr.startsWith("semilla-")) return false;
          if (ocultas.has(idStr)) return false;
          // Si provenía del servidor o es una carga/cobro ya resuelto (o toast fantasma de carga), retirarlo
          const tipoStr = String(item.tipo || "").toLowerCase();
          if (
            item.origenServidor ||
            idStr.startsWith("carga-") ||
            idStr.startsWith("cobro-") ||
            tipoStr === "carga_aprobada" ||
            (idStr.startsWith("toast-") && tipoStr.includes("carga"))
          ) {
            return false;
          }
          return true;
        });

        const combinadas = [...normalizadosServidor, ...localesVigentes].sort(
          (a, b) => (parsearTimestampMs(b.creadoEn) || 0) - (parsearTimestampMs(a.creadoEn) || 0)
        );

        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(combinadas.slice(0, 50)));
        } catch {}
        return combinadas.slice(0, 50);
      });
      setAhoraMs(Date.now());
    } catch {
      // Sin conexión o en entorno de test: conservar estado actual sin limpiar
    }
  }, []);

  useEffect(() => {
    cargarNotificacionesServidor();
    return () => {
      if (fetchAbortRef.current) fetchAbortRef.current.abort();
    };
  }, [cargarNotificacionesServidor]);

  // Refrescar al abrir el dropdown y actualizar reloj relativo cada 60s
  useEffect(() => {
    if (!abierto) return;
    setAhoraMs(Date.now());
    cargarNotificacionesServidor();
    const timer = setInterval(() => setAhoraMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [abierto, cargarNotificacionesServidor]);

  const guardarNotificaciones = useCallback((lista) => {
    setNotificaciones(lista);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lista));
      } catch {}
    }
  }, []);

  // 3. Escuchar eventos en vivo (SSE / WebSocket / Toasts)
  useEffect(() => {
    if (typeof window === "undefined") return;

    const manejarNuevaNotificacion = (e) => {
      if (!e?.detail) return;
      const nuevo = e.detail;

      let categoria = "ALERTAS";
      if (nuevo.tipo?.includes("carga")) categoria = "CARGA";
      else if (nuevo.tipo?.includes("cobro") || nuevo.tipo?.includes("entrega") || nuevo.tipo?.includes("operacion")) {
        categoria = "COBROS";
      }

      const rawSede = nuevo.idSucursal ?? nuevo.id_sucursal ?? nuevo.payload?.id_sucursal ?? nuevo.payload?.IdSucursal;
      const idSede = rawSede != null && rawSede !== "" && rawSede !== "todas" ? Number(rawSede) : null;

      if (!puedeVerTodas && sedeEfectiva != null && idSede != null && idSede !== sedeEfectiva) {
        return;
      }

      let resolvedAccionUrl = nuevo.accionUrl;
      if (categoria === "COBROS") {
        const foco = nuevo.payload?.id_operacion || nuevo.payload?.id_pago || nuevo.payload?.id_pedido;
        resolvedAccionUrl = `/contabilidad/aprobaciones?tab=${nuevo.tipo === "cobro_qr" ? "qr" : "cobros_ruta"}${idSede ? `&sucursal=${idSede}` : ""}${foco ? `&foco=${foco}` : ""}`;
      } else if (categoria === "CARGA") {
        resolvedAccionUrl = `/logistica/despachos?tab=aprobaciones${idSede ? `&sucursal=${idSede}` : ""}`;
      } else if (!resolvedAccionUrl) {
        resolvedAccionUrl = `/logistica/rutas?vista=vivo${idSede ? `&sucursal=${idSede}` : ""}`;
      }

      const tsReal =
        parsearTimestampMs(
          nuevo.creadoEn ??
            nuevo.payload?.fecha_solicitud ??
            nuevo.payload?.fecha_creacion ??
            nuevo.payload?.fecha_hora ??
            nuevo.payload?.fecha
        ) ?? Date.now();

      const itemFormateado = {
        id: nuevo.id || `notif-live-${Date.now()}`,
        tipo: nuevo.tipo || "alerta",
        estado: nuevo.estado || nuevo.payload?.estado || null,
        categoria,
        idSucursal: idSede,
        titulo: nuevo.titulo || "Aviso de logística",
        nombreChofer: nuevo.nombreChofer || null,
        detalle: nuevo.detalle || "Actualización recibida.",
        creadoEn: tsReal,
        leida: Boolean(nuevo.leida),
        accionUrl: resolvedAccionUrl,
        accionTexto: nuevo.accionTexto || null,
        color: nuevo.color || "amber",
        payload: nuevo.payload || nuevo,
      };

      setNotificaciones((prev) => {
        if (prev.some((n) => n.id === itemFormateado.id)) return prev;
        const actualizadas = [itemFormateado, ...prev.slice(0, 49)];
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(actualizadas));
        } catch {}
        return actualizadas;
      });
      setAhoraMs(Date.now());

      const enRutas = typeof window !== "undefined" ? esRutaDeRutas(window.location.pathname) : false;
      const esCargaEnRutas = itemFormateado.categoria === "CARGA" && enRutas;
      if (!esCargaEnRutas) {
        const vistos = leerSessionSet(PEEK_SESSION_KEY);
        vistos.add(String(itemFormateado.id));
        guardarSessionSet(PEEK_SESSION_KEY, vistos);
        encolarOLanzarPeek(itemFormateado, 0);
      }
    };

    const handleSseOrCarga = () => {
      cargarNotificacionesServidor();
    };

    window.addEventListener("blanquita:notificacion-nueva", manejarNuevaNotificacion);
    window.addEventListener("blanquita:sse-event", handleSseOrCarga);
    window.addEventListener("blanquita:carga-actualizada", handleSseOrCarga);

    return () => {
      window.removeEventListener("blanquita:notificacion-nueva", manejarNuevaNotificacion);
      window.removeEventListener("blanquita:sse-event", handleSseOrCarga);
      window.removeEventListener("blanquita:carga-actualizada", handleSseOrCarga);
    };
  }, [puedeVerTodas, sedeEfectiva, cargarNotificacionesServidor, encolarOLanzarPeek]);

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

  const tieneModuloNotificacion = useCallback(
    (notif) => {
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
    },
    [esAdmin, usuarioActivoPermisos]
  );

  const sucursalesPermitidasIds = useMemo(() => {
    const lista = Array.isArray(sucursalesPermitidas) ? sucursalesPermitidas : [];
    const ids = lista
      .map((s) => Number(typeof s === "object" ? s.id ?? s.IdSucursal : s))
      .filter((n) => !Number.isNaN(n));
    if (ids.length === 0 && sedeEfectiva != null) return [Number(sedeEfectiva)];
    return ids;
  }, [sucursalesPermitidas, sedeEfectiva]);

  const tieneSucursalNotificacion = useCallback(
    (notif) => {
      if (esAdmin || puedeVerTodas) return true;
      if (notif?.idSucursal == null) return true;
      return sucursalesPermitidasIds.includes(Number(notif.idSucursal));
    },
    [esAdmin, puedeVerTodas, sucursalesPermitidasIds]
  );

  const notificacionesVisibles = useMemo(
    () => notificaciones.filter((n) => tieneSucursalNotificacion(n) && tieneModuloNotificacion(n)),
    [notificaciones, tieneSucursalNotificacion, tieneModuloNotificacion]
  );

  // Animación de campana aplicada a TODAS las notificaciones no leídas (en Rutas omite CARGA porque ya tiene banner fijo)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const enRutas = esRutaDeRutas(window.location.pathname);
    const vistos = leerSessionSet(PEEK_SESSION_KEY);

    if (enRutas) {
      let cambio = false;
      Array.from(vistos).forEach((idVisto) => {
        if (String(idVisto).startsWith("carga-")) {
          vistos.delete(idVisto);
          cambio = true;
        }
      });
      if (cambio) guardarSessionSet(PEEK_SESSION_KEY, vistos);
    }

    if (abierto) return;

    const candidatas = notificacionesVisibles.filter((n) => {
      if (n.leida) return false;
      if (enRutas && n.categoria === "CARGA") return false;
      return true;
    });
    if (candidatas.length === 0) return;

    const sinAnunciar = candidatas.filter((n) => !vistos.has(String(n.id)));
    if (sinAnunciar.length === 0) return;

    const principal = sinAnunciar[0];
    sinAnunciar.forEach((n) => vistos.add(String(n.id)));
    guardarSessionSet(PEEK_SESSION_KEY, vistos);

    encolarOLanzarPeek(principal, Math.max(0, sinAnunciar.length - 1));
  }, [notificacionesVisibles, abierto, encolarOLanzarPeek]);

  const cantidadNoLeidas = useMemo(
    () => notificacionesVisibles.filter((n) => !n.leida).length,
    [notificacionesVisibles]
  );

  const notificacionesFiltradas = useMemo(() => {
    let lista = [...notificacionesVisibles];

    if (puedeVerTodas && filtroSucursal !== "TODAS") {
      const numFiltro = Number(filtroSucursal);
      lista = lista.filter((n) => Number(n.idSucursal) === numFiltro);
    }

    if (filtroCategoria !== "TODAS") {
      lista = lista.filter((n) => n.categoria === filtroCategoria);
    }

    const sedeActivaNum =
      sucursalActiva === "2" || sucursalActiva === 2 ? 2 : sucursalActiva === "1" || sucursalActiva === 1 ? 1 : null;

    lista.sort((a, b) => {
      if (puedeVerTodas && sedeActivaNum && filtroSucursal === "TODAS") {
        const sedeA = a.idSucursal != null ? Number(a.idSucursal) : null;
        const sedeB = b.idSucursal != null ? Number(b.idSucursal) : null;
        if (sedeA === sedeActivaNum && sedeB !== sedeActivaNum) return -1;
        if (sedeB === sedeActivaNum && sedeA !== sedeActivaNum) return 1;
      }
      return (parsearTimestampMs(b.creadoEn) || 0) - (parsearTimestampMs(a.creadoEn) || 0);
    });

    return lista;
  }, [notificacionesVisibles, filtroCategoria, filtroSucursal, sucursalActiva, puedeVerTodas]);

  const marcarComoLeida = (id, e) => {
    if (e) e.stopPropagation();
    const idStr = String(id);
    const leidas = leerConjuntoStorage(READ_IDS_KEY);
    leidas.add(idStr);
    guardarConjuntoStorage(READ_IDS_KEY, leidas);

    if (idStr.startsWith("notif-") && typeof fetch === "function") {
      fetch(`/api/logistica/notificaciones-web/${encodeURIComponent(idStr)}/leida`, {
        method: "PUT",
        credentials: "include",
      }).catch(() => {});
    }

    guardarNotificaciones(notificaciones.map((n) => (n.id === id ? { ...n, leida: true } : n)));
  };

  const marcarTodasComoLeidas = () => {
    const leidas = leerConjuntoStorage(READ_IDS_KEY);
    notificaciones.forEach((n) => {
      const idStr = String(n.id);
      leidas.add(idStr);
      if (idStr.startsWith("notif-") && !n.leida && typeof fetch === "function") {
        fetch(`/api/logistica/notificaciones-web/${encodeURIComponent(idStr)}/leida`, {
          method: "PUT",
          credentials: "include",
        }).catch(() => {});
      }
    });
    guardarConjuntoStorage(READ_IDS_KEY, leidas);
    guardarNotificaciones(notificaciones.map((n) => ({ ...n, leida: true })));
  };

  const eliminarNotificacion = (id, e) => {
    if (e) e.stopPropagation();
    const ocultas = leerConjuntoStorage(HIDDEN_IDS_KEY);
    ocultas.add(String(id));
    guardarConjuntoStorage(HIDDEN_IDS_KEY, ocultas);
    guardarNotificaciones(notificaciones.filter((n) => n.id !== id));
  };

  const vaciarNotificaciones = () => {
    const ocultas = leerConjuntoStorage(HIDDEN_IDS_KEY);
    notificaciones.forEach((n) => ocultas.add(String(n.id)));
    guardarConjuntoStorage(HIDDEN_IDS_KEY, ocultas);
    guardarNotificaciones([]);
  };

  const abrirNotificacion = (notif) => {
    limpiarTimersPeek();
    peekColaRef.current = [];
    peekActivaRef.current = false;
    setPeekNotif(null);
    setPeekPausado(false);
    marcarComoLeida(notif.id);
    setAbierto(false);
    if (notif.tipo === "solicitud_carga" || notif.categoria === "CARGA") {
      abrirAprobarCarga({
        idSolicitud: notif.payload?.id_solicitud || notif.id_solicitud || notif.idSolicitud,
        idAsignacion: notif.payload?.id_asignacion || notif.id_asignacion || notif.idAsignacion,
        solicitud: notif.payload?.solicitud || notif.solicitud,
      });
      return;
    }
    if (notif.accionUrl && typeof window !== "undefined") {
      window.location.href = notif.accionUrl;
    }
  };

  const getIcono = (notif) => {
    if (notif.tipo === "carga_rechazada" || notif.estado === "RECHAZADA") return XCircle;
    if (notif.tipo === "carga_observada" || notif.estado === "OBSERVADA") return AlertTriangle;
    if (notif.categoria === "CARGA") return Truck;
    if (notif.tipo === "cobro_qr") return QrCode;
    if (notif.categoria === "COBROS") return DollarSign;
    if (notif.tipo?.includes("ubicacion")) return Radio;
    return AlertTriangle;
  };

  const getColorIcono = (notif) => {
    if (notif.tipo === "carga_rechazada" || notif.estado === "RECHAZADA") return "text-rose-600 dark:text-rose-400";
    if (notif.tipo === "carga_observada" || notif.estado === "OBSERVADA") return "text-amber-600 dark:text-amber-400";
    if (notif.categoria === "CARGA") return "text-amber-600 dark:text-amber-400";
    if (notif.tipo === "cobro_qr") return "text-sky-600 dark:text-sky-400";
    if (notif.categoria === "COBROS") return "text-emerald-600 dark:text-emerald-400";
    return "text-rose-600 dark:text-rose-400";
  };

  const conteosCategoria = useMemo(() => {
    const base =
      puedeVerTodas && filtroSucursal !== "TODAS"
        ? notificacionesVisibles.filter((n) => Number(n.idSucursal) === Number(filtroSucursal))
        : notificacionesVisibles;
    return {
      TODAS: base.length,
      CARGA: base.filter((n) => n.categoria === "CARGA").length,
      COBROS: base.filter((n) => n.categoria === "COBROS").length,
      ALERTAS: base.filter((n) => n.categoria === "ALERTAS").length,
    };
  }, [notificacionesVisibles, puedeVerTodas, filtroSucursal]);

  return (
    <div
      className="relative"
      ref={contenedorRef}
      style={{ position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
    >
      <button
        type="button"
        onClick={() => setAbierto((prev) => !prev)}
        aria-label="Campana de notificaciones de logística"
        aria-expanded={abierto}
        title="Notificaciones"
        className={`rounded bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-[#1C96C5] dark:hover:text-[#38BDF8] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C96C5] ${
          campanaAnim === "absorber" ? "bell-btn-absorb border-amber-400 dark:border-amber-500 text-amber-600 dark:text-amber-400" : ""
        }`}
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
          className={campanaAnim ? "bell-icon-swing" : ""}
          style={{ width: "18px", height: "18px", flexShrink: 0, display: "block" }}
        />

        {cantidadNoLeidas > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded bg-red-700 text-white text-[10px] font-bold font-mono leading-[18px] text-center pointer-events-none z-20 ring-2 ring-white dark:ring-slate-900">
            {cantidadNoLeidas > 99 ? "99+" : cantidadNoLeidas}
          </span>
        )}
      </button>

      {!abierto && peekNotif && (() => {
        const pNotif = peekNotif.notif;
        const IconoPeek = getIcono(pNotif);
        const esCarga = pNotif.categoria === "CARGA" || pNotif.tipo === "solicitud_carga";
        const sedePeek = obtenerNombreSede(pNotif.idSucursal);
        const tiempoPeek = formatearTiempoRelativo(pNotif.creadoEn, ahoraMs);
        const claseAnim = peekNotif.fase === "entrando" ? "bell-notif-absorb" : "bell-notif-emerge";
        const bordeFondo = esCarga
          ? "bg-amber-50 dark:bg-amber-950/95 border-amber-400 dark:border-amber-600 text-amber-950 dark:text-amber-100"
          : pNotif.categoria === "COBROS"
          ? "bg-emerald-50 dark:bg-emerald-950/95 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100"
          : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100";
        const iconoCaja = esCarga
          ? "bg-amber-100 dark:bg-amber-900/80 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
          : pNotif.categoria === "COBROS"
          ? "bg-emerald-100 dark:bg-emerald-900/80 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700"
          : "bg-sky-100 dark:bg-sky-900/80 text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-800";
        const btnAccion = esCarga
          ? "bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950"
          : "bg-[#1C96C5] hover:bg-[#157A9E] text-white";
        const barraProg = esCarga ? "bg-amber-500 dark:bg-amber-400" : "bg-[#1C96C5]";

        return (
          <div
            role="status"
            data-testid="bell-peek-notification"
            data-fase={peekNotif.fase}
            onMouseEnter={() => {
              setPeekPausado(true);
              limpiarTimersPeek();
            }}
            onMouseLeave={() => {
              setPeekPausado(false);
              if (peekNotif.fase !== "entrando") {
                programarAbsorcionPeek(1800);
              }
            }}
            className={`fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-16 sm:top-full mt-2.5 sm:w-[370px] rounded-md border shadow-lg z-[95] select-none ${bordeFondo} ${claseAnim}`}
          >
            {/* Puntero conectado al centro de la campana */}
            <span
              aria-hidden="true"
              className={`hidden sm:block absolute -top-1.5 right-3.5 h-3 w-3 rotate-45 border-l border-t ${
                esCarga
                  ? "bg-amber-50 dark:bg-amber-950 border-amber-400 dark:border-amber-600"
                  : pNotif.categoria === "COBROS"
                  ? "bg-emerald-50 dark:bg-emerald-950 border-emerald-400 dark:border-emerald-700"
                  : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
              }`}
            />

            <div className="p-3 flex items-start gap-2.5">
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded border ${iconoCaja}`}>
                <IconoPeek size={16} />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-bold truncate">{pNotif.titulo}</span>
                    {sedePeek && (
                      <span className="text-[10px] font-semibold opacity-80 shrink-0">· {sedePeek}</span>
                    )}
                  </div>
                  {tiempoPeek && (
                    <span className="text-[10px] tabular-nums opacity-75 shrink-0">{tiempoPeek}</span>
                  )}
                </div>

                {pNotif.nombreChofer && (
                  <p className="mt-0.5 text-[11px] font-semibold truncate">{pNotif.nombreChofer}</p>
                )}

                {pNotif.detalle && (
                  <p className="mt-0.5 text-[11px] opacity-85 line-clamp-2 leading-snug">{pNotif.detalle}</p>
                )}

                <div className="mt-2 flex items-center justify-between gap-2">
                  {peekNotif.extras > 0 ? (
                    <span className="text-[11px] font-semibold opacity-80">
                      (+{peekNotif.extras} más)
                    </span>
                  ) : (
                    <span className="text-[10px] opacity-65">Se guardará en la campana</span>
                  )}

                  <button
                    type="button"
                    onClick={() => abrirNotificacion(pNotif)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${btnAccion}`}
                  >
                    <span>{pNotif.accionTexto || (esCarga ? "Revisar carga" : "Ver detalle")}</span>
                    <ArrowRight size={12} className="shrink-0" />
                  </button>
                </div>
              </div>
            </div>

            {peekNotif.fase !== "entrando" && (
              <div className="h-0.5 w-full bg-black/5 dark:bg-white/10 overflow-hidden rounded-b-md">
                <div
                  className={`h-full w-full ${barraProg} bell-peek-progress`}
                  style={{ animationPlayState: peekPausado ? "paused" : "running" }}
                />
              </div>
            )}
          </div>
        );
      })()}

      {abierto && (
        <div
          className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 top-16 sm:top-full mt-2 sm:w-80 md:w-96 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg z-[100] text-slate-800 dark:text-slate-100 overflow-hidden select-text bell-notif-emerge"
        >
          {/* Cabecera limpia */}
          <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Notificaciones
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {cantidadNoLeidas === 0
                  ? "Al día"
                  : `${cantidadNoLeidas} sin leer`}
              </span>
            </div>

            {cantidadNoLeidas > 0 && (
              <button
                type="button"
                onClick={marcarTodasComoLeidas}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-[#157A9E] dark:hover:text-[#38BDF8] rounded transition-colors cursor-pointer"
                title="Marcar todas como leídas"
              >
                <CheckCheck size={14} className="shrink-0" />
                <span>Marcar leídas</span>
              </button>
            )}
          </div>

          {/* Filtros compactos */}
          <div className="px-3 py-2 space-y-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
            {puedeVerTodas && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Sede
                </span>
                <div className="inline-flex rounded border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-800">
                  {[
                    { id: "TODAS", label: "Todas" },
                    { id: "1", label: "Sucre" },
                    { id: "2", label: "Potosí" },
                    { id: "3", label: "Tarija" },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setFiltroSucursal(s.id)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        filtroSucursal === s.id
                          ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { id: "TODAS", label: "Todas", visible: true },
                { id: "CARGA", label: "Cargas", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/despachos") },
                { id: "COBROS", label: "Cobros/QR", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/contabilidad/aprobaciones") },
                { id: "ALERTAS", label: "Alertas", visible: esAdmin || usuarioTieneAccesoRuta(usuarioActivoPermisos, "/logistica/rutas") },
              ]
                .filter((t) => t.visible)
                .map((tab) => {
                  const activo = filtroCategoria === tab.id;
                  const count = conteosCategoria[tab.id] || 0;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFiltroCategoria(tab.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1.5 ${
                        activo
                          ? "bg-[#1C96C5] text-white"
                          : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {count > 0 && (
                        <span
                          className={`text-[10px] tabular-nums ${
                            activo ? "text-white/90" : "text-slate-400 dark:text-slate-500"
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Lista limpia y scaneable */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {notificacionesFiltradas.length === 0 ? (
              <div className="py-10 px-4 text-center flex flex-col items-center justify-center text-slate-500 dark:text-slate-400">
                <Inbox size={20} className="mb-2 opacity-60 shrink-0" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Sin notificaciones pendientes
                </p>
              </div>
            ) : (
              notificacionesFiltradas.map((notif) => {
                const IconoComp = getIcono(notif);
                const noLeida = !notif.leida;
                const sedeLabel = obtenerNombreSede(notif.idSucursal);
                const tiempoTexto = formatearTiempoRelativo(notif.creadoEn, ahoraMs);

                return (
                  <div
                    key={notif.id}
                    onClick={() => abrirNotificacion(notif)}
                    className={`group px-3.5 py-3 transition-colors flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${
                      noLeida
                        ? "bg-sky-50/40 dark:bg-sky-950/20"
                        : "bg-white dark:bg-slate-900 opacity-80 hover:opacity-100"
                    }`}
                  >
                    <div className="pt-0.5 shrink-0 flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          noLeida ? "bg-[#1C96C5]" : "bg-transparent"
                        }`}
                      />
                      <IconoComp size={15} className={`shrink-0 ${getColorIcono(notif)}`} />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {notif.titulo}
                          </span>
                          {(notif.estado === "RECHAZADA" || notif.tipo === "carga_rechazada") && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0">
                              Rechazada
                            </span>
                          )}
                          {(notif.estado === "OBSERVADA" || notif.tipo === "carga_observada") && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shrink-0">
                              Observada
                            </span>
                          )}
                          {sedeLabel && (
                            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                              · {sedeLabel}
                            </span>
                          )}
                        </div>
                        {tiempoTexto ? (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {tiempoTexto}
                          </span>
                        ) : null}
                      </div>

                      {notif.nombreChofer && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                          {notif.nombreChofer}
                        </p>
                      )}

                      {notif.detalle && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug mt-0.5 line-clamp-2">
                          {notif.detalle}
                        </p>
                      )}

                      <div className="mt-1.5 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#157A9E] dark:text-[#38BDF8] group-hover:underline">
                          <span>{notif.accionTexto || (notif.categoria === "CARGA" ? "Revisar carga" : "Abrir detalle")}</span>
                          <ArrowUpRight size={12} className="shrink-0" />
                        </span>

                        <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                          {noLeida && (
                            <button
                              type="button"
                              onClick={(e) => marcarComoLeida(notif.id, e)}
                              title="Marcar como leída"
                              className="p-1 rounded text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                              <Check size={13} className="shrink-0" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => eliminarNotificacion(notif.id, e)}
                            title="Descartar"
                            className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <Trash2 size={12} className="shrink-0" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pie discreto */}
          {notificaciones.length > 0 && (
            <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-end">
              <button
                type="button"
                onClick={vaciarNotificaciones}
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
              >
                Limpiar lista
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
