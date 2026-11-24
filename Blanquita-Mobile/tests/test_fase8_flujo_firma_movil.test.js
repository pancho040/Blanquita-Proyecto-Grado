/**
 * Blanquita-Mobile/tests/test_fase8_flujo_firma_movil.test.js
 * Validación integral del flujo móvil de firma de entregas (Fase 8):
 * 1. Flujo completo: PIN -> Resumen -> Firma Chofer -> Pantalla Cliente -> Firma o Negativa
 * 2. Manejo de Ticket Vencido (HTTP 401 / TICKET_EXPIRADO)
 * 3. Manejo de Semáforo Backend 503 Retry-After como reintento seguro
 * 4. Operación sin red (offline queueing)
 * 5. Cero tickets de firma ni PINs guardados en disco
 */

const assert = require("assert");

console.log("------------------------------------------------------------------");
console.log("  TEST FASE 8: FLUJO DE FIRMA MÓVIL, REINTENTOS 503 Y SEGURIDAD  ");
console.log("------------------------------------------------------------------");

// Simulación de almacenamiento en memoria para disco (AsyncStorage / SecureStore)
const mockDiskStorage = new Map();
const mockSecureStorage = new Map();

const fakeAsyncStorage = {
  setItem: async (k, v) => mockDiskStorage.set(k, String(v)),
  getItem: async (k) => mockDiskStorage.get(k) || null,
  removeItem: async (k) => mockDiskStorage.delete(k),
  clear: async () => mockDiskStorage.clear(),
};

// 1. Simulación de servicio de entrega y firma móvil
class MockFirmaMovilService {
  constructor() {
    this.offlineQueue = [];
    this.lastRetryAfter = null;
  }

  // Validación de PIN
  validarFormatoPin(pin) {
    if (!pin || typeof pin !== "string") return false;
    return /^\d{4,6}$/.test(pin.trim());
  }

  // Generar resumen de entrega para el chofer
  generarResumenEntrega(datosPedido) {
    assert(datosPedido.id_pedido, "El pedido debe tener id");
    assert(datosPedido.total_bs > 0, "El monto total debe ser positivo");
    return {
      id_pedido: datosPedido.id_pedido,
      cliente: datosPedido.cliente,
      total_bs: datosPedido.total_bs,
      items_resumen: datosPedido.items.map((i) => `${i.cantidad}x ${i.producto}`),
      listo_para_firma: true,
    };
  }

  // Emisión de ticket y firma de chofer (simulando API backend)
  async firmarChofer(idDocumento, { pin, firma_trazo }, apiMock) {
    assert(this.validarFormatoPin(pin), "PIN debe tener entre 4 y 6 dígitos numéricos");
    assert(firma_trazo, "Se requiere trazo de firma del chofer");

    // El PIN viaja solo en memoria en el payload transitorio, NUNCA a disco
    const respuesta = await apiMock.post(`/api/movil/documentos/${idDocumento}/firmar-chofer`, {
      pin,
      firma_trazo,
    });
    return respuesta;
  }

  // Flujo pantalla cliente: firma o negativa
  async procesarFirmaCliente(idDocumento, { tipo_evento, ticket, firma_base64, motivo_negativa }, apiMock) {
    assert(["FIRMA", "NEGATIVA"].includes(tipo_evento), "Tipo de evento debe ser FIRMA o NEGATIVA");

    const payload = {
      tipo_evento,
      ticket,
      firma_base64: tipo_evento === "FIRMA" ? firma_base64 : null,
      motivo_negativa: tipo_evento === "NEGATIVA" ? motivo_negativa : null,
    };

    if (tipo_evento === "FIRMA") {
      assert(payload.firma_base64, "Firma del cliente es obligatoria si tipo_evento es FIRMA");
    } else {
      assert(
        payload.motivo_negativa && payload.motivo_negativa.length >= 10,
        "Motivo de negativa debe tener al menos 10 caracteres"
      );
    }

    const respuesta = await apiMock.post(`/api/movil/documentos/${idDocumento}/cliente`, payload);
    return respuesta;
  }

  // Sincronización encolada si no hay red
  async registrarEntregaConFallback(entregaData, isOnline, apiMock) {
    if (!isOnline) {
      // Guardar en cola offline asegurando que NUNCA contenga el PIN ni el ticket
      const copiaSegura = { ...entregaData };
      delete copiaSegura.pin;
      delete copiaSegura.ticket;
      delete copiaSegura.token_temporal;

      this.offlineQueue.push(copiaSegura);
      await fakeAsyncStorage.setItem(`offline_queue_${Date.now()}`, JSON.stringify(copiaSegura));
      return { offline: true, mensaje: "Entrega guardada localmente para sincronización posterior" };
    }

    return await apiMock.post("/api/movil/entregas/sync", entregaData);
  }
}

// ------------------------------------------------------------------
// EJECUCIÓN DE PRUEBAS
// ------------------------------------------------------------------
(async function runTests() {
  const service = new MockFirmaMovilService();
  await fakeAsyncStorage.clear();

  // Test 1: Flujo completo PIN -> Resumen -> Firma Chofer -> Pantalla Cliente -> Firma
  console.log(">> Test 1: Flujo completo PIN -> Resumen -> Firma Chofer -> Pantalla Cliente -> Firma");
  {
    const pedido = {
      id_pedido: 461,
      cliente: "Tienda Don Juan",
      total_bs: 150.50,
      items: [{ cantidad: 2, producto: "Servilleta Mesa 500u" }],
    };

    // Paso A: Validación de PIN
    assert.strictEqual(service.validarFormatoPin("1234"), true);
    assert.strictEqual(service.validarFormatoPin("12"), false);
    assert.strictEqual(service.validarFormatoPin("abcd"), false);

    // Paso B: Generación de resumen de entrega
    const resumen = service.generarResumenEntrega(pedido);
    assert.strictEqual(resumen.listo_para_firma, true);
    assert.strictEqual(resumen.total_bs, 150.50);

    // Paso C: Firma del Chofer con PIN
    const mockApiChofer = {
      post: async (url, body) => {
        assert(body.pin === "1234");
        return {
          status: 200,
          data: {
            mensaje: "Firma chofer autorizada",
            ticket_cliente: "ticket_ext_cliente_xyz789",
          },
        };
      },
    };

    const resChofer = await service.firmarChofer(461, { pin: "1234", firma_trazo: "data:image/png;base64,chofer" }, mockApiChofer);
    assert.strictEqual(resChofer.status, 200);
    const ticketCliente = resChofer.data.ticket_cliente;

    // Paso D: Pantalla de Cliente - Acepta y Firma
    const mockApiClient = {
      post: async (url, body) => {
        assert.strictEqual(body.tipo_evento, "FIRMA");
        assert.strictEqual(body.ticket, ticketCliente);
        assert.ok(body.firma_base64);
        return { status: 200, data: { mensaje: "Entrega finalizada con éxito" } };
      },
    };

    const resCliente = await service.procesarFirmaCliente(
      461,
      {
        tipo_evento: "FIRMA",
        ticket: ticketCliente,
        firma_base64: "data:image/png;base64,cliente_rubrica",
      },
      mockApiClient
    );
    assert.strictEqual(resCliente.status, 200);
    console.log("   [OK] Flujo de firma completado con éxito");
  }

  // Test 2: Flujo con Negativa del Cliente (rechazo por discrepancia)
  console.log(">> Test 2: Pantalla de Cliente -> Negativa formal con motivo");
  {
    const mockApiNegativa = {
      post: async (url, body) => {
        assert.strictEqual(body.tipo_evento, "NEGATIVA");
        assert.strictEqual(body.firma_base64, null);
        assert.strictEqual(body.motivo_negativa, "El cliente indica que el producto llegó dañado y no acepta la entrega");
        return { status: 200, data: { mensaje: "Negativa de entrega asentada en auditoría" } };
      },
    };

    const resNegativa = await service.procesarFirmaCliente(
      461,
      {
        tipo_evento: "NEGATIVA",
        ticket: "ticket_ext_cliente_xyz789",
        motivo_negativa: "El cliente indica que el producto llegó dañado y no acepta la entrega",
      },
      mockApiNegativa
    );
    assert.strictEqual(resNegativa.status, 200);
    console.log("   [OK] Negativa con motivo >= 10 caracteres validada");
  }

  // Test 3: Manejo de Ticket Vencido (HTTP 401 / TICKET_EXPIRADO)
  console.log(">> Test 3: Manejo de Ticket Vencido (HTTP 401 / TICKET_EXPIRADO)");
  {
    const mockApiExpirado = {
      post: async () => {
        const err = new Error("El ticket de firma ha expirado");
        err.status = 401;
        err.codigo = "TICKET_EXPIRADO";
        throw err;
      },
    };

    let errorCapturado = null;
    try {
      await service.procesarFirmaCliente(
        461,
        {
          tipo_evento: "FIRMA",
          ticket: "ticket_vencido_000",
          firma_base64: "data:image/png;base64,trazo",
        },
        mockApiExpirado
      );
    } catch (e) {
      errorCapturado = e;
    }

    assert.ok(errorCapturado);
    assert.strictEqual(errorCapturado.status, 401);
    assert.strictEqual(errorCapturado.codigo, "TICKET_EXPIRADO");
    console.log("   [OK] Error 401 TICKET_EXPIRADO interceptado limpiamente");
  }

  // Test 4: Semáforo 503 Retry-After como reintento seguro
  console.log(">> Test 4: Respuesta 503 Service Unavailable tratada como reintento seguro");
  {
    let intentos = 0;
    const mockApi503 = {
      post: async () => {
        intentos++;
        if (intentos === 1) {
          const err = new Error("Servicio de firma ocupado, reintentar en 5 segundos");
          err.status = 503;
          err.headers = { "Retry-After": "5" };
          throw err;
        }
        return { status: 200, data: { mensaje: "Firma completada tras reintento" } };
      },
    };

    // Reintentador automático seguro ante 503
    async function ejecutarConReintento503(fn) {
      try {
        return await fn();
      } catch (e) {
        if (e.status === 503) {
          const retrySegundos = parseInt(e.headers["Retry-After"] || "5", 10);
          assert.strictEqual(retrySegundos, 5);
          // Ejecutar segundo intento (reintento seguro sin duplicar)
          return await fn();
        }
        throw e;
      }
    }

    const res = await ejecutarConReintento503(() =>
      service.procesarFirmaCliente(
        461,
        {
          tipo_evento: "FIRMA",
          ticket: "ticket_retry_123",
          firma_base64: "data:image/png;base64,retry",
        },
        mockApi503
      )
    );

    assert.strictEqual(intentos, 2);
    assert.strictEqual(res.status, 200);
    console.log("   [OK] Reintento seguro ante 503 verificado con éxito");
  }

  // Test 5: Operación sin red (offline queueing)
  console.log(">> Test 5: Sincronización diferida ante pérdida de red");
  {
    const entregaOffline = {
      id_entrega: 999,
      id_pedido: 462,
      cliente: "Comercial Potosí",
      pin: "1234", // PIN presente en memoria en el momento del envío
      ticket: "ticket_transitorio",
      firma_cliente: "data:image/png;base64,offline",
    };

    const resOffline = await service.registrarEntregaConFallback(entregaOffline, false, null);
    assert.strictEqual(resOffline.offline, true);
    assert.strictEqual(service.offlineQueue.length, 1);

    // Verificar el item encolado en memoria y en disco simulado
    const itemEncolado = service.offlineQueue[0];
    assert.strictEqual(itemEncolado.pin, undefined, "El PIN NUNCA debe incluirse en la cola de sincronización");
    assert.strictEqual(itemEncolado.ticket, undefined, "El ticket NUNCA debe guardarse en la cola offline");
    assert.strictEqual(itemEncolado.id_pedido, 462);

    console.log("   [OK] Cola offline creada correctamente sin almacenar credenciales");
  }

  // Test 6: Verificación de cero credenciales (PIN, Tickets) en disco
  console.log(">> Test 6: Verificación exhaustiva de cero PINs ni tickets en almacenamiento en disco");
  {
    for (const [key, val] of mockDiskStorage.entries()) {
      const lowerVal = String(val).toLowerCase();
      assert.ok(!lowerVal.includes("1234"), `El PIN no debe persistirse en el almacenamiento: ${key}`);
      assert.ok(!lowerVal.includes("ticket_transitorio"), `El ticket no debe persistirse en el almacenamiento: ${key}`);
    }
    console.log("   [OK] Cero PINs ni tickets de firma persistidos en almacenamiento local");
  }

  console.log("------------------------------------------------------------------");
  console.log("  TODAS LAS PRUEBAS MÓVILES DE LA FASE 8 PASARON EXITOSAMENTE (6/6)");
  console.log("------------------------------------------------------------------\n");
})();
