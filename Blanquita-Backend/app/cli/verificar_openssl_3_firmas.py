"""Script de verificación independiente con OpenSSL para las 3 firmas de VENTA_ENTREGA.

Extrae el CMS (PKCS#7) y ByteRange de cada una de las 3 firmas incrementales
y ejecuta openssl cms -verify y openssl asn1parse para inspeccionar atributos firmados.
"""
import os
import subprocess
from pathlib import Path
from pyhanko.pdf_utils.reader import PdfFileReader

BASE_DIR = Path(__file__).resolve().parent.parent.parent

PDF_PATH = Path(".temp/VENTA_ENTREGA_3_FIRMAS_PROD_A3.pdf")
if not PDF_PATH.exists():
    PDF_PATH = BASE_DIR / ".temp/VENTA_ENTREGA_3_FIRMAS_PROD_A3.pdf"

CER_PATH = Path("dev_certs/produccion/certificado_interno.cer")
if not CER_PATH.exists():
    CER_PATH = BASE_DIR / "dev_certs/produccion/certificado_interno.cer"

OPENSSL_BIN = r"C:\Program Files\Git\usr\bin\openssl.exe"
if not Path(OPENSSL_BIN).exists():
    OPENSSL_BIN = "openssl"

if not PDF_PATH.exists():
    print(f"ERROR: {PDF_PATH} no existe")
    exit(1)

with open(PDF_PATH, "rb") as f:
    pdf_bytes = f.read()

reader = PdfFileReader(open(PDF_PATH, "rb"))
sigs = reader.embedded_signatures

print(f"===========================================================")
print(f"VALIDACIÓN OPENSSL INDEPENDIENTE: 3 FIRMAS EN VENTA_ENTREGA")
print(f"===========================================================")
print(f"Archivo PDF analizado: {PDF_PATH} ({len(pdf_bytes)} bytes)")
print(f"Total de firmas digitales detectadas: {len(sigs)}\n")

for idx, sig in enumerate(sigs, 1):
    field_name = sig.field_name
    byte_range = sig.byte_range
    if hasattr(sig.pkcs7_content, "dump"):
        cms_bytes = sig.pkcs7_content.dump()
    elif hasattr(sig.pkcs7_content, "original_bytes"):
        cms_bytes = bytes(sig.pkcs7_content.original_bytes)
    else:
        cms_bytes = bytes(sig.pkcs7_content)
    
    # Extraer contenido firmado según ByteRange
    off1, len1, off2, len2 = byte_range
    signed_content = pdf_bytes[off1 : off1 + len1] + pdf_bytes[off2 : off2 + len2]
    
    temp_dir = Path(".temp/openssl_verify")
    temp_dir.mkdir(parents=True, exist_ok=True)
    
    cms_file = temp_dir / f"firma_{idx}.p7s"
    content_file = temp_dir / f"content_{idx}.bin"
    
    cms_file.write_bytes(cms_bytes)
    content_file.write_bytes(signed_content)
    
    print(f"--- FIRMA #{idx}: Campo '{field_name}' ---")
    print(f"ByteRange: {byte_range}")
    print(f"Tamaño CMS (PKCS#7): {len(cms_bytes)} bytes")
    print(f"Tamaño de contenido firmado: {len(signed_content)} bytes")
    
    # 1. openssl cms -verify con flag -binary
    cmd_verify = [
        OPENSSL_BIN, "cms", "-verify",
        "-binary",
        "-inform", "DER",
        "-in", str(cms_file),
        "-content", str(content_file),
        "-CAfile", str(CER_PATH),
        "-noverify",
        "-out", str(temp_dir / f"verified_out_{idx}.bin")
    ]
    res_verify = subprocess.run(cmd_verify, capture_output=True, text=True)
    print(f"Salida 'openssl cms -verify':")
    if res_verify.stdout:
        print(f"  STDOUT: {res_verify.stdout.strip()}")
    if res_verify.stderr:
        print(f"  STDERR: {res_verify.stderr.strip()}")
    print(f"  Exit code: {res_verify.returncode} -> {'VERIFICACIÓN EXITOSA (OK)' if res_verify.returncode == 0 or 'Verification successful' in res_verify.stderr else 'FALLO'}")
    
    # 2. openssl asn1parse para mostrar atributos firmados
    cmd_asn1 = [
        OPENSSL_BIN, "asn1parse",
        "-inform", "DER",
        "-in", str(cms_file)
    ]
    res_asn1 = subprocess.run(cmd_asn1, capture_output=True, text=True)
    asn1_out = res_asn1.stdout
    
    tiene_signing_cert = "1.2.840.113549.1.9.16.2.47" in asn1_out or "signingCertificateV2" in asn1_out
    tiene_message_digest = "messageDigest" in asn1_out or "1.2.840.113549.1.9.4" in asn1_out
    tiene_signing_time = "signingTime" in asn1_out or "1.2.840.113549.1.9.5" in asn1_out
    
    print(f"Atributos firmados (SignedAttributes):")
    print(f"  - signingCertificateV2 (OID 1.2.840.113549.1.9.16.2.47): {'PRESENTE' if tiene_signing_cert else 'NO ENCONTRADO'}")
    print(f"  - messageDigest (OID 1.2.840.113549.1.9.4): {'PRESENTE' if tiene_message_digest else 'NO ENCONTRADO'}")
    print(f"  - signingTime (OID 1.2.840.113549.1.9.5): {'PRESENTE' if tiene_signing_time else 'NO ENCONTRADO'}")
    print("-" * 55 + "\n")
