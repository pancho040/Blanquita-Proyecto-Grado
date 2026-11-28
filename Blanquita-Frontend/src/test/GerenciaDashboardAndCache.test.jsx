import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  fetchConCache,
  invalidarCache,
  invalidarPorPrefijos,
  prefetchConCache,
  obtenerEstadisticasCache,
  reiniciarEstadisticasCache,
} from "@/lib/api-cache";

// Mock dinámico para controlar listoParaConsultar en DashboardGerencialDonOsvaldo y Admin/DashboardGerencial
const mockEstadoSucursal = {
  sucursal: "todas",
  setSucursal: vi.fn(),
  esMultisede: true,
  listoParaConsultar: true,
  sucursalesPermitidas: [
    { id: 1, nombre: "Sucursal Central Sucre" },
    { id: 2, nombre: "Sucursal Potosí" },
  ],
};

vi.mock("@/hooks/usePaginaSucursal", () => ({
  usePaginaSucursal: () => mockEstadoSucursal,
}));

vi.mock("@/stores/branchStore", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    usePaginaSucursal: () => mockEstadoSucursal,
    useBranch: () => ({
      esMultisede: true,
      puedeVerTodas: true,
      sucursalActiva: "todas",
      sucursalesPermitidas: mockEstadoSucursal.sucursalesPermitidas,
      cambiarSucursal: vi.fn(),
    }),
  };
});

import DashboardGerencialDonOsvaldo from "@/components/Gerencia/DashboardGerencialDonOsvaldo";
import DashboardGerencialAdmin from "@/components/Admin/DashboardGerencial";
import * as gerenciaService from "@/services/Gerencia/gerenciaService";

function crearJsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => JSON.parse(JSON.stringify(payload)),
    text: async () => JSON.stringify(payload),
    clone() {
      return crearJsonResponse(payload, status);
    },
  };
}

describe("api-cache.js: forceRefresh, prefetchConCache, deduplicación y métricas", () => {
  const fetchOriginal = global.fetch;

  beforeEach(() => {
    invalidarCache();
    reiniciarEstadisticasCache();
    sessionStorage.clear();
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    vi.restoreAllMocks();
  });

  it("hace cache HIT sin repetir red y forceRefresh: true refresca solo esa clave sin borrar otras", async () => {
    let contadorA = 0;
    let contadorB = 0;
    global.fetch = vi.fn(async (url, opts) => {
      expect(opts).not.toHaveProperty("forceRefresh");
      if (String(url).startsWith("/api/prueba/a")) {
        contadorA += 1;
        return crearJsonResponse({ valor: `A-${contadorA}` });
      }
      if (String(url).startsWith("/api/prueba/b")) {
        contadorB += 1;
        return crearJsonResponse({ valor: `B-${contadorB}` });
      }
      return crearJsonResponse({});
    });

    // Poblar A y B
    const rA1 = await (await fetchConCache("/api/prueba/a", {}, 60000)).json();
    const rB1 = await (await fetchConCache("/api/prueba/b", {}, 60000)).json();
    expect(rA1.valor).toBe("A-1");
    expect(rB1.valor).toBe("B-1");

    // HIT en A
    const rA2 = await (await fetchConCache("/api/prueba/a", {}, 60000)).json();
    expect(rA2.valor).toBe("A-1");
    expect(contadorA).toBe(1);

    // forceRefresh en A: debe llamar a red con force_refresh=true y NO borrar B
    const rA3 = await (
      await fetchConCache("/api/prueba/a", { forceRefresh: true, headers: { "X-Test": "1" } }, 60000)
    ).json();
    expect(rA3.valor).toBe("A-2");
    expect(contadorA).toBe(2);
    expect(global.fetch).toHaveBeenLastCalledWith(
      "/api/prueba/a?force_refresh=true",
      expect.objectContaining({ headers: { "X-Test": "1" } })
    );

    // B sigue vivo en caché (HIT)
    const rB2 = await (await fetchConCache("/api/prueba/b", {}, 60000)).json();
    expect(rB2.valor).toBe("B-1");
    expect(contadorB).toBe(1);

    const stats = obtenerEstadisticasCache();
    expect(stats.hits).toBe(2);
    expect(stats.misses).toBe(3);
  });

  it("deduplica peticiones concurrentes en vuelo e implementa prefetchConCache e invalidarPorPrefijos", async () => {
    let resolverFetch;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          resolverFetch = () => resolve(crearJsonResponse({ ok: true, seq: 1 }));
        })
    );
    global.fetch = fetchMock;

    // 2 llamadas simultáneas + 1 prefetch simultáneo -> 1 sola llamada de red
    const p1 = fetchConCache("/api/gerencia/demo", {}, 60000);
    const p2 = fetchConCache("/api/gerencia/demo", {}, 60000);
    const pPre = prefetchConCache("/api/gerencia/demo", 60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolverFetch();

    const [res1, res2] = await Promise.all([p1, p2, pPre]);
    expect(await res1.json()).toEqual({ ok: true, seq: 1 });
    expect(await res2.json()).toEqual({ ok: true, seq: 1 });

    const stats = obtenerEstadisticasCache();
    expect(stats.deduped).toBe(1);

    // Prefetch posterior cuando ya está fresco: 0 llamadas de red
    await prefetchConCache("/api/gerencia/demo", 60000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Poblar otra ruta e invalidar selectivamente
    global.fetch = vi.fn(async () => crearJsonResponse({ extra: true }));
    await fetchConCache("/api/rrhh/demo", {}, 60000);
    invalidarPorPrefijos(["/api/gerencia"]);
    expect(obtenerEstadisticasCache().entradasMemoria).toBe(1);
  });
});

describe("DashboardGerencialDonOsvaldo", () => {
  const payloadEjecutivo = {
    fecha_consulta: "2026-11-28",
    ventas_hoy: { monto: 12450.5, cantidad: 18, variacion_pct: 12.4 },
    ventas_mes: { monto: 245800.0, cantidad: 310, variacion_pct: 8.2, ticket_promedio: 792.9 },
    liquidez: { bancos_bob: 180000, bancos_usd: 5200, caja_bob: 14500, total_bob: 194500 },
    cartera_cxc: { saldo_total: 64000, en_mora: 9600, morosidad_pct: 15.0 },
    cuentas_pagar: { saldo_total: 32500, monto_vencido: 4200, facturas_pendientes: 5 },
    logistica_hoy: {
      paradas_completadas: 24,
      paradas_programadas: 30,
      efectividad_pct: 80,
      recaudado_bob: 9850,
    },
    ventas_diarias: [
      { fecha: "2026-11-22", monto: 9200, cantidad: 11 },
      { fecha: "2026-11-23", monto: 11400, cantidad: 14 },
      { fecha: "2026-11-24", monto: 15800, cantidad: 20 },
      { fecha: "2026-11-25", monto: 13200, cantidad: 16 },
      { fecha: "2026-11-26", monto: 10900, cantidad: 13 },
      { fecha: "2026-11-27", monto: 11080, cantidad: 15 },
      { fecha: "2026-11-28", monto: 12450.5, cantidad: 18 },
    ],
    flujo_caja: { ingresos: 84000, egresos: 51200, neto: 32800 },
    pendientes_aprobacion: {
      vales_caja_chica: 2,
      vales_caja_chica_monto: 1400,
      pedidos_distribuidores: 1,
      documentos_por_firmar: 3,
      solicitudes_carga: 2,
    },
    comparativo_sucursales: [
      {
        id_sucursal: 1,
        nombre: "Sucursal Central Sucre",
        ventas_mes: 165800,
        participacion_pct: 67.5,
        cartera_cxc: 42000,
        rutas_hoy: 4,
        caja_actual: 9800,
      },
      {
        id_sucursal: 2,
        nombre: "Sucursal Potosí",
        ventas_mes: 80000,
        participacion_pct: 32.5,
        cartera_cxc: 22000,
        rutas_hoy: 2,
        caja_actual: 4700,
      },
    ],
    rrhh: {
      empleados_activos: 28,
      asistencias_hoy: 26,
      faltas_hoy: 2,
      masa_salarial_mensual: 96400,
    },
    bancos: [
      {
        id_cuenta: 1,
        nombre_banco: "Banco Mercantil Santa Cruz",
        sigla: "BMSC",
        numero_cuenta: "4010-9921-11",
        proposito: "RECAUDACION_CHOFERES",
        moneda: "BOB",
        saldo_actual: 120000,
        saldo_conciliado: 120000,
        fecha_ultima_conciliacion: "2026-11-27T18:00:00",
      },
    ],
    alertas: [
      {
        tipo: "CAJA_CHICA_PENDIENTE",
        mensaje: "2 vales de caja chica requieren autorización de Gerencia",
        codigo_referencia: "CAJA_CHICA",
        fecha: "2026-11-28",
        severidad: "WARNING",
      },
    ],
    firmas_recientes: [
      {
        IdFirma: 10,
        FechaFirma: "2026-11-28T09:15:00",
        TipoDocumento: "CAJA_CHICA",
        CodigoReferencia: "VALE-2208",
        NombreUsuario: "Don Osvaldo",
        Observaciones: "Aprobado",
      },
    ],
  };

  beforeEach(() => {
    document.documentElement.classList.add("dark");
    mockEstadoSucursal.listoParaConsultar = true;
    mockEstadoSucursal.sucursal = "todas";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("espera listoParaConsultar=true, dispara 1 sola llamada, renderiza 6 KPIs, gráfico SVG, comparativo y cambia período 7D -> 15D", async () => {
    const spyDashboard = vi
      .spyOn(gerenciaService, "ObtenerDashboardEjecutivo")
      .mockResolvedValue(payloadEjecutivo);
    const spyFirmas = vi.spyOn(gerenciaService, "ListarFirmasHistorial").mockResolvedValue([]);

    // Primero listoParaConsultar = false -> 0 llamadas
    mockEstadoSucursal.listoParaConsultar = false;
    const { container, rerender } = render(
      <DashboardGerencialDonOsvaldo usuario={{ IdUsuario: 1, IdRol: 1 }} />
    );
    expect(spyDashboard).toHaveBeenCalledTimes(0);

    // Ahora listoParaConsultar = true -> exactamente 1 llamada
    mockEstadoSucursal.listoParaConsultar = true;
    rerender(<DashboardGerencialDonOsvaldo usuario={{ IdUsuario: 1, IdRol: 1 }} />);

    await waitFor(() => {
      expect(spyDashboard).toHaveBeenCalledTimes(1);
    });
    expect(spyDashboard).toHaveBeenCalledWith("todas", { dias: 7, forceRefresh: false });

    // Verificar soporte dark mode y presencia de los 6 KPIs
    expect(container.innerHTML).toContain("dark:bg-slate-900");
    expect(await screen.findByText("Ventas Hoy")).toBeTruthy();
    expect(screen.getByText("Ventas del Mes")).toBeTruthy();
    expect(screen.getByText("Liquidez Total")).toBeTruthy();
    expect(screen.getByText("Cartera por Cobrar")).toBeTruthy();
    expect(screen.getByText("Cuentas por Pagar")).toBeTruthy();
    expect(screen.getByText("Logística del Día")).toBeTruthy();

    // Verificar gráfico diario y comparativo Sucre vs Potosí
    expect(screen.getByTestId("grafico-ventas-diarias")).toBeTruthy();
    expect(screen.getByText("Comparativo Multi-Sucursal (Sucre vs Potosí)")).toBeTruthy();
    expect(screen.getAllByText("Sucursal Central Sucre").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Sucursal Potosí").length).toBeGreaterThanOrEqual(2);

    // Cambiar a pestañas Bancos y Firmas -> 0 llamadas extra
    fireEvent.click(screen.getByRole("tab", { name: /Bancos & Tesorería/i }));
    expect(screen.getByText("Banco Mercantil Santa Cruz")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Firmas & Gobierno/i }));
    expect(screen.getByText("VALE-2208")).toBeTruthy();
    expect(spyFirmas).not.toHaveBeenCalled();

    // Volver a resumen y cambiar período 7D -> 15D
    fireEvent.click(screen.getByRole("tab", { name: /Resumen Ejecutivo/i }));
    fireEvent.click(screen.getByRole("button", { name: "15D" }));

    await waitFor(() => {
      expect(spyDashboard).toHaveBeenCalledWith("todas", { dias: 15, forceRefresh: false });
    });
    expect(spyDashboard).toHaveBeenCalledTimes(2);
  });
});

describe("Admin/DashboardGerencial: corrección de campos Moneda, TotalDeuda y SaldoTeorico", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("suma correctamente bancos con Moneda='BOB', CxP TotalDeuda y caja Detalle.SaldoTeorico", async () => {
    mockEstadoSucursal.listoParaConsultar = true;
    const spyAdmin = vi.spyOn(gerenciaService, "ObtenerAdminDashboardResumen").mockResolvedValue({
      kpis_tesoreria: { TotalBancosBOB: 50000, TotalBancosUSD: 1000 },
      bancos: [
        {
          IdCuentaBancaria: 1,
          NombreBanco: "Banco Unión",
          NumeroCuenta: "1001-22",
          Moneda: "BOB",
          SaldoActual: 50000,
        },
        {
          IdCuentaBancaria: 2,
          NombreBanco: "BNB USD",
          NumeroCuenta: "2002-33",
          Moneda: "USD",
          SaldoActual: 1000,
        },
      ],
      caja: {
        Cerrado: false,
        Detalle: { SaldoTeorico: 4320.5 },
      },
      cartera: {
        TotalPorCobrar: 28000,
        TotalClientesConDeuda: 9,
        FacturasVencidas: 2,
      },
      kpis_cxp: {
        TotalDeuda: 15750,
      },
      rrhh: { TotalEmpleadosActivos: 20, AsistenciasHoy: 19, FaltasHoy: 1 },
      asignaciones: [],
      repartidores: [],
      auditorias: [],
    });

    render(<DashboardGerencialAdmin usuario={{ IdUsuario: 1, IdRol: 1 }} />);

    await waitFor(() => {
      expect(spyAdmin).toHaveBeenCalledTimes(1);
    });

    // Liquidez Total = 50000 + 4320.5 = 54320.50 (no debe dar 0!)
    expect(await screen.findByText(/54[.,]320[.,]50/)).toBeTruthy();
    // Caja física = 4320.50
    expect(screen.getByText(/4320\.50/)).toBeTruthy();
    // CxP TotalDeuda = 15750
    expect(screen.getByText(/CxP: Bs\. 15[.,]750/)).toBeTruthy();
    // USD = 1000
    expect(screen.getByText(/\$1[.,]000 USD/)).toBeTruthy();

    // Botón Actualizar debe usar forceRefresh: true
    fireEvent.click(screen.getByRole("button", { name: /Actualizar datos/i }));
    await waitFor(() => {
      expect(spyAdmin).toHaveBeenCalledWith(null, { forceRefresh: true });
    });
  });
});
