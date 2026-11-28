import time
import threading
import functools
import logging
from typing import Any, Callable, Optional, Dict, Tuple
from fastapi import Response

logger = logging.getLogger(__name__)


class TTLCache:
    """
    Cache en memoria thread-safe con tiempo de expiración (TTL) en segundos
    y límite de capacidad con expulsión de entradas expiradas o más antiguas.
    """

    def __init__(self, default_ttl: int = 120, max_size: int = 512):
        self._lock = threading.RLock()
        self._store: Dict[str, Tuple[Any, float]] = {}
        self.default_ttl = default_ttl
        self.max_size = max(1, int(max_size))
        self.hits = 0
        self.misses = 0

    def _evict_if_needed(self, now: float) -> None:
        if len(self._store) < self.max_size:
            return
        expired_keys = [k for k, (_, exp) in self._store.items() if now >= exp]
        for k in expired_keys:
            del self._store[k]
        while len(self._store) >= self.max_size and self._store:
            oldest_key = next(iter(self._store))
            del self._store[oldest_key]

    def get(self, key: str) -> Optional[Any]:
        with self._lock:
            if key in self._store:
                value, expires_at = self._store[key]
                if time.time() < expires_at:
                    self.hits += 1
                    return value
                del self._store[key]
            self.misses += 1
            return None

    def set(self, key: str, value: Any, ttl: Optional[int] = None) -> None:
        duration = ttl if ttl is not None else self.default_ttl
        now = time.time()
        with self._lock:
            if key in self._store:
                del self._store[key]
            else:
                self._evict_if_needed(now)
            self._store[key] = (value, now + duration)

    def delete(self, key: str) -> bool:
        with self._lock:
            if key in self._store:
                del self._store[key]
                return True
            return False

    def invalidate_prefix(self, prefix: str) -> int:
        with self._lock:
            keys_to_del = [k for k in self._store if k.startswith(prefix)]
            for k in keys_to_del:
                del self._store[k]
            return len(keys_to_del)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()

    def size(self) -> int:
        with self._lock:
            now = time.time()
            self._store = {k: v for k, v in self._store.items() if v[1] > now}
            return len(self._store)

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            active_size = self.size()
            total = self.hits + self.misses
            hit_rate = round((self.hits / total) * 100, 2) if total > 0 else 0.0
            return {
                "hits": self.hits,
                "misses": self.misses,
                "size": active_size,
                "hit_rate": hit_rate,
            }


def aplicar_headers_cache(response: Optional[Response], hit: bool, ttl_segundos: int) -> None:
    """Agrega cabeceras HTTP estándar de observabilidad y caché privada."""
    if response is None:
        return
    response.headers["X-Cache-Lookup"] = "HIT" if hit else "MISS"
    response.headers["Cache-Control"] = (
        f"private, max-age={ttl_segundos}, stale-while-revalidate={ttl_segundos * 2}"
    )


# Instancia singleton global para el backend
memory_cache = TTLCache(default_ttl=180, max_size=512)


def cached(ttl_seconds: int = 120, prefix: str = ""):
    """
    Decorador para cachear resultados de funciones basadas en sus argumentos.
    """
    def decorator(fn: Callable):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            # Para evitar que el primer argumento 'self' rompa el hash si el objeto no es hashable,
            # usamos el nombre de la clase o excluimos self si es un método.
            arg_list = []
            if args:
                first = args[0]
                # Si es un método de instancia (tiene __class__ y __dict__ o repo/service)
                if hasattr(first, '__class__') and not isinstance(first, (str, int, float, bool, tuple, list, dict)):
                    arg_list = [first.__class__.__name__] + list(args[1:])
                else:
                    arg_list = list(args)
            
            key_parts = [prefix or fn.__name__]
            key_parts.extend([str(a) for a in arg_list])
            key_parts.extend([f"{k}:{v}" for k, v in sorted(kwargs.items())])
            cache_key = ":".join(key_parts)

            cached_val = memory_cache.get(cache_key)
            if cached_val is not None:
                return cached_val

            result = fn(*args, **kwargs)
            memory_cache.set(cache_key, result, ttl=ttl_seconds)
            return result
        return wrapper
    return decorator
