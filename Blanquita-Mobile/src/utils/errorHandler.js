import { Alert } from "react-native";

const MENSAJE_SOPORTE = "Ocurrió un error inesperado. Intenta nuevamente o contacta a soporte.";
const MENSAJE_CONEXION = "Sin conexión con el servidor. Los datos se guardarán en el teléfono y se enviarán automáticamente al volver la señal.";

const PATRONES_TECNICOS = [
  /psycopg2/i,
  /sqlalchemy/i,
  /traceback/i,
  /network error/i,
  /failed to fetch/i,
  /econnrefused/i,
  /timeout/i,
  /internal server error/i,
  /syntaxerror/i,
  /typeerror/i,
  /referenceerror/i,
  /undefined/i,
  /^error\s+\d{3}\b/i,
];

const TITULOS_ACCION = {
  guardar: "No se pudo guardar",
  crear: "No se pudo crear el registro",
  actualizar: "No se pudo actualizar",
  eliminar: "No se pudo eliminar",
  cargar: "No se pudo cargar la información",
  completar: "No se pudo completar la operación",
};

export function esMensajeTecnicoMovil(texto) {
  if (!texto || typeof texto !== "string") return true;
  const limpio = texto.trim();
  if (!limpio) return true;
  return PATRONES_TECNICOS.some((rx) => rx.test(limpio));
}

export function obtenerMensajeErrorMovil(error, accion = "completar") {
  const prefijo = TITULOS_ACCION[accion] || TITULOS_ACCION.completar;
  if (!error) return `${prefijo}. Intenta nuevamente o contacta a soporte.`;

  const status = error?.response?.status || error?.status;
  const rawMsg =
    typeof error === "string"
      ? error
      : error?.response?.data?.mensaje ||
        error?.response?.data?.detail ||
        error?.message ||
        "";

  const msgStr = typeof rawMsg === "string" ? rawMsg.trim() : "";

  if (/network error|failed to fetch|econnrefused|err_network/i.test(msgStr)) {
    return MENSAJE_CONEXION;
  }
  if (status === 401) {
    return "Tu sesión expiró. Vuelve a iniciar sesión.";
  }
  if (status === 403) {
    return "No tienes permiso para realizar esta acción.";
  }
  if (status === 404) {
    return "No se encontró el registro solicitado.";
  }
  if (status >= 500) {
    return `${prefijo}. Intenta nuevamente o contacta a soporte.`;
  }
  if (msgStr && !esMensajeTecnicoMovil(msgStr)) {
    return msgStr;
  }
  return `${prefijo}. ${MENSAJE_SOPORTE}`;
}

export function mostrarErrorMovil(error, accion = "completar") {
  const titulo = TITULOS_ACCION[accion] || TITULOS_ACCION.completar;
  const mensaje = obtenerMensajeErrorMovil(error, accion);
  Alert.alert(titulo, mensaje);
  return mensaje;
}
