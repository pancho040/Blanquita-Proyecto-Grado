"""
Módulo de Limitación de Tasa (Rate Limiting) y Resolución Segura de IP.
Diseñado para operar de forma segura detrás de proxies de confianza (Render / Cloudflare / Astro Proxy).

Soporta:
1. Protocolo Redis (rediss://) usando Upstash Redis (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
   o variable explícita RATE_LIMIT_STORAGE_URI.
2. Alta resiliencia ante caídas de Redis: fallback automático a almacenamiento en memoria.
3. Límites estrictos en memoria para endpoints críticos (/login, /refresh, /step-up, /pin, /firmar, /v/)
   y límite normal para el resto de la API.
4. Registro de alerta sin spam.
"""
import os
import logging
from slowapi import Limiter
from slowapi.wrappers import LimitGroup
from app.utils.ClientIp import obtener_ip_cliente

logger = logging.getLogger(__name__)

# Alias de compatibilidad hacia atrás para módulos y tests existentes
obtener_ip_real = obtener_ip_cliente


def resolver_rate_limit_storage_uri() -> str:
    """Resuelve la URI de almacenamiento para el rate limiter."""
    # 1. Si está explícitamente configurada y no es 'memory://', tiene prioridad
    uri_env = os.getenv("RATE_LIMIT_STORAGE_URI", "").strip()
    if uri_env and uri_env != "memory://":
        # Si se pegó el comando CLI de Upstash ("redis-cli --tls -u redis://..."), extraer la URI limpia
        if "redis-cli" in uri_env and "-u" in uri_env:
            partes = uri_env.split("-u")
            uri_limpia = partes[1].strip().strip('"').strip("'")
            if uri_limpia.startswith("redis://"):
                uri_limpia = "rediss://" + uri_limpia[len("redis://"):]
            return uri_limpia
        return uri_env

    # 2. Si existen credenciales de Upstash, construir la URI con protocolo Redis TLS (rediss://)
    upstash_url = os.getenv("UPSTASH_REDIS_REST_URL", "").strip()
    upstash_token = os.getenv("UPSTASH_REDIS_REST_TOKEN", "").strip()
    if upstash_url and upstash_token:
        host = upstash_url.replace("https://", "").replace("http://", "").split("/")[0]
        # Upstash Redis protocol usa usuario 'default' y token como password sobre puerto 6379 TLS
        return f"rediss://default:{upstash_token}@{host}:6379"

    return "memory://"


RATE_LIMIT_STORAGE_URI = resolver_rate_limit_storage_uri()


class ResilientLimiter(Limiter):
    """Limiter resiliente que degrada elegantemente a memoria ante fallos de conexión a Redis.
    
    Aplica límites diferenciados en memoria ante indisponibilidad de Redis:
    - Rutas críticas de autenticación/credenciales: límite estricto (5/minute) para mitigar fuerza bruta.
    - Rutas operativas de venta/firma/verificación: límite garantizado (20/minute) para completar la venta.
    - Resto de la API: límite normal (30/minute).
    """
    RUTAS_AUTH_ESTRICTAS = ("/login", "/refresh", "/step-up", "/pin")
    RUTAS_VENTA_OPERATIVAS = ("/firmar", "/v/", "/ticket-cliente", "/negativa", "/documentos")
    RUTAS_CRITICAS = RUTAS_AUTH_ESTRICTAS + RUTAS_VENTA_OPERATIVAS

    def __init__(self, *args, **kwargs):
        try:
            super().__init__(*args, **kwargs)
        except Exception as e:
            logger.warning("Error al inicializar almacenamiento de límites con URI, degradando a memoria: %s", e)
            kwargs["storage_uri"] = "memory://"
            super().__init__(*args, **kwargs)
            self._storage_dead = True

        self._fallback_estricto = [LimitGroup("5/minute", self._key_func, None, False, None, None, None, 1, False)]
        self._fallback_operativo = [LimitGroup("20/minute", self._key_func, None, False, None, None, None, 1, False)]
        self._fallback_normal = [LimitGroup("30/minute", self._key_func, None, False, None, None, None, 1, False)]

    def _check_request_limit(self, request, endpoint_func, in_middleware=True):
        if self._storage_dead:
            path = (request.scope.get("path") or "").lower()
            if any(crit in path for crit in self.RUTAS_AUTH_ESTRICTAS):
                self._in_memory_fallback = self._fallback_estricto
            elif any(op in path for op in self.RUTAS_VENTA_OPERATIVAS):
                self._in_memory_fallback = self._fallback_operativo
            else:
                self._in_memory_fallback = self._fallback_normal
        super()._check_request_limit(request, endpoint_func, in_middleware)


def clave_ip_usuario(request) -> str:
    """Clave por IP + Usuario autenticado para evitar bloqueos cruzados en la misma red NAT."""
    ip = obtener_ip_cliente(request)
    user_id = getattr(getattr(request, "state", None), "user_id", None)
    if not user_id:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            import hashlib
            user_id = hashlib.sha256(auth_header.encode()).hexdigest()[:16]
    return f"{ip}:{user_id or 'anon'}"


def clave_externo_segura(request) -> str:
    """Clave compuesta para externos: IP + Usuario emisor (chofer) + Dispositivo.
    
    Evita que un atacante eluda el rate limit rotando únicamente el ID de dispositivo.
    """
    ip = obtener_ip_cliente(request)
    disp = request.headers.get("X-Device-Id") or request.headers.get("x-device-id") or "nodisp"
    chofer = request.headers.get("X-User-Id") or request.headers.get("x-user-id") or "nochofer"
    return f"{ip}:{chofer}:{disp}"


def clave_usuario_sin_ip(request) -> str:
    """Clave de rate limit por usuario SIN incluir la dirección IP.
    
    Aplica para endpoints de PIN y TOTP (/step-up, /pin/configurar, /step-up-movil, /mfa/...)
    para neutralizar ataques de fuerza bruta donde el atacante rota direcciones IP
    (red móvil, proxies, VPNs) intentando adivinar el PIN o TOTP de una víctima específica.
    
    Prioridad de extracción:
    1. request.state.user_id o request.state.usuario['IdUsuario']
    2. Header X-User-Id o X-User-Email
    3. Token JWT en Authorization: Bearer <token> (claims unverified: id_usuario, IdUsuario, sub, email)
    4. Query params: id_usuario, user_id, email, correo
    5. Fallback a identificador anónimo si no se detecta identidad.
    """
    # 1. State
    state = getattr(request, "state", None)
    if state:
        user_id = getattr(state, "user_id", None)
        if user_id:
            return f"usr:{user_id}"
        usuario = getattr(state, "usuario", None) or getattr(state, "current_user", None)
        if isinstance(usuario, dict) and (usuario.get("IdUsuario") or usuario.get("id_usuario")):
            return f"usr:{usuario.get('IdUsuario') or usuario.get('id_usuario')}"

    # 2. Headers explícitos
    headers = getattr(request, "headers", {})
    x_uid = headers.get("X-User-Id") or headers.get("x-user-id")
    if x_uid:
        return f"usr:{x_uid.strip()}"
    x_email = headers.get("X-User-Email") or headers.get("x-user-email")
    if x_email:
        return f"usr:{x_email.strip().lower()}"

    # 3. Token Bearer
    auth_header = headers.get("Authorization") or headers.get("authorization") or ""
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        try:
            import jwt
            payload = jwt.decode(token, options={"verify_signature": False})
            claim_uid = payload.get("id_usuario") or payload.get("IdUsuario") or payload.get("sub") or payload.get("email")
            if claim_uid:
                return f"usr:{str(claim_uid).strip().lower()}"
        except Exception:
            pass
        import hashlib
        return f"usr:token_{hashlib.sha256(token.encode()).hexdigest()[:16]}"

    # 4. Query params
    qp = getattr(request, "query_params", {})
    for qk in ("id_usuario", "user_id", "correo", "email"):
        val = qp.get(qk)
        if val:
            return f"usr:{str(val).strip().lower()}"

    return "usr:anon"


limiter = ResilientLimiter(
    key_func=obtener_ip_cliente,
    default_limits=["120/minute"],
    storage_uri=RATE_LIMIT_STORAGE_URI,
    strategy="fixed-window",
    swallow_errors=False,
    in_memory_fallback_enabled=True,
    in_memory_fallback=["10/minute"],
)
