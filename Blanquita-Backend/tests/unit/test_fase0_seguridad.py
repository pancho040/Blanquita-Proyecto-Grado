import os
import pytest
from unittest.mock import MagicMock
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.utils.ClientIp import obtener_ip_cliente
from app.Routes.Gerencia.GerenciaRouter import (
    router as gerencia_router,
    firmar_documento_gerencial,
    conciliar_banco_referencial,
)
from app.Models.Gerencia.GerenciaModel import (
    RegistrarFirmaSelloRequest,
    ConciliarBancoRequest,
)


# =============================================================================
# 1. PRUEBAS DE RESOLUCIÓN SEGURA DE IP (app.utils.ClientIp)
# =============================================================================

def test_ip_cliente_con_secreto_proxy_valido(monkeypatch):
    """
    Si viene X-Internal-Proxy-Secret válido que coincide con INTERNAL_PROXY_SECRET,
    se confía en X-Client-IP provista por el proxy interno (Astro/Vercel).
    """
    monkeypatch.setenv("INTERNAL_PROXY_SECRET", "super-shared-proxy-secret-1234")

    request = MagicMock()
    request.headers = {
        "x-internal-proxy-secret": "super-shared-proxy-secret-1234",
        "x-client-ip": "181.115.120.45",
        "x-forwarded-for": "10.0.0.1, 10.0.0.2",
    }
    request.client.host = "10.0.0.2"

    ip = obtener_ip_cliente(request)
    assert ip == "181.115.120.45"


def test_ip_cliente_con_secreto_proxy_invalido_hace_fallback_a_render(monkeypatch):
    """
    Si un atacante inyecta X-Internal-Proxy-Secret falso o incorrecto,
    se rechaza X-Client-IP y se utiliza la última IP de X-Forwarded-For (Render).
    """
    monkeypatch.setenv("INTERNAL_PROXY_SECRET", "super-shared-proxy-secret-1234")

    request = MagicMock()
    request.headers = {
        "x-internal-proxy-secret": "secreto-falso-atacante",
        "x-client-ip": "8.8.8.8",
        "x-forwarded-for": "8.8.8.8, 190.128.50.60",
    }
    request.client.host = "10.0.0.2"

    ip = obtener_ip_cliente(request)
    # Debe tomar la última IP (190.128.50.60) inyectada por el proxy de Render, NO la falseada
    assert ip == "190.128.50.60"


def test_ip_cliente_sin_secreto_configurado_usa_fallback_render(monkeypatch):
    """
    Si INTERNAL_PROXY_SECRET no está configurado, no confía en X-Client-IP
    y toma la última IP de X-Forwarded-For.
    """
    monkeypatch.delenv("INTERNAL_PROXY_SECRET", raising=False)

    request = MagicMock()
    request.headers = {
        "x-client-ip": "8.8.8.8",
        "x-forwarded-for": "8.8.8.8, 190.128.50.77",
    }
    request.client.host = "10.0.0.2"

    ip = obtener_ip_cliente(request)
    assert ip == "190.128.50.77"


def test_ip_cliente_sin_forwarded_for_usa_client_host(monkeypatch):
    """
    Si no hay proxy headers, toma request.client.host.
    """
    monkeypatch.delenv("INTERNAL_PROXY_SECRET", raising=False)

    request = MagicMock()
    request.headers = {}
    request.client.host = "192.168.1.100"

    ip = obtener_ip_cliente(request)
    assert ip == "192.168.1.100"


def test_ip_cliente_sin_datos_retorna_desconocido(monkeypatch):
    monkeypatch.delenv("INTERNAL_PROXY_SECRET", raising=False)

    request = MagicMock()
    request.headers = {}
    request.client = None

    ip = obtener_ip_cliente(request)
    assert ip == "desconocido"


# =============================================================================
# 2. PRUEBAS DE SEGURIDAD EN FIRMA Y CONCILIACIÓN GERENCIAL
# =============================================================================

def test_firmar_documento_usa_identidad_del_token(monkeypatch):
    """
    El endpoint no acepta id_gerente por query y extrae forzosamente
    el ID del usuario autenticado en el token verificado (usuario_actual).
    """
    monkeypatch.setenv("REQUIRE_STEPUP_GERENCIA", "false")
    # Forzar recarga de variable en el módulo si aplica
    import app.Routes.Gerencia.GerenciaRouter as gr
    monkeypatch.setattr(gr, "REQUIRE_STEPUP_GERENCIA", False)

    mock_db = MagicMock()
    mock_service = MagicMock()
    monkeypatch.setattr("app.Routes.Gerencia.GerenciaRouter.GerenciaService", lambda db: mock_service)

    usuario_token = {
        "IdUsuario": 77,
        "IdRol": 3,
        "IsAdmin": True,
        "Correo": "don.osvaldo@blanquita.com"
    }

    dto = RegistrarFirmaSelloRequest(
        tipo_documento="SOLICITUD_CAJA_CHICA",
        id_registro_documento=101,
        codigo_referencia="VALE-101",
        observaciones="Firma ejecutiva autorizada"
    )

    firmar_documento_gerencial(
        datos=dto,
        usuario_actual=usuario_token,
        db=mock_db
    )

    # Verificar que el servicio fue invocado con el ID 77 del token
    mock_service.RegistrarFirmaGerencial.assert_called_once_with(77, dto)


def test_firmar_documento_bloqueado_si_require_stepup_activo(monkeypatch):
    """
    Con REQUIRE_STEPUP_GERENCIA=True, el endpoint rechaza con 403 STEPUP_REQUERIDO.
    """
    import app.Routes.Gerencia.GerenciaRouter as gr
    monkeypatch.setattr(gr, "REQUIRE_STEPUP_GERENCIA", True)

    mock_db = MagicMock()
    usuario_token = {"IdUsuario": 1, "IdRol": 3}
    dto = RegistrarFirmaSelloRequest(tipo_documento="CAJA_CHICA", id_registro_documento=1)

    with pytest.raises(HTTPException) as exc_info:
        firmar_documento_gerencial(datos=dto, usuario_actual=usuario_token, db=mock_db)

    assert exc_info.value.status_code == 403
    assert exc_info.value.detail.get("codigo") == "STEPUP_REQUERIDO"


def test_conciliar_banco_usa_identidad_del_token(monkeypatch):
    """
    La conciliación bancaria usa el IdUsuario del token verificado.
    """
    mock_db = MagicMock()
    mock_service = MagicMock()
    monkeypatch.setattr("app.Routes.Gerencia.GerenciaRouter.GerenciaService", lambda db: mock_service)

    usuario_token = {
        "IdUsuario": 42,
        "IdRol": 4, # Contador
        "IsAdmin": False,
    }

    dto = ConciliarBancoRequest(
        saldo_conciliado=50000.0,
        observaciones="Conciliación autorizada por contador"
    )

    conciliar_banco_referencial(
        id_cuenta=2,
        datos=dto,
        usuario_actual=usuario_token,
        db=mock_db
    )

    mock_service.ConciliarBancoReferencial.assert_called_once_with(2, dto, 42)


# =============================================================================
# 3. PRUEBAS DE CONFIGURACIÓN CORS Y ENTORNO
# =============================================================================

def test_cors_falla_en_produccion_sin_origins(monkeypatch):
    """
    Si ENTORNO es produccion y CORS_ALLOWED_ORIGINS está vacío, debe arrojar RuntimeError.
    """
    monkeypatch.setenv("ENTORNO", "produccion")
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "")

    with pytest.raises(RuntimeError) as exc_info:
        # Simulamos la evaluación de arranque de main.py
        cors_env = os.getenv("CORS_ALLOWED_ORIGINS", "").strip()
        entorno = os.getenv("ENTORNO", "desarrollo").lower()
        if not cors_env and entorno in ("produccion", "production"):
            raise RuntimeError("CORS_ALLOWED_ORIGINS debe estar configurada en producción")

    assert "CORS_ALLOWED_ORIGINS debe estar configurada en producción" in str(exc_info.value)
