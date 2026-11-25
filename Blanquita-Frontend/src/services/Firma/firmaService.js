import { fetchConCache } from "@/lib/api-cache";
import { manejarErrorBackend } from "@/utils/validators";

const FALLBACK_CONSENTIMIENTO = {
  version: "1.0",
  tipo: "USUARIO",
  texto: "Por medio del presente acto, declaro haber revisado íntegramente el contenido del documento electrónico asociado al identificador y hash SHA-256 presentados, manifestando mi conformidad plena y estampando mi firma electrónica autorizada con plena validez probatoria conforme a ley."
};

export async function obtenerConsentimiento(tipo = "USUARIO") {
  try {
    const res = await fetch(`/api/firma/consentimiento?tipo=${encodeURIComponent(tipo)}`);
    if (res.ok) {
      return await res.json();
    }
  } catch (e) {
    console.warn("Fallo obteniendo consentimiento oficial del servidor, utilizando fallback:", e);
  }
  return FALLBACK_CONSENTIMIENTO;
}

export async function obtenerMiFirma() {
  const res = await fetchConCache("/api/firma/mi-firma", {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function registrarMiFirma({ file, ticket = null }) {
  const formData = new FormData();
  formData.append("file", file);
  if (ticket) {
    formData.append("ticket", ticket);
  }

  const res = await fetch("/api/firma/registrar-firma", {
    method: "POST",
    body: formData
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function restablecerMfa(contrasena, codigoTotp) {
  const res = await fetch("/api/mfa/restablecer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contrasena,
      codigo_totp: codigoTotp
    })
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function obtenerMfaEstado() {
  const res = await fetchConCache("/api/mfa/estado", {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function iniciarInscripcionMfa() {
  const res = await fetch("/api/mfa/inscribir", {
    method: "POST",
    headers: { "Content-Type": "application/json" }
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function confirmarInscripcionMfa(idFactor, codigoTotp) {
  const res = await fetch("/api/mfa/confirmar-inscripcion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id_factor: idFactor,
      codigo_totp: codigoTotp
    })
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function desactivarMfa(contrasena, codigoTotp) {
  const res = await fetch("/api/mfa/desactivar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contrasena,
      codigo_totp: codigoTotp
    })
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function obtenerTiposReporte(modulo = null) {
  const qs = modulo ? `?modulo=${encodeURIComponent(modulo)}` : "";
  const res = await fetchConCache(`/api/documentos-firmables/tipos${qs}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function obtenerDocumentos(filtros = {}) {
  const params = new URLSearchParams();
  if (filtros.modulo) params.set("modulo", filtros.modulo);
  if (filtros.solo_pendientes_mi_firma) params.set("solo_pendientes_mi_firma", "true");
  if (filtros.tipo_reporte) params.set("tipo", filtros.tipo_reporte);
  if (filtros.estado) params.set("estado", filtros.estado);
  if (filtros.sucursal) params.set("id_sucursal", filtros.sucursal);
  if (filtros.fecha_desde) params.set("fecha_desde", filtros.fecha_desde);
  if (filtros.fecha_hasta) params.set("fecha_hasta", filtros.fecha_hasta);
  if (filtros.limit) params.set("limit", filtros.limit);
  if (filtros.offset) params.set("offset", filtros.offset);

  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await fetchConCache(`/api/documentos-firmables${query}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function obtenerDocumentoDetalle(id) {
  const res = await fetchConCache(`/api/documentos-firmables/${id}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function crearDocumento(datos) {
  const res = await fetch("/api/documentos-firmables", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos)
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function emitirTicketFirma(idReporte, claveSlot, { sha256_esperado = null, contrasena = null, codigo_totp = null, correo = null } = {}) {
  const res = await fetch("/api/firma/step-up", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id_reporte: idReporte,
      sha256_esperado,
      clave_slot: claveSlot,
      contrasena,
      codigo_totp,
      correo
    })
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function firmarDocumento(idReporte, payload) {
  const res = await fetch(`/api/documentos-firmables/${idReporte}/firmar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function rechazarDocumento(idReporte, payload) {
  const res = await fetch(`/api/documentos-firmables/${idReporte}/anular-para-correccion`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function obtenerPermisosFirma(idUsuario = null) {
  const query = idUsuario ? `?id_usuario=${idUsuario}` : "";
  const res = await fetchConCache(`/api/firma/permisos${query}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function otorgarPermisoFirma(datos) {
  const res = await fetch("/api/firma/permisos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos)
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function revocarPermisoFirma(idPermiso) {
  const res = await fetch(`/api/firma/permisos/${idPermiso}`, {
    method: "DELETE"
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function verificarPdfPublico(file) {
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/documentos-firmables/verificar-pdf", {
    method: "POST",
    body: formData
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}
