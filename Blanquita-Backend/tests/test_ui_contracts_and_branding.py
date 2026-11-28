"""Pruebas unitarias de armonización de contratos UI, Branding, Estados y Errores."""
from datetime import date, datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded

from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Auth.Limiter import ResilientLimiter
from app.Config.supabase import get_db
from app.Constants.Branding import (
    BG_APP,
    BG_SUBTLE,
    BG_SURFACE,
    BORDER_DEFAULT,
    BRAND_PRIMARY,
    BRAND_PRIMARY_DARK,
    DANGER,
    DANGER_BG,
    INFO,
    INFO_BG,
    PALETA_ESTADOS,
    RAZON_SOCIAL,
    SLATE_50,
    SLATE_100,
    SLATE_200,
    SLATE_600,
    SLATE_700,
    SLATE_900,
    SUCCESS,
    SUCCESS_BG,
    WARNING,
    WARNING_BG,
    WHITE,
    hex_to_rgba,
)
from app.Constants.Estados import (
    EstadoOperativo,
    categoria_semantica_estado,
    normalizar_estado,
)
from app.Models.Common.ResponseModels import ErrorResponse, PaginatedResponse
from app.Models.RRHH.RRHHModel import TurnoCrear, TurnoResponse
from app.Reportes.LayoutFirmas import SlotFirma, generar_pdf_sintetico_con_marcos
from app.Reportes.reporte import Reporte
from app.Routes.Usuario.AuthRouter import AuthRouter
from app.Routes.Usuario.UsuarioRouter import _PREFERENCIAS_UI_CACHE
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.main import (
    DEBUG_ACTIVO,
    ENTORNO,
    app,
    custom_rate_limit_exceeded_handler,
    custom_unhandled_exception_handler,
    custom_validation_exception_handler,
)


# =============================================================================
# 1. BRANDING (DESIGN.md)
# =============================================================================

def test_branding_constantes_alineadas_con_design_md():
    assert RAZON_SOCIAL == "Papelera Blanquita S.R.L."
    assert BRAND_PRIMARY == "#1C96C5"
    assert BRAND_PRIMARY_DARK == "#157A9E"

    assert SLATE_900 == "#0F172A"
    assert SLATE_700 == "#334155"
    assert SLATE_600 == "#475569"
    assert SLATE_200 == "#E2E8F0"
    assert SLATE_100 == "#F1F5F9"
    assert SLATE_50 == "#F8FAFC"
    assert WHITE == "#FFFFFF"
    assert (BG_APP, BG_SURFACE, BG_SUBTLE, BORDER_DEFAULT) == (
        SLATE_50,
        WHITE,
        SLATE_100,
        SLATE_200,
    )

    assert SUCCESS == "#15803D"
    assert SUCCESS_BG == "#F0FDF4"
    assert WARNING == "#B45309"
    assert WARNING_BG == "#FFFBEB"
    assert DANGER == "#B91C1C"
    assert DANGER_BG == "#FEF2F2"
    assert INFO == "#0369A1"
    assert INFO_BG == "#F0F9FF"

    assert set(PALETA_ESTADOS.keys()) == {"success", "warning", "danger", "info", "neutral"}
    assert hex_to_rgba("#1C96C5") == (28, 150, 197, 255)
    assert hex_to_rgba("#157A9E", alpha=200) == (21, 122, 158, 200)


# =============================================================================
# 2. ESTADOS CANÓNICOS Y NORMALIZACIÓN
# =============================================================================

@pytest.mark.parametrize(
    "entrada,esperado,categoria",
    [
        ("Pagado", "PAGADO", "success"),
        ("Pagada", "PAGADO", "success"),
        ("Aprobado", "APROBADO", "success"),
        ("Aprobada", "APROBADO", "success"),
        ("Rechazado", "RECHAZADO", "danger"),
        ("Rechazada", "RECHAZADO", "danger"),
        ("Cancelado", "CANCELADO", "danger"),
        ("Cancelada", "CANCELADO", "danger"),
        ("Anulado", "ANULADO", "danger"),
        ("Anulada", "ANULADO", "danger"),
        ("Observado", "OBSERVADO", "warning"),
        ("Observada", "OBSERVADO", "warning"),
        ("Rendido", "RENDIDO", "success"),
        ("Rendida", "RENDIDO", "success"),
        ("Firmado", "FIRMADO", "info"),
        ("Firmada", "FIRMADO", "info"),
        ("Pendiente", "PENDIENTE", "warning"),
        ("PENDIENTE_APROBACION", "PENDIENTE_APROBACION", "warning"),
        ("En Ruta", "EN_RUTA", "warning"),
        ("EN_RUTA", "EN_RUTA", "warning"),
        ("EN_TRANSITO", "EN_TRANSITO", "warning"),
        ("En Tránsito", "EN_TRANSITO", "warning"),
        ("Parcial", "PARCIAL", "warning"),
        ("Vencido", "VENCIDO", "danger"),
        ("Vencida", "VENCIDO", "danger"),
        ("Activo", "ACTIVO", "info"),
        ("Activa", "ACTIVO", "info"),
        ("Entregado", "ENTREGADO", "success"),
        ("Completado", "COMPLETADO", "success"),
        ("Finalizada", "COMPLETADO", "success"),
    ],
)
def test_estados_normalizacion_y_categoria(entrada, esperado, categoria):
    assert normalizar_estado(entrada) == esperado
    assert categoria_semantica_estado(entrada) == categoria


def test_estados_enum_y_vacios():
    assert normalizar_estado(EstadoOperativo.PAGADO) == "PAGADO"
    assert normalizar_estado(None) == ""
    assert normalizar_estado("   ") == ""
    assert categoria_semantica_estado(None) == "neutral"
    assert normalizar_estado("En Revisión Técnica") == "EN_REVISION_TECNICA"


# =============================================================================
# 3. MODELOS COMUNES DE RESPUESTA
# =============================================================================

def test_response_models_paginacion_y_error():
    pag = PaginatedResponse[dict].construir(items=[{"id": 1}], total=45, page=2, limit=20)
    assert pag.total == 45
    assert pag.page == 2
    assert pag.limit == 20
    assert pag.total_paginas == 3

    err = ErrorResponse(
        codigo="VALIDATION_ERROR",
        mensaje="Datos inválidos",
        detail="Datos inválidos",
        errores_campo={"tema": "Valor no permitido"},
    )
    assert err.codigo == "VALIDATION_ERROR"
    assert err.errores_campo == {"tema": "Valor no permitido"}


# =============================================================================
# 4. HANDLERS DE ERROR 422, 429, 500 Y DEBUG GATING
# =============================================================================

def test_handler_422_devuelve_sobre_estandarizado():
    client = TestClient(app)
    resp = client.post("/auth/login", json={})
    assert resp.status_code == 422
    body = resp.json()
    assert body["codigo"] == "VALIDATION_ERROR"
    assert isinstance(body["mensaje"], str) and body["mensaje"]
    assert body["detail"] == body["mensaje"]
    assert isinstance(body["errores_campo"], dict) and len(body["errores_campo"]) >= 1
    assert isinstance(body["errores"], list) and len(body["errores"]) >= 1


def test_handler_429_devuelve_sobre_json_estandarizado():
    test_app = FastAPI()
    test_limiter = ResilientLimiter(
        key_func=lambda request: "test-429-key",
        storage_uri="memory://",
        strategy="fixed-window",
    )
    test_app.state.limiter = test_limiter
    test_app.add_exception_handler(RateLimitExceeded, custom_rate_limit_exceeded_handler)

    @test_app.get("/ping-limit")
    @test_limiter.limit("1/minute")
    def ping_limit(request: Request):
        return {"ok": True}

    client = TestClient(test_app)
    assert client.get("/ping-limit").status_code == 200
    r2 = client.get("/ping-limit")
    assert r2.status_code == 429
    data = r2.json()
    assert data["codigo"] == "RATE_LIMIT_EXCEEDED"
    assert "Límite de solicitudes excedido" in data["mensaje"]
    assert data["detail"] == data["mensaje"]
    assert data["error"] == data["mensaje"]


def test_handler_500_devuelve_sobre_json_estandarizado():
    # Verifica que app registra el handler global de Exception y respeta ENTORNO para debug
    assert app.exception_handlers.get(Exception) is custom_unhandled_exception_handler
    assert DEBUG_ACTIVO == (ENTORNO not in ("produccion", "production"))

    # En modo producción (debug=False), Starlette invoca el handler 500 JSON seguro sin filtrar tracebacks
    prod_app = FastAPI(debug=False)
    prod_app.add_exception_handler(Exception, custom_unhandled_exception_handler)

    @prod_app.get("/__test_internal_error_ui_contracts")
    def boom():
        raise RuntimeError("Fallo simulado interno")

    client = TestClient(prod_app, raise_server_exceptions=False)
    resp = client.get("/__test_internal_error_ui_contracts")
    assert resp.status_code == 500
    data = resp.json()
    assert data["codigo"] == "INTERNAL_ERROR"
    assert data["mensaje"] == "Error interno del servidor"
    assert data["detail"] == "Error interno del servidor"


# =============================================================================
# 5. ALIAS AUDITORÍA Y RUTA ÚNICA /cambiar-contrasena
# =============================================================================

def test_alias_rutas_auditoria_admin_y_administracion():
    mock_db = MagicMock()
    count_res = MagicMock()
    count_res.fetchone.return_value = (1,)
    rows_res = MagicMock()
    rows_res.mappings.return_value.fetchall.return_value = [
        {"IdAuditLog": 10, "Accion": "CREACION", "TablaAfectada": "Usuario"}
    ]
    mock_db.execute.side_effect = [count_res, rows_res] * 4

    user_gerente = {
        "IdUsuario": 1,
        "IdRol": 3,
        "IsAdmin": True,
        "IdSucursal": 1,
    }
    alcance_mock = AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=None,
        sucursal_asignada_defecto=1,
    )

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: user_gerente
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: alcance_mock

    try:
        client = TestClient(app)
        for ruta in (
            "/admin/auditoria",
            "/api/admin/auditoria",
            "/administracion/auditoria",
            "/api/administracion/auditoria",
        ):
            r = client.get(ruta)
            assert r.status_code == 200, f"Falló {ruta}: {r.status_code} {r.text}"
            body = r.json()
            assert body["total"] == 1
            assert len(body["items"]) == 1
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


def test_ruta_cambiar_contrasena_no_duplicada():
    rutas_router = [
        r for r in AuthRouter.routes
        if getattr(r, "path", "").endswith("/cambiar-contrasena")
        and "POST" in getattr(r, "methods", set())
    ]
    assert len(rutas_router) == 1

    schema = app.openapi()
    paths = schema.get("paths", {})
    assert "/auth/cambiar-contrasena" in paths
    assert "post" in paths["/auth/cambiar-contrasena"]
    assert "/api/auth/cambiar-contrasena" in paths
    assert "post" in paths["/api/auth/cambiar-contrasena"]


# =============================================================================
# 6. PREFERENCIAS UI DE USUARIO (GET / PATCH)
# =============================================================================

def test_usuario_preferencias_ui_get_patch_y_validacion():
    uid_prueba = 987654
    _PREFERENCIAS_UI_CACHE.pop(uid_prueba, None)

    mock_db = MagicMock()
    # Simular que BD no tiene tabla/falla en savepoint -> debe operar sin errores con caché en memoria
    mock_db.begin_nested.side_effect = RuntimeError("Tabla no disponible en test")

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: {"IdUsuario": uid_prueba, "IdRol": 4}

    try:
        client = TestClient(app)

        r_get = client.get("/Usuario/preferencias")
        assert r_get.status_code == 200
        assert r_get.json() == {"tema": "light", "densidad": "comfortable"}

        r_patch = client.patch("/Usuario/preferencias", json={"tema": "dark", "densidad": "compact"})
        assert r_patch.status_code == 200
        assert r_patch.json() == {"tema": "dark", "densidad": "compact"}

        r_get_2 = client.get("/api/Usuario/preferencias")
        assert r_get_2.status_code == 200
        assert r_get_2.json() == {"tema": "dark", "densidad": "compact"}

        # Actualización parcial mantiene el otro campo
        r_patch_2 = client.patch("/Usuario/preferencias", json={"tema": "system"})
        assert r_patch_2.status_code == 200
        assert r_patch_2.json() == {"tema": "system", "densidad": "compact"}

        # Valor inválido retorna 422 con sobre unificado
        r_bad = client.patch("/Usuario/preferencias", json={"tema": "neon"})
        assert r_bad.status_code == 422
        assert r_bad.json()["codigo"] == "VALIDATION_ERROR"
        assert "tema" in r_bad.json()["errores_campo"]
    finally:
        _PREFERENCIAS_UI_CACHE.pop(uid_prueba, None)
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# 7. PDFS, QR VERIFIER HTML Y HEX DEFAULTS (#1C96C5)
# =============================================================================

def test_pdf_y_branding_defaults():
    assert Reporte.EMPRESA == "Papelera Blanquita S.R.L."
    assert Reporte.COLOR_PRIMARIO.hexval().lower() == "0x1c96c5"

    rep = Reporte("Reporte de Prueba", subtitulo="Sucre")
    rep.tabla([("Columna", "col")], [{"col": "Valor"}])
    pdf_bytes = rep.a_pdf()
    assert pdf_bytes.startswith(b"%PDF-")

    slot = SlotFirma(clave="GERENCIA", orden=1, etiqueta="Gerencia", pagina=1, x=40, y=60, ancho=200, alto=75)
    pdf_sintetico = generar_pdf_sintetico_con_marcos(paginas=1, slots=[slot])
    assert pdf_sintetico.startswith(b"%PDF-")

    img_sello = PdfFirmaService.generar_apariencia_visual(
        slot=slot,
        imagen_firma_bytes=None,
        datos_firmante={"nombre": "Ana Pérez", "ci": "1234567", "rol": "Gerencia"},
    )
    assert img_sello.mode == "RGBA"

    turno = TurnoCrear(NombreTurno="Mañana", HoraInicio="08:00", HoraFin="16:00")
    assert turno.Color == "#1C96C5"
    turno_resp = TurnoResponse(IdTurno=1, NombreTurno="Mañana", HoraInicio="08:00", HoraFin="16:00")
    assert turno_resp.Color == "#1C96C5"


def test_qr_verificador_html_usa_paleta_design_md_y_branding():
    mock_db = MagicMock()
    doc_result = MagicMock()
    doc_result.mappings.return_value.first.return_value = {
        "id": "00000000-0000-0000-0000-000000000001",
        "TipoReporte": "FLUJO_CAJA",
        "Estado": "FIRMADO",
        "FechaCreacion": datetime(2026, 11, 20, 12, 0, tzinfo=timezone.utc),
        "FechaCompletado": datetime(2026, 11, 20, 12, 5, tzinfo=timezone.utc),
        "SlotsSnapshot": [{"clave": "CONTABILIDAD", "etiqueta": "Contabilidad"}],
    }
    firmas_result = MagicMock()
    firmas_result.mappings.return_value.fetchall.return_value = [
        {
            "Secuencia": 1,
            "ClaveSlot": "CONTABILIDAD",
            "EtiquetaSlot": "Contabilidad",
            "TipoEvento": "FIRMA",
            "HashPrevio": None,
            "HashRegistro": "abc123",
        }
    ]
    not_found_result = MagicMock()
    not_found_result.mappings.return_value.first.return_value = None

    mock_db.execute.side_effect = [doc_result, firmas_result, not_found_result]
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        client = TestClient(app)

        r_ok = client.get("/v/TESTCODE12345678", headers={"Accept": "text/html"})
        assert r_ok.status_code == 200
        html_ok = r_ok.text
        assert "Papelera Blanquita S.R.L." in html_ok
        assert "#1C96C5" in html_ok
        assert "#15803D" in html_ok
        assert "border-radius: 4px" in html_ok
        assert "border-radius: 12px" not in html_ok

        r_404 = client.get("/v/NOEXISTE12345678", headers={"Accept": "text/html"})
        assert r_404.status_code == 404
        html_404 = r_404.text
        assert "Papelera Blanquita S.R.L." in html_404
        assert "#1C96C5" in html_404
        assert "#B91C1C" in html_404
        assert "border-radius: 4px" in html_404
    finally:
        app.dependency_overrides.pop(get_db, None)


# =============================================================================
# 8. HISTORIAL CHOFER MÓVIL: TOTAL REAL DE PAGINACIÓN
# =============================================================================

def test_chofer_movil_historial_devuelve_total_real():
    mock_db = MagicMock()
    res_rows = MagicMock()
    res_rows.mappings.return_value.fetchall.return_value = [
        {
            "fecha": date(2026, 11, 20),
            "id_asignacion": 101,
            "nombre_ruta": "Ruta Norte",
            "estado_asignacion": "Finalizada",
            "estado_operativo": "COMPLETADA",
            "paradas_totales": 5,
            "paradas_entregadas": 5,
            "paradas_no_entregadas": 0,
            "monto_cobrado_total": 1250.5,
            "_total_registros": 25,
        },
        {
            "fecha": date(2026, 11, 19),
            "id_asignacion": 100,
            "nombre_ruta": "Ruta Sur",
            "estado_asignacion": "Finalizada",
            "estado_operativo": "COMPLETADA",
            "paradas_totales": 4,
            "paradas_entregadas": 4,
            "paradas_no_entregadas": 0,
            "monto_cobrado_total": 980.0,
            "_total_registros": 25,
        },
    ]
    mock_db.execute.return_value = res_rows

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: {"IdUsuario": 42, "IdRol": 6, "IsAdmin": False}

    try:
        client = TestClient(app)
        r = client.get("/api/movil/v1/chofer/historial?limit=2&offset=0")
        assert r.status_code == 200
        datos = r.json()["datos"]
        assert len(datos["historial"]) == 2
        assert datos["total"] == 25
        assert "_total_registros" not in datos["historial"][0]
    finally:
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_current_user, None)
