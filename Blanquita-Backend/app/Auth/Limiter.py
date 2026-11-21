"""
Módulo de Limitación de Tasa (Rate Limiting) y Resolución Segura de IP.
Diseñado para operar de forma segura detrás de proxies de confianza (Render / Cloudflare / Astro Proxy).
Permite configurar el almacenamiento de tasa vía RATE_LIMIT_STORAGE_URI (default memory://).
"""
import os
from slowapi import Limiter
from app.utils.ClientIp import obtener_ip_cliente

# Alias de compatibilidad hacia atrás para módulos y tests existentes
obtener_ip_real = obtener_ip_cliente

RATE_LIMIT_STORAGE_URI = os.getenv("RATE_LIMIT_STORAGE_URI", "memory://").strip() or "memory://"

limiter = Limiter(
    key_func=obtener_ip_cliente,
    default_limits=["120/minute"],
    storage_uri=RATE_LIMIT_STORAGE_URI,
    strategy="fixed-window",
)
