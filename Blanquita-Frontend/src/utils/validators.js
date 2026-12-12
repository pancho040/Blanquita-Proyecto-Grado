import { Roles } from "@/constants/Values";
import { toast } from "sonner";

export const EsEncargado = (idRol) => idRol === Roles.Encargado;

const MENSAJE_SOPORTE = "Ocurrió un error inesperado. Intenta nuevamente o contacta a soporte.";
const MENSAJE_CONEXION = "No se pudo conectar con el servidor. Verifica tu conexión o contacta a soporte.";

const PATRONES_TECNICOS = [
  /psycopg2/i,
  /sqlalchemy/i,
  /traceback/i,
  /failed to fetch/i,
  /networkerror/i,
  /load failed/i,
  /unexpected token/i,
  /json\.parse/i,
  /internal server error/i,
  /syntaxerror/i,
  /typeerror/i,
  /referenceerror/i,
  /undefinedtable/i,
  /undefinedcolumn/i,
  /relation ".*" does not exist/i,
  /error interno del servidor/i,
  /^error\s+\d{3}\b/i,
  /de esta vista|cargar la vista/i,
  /hydration/i,
  /react\.dev\/link/i,
  /server rendered/i,
  /didn't match the client/i,
  /cannot read properties/i,
  /is not a function/i,
  /is not defined/i,
  /chunkloaderror/i,
  /resizeobserver/i,
];

const TITULO_POR_ACCION = {
  guardar: "No se pudo guardar",
  crear: "No se pudo crear el registro",
  actualizar: "No se pudo actualizar",
  eliminar: "No se pudo eliminar",
  cargar: "No se pudo cargar la información",
  enviar: "No se pudo enviar la solicitud",
  exportar: "No se pudo generar el archivo",
  completar: "No se pudo completar la operación",
};

export function esMensajeTecnico(texto) {
  if (!texto || typeof texto !== "string") return true;
  const limpio = texto.trim();
  if (!limpio || limpio.length > 220) return true;
  return PATRONES_TECNICOS.some((rx) => rx.test(limpio));
}

function mensajePorCodigoHttp(status, accion = "completar") {
  const prefijo = TITULO_POR_ACCION[accion] || TITULO_POR_ACCION.completar;
  if (status === 401) return "Tu sesión expiró. Vuelve a iniciar sesión.";
  if (status === 403) return "No tienes permiso para realizar esta acción.";
  if (status === 404) return "No se encontró el registro solicitado.";
  if (status === 408 || status === 504) return "La operación tardó demasiado. Intenta nuevamente.";
  if (status === 409) return `${prefijo}: ya existe un registro con estos datos.`;
  if (status === 429) return "Demasiadas solicitudes seguidas. Espera unos segundos e intenta de nuevo.";
  if (status === 502 || status === 503) return MENSAJE_CONEXION;
  if (status >= 500) return `${prefijo}. Intenta nuevamente o contacta a soporte.`;
  return `${prefijo}. Verifica los datos e intenta nuevamente.`;
}

function formatearErroresCampo(errores) {
  if (!errores) return "";
  if (Array.isArray(errores)) {
    return errores
      .map((err) => {
        if (typeof err === "string") return err;
        const campo =
          err?.campo ||
          (Array.isArray(err?.loc)
            ? err.loc.filter((l) => l !== "body").join(".")
            : "");
        const msg = err?.mensaje || err?.msg || err?.message || "";
        return campo ? `${campo}: ${msg}` : msg;
      })
      .filter(Boolean)
      .join(" | ");
  }
  if (typeof errores === "object") {
    return Object.entries(errores)
      .map(([campo, val]) => {
        const msg = Array.isArray(val) ? val.join(", ") : String(val || "");
        return msg ? `${campo}: ${msg}` : "";
      })
      .filter(Boolean)
      .join(" | ");
  }
  return "";
}

export function extraerMensajeError(data, fallback = MENSAJE_SOPORTE) {
  const detail = data?.detail;
  let candidato = "";

  if (typeof detail === "string" && detail.trim()) {
    candidato = detail.trim();
  } else if (Array.isArray(detail)) {
    candidato = formatearErroresCampo(detail);
  } else if (detail && typeof detail === "object") {
    if (detail.errores_campo) {
      candidato = formatearErroresCampo(detail.errores_campo);
    } else {
      candidato =
        detail.mensaje ||
        detail.detail ||
        detail.msg ||
        detail.message ||
        detail.error ||
        "";
    }
  } else if (data?.errores_campo) {
    candidato = formatearErroresCampo(data.errores_campo);
  } else if (typeof data?.mensaje === "string" && data.mensaje.trim()) {
    candidato = data.mensaje.trim();
  } else if (typeof data?.message === "string" && data.message.trim()) {
    candidato = data.message.trim();
  } else if (typeof data?.error === "string" && data.error.trim()) {
    candidato = data.error.trim();
  }

  if (!candidato || esMensajeTecnico(candidato)) {
    return fallback;
  }
  return candidato;
}

export async function manejarErrorBackend(response, accion = "completar") {
  const data = await response.json().catch(() => ({}));
  const fallback = mensajePorCodigoHttp(response.status, accion);
  const mensaje = response.status >= 500
    ? fallback
    : extraerMensajeError(data, fallback);

  const error = new Error(mensaje);
  error.status = response.status;
  error.detail = data?.detail;
  error.errores_campo = data?.errores_campo || data?.detail?.errores_campo || null;
  error.codigo = data?.detail?.codigo || data?.codigo || null;

  throw error;
}

/**
 * Centraliza el formateo y despliegue de errores como toast (abajo a la derecha).
 * Nunca expone mensajes tecnicos ni terminos internos al usuario final.
 */
export function obtenerMensajeAmigable(error, accion = "completar") {
  if (!error) return mensajePorCodigoHttp(500, accion);

  if (error?.name === "AbortError") return null;

  const status = error?.status || error?.response?.status;
  const rawMsg =
    typeof error === "string"
      ? error
      : error?.message || error?.detail || "";

  if (/failed to fetch|networkerror|load failed|err_network/i.test(rawMsg)) {
    return MENSAJE_CONEXION;
  }

  if (status && status >= 500) {
    return mensajePorCodigoHttp(status, accion);
  }

  if (rawMsg && !esMensajeTecnico(rawMsg)) {
    return rawMsg;
  }

  if (status) {
    return mensajePorCodigoHttp(status, accion);
  }

  const prefijo = TITULO_POR_ACCION[accion] || TITULO_POR_ACCION.completar;
  return `${prefijo}. Intenta nuevamente o contacta a soporte.`;
}

export function notificarError(error, accion = "completar") {
  const msg = obtenerMensajeAmigable(error, accion);
  if (!msg) return null;
  const titulo = TITULO_POR_ACCION[accion] || TITULO_POR_ACCION.completar;
  if (msg.toLowerCase().startsWith(titulo.toLowerCase())) {
    toast.error(msg);
  } else {
    toast.error(titulo, { description: msg });
  }
  return msg;
}
