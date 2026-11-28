"""Pruebas unitarias para TTLCache, Dashboard Ejecutivo de Gerencia y caché de dashboards."""
import time
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from unittest.mock import MagicMock, patch

import pytest
from fastapi import Response
from fastapi.testclient import TestClient

from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Auth.Dependencies import get_current_user, require_admin_db
from app.Config.supabase import get_db
from app.Constants.Roles import ROL_GERENTE_GENERAL
from app.Repository.Gerencia.GerenciaRepository import GerenciaRepository
from app.core.cache import TTLCache, aplicar_headers_cache, memory_cache
from app.main import app


@pytest.fixture(autouse=True)
def limpiar_cache_y_overrides():
    memory_cache.clear()
    memory_cache.hits = 0
    memory_cache.misses = 0
    yield
    memory_cache.clear()
    app.dependency_overrides.clear()


def _override_gerente(sucursal_efectiva=None):
    usuario = {"IdUsuario": 1, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True, "IdEstadoUsuario": 1}
    alcance = AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=sucursal_efectiva,
        sucursal_asignada_defecto=1,
    )
    app.dependency_overrides[get_db] = lambda: MagicMock()
    app.dependency_overrides[get_current_user] = lambda: usuario
    app.dependency_overrides[require_admin_db] = lambda: usuario
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: alcance


# =============================================================================
# 1. TTLCache + aplicar_headers_cache
# =============================================================================

def test_ttl_cache_eviction_y_stats():
    cache = TTLCache(default_ttl=60, max_size=3)

    # Entrada que expira pronto debe ser expulsada antes que claves vigentes
    cache.set("expira", "old", ttl=0.01)
    time.sleep(0.03)
    cache.set("k1", "v1", ttl=60)
    cache.set("k2", "v2", ttl=60)
    cache.set("k3", "v3", ttl=60)

    assert cache.get("expira") is None  # miss #1
    assert cache.get("k1") == "v1"       # hit #1

    # Al insertar k4 con capacidad llena y sin expiradas, debe expulsar la más antigua (k1)
    cache.set("k4", "v4", ttl=60)
    assert cache.size() == 3
    assert cache.get("k1") is None       # miss #2
    assert cache.get("k2") == "v2"       # hit #2
    assert cache.get("k4") == "v4"       # hit #3

    stats = cache.stats()
    assert stats["hits"] == 3
    assert stats["misses"] == 2
    assert stats["size"] == 3
    assert stats["hit_rate"] == 60.0


def test_ttl_cache_invalidate_prefix_y_thread_safety():
    cache = TTLCache(default_ttl=60, max_size=512)

    def worker(idx: int):
        for j in range(25):
            k = f"gerencia:worker_{idx}:{j}"
            cache.set(k, j)
            assert cache.get(k) == j

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(worker, range(8)))

    assert cache.size() == 200
    cache.set("dashboard:rrhh:todas:2026-11-28", {"ok": True})
    borrados = cache.invalidate_prefix("gerencia:")
    assert borrados == 200
    assert cache.get("dashboard:rrhh:todas:2026-11-28") == {"ok": True}


def test_aplicar_headers_cache():
    resp_miss = Response()
    aplicar_headers_cache(resp_miss, hit=False, ttl_segundos=60)
    assert resp_miss.headers["X-Cache-Lookup"] == "MISS"
    assert resp_miss.headers["Cache-Control"] == "private, max-age=60, stale-while-revalidate=120"

    resp_hit = Response()
    aplicar_headers_cache(resp_hit, hit=True, ttl_segundos=45)
    assert resp_hit.headers["X-Cache-Lookup"] == "HIT"
    assert resp_hit.headers["Cache-Control"] == "private, max-age=45, stale-while-revalidate=90"


# =============================================================================
# 2. DASHBOARD EJECUTIVO: ESTRUCTURA, CACHÉ, INVALIDACIÓN Y RESILIENCIA
# =============================================================================

def _payload_dashboard_ejemplo(dias: int = 7, id_sucursal=None) -> dict:
    return {
        "fecha_consulta": "2026-11-28",
        "dias_periodo": dias,
        "id_sucursal": id_sucursal,
        "ventas": {
            "hoy_monto": Decimal("12500.50"),
            "hoy_cantidad": 18,
            "ayer_monto": Decimal("10000.00"),
            "variacion_dia_pct": 25.01,
            "mes_actual_monto": Decimal("185000.00"),
            "mes_actual_cantidad": 240,
            "mes_anterior_monto": Decimal("160000.00"),
            "variacion_mes_pct": 15.63,
            "ticket_promedio": Decimal("770.83"),
            "serie_diaria": [
                {"fecha": f"2026-11-{22 + i:02d}", "monto": Decimal("1500.00"), "cantidad": 3}
                for i in range(dias)
            ],
        },
        "finanzas": {
            "liquidez_total_bob": Decimal("95000.00"),
            "total_bancos_bob": Decimal("80000.00"),
            "total_bancos_usd": Decimal("2500.00"),
            "saldo_caja_fisica": Decimal("15000.00"),
            "caja_abierta": True,
            "cxc_saldo_total": Decimal("42000.00"),
            "cxc_en_mora": Decimal("6300.00"),
            "cxc_morosidad_pct": 15.0,
            "cxc_clientes_deuda": 7,
            "cxp_saldo_total": Decimal("19500.00"),
            "cxp_vencida": Decimal("3200.00"),
            "caja_chica_pendientes_cantidad": 2,
            "caja_chica_pendientes_monto": Decimal("450.00"),
            "flujo_periodo": {
                "ingresos": Decimal("32000.00"),
                "egresos": Decimal("11000.00"),
                "neto": Decimal("21000.00"),
            },
        },
        "logistica": {
            "asignaciones_hoy": 6,
            "rutas_en_curso": 4,
            "rutas_finalizadas": 2,
            "paradas_programadas": 50,
            "paradas_completadas": 38,
            "efectividad_pct": 76.0,
            "cobrado_hoy_ruta": Decimal("8450.00"),
            "solicitudes_carga_pendientes": 1,
        },
        "rrhh": {
            "empleados_activos": 28,
            "asistencias_hoy": 26,
            "masa_salarial_mensual": Decimal("78400.00"),
        },
        "pendientes": {
            "vales_caja_chica": 2,
            "pedidos_distribuidores": 1,
            "documentos_por_firmar": 3,
            "solicitudes_carga": 1,
        },
        "comparativo_sucursales": [
            {
                "id_sucursal": 1,
                "nombre": "Sucre",
                "ventas_mes": Decimal("120000.00"),
                "cartera_cxc": Decimal("28000.00"),
                "rutas_hoy": 4,
                "caja_actual": Decimal("10000.00"),
            },
            {
                "id_sucursal": 2,
                "nombre": "Potosí",
                "ventas_mes": Decimal("65000.00"),
                "cartera_cxc": Decimal("14000.00"),
                "rutas_hoy": 2,
                "caja_actual": Decimal("5000.00"),
            },
        ],
        "bancos": [
            {
                "id_cuenta": 1,
                "nombre_banco": "Banco Mercantil Santa Cruz",
                "sigla": "BMSC",
                "numero_cuenta": "4010-1234",
                "proposito": "OPERACIONES_GENERALES",
                "moneda": "BOB",
                "saldo_actual": Decimal("80000.00"),
                "saldo_conciliado": Decimal("80000.00"),
                "diferencia": Decimal("0.00"),
                "fecha_ultima_conciliacion": None,
            }
        ],
        "alertas": [
            {
                "tipo": "CAJA_CHICA_PENDIENTE",
                "mensaje": "Hay 2 vales pendientes",
                "codigo_referencia": "CAJA_CHICA",
                "fecha": "2026-11-28",
                "severidad": "WARNING",
            }
        ],
        "firmas_recientes": [],
        "meta_cache": {
            "hit": False,
            "ttl_segundos": 60,
            "generado_en": "2026-11-28T06:30:00-04:00",
        },
    }


def test_dashboard_ejecutivo_cache_hit_miss_force_refresh_y_validacion():
    _override_gerente()
    llamadas = {"count": 0}

    def fake_dashboard(self, id_sucursal=None, dias=7, force_refresh=False):
        cache_key = f"gerencia:dashboard_ejecutivo:{id_sucursal or 'todas'}:{dias}"
        if not force_refresh:
            cached = memory_cache.get(cache_key)
            if cached is not None:
                res_hit = dict(cached)
                res_hit["meta_cache"] = {**cached["meta_cache"], "hit": True}
                return res_hit
        llamadas["count"] += 1
        data = _payload_dashboard_ejemplo(dias=dias, id_sucursal=id_sucursal)
        memory_cache.set(cache_key, data, ttl=60)
        return data

    with patch.object(GerenciaRepository, "ObtenerDashboardEjecutivo", fake_dashboard):
        client = TestClient(app)

        # 1. Primer request -> MISS
        r1 = client.get("/gerencia/dashboard-ejecutivo?dias=14")
        assert r1.status_code == 200
        assert r1.headers["X-Cache-Lookup"] == "MISS"
        assert "private, max-age=60" in r1.headers["Cache-Control"]
        body1 = r1.json()
        assert body1["dias_periodo"] == 14
        assert len(body1["ventas"]["serie_diaria"]) == 14
        assert body1["meta_cache"]["hit"] is False
        assert len(body1["comparativo_sucursales"]) == 2
        assert llamadas["count"] == 1

        # 2. Segundo request -> HIT
        r2 = client.get("/gerencia/dashboard-ejecutivo?dias=14")
        assert r2.status_code == 200
        assert r2.headers["X-Cache-Lookup"] == "HIT"
        assert r2.json()["meta_cache"]["hit"] is True
        assert llamadas["count"] == 1

        # 3. force_refresh=true -> MISS y re-cálculo
        r3 = client.get("/gerencia/dashboard-ejecutivo?dias=14&force_refresh=true")
        assert r3.status_code == 200
        assert r3.headers["X-Cache-Lookup"] == "MISS"
        assert r3.json()["meta_cache"]["hit"] is False
        assert llamadas["count"] == 2

        # 4. Rango inválido de días -> 422
        r_bad = client.get("/gerencia/dashboard-ejecutivo?dias=3")
        assert r_bad.status_code == 422


def test_dashboard_ejecutivo_invalidacion_al_firmar_y_conciliar():
    _override_gerente()
    memory_cache.set("gerencia:dashboard_ejecutivo:todas:7", _payload_dashboard_ejemplo(), ttl=60)
    memory_cache.set("gerencia:admin_resumen:todas", {"ok": True}, ttl=45)

    client = TestClient(app)

    with patch(
        "app.Routes.Gerencia.GerenciaRouter.GerenciaService.RegistrarFirmaGerencial",
        return_value={
            "id_firma": 10,
            "tipo_documento": "CAJA_CHICA",
            "id_registro_documento": 5,
            "codigo_referencia": "VALE-5",
            "url_foto_firma_sello": None,
            "observaciones": "Aprobado",
            "fecha_firma": "2026-11-28T06:35:00",
            "firmado_por": "Don Osvaldo",
        },
    ):
        r_firma = client.post(
            "/gerencia/firmar-documento",
            json={"tipo_documento": "CAJA_CHICA", "id_registro_documento": 5},
        )
        assert r_firma.status_code == 200
        assert memory_cache.get("gerencia:dashboard_ejecutivo:todas:7") is None
        assert memory_cache.get("gerencia:admin_resumen:todas") is None

    memory_cache.set("gerencia:dashboard_ejecutivo:todas:7", _payload_dashboard_ejemplo(), ttl=60)
    with patch(
        "app.Routes.Gerencia.GerenciaRouter.GerenciaService.ConciliarBancoReferencial",
        return_value={"IdCuentaBancaria": 1, "SaldoConciliado": 80500.0},
    ):
        r_conc = client.post(
            "/gerencia/bancos-referenciales/1/conciliar",
            json={"saldo_conciliado": 80500.0, "observaciones": "Extracto al día"},
        )
        assert r_conc.status_code == 200
        assert memory_cache.get("gerencia:dashboard_ejecutivo:todas:7") is None


def test_dashboard_ejecutivo_resiliencia_ante_error_sql_en_bloque():
    mock_db = MagicMock()
    mock_db.execute.side_effect = RuntimeError("Tabla opcional ausente en entorno de prueba")

    repo = GerenciaRepository(mock_db)
    resultado = repo.ObtenerDashboardEjecutivo(id_sucursal=None, dias=7, force_refresh=True)

    assert resultado["dias_periodo"] == 7
    assert len(resultado["ventas"]["serie_diaria"]) == 7
    assert resultado["ventas"]["hoy_monto"] == Decimal("0.00")
    assert resultado["finanzas"]["liquidez_total_bob"] == Decimal("0.00")
    assert resultado["logistica"]["asignaciones_hoy"] == 0
    assert resultado["rrhh"]["empleados_activos"] == 0
    assert resultado["comparativo_sucursales"] == []
    assert mock_db.rollback.called


def test_kpis_ejecutivos_cache_headers_y_force_refresh():
    _override_gerente()
    mock_data = {
        "fecha_consulta": "2026-11-28",
        "ventas_hoy_monto": Decimal("1000.00"),
        "ventas_hoy_cantidad": 2,
        "cuentas_cobrar_saldo_total": Decimal("500.00"),
        "cuentas_cobrar_en_mora": Decimal("100.00"),
        "vales_caja_chica_pendientes_cantidad": 1,
        "vales_caja_chica_pendientes_monto": Decimal("50.00"),
        "saldos_bancarios_total": Decimal("12000.00"),
        "bancos": [],
        "alertas": [],
    }
    llamadas = {"count": 0}

    def fake_kpis(self, id_sucursal=None, force_refresh=False):
        cache_key = f"gerencia:kpis_ejecutivos:{id_sucursal or 'todas'}"
        if not force_refresh:
            c = memory_cache.get(cache_key)
            if c is not None:
                self.last_cache_hit = True
                return c
        self.last_cache_hit = False
        llamadas["count"] += 1
        memory_cache.set(cache_key, mock_data, ttl=45)
        return mock_data

    with patch.object(GerenciaRepository, "ObtenerKPIsEjecutivos", fake_kpis):
        client = TestClient(app)
        r1 = client.get("/gerencia/kpis-ejecutivos")
        assert r1.status_code == 200
        assert r1.headers["X-Cache-Lookup"] == "MISS"

        r2 = client.get("/gerencia/kpis-ejecutivos")
        assert r2.status_code == 200
        assert r2.headers["X-Cache-Lookup"] == "HIT"
        assert llamadas["count"] == 1

        r3 = client.get("/gerencia/kpis-ejecutivos?force_refresh=true")
        assert r3.status_code == 200
        assert r3.headers["X-Cache-Lookup"] == "MISS"
        assert llamadas["count"] == 2


# =============================================================================
# 3. ADMIN-RESUMEN NORMALIZADO Y CACHÉ EN INICIO-RESUMEN
# =============================================================================

def test_admin_resumen_normaliza_campos_y_cachea():
    _override_gerente()

    mock_tesoreria = MagicMock()
    mock_tesoreria.repo.caller.LlamarUnRegistro.return_value = {
        "TotalBancosBOB": 50000.0,
        "TotalBancosUSD": 1200.0,
        "TotalCuentasPagar": 8500.0,
        "TotalCuentasCobrar": 19000.0,
    }
    mock_tesoreria.ListarCuentasBancarias.return_value = [
        {"IdCuentaBancaria": 1, "NombreBanco": "BNB", "Moneda": "BOB", "SaldoActual": 50000.0, "Activa": True}
    ]
    mock_tesoreria.ObtenerEstadoCajaActual.return_value = {
        "CajaAbierta": True,
        "Detalle": {"IdAperturaCierreCaja": 7, "SaldoTeorico": 3250.75},
    }

    mock_cxp = MagicMock()
    mock_cxp.repo.caller.LlamarUnRegistro.return_value = {
        "TotalDeuda": 8500.0,
        "TotalCuentas": 4,
        "FacturasPendientes": 3,
        "FacturasVencidas": 1,
        "ProveedoresConDeuda": 2,
        "TotalProveedores": 5,
    }

    mock_cxc = MagicMock()
    mock_cxc.ObtenerResumenCartera.return_value = []
    mock_rrhh = MagicMock()
    mock_rrhh.ObtenerResumenKPIs.return_value = {"TotalEmpleadosActivos": 12}
    mock_ruta = MagicMock()
    mock_ruta.ListarAsignaciones.return_value = []
    mock_ruta.ListarRepartidores.return_value = []

    with (
        patch("app.Services.Contabilidad.TesoreriaService.TesoreriaService", return_value=mock_tesoreria),
        patch("app.Services.Contabilidad.CuentasCobrarService.CuentasCobrarService", return_value=mock_cxc),
        patch("app.Services.Contabilidad.CuentasPagarService.CuentasPagarService", return_value=mock_cxp),
        patch("app.Services.RRHH.RRHHService.RRHHService", return_value=mock_rrhh),
        patch("app.Services.Logistica.RutaService.RutaService", return_value=mock_ruta),
    ):
        client = TestClient(app)

        r1 = client.get("/gerencia/admin-resumen")
        assert r1.status_code == 200
        assert r1.headers["X-Cache-Lookup"] == "MISS"
        body = r1.json()

        assert body["bancos"][0]["TipoMoneda"] == "BOB"
        assert body["kpis_cxp"]["TotalSaldoPendiente"] == 8500.0
        assert body["kpis_cxp"]["TotalPorPagar"] == 8500.0
        assert body["caja"]["SaldoActual"] == 3250.75
        assert body["caja"]["Cerrado"] is False

        r2 = client.get("/gerencia/admin-resumen")
        assert r2.status_code == 200
        assert r2.headers["X-Cache-Lookup"] == "HIT"
        assert mock_tesoreria.ListarCuentasBancarias.call_count == 1

        r3 = client.get("/gerencia/admin-resumen?force_refresh=true")
        assert r3.status_code == 200
        assert r3.headers["X-Cache-Lookup"] == "MISS"
        assert mock_tesoreria.ListarCuentasBancarias.call_count == 2


def test_inicio_resumen_tesoreria_logistica_rrhh_cache_e_invalidacion():
    _override_gerente()
    client = TestClient(app)

    # A. Tesorería inicio-resumen
    mock_tes = MagicMock()
    mock_tes.repo.caller.LlamarUnRegistro.return_value = {
        "TotalBancosBOB": 100.0, "TotalBancosUSD": 0.0,
        "TotalCuentasPagar": 0.0, "TotalCuentasCobrar": 0.0,
    }
    mock_tes.ObtenerEstadoCajaActual.return_value = {"CajaAbierta": False, "Detalle": None}
    mock_tes.ListarCuentasBancarias.return_value = []
    mock_tes.ListarMovimientosCaja.return_value = []
    mock_tes.CrearCuentaBancaria.return_value = {
        "IdCuentaBancaria": 9, "NombreBanco": "Banco Unión", "Sigla": "BUN",
        "NumeroCuenta": "123", "TipoCuenta": "Corriente", "Moneda": "BOB",
        "SaldoActual": 0.0, "Activa": True,
    }

    with (
        patch("app.Routes.Contabilidad.TesoreriaRouter.TesoreriaService", return_value=mock_tes),
        patch("app.Services.Contabilidad.CuentasCobrarService.CuentasCobrarService"),
        patch("app.Services.Contabilidad.CuentasPagarService.CuentasPagarService"),
    ):
        t1 = client.get("/tesoreria/inicio-resumen")
        assert t1.status_code == 200
        assert t1.headers["X-Cache-Lookup"] == "MISS"

        t2 = client.get("/tesoreria/inicio-resumen")
        assert t2.status_code == 200
        assert t2.headers["X-Cache-Lookup"] == "HIT"

        # Mutación invalida dashboard:tesoreria: y gerencia:
        memory_cache.set("gerencia:dashboard_ejecutivo:todas:7", {"dummy": True}, ttl=60)
        m_tes = client.post(
            "/tesoreria/bancos",
            json={
                "NombreBanco": "Banco Unión",
                "Sigla": "BUN",
                "NumeroCuenta": "123",
                "TipoCuenta": "Corriente",
                "Moneda": "BOB",
                "SaldoActual": 0.0,
                "Activa": True,
            },
        )
        assert m_tes.status_code == 200
        assert memory_cache.get("gerencia:dashboard_ejecutivo:todas:7") is None

        t3 = client.get("/tesoreria/inicio-resumen")
        assert t3.status_code == 200
        assert t3.headers["X-Cache-Lookup"] == "MISS"

    # B. Logística inicio-resumen
    mock_ruta = MagicMock()
    mock_ruta.ListarAsignaciones.return_value = []
    mock_ruta.ListarRepartidores.return_value = []
    mock_ruta.ListarZonas.return_value = []
    mock_ruta.ListarRutas.return_value = []
    mock_ruta.GenerarRutasDiarias.return_value = {"generadas": 3}

    with (
        patch("app.Routes.Logistica.RutaRouter.RutaService", return_value=mock_ruta),
        patch("app.Services.Logistica.ClienteService.ClienteService"),
    ):
        l1 = client.get("/logistica/inicio-resumen?fecha=2026-11-28")
        assert l1.status_code == 200
        assert l1.headers["X-Cache-Lookup"] == "MISS"

        l2 = client.get("/logistica/inicio-resumen?fecha=2026-11-28")
        assert l2.status_code == 200
        assert l2.headers["X-Cache-Lookup"] == "HIT"

        l_force = client.get("/logistica/inicio-resumen?fecha=2026-11-28&force_refresh=true")
        assert l_force.status_code == 200
        assert l_force.headers["X-Cache-Lookup"] == "MISS"

        m_log = client.post("/logistica/rutas/generar-diarias?fecha=2026-11-28")
        assert m_log.status_code == 200
        l3 = client.get("/logistica/inicio-resumen?fecha=2026-11-28")
        assert l3.headers["X-Cache-Lookup"] == "MISS"

    # C. RRHH inicio-resumen
    mock_rrhh = MagicMock()
    mock_rrhh.ObtenerResumenKPIs.return_value = {"TotalEmpleadosActivos": 10}
    mock_rrhh.ListarEmpleados.return_value = []
    mock_rrhh.ListarAsistencias.return_value = []
    mock_rrhh.ListarTurnos.return_value = []
    mock_rrhh.CrearTurno.return_value = {"IdTurno": 1, "Nombre": "Mañana"}

    with patch("app.Routes.RRHH.RRHHRouter.RRHHService", return_value=mock_rrhh):
        h1 = client.get("/rrhh/inicio-resumen?fecha=2026-11-28")
        assert h1.status_code == 200
        assert h1.headers["X-Cache-Lookup"] == "MISS"

        h2 = client.get("/rrhh/inicio-resumen?fecha=2026-11-28")
        assert h2.status_code == 200
        assert h2.headers["X-Cache-Lookup"] == "HIT"

        m_rrhh = client.post(
            "/rrhh/turnos",
            json={
                "NombreTurno": "Mañana",
                "HoraInicio": "08:00",
                "HoraFin": "12:00",
                "Area": "Administración",
            },
        )
        assert m_rrhh.status_code == 201
        h3 = client.get("/rrhh/inicio-resumen?fecha=2026-11-28")
        assert h3.headers["X-Cache-Lookup"] == "MISS"


def test_gerencia_repository_usa_columna_activa_en_sucursales_y_ruta_consolidada():
    from pathlib import Path
    src = Path("app/Repository/Gerencia/GerenciaRepository.py").read_text(encoding="utf-8")
    assert "COALESCE(activo, true)" not in src
    assert "COALESCE(activa, true)" in src
    assert "COALESCE(s.activa, true)" in src
    assert "def _ejecutar_dashboard_consolidado_pg" in src

