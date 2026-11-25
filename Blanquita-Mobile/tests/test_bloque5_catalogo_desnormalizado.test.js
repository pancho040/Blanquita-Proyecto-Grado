const assert = require("assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(
  path.resolve(__dirname, "../src/screens/Ruta/RegistrarEntregaScreen.js"),
  "utf8"
);

// 1. Verifica que se prioriza el payload desnormalizado y luego el catálogo local
assert(
  src.includes("i.nombre_producto ||") && src.includes("itemCat?.nombre_producto"),
  "RegistrarEntregaScreen debe usar nombre_producto del payload primero y fallback al catálogo local"
);
assert(
  src.includes("i.codigo_presentacion || i.CodigoPresentacion"),
  "RegistrarEntregaScreen debe conservar codigo_presentacion"
);
assert(
  src.includes("i.unidad || i.tipo_contenedor || i.TipoContenedor"),
  "RegistrarEntregaScreen debe conservar unidad real sin hardcodear fardos"
);

// 2. Verifica que no bloquea con 'Dato Faltante en Catálogo' y muestra 'Sincroniza el catálogo' + botón Re-sincronizar
assert(
  !src.includes("Dato Faltante en Catálogo"),
  "No debe bloquear la entrega con 'Dato Faltante en Catálogo'"
);
assert(
  src.includes("Sincroniza el catálogo") && src.includes("Re-sincronizar"),
  "Debe mostrar advertencia 'Sincroniza el catálogo' con botón 'Re-sincronizar'"
);

console.log("[OK] test_bloque5_catalogo_desnormalizado.test.js pasó todas las aserciones.");
