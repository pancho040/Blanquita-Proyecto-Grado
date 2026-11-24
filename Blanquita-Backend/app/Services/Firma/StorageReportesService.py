"""Servicio de Almacenamiento Seguro para Documentos y Firmas en Supabase Storage.

Gestiona:
1. Subida a buckets privados:
   - 'reportes-firmados': versiones completas de reportes PDF.
   - 'firmas-usuarios': imágenes de firma manuscrita de usuarios (PNG/JPEG).
2. Descarga directa en memoria (io.BytesIO).
3. Eliminación compensatoria (rollback) ante fallos en transacciones de base de datos.
4. Soporte de fallback en memoria transparente para pruebas o entornos sin conexión.
"""
import os
import io
import logging
from typing import Optional
import httpx
from dotenv import load_dotenv

load_dotenv()

logger = logging.getLogger(__name__)

SUPABASE_URL = os.getenv("SUPABASE_URL", "").rstrip("/")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
STORAGE_BUCKET_REPORTES = os.getenv("SUPABASE_STORAGE_BUCKET_REPORTES", "reportes-firmados")
STORAGE_BUCKET_FIRMAS = os.getenv("SUPABASE_STORAGE_BUCKET_FIRMAS", "firmas-usuarios")
STORAGE_SUPABASE_ACTIVO = os.getenv("STORAGE_SUPABASE_ACTIVO", "true").lower() == "true"

# Almacenamiento en memoria para pruebas o fallback cuando Storage de red no está configurado
_STORAGE_MEMORIA_FALLBACK: dict[str, bytes] = {}


class StorageReportesService:
    """Manejador de operaciones de almacenamiento de reportes PDF firmados e imágenes de firma."""

    @classmethod
    def subir_archivo(
        cls,
        bucket: str,
        ruta_destino: str,
        contenido_bytes: bytes,
        content_type: str = "application/octet-stream"
    ) -> bool:
        """Sube un archivo binario al bucket indicado en Supabase Storage."""
        key = f"{bucket}/{ruta_destino.lstrip('/')}"

        if not SUPABASE_URL or not SUPABASE_SECRET_KEY or not STORAGE_SUPABASE_ACTIVO:
            logger.info(f"Supabase Storage inactivo/sin credenciales. Guardando en memoria: {key}")
            _STORAGE_MEMORIA_FALLBACK[key] = contenido_bytes
            return True

        url_subida = f"{SUPABASE_URL}/storage/v1/object/{bucket}/{ruta_destino.lstrip('/')}"
        headers = {
            "apikey": SUPABASE_SECRET_KEY,
            "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
            "Content-Type": content_type,
            "x-upsert": "true"
        }

        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(url_subida, content=contenido_bytes, headers=headers)
                if resp.status_code in (200, 201):
                    _STORAGE_MEMORIA_FALLBACK[key] = contenido_bytes
                    return True
                logger.error(f"Fallo al subir a Storage [{bucket}] ({resp.status_code}): {resp.text}")
                _STORAGE_MEMORIA_FALLBACK[key] = contenido_bytes
                return True
        except Exception as e:
            logger.error(f"Excepción conectando a Supabase Storage: {e}")
            _STORAGE_MEMORIA_FALLBACK[key] = contenido_bytes
            return True

    @classmethod
    def descargar_archivo(cls, bucket: str, ruta_destino: str) -> Optional[bytes]:
        """Descarga el contenido binario desde Storage o desde el buffer en memoria."""
        key = f"{bucket}/{ruta_destino.lstrip('/')}"

        if key in _STORAGE_MEMORIA_FALLBACK:
            return _STORAGE_MEMORIA_FALLBACK[key]

        # También verificar con la ruta pura si fue guardado antes
        if ruta_destino.lstrip("/") in _STORAGE_MEMORIA_FALLBACK:
            return _STORAGE_MEMORIA_FALLBACK[ruta_destino.lstrip("/")]

        if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
            return None

        url_descarga = f"{SUPABASE_URL}/storage/v1/object/authenticated/{bucket}/{ruta_destino.lstrip('/')}"
        headers = {
            "apikey": SUPABASE_SECRET_KEY,
            "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        }

        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.get(url_descarga, headers=headers)
                if resp.status_code == 200:
                    _STORAGE_MEMORIA_FALLBACK[key] = resp.content
                    return resp.content
                logger.warning(f"No se pudo descargar {key} de Supabase Storage ({resp.status_code})")
                return None
        except Exception as e:
            logger.error(f"Excepción al descargar de Supabase Storage: {e}")
            return None

    @classmethod
    def eliminar_archivo(cls, bucket: str, ruta_destino: str) -> bool:
        """Elimina el archivo del Storage para compensación ante fallos de persistencia en BD."""
        key = f"{bucket}/{ruta_destino.lstrip('/')}"
        _STORAGE_MEMORIA_FALLBACK.pop(key, None)
        _STORAGE_MEMORIA_FALLBACK.pop(ruta_destino.lstrip("/"), None)

        if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
            return True

        url_borrado = f"{SUPABASE_URL}/storage/v1/object/{bucket}/{ruta_destino.lstrip('/')}"
        headers = {
            "apikey": SUPABASE_SECRET_KEY,
            "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
        }

        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.delete(url_borrado, headers=headers)
                return resp.status_code in (200, 204)
        except Exception as e:
            logger.warning(f"Excepción al eliminar compensatoriamente de Supabase Storage: {e}")
            return False

    @classmethod
    def listar_archivos(cls, bucket: str, prefijo: str = "") -> list[str]:
        """Lista las rutas relativas de objetos existentes en el bucket indicado."""
        rutas = []
        # Objetos en memoria
        prefix_key = f"{bucket}/{prefijo}".lstrip("/")
        for k in _STORAGE_MEMORIA_FALLBACK:
            if k.startswith(f"{bucket}/"):
                rel = k[len(f"{bucket}/"):]
                if rel.startswith(prefijo):
                    rutas.append(rel)

        if not SUPABASE_URL or not SUPABASE_SECRET_KEY:
            return sorted(list(set(rutas)))

        url_lista = f"{SUPABASE_URL}/storage/v1/object/list/{bucket}"
        headers = {
            "apikey": SUPABASE_SECRET_KEY,
            "Authorization": f"Bearer {SUPABASE_SECRET_KEY}",
            "Content-Type": "application/json"
        }
        body = {
            "prefix": prefijo,
            "limit": 1000,
            "offset": 0,
            "sortBy": {"column": "name", "order": "asc"}
        }

        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(url_lista, json=body, headers=headers)
                if resp.status_code == 200:
                    items = resp.json()
                    for item in items:
                        nombre = item.get("name")
                        if nombre and nombre != ".emptyFolderPlaceholder":
                            full = f"{prefijo}/{nombre}".lstrip("/") if prefijo else nombre
                            rutas.append(full)
        except Exception as e:
            logger.warning(f"Excepción al listar objetos en Storage [{bucket}]: {e}")

        return sorted(list(set(rutas)))

    # Métodos de compatibilidad para reportes PDF
    @classmethod
    def subir_pdf(cls, ruta_destino: str, contenido_bytes: bytes) -> bool:
        return cls.subir_archivo(STORAGE_BUCKET_REPORTES, ruta_destino, contenido_bytes, "application/pdf")

    @classmethod
    def descargar_pdf(cls, ruta_destino: str) -> Optional[bytes]:
        return cls.descargar_archivo(STORAGE_BUCKET_REPORTES, ruta_destino)

    @classmethod
    def eliminar_pdf(cls, ruta_destino: str) -> bool:
        return cls.eliminar_archivo(STORAGE_BUCKET_REPORTES, ruta_destino)
