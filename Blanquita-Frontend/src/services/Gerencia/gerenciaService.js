import { manejarErrorBackend } from "@/utils/validators";
import { fetchConCache, invalidarCache } from "@/lib/api-cache";

// ==========================================
// SERVICIOS GERENCIALES - DON OSVALDO (FASE 4)
// ==========================================

export async function BuscarReporteGlobal(codigo, idSucursal = null, options = {}) {
  if (!codigo) return null;
  const params = new URLSearchParams();
  params.append("codigo", codigo);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", idSucursal);
  const res = await fetch(`/api/gerencia/buscar-reporte?${params.toString()}`, {
    signal: options?.signal,
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerDashboardEjecutivo(
  idSucursal = null,
  { dias = 7, forceRefresh = false } = {}
) {
  const params = new URLSearchParams();
  params.append("dias", String(dias || 7));
  if (idSucursal && idSucursal !== "todas") {
    params.append("id_sucursal", String(idSucursal));
  }
  const res = await fetchConCache(
    `/api/gerencia/dashboard-ejecutivo?${params.toString()}`,
    { forceRefresh },
    60000
  );
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerAdminDashboardResumen(
  idSucursal = null,
  { forceRefresh = false } = {}
) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${idSucursal}` : "";
  const res = await fetchConCache(`/api/gerencia/admin-resumen${query}`, { forceRefresh }, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerKPIsEjecutivos(
  idSucursal = null,
  { forceRefresh = false } = {}
) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${idSucursal}` : "";
  const res = await fetchConCache(`/api/gerencia/kpis-ejecutivos${query}`, { forceRefresh }, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function FirmarDocumentoGerencial(datos) {
  const res = await fetch("/api/gerencia/firmar-documento", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/gerencia");
  return await res.json();
}

export async function ListarFirmasHistorial(
  limit = 30,
  { forceRefresh = false } = {}
) {
  const res = await fetchConCache(
    `/api/gerencia/firmas-historial?limit=${limit}`,
    { forceRefresh },
    60000
  );
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ListarBancosReferenciales({ forceRefresh = false } = {}) {
  const res = await fetchConCache("/api/gerencia/bancos-referenciales", { forceRefresh }, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ConciliarBancoReferencial(idCuenta, datos) {
  const res = await fetch(`/api/gerencia/bancos-referenciales/${idCuenta}/conciliar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/gerencia");
  return await res.json();
}

export async function ObtenerReporteConsolidadoPlanta({ forceRefresh = false } = {}) {
  const res = await fetchConCache(
    "/api/gerencia/reporte-consolidado-planta",
    { forceRefresh },
    120000
  );
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}


// ==========================================
// ANALITICA GERENCIAL CONSOLIDADA (VISTAS SQL)
// ==========================================

function _buildAnaliticaParams({ fechaInicio, fechaFin, idSucursal, forceRefresh = false } = {}) {
  const params = new URLSearchParams();
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", String(idSucursal));
  if (forceRefresh) params.append("force_refresh", "true");
  return params.toString();
}

export async function ObtenerAnaliticaTab(tab, filtros = {}) {
  const qs = _buildAnaliticaParams(filtros);
  const url = `/api/gerencia/analitica/${tab}${qs ? `?${qs}` : ""}`;
  const res = await fetchConCache(url, { forceRefresh: Boolean(filtros.forceRefresh) }, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export function ConstruirUrlExportarAnalitica(tipo, { fechaInicio, fechaFin, idSucursal } = {}) {
  const params = new URLSearchParams();
  params.append("tipo", tipo);
  if (fechaInicio) params.append("fecha_inicio", fechaInicio);
  if (fechaFin) params.append("fecha_fin", fechaFin);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", String(idSucursal));
  return `/api/gerencia/analitica/exportar?${params.toString()}`;
}
