import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Truck,
  CheckCircle2,
  MapPin,
  RefreshCw,
  QrCode,
  DollarSign,
  AlertCircle,
  X,
  ExternalLink,
  Radio,
  Clock,
  ShieldAlert,
  User,
} from "lucide-react";
import { logisticaSSE, useLogisticaEventos } from "@/services/Logistica/LogisticaSSEClient";
import { useBranch } from "@/stores/branchStore";
import { resolverRutaAprobacionesContabilidad } from "@/utils/rutasAprobaciones";
import { abrirAprobarCarga } from "@/stores/aprobacionCargaStore";

// Sonido sutil y elegante de notificación web sintetizado con Web Audio API (Cero dependencias)
function reproducirChimeNotificacion() {
  if (typeof window === "undefined") return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // Re 5 (D5)
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // La 5 (A5)

    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // Si el navegador bloquea audio sin interacción previa, ignorar silenciosamente
  }
}

export default function ToastLiveContainer({ basePath = "supervisor", esAdmin = false }) {
  const { sucursalActiva, sucursalAsignada, puedeVerTodas } = useBranch();
  const [toasts, setToasts] = useState([]);
  const toastsRef = useRef([]);
  toastsRef.current = toasts;

  const removerToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const extraerSedeEvento = useCallback((datos = {}) => {
    const rawSede =
      datos.id_sucursal ??
      datos.IdSucursal ??
      datos.idSucursal ??
      datos.sucursal_id ??
      datos.payload?.id_sucursal ??
      datos.payload?.IdSucursal ??
      datos.payload?.idSucursal;

    if (rawSede != null && rawSede !== "" && rawSede !== "todas") {
      return Number(rawSede);
    }
    return null;
  }, []);

  const agregarToast = useCallback(
    (datosToast) => {
      const sedeEvento = extraerSedeEvento(datosToast);

      // Aislamiento estricto: usuario de sede fija SOLO ve eventos de su sede
      if (!puedeVerTodas) {
        const miSede = sucursalAsignada ? Number(sucursalAsignada) : null;
        if (miSede != null && sedeEvento != null && sedeEvento !== miSede) {
          return;
        }
      }

      const id = datosToast.id || `toast-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      const nuevo = {
        id,
        hora: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        creadoEn: Date.now(),
        idSucursal: sedeEvento,
        ...datosToast,
      };

      reproducirChimeNotificacion();

      setToasts((prev) => {
        // Mantener máximo 5 toasts simultáneos para no saturar pantalla
        const filtrados = prev.slice(-4);
        return [...filtrados, nuevo];
      });

      // Notificar a la campana de notificaciones de NavBar
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("blanquita:notificacion-nueva", {
            detail: nuevo,
          })
        );
      }

      // Auto-eliminar a los 7.5 segundos
      setTimeout(() => {
        removerToast(id);
      }, 7500);
    },
    [removerToast, puedeVerTodas, sucursalAsignada, extraerSedeEvento]
  );

  // Referencia estable para evitar recrear la suscripción de WebSocket ante cambios en filtros de sede
  const agregarToastRef = useRef(agregarToast);
  useEffect(() => {
    agregarToastRef.current = agregarToast;
  }, [agregarToast]);

  // Escucha centralizada de eventos SSE de logística
  const manejarEvento = useCallback((datos = {}, tipo) => {
    const rawSede = extraerSedeEvento(datos);
    const sedeEvento = rawSede || (sucursalAsignada ? Number(sucursalAsignada) : (sucursalActiva && sucursalActiva !== "todas" ? Number(sucursalActiva) : 2));
    const idAsig = datos.id_asignacion || datos.id_asignacion_ruta || datos.asignacion_id;
    const rutaRaw = datos.nombre_ruta || datos.ruta || "";
    const rutaCorta = rutaRaw ? (rutaRaw.includes(" - ") ? rutaRaw.split(" - ")[0] : rutaRaw) : (idAsig ? `Asignación #${idAsig}` : "Ruta");
    const esContador = basePath === "contador";
    const esSupervisor = basePath === "supervisor" || basePath === "logistica";
    const idRolEfectivo = esAdmin ? 3 : (esContador ? 4 : 5);
    const rutaDespachos = basePath === "logistica" ? "/logistica/despachos" : "/logistica/despachos";
    const rutaContabilidadBase = resolverRutaAprobacionesContabilidad({ esAdmin, idRol: idRolEfectivo });
    const rutaBase = rutaContabilidadBase || rutaDespachos;

    switch (tipo) {
      case "solicitud_carga_recibida":
      case "solicitud_carga_creada":
      case "SOLICITUD_CARGA": {
        const chofer = datos.nombre_chofer || datos.chofer || (datos.id_chofer ? `Chofer #${datos.id_chofer}` : "Chofer en planta");
        const queryParams = new URLSearchParams();
        queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        queryParams.set("tab", "aprobaciones");

        agregarToastRef.current({
          tipo: "solicitud_carga",
          titulo: "Solicitud de Carga de Camión",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: datos.mensaje || `Solicitó validación de stock para salir a reparto en ${rutaCorta}.`,
          accionUrl: `/logistica/despachos?${queryParams.toString()}`,
          accionTexto: "Ver y Aprobar Carga",
          color: "amber",
          icono: Truck,
          payload: datos,
        });
        break;
      }

      case "operacion_ruta_registrada":
      case "ENTREGA_REGISTRADA":
      case "COBRO_REGISTRADO": {
        const chofer = datos.nombre_chofer || datos.chofer || "Chofer en ruta";
        const esCobro = tipo === "COBRO_REGISTRADO" || datos.tipo_operacion === "COBRO" || datos.monto;
        const idFoco = datos.id_pago || datos.id_operacion || datos.id_pedido;
        const queryParams = new URLSearchParams();
        queryParams.set("tab", "operaciones");
        if (sedeEvento) queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        if (idFoco) queryParams.set("foco", idFoco);

        const montoStr = Number(datos.monto || 0).toFixed(2);
        const detalleCanonico = datos.mensaje || (esCobro
          ? `Cobro registrado · ${rutaCorta} · ${chofer} · Bs. ${montoStr}`
          : `Entrega registrada · ${rutaCorta} · ${chofer} · Bs. ${montoStr}`);

        const urlFinal = `/contabilidad/aprobaciones?${queryParams.toString()}`;

        agregarToastRef.current({
          tipo: esCobro ? "cobro_ruta" : "entrega_ruta",
          titulo: esCobro ? "Cobro Registrado en Ruta" : "Entrega Registrada en Ruta",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: detalleCanonico,
          accionUrl: urlFinal,
          accionTexto: "Ir a Revisar / Aprobar",
          color: "emerald",
          icono: esCobro ? DollarSign : CheckCircle2,
          payload: datos,
        });
        break;
      }

      case "ubicacion_chofer_actualizada":
      case "UBICACION": {
        if (datos.alerta || datos.estado_movimiento === "Detenido con Alarma") {
          const chofer = datos.nombre_chofer || `Chofer #${datos.id_chofer || datos.IdUsuarioRepartidor || ""}`;
          agregarToastRef.current({
            tipo: "alerta_ubicacion",
            titulo: "Alerta de Chofer en Ruta",
            nombreChofer: chofer,
            detalle: datos.mensaje || `Alerta en parada: ${datos.estado_movimiento || "Detención prolongada"}`,
            accionUrl: `/logistica/rutas?vista=vivo${sedeEvento ? `&sucursal=${sedeEvento}` : ""}`,
            accionTexto: "Ver en Mapa GPS",
            color: "rose",
            icono: ShieldAlert,
            payload: datos,
          });
        }
        break;
      }

      case "ruta_reordenada": {
        agregarToastRef.current({
          tipo: "ruta_reordenada",
          titulo: "Secuencia de Ruta Reordenada",
          nombreChofer: datos.nombre_chofer || "Supervisor de Logística",
          detalle: datos.mensaje || "Se modificó el orden de paradas asignadas para hoy.",
          accionUrl: `${rutaBase}${sedeEvento ? `?sucursal=${sedeEvento}` : ""}`,
          accionTexto: "Ver Despachos",
          color: "indigo",
          icono: RefreshCw,
          payload: datos,
        });
        break;
      }

      case "carga_camion_aprobada":
      case "CARGA_APROBADA": {
        const chofer = datos.nombre_chofer || "Administración";
        const queryParams = new URLSearchParams();
        queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        queryParams.set("tab", "paradas");

        agregarToastRef.current({
          tipo: "carga_aprobada",
          titulo: "Carga de Camión Aprobada",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: datos.mensaje || `Carga aprobada · ${rutaCorta} · ${chofer} habilitado para salir a reparto.`,
          accionUrl: `${rutaBase}?${queryParams.toString()}`,
          accionTexto: "Ver Ruta",
          color: "emerald",
          icono: CheckCircle2,
          payload: datos,
        });
        break;
      }

      case "ruta_finalizada_admin":
      case "ASIGNACION_COMPLETADA": {
        const chofer = datos.nombre_chofer || "Supervisión";
        const queryParams = new URLSearchParams();
        if (sedeEvento) queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        queryParams.set("tab", "cierre");

        agregarToastRef.current({
          tipo: "ruta_finalizada",
          titulo: "Ruta Finalizada y Chofer Liberado",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: datos.mensaje || `Ruta ${rutaCorta} cerrada exitosamente. Chofer disponible para nuevo viaje.`,
          accionUrl: `${rutaBase}?${queryParams.toString()}`,
          accionTexto: "Ver Cierre",
          color: "slate",
          icono: Clock,
          payload: datos,
        });
        break;
      }

      case "cobro_qr_registrado": {
        agregarToastRef.current({
          tipo: "cobro_qr",
          titulo: "Nuevo Pago QR Pendiente",
          nombreChofer: datos.nombre_chofer || "Reparto / Clientes",
          detalle: datos.mensaje || `Comprobante QR por Bs. ${datos.monto || "0.00"} pendiente de validación contable.`,
          accionUrl: "/contabilidad/aprobacion-qr",
          accionTexto: "Aprobar QR",
          color: "blue",
          icono: QrCode,
          payload: datos,
        });
        break;
      }

      default:
        break;
    }
  }, [esAdmin]);

  useLogisticaEventos({
    tipos: [
      "solicitud_carga_recibida",
      "solicitud_carga_creada",
      "SOLICITUD_CARGA",
      "operacion_ruta_registrada",
      "ENTREGA_REGISTRADA",
      "COBRO_REGISTRADO",
      "ubicacion_chofer_actualizada",
      "UBICACION",
      "ruta_reordenada",
      "carga_camion_aprobada",
      "CARGA_APROBADA",
      "ruta_finalizada_admin",
      "ASIGNACION_COMPLETADA",
      "cobro_qr_registrado",
    ],
    onEvento: manejarEvento,
  });

  // Soporte para eventos lanzados desde ventanas o pruebas locales
  useEffect(() => {
    const handleTrigger = (e) => {
      if (e?.detail) {
        agregarToastRef.current(e.detail);
      }
    };
    window.addEventListener("blanquita:trigger-toast", handleTrigger);
    return () => {
      window.removeEventListener("blanquita:trigger-toast", handleTrigger);
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <aside
      aria-live="polite"
      aria-label="Notificaciones en vivo de logística"
      className="fixed top-4 left-4 sm:left-auto right-4 z-[9999] flex flex-col gap-2.5 max-w-[calc(100vw-2rem)] sm:max-w-sm w-full pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icono = toast.icono || Truck;

        // Estilos semánticos por color (superficies sólidas con contraste AA en claro y oscuro)
        const colorClasses = {
          amber: "border-[#FDE68A] dark:border-[#92400E] bg-[#FFFBEB] dark:bg-[#451A03] text-slate-900 dark:text-amber-100",
          emerald: "border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16] text-slate-900 dark:text-emerald-100",
          blue: "border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] text-slate-900 dark:text-sky-100",
          indigo: "border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] text-slate-900 dark:text-sky-100",
          rose: "border-[#FCA5A5] dark:border-[#991B1B] bg-[#FEF2F2] dark:bg-[#450A0A] text-slate-900 dark:text-rose-100",
          slate: "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100",
        }[toast.color] || "border-[#1C96C5] bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100";

        const badgeClasses = {
          amber: "bg-amber-100 dark:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800",
          emerald: "bg-emerald-100 dark:bg-emerald-900/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800",
          blue: "bg-sky-100 dark:bg-sky-900/80 text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-800",
          indigo: "bg-sky-100 dark:bg-sky-900/80 text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-800",
          rose: "bg-rose-100 dark:bg-rose-900/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800",
          slate: "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700",
        }[toast.color] || "bg-sky-100 dark:bg-sky-900/80 text-[#157A9E] dark:text-[#38BDF8] border-sky-300 dark:border-sky-800";

        const buttonClasses = {
          amber: "bg-amber-700 hover:bg-amber-800 text-white",
          emerald: "bg-emerald-700 hover:bg-emerald-800 text-white",
          blue: "bg-[#1C96C5] hover:bg-[#157A9E] text-white",
          indigo: "bg-[#1C96C5] hover:bg-[#157A9E] text-white",
          rose: "bg-red-700 hover:bg-red-800 text-white",
          slate: "bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 dark:hover:bg-slate-600 text-white",
        }[toast.color] || "bg-[#1C96C5] hover:bg-[#157A9E] text-white";

        return (
          <div
            key={toast.id}
            role="alert"
            className={`pointer-events-auto rounded-md border p-3.5 shadow-md transition-colors duration-150 animate-in slide-in-from-top-3 fade-in ${colorClasses}`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded border ${badgeClasses}`}
              >
                <Icono size={18} />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <h4 className="text-xs font-bold tracking-tight truncate leading-tight">
                    {toast.titulo}
                  </h4>
                  <span className="text-[10px] font-mono tabular-nums opacity-75 shrink-0">
                    {toast.hora}
                  </span>
                </div>

                {toast.nombreChofer && (
                  <p className="mt-0.5 text-[11px] font-semibold opacity-90 truncate flex items-center gap-1">
                    <User size={12} className="shrink-0 opacity-75" />
                    <span>{toast.nombreChofer}</span>
                  </p>
                )}

                <p className="mt-1 text-xs leading-relaxed opacity-85 line-clamp-2">
                  {toast.detalle}
                </p>

                {toast.accionUrl && (
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {toast.tipo === "solicitud_carga" ? (
                      <button
                        type="button"
                        onClick={() => {
                          removerToast(toast.id);
                          abrirAprobarCarga({
                            idSolicitud: toast.payload?.id_solicitud || toast.payload?.id,
                            idAsignacion: toast.payload?.id_asignacion || toast.payload?.IdAsignacionRuta,
                            solicitud: toast.payload?.solicitud || toast.payload,
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors duration-150 cursor-pointer ${buttonClasses}`}
                      >
                        <span>{toast.accionTexto || "Ver y Aprobar Stock"}</span>
                        <ExternalLink size={12} />
                      </button>
                    ) : (
                      <a
                        href={toast.accionUrl}
                        onClick={() => removerToast(toast.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-semibold transition-colors duration-150 cursor-pointer ${buttonClasses}`}
                      >
                        <span>{toast.accionTexto || "Ver"}</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => removerToast(toast.id)}
                aria-label="Cerrar notificación"
                className="shrink-0 p-1 rounded opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-150 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        );
      })}
    </aside>
  );
}
