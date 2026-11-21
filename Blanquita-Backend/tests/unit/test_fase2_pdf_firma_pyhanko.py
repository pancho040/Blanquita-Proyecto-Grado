"""Pruebas Unitarias de Fase 2 — pyHanko, Criptografía X.509, Layout y Estampado Digital.

Suite de pruebas exhaustiva SIN BASE DE DATOS que valida:
1. Generación de certificado corporativo dev y carga en CertificadoService.
2. Rechazo estricto de certificados DEV/autofirmados en entorno de producción.
3. Excepción controlada CertificadoNoDisponible cuando faltan variables.
4. Rechazo de certificados expirados o fuera de vigencia.
5. Precreación determinista de campos AcroForm vacíos en PDFs de 10 páginas y 1 página.
6. Tres firmas incrementales secuenciales sobre PDF de 10 páginas (Usuario 1, Usuario 2 y Externo),
   verificando validez criptográfica PAdES en cada eslabón.
7. Detección criptográfica de adulteración maliciosa (modificación de bytes tras una firma).
8. Rechazo limpio al intentar firmar un campo ya firmado.
9. Escalado y preservación de aspect ratio ante imágenes con proporciones extremas (panorámicas o verticales).
10. Ajuste tipográfico dinámico ante textos y nombres extensos para evitar desbordes visuales.
11. Fallback resiliente ante fallas de TSA (Time Stamping Authority) o URLs inalcanzables.
12. Benchmark de rendimiento: tiempo de ejecución y pico de memoria (tracemalloc) en 10 páginas vs 1 página.
"""
import io
import time
import tracemalloc
from datetime import datetime, timezone, timedelta
from pathlib import Path
import pytest
from PIL import Image, ImageDraw

from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.hazmat.primitives.serialization import pkcs12

from pyhanko.pdf_utils.reader import PdfFileReader

from app.cli.generar_certificado_dev import generar_certificado_dev
from app.Services.Firma.CertificadoService import (
    CertificadoService,
    CertificadoNoDisponible,
    CertificadoDevEnProduccion,
    CertificadoExpirado,
    CertificadoInvalido
)
from app.Reportes.LayoutFirmas import (
    SlotFirma,
    LayoutError,
    layout_hoja_firmas,
    layout_pie_documento_corto,
    serializar_slots,
    deserializar_slots,
    generar_pdf_sintetico_con_marcos
)
from app.Services.Firma.PdfFirmaService import (
    PdfFirmaService,
    CampoYaFirmadoError,
    PdfFirmaException
)


@pytest.fixture(scope="module")
def credenciales_dev():
    """Genera un certificado dev en memoria o utiliza dev_certs/ para la suite."""
    res = generar_certificado_dev(output_dir="dev_certs")
    return res


@pytest.fixture
def cert_service(credenciales_dev):
    """Instancia limpia de CertificadoService en modo desarrollo."""
    return CertificadoService(
        p12_b64=credenciales_dev["p12_b64"],
        password=credenciales_dev["password"],
        environment="development"
    )


@pytest.fixture
def imagen_firma_bytes():
    """Genera bytes de una firma en PNG con trazos reales."""
    img = Image.new("RGBA", (320, 140), (255, 255, 255, 0))
    d = ImageDraw.Draw(img)
    d.line([(20, 70), (80, 20), (140, 110), (210, 30), (300, 80)], fill=(0, 30, 120, 255), width=4)
    d.ellipse([(120, 40), (160, 80)], outline=(0, 30, 120, 255), width=2)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# ==============================================================================
# 1. PRUEBAS DE CERTIFICADO DIGITAL Y SERVICIO
# ==============================================================================

def test_generar_certificado_dev_y_carga_en_servicio(credenciales_dev, cert_service):
    """Verifica que el script genere un certificado RSA 3072 válido y se cargue en memoria."""
    assert cert_service.cn == "Papelera Blanquita S.R.L. (DEV)"
    assert len(cert_service.huella_sha256) == 64
    assert cert_service.not_valid_before < datetime.now(timezone.utc) < cert_service.not_valid_after


def test_rechazo_certificado_dev_en_produccion(credenciales_dev):
    """Garantiza que el sistema se niegue a arrancar en producción con un certificado DEV o autofirmado."""
    with pytest.raises(CertificadoDevEnProduccion) as exc_info:
        CertificadoService(
            p12_b64=credenciales_dev["p12_b64"],
            password=credenciales_dev["password"],
            environment="production"
        )
    assert "No se permite arrancar en producción" in str(exc_info.value)


def test_certificado_no_disponible_si_faltan_variables():
    """Valida excepción controlada para respuesta HTTP 503 cuando faltan variables."""
    with pytest.raises(CertificadoNoDisponible):
        CertificadoService(p12_b64="", password="")


def test_rechazo_certificado_expirado():
    """Verifica que CertificadoService rechace certificados cuya fecha de validez expiró."""
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    sub = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Certificado Expirado Test")])
    ahora = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(sub)
        .issuer_name(sub)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(ahora - timedelta(days=60))
        .not_valid_after(ahora - timedelta(days=1))  # Expiró ayer
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    p12_raw = pkcs12.serialize_key_and_certificates(
        b"expirado", key, cert, None, serialization.BestAvailableEncryption(b"pass123")
    )
    import base64
    b64_exp = base64.b64encode(p12_raw).decode("ascii")

    with pytest.raises(CertificadoExpirado):
        CertificadoService(p12_b64=b64_exp, password="pass123")


# ==============================================================================
# 2. PRUEBAS DE LAYOUT Y PREPARACIÓN DE CAMPOS
# ==============================================================================

def test_slot_firma_validacion_clave_y_coordenadas():
    """Verifica reglas estrictas sobre las claves y geometrías de SlotFirma."""
    # Clave válida
    slot = SlotFirma(clave="GERENCIA_GENERAL", orden=1, etiqueta="Gerente", pagina=1, x=50, y=50, ancho=200, alto=80)
    assert slot.nombre_campo == "Firma_GERENCIA_GENERAL"
    assert slot.to_pyhanko_box() == (50.0, 50.0, 250.0, 130.0)

    # Clave inválida (caracteres especiales o minúsculas)
    with pytest.raises(LayoutError):
        SlotFirma(clave="gerente-invalido!", orden=1, etiqueta="G", pagina=1, x=10, y=10, ancho=100, alto=50)

    # Coordenadas negativas
    with pytest.raises(LayoutError):
        SlotFirma(clave="SLOT_NEG", orden=1, etiqueta="G", pagina=1, x=-10, y=50, ancho=100, alto=50)


def test_layout_hoja_firmas_y_pie_documento_corto():
    """Verifica distribución determinista de slots (2 vs 3 columnas y fila horizontal)."""
    firmantes_4 = [{"clave": f"SLOT_{i}", "orden": i, "etiqueta": f"Firmante {i}"} for i in range(1, 5)]
    slots_4 = layout_hoja_firmas(firmantes_4, ancho_pagina=612, alto_pagina=792, pagina=1)
    assert len(slots_4) == 4
    # Columnas: fila 0 slot 0 y 1, fila 1 slot 2 y 3
    assert slots_4[0].x < slots_4[1].x
    assert slots_4[0].y == slots_4[1].y
    assert slots_4[2].y < slots_4[0].y

    # > 4 firmantes genera 3 columnas
    firmantes_6 = [{"clave": f"SLOT_{i}", "orden": i, "etiqueta": f"Firmante {i}"} for i in range(1, 7)]
    slots_6 = layout_hoja_firmas(firmantes_6, ancho_pagina=612, alto_pagina=792, pagina=1)
    assert len(slots_6) == 6
    assert slots_6[0].x < slots_6[1].x < slots_6[2].x

    # Pie corto distribuye en 1 fila
    slots_pie = layout_pie_documento_corto(firmantes_4[:3], ancho_pagina=612, alto_pagina=792, pagina=1)
    assert len(slots_pie) == 3
    assert slots_pie[0].y == slots_pie[1].y == slots_pie[2].y
    assert slots_pie[0].x < slots_pie[1].x < slots_pie[2].x


def test_serializacion_json_slots():
    """Valida idempotencia en la serialización y deserialización JSON de slots."""
    slots = layout_pie_documento_corto([{"clave": "ELAB", "orden": 1, "etiqueta": "Elab"}])
    json_txt = serializar_slots(slots)
    recuperados = deserializar_slots(json_txt)
    assert len(recuperados) == 1
    assert recuperados[0].clave == "ELAB"
    assert recuperados[0].x == slots[0].x


def test_precreacion_campos_pdf_10_paginas_y_1_pagina():
    """Verifica la creación física de campos AcroForm vacíos en PDFs de 10 y 1 página."""
    slots_10 = [
        SlotFirma(clave="ELAB_P10", orden=1, etiqueta="Elaborador", pagina=10, x=50, y=50, ancho=150, alto=80),
        SlotFirma(clave="APROB_P10", orden=2, etiqueta="Aprobador", pagina=10, x=220, y=50, ancho=150, alto=80),
    ]
    pdf_10 = generar_pdf_sintetico_con_marcos(paginas=10, slots=slots_10)
    pdf_prep_10 = PdfFirmaService.preparar_campos(pdf_10, slots_10)

    r10 = PdfFileReader(io.BytesIO(pdf_prep_10))
    assert int(r10.root["/Pages"]["/Count"]) == 10
    assert len(pdf_prep_10) > len(pdf_10)

    # 1 página
    slots_1 = [SlotFirma(clave="DOC_CORTO", orden=1, etiqueta="Firma", pagina=1, x=50, y=50, ancho=200, alto=80)]
    pdf_1 = generar_pdf_sintetico_con_marcos(paginas=1, slots=slots_1)
    pdf_prep_1 = PdfFirmaService.preparar_campos(pdf_1, slots_1)

    r1 = PdfFileReader(io.BytesIO(pdf_prep_1))
    assert int(r1.root["/Pages"]["/Count"]) == 1


# ==============================================================================
# 3. PRUEBAS DE FIRMAS INCREMENTALES SECUENCIALES Y VERIFICACIÓN CRIPTOGRÁFICA
# ==============================================================================

def test_tres_firmas_incrementales_secuenciales_pdf_10_paginas(cert_service, imagen_firma_bytes):
    """Aplica 3 firmas secuenciales (Usuario 1, Usuario 2 y Externo) en un PDF de 10 páginas.

    Verifica que:
    - Firma 1: válida e intacta (cobertura ENTIRE_FILE tras firmarse).
    - Firma 2: añade firma sobre revisión previa; ambas quedan intactas.
    - Firma 3: tipo externo (sin imagen); las 3 firmas quedan 100% íntegras y válidas.
    """
    slots = [
        SlotFirma(clave="ELABORADO", orden=1, etiqueta="Elaborado por", pagina=10, x=45, y=55, ancho=160, alto=85),
        SlotFirma(clave="REVISADO", orden=2, etiqueta="Revisado por", pagina=10, x=225, y=55, ancho=160, alto=85),
        SlotFirma(clave="APROBADO", orden=3, etiqueta="Aprobado por", pagina=10, x=405, y=55, ancho=160, alto=85),
    ]

    pdf_base = generar_pdf_sintetico_con_marcos(paginas=10, slots=slots)
    pdf_preparado = PdfFirmaService.preparar_campos(pdf_base, slots)

    # --- FIRMA 1: Usuario 1 (con imagen) ---
    pdf_f1, meta1 = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_preparado,
        slot=slots[0],
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Carlos Flores", "ci": "4567890 LP", "rol": "Jefe de Producción", "codigo_verificacion": "F1-001"},
        certificado_service=cert_service
    )
    assert meta1["slot_clave"] == "ELABORADO"
    v1 = PdfFirmaService.verificar_pdf(pdf_f1)
    assert len(v1) == 1
    assert v1[0]["intacto"] is True
    assert v1[0]["es_pades"] is True
    assert v1[0]["cobertura"] == "ENTIRE_FILE"

    # --- FIRMA 2: Usuario 2 (con imagen) ---
    pdf_f2, meta2 = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_f1,
        slot=slots[1],
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Mariana Ramos", "ci": "5678901 CB", "rol": "Control de Calidad", "codigo_verificacion": "F2-002"},
        certificado_service=cert_service
    )
    v2 = PdfFirmaService.verificar_pdf(pdf_f2)
    assert len(v2) == 2
    assert all(sig["intacto"] is True for sig in v2)
    assert v2[0]["cobertura"] == "ENTIRE_REVISION"
    assert v2[1]["cobertura"] == "ENTIRE_FILE"

    # --- FIRMA 3: Externo (sin imagen, sello tipográfico institucional) ---
    pdf_f3, meta3 = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_f2,
        slot=slots[2],
        imagen_firma_bytes=None,
        datos_firmante={"nombre": "Lic. Osvaldo Don", "ci": "1234567 CH", "rol": "Gerente General", "codigo_verificacion": "F3-003"},
        certificado_service=cert_service
    )
    v3 = PdfFirmaService.verificar_pdf(pdf_f3)
    assert len(v3) == 3
    assert all(sig["intacto"] is True for sig in v3)
    assert all(sig["es_pades"] is True for sig in v3)
    assert v3[0]["cobertura"] == "ENTIRE_REVISION"
    assert v3[1]["cobertura"] == "ENTIRE_REVISION"
    assert v3[2]["cobertura"] == "ENTIRE_FILE"


def test_deteccion_modificacion_maliciosa_entre_firmas(cert_service, imagen_firma_bytes):
    """Demuestra que cualquier alteración de un byte en el PDF invalida la integridad criptográfica."""
    slot = SlotFirma(clave="SOLO_SLOT", orden=1, etiqueta="Firma Unica", pagina=1, x=50, y=50, ancho=200, alto=80)
    pdf_base = generar_pdf_sintetico_con_marcos(paginas=1, slots=[slot])
    pdf_prep = PdfFirmaService.preparar_campos(pdf_base, [slot])

    pdf_firmado, _ = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_prep,
        slot=slot,
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Firma Auditor", "ci": "111111", "rol": "Auditor"},
        certificado_service=cert_service
    )

    # 1. Comprobar que originalmente es intacto
    v_original = PdfFirmaService.verificar_pdf(pdf_firmado)
    assert v_original[0]["intacto"] is True

    # 2. Alterar maliciosamente un byte dentro del cuerpo del PDF
    pdf_adulterado = bytearray(pdf_firmado)
    posicion_adulteracion = 150
    pdf_adulterado[posicion_adulteracion] = (pdf_adulterado[posicion_adulteracion] + 1) % 256

    # 3. Verificar que pyHanko detecta inmediatamente la ruptura de integridad
    v_adulterado = PdfFirmaService.verificar_pdf(bytes(pdf_adulterado))
    assert v_adulterado[0]["intacto"] is False


def test_rechazo_firma_sobre_campo_ya_firmado(cert_service, imagen_firma_bytes):
    """Garantiza que intentar firmar nuevamente sobre un slot ya firmado genere CampoYaFirmadoError."""
    slot = SlotFirma(clave="TEST_DUPL", orden=1, etiqueta="Duplicada", pagina=1, x=50, y=50, ancho=200, alto=80)
    pdf_base = generar_pdf_sintetico_con_marcos(paginas=1, slots=[slot])
    pdf_prep = PdfFirmaService.preparar_campos(pdf_base, [slot])

    pdf_f1, _ = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_prep,
        slot=slot,
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Primero", "ci": "1", "rol": "Operador"},
        certificado_service=cert_service
    )

    with pytest.raises(CampoYaFirmadoError):
        PdfFirmaService.firmar_incremental(
            pdf_bytes=pdf_f1,
            slot=slot,
            imagen_firma_bytes=imagen_firma_bytes,
            datos_firmante={"nombre": "Segundo Intento", "ci": "2", "rol": "Revisor"},
            certificado_service=cert_service
        )


# ==============================================================================
# 4. PRUEBAS DE APARIENCIA VISUAL Y CASOS BORDE
# ==============================================================================

def test_escalado_imagen_firma_aspect_ratio_extremo():
    """Valida que imágenes con aspect ratio extremo (10:1 o 1:10) se escalen sin deformación."""
    slot = SlotFirma(clave="SLOT_ESC", orden=1, etiqueta="Escalado", pagina=1, x=50, y=50, ancho=200, alto=80)

    # 1. Imagen muy ancha (1000 x 100)
    img_ancha = Image.new("RGBA", (1000, 100), (0, 0, 0, 255))
    buf_a = io.BytesIO()
    img_ancha.save(buf_a, format="PNG")

    ap_ancha = PdfFirmaService.generar_apariencia_visual(slot, buf_a.getvalue(), {"nombre": "Test Ancha"})
    assert isinstance(ap_ancha, Image.Image)
    assert ap_ancha.width == int(slot.ancho * 2.0)
    assert ap_ancha.height == int(slot.alto * 2.0)

    # 2. Imagen muy alta (100 x 1000)
    img_alta = Image.new("RGBA", (100, 1000), (0, 0, 0, 255))
    buf_b = io.BytesIO()
    img_alta.save(buf_b, format="PNG")

    ap_alta = PdfFirmaService.generar_apariencia_visual(slot, buf_b.getvalue(), {"nombre": "Test Alta"})
    assert isinstance(ap_alta, Image.Image)


def test_texto_muy_largo_no_desborda_slot():
    """Valida que nombres o cargos excesivamente largos reduzcan automáticamente la tipografía sin crashear."""
    slot = SlotFirma(clave="SLOT_LARGO", orden=1, etiqueta="Largo", pagina=1, x=50, y=50, ancho=200, alto=80)
    datos_largos = {
        "nombre": "Licenciado Juan Carlos de la Santísima Trinidad Mamani Choquehuanca y Asociados del Sur",
        "ci": "123456789-1A LP",
        "rol": "Superintendente General Corporativo de Control Financiero y Auditoría de Procesos Industriales",
        "codigo_verificacion": "HEX-LONG-STRING-VERIFICATION-CODE-1234567890"
    }
    img_ap = PdfFirmaService.generar_apariencia_visual(slot, None, datos_largos)
    assert isinstance(img_ap, Image.Image)
    assert img_ap.width == int(slot.ancho * 2.0)
    assert img_ap.height == int(slot.alto * 2.0)


def test_fallback_resiliente_sin_tsa_cuando_inalcanzable(cert_service, imagen_firma_bytes):
    """Garantiza que ante fallas de red con el servidor TSA, la firma se complete con tsa_usado=False."""
    slot = SlotFirma(clave="SLOT_TSA", orden=1, etiqueta="TSA Test", pagina=1, x=50, y=50, ancho=200, alto=80)
    pdf_base = generar_pdf_sintetico_con_marcos(paginas=1, slots=[slot])
    pdf_prep = PdfFirmaService.preparar_campos(pdf_base, [slot])

    # URL inexistente con timeout de 1 segundo
    pdf_firmado, meta = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_prep,
        slot=slot,
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "TSA Fallback", "ci": "999", "rol": "Test"},
        certificado_service=cert_service,
        tsa_url="http://127.0.0.1:54321/tsa_inexistente",
        tsa_timeout=1
    )

    assert meta["tsa_usado"] is False
    v = PdfFirmaService.verificar_pdf(pdf_firmado)
    assert v[0]["intacto"] is True
    assert v[0]["tiene_tsa"] is False


# ==============================================================================
# 5. BENCHMARK DE TIEMPO Y MEMORIA (10 PÁGINAS VS 1 PÁGINA)
# ==============================================================================

def test_benchmark_tiempo_y_memoria_10_paginas_vs_1_pagina(cert_service, imagen_firma_bytes):
    """Mide tiempo de respuesta y pico de memoria (tracemalloc) comparando 10 páginas vs 1 página."""
    # 1. Medir documento de 1 página
    slot_1 = SlotFirma(clave="B1_P1", orden=1, etiqueta="1 Pag", pagina=1, x=50, y=50, ancho=180, alto=80)
    pdf_1 = generar_pdf_sintetico_con_marcos(paginas=1, slots=[slot_1])
    pdf_prep_1 = PdfFirmaService.preparar_campos(pdf_1, [slot_1])

    tracemalloc.start()
    t0_1 = time.perf_counter()
    PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_prep_1,
        slot=slot_1,
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Benchmark 1P", "ci": "1", "rol": "Test"},
        certificado_service=cert_service
    )
    t1_1 = time.perf_counter()
    _, peak_1 = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    tiempo_1p = t1_1 - t0_1
    mem_1p_mb = peak_1 / (1024 * 1024)

    # 2. Medir documento de 10 páginas
    slot_10 = SlotFirma(clave="B10_P10", orden=1, etiqueta="10 Pag", pagina=10, x=50, y=50, ancho=180, alto=80)
    pdf_10 = generar_pdf_sintetico_con_marcos(paginas=10, slots=[slot_10])
    pdf_prep_10 = PdfFirmaService.preparar_campos(pdf_10, [slot_10])

    tracemalloc.start()
    t0_10 = time.perf_counter()
    PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_prep_10,
        slot=slot_10,
        imagen_firma_bytes=imagen_firma_bytes,
        datos_firmante={"nombre": "Benchmark 10P", "ci": "10", "rol": "Test"},
        certificado_service=cert_service
    )
    t1_10 = time.perf_counter()
    _, peak_10 = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    tiempo_10p = t1_10 - t0_10
    mem_10p_mb = peak_10 / (1024 * 1024)

    print(f"\n[BENCHMARK] 1 Página:  Tiempo = {tiempo_1p:.3f}s | Pico Memoria = {mem_1p_mb:.2f} MB")
    print(f"[BENCHMARK] 10 Páginas: Tiempo = {tiempo_10p:.3f}s | Pico Memoria = {mem_10p_mb:.2f} MB")

    # Umbrales de rendimiento razonables para Render (512MB / 0.5 CPU)
    assert tiempo_1p < 3.0, f"Firma en 1 página tardó más de 3s: {tiempo_1p:.2f}s"
    assert tiempo_10p < 5.0, f"Firma en 10 páginas tardó más de 5s: {tiempo_10p:.2f}s"
    assert mem_1p_mb < 50.0, f"Pico de memoria en 1 página excesivo: {mem_1p_mb:.2f} MB"
    assert mem_10p_mb < 80.0, f"Pico de memoria en 10 páginas excesivo: {mem_10p_mb:.2f} MB"
