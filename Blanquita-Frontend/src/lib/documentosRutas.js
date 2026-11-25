export const MODULO_POR_TIPO_REPORTE = {
  FLUJO_CAJA: "Contabilidad",
  ARQUEO_CAJA: "Contabilidad",
  CAJA_CHICA: "Contabilidad",
  PAGO_TESORERIA: "Contabilidad",
  CONCILIACION_BANCARIA: "Contabilidad",
  CxC: "Contabilidad",
  CxP: "Contabilidad",
  VENTA_ENTREGA: "Logistica",
  COBRO: "Logistica",
  CIERRE_RUTA: "Logistica",
  SALIDA_CARGA: "Logistica",
  SOLICITUD_DESPACHO: "Logistica",
  PLANILLA: "RRHH",
  PLANILLA_SUELDOS: "RRHH",
  REPORTE_RRHH: "RRHH",
};

export function resolverModuloPorTipo(tipoReporte, moduloExplicito = null) {
  if (moduloExplicito) return moduloExplicito;
  const key = String(tipoReporte || "").trim().toUpperCase();
  return MODULO_POR_TIPO_REPORTE[key] || "Contabilidad";
}

export function obtenerRutaReportesModulo(modulo, usuario) {
  const esAdmin = Boolean(usuario?.IsAdmin) || Number(usuario?.IdRol) === 3;
  const idRol = Number(usuario?.IdRol || 0);
  const mod = String(modulo || "").toLowerCase();

  if (mod === "rrhh") {
    return esAdmin ? "/admin/rrhh/reportes" : "/rrhh/reportes";
  }
  if (mod === "logistica") {
    return idRol === 5 && !esAdmin ? "/supervisor/reportes" : "/logistica/reportes";
  }
  if (mod === "planta") {
    return "/encargado/reportes/inicio";
  }
  return idRol === 4 && !esAdmin ? "/contador/reportes" : "/contabilidad/reportes";
}

export function obtenerRutaVisorDocumento({ id, tipoReporte = null, modulo = null, usuario = null }) {
  const modResuelto = resolverModuloPorTipo(tipoReporte, modulo);
  const baseReportes = obtenerRutaReportesModulo(modResuelto, usuario);
  if (baseReportes.endsWith("/inicio")) {
    return `/contabilidad/reportes/documentos/${id}`;
  }
  return `${baseReportes}/documentos/${id}`;
}
