import assert from "node:assert/strict";
import { extraerIpCliente, obtenerHeadersProxy } from "../src/lib/proxy-helper.js";

// Helper mock para request
function crearRequestMock(headersObj = {}) {
  const map = new Map(Object.entries(headersObj).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    headers: {
      get(name) {
        return map.get(name.toLowerCase()) || null;
      }
    }
  };
}

console.log("Iniciando pruebas de proxy-helper.js...");

// Test 1: Entorno Vercel con x-vercel-forwarded-for legítimo
process.env.VERCEL = "1";
process.env.INTERNAL_PROXY_SECRET = "secreto_seguro_test_123";

const reqVercelValido = crearRequestMock({
  "x-vercel-forwarded-for": "200.105.210.5, 10.0.0.1",
  "x-forwarded-for": "attacker.spoofed.ip",
  "x-real-ip": "attacker.spoofed.ip2",
  "x-client-ip": "attacker.spoofed.ip3",
  "cf-connecting-ip": "attacker.spoofed.ip4"
});

const ipVercel = extraerIpCliente(reqVercelValido, "127.0.0.1");
assert.equal(ipVercel, "200.105.210.5", "Vercel debe tomar exclusivamente x-vercel-forwarded-for");

// Test 2: Entorno Vercel con headers falsificados y sin x-vercel-forwarded-for
const reqVercelSpoof = crearRequestMock({
  "x-forwarded-for": "1.2.3.4",
  "x-real-ip": "5.6.7.8",
  "x-client-ip": "9.10.11.12"
});
const ipVercelFallback = extraerIpCliente(reqVercelSpoof, "192.168.1.50");
assert.equal(ipVercelFallback, "192.168.1.50", "Si falta x-vercel-forwarded-for en Vercel, debe caer a clientAddress y no a headers falsificados");

// Test 3: Entorno NO Vercel (Node adapter / local)
delete process.env.VERCEL;
const reqNode = crearRequestMock({
  "x-vercel-forwarded-for": "200.105.210.5",
  "x-forwarded-for": "1.2.3.4",
  "x-real-ip": "5.6.7.8",
  "x-client-ip": "9.10.11.12"
});
const ipNode = extraerIpCliente(reqNode, "10.0.0.5");
assert.equal(ipNode, "10.0.0.5", "Fuera de Vercel (Node), debe usar únicamente clientAddress ignorando cualquier header de proxy");

// Test 4: obtenerHeadersProxy sobreescribe X-Client-IP e incluye INTERNAL_PROXY_SECRET
const headersResultado = obtenerHeadersProxy(reqVercelValido, "127.0.0.1", {
  "X-Client-IP": "malicious-ip-to-overwrite",
  "Content-Type": "application/json"
});

// Restauramos Vercel para test 4
process.env.VERCEL = "1";
const headersConVercel = obtenerHeadersProxy(reqVercelValido, "127.0.0.1", {
  "X-Client-IP": "malicious-ip-to-overwrite",
  "Authorization": "Bearer token123"
});

assert.equal(headersConVercel["X-Client-IP"], "200.105.210.5", "Debe sobreescribir cualquier X-Client-IP previo");
assert.equal(headersConVercel["X-Internal-Proxy-Secret"], "secreto_seguro_test_123", "Debe incluir el secreto interno");
assert.equal(headersConVercel["Authorization"], "Bearer token123", "Debe preservar headers base");

console.log("Todas las pruebas de proxy-helper.js pasaron exitosamente (4/4).");
