/**
 * Validador estricto de métodos de pago y comprobantes + generador de Plan de Pagos.
 * Regla de negocio:
 * - EFECTIVO no exige comprobante fotográfico.
 * - QR / Transferencia (unificado: QR_TRANSFERENCIA, QR, TRANSFERENCIA) exige foto/comprobante adjunto.
 * - En MIXTO, si el monto de QR / Transferencia > 0, también exige foto/comprobante adjunto.
 */

export function esMetodoDigital(metodoPago) {
  const m = String(metodoPago || "").trim().toUpperCase();
  return (
    m === "QR_TRANSFERENCIA" ||
    m === "QR / TRANSFERENCIA" ||
    m === "QR" ||
    m === "TRANSFERENCIA"
  );
}

export function formatearEtiquetaMetodoPago(metodoPago) {
  const m = String(metodoPago || "").trim().toUpperCase();
  if (esMetodoDigital(m)) return "QR / Transferencia";
  if (m === "EFECTIVO") return "Efectivo";
  if (m === "MIXTO") return "Mixto";
  if (m === "CREDITO") return "Crédito";
  return metodoPago || "Efectivo";
}

export function validarPagoComprobante(metodoPago, comprobante, opciones = {}) {
  const m = String(metodoPago || "").trim().toUpperCase();
  const tieneComprobante = Boolean(
    comprobante &&
      (typeof comprobante === "string"
        ? comprobante.trim().length > 0
        : comprobante.uri || comprobante.base64 || comprobante.id)
  );

  if (esMetodoDigital(m)) {
    if (!tieneComprobante) {
      return {
        valido: false,
        error: "Los pagos por QR / Transferencia requieren capturar foto del comprobante.",
      };
    }
  }

  if (m === "MIXTO") {
    const montoDigital = Number(
      opciones.montoQrTransferencia ??
        opciones.monto_qr_transferencia ??
        opciones.montoDigital ??
        0
    );
    if (montoDigital > 0 && !tieneComprobante) {
      return {
        valido: false,
        error: "En pago Mixto con monto QR / Transferencia mayor a 0, la foto del comprobante es obligatoria.",
      };
    }
  }

  return { valido: true, error: null };
}

/**
 * Calcula la vista previa exacta del Plan de Pagos para un crédito.
 * Distribuye el saldo en N cuotas espaciadas uniformemente dentro del plazo en días.
 */
export function calcularPlanPagosPreview({
  saldo = 0,
  cuotas = 1,
  plazoDias = 15,
  fechaBase = null,
} = {}) {
  const saldoNum = Math.max(0, Math.round(Number(saldo || 0) * 100) / 100);
  const numCuotas = Math.max(1, Math.min(24, parseInt(cuotas, 10) || 1));
  const diasTotales = Math.max(1, parseInt(plazoDias, 10) || 15);

  if (saldoNum <= 0) return [];

  const baseDate = fechaBase ? new Date(fechaBase) : new Date();
  const montoBase = Math.floor((saldoNum / numCuotas) * 100) / 100;
  const plan = [];
  let acumulado = 0;

  for (let i = 1; i <= numCuotas; i++) {
    const diasOffset = Math.max(1, Math.round((diasTotales / numCuotas) * i));
    const fechaCuota = new Date(baseDate.getTime());
    fechaCuota.setDate(fechaCuota.getDate() + diasOffset);

    const anio = fechaCuota.getFullYear();
    const mes = String(fechaCuota.getMonth() + 1).padStart(2, "0");
    const dia = String(fechaCuota.getDate()).padStart(2, "0");

    const monto =
      i === numCuotas
        ? Math.round((saldoNum - acumulado) * 100) / 100
        : montoBase;
    acumulado = Math.round((acumulado + monto) * 100) / 100;

    plan.push({
      numero_cuota: i,
      fecha_programada: `${anio}-${mes}-${dia}`,
      monto,
    });
  }

  return plan;
}

export default {
  esMetodoDigital,
  formatearEtiquetaMetodoPago,
  validarPagoComprobante,
  calcularPlanPagosPreview,
};
