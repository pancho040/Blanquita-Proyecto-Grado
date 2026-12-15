import { useEffect, useRef, useCallback } from "react";
import {
  Truck,
  CheckCircle2,
  RefreshCw,
  QrCode,
  DollarSign,
  Clock,
  ShieldAlert,
} from "lucide-react";
import { useLogisticaEventos } from "@/services/Logistica/LogisticaSSEClient";
import { useBranch } from "@/stores/branchStore";
import { resolverRutaAprobacionesContabilidad } from "@/utils/rutasAprobaciones";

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
      const fechaRealRaw =
        datosToast.creadoEn ||
        datosToast.payload?.fecha_solicitud ||
        datosToast.payload?.fecha_creacion ||
        datosToast.payload?.fecha_hora ||
        datosToast.payload?.fecha ||
        datosToast.payload?.created_at ||
        datosToast.payload?.timestamp;
      const fechaRealMs = fechaRealRaw ? Date.parse(String(fechaRealRaw)) : NaN;
      const creadoEnValido = Number.isFinite(fechaRealMs) ? new Date(fechaRealMs).toISOString() : new Date().toISOString();

      const nuevo = {
        id,
        hora: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        idSucursal: sedeEvento,
        ...datosToast,
        creadoEn: creadoEnValido,
      };

      reproducirChimeNotificacion();

      // Notificar a la campana de notificaciones de NavBar (encargada de salir/entrar animado)
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("blanquita:notificacion-nueva", {
            detail: nuevo,
          })
        );
      }
    },
    [puedeVerTodas, sucursalAsignada, extraerSedeEvento]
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
        const idSol = datos.id_solicitud || datos.idSolicitud;
        const queryParams = new URLSearchParams();
        queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        queryParams.set("tab", "aprobaciones");

        agregarToastRef.current({
          id: idSol ? `carga-${idSol}` : (idAsig ? `carga-asig-${idAsig}` : undefined),
          tipo: "solicitud_carga",
          estado: "PENDIENTE",
          titulo: "Solicitud de Carga de Camión",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: datos.mensaje || `Solicitó validación de stock para salir a reparto en ${rutaCorta}.`,
          accionUrl: `/logistica/despachos?${queryParams.toString()}`,
          accionTexto: "Revisar carga",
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
          id: idFoco ? `cobro-${idFoco}` : undefined,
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

      case "ruta_finalizada_admin":
      case "ASIGNACION_COMPLETADA": {
        const chofer = datos.nombre_chofer || "Supervisión";
        const queryParams = new URLSearchParams();
        if (sedeEvento) queryParams.set("sucursal", sedeEvento);
        if (idAsig) queryParams.set("asignacion", idAsig);
        queryParams.set("tab", "cierre");

        agregarToastRef.current({
          tipo: "ruta_finalizada",
          titulo: "Ruta finalizada",
          nombreChofer: `${rutaCorta} · ${chofer}`,
          detalle: "Cierre registrado y chofer disponible.",
          accionUrl: `${rutaBase}?${queryParams.toString()}`,
          accionTexto: "Ver cierre",
          color: "slate",
          icono: Clock,
          payload: datos,
        });
        break;
      }

      case "cobro_qr_registrado": {
        agregarToastRef.current({
          tipo: "cobro_qr",
          titulo: "Pago QR pendiente",
          nombreChofer: datos.nombre_chofer || "Reparto",
          detalle: `Comprobante por Bs. ${datos.monto || "0.00"} pendiente de revisión.`,
          accionUrl: "/contabilidad/aprobacion-qr",
          accionTexto: "Revisar QR",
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

  // La presentación visual animada desde/hacia la campana la gestiona NotificacionesBell
  return null;
}
