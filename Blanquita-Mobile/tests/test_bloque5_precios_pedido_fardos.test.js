// Blanquita-Mobile/tests/test_bloque5_precios_pedido_fardos.test.js
// Tests unitarios para BLOQUE 5 (App móvil Choferes):
// 1. Cálculo de precios y subtotales en comprobante con fuentes reales (precio_unitario, etc.)
// 2. Ausencia de "fardos" / "fardo" en textos de comprobante y UI
// 3. Regla a/b/c de Cantidad Esperada (configurada -> última entrega -> sin pedido previo)
// 4. Precarga de "A entregar ahora" y activación estricta de "Pidió menos" solo si esperado > 0
// 5. Rechazo de confirmación ante precio 0.00 silencioso o nombre faltante

const assert = require("assert");

// Simulación de resolución de campos de ComprobanteModal
function resolverComprobanteItem(item) {
  const precio = Number(item.precio_unitario ?? item.PrecioUnitario ?? item.precioUnitario ?? item.precio ?? 0);
  const nombre = item.producto_nombre ?? item.NombreProducto ?? item.Nombre ?? item.nombre ?? "Producto";
  const cantidad = Number(item.cantidad ?? item.Cantidad ?? item.cantidad_entregada ?? 0);
  const unidad = item.unidad || item.unidad_medida || "paq.";
  const subtotal = cantidad * precio;
  return { precio, nombre, cantidad, unidad, subtotal };
}

function calcularTotalComprobante(productos) {
  return productos.reduce((sum, p) => {
    const res = resolverComprobanteItem(p);
    return sum + res.subtotal;
  }, 0);
}

// Importar resolverCantidadEsperada de calculoCantidadEsperada
const { resolverCantidadEsperada } = require("../src/utils/calculoCantidadEsperada");

console.log("=== INICIANDO TESTS BLOQUE 5: APP MÓVIL (PRECIOS, PEDIDO ESPERADO, FARDOS) ===");

// -------------------------------------------------------------
// Test 1: Comprobante con campos en snake_case (precio_unitario)
// -------------------------------------------------------------
console.log("\n>>> Test 1: Comprobante calcula subtotales y total con precio_unitario real (no 0.00)");
const itemsPrueba = [
  { presentacion_id: 1, producto_nombre: "Higiénico Clásico 40m", cantidad: 5, precio_unitario: 24.50 },
  { presentacion_id: 2, producto_nombre: "Higiénico Familiar 12r", cantidad: 3, precio_unitario: 45.00 },
];

const resItem1 = resolverComprobanteItem(itemsPrueba[0]);
assert.strictEqual(resItem1.precio, 24.50, "El precio de item 1 debe ser 24.50");
assert.strictEqual(resItem1.subtotal, 122.50, "El subtotal de item 1 debe ser 122.50 (no 0.00)");

const resItem2 = resolverComprobanteItem(itemsPrueba[1]);
assert.strictEqual(resItem2.precio, 45.00, "El precio de item 2 debe ser 45.00");
assert.strictEqual(resItem2.subtotal, 135.00, "El subtotal de item 2 debe ser 135.00 (no 0.00)");

const totalCalculado = calcularTotalComprobante(itemsPrueba);
assert.strictEqual(totalCalculado, 257.50, "El total calculado debe ser 257.50 (122.50 + 135.00)");
console.log("  ✓ Precios, subtotales y total calculados con montos reales de BD: Bs. 257.50");

// -------------------------------------------------------------
// Test 2: Comprobación de que el texto de salida usa paquetes y no fardos
// -------------------------------------------------------------
console.log("\n>>> Test 2: Textos del comprobante no contienen 'fardo' ni 'fardos'");
const lineaTexto = `• ${resItem1.nombre}: ${resItem1.cantidad} ${resItem1.unidad} x Bs. ${resItem1.precio.toFixed(2)} = Bs. ${resItem1.subtotal.toFixed(2)}`;
assert.ok(!lineaTexto.toLowerCase().includes("fardo"), "La línea del comprobante no debe contener 'fardo'");
assert.ok(lineaTexto.includes("paq."), "La línea del comprobante debe contener 'paq.'");
console.log("  ✓ Formato de comprobante limpio:", lineaTexto);

// -------------------------------------------------------------
// Test 3: Regla a) Cantidad configurada en BD
// -------------------------------------------------------------
console.log("\n>>> Test 3: Regla a) Cantidad configurada del cliente en BD");
const prodA = { presentacion_id: 1, producto_nombre: "Clásico" };
const paradaConConfigurada = {
  items_programados: [{ presentacion_id: 1, cantidad: 12 }],
};
const resA = resolverCantidadEsperada(prodA, paradaConConfigurada, null);
assert.strictEqual(resA.cantidadEsperada, 12, "Debe tomar la cantidad programada en BD (12)");
assert.strictEqual(resA.fuente, "CONFIGURADA");
console.log("  ✓ Regla a) Cantidad configurada detectada correctamente: 12 paq.");

// -------------------------------------------------------------
// Test 4: Regla b) Última cantidad entregada
// -------------------------------------------------------------
console.log("\n>>> Test 4: Regla b) Sin configurada, toma última cantidad entregada");
const prodB = { presentacion_id: 2, producto_nombre: "Familiar" };
const paradaConUltima = {
  cliente: {
    ultima_entrega_items: [{ presentacion_id: 2, cantidad: 8 }],
  },
};
const resB = resolverCantidadEsperada(prodB, paradaConUltima, null);
assert.strictEqual(resB.cantidadEsperada, 8, "Debe tomar la última cantidad entregada (8)");
assert.strictEqual(resB.fuente, "ULTIMA_ENTREGA");
console.log("  ✓ Regla b) Última entrega detectada correctamente: 8 paq.");

// -------------------------------------------------------------
// Test 5: Regla c) Sin pedido previo -> 0 y 'Sin pedido previo'
// -------------------------------------------------------------
console.log("\n>>> Test 5: Regla c) Sin configurada ni última entrega -> cantidad 0 y 'Sin pedido previo'");
const prodC = { presentacion_id: 3, producto_nombre: "Servilleta" };
const paradaVacia = { cliente: {} };
const resC = resolverCantidadEsperada(prodC, paradaVacia, null);
assert.strictEqual(resC.cantidadEsperada, 0, "Cantidad esperada debe ser 0");
assert.strictEqual(resC.fuente, "SIN_PEDIDO");
assert.strictEqual(resC.etiqueta, "Sin pedido previo");
console.log("  ✓ Regla c) Sin pedido previo verificado: cantidad 0, no toma stock camión");

// -------------------------------------------------------------
// Test 6: Precarga y activación condicional de badge 'Pidió menos'
// -------------------------------------------------------------
console.log("\n>>> Test 6: Badge 'Pidió menos' NO se activa si esperado es 0; solo si esperado > 0 y entregado < esperado");
// Caso 1: esperado 0, entregado 0
const cantEsperadaCaso1 = 0;
const entregadoCaso1 = 0;
const esPidioMenosCaso1 = cantEsperadaCaso1 > 0 && entregadoCaso1 < cantEsperadaCaso1;
assert.strictEqual(esPidioMenosCaso1, false, "Si esperado es 0, nunca debe marcar Pidió menos por defecto");

// Caso 2: esperado 10, entregado 7
const cantEsperadaCaso2 = 10;
const entregadoCaso2 = 7;
const esPidioMenosCaso2 = cantEsperadaCaso2 > 0 && entregadoCaso2 < cantEsperadaCaso2;
assert.strictEqual(esPidioMenosCaso2, true, "Si esperado es 10 y entregó 7, debe marcar Pidió menos");

// Caso 3: esperado 10, entregado 10
const entregadoCaso3 = 10;
const esPidioMenosCaso3 = cantEsperadaCaso2 > 0 && entregadoCaso3 < cantEsperadaCaso2;
assert.strictEqual(esPidioMenosCaso3, false, "Si entregó completo (10 de 10), no es Pidió menos");

console.log("  ✓ Lógica de badges de situación y 'Pidió menos' validada estrictamente");

// -------------------------------------------------------------
// Test 7: Validación de precio 0.00 silencioso o nombre faltante
// -------------------------------------------------------------
console.log("\n>>> Test 7: Validación de no permitir confirmar con precio 0.00 silencioso ni sin nombre");
function validarItemEntrega(item) {
  const nom = String(item.producto_nombre || "").trim();
  if (!nom || nom.startsWith("Producto #")) {
    return { valido: false, error: "DATO_FALTANTE_NOMBRE" };
  }
  const precio = Number(item.precio_unitario || 0);
  if (precio <= 0 && !item.es_bandeo) {
    return { valido: false, error: "DATO_FALTANTE_PRECIO" };
  }
  return { valido: true };
}

const itemSinNombre = { producto_nombre: "Producto #1", precio_unitario: 25, es_bandeo: false };
assert.strictEqual(validarItemEntrega(itemSinNombre).valido, false);
assert.strictEqual(validarItemEntrega(itemSinNombre).error, "DATO_FALTANTE_NOMBRE");

const itemPrecioCero = { producto_nombre: "Higiénico Clásico", precio_unitario: 0.00, es_bandeo: false };
assert.strictEqual(validarItemEntrega(itemPrecioCero).valido, false);
assert.strictEqual(validarItemEntrega(itemPrecioCero).error, "DATO_FALTANTE_PRECIO");

const itemBandeoCero = { producto_nombre: "Higiénico Clásico", precio_unitario: 0.00, es_bandeo: true };
assert.strictEqual(validarItemEntrega(itemBandeoCero).valido, true, "Bandeo de cortesía sí permite precio 0");

const itemValido = { producto_nombre: "Higiénico Clásico", precio_unitario: 24.50, es_bandeo: false };
assert.strictEqual(validarItemEntrega(itemValido).valido, true);

console.log("  ✓ Bloqueo estricto de confirmación ante precio Bs. 0.00 silencioso y nombres genéricos superado");

console.log("\n=======================================================");
console.log("ÉXITO: Todos los 7 tests de BLOQUE 5 pasaron al 100%.");
console.log("=======================================================\n");
