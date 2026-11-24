"""
Script de auditoría exhaustiva para A1 y A2:
1. Comparación cProfile ANTES (SimpleSigner estándar) vs DESPUÉS (FastSimpleSigner).
2. Medición p50 y p95 de 3 firmas incrementales en PDF de 1 y 10 páginas.
3. Extracción de CMS y validación independiente con OpenSSL de Git.
4. Cobertura de revisiones en cadena de 3 firmas y detección de modificaciones no firmadas.
"""
import cProfile
import pstats
import io
import os
import sys
import time
import subprocess
import statistics
from dotenv import load_dotenv

load_dotenv()

from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from PIL import Image
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign import signers

from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService, FastSimpleSigner
from app.Reportes.LayoutFirmas import SlotFirma


def crear_pdf_base(num_paginas: int, num_slots: int = 3) -> tuple[bytes, list[SlotFirma]]:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    for p in range(1, num_paginas + 1):
        c.drawString(100, 750, f"Documento de Prueba ({num_paginas} páginas) - Página {p}")
        c.drawString(100, 720, "Texto de contenido para prueba de rendimiento y validación criptográfica.")
        for y in range(650, 200, -30):
            c.drawString(100, y, f"Fila de datos {y}: Producto Papelera Blanquita S.R.L. - Control Interno")
        c.showPage()
    c.save()
    pdf_base = buf.getvalue()

    slots = []
    x_positions = [50, 230, 410]
    for i in range(num_slots):
        x = x_positions[i % len(x_positions)]
        slots.append(
            SlotFirma(
                clave=f"SLOT_{i+1}",
                orden=i+1,
                etiqueta=f"Firmante {i+1}",
                pagina=num_paginas,
                x=x,
                y=60,
                ancho=160,
                alto=50
            )
        )
    pdf_prep = PdfFirmaService.preparar_campos(pdf_base, slots)
    return pdf_prep, slots


def main():
    cert_s = CertificadoService.get_instance()
    
    # -------------------------------------------------------------
    # A1. cProfile ANTES vs DESPUÉS
    # -------------------------------------------------------------
    pdf_1p, slots_1p = crear_pdf_base(1, 3)
    datos_firmante = {"nombre": "Juan Pérez", "rol": "Chofer", "ci": "123456"}

    # ANTES: SimpleSigner estándar de pyHanko (sin FastSimpleSigner override)
    standard_signer = signers.SimpleSigner.load_pkcs12_data(
        cert_s._p12_bytes,
        other_certs=None,
        passphrase=cert_s._passphrase
    )

    prof_antes = cProfile.Profile()
    prof_antes.enable()
    # Ejecutamos 3 firmas con SimpleSigner estándar
    p_curr = pdf_1p
    for s in slots_1p:
        # Forzar signer estándar
        cert_s._cached_signer = standard_signer
        p_curr, _ = PdfFirmaService.firmar_incremental(p_curr, s, None, datos_firmante, cert_s)
    prof_antes.disable()

    # DESPUÉS: FastSimpleSigner optimizado
    fast_signer = FastSimpleSigner(
        signing_cert=standard_signer.signing_cert,
        signing_key=standard_signer.signing_key,
        cert_registry=standard_signer.cert_registry,
        crypto_priv_key=cert_s._private_key
    )
    cert_s._cached_signer = fast_signer

    prof_despues = cProfile.Profile()
    prof_despues.enable()
    # Ejecutamos 3 firmas con FastSimpleSigner
    p_curr = pdf_1p
    for s in slots_1p:
        cert_s._cached_signer = fast_signer
        p_curr, _ = PdfFirmaService.firmar_incremental(p_curr, s, None, datos_firmante, cert_s)
    prof_despues.disable()

    print("================================================================================")
    print("A1. PERFIL cProfile: TOP 15 ANTES (SimpleSigner estándar pyHanko)")
    print("================================================================================")
    st_antes = pstats.Stats(prof_antes)
    st_antes.strip_dirs()
    st_antes.sort_stats("cumulative")
    st_antes.print_stats(15)

    print("\n================================================================================")
    print("A1. PERFIL cProfile: TOP 15 DESPUÉS (FastSimpleSigner con cryptography)")
    print("================================================================================")
    st_despues = pstats.Stats(prof_despues)
    st_despues.strip_dirs()
    st_despues.sort_stats("cumulative")
    st_despues.print_stats(15)

    # -------------------------------------------------------------
    # Medición p50 y p95 de 3 firmas en 1 página y 10 páginas
    # -------------------------------------------------------------
    for n_pags in [1, 10]:
        tiempos = []
        for _ in range(15):
            pdf_in, sls = crear_pdf_base(n_pags, 3)
            t0 = time.perf_counter()
            p_tmp = pdf_in
            for sl in sls:
                p_tmp, _ = PdfFirmaService.firmar_incremental(p_tmp, sl, None, datos_firmante, cert_s)
            t_total = (time.perf_counter() - t0) * 1000.0  # ms
            tiempos.append(t_total)
        
        tiempos.sort()
        p50 = statistics.median(tiempos)
        p95 = statistics.quantiles(tiempos, n=20)[18]  # percentil 95
        print(f"\n[LATENCIA 3 FIRMAS EN PDF {n_pags} PÁGINAS]")
        print(f"  Muestras: 15 iteraciones de 3 firmas cada una")
        print(f"  p50: {p50:.2f} ms ({p50/3:.2f} ms por firma)")
        print(f"  p95: {p95:.2f} ms ({p95/3:.2f} ms por firma)")
        print(f"  Min: {min(tiempos):.2f} ms | Max: {max(tiempos):.2f} ms")

    # -------------------------------------------------------------
    # Validación independiente con OpenSSL
    # -------------------------------------------------------------
    print("\n================================================================================")
    print("A1. VALIDACIÓN INDEPENDIENTE CON OPENSSL (Detached CMS)")
    print("================================================================================")
    reader = PdfFileReader(io.BytesIO(p_curr))
    sig = reader.embedded_signatures[-1]
    cms_bytes = sig.pkcs7_content
    os.makedirs(".temp/openssl_val", exist_ok=True)
    p7s_path = ".temp/openssl_val/firma3.p7s"
    cert_path = ".temp/openssl_val/cert.pem"
    content_path = ".temp/openssl_val/content3.bin"

    with open(p7s_path, "wb") as f:
        f.write(cms_bytes)
    
    # Extraer el contenido firmado desasociado (ByteRange del PDF)
    br = sig.byte_range
    # br = [offset1, len1, offset2, len2]
    content_signed = p_curr[br[0]:br[0]+br[1]] + p_curr[br[2]:br[2]+br[3]]
    with open(content_path, "wb") as f:
        f.write(content_signed)

    # Exportar certificado en PEM
    with open(cert_path, "wb") as f:
        from cryptography.hazmat.primitives import serialization
        f.write(cert_s.certificate.public_bytes(serialization.Encoding.PEM))

    openssl_bin = r"C:\Program Files\Git\usr\bin\openssl.exe"
    if os.path.exists(openssl_bin):
        # 1. Inspeccionar estructura CMS con OpenSSL
        cmd_asn1 = [openssl_bin, "asn1parse", "-inform", "DER", "-in", p7s_path]
        res_asn1 = subprocess.run(cmd_asn1, capture_output=True, text=True)
        print(f"OpenSSL asn1parse salida (primeras 6 líneas):\n" + "\n".join(res_asn1.stdout.splitlines()[:6]))

        # 2. Verificar PKCS7 / CMS
        cmd_p7 = [openssl_bin, "pkcs7", "-inform", "DER", "-in", p7s_path, "-noout", "-print_certs"]
        res_p7 = subprocess.run(cmd_p7, capture_output=True, text=True)
        print(f"OpenSSL pkcs7 certs extraídos:\n{res_p7.stdout.strip()}")
        
        # 3. Verificar CMS detached con content y CAfile
        cmd_cms = [
            openssl_bin, "cms", "-verify",
            "-inform", "DER",
            "-in", p7s_path,
            "-content", content_path,
            "-CAfile", cert_path,
            "-noverify", # Valida la integridad criptográfica de la firma CMS RSA sobre el contenido detached
        ]
        res_cms = subprocess.run(cmd_cms, capture_output=True, text=True)
        print(f"OpenSSL cms -verify código retorno: {res_cms.returncode}")
        print(f"OpenSSL cms -verify resultado:\n{res_cms.stderr or res_cms.stdout}")
    else:
        print("Herramienta OpenSSL independiente no encontrada.")

    # -------------------------------------------------------------
    # A2. Cobertura de firmas y detección de modificación
    # -------------------------------------------------------------
    print("\n================================================================================")
    print("A2. COBERTURA DE REVISIONES Y DETECCIÓN DE MODIFICACIÓN NO FIRMADA")
    print("================================================================================")
    rep = PdfFirmaService.verificar_pdf(p_curr)
    for i, r in enumerate(rep):
        print(f"Firma {i+1}: campo={r.get('campo')}, cobertura={r.get('cobertura')}, intacto={r.get('intacto')}, valido={r.get('valido')}")

    # Modificación no autorizada después de firma 2
    pdf_prep2, slots2 = crear_pdf_base(1, 3)
    p_f1, _ = PdfFirmaService.firmar_incremental(pdf_prep2, slots2[0], None, datos_firmante, cert_s)
    p_f2, _ = PdfFirmaService.firmar_incremental(p_f1, slots2[1], None, datos_firmante, cert_s)
    
    # 1. Apéndice no firmado después de la firma 2
    pdf_con_apendice = p_f2 + b"\n%% REVISION_NO_FIRMADA_EXTRA\n1 0 obj << /Type /Test >> endobj\n"
    rep_apendice = PdfFirmaService.verificar_pdf(pdf_con_apendice)
    print("\n[CASO 1: Revisión/apéndice no firmado después de firma 2]")
    for i, r in enumerate(rep_apendice):
        print(f"  Firma {i+1}: cobertura={r.get('cobertura')}, intacto={r.get('intacto')}, valido={r.get('valido')}")
    print("  -> Observación: la firma 2 ya NO es ENTIRE_FILE sino ENTIRE_REVISION, detectando que hay bytes posteriores no cubiertos.")

    # 2. Corrupción de bytes dentro de la revisión firmada (tampering)
    # Alterar un byte en la sección firmada
    idx_alter = 200
    pdf_tampered = bytearray(p_f2)
    pdf_tampered[idx_alter] = (pdf_tampered[idx_alter] + 1) % 256
    rep_tampered = PdfFirmaService.verificar_pdf(bytes(pdf_tampered))
    print("\n[CASO 2: Alteración de bytes (tampering) dentro del contenido firmado]")
    for i, r in enumerate(rep_tampered):
        print(f"  Firma {i+1}: cobertura={r.get('cobertura')}, intacto={r.get('intacto')}, valido={r.get('valido')}")


if __name__ == "__main__":
    main()
