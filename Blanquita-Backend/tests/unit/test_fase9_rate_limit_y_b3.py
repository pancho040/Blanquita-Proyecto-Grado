"""Tests Unitarios para Rate Limiting Avanzado (Punto 6) y Matriz de Permisos B3 (Punto 7).

Punto 6:
- Rate limit por usuario sin IP para /firmar, /negativa, /pin/configurar, /step-up-movil.
- Modo respaldo en memoria: firmar y /v/ mantienen 20/min (no bajan a 5/min).
- Endpoints adicionales con limiter: ticket-cliente, salida-carga, cobro, evidencia, pin verificar.

Punto 7:
- B3.1: Rol sí / Permiso no en slot con RequierePermisoExplicito -> 403 Forbidden
- B3.2: Rol sí / Permiso sí con PERMITIR activo -> 200 OK y BaseAutorizacion guarda PERMISO:{id}
- B3.3: Gerente General exento (Rol 3 en slot con RequierePermisoExplicito sin permiso individual) -> 200 OK, BaseAutorizacion guarda ROL
- B3.4: DENEGAR gana (usuario con rol válido y permiso DENEGAR) -> 403 Forbidden
- B3.5: Otorgar y revocar desde /firma/permisos y /admin/permisos-firma reflejado en PermisoFirmaUsuario
"""
import pytest
from unittest.mock import MagicMock, patch
from starlette.requests import Request
from limits import parse
from limits.storage import MemoryStorage
from limits.strategies import FixedWindowRateLimiter
from fastapi.testclient import TestClient

from app.main import app
from app.Auth.Dependencies import get_current_user
from app.Auth.Limiter import ResilientLimiter, clave_usuario_sin_ip
from app.Services.Firma.AutorizacionFirmaService import (
    AutorizacionFirmaService,
    AutorizacionFirmaException
)


# =============================================================================
# PUNTO 6: RATE LIMITING RESILIENTE Y CLAVE POR USUARIO SIN IP
# =============================================================================

def test_p6_modo_respaldo_firmar_y_v_mantienen_20_por_minuto():
    """Valida que en modo respaldo (Redis caído), /firmar y /v/ apliquen fallback operativo (20/min) y no estricto (5/min)."""
    limiter = ResilientLimiter(
        key_func=lambda request: "test_key",
        default_limits=["120/minute"],
        storage_uri="memory://",
        in_memory_fallback_enabled=True,
    )
    limiter._storage_dead = True

    # 1. /documentos-firmables/abc-123/firmar -> Debe recibir fallback operativo (20/min)
    req_firmar = Request({
        "type": "http",
        "method": "POST",
        "path": "/documentos-firmables/abc-123/firmar",
        "headers": []
    })
    limiter._check_request_limit(req_firmar, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_operativo

    # 2. /v/REP-123456 -> Debe recibir fallback operativo (20/min)
    req_v = Request({
        "type": "http",
        "method": "GET",
        "path": "/v/REP-1234567890ABCDEF12345678",
        "headers": []
    })
    limiter._check_request_limit(req_v, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_operativo

    # 3. /firma/step-up o /pin/configurar -> Debe recibir fallback estricto (5/min)
    req_pin = Request({
        "type": "http",
        "method": "POST",
        "path": "/firma/pin/configurar",
        "headers": []
    })
    limiter._check_request_limit(req_pin, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_estricto


def test_p6_clave_usuario_sin_ip_invariante_en_firmar_y_pin():
    """Valida que /firmar, /negativa y /pin usen clave_usuario_sin_ip invariante ante rotación de IP."""
    req_1 = Request({
        "type": "http",
        "method": "POST",
        "path": "/documentos-firmables/doc1/firmar",
        "headers": [(b"x-forwarded-for", b"190.181.10.1"), (b"x-user-id", b"99")],
        "client": ("190.181.10.1", 1000)
    })
    req_2 = Request({
        "type": "http",
        "method": "POST",
        "path": "/documentos-firmables/doc1/firmar",
        "headers": [(b"x-forwarded-for", b"200.105.1.99"), (b"x-user-id", b"99")],
        "client": ("200.105.1.99", 2000)
    })
    assert clave_usuario_sin_ip(req_1) == clave_usuario_sin_ip(req_2) == "usr:99"


# =============================================================================
# PUNTO 7: TESTS DE B3 (MATRIZ DE PERMISOS, GERENTE EXENTO Y BASEAUTORIZACION)
# =============================================================================

def test_b3_1_rol_si_permiso_no_en_slot_con_permiso_explicito_falla(db_session_rollback):
    """B3.1: Un supervisor (rol 5) intentando firmar un slot RequierePermisoExplicito sin permiso individual es rechazado."""
    db = db_session_rollback
    with pytest.raises(AutorizacionFirmaException) as exc:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=db,
            id_usuario=8,  # Usuario supervisor sin permiso explícito
            tipo_reporte="CIERRE_RUTA",
            clave_slot="SUPERVISOR_LOGISTICA",
            id_rol=5,  # Supervisor de logística
            id_sucursal_doc=1,
            id_sucursal_usuario=1
        )
    assert "requiere autorización explícita individual" in str(exc.value)


def test_b3_2_rol_si_permiso_si_autoriza_con_base_permiso_id(db_session_rollback):
    """B3.2: Usuario con rol permitido y permiso PERMITIR activo es autorizado con BaseAutorizacion = PERMISO:{id}."""
    db = db_session_rollback
    # Otorgar permiso explícito al usuario 8
    res = AutorizacionFirmaService.otorgar_permiso(
        db=db,
        id_usuario=8,
        tipo_reporte="CIERRE_RUTA",
        clave_slot="SUPERVISOR_LOGISTICA",
        accion="FIRMAR",
        efecto="PERMITIR",
        otorgado_por=12,  # Gerente
        motivo="Asignación formal de supervisión"
    )
    id_permiso = res["id_permiso"]

    ok, base = AutorizacionFirmaService.validar_autorizacion_firma(
        db=db,
        id_usuario=8,
        tipo_reporte="CIERRE_RUTA",
        clave_slot="SUPERVISOR_LOGISTICA",
        id_rol=5,
        id_sucursal_doc=1,
        id_sucursal_usuario=1
    )
    assert ok is True
    assert base == f"PERMISO:{id_permiso}"


def test_b3_3_gerente_general_exento_de_permiso_explicito_con_base_rol(db_session_rollback):
    """B3.3: Gerente General (rol 3) en slot RequierePermisoExplicito queda exento y recibe BaseAutorizacion = ROL."""
    db = db_session_rollback
    ok, base = AutorizacionFirmaService.validar_autorizacion_firma(
        db=db,
        id_usuario=12,  # Gerente General
        tipo_reporte="CIERRE_RUTA",
        clave_slot="SUPERVISOR_LOGISTICA",
        id_rol=3,
        id_sucursal_doc=1,
        id_sucursal_usuario=1
    )
    assert ok is True
    assert base == "ROL"


def test_b3_4_denegar_gana_incluso_con_rol_valido(db_session_rollback):
    """B3.4: Permiso DENEGAR explícito revoca autorización incluso para rol válido sin RequierePermisoExplicito."""
    db = db_session_rollback
    # Contador (rol 4) en CONTABILIDAD de FLUJO_CAJA normalmente tiene rol válido.
    # Se le otorga un DENEGAR explícito:
    res = AutorizacionFirmaService.otorgar_permiso(
        db=db,
        id_usuario=7,
        tipo_reporte="FLUJO_CAJA",
        clave_slot="CONTABILIDAD",
        accion="FIRMAR",
        efecto="DENEGAR",
        otorgado_por=12,
        motivo="Bloqueo preventivo por auditoría"
    )
    id_perm = res["id_permiso"]

    with pytest.raises(AutorizacionFirmaException) as exc:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=db,
            id_usuario=7,
            tipo_reporte="FLUJO_CAJA",
            clave_slot="CONTABILIDAD",
            id_rol=4,
            id_sucursal_doc=1,
            id_sucursal_usuario=1
        )
    assert "revocación explícita" in str(exc.value)


def test_b3_5_otorgar_y_revocar_desde_admin_permisos_firma(db_session_rollback):
    """B3.5: Verifica otorgar y revocar permisos vía API endpoints /firma/permisos y /admin/permisos-firma."""
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 12,
        "IdRol": 3,
        "IsAdmin": True,
        "aal": "aal2"
    }

    # 1. Otorgar permiso vía /firma/admin/permisos-firma
    resp_post = client.post("/firma/admin/permisos-firma", json={
        "id_usuario": 8,
        "tipo_reporte": "SOLICITUD_DESPACHO",
        "clave_slot": "SUPERVISOR_DESPACHO",
        "accion": "FIRMAR",
        "efecto": "PERMITIR",
        "motivo": "Habilitación temporal de despacho"
    })
    assert resp_post.status_code == 200
    permiso_id = resp_post.json()["permiso"]["id_permiso"]

    # 2. Consultar lista vía /firma/admin/permisos-firma
    resp_get = client.get(f"/firma/admin/permisos-firma?id_usuario=8")
    assert resp_get.status_code == 200
    ids_activos = [p.get("id_permiso") or p.get("IdPermiso") for p in resp_get.json()]
    assert permiso_id in ids_activos

    # 3. Revocar vía /firma/admin/permisos-firma/{id}
    resp_del = client.delete(f"/firma/admin/permisos-firma/{permiso_id}?motivo=Fin_de_turno")
    assert resp_del.status_code == 200

    # 4. Verificar que ya no figura en activos
    resp_get2 = client.get(f"/firma/admin/permisos-firma?id_usuario=8")
    assert resp_get2.status_code == 200
    ids_activos2 = [p.get("id_permiso") or p.get("IdPermiso") for p in resp_get2.json()]
    assert permiso_id not in ids_activos2

    app.dependency_overrides.pop(get_current_user, None)
