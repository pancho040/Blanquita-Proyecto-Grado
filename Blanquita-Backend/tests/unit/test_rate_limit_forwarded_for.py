import os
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


def test_cliente_con_x_forwarded_for_falso_no_cambia_clave_rate_limit(monkeypatch):
    """
    Verifica que cuando el proxy sobreescribe y certifica la IP real mediante X-Client-IP
    y X-Internal-Proxy-Secret, un cliente malicioso que intente rotar o falsificar
    X-Forwarded-For no cambia su clave de rate limit en el backend y es bloqueado con 429.
    """
    secret_proxy = "test_internal_proxy_secret_12345678"
    monkeypatch.setenv("INTERNAL_PROXY_SECRET", secret_proxy)

    test_app = FastAPI()
    test_limiter = ResilientLimiter(
        key_func=obtener_ip_cliente,
        storage_uri="memory://",
        strategy="fixed-window"
    )
    test_app.state.limiter = test_limiter

    @test_app.get("/test-proxy-limited")
    @test_limiter.limit("2/minute")
    def ruta_protegida(request: Request):
        return {"status": "ok", "ip": obtener_ip_cliente(request)}

    client = TestClient(test_app)
    ip_real_cliente = "192.168.1.50"

    # Petición 1: Cliente con IP real 192.168.1.50 pero intenta enviar X-Forwarded-For falso "1.1.1.1"
    # El proxy sobreescribe X-Client-IP y X-Forwarded-For con la IP real
    headers_1 = {
        "X-Internal-Proxy-Secret": secret_proxy,
        "X-Client-IP": ip_real_cliente,
        "X-Forwarded-For": ip_real_cliente  # El proxy sobreescribió el valor falso "1.1.1.1"
    }
    res1 = client.get("/test-proxy-limited", headers=headers_1)
    assert res1.status_code == 200
    assert res1.json()["ip"] == ip_real_cliente

    # Petición 2: Mismo cliente intenta enviar X-Forwarded-For falso "2.2.2.2"
    # Nuevamente el proxy lo sobreescribe con ip_real_cliente
    headers_2 = {
        "X-Internal-Proxy-Secret": secret_proxy,
        "X-Client-IP": ip_real_cliente,
        "X-Forwarded-For": ip_real_cliente
    }
    res2 = client.get("/test-proxy-limited", headers=headers_2)
    assert res2.status_code == 200
    assert res2.json()["ip"] == ip_real_cliente

    # Petición 3: Mismo cliente intenta enviar X-Forwarded-For falso "3.3.3.3"
    # La cuota de 2/min ya está agotada para 192.168.1.50 -> 429 Too Many Requests
    headers_3 = {
        "X-Internal-Proxy-Secret": secret_proxy,
        "X-Client-IP": ip_real_cliente,
        "X-Forwarded-For": ip_real_cliente
    }
    res3 = client.get("/test-proxy-limited", headers=headers_3)
    assert res3.status_code == 429


def test_proxy_dos_ips_distintas_astrojs_node_generan_claves_rate_limit_distintas():
    """
    Verifica que dos clientes con IPs distintas en @astrojs/node reenviadas por el proxy
    generan claves de rate limit independientes tanto en IP pura como en clave compuesta IP:usuario.
    """
    from app.Auth.Limiter import clave_ip_usuario

    # Cliente 1 via proxy @astrojs/node
    scope1 = {
        "type": "http",
        "headers": [
            (b"x-forwarded-for", b"198.51.100.1"),
            (b"x-client-ip", b"198.51.100.1"),
            (b"authorization", b"Bearer token_cliente_1")
        ],
        "client": ("127.0.0.1", 50001)
    }
    req1 = Request(scope1)

    # Cliente 2 via proxy @astrojs/node
    scope2 = {
        "type": "http",
        "headers": [
            (b"x-forwarded-for", b"203.0.113.2"),
            (b"x-client-ip", b"203.0.113.2"),
            (b"authorization", b"Bearer token_cliente_2")
        ],
        "client": ("127.0.0.1", 50002)
    }
    req2 = Request(scope2)

    ip1 = obtener_ip_cliente(req1)
    ip2 = obtener_ip_cliente(req2)
    assert ip1 == "198.51.100.1"
    assert ip2 == "203.0.113.2"
    assert ip1 != ip2

    k1 = clave_ip_usuario(req1)
    k2 = clave_ip_usuario(req2)
    assert k1 != k2
    assert k1.startswith("198.51.100.1:")
    assert k2.startswith("203.0.113.2:")

