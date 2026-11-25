/**
 * Helper único para resolver la ruta real de Contabilidad > Aprobaciones por rol.
 * Evita enlaces a /admin/aprobaciones, /admin/despachos o rutas inexistentes (404).
 */
export function resolverRutaAprobacionesContabilidad({
  esAdmin = false,
  idRol = null,
  tab = null,
  sucursal = null,
  asignacion = null,
  foco = null,
} = {}) {
  const rolNum = Number(idRol);
  let base = null;

  if (esAdmin || rolNum === 3) {
    base = "/contabilidad/aprobaciones";
  } else if (rolNum === 4) {
    base = "/contador/aprobaciones";
  }

  if (!base) return null;

  const params = new URLSearchParams();
  if (sucursal && sucursal !== "todas") params.set("sucursal", String(sucursal));
  if (asignacion) params.set("asignacion", String(asignacion));
  if (tab) params.set("tab", String(tab));
  if (foco) params.set("foco", String(foco));

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
