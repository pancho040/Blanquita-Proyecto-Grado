import pytest
from starlette.requests import Request
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.utils.ClientIp import obtener_ip_cliente
from app.Auth.Limiter import limiter, ResilientLimiter


def test_obtener_ip_cliente_desde_x_forwarded_for():
    """Verifica que obtener_ip_cliente extrae la IP final de X-Forwarded-For."""
    scope = {
        "type": "http",
        "headers": [
            (b"x-forwarded-for", b"203.0.113.195, 198.51.100.10")
        ],
        "client": ("10.0.0.1", 12345)
    }
    req = Request(scope)
    ip = obtener_ip_cliente(req)
    assert ip == "198.51.100.10"


def test_rate_limit_usa_x_forwarded_for():
    """Verifica que el Limiter aplica restricciones según la IP provista en X-Forwarded-For."""
    test_app = FastAPI()
    test_limiter = ResilientLimiter(
        key_func=obtener_ip_cliente,
        storage_uri="memory://",
        strategy="fixed-window"
    )
    test_app.state.limiter = test_limiter

    @test_app.get("/test-limited")
    @test_limiter.limit("2/minute")
    def ruta_limitada(request: Request):
        return {"status": "ok", "ip": obtener_ip_cliente(request)}

    client = TestClient(test_app)

    # Cliente A (IP 198.51.100.1) agota su cuota de 2 peticiones
    headers_a = {"X-Forwarded-For": "198.51.100.1"}
    r1 = client.get("/test-limited", headers=headers_a)
    assert r1.status_code == 200
    assert r1.json()["ip"] == "198.51.100.1"

    r2 = client.get("/test-limited", headers=headers_a)
    assert r2.status_code == 200

    r3 = client.get("/test-limited", headers=headers_a)
    assert r3.status_code == 429  # Rate limit excedido para IP A

    # Cliente B (IP 198.51.100.2) con cabecera X-Forwarded-For distinta debe tener cuota disponible
    headers_b = {"X-Forwarded-For": "198.51.100.2"}
    r4 = client.get("/test-limited", headers=headers_b)
    assert r4.status_code == 200
    assert r4.json()["ip"] == "198.51.100.2"
