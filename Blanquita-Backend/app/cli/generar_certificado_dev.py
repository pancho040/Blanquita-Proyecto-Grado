"""Script CLI para generar certificado digital de desarrollo (DEV) para Papelera Blanquita S.R.L.

Genera:
1. Clave privada RSA 3072 bits.
2. Certificado X.509 autofirmado corporativo para "Papelera Blanquita S.R.L. (DEV)".
   - BasicConstraints: CA=False.
   - KeyUsage: digital_signature=True, content_commitment=True (non-repudiation).
   - Validez: 2 años.
3. Exporta a contenedor PKCS#12 (.p12) protegido por contraseña.
4. Exporta certificado público X.509 (.cer en formato PEM).
5. Guarda los artefactos en dev_certs/ (ignorado por git).
6. Imprime la cadena Base64 y la contraseña para configurar en variables de entorno.
"""
import os
import sys
import base64
import secrets
from pathlib import Path
from datetime import datetime, timezone, timedelta

from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12


def generar_certificado_dev(output_dir: str = "dev_certs", password: str | None = None) -> dict:
    """Genera par de claves, certificado X.509 autofirmado corporativo DEV y contenedor PKCS#12."""
    if not password:
        password = secrets.token_urlsafe(24)

    # 1. Clave privada RSA 3072 bits
    private_key = rsa.generate_private_key(
        public_exponent=65537,
        key_size=3072
    )

    # 2. Construir Subject e Issuer (Autofirmado corporativo)
    subject = issuer = x509.Name([
        x509.NameAttribute(NameOID.COUNTRY_NAME, "BO"),
        x509.NameAttribute(NameOID.STATE_OR_PROVINCE_NAME, "Chuquisaca"),
        x509.NameAttribute(NameOID.LOCALITY_NAME, "Sucre"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Papelera Blanquita S.R.L."),
        x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, "Tecnologia y Seguridad"),
        x509.NameAttribute(NameOID.COMMON_NAME, "Papelera Blanquita S.R.L. (DEV)"),
    ])

    ahora = datetime.now(timezone.utc)
    not_valid_before = ahora - timedelta(days=1)
    not_valid_after = ahora + timedelta(days=730)  # 2 años

    builder = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(not_valid_before)
        .not_valid_after(not_valid_after)
        # CA = False
        .add_extension(
            x509.BasicConstraints(ca=False, path_length=None),
            critical=True,
        )
        # digitalSignature + contentCommitment (no repudio)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=True,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.SubjectKeyIdentifier.from_public_key(private_key.public_key()),
            critical=False,
        )
    )

    cert = builder.sign(private_key=private_key, algorithm=hashes.SHA256())

    # 3. Exportar PKCS#12 (.p12)
    p12_bytes = pkcs12.serialize_key_and_certificates(
        name=b"Papelera Blanquita DEV",
        key=private_key,
        cert=cert,
        cas=None,
        encryption_algorithm=serialization.BestAvailableEncryption(password.encode("utf-8")),
    )

    # 4. Exportar Certificado Público (.cer PEM)
    cer_pem_bytes = cert.public_bytes(serialization.Encoding.PEM)

    # 5. Huella SHA-256
    huella_sha256 = cert.fingerprint(hashes.SHA256()).hex().lower()

    # 6. Guardar en disco en directorio ignorado dev_certs/
    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    p12_path = out_path / "certificado_dev.p12"
    cer_path = out_path / "certificado_dev.cer"
    env_path = out_path / "certificado_dev.env"

    p12_path.write_bytes(p12_bytes)
    cer_path.write_bytes(cer_pem_bytes)

    p12_b64 = base64.b64encode(p12_bytes).decode("ascii")

    # Guardar variables listas en dev_certs/certificado_dev.env (ignorado por git) sin imprimirlas en stdout
    env_content = (
        f"# Credenciales de certificado de desarrollo local (NO COMMITEAR)\n"
        f"CERTIFICADO_X509_PASSWORD={password}\n"
        f"CERTIFICADO_X509_P12_B64={p12_b64}\n"
    )
    env_path.write_text(env_content, encoding="utf-8")

    return {
        "p12_path": str(p12_path),
        "cer_path": str(cer_path),
        "env_path": str(env_path),
        "p12_b64": p12_b64,
        "password": password,
        "huella_sha256": huella_sha256,
        "not_valid_before": not_valid_before.isoformat(),
        "not_valid_after": not_valid_after.isoformat(),
        "cn": "Papelera Blanquita S.R.L. (DEV)",
    }


def main():
    directorio = sys.argv[1] if len(sys.argv) > 1 else "dev_certs"
    pass_arg = sys.argv[2] if len(sys.argv) > 2 else None

    res = generar_certificado_dev(output_dir=directorio, password=pass_arg)

    print("=" * 70)
    print("CERTIFICADO DIGITAL DEV GENERADO CON ÉXITO")
    print("=" * 70)
    print(f"CN: {res['cn']}")
    print(f"Huella SHA-256: {res['huella_sha256']}")
    print(f"Válido desde: {res['not_valid_before']}")
    print(f"Válido hasta: {res['not_valid_after']}")
    print(f"Archivo PKCS#12: {res['p12_path']}")
    print(f"Archivo Certificado Público: {res['cer_path']}")
    print(f"Variables generadas guardadas en: {res['env_path']} (protegido en dev_certs/)")
    print("Nombres de variables requeridas para .env: CERTIFICADO_X509_PASSWORD, CERTIFICADO_X509_P12_B64")
    print("=" * 70)


if __name__ == "__main__":
    main()
