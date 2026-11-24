import { describe, it, expect } from "vitest";
import { obtenerHeadersProxy, extraerIpCliente } from "../lib/proxy-helper";

describe("Proxy Helper: Sobreescritura estricta de IP y prevención de spoofing de X-Forwarded-For", () => {
  it("debe sobreescribir X-Forwarded-For con clientAddress y descartar cabecera falsa del cliente", () => {
    // Cliente malicioso intenta enviar X-Forwarded-For falso en la petición
    const mockRequest = {
      headers: new Headers({
        "x-forwarded-for": "203.0.113.195",
        "x-client-ip": "1.1.1.1",
        "user-agent": "AttackerBrowser/1.0"
      })
    };

    // La conexión real al servidor Astro SSR proviene de la IP 192.168.1.50
    const clientAddress = "192.168.1.50";

    const baseHeaders = {
      "Authorization": "Bearer mock_token",
      "x-forwarded-for": "203.0.113.195" // Simulación de intento de inyección en baseHeaders
    };

    const headersProxy = obtenerHeadersProxy(mockRequest, clientAddress, baseHeaders);

    // Debe prevalecer exclusivamente la IP real de conexión
    expect(headersProxy["X-Forwarded-For"]).toBe("192.168.1.50");
    expect(headersProxy["X-Client-IP"]).toBe("192.168.1.50");
    expect(headersProxy["x-forwarded-for"]).toBeUndefined();
    expect(headersProxy["x-client-ip"]).toBeUndefined();
  });

  it("rotar X-Forwarded-For falso no modifica la IP asignada por el proxy", () => {
    const clientAddress = "10.0.5.20";

    const req1 = { headers: new Headers({ "x-forwarded-for": "8.8.8.8" }) };
    const h1 = obtenerHeadersProxy(req1, clientAddress);
    expect(h1["X-Forwarded-For"]).toBe("10.0.5.20");

    const req2 = { headers: new Headers({ "x-forwarded-for": "9.9.9.9" }) };
    const h2 = obtenerHeadersProxy(req2, clientAddress);
    expect(h2["X-Forwarded-For"]).toBe("10.0.5.20");

    // La IP certificada al backend es invariante ante spoofing
    expect(h1["X-Forwarded-For"]).toEqual(h2["X-Forwarded-For"]);
  });

  it("en @astrojs/node dos IPs de cliente distintas generan cabeceras y claves de rate limit distintas", () => {
    // Simula dos peticiones recibidas por el adaptador @astrojs/node con IPs de conexión distintas
    const clientAddress1 = "198.51.100.1";
    const clientAddress2 = "203.0.113.2";

    const req1 = { headers: new Headers({ "user-agent": "ClientA" }) };
    const req2 = { headers: new Headers({ "user-agent": "ClientB" }) };

    const headers1 = obtenerHeadersProxy(req1, clientAddress1);
    const headers2 = obtenerHeadersProxy(req2, clientAddress2);

    expect(headers1["X-Forwarded-For"]).toBe("198.51.100.1");
    expect(headers1["X-Client-IP"]).toBe("198.51.100.1");

    expect(headers2["X-Forwarded-For"]).toBe("203.0.113.2");
    expect(headers2["X-Client-IP"]).toBe("203.0.113.2");

    // Claves de rate limit derivadas de la IP certificada
    const key1 = `${headers1["X-Client-IP"]}:anon`;
    const key2 = `${headers2["X-Client-IP"]}:anon`;
    expect(key1).not.toBe(key2);
    expect(key1).toBe("198.51.100.1:anon");
    expect(key2).toBe("203.0.113.2:anon");
  });
});
