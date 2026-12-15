import { manejarErrorBackend } from "@/utils/validators";
import { fetchConCache, invalidarCache } from "@/lib/api-cache";

const PREFIX = "/api/contabilidad-general";

function _qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "" && v !== "todas" && v !== "TODOS") {
      sp.append(k, String(v));
    }
  });
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function _sucursalParam(idSucursal) {
  return idSucursal && idSucursal !== "todas" ? idSucursal : null;
}

// ==========================================
// GESTIONES FISCALES Y PERIODOS CONTABLES
// ==========================================
export async function ObtenerGestiones(forceRefresh = false) {
  const res = await fetchConCache(`${PREFIX}/gestiones`, { forceRefresh }, 45000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearGestion(datos) {
  const res = await fetch(`${PREFIX}/gestiones`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function ActivarGestionDefecto(idGestion) {
  const res = await fetch(`${PREFIX}/gestiones/${idGestion}/activar-defecto`, { method: "POST" });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function CambiarEstadoPeriodo(idPeriodo, estado) {
  const res = await fetch(`${PREFIX}/periodos/${idPeriodo}/estado?estado=${encodeURIComponent(estado)}`, {
    method: "PATCH",
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function CerrarGestion(idGestion, datos) {
  const res = await fetch(`${PREFIX}/gestiones/${idGestion}/cierre`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

// ==========================================
// PLAN DE CUENTAS Y CONFIGURACIÓN
// ==========================================
export async function ObtenerPlanCuentas({ soloActivas = false, soloMovimiento = false, forceRefresh = false } = {}) {
  const q = _qs({ solo_activas: soloActivas, solo_movimiento: soloMovimiento });
  const res = await fetchConCache(`${PREFIX}/plan-cuentas${q}`, { forceRefresh }, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearCuentaContable(datos) {
  const res = await fetch(`${PREFIX}/plan-cuentas`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function ActualizarCuentaContable(idCuenta, datos) {
  const res = await fetch(`${PREFIX}/plan-cuentas/${idCuenta}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function ObtenerConfiguracionCuentas(forceRefresh = false) {
  const res = await fetchConCache(`${PREFIX}/configuracion-cuentas`, { forceRefresh }, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ActualizarConfiguracionCuenta(clave, idCuentaContable) {
  const res = await fetch(`${PREFIX}/configuracion-cuentas/${encodeURIComponent(clave)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ IdCuentaContable: Number(idCuentaContable) }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

// ==========================================
// ASIENTOS CONTABLES Y LIBRO DIARIO
// ==========================================
export async function ListarAsientos({
  idGestion,
  idPeriodo,
  idSucursal,
  fechaInicio,
  fechaFin,
  tipoComprobante,
  estado,
  origenModulo,
  busqueda,
  limit = 25,
  offset = 0,
  forceRefresh = false,
} = {}) {
  const q = _qs({
    id_gestion: idGestion,
    id_periodo: idPeriodo,
    id_sucursal: _sucursalParam(idSucursal),
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    tipo_comprobante: tipoComprobante,
    estado,
    origen_modulo: origenModulo,
    busqueda,
    limit,
    offset,
  });
  const res = await fetchConCache(`${PREFIX}/asientos${q}`, { forceRefresh }, 20000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerAsientoPorId(idAsiento) {
  const res = await fetch(`${PREFIX}/asientos/${idAsiento}`);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearAsientoManual(datos) {
  const res = await fetch(`${PREFIX}/asientos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function ContabilizarBorrador(idAsiento) {
  const res = await fetch(`${PREFIX}/asientos/${idAsiento}/contabilizar`, { method: "POST" });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function RevertirAsiento(idAsiento, motivo, fechaReversion = null) {
  const res = await fetch(`${PREFIX}/asientos/${idAsiento}/revertir`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ Motivo: motivo, FechaReversion: fechaReversion || null }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

export async function GenerarAsientosHistoricos(idSucursal = null) {
  const res = await fetch(`${PREFIX}/asientos/generar-historicos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ IdSucursal: _sucursalParam(idSucursal) ? Number(idSucursal) : null }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache(PREFIX);
  return await res.json();
}

// ==========================================
// LIBRO MAYOR, SUMAS Y SALDOS, EE.FF. Y RCV
// ==========================================
export async function ObtenerLibroMayor({ idCuenta, idGestion, fechaInicio, fechaFin, idSucursal, forceRefresh = false }) {
  const q = _qs({
    id_cuenta: idCuenta,
    id_gestion: idGestion,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    id_sucursal: _sucursalParam(idSucursal),
  });
  const res = await fetchConCache(`${PREFIX}/libro-mayor${q}`, { forceRefresh }, 25000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerSumasYSaldos({ idGestion, idPeriodo, fechaInicio, fechaFin, idSucursal, forceRefresh = false } = {}) {
  const q = _qs({
    id_gestion: idGestion,
    id_periodo: idPeriodo,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    id_sucursal: _sucursalParam(idSucursal),
  });
  const res = await fetchConCache(`${PREFIX}/sumas-saldos${q}`, { forceRefresh }, 25000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerEstadosFinancieros({ idGestion, idPeriodo, fechaCorte, fechaInicio, idSucursal, forceRefresh = false } = {}) {
  const q = _qs({
    id_gestion: idGestion,
    id_periodo: idPeriodo,
    fecha_corte: fechaCorte,
    fecha_inicio: fechaInicio,
    id_sucursal: _sucursalParam(idSucursal),
  });
  const res = await fetchConCache(`${PREFIX}/estados-financieros${q}`, { forceRefresh }, 25000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerAuxiliarRCV({ tipo = "VENTAS", fechaInicio, fechaFin, idSucursal, forceRefresh = false } = {}) {
  const q = _qs({
    tipo,
    fecha_inicio: fechaInicio,
    fecha_fin: fechaFin,
    id_sucursal: _sucursalParam(idSucursal),
  });
  const res = await fetchConCache(`${PREFIX}/auxiliar-rcv${q}`, { forceRefresh }, 25000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

// ==========================================
// DESCARGAS OFICIALES PDF / EXCEL
// ==========================================
export async function DescargarReporteContable(tipoReporte, formato = "pdf", filtros = {}) {
  const q = _qs({
    formato,
    id_gestion: filtros.idGestion,
    id_periodo: filtros.idPeriodo,
    id_cuenta: filtros.idCuenta,
    id_asiento: filtros.idAsiento,
    tipo_rcv: filtros.tipoRcv,
    fecha_inicio: filtros.fechaInicio,
    fecha_fin: filtros.fechaFin,
    fecha_corte: filtros.fechaCorte,
    id_sucursal: _sucursalParam(filtros.idSucursal),
  });
  const res = await fetch(`${PREFIX}/exportar/${tipoReporte}${q}`);
  if (!res.ok) await manejarErrorBackend(res);
  const blob = await res.blob();
  const ext = formato === "pdf" ? "pdf" : "xlsx";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `blanquita_${tipoReporte}_${new Date().toISOString().slice(0, 10)}.${ext}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
