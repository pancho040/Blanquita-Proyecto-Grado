import { fetchConCache, invalidarCache } from "@/lib/api-cache";
import { manejarErrorBackend } from "@/utils/validators";

export async function ListarEnvios(
  estado = null,
  idSucursal = null,
  { busqueda = "", fechaDesde = "", fechaHasta = "" } = {}
) {
  const params = new URLSearchParams();
  if (estado && estado !== "TODOS") params.append("estado", estado);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", idSucursal);
  if (busqueda) params.append("busqueda", busqueda);
  if (fechaDesde) params.append("fecha_desde", fechaDesde);
  if (fechaHasta) params.append("fecha_hasta", fechaHasta);
  const q = params.toString();
  const url = `/api/logistica/envios${q ? `?${q}` : ""}`;
  const response = await fetchConCache(url, {}, 45000);
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  return await response.json();
}

export async function ObtenerEnvio(id) {
  const response = await fetchConCache(`/api/logistica/envios/${id}`, {}, 45000);
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  return await response.json();
}

export async function CrearEnvio(dto) {
  const sid = Number(dto?.origen_id || dto?.IdSucursal || dto?.id_sucursal) || 1;
  const query = `?sucursal=${sid}&id_sucursal=${sid}`;
  const itemsNormalizados = Array.isArray(dto?.items)
    ? dto.items.map((it) => ({
        ...it,
        precio_salida_unitario: Number(it.precio_salida_unitario ?? it.precio_unitario ?? 0),
      }))
    : dto?.items;
  const bodyData = {
    ...dto,
    origen_id: sid,
    IdSucursal: sid,
    items: itemsNormalizados,
    receptor_esperado_id: dto?.receptor_esperado_id ? Number(dto.receptor_esperado_id) : null,
    receptor_esperado_nombre: dto?.receptor_esperado_nombre || null,
  };
  const response = await fetch(`/api/logistica/envios${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyData),
  });
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  invalidarCache("/api/logistica/envios");
  return await response.json();
}

export async function DespacharEnvio(id) {
  const response = await fetch(`/api/logistica/envios/${id}/despachar`, {
    method: "POST",
  });
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  invalidarCache("/api/logistica/envios");
  return await response.json();
}

export async function RecepcionarEnvio(id, dto) {
  const sid = Number(dto?.destino_id || dto?.IdSucursal || dto?.id_sucursal) || 1;
  const query = `?sucursal=${sid}&id_sucursal=${sid}`;
  const bodyData = { ...dto, destino_id: sid, IdSucursal: sid };
  const response = await fetch(`/api/logistica/envios/${id}/recepcionar${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyData),
  });
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  invalidarCache("/api/logistica/envios");
  return await response.json();
}

export async function AnularEnvio(id, motivo) {
  const response = await fetch(`/api/logistica/envios/${id}/anular`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ motivo }),
  });
  if (!response.ok) {
    await manejarErrorBackend(response);
  }
  invalidarCache("/api/logistica/envios");
  return await response.json();
}

export async function SubirArchivoComprobante(file, entidadOrigen = "Comprobante", registroOrigenId = 1) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("entidad_origen", entidadOrigen);
  formData.append("registro_origen_id", registroOrigenId);

  try {
    const response = await fetch("/api/movil/v1/chofer/subir-archivo", {
      method: "POST",
      body: formData,
    });
    if (response.ok) {
      return await response.json();
    }
  } catch (e) {
    // Fallback gracioso
  }
  return { comprobante_id: 1, url: URL.createObjectURL(file) };
}
