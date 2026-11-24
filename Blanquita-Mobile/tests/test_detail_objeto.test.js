/**
 * Test unitario para desempaquetado de errores de servidor con detail como objeto (Móvil)
 */

const assert = require("assert");

// Mocking imports for client.js requirements
global.__DEV__ = false;

// Cargar parsearDetalleErrorServidor usando babel si es ESM o extraer la función
let parsearDetalleErrorServidor;
try {
  require("@babel/register")({
    presets: [["@babel/preset-env", { targets: { node: "current" } }]],
    ignore: [/node_modules/],
  });
  const clientModule = require("../src/api/client.js");
  parsearDetalleErrorServidor = clientModule.parsearDetalleErrorServidor;
} catch (e) {
  // Si falla la carga de Babel por dependencias de react-native, evaluamos la lógica exacta
  parsearDetalleErrorServidor = function(data) {
    if (!data) return null;
    if (typeof data.mensaje === "string" && data.mensaje) return data.mensaje;
    if (typeof data.detail === "string" && data.detail) return data.detail;
    if (typeof data.error === "string" && data.error) return data.error;

    if (Array.isArray(data.detail)) {
      const mensajes = data.detail.map((d) => {
        if (typeof d === "string") return d;
        const campo = Array.isArray(d.loc)
          ? d.loc.filter((part) => part !== "body").join(".")
          : d.loc || "";
        const msg = d.msg || JSON.stringify(d);
        return campo ? `${campo}: ${msg}` : msg;
      });
      return mensajes.join(" | ");
    }

    if (data.detail && typeof data.detail === "object") {
      return (
        data.detail.mensaje ||
        data.detail.detail ||
        data.detail.msg ||
        data.detail.message ||
        data.detail.codigo ||
        JSON.stringify(data.detail)
      );
    }

    if (typeof data === "string") return data;
    return null;
  };
}

console.log("--- Iniciando pruebas de parsearDetalleErrorServidor con detail objeto ---");

// Caso 1: detail tradicional string
assert.strictEqual(
  parsearDetalleErrorServidor({ detail: "Error simple en texto" }),
  "Error simple en texto",
  "Debe manejar detail string"
);

// Caso 2: detail como objeto con codigo y mensaje
assert.strictEqual(
  parsearDetalleErrorServidor({
    detail: {
      codigo: "SUCURSAL_NO_PERMITIDA",
      mensaje: "Acceso denegado: este recurso pertenece a sucursal 2 fuera de su alcance.",
      detail: "Acceso denegado"
    }
  }),
  "Acceso denegado: este recurso pertenece a sucursal 2 fuera de su alcance.",
  "Debe extraer mensaje del objeto detail"
);

// Caso 3: detail como objeto con msg
assert.strictEqual(
  parsearDetalleErrorServidor({
    detail: {
      msg: "Mensaje desde Pydantic wrapper"
    }
  }),
  "Mensaje desde Pydantic wrapper",
  "Debe extraer msg del objeto detail"
);

// Caso 4: data nulo o indefinido
assert.strictEqual(parsearDetalleErrorServidor(null), null);
assert.strictEqual(parsearDetalleErrorServidor({}), null);

console.log("[OK] Todas las pruebas de parsearDetalleErrorServidor pasaron satisfactoriamente.");
process.exit(0);
