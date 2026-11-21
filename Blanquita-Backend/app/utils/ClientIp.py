import os
import secrets
from fastapi import Request


def obtener_ip_cliente(request: Request) -> str:
    """
    Obtiene la IP real del cliente resolviendo de forma segura la cadena de proxies:
    1. Si la petición incluye cabecera 'X-Internal-Proxy-Secret' que coincide en tiempo
       constante con INTERNAL_PROXY_SECRET y 'X-Client-IP', utiliza 'X-Client-IP'.
    2. Fallback a Render: Render agrega la IP de conexión al FINAL de 'X-Forwarded-For'.
    3. Fallback a request.client.host si está disponible.
    4. Fallback final: 'desconocido'.
    """
    internal_proxy_secret = os.getenv("INTERNAL_PROXY_SECRET", "").strip()

    proxy_secret = request.headers.get("x-internal-proxy-secret")
    client_ip = request.headers.get("x-client-ip")

    if internal_proxy_secret and proxy_secret and client_ip:
        if secrets.compare_digest(proxy_secret.strip(), internal_proxy_secret):
            ip_limpia = client_ip.strip()
            if ip_limpia:
                return ip_limpia

    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        ips = [ip.strip() for ip in forwarded_for.split(",") if ip.strip()]
        if ips:
            return ips[-1]

    if request.client and request.client.host:
        return request.client.host

    return "desconocido"
