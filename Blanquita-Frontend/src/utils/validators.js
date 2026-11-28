import { Roles } from "@/constants/Values";
export const EsEncargado = (idRol) => idRol === Roles.Encargado;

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

export function extraerMensajeError(data, fallback = "Ocurrió un error inesperado") {
  const detail = data?.detail;

  if (typeof detail === "string" && detail.trim()) return detail;

  if (Array.isArray(detail)) {
    const formatted = formatearErroresCampo(detail);
    if (formatted) return formatted;
  }

  if (detail && typeof detail === "object") {
    if (detail.errores_campo) {
      const formatted = formatearErroresCampo(detail.errores_campo);
      if (formatted) return formatted;
    }
    return (
      detail.mensaje ||
      detail.detail ||
      detail.msg ||
      detail.message ||
      detail.error ||
      detail.codigo ||
      JSON.stringify(detail)
    );
  }

  if (data?.errores_campo) {
    const formatted = formatearErroresCampo(data.errores_campo);
    if (formatted) return formatted;
  }

  if (typeof data?.error === "string" && data.error.trim()) return data.error;
  if (typeof data?.message === "string" && data.message.trim()) return data.message;
  if (typeof data?.mensaje === "string" && data.mensaje.trim()) return data.mensaje;

  return fallback;
}

export async function manejarErrorBackend(response) {
  const data = await response.json().catch(() => ({}));

  const mensaje = extraerMensajeError(
    data,
    `Error ${response.status}: ${response.statusText || "solicitud fallida"}`
  );

  const error = new Error(mensaje);
  error.status = response.status;
  error.detail = data?.detail;
  error.errores_campo = data?.errores_campo || data?.detail?.errores_campo || null;
  error.codigo = data?.detail?.codigo || data?.codigo || null;

  throw error;
}
