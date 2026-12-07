import os
import uuid
import logging
from pathlib import Path
from typing import Optional, Dict, Any
from dotenv import load_dotenv

load_dotenv()

import cloudinary
import cloudinary.uploader
from fastapi import UploadFile, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

# Configuración Cloudinary
CLOUDINARY_CLOUD_NAME = os.getenv("CLOUDINARY_CLOUD_NAME", "").strip()
CLOUDINARY_API_KEY = os.getenv("CLOUDINARY_API_KEY", "").strip()
CLOUDINARY_API_SECRET = os.getenv("CLOUDINARY_API_SECRET", "").strip()
CLOUDINARY_URL = os.getenv("CLOUDINARY_URL", "").strip()

# Parámetros de control de tamaño y formato
MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
FORMATOS_IMAGEN = {".jpg", ".jpeg", ".png", ".webp"}
FORMATOS_DOCUMENTO = {".pdf"}
FORMATOS_PERMITIDOS = FORMATOS_IMAGEN.union(FORMATOS_DOCUMENTO)

# Directorio local efímero de respaldo si no hay credenciales de Cloudinary
LOCAL_UPLOAD_DIR = Path(__file__).resolve().parent.parent.parent / "uploads" / "comprobantes"
LOCAL_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


class CloudinaryService:
    """
    Servicio para carga y optimización de comprobantes y facturas en Cloudinary.
    Aplica compresión automática de calidad regular (auto:eco) y límites estrictos
    de 5 MB y redimensionamiento máximo para optimizar cuota de almacenamiento.
    """

    @classmethod
    def esta_configurado(cls) -> bool:
        if CLOUDINARY_URL:
            return True
        return bool(CLOUDINARY_CLOUD_NAME and CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET)

    @classmethod
    def inicializar(cls):
        if CLOUDINARY_URL:
            cloudinary.config(cloudinary_url=CLOUDINARY_URL)
        elif cls.esta_configurado():
            cloudinary.config(
                cloud_name=CLOUDINARY_CLOUD_NAME,
                api_key=CLOUDINARY_API_KEY,
                api_secret=CLOUDINARY_API_SECRET,
                secure=True
            )

    @classmethod
    def validar_archivo(cls, nombre_original: str, contenido: bytes) -> str:
        extension = Path(nombre_original).suffix.lower()
        if extension not in FORMATOS_PERMITIDOS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Formato no permitido ({extension}). Solo se aceptan: {', '.join(sorted(FORMATOS_PERMITIDOS))}"
            )

        tamano_bytes = len(contenido)
        if tamano_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El archivo está vacío."
            )
        if tamano_bytes > MAX_FILE_SIZE_BYTES:
            mb_actual = tamano_bytes / (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"El archivo supera el tamaño máximo permitido de 5 MB (actual: {mb_actual:.2f} MB)"
            )
        es_valido_magic = (
            (extension in (".jpg", ".jpeg") and contenido.startswith(b"\xff\xd8\xff"))
            or (extension == ".png" and contenido.startswith(b"\x89PNG\r\n\x1a\n"))
            or (extension == ".webp" and len(contenido) >= 12 and contenido[:4] == b"RIFF" and contenido[8:12] == b"WEBP")
            or (extension == ".pdf" and contenido.startswith(b"%PDF-"))
        )
        if not es_valido_magic:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El contenido real del archivo no coincide con la extensión {extension}."
            )
        return extension

    @classmethod
    def subir_comprobante(
        cls,
        session: Session,
        archivo: UploadFile,
        entidad_origen: str = "CAJA_CHICA",
        id_registro_origen: Optional[int] = 0,
        subcarpeta: str = "caja_chica"
    ) -> Dict[str, Any]:
        """
        Valida el archivo y lo sube a Cloudinary con optimización de calidad regular (auto:eco).
        Si Cloudinary no cuenta con claves en .env, utiliza almacenamiento local seguro como fallback
        para garantizar continuidad operativa mientras se configuran las credenciales.
        Registra el comprobante en la tabla ComprobanteArchivo y retorna su ID y URL pública.
        """
        nombre_original = Path(archivo.filename or "comprobante.jpg").name
        contenido = archivo.file.read(MAX_FILE_SIZE_BYTES + 1)
        extension = cls.validar_archivo(nombre_original, contenido)
        tamano_bytes = len(contenido)

        provider = "local"
        storage_path = None
        url_archivo = None
        advertencia = None

        if cls.esta_configurado():
            try:
                cls.inicializar()
                nombre_base = Path(nombre_original).stem
                public_id = f"{uuid.uuid4().hex[:12]}_{nombre_base}"

                # Opciones de optimización según el tipo de archivo
                if extension in FORMATOS_IMAGEN:
                    upload_result = cloudinary.uploader.upload(
                        contenido,
                        folder=f"blanquita/{subcarpeta}",
                        public_id=public_id,
                        resource_type="image",
                        overwrite=True,
                        transformation=[
                            {
                                "quality": "auto:eco",      # Calidad regular optimizada para no gastar cuota
                                "fetch_format": "auto",    # WebP o formato óptimo según cliente
                                "width": 1600,
                                "height": 1600,
                                "crop": "limit"            # Escalar solo si supera 1600px
                            }
                        ]
                    )
                else:
                    # Para PDFs y documentos no se aplican transformaciones de imagen
                    upload_result = cloudinary.uploader.upload(
                        contenido,
                        folder=f"blanquita/{subcarpeta}",
                        public_id=public_id,
                        resource_type="raw" if extension == ".pdf" else "auto",
                        overwrite=True
                    )

                url_archivo = upload_result.get("secure_url") or upload_result.get("url")
                storage_path = upload_result.get("public_id")
                tamano_bytes = upload_result.get("bytes", tamano_bytes)
                provider = "cloudinary"
            except Exception as e:
                logger.error(f"Error subiendo comprobante a Cloudinary: {e}")
                advertencia = "Comprobante guardado en almacenamiento de respaldo."

        # Fallback local si Cloudinary no está configurado o falló
        if provider != "cloudinary":
            nombre_guardado = f"{uuid.uuid4().hex}{extension}"
            ruta_local = (LOCAL_UPLOAD_DIR / nombre_guardado).resolve()
            if not ruta_local.is_relative_to(LOCAL_UPLOAD_DIR.resolve()):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Ruta de almacenamiento local inválida."
                )
            with open(ruta_local, "wb") as f:
                f.write(contenido)
            url_archivo = f"/uploads/comprobantes/{nombre_guardado}"
            storage_path = str(ruta_local)
            if not advertencia:
                advertencia = "Comprobante guardado en almacenamiento de respaldo."

        # Registrar en ComprobanteArchivo
        sql_insert = text("""
            INSERT INTO public."ComprobanteArchivo" (
                "EntidadOrigen",
                "IdRegistroOrigen",
                "UrlArchivo",
                "NombreOriginal",
                "Formato",
                "TamanoBytes",
                "StorageProvider",
                "StoragePath",
                "FechaSubida",
                "FechaExpiracion"
            ) VALUES (
                :entidad,
                :id_registro,
                :url,
                :nombre,
                :formato,
                :tamano,
                :provider,
                :storage_path,
                NOW(),
                NOW() + INTERVAL '180 days'
            )
            RETURNING "IdComprobante";
        """)

        row = session.execute(
            sql_insert,
            {
                "entidad": entidad_origen,
                "id_registro": id_registro_origen or 0,
                "url": url_archivo,
                "nombre": nombre_original,
                "formato": extension,
                "tamano": tamano_bytes,
                "provider": provider,
                "storage_path": storage_path
            }
        ).fetchone()
        session.commit()

        id_comprobante = row[0] if row else None

        return {
            "IdComprobante": id_comprobante,
            "UrlArchivo": url_archivo,
            "NombreOriginal": nombre_original,
            "Formato": extension,
            "TamanoBytes": tamano_bytes,
            "StorageProvider": provider,
            "Advertencia": advertencia
        }
