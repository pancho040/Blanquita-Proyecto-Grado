/**
 * Formateador canónico de moneda y números para Papelera Blanquita ERP (Bolivia).
 * Estándar único en todo el sistema: "Bs. 1.234,50" (es-BO, separador de miles ".", decimal ",").
 */

export function formatearNumero(valor, decimales = 0) {
  const num = typeof valor === "string" ? parseFloat(valor) : Number(valor);
  if (!Number.isFinite(num)) {
    return decimales > 0 ? (0).toLocaleString("es-BO", { minimumFractionDigits: decimales, maximumFractionDigits: decimales }) : "0";
  }
  return num.toLocaleString("es-BO", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  });
}

export function formatearMoneda(valor, moneda = "BOB") {
  const num = typeof valor === "string" ? parseFloat(valor) : Number(valor);
  const seguro = Number.isFinite(num) ? num : 0;
  const prefijo = moneda === "USD" ? "$us" : "Bs.";
  const monto = seguro.toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${prefijo} ${monto}`;
}

export function formatearMontoSinPrefijo(valor) {
  const num = typeof valor === "string" ? parseFloat(valor) : Number(valor);
  const seguro = Number.isFinite(num) ? num : 0;
  return seguro.toLocaleString("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
