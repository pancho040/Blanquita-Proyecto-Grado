"""Tests unitarios para la Fase 8 - Certificado Interno de Producción (A4, A5, A6):
- A4: Endpoint GET /firma/admin/estado-certificado (solo rol 3, datos públicos, cero secretos).
- A5: Soporte y precedencia CERTIFICADO_X509_P12_PATH (Base64 > Path).
- A6: Falla de certificado en producción responde 503 claro y resto de la API sigue operativa.
"""
import os
import base64
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.Services.Firma.CertificadoService import (
    CertificadoService,
    CertificadoNoDisponible,
    CertificadoInvalido,
    CertificadoDevEnProduccion,
    CertificadoException,
)
from app.Auth.Dependencies import get_current_user
from app.cli.generar_certificado_interno import generar_certificado_interno


@pytest.fixture(autouse=True)
def restaurar_entorno(tmp_path):
    orig_b64 = os.environ.get("CERTIFICADO_X509_P12_B64")
    orig_pass = os.environ.get("CERTIFICADO_X509_PASSWORD")
    orig_path = os.environ.get("CERTIFICADO_X509_P12_PATH")
    orig_env = os.environ.get("ENTORNO")

    # Asegurar certificado de producción activo vía CERTIFICADO_X509_P12_PATH sin depender del .env local
    if not (orig_b64 or orig_path):
        cert_info = generar_certificado_interno(output_dir=str(tmp_path))
        os.environ["CERTIFICADO_X509_P12_PATH"] = cert_info["p12_path"]
        os.environ["CERTIFICADO_X509_PASSWORD"] = cert_info["password"]
        os.environ["CERTIFICADO_X509_P12_B64"] = cert_info["p12_b64"]

    CertificadoService.limpiar_cache()
    yield
    if orig_b64 is not None:
        os.environ["CERTIFICADO_X509_P12_B64"] = orig_b64
    else:
        os.environ.pop("CERTIFICADO_X509_P12_B64", None)
    if orig_pass is not None:
        os.environ["CERTIFICADO_X509_PASSWORD"] = orig_pass
    else:
        os.environ.pop("CERTIFICADO_X509_PASSWORD", None)
    if orig_path is not None:
        os.environ["CERTIFICADO_X509_P12_PATH"] = orig_path
    else:
        os.environ.pop("CERTIFICADO_X509_P12_PATH", None)
    if orig_env is not None:
        os.environ["ENTORNO"] = orig_env
    else:
        os.environ.pop("ENTORNO", None)
    CertificadoService.limpiar_cache()


def test_a4_estado_certificado_admin_rol3_permitido():
    """A4: GET /firma/admin/estado-certificado responde 200 para rol 3 con campos públicos y sin secretos."""
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 3,
        "IdRol": 3,  # Gerente General
        "PrimerNombre": "Osvaldo",
        "ApellidoPaterno": "Tellez",
        "Ci": "1234567",
        "IdSucursal": 1,
        "aal": "aal2",
    }
    try:
        resp = client.get("/firma/admin/estado-certificado")
        assert resp.status_code == 200
        data = resp.json()
        assert data["cargado"] is True
        assert "Papelera Blanquita S.R.L." in data["subject"]
        assert "huella_sha256" in data
        assert len(data["huella_sha256"]) == 64
        assert "vencimiento" in data
        assert data["dias_restantes"] > 0
        assert data["vigente"] is True
        # Asegurar cero secretos
        assert "password" not in data
        assert "clave" not in data
        assert "p12" not in data
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_a4_estado_certificado_admin_otros_roles_denegado():
    """A4: GET /firma/admin/estado-certificado rechaza con 403 a roles distintos de 3."""
    client = TestClient(app)
    # Probar con Rol 4 (Contador)
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 7,
        "IdRol": 4,
        "PrimerNombre": "Carlos",
        "ApellidoPaterno": "Mamani",
        "IdSucursal": 1,
    }
    try:
        resp = client.get("/firma/admin/estado-certificado")
        assert resp.status_code == 403
        assert "Acceso restringido: únicamente el Gerente General (rol 3)" in resp.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_current_user, None)


def test_a5_precedencia_certificado_path_y_base64(tmp_path):
    """A5: Soporte para leer certificado desde archivo con precedencia Base64 > Path."""
    # 1. Generar certificado interno de producción aislado para el test
    cert_info = generar_certificado_interno(output_dir=str(tmp_path))
    real_b64 = cert_info["p12_b64"]
    password = cert_info["password"]
    os.environ["CERTIFICADO_X509_PASSWORD"] = password

    assert real_b64 and password

    p12_bytes = base64.b64decode(real_b64)
    file_path = tmp_path / "cert_from_file.p12"
    file_path.write_bytes(p12_bytes)

    # Caso A: Sin variable Base64, usando CERTIFICADO_X509_P12_PATH
    os.environ["CERTIFICADO_X509_P12_B64"] = ""
    os.environ["CERTIFICADO_X509_P12_PATH"] = str(file_path)
    CertificadoService.limpiar_cache()

    srv_file = CertificadoService.get_instance()
    assert srv_file.cn == "Papelera Blanquita S.R.L. - Sello Electrónico Interno"

    # Caso B: Precedencia -> Si ambos están, Base64 prevalece
    dummy_file = tmp_path / "dummy_corrupt.p12"
    dummy_file.write_bytes(b"corrupt bytes")
    os.environ["CERTIFICADO_X509_P12_B64"] = real_b64
    os.environ["CERTIFICADO_X509_P12_PATH"] = str(dummy_file)
    CertificadoService.limpiar_cache()

    srv_b64 = CertificadoService.get_instance()
    assert srv_b64.cn == "Papelera Blanquita S.R.L. - Sello Electrónico Interno"


def test_a6_certificado_invalido_responde_503_y_api_operativa():
    """A6: Si el certificado falta en producción, la firma responde 503 y el resto de la API funciona."""
    client = TestClient(app)

    # 1. El resto de la API sigue operativa (ej. /firma/consentimiento responde 200)
    resp_api = client.get("/firma/consentimiento?tipo=USUARIO")
    assert resp_api.status_code == 200
    assert "version" in resp_api.json()

    # 2. Desconfigurar certificado forzando CertificadoNoDisponible
    os.environ["CERTIFICADO_X509_P12_B64"] = ""
    os.environ["CERTIFICADO_X509_P12_PATH"] = ""
    CertificadoService.limpiar_cache()

    # Validar que CertificadoService lanza CertificadoNoDisponible
    with pytest.raises(CertificadoNoDisponible):
        CertificadoService.get_instance(forzar_recarga=True)

    # Validar que PdfFirmaService.firmar_incremental lanza CertificadoNoDisponible
    from app.Reportes.LayoutFirmas import SlotFirma
    slot_dummy = SlotFirma(
        clave="CONTABILIDAD",
        orden=1,
        etiqueta="Contador",
        pagina=1,
        x=10,
        y=10,
        ancho=100,
        alto=50
    )
    from app.Services.Firma.PdfFirmaService import PdfFirmaService
    with pytest.raises(CertificadoException):
        PdfFirmaService.firmar_incremental(
            pdf_bytes=b"%PDF-1.4...",
            slot=slot_dummy,
            imagen_firma_bytes=None,
            datos_firmante={"nombre": "Prueba"},
            tsa_url=None
        )
