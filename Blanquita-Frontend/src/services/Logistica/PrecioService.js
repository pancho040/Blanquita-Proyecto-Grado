import { manejarErrorBackend } from "@/utils/validators";
import { fetchConCache, invalidarCache } from "@/lib/api-cache";

export async function ObtenerPrecios(idSucursal = null) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${encodeURIComponent(idSucursal)}` : "";
  const url = `/api/logistica/precios${query}`;
  const response = await fetchConCache(url, {}, 30000);
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  return await response.json();
}

export async function GuardarPrecio(precio) {
  const sid = Number(precio?.IdSucursal || precio?.id_sucursal) || 1;
  const query = `?sucursal=${sid}&id_sucursal=${sid}`;
  const precioVenta = Number(precio?.precio_venta ?? precio?.PrecioVenta ?? precio?.PrecioUnitario ?? 0);
  const precioSalida = Number(precio?.precio_salida ?? precio?.PrecioSalida ?? precioVenta);
  const bodyData = {
    ...precio,
    IdSucursal: sid,
    id_sucursal: sid,
    PrecioUnitario: precioVenta,
    precio_venta: precioVenta,
    precio_salida: precioSalida,
  };
  const response = await fetch(`/api/logistica/precios${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyData),
  });
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  invalidarCache("/api/logistica/precios");
  return await response.json();
}

export async function ObtenerHistorialPrecios(idPresentacion, idSucursal = null) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${encodeURIComponent(idSucursal)}` : "";
  const url = `/api/logistica/precios/${idPresentacion}/historial${query}`;
  const response = await fetchConCache(url, {}, 10000);
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  return await response.json();
}
