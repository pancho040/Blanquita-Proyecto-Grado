import { manejarErrorBackend } from "@/utils/validators";
import { fetchConCache, invalidarCache } from "@/lib/api-cache";

export async function ObtenerPortalDistribuidores() {
  const res = await fetchConCache("/api/distribuidores/portal-resumen", {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerCatalogoStock() {
  const res = await fetchConCache("/api/distribuidores/catalogo-stock", {}, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ListarDistribuidores(activo = null) {
  const url = activo !== null ? `/api/distribuidores?activo=${activo}` : "/api/distribuidores";
  const res = await fetchConCache(url, {}, 180000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ListarPedidos(distribuidorId = null, estado = null) {
  const params = new URLSearchParams();
  if (distribuidorId) params.append("distribuidor_id", distribuidorId);
  if (estado) params.append("estado", estado);

  const res = await fetchConCache(`/api/distribuidores/pedidos?${params.toString()}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerPedidoDetalle(pedidoId) {
  const res = await fetchConCache(`/api/distribuidores/pedidos/${pedidoId}`, {}, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearPedidoDistribuidor(datos) {
  const sid = Number(datos?.IdSucursal || datos?.id_sucursal) || 1;
  const res = await fetch(`/api/distribuidores/pedidos?sucursal=${sid}&id_sucursal=${sid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...datos, IdSucursal: sid, id_sucursal: sid }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/distribuidores");
  return await res.json();
}

export async function AjustarPedidoKevin(pedidoId, datosAjuste) {
  const res = await fetch(`/api/distribuidores/pedidos/${pedidoId}/ajuste-kevin`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datosAjuste),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/distribuidores");
  return await res.json();
}

export async function SubirBoletaPago(pedidoId, idComprobanteArchivo) {
  const res = await fetch(`/api/distribuidores/pedidos/${pedidoId}/comprobante`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_comprobante_archivo: idComprobanteArchivo }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/distribuidores");
  return await res.json();
}

export async function AprobarDespachoKevin(pedidoId, { observacion = "" } = {}) {
  const res = await fetch(`/api/distribuidores/pedidos/${pedidoId}/aprobar-despacho`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ observacion }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/distribuidores");
  return await res.json();
}

export async function RegistrarPagoPedidoDistribuidor(pedidoId, datos) {
  const res = await fetch(`/api/distribuidores/pedidos/${pedidoId}/pagos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/distribuidores");
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function ListarPagosPedidoDistribuidor(pedidoId) {
  const res = await fetch(`/api/distribuidores/pedidos/${pedidoId}/pagos`);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}
