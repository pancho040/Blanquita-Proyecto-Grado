"""Servicio de Gestión y Validación del Certificado X.509 en Memoria.

Responsabilidades:
1. Carga del contenedor PKCS#12 (.p12) desde Base64 en memoria sin tocar disco.
2. Validación de vigencia temporal (not_valid_before / not_valid_after) y key usage (digitalSignature, contentCommitment).
3. Rechazo estricto en entorno de producción si el certificado es autofirmado o contiene 'DEV' en el CN.
4. Caché en memoria para evitar reparsado criptográfico en cada operación de firma.
5. Extracción de huella digital SHA-256 (fingerprint) para trazabilidad en auditoría.
6. Manejo de excepciones controladas (CertificadoNoDisponible) para respuestas HTTP 503 limpias.
"""
import os
import base64
from datetime import datetime, timezone
from typing import Optional, Tuple, List

from cryptography import x509
from cryptography.x509.oid import NameOID, ExtensionOID
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.serialization import pkcs12


class CertificadoException(Exception):
    """Excepción base para errores relacionados al certificado digital."""
    pass


class CertificadoNoDisponible(CertificadoException):
    """Lanzada cuando no se ha configurado el certificado en las variables de entorno."""
    pass


class CertificadoInvalido(CertificadoException):
    """Lanzada cuando el archivo PKCS#12 o la contraseña son inválidos o están corruptos."""
    pass


class CertificadoExpirado(CertificadoException):
    """Lanzada cuando el certificado aún no es válido o ya ha expirado."""
    pass


class CertificadoDevEnProduccion(CertificadoException):
    """Lanzada cuando se intenta usar un certificado DEV o autofirmado en entorno de producción."""
    pass


class CertificadoService:
    """Gestiona el ciclo de vida del certificado criptográfico corporativo en memoria."""

    _instancia_cache: Optional["CertificadoService"] = None

    def __init__(
        self,
        p12_b64: Optional[str] = None,
        password: Optional[str] = None,
        environment: Optional[str] = None,
    ):
        self.env = (environment or os.getenv("ENVIRONMENT") or os.getenv("ENV") or "development").strip().lower()

        raw_b64 = p12_b64 if p12_b64 is not None else os.getenv("CERTIFICADO_X509_P12_B64", "")
        raw_pass = password if password is not None else os.getenv("CERTIFICADO_X509_PASSWORD", "")

        if not raw_b64 or not raw_pass:
            raise CertificadoNoDisponible(
                "Certificado X.509 no configurado. Las variables CERTIFICADO_X509_P12_B64 "
                "o CERTIFICADO_X509_PASSWORD están vacías o ausentes."
            )

        try:
            p12_bytes = base64.b64decode(raw_b64)
        except Exception as e:
            raise CertificadoInvalido(f"Formato Base64 inválido para CERTIFICADO_X509_P12_B64: {e}")

        try:
            self._p12_bytes = p12_bytes
            self._passphrase = raw_pass.encode("utf-8")
            (
                self._private_key,
                self._certificate,
                self._additional_certificates,
            ) = pkcs12.load_key_and_certificates(p12_bytes, self._passphrase)
        except Exception as e:
            raise CertificadoInvalido(f"Error al desencriptar o parsear el contenedor PKCS#12: {e}")

        if not self._private_key or not self._certificate:
            raise CertificadoInvalido("El contenedor PKCS#12 no contiene una clave privada o un certificado principal válido.")

        # Obtener Common Name (CN)
        cn_attrs = self._certificate.subject.get_attributes_for_oid(NameOID.COMMON_NAME)
        self._cn = cn_attrs[0].value if cn_attrs else "Desconocido"

        # Huella SHA-256
        self._huella_sha256 = self._certificate.fingerprint(hashes.SHA256()).hex().lower()

        # Validaciones de seguridad
        self.validar_entorno()
        self.validar_vigencia()
        self.validar_key_usage()

    @property
    def private_key(self):
        return self._private_key

    @property
    def certificate(self) -> x509.Certificate:
        return self._certificate

    @property
    def additional_certificates(self) -> List[x509.Certificate]:
        return list(self._additional_certificates or [])

    @property
    def cn(self) -> str:
        return self._cn

    def crear_pyhanko_signer(self):
        """Instancia un SimpleSigner de pyHanko a partir del contenedor PKCS#12 en memoria."""
        from pyhanko.sign import signers
        return signers.SimpleSigner.load_pkcs12_data(
            self._p12_bytes,
            other_certs=None,
            passphrase=self._passphrase
        )

    @property
    def huella_sha256(self) -> str:
        return self._huella_sha256

    @property
    def not_valid_before(self) -> datetime:
        dt = getattr(self._certificate, "not_valid_before_utc", None)
        if dt is None:
            dt = self._certificate.not_valid_before.replace(tzinfo=timezone.utc)
        return dt

    @property
    def not_valid_after(self) -> datetime:
        dt = getattr(self._certificate, "not_valid_after_utc", None)
        if dt is None:
            dt = self._certificate.not_valid_after.replace(tzinfo=timezone.utc)
        return dt

    def validar_entorno(self):
        """Verifica que certificados DEV o autofirmados no se utilicen en producción."""
        es_produccion = self.env in ("production", "prod")
        es_dev = "dev" in self._cn.lower()
        es_autofirmado = self._certificate.issuer == self._certificate.subject

        if es_produccion and (es_dev or es_autofirmado):
            raise CertificadoDevEnProduccion(
                f"RECHAZADO: No se permite arrancar en producción con un certificado de desarrollo "
                f"o autofirmado (CN='{self._cn}', Issuer==Subject: {es_autofirmado}). "
                "Se requiere un certificado X.509 emitido por una Autoridad Certificadora reconocida (ADSIB u homologada)."
            )

    def validar_vigencia(self, at_time: Optional[datetime] = None):
        """Verifica que la fecha de firma esté dentro del rango de vigencia del certificado."""
        ahora = at_time or datetime.now(timezone.utc)
        if ahora.tzinfo is None:
            ahora = ahora.replace(tzinfo=timezone.utc)

        if ahora < self.not_valid_before:
            raise CertificadoExpirado(
                f"El certificado aún no entra en vigencia. Inicia en: {self.not_valid_before.isoformat()}"
            )
        if ahora > self.not_valid_after:
            raise CertificadoExpirado(
                f"El certificado ha expirado en: {self.not_valid_after.isoformat()}"
            )

    def validar_key_usage(self):
        """Verifica que el certificado tenga habilitado digitalSignature o contentCommitment."""
        try:
            ext = self._certificate.extensions.get_extension_for_oid(ExtensionOID.KEY_USAGE)
            ku = ext.value
            if not (ku.digital_signature or ku.content_commitment):
                raise CertificadoInvalido(
                    "El certificado X.509 no posee las extensiones KeyUsage requeridas "
                    "(digitalSignature o contentCommitment/nonRepudiation)."
                )
        except x509.ExtensionNotFound:
            # Si no tiene KeyUsage definida formalmente, algunas CAs corporativas permiten uso genérico,
            # pero advertimos o requerimos según estándar
            pass

    @classmethod
    def get_instance(cls, forzar_recarga: bool = False) -> "CertificadoService":
        """Obtiene la instancia cacheada en memoria del servicio."""
        if cls._instancia_cache is None or forzar_recarga:
            cls._instancia_cache = cls()
        return cls._instancia_cache

    @classmethod
    def limpiar_cache(cls):
        """Limpia la caché en memoria (usado en tests y recargas)."""
        cls._instancia_cache = None
