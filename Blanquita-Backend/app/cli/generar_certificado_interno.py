"""Script CLI para generar el Certificado Digital Oficial de Sello Electrónico Interno para Papelera Blanquita S.R.L.

Genera:
1. Clave privada RSA 3072 bits.
2. Certificado X.509 corporativo para "Papelera Blanquita S.R.L. - Sello Electrónico Interno" (sin '(DEV)').
   - BasicConstraints: CA=False.
   - KeyUsage: digital_signature=True, content_commitment=True (no repudio).
   - Validez: 3 años (1095 días).
3. Exporta a contenedor PKCS#12 (.p12) protegido por contraseña robusta generada con secrets.
4. Exporta certificado público X.509 (.cer en formato PEM) para distribución a clientes/Adobe Trust Store.
5. Guarda los artefactos en carpeta ignorada por git (.temp/certs_prod/ o directorio especificado).
6. Guarda archivo .env en carpeta ignorada sin imprimir secretos (contraseña ni Base64) en stdout.
"""
import os
import sys
import string
import base64
import secrets
from pathlib import Path
from datetime import datetime, timezone, timedelta

from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12


CN_OFICIAL = "Papelera Blanquita S.R.L. - Sello Electrónico Interno"


def generar_contrasena_alfanumerica(longitud: int = 32) -> str:
    """Genera contraseña criptográfica segura compuesta únicamente por letras y dígitos."""
    caracteres = string.ascii_letters + string.digits
    return "".join(secrets.choice(caracteres) for _ in range(longitud))


def generar_certificado_interno(output_dir: str = "dev_certs/produccion", password: str | None = None) -> dict:
    """Genera par de claves, certificado X.509 oficial de sello electrónico interno y contenedor PKCS#12."""
    if not password:
        password = generar_contrasena_alfanumerica(32)

    # 1. Clave privada RSA 3072 bits
    private_key = rsa.generate_private_key(
        public_exponent=65537,
        key_size=3072
    )

    # 2. Construir Subject e Issuer corporativo
    subject = issuer = x509.Name([
        x509.NameAttribute(NameOID.COUNTRY_NAME, "BO"),
        x509.NameAttribute(NameOID.STATE_OR_PROVINCE_NAME, "Chuquisaca"),
        x509.NameAttribute(NameOID.LOCALITY_NAME, "Sucre"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Papelera Blanquita S.R.L."),
        x509.NameAttribute(NameOID.ORGANIZATIONAL_UNIT_NAME, "Trazabilidad y Seguridad Interna"),
        x509.NameAttribute(NameOID.COMMON_NAME, CN_OFICIAL),
    ])

    ahora = datetime.now(timezone.utc)
    not_valid_before = ahora - timedelta(days=1)
    not_valid_after = ahora + timedelta(days=1095)  # 3 años de vigencia

    builder = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(not_valid_before)
        .not_valid_after(not_valid_after)
        .add_extension(
            x509.BasicConstraints(ca=False, path_length=None),
            critical=True,
        )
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
        name=b"Papelera Blanquita Sello Interno",
        key=private_key,
        cert=cert,
        cas=None,
        encryption_algorithm=serialization.BestAvailableEncryption(password.encode("utf-8")),
    )

    # 4. Exportar Certificado Público (.cer PEM)
    cer_pem_bytes = cert.public_bytes(serialization.Encoding.PEM)

    # 5. Huella SHA-256
    huella_sha256 = cert.fingerprint(hashes.SHA256()).hex().lower()

    # 6. Guardar en disco en directorio ignorado por git
    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    p12_path = out_path / "certificado_interno.p12"
    cer_path = out_path / "certificado_interno.cer"
    vars_path = out_path / "variables_render.txt"

    p12_path.write_bytes(p12_bytes)
    cer_path.write_bytes(cer_pem_bytes)

    p12_b64 = base64.b64encode(p12_bytes).decode("ascii")

    # Archivo variables_render.txt con exactamente dos líneas sin comillas
    vars_content = (
        f"CERTIFICADO_X509_P12_B64={p12_b64}\n"
        f"CERTIFICADO_X509_PASSWORD={password}\n"
    )
    vars_path.write_text(vars_content, encoding="utf-8")

    return {
        "p12_path": str(p12_path),
        "cer_path": str(cer_path),
        "vars_path": str(vars_path),
        "p12_b64": p12_b64,
        "password": password,
        "p12_b64_len": len(p12_b64),
        "huella_sha256": huella_sha256,
        "not_valid_before": not_valid_before.isoformat(),
        "not_valid_after": not_valid_after.isoformat(),
        "subject": str(subject),
        "cn": CN_OFICIAL,
    }


def main():
    directorio = sys.argv[1] if len(sys.argv) > 1 else "dev_certs/produccion"
    pass_arg = sys.argv[2] if len(sys.argv) > 2 else None

    res = generar_certificado_interno(output_dir=directorio, password=pass_arg)

    print(f"Ruta .p12: {res['p12_path']}")
    print(f"Ruta .cer: {res['cer_path']}")
    print(f"Ruta variables: {res['vars_path']}")
    print(f"Subject: {res['subject']}")
    print(f"Huella SHA-256: {res['huella_sha256']}")
    print(f"Fecha de vencimiento: {res['not_valid_after']}")
    print(f"Longitud Base64: {res['p12_b64_len']} caracteres")


if __name__ == "__main__":
    main()
