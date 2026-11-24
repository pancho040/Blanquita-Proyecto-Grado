"""
Pruebas Unitarias de Resiliencia del Rate Limiter (Redis / Upstash Fallback y Contador Compartido)
Sistema ERP Papelera Blanquita - Fase 8 (Bloque C)

C2 / C3:
1. Fallback estricto ante Redis caído para endpoints sensibles (/login, /refresh, /step-up, /pin, /firmar, /v/).
2. Fallback normal para el resto de la API.
3. Cero errores 500 y nunca sin límite.
4. Contador compartido entre workers.
"""

import pytest
from unittest.mock import MagicMock, patch
from starlette.requests import Request
from limits import parse
from app.Auth.Limiter import ResilientLimiter, resolver_rate_limit_storage_uri


def test_resolver_rate_limit_storage_uri_construccion():
    """Verifica que la URI rediss:// se construya correctamente a partir de variables de Upstash."""
    with patch.dict("os.environ", {
        "UPSTASH_REDIS_REST_URL": "https://test-db-123.upstash.io",
        "UPSTASH_REDIS_REST_TOKEN": "token_secreto_abc",
        "RATE_LIMIT_STORAGE_URI": ""
    }):
        uri = resolver_rate_limit_storage_uri()
        assert uri == "rediss://default:token_secreto_abc@test-db-123.upstash.io:6379"

    # Si RATE_LIMIT_STORAGE_URI está definida explícitamente, tiene prioridad
    with patch.dict("os.environ", {
        "RATE_LIMIT_STORAGE_URI": "rediss://custom:pass@custom-host:6380",
        "UPSTASH_REDIS_REST_URL": "https://test-db-123.upstash.io",
        "UPSTASH_REDIS_REST_TOKEN": "token_secreto_abc"
    }):
        uri = resolver_rate_limit_storage_uri()
        assert uri == "rediss://custom:pass@custom-host:6380"


def test_redis_caido_fallback_modo_estricto_y_normal():
    """Verifica que ante caída de Redis (storage_dead):
    - Endpoints sensibles reciben límite estricto en memoria (5/minute)
    - Resto de endpoints reciben límite normal en memoria (30/minute)
    - En ningún caso devuelve 500 ni queda sin límite.
    """
    limiter = ResilientLimiter(
        key_func=lambda request: "192.168.1.100",
        default_limits=["120/minute"],
        storage_uri="memory://",
        in_memory_fallback_enabled=True,
    )

    # Simular caída de storage remoto
    limiter._storage_dead = True

    # 1. Endpoint sensible de auth/credenciales: /pin (límite estricto 5/min)
    scope_estricto = {
        "type": "http",
        "method": "POST",
        "path": "/api/v1/firma/pin/verificar",
        "headers": []
    }
    req_estricto = Request(scope_estricto)
    limiter._check_request_limit(req_estricto, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_estricto

    # 2. Endpoint operativo de venta/firma: /v/ (límite garantizado 20/min)
    scope_operativo = {
        "type": "http",
        "method": "GET",
        "path": "/v/REP-1234567890ABCDEF12345678",
        "headers": []
    }
    req_operativo = Request(scope_operativo)
    limiter._check_request_limit(req_operativo, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_operativo

    # 3. Endpoint normal: /productos/listar (límite normal 30/min)
    scope_normal = {
        "type": "http",
        "method": "GET",
        "path": "/productos/listar",
        "headers": []
    }
    req_normal = Request(scope_normal)
    limiter._check_request_limit(req_normal, lambda: None, in_middleware=False)
    assert limiter._in_memory_fallback == limiter._fallback_normal


def test_contador_compartido_entre_workers():
    """Simula dos workers de servidor accediendo a una estrategia de almacenamiento compartida."""
    from limits.storage import MemoryStorage
    from limits.strategies import FixedWindowRateLimiter
    from limits import parse

    # Almacenamiento compartido simulado (análogo a Redis central)
    shared_storage = MemoryStorage()
    estrategia_worker_1 = FixedWindowRateLimiter(shared_storage)
    estrategia_worker_2 = FixedWindowRateLimiter(shared_storage)

    item_limite = parse("3/minute")
    ip_cliente = "200.105.210.45"

    # Worker 1 consume 2 peticiones
    assert estrategia_worker_1.hit(item_limite, ip_cliente) is True
    assert estrategia_worker_1.hit(item_limite, ip_cliente) is True

    # Worker 2 consume la 3ra petición (llegando al límite)
    assert estrategia_worker_2.hit(item_limite, ip_cliente) is True

    # Worker 1 intenta una 4ta petición -> debe ser RECHAZADA por el límite compartido
    assert estrategia_worker_1.hit(item_limite, ip_cliente) is False
    # Worker 2 intenta otra -> también RECHAZADA
    assert estrategia_worker_2.hit(item_limite, ip_cliente) is False


def test_clave_externo_segura_combina_ip_chofer_y_dispositivo():
    """A8: Valida que la clave para externos combine IP, usuario emisor (chofer) y dispositivo."""
    from starlette.requests import Request
    from app.Auth.Limiter import clave_externo_segura, clave_ip_usuario

    scope = {
        "type": "http",
        "method": "POST",
        "path": "/firma/ticket-cliente/token123",
        "headers": [
            (b"x-forwarded-for", b"181.115.10.20"),
            (b"x-device-id", b"tablet-samsung-01"),
            (b"x-user-id", b"45"),
        ],
        "client": ("10.0.0.1", 50000)
    }
    req = Request(scope)
    key = clave_externo_segura(req)
    assert "181.115.10.20" in key
    assert "45" in key
    assert "tablet-samsung-01" in key

    # Si rota el dispositivo pero mantiene IP y Chofer, la clave refleja la combinación
    scope_rotado = {
        "type": "http",
        "method": "POST",
        "path": "/firma/ticket-cliente/token123",
        "headers": [
            (b"x-forwarded-for", b"181.115.10.20"),
            (b"x-device-id", b"dispositivo-falso-rotado"),
            (b"x-user-id", b"45"),
        ],
        "client": ("10.0.0.1", 50000)
    }
    req_rotado = Request(scope_rotado)
    key_rotada = clave_externo_segura(req_rotado)
    assert key_rotada != key
    assert "181.115.10.20" in key_rotada
    assert "45" in key_rotada


def test_clave_usuario_sin_ip_invariante_ante_rotacion_ip():
    """A8: Valida que la clave de usuario para PIN/TOTP NO contenga la IP y sea idéntica ante rotación de IP."""
    from starlette.requests import Request
    from app.Auth.Limiter import clave_usuario_sin_ip

    # Simular petición desde IP móvil A (Sucre - Entel)
    req_ip_a = Request({
        "type": "http",
        "method": "POST",
        "path": "/firma/step-up-movil",
        "headers": [
            (b"x-forwarded-for", b"181.115.10.20"),
            (b"x-user-id", b"77"),
        ],
        "client": ("10.0.0.1", 50000)
    })

    # Simular petición desde IP móvil B (Potosí - Tigo, atacante rotando IP)
    req_ip_b = Request({
        "type": "http",
        "method": "POST",
        "path": "/firma/step-up-movil",
        "headers": [
            (b"x-forwarded-for", b"200.105.210.45"),
            (b"x-user-id", b"77"),
        ],
        "client": ("172.16.0.2", 40000)
    })

    key_a = clave_usuario_sin_ip(req_ip_a)
    key_b = clave_usuario_sin_ip(req_ip_b)

    # Ambas deben ser idénticas: "usr:77"
    assert key_a == key_b == "usr:77"
    # Ninguna dirección IP debe figurar en la clave
    assert "181.115.10.20" not in key_a
    assert "200.105.210.45" not in key_a
    assert "10.0.0.1" not in key_a


def test_clave_usuario_sin_ip_con_bearer_jwt_unverified():
    """A8: Valida extracción del claim de usuario desde Bearer JWT sin depender de la IP."""
    import jwt
    from starlette.requests import Request
    from app.Auth.Limiter import clave_usuario_sin_ip

    token = jwt.encode({"id_usuario": 88, "email": "chofer88@blanquita.com"}, "secret_dummy", algorithm="HS256")

    req_jwt_ip1 = Request({
        "type": "http",
        "method": "POST",
        "path": "/firma/pin/configurar",
        "headers": [
            (b"authorization", f"Bearer {token}".encode()),
            (b"x-forwarded-for", b"190.181.20.10"),
        ],
        "client": ("192.168.1.5", 33333)
    })

    req_jwt_ip2 = Request({
        "type": "http",
        "method": "POST",
        "path": "/firma/pin/configurar",
        "headers": [
            (b"authorization", f"Bearer {token}".encode()),
            (b"x-forwarded-for", b"161.0.12.34"),
        ],
        "client": ("10.10.10.10", 44444)
    })

    key_1 = clave_usuario_sin_ip(req_jwt_ip1)
    key_2 = clave_usuario_sin_ip(req_jwt_ip2)

    assert key_1 == key_2 == "usr:88"
    assert "190.181.20.10" not in key_1
    assert "161.0.12.34" not in key_1


def test_limiter_bloquea_fuerza_bruta_pin_a_pesar_de_rotar_ips():
    """A8: Demuestra que un atacante que rota direcciones IP es bloqueado al superar el límite por usuario."""
    from limits.storage import MemoryStorage
    from limits.strategies import FixedWindowRateLimiter
    from limits import parse
    from starlette.requests import Request
    from app.Auth.Limiter import clave_usuario_sin_ip

    storage = MemoryStorage()
    rate_limiter = FixedWindowRateLimiter(storage)
    limite = parse("3/minute")  # 3 intentos por minuto

    # Atacante realiza 3 intentos con 3 IPs completamente distintas para el mismo usuario 42
    ips = ["181.115.1.1", "190.2.3.4", "200.5.6.7", "201.8.9.10"]
    claves = []

    for ip in ips:
        req = Request({
            "type": "http",
            "method": "POST",
            "path": "/firma/step-up-movil",
            "headers": [
                (b"x-forwarded-for", ip.encode()),
                (b"x-user-id", b"42"),
            ],
            "client": (ip, 12345)
        })
        claves.append(clave_usuario_sin_ip(req))

    # Todas las claves son idénticas ("usr:42")
    assert all(k == "usr:42" for k in claves)

    # Intento 1 (IP 1) -> Permitido
    assert rate_limiter.hit(limite, claves[0]) is True
    # Intento 2 (IP 2) -> Permitido
    assert rate_limiter.hit(limite, claves[1]) is True
    # Intento 3 (IP 3) -> Permitido (límite alcanzado)
    assert rate_limiter.hit(limite, claves[2]) is True

    # Intento 4 (IP 4 diferente) -> BLOQUEADO (False), neutralizando la evasión por rotación de IP
    assert rate_limiter.hit(limite, claves[3]) is False


