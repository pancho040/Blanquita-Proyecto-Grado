import { manejarErrorBackend } from "@/utils/validators";
import { fetchConCache, invalidarCache } from "@/lib/api-cache";

export async function ObtenerInicioContableResumen({
  idSucursal = null,
  idCaja = 1,
  limitMovs = 7,
  forceRefresh = false,
} = {}) {
  const params = new URLSearchParams();
  if (idCaja) params.append("id_caja", idCaja);
  if (limitMovs) params.append("limit_movs", limitMovs);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", idSucursal);
  const res = await fetchConCache(
    `/api/tesoreria/inicio-resumen?${params.toString()}`,
    { forceRefresh },
    45000
  );
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export const ObtenerInicioTesoreriaResumen = ObtenerInicioContableResumen;

// ==========================================
// CUENTAS BANCARIAS
// ==========================================
export async function ObtenerCuentasBancarias(soloActivas = true) {
  const res = await fetchConCache(`/api/tesoreria/bancos?solo_activas=${soloActivas}`, {}, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerCuentasBancariasSimple() {
  const res = await fetchConCache("/api/tesoreria/bancos/simple", {}, 60000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearCuentaBancaria(datos) {
  const res = await fetch("/api/tesoreria/bancos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function ActualizarCuentaBancaria(idCuenta, datos) {
  const res = await fetch(`/api/tesoreria/bancos/${idCuenta}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

// ==========================================
// CATEGORÍAS DE MOVIMIENTO DE CAJA
// ==========================================
export async function ObtenerCategoriasCaja(tipo = null) {
  let url = "/api/tesoreria/categorias-caja";
  if (tipo) url += `?tipo=${tipo}`;
  const res = await fetchConCache(url, {}, 120000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

// ==========================================
// APERTURA, CIERRE Y ARQUEO DE CAJA
// ==========================================
export async function ObtenerCajas(limit = 20, offset = 0, idSucursal = null) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (idSucursal && idSucursal !== "todas") {
    params.append("id_sucursal", String(idSucursal));
    params.append("sucursal", String(idSucursal));
  }
  const res = await fetchConCache(`/api/tesoreria/cajas?${params.toString()}`, {}, 30000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerCajaActual(idSucursal = null) {
  // En pantalla operativa o consulta de caja física, asegurar siempre sede física resuelta (fallback a 1 Sucre)
  const sid = idSucursal && idSucursal !== "todas" ? idSucursal : "1";
  const query = `?sucursal=${sid}&id_sucursal=${sid}`;
  const res = await fetchConCache(`/api/tesoreria/cajas/actual${query}`, {}, 15000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function AperturarCaja(datos, idSucursal = null) {
  const sid = Number(datos?.IdSucursal || datos?.id_sucursal || idSucursal) || 1;
  const res = await fetch(`/api/tesoreria/cajas/apertura?sucursal=${sid}&id_sucursal=${sid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...datos, IdSucursal: sid, id_sucursal: sid }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function CerrarCaja(datos, idSucursal = null) {
  const sid = Number(datos?.IdSucursal || datos?.id_sucursal || idSucursal) || 1;
  const res = await fetch(`/api/tesoreria/cajas/cierre?sucursal=${sid}&id_sucursal=${sid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...datos, IdSucursal: sid, id_sucursal: sid }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

// ==========================================
// MOVIMIENTOS DE CAJA / LIBRO DIARIO
// ==========================================
export async function ObtenerMovimientosCaja({
  idAperturaCierre = null,
  tipo = null,
  idCategoria = null,
  idCuentaBancaria = null,
  idCliente = null,
  idChofer = null,
  idUsuario = null,
  metodoPago = null,
  origenModulo = null,
  fechaDesde = null,
  fechaHasta = null,
  busqueda = "",
  limit = 25,
  offset = 0,
  page = 1,
  idSucursal = null,
} = {}) {
  const params = new URLSearchParams();
  if (idAperturaCierre) params.append("id_apertura_cierre", idAperturaCierre);
  if (tipo && tipo !== "TODOS") params.append("tipo", tipo);
  if (idCategoria) params.append("id_categoria", idCategoria);
  if (idCuentaBancaria) params.append("id_cuenta_bancaria", idCuentaBancaria);
  if (idCliente && idCliente !== "TODOS") params.append("id_cliente", idCliente);
  if (idChofer && idChofer !== "TODOS") params.append("id_chofer", idChofer);
  if (idUsuario && idUsuario !== "TODOS") params.append("id_usuario", idUsuario);
  if (metodoPago && metodoPago !== "TODOS") params.append("metodo_pago", metodoPago);
  if (origenModulo && origenModulo !== "TODOS") params.append("origen_modulo", origenModulo);
  if (fechaDesde) params.append("fecha_desde", fechaDesde);
  if (fechaHasta) params.append("fecha_hasta", fechaHasta);
  if (busqueda) params.append("busqueda", busqueda);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", idSucursal);
  params.append("limit", limit);
  params.append("offset", offset);
  if (page) params.append("page", page);

  const res = await fetchConCache(`/api/tesoreria/movimientos?${params.toString()}`, {}, 15000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerDetalleMovimientoCaja(idMovimiento) {
  const res = await fetchConCache(`/api/tesoreria/movimientos/${idMovimiento}/detalle`, {}, 15000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function RegistrarMovimientoCaja(datos) {
  const res = await fetch("/api/tesoreria/movimientos", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

// ==========================================
// SOLICITUDES DE CAJA CHICA (SC) Y KPIS
// ==========================================
export async function ObtenerCajaChicaKpis() {
  const res = await fetchConCache("/api/tesoreria/caja-chica-kpis", {}, 20000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ObtenerSolicitudesCajaChica({
  estado = null,
  solicitante = null,
  idUsuarioSolicitante = null,
  busqueda = "",
  fechaDesde = null,
  fechaHasta = null,
  limit = 25,
  offset = 0,
  page = 1,
  idSucursal = null,
} = {}) {
  const params = new URLSearchParams();
  if (estado && estado !== "TODOS") params.append("estado", estado);
  if (solicitante) params.append("solicitante", solicitante);
  if (idUsuarioSolicitante && idUsuarioSolicitante !== "TODOS") {
    params.append("id_usuario_solicitante", idUsuarioSolicitante);
  }
  if (busqueda) params.append("busqueda", busqueda);
  if (fechaDesde) params.append("fecha_desde", fechaDesde);
  if (fechaHasta) params.append("fecha_hasta", fechaHasta);
  if (idSucursal && idSucursal !== "todas") params.append("id_sucursal", idSucursal);
  params.append("limit", limit);
  params.append("offset", offset);
  if (page) params.append("page", page);

  const res = await fetchConCache(`/api/tesoreria/solicitudes-caja-chica?${params.toString()}`, {}, 15000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function CrearSolicitudCajaChica(datos) {
  const sid = Number(datos?.IdSucursal || datos?.id_sucursal) || 1;
  const idUsrSol = datos?.id_usuario_solicitante ?? datos?.IdUsuarioSolicitante ?? null;
  const payload = {
    ...datos,
    IdSucursal: sid,
    id_sucursal: sid,
    ...(idUsrSol ? { id_usuario_solicitante: Number(idUsrSol) } : {}),
  };
  const res = await fetch(`/api/tesoreria/solicitudes-caja-chica?sucursal=${sid}&id_sucursal=${sid}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function AprobarSolicitudCajaChica(idSolicitud, datos = {}) {
  const res = await fetch(`/api/tesoreria/solicitudes-caja-chica/${idSolicitud}/aprobar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function RechazarSolicitudCajaChica(idSolicitud, datos) {
  const res = await fetch(`/api/tesoreria/solicitudes-caja-chica/${idSolicitud}/rechazar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function DescargarSolicitudCajaChica(idSolicitud, datos) {
  const res = await fetch(`/api/tesoreria/solicitudes-caja-chica/${idSolicitud}/descargar`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

// ==========================================
// KPIS Y DASHBOARD
// ==========================================
export async function ObtenerDashboardKPIs(idSucursal = null) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${idSucursal}` : "";
  const res = await fetchConCache(`/api/tesoreria/dashboard-kpis${query}`, {}, 20000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

// ==========================================
// FASE 3: CAJA CHICA OPERATIVA & GERENCIA (SUBAGENTE E)
// ==========================================

export async function EntregarFondosCajaChica(idSolicitud, datos) {
  const res = await fetch(`/api/tesoreria/caja-chica/${idSolicitud}/entregar-fondos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function SubirComprobanteCajaChica(archivo, idSolicitud = null) {
  const formData = new FormData();
  formData.append("archivo", archivo);
  if (idSolicitud) {
    formData.append("id_solicitud", idSolicitud);
  }
  const res = await fetch("/api/tesoreria/caja-chica/subir-comprobante", {
    method: "POST",
    body: formData,
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function RendirGastoCajaChica(idSolicitud, datos) {
  const res = await fetch(`/api/tesoreria/caja-chica/${idSolicitud}/rendir`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function ResolverAprobacionGerencial(idSolicitud, datos) {
  const res = await fetch(`/api/tesoreria/caja-chica/${idSolicitud}/resolver-gerencia`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  return await res.json();
}

export async function ImprimirValeCajaChica(idSolicitud) {
  const res = await fetch(`/api/tesoreria/caja-chica/${idSolicitud}/imprimir`);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ListarPendientesGerencia(idSucursal = null) {
  const query = idSucursal && idSucursal !== "todas" ? `?id_sucursal=${idSucursal}` : "";
  const res = await fetchConCache(`/api/tesoreria/caja-chica/pendientes-gerencia${query}`, {}, 10000);
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

// ==========================================
// REINTEGROS DE STOCK — PASO 2 (CONTABILIDAD)
// ==========================================
export async function ListarReintegrosStockContabilidad(
  sucursal = null,
  { idChofer = null, estado = "APROBADO_DESPACHO", forceRefresh = false } = {}
) {
  const params = new URLSearchParams();
  if (estado && estado !== "TODOS") params.append("estado", estado);
  if (sucursal && sucursal !== "todas") params.append("id_sucursal", String(sucursal));
  if (idChofer && idChofer !== "TODOS") params.append("id_chofer", String(idChofer));
  const res = await fetchConCache(
    `/api/logistica/reintegros-stock?${params.toString()}`,
    { forceRefresh },
    15000
  );
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function AprobarReintegroStockContabilidad(idReintegro, datos = {}) {
  const res = await fetch(`/api/logistica/reintegros-stock/${idReintegro}/aprobar-contabilidad`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/logistica");
  invalidarCache("/api/tesoreria");
  return await res.json();
}
