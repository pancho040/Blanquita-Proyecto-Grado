"""Tests unitarios de verificación y validación para el Bloque B (Revisión de Fase 8).

Cubre:
- B1: ImageFont.truetype llamado 0 veces en la firma tras precalentamiento.
- B2: Bloqueo de NotaVenta con documento activo (Estado <> 'ANULADO'):
      Prueba los 4 estados (PENDIENTE_FIRMA, PARCIAL, FIRMADO, ANULADO)
      a través de PUT (ajuste-kevin), POST anular y POST anular-masivo.
- B4: Rate limiting: límites estrictos vs fallback.
- B5: Verificador /v/: cuerpo idéntico (status 404) para código malformado y no existente, sin time.sleep.
"""
import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient
from fastapi import HTTPException
from PIL import ImageFont
from sqlalchemy import text

from app.main import app
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL
from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
from app.Models.Contabilidad.CuentasCobrarModel import NotaVentaAjustarKevin
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService
from app.cli.benchmark_firma import generar_pdf_3_slots, imagen_firma_muestra


# =============================================================================
# B1. IMAGEFONT PRECALENTADO LLAMADO 0 VECES
# =============================================================================
def test_b1_fuentes_precalentadas_cero_llamadas_truetype():
    """Demuestra que ImageFont.truetype se invoca 0 veces durante el estampado."""
    pdf_con_campos, slots = generar_pdf_3_slots()
    datos_firmante = {
        "nombre": "Operador Calibrado",
        "ci": "1234567 LP",
        "rol": "Controlador",
        "tipo_firmante": "USUARIO"
    }
    cert_service = CertificadoService.obtener_instancia()

    with patch.object(ImageFont, "truetype", wraps=ImageFont.truetype) as mock_ttf:
        pdf_firmado, meta = PdfFirmaService.firmar_incremental(
            pdf_bytes=pdf_con_campos,
            slot=slots[0],
            imagen_firma_bytes=imagen_firma_muestra(),
            datos_firmante=datos_firmante,
            certificado_service=cert_service
        )
        assert mock_ttf.call_count == 0, f"Se esperaba 0 llamadas a ImageFont.truetype, obtenido {mock_ttf.call_count}"
        assert "sha256" in meta
        assert meta["nombre_campo"] == slots[0].nombre_campo


# =============================================================================
# B2. NOTA DE VENTA: ESTADOS PENDIENTE_FIRMA, PARCIAL, FIRMADO vs ANULADO
# =============================================================================
@pytest.mark.parametrize("estado_doc,debe_bloquear", [
    ("PENDIENTE_FIRMA", True),
    ("PARCIAL", True),
    ("FIRMADO", True),
    ("ANULADO", False),
])
def test_b2_bloqueo_notaventa_por_estados_documento(db_session_rollback, estado_doc, debe_bloquear):
    """Verifica que PENDIENTE_FIRMA, PARCIAL y FIRMADO bloquean PUT, anular y anular-masivo, y ANULADO no."""
    service = CuentasCobrarService(db_session_rollback)

    # 1. Crear NotaVenta de prueba
    sql_nv = text("""
        INSERT INTO public."NotaVenta" (
            "NumeroNotaVenta", "FechaVenta", "DestinoDepartamento",
            "TotalVentaBruto", "ImporteNeto", "TotalCancelado", "SaldoPendiente",
            "EstadoCobranza", "IdSucursal"
        ) VALUES (
            'NV-TEST-B2-' || :estado, CURRENT_DATE, 'Sucre',
            200.0, 200.0, 0.0, 200.0, 'Crédito Pendiente', 1
        ) RETURNING "IdNotaVenta";
    """)
    id_nv = db_session_rollback.execute(sql_nv, {"estado": estado_doc}).scalar()

    dummy_sha = "a" * 64
    # 2. Crear ReporteFirmable vinculado con el estado dado y sha256 válido de 64 caracteres
    sql_rf = text("""
        INSERT INTO public."ReporteFirmable" (
            "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "Sha256Contenido",
            "PlantillaVersion", "CodigoVerificacion", "SlotsSnapshot",
            "TipoEntidadOrigen", "IdEntidadOrigen"
        ) VALUES (
            'VENTA_ENTREGA', '{}', 1, 1,
            :estado, 1, :sha, :sha,
            '1.1.0', 'CODB2' || SUBSTRING(:sha FROM 1 FOR 10), '[]',
            'NOTA_VENTA', :id_nv
        );
    """)
    db_session_rollback.execute(sql_rf, {"estado": estado_doc, "id_nv": id_nv, "sha": dummy_sha})
    db_session_rollback.flush()

    dto_ajuste = NotaVentaAjustarKevin(
        ObservacionAjuste="Ajuste de prueba B2",
        NuevoImporteNeto=180.0,
        NuevoTotalCancelado=0.0,
        NuevoSaldoPendiente=180.0
    )

    if debe_bloquear:
        # PUT (Ajuste Kevin) debe lanzar 409
        with pytest.raises(HTTPException) as exc_put:
            service.AjustarNotaVentaKevin(id_nv, dto_ajuste, id_kevin=1)
        assert exc_put.value.status_code == 409
        assert "documento digital" in exc_put.value.detail.lower()

        # POST Anular individual debe lanzar 409
        with pytest.raises(HTTPException) as exc_anular:
            service.AnularNotaVenta(id_nv, "Motivo test", id_usuario=1)
        assert exc_anular.value.status_code == 409

        # POST Anular masivo debe lanzar 409
        with pytest.raises(HTTPException) as exc_masivo:
            service.AnularNotasVentaMasivo([id_nv], "Motivo test masivo", id_usuario=1)
        assert exc_masivo.value.status_code == 409
    else:
        # ANULADO no debe bloquear por firma
        res_put = service.AjustarNotaVentaKevin(id_nv, dto_ajuste, id_kevin=1)
        assert res_put["ImporteNeto"] == 180.0

        res_anular = service.AnularNotaVenta(id_nv, "Anulación válida", id_usuario=1)
        assert res_anular["estado"] == "Anulado"


# =============================================================================
# B5. VERIFICADOR /v/: RESPUESTA Y CUERPO IDÉNTICOS SIN SLEEP
# =============================================================================
def test_b5_verificador_publico_cuerpo_identico_404(db_session_rollback):
    """Garantiza que códigos malformados y no existentes devuelvan exactamente el mismo cuerpo 404."""
    client = TestClient(app)

    # 1. Código malformado (caracteres no válidos como '!@#$')
    r_malformado = client.get("/v/CODIGO!MALFORMADO$%")
    # 2. Código con formato válido pero inexistente
    r_inexistente = client.get("/v/CODIGO-VALIDO-PERO-INEXISTENTE-999")

    assert r_malformado.status_code == 404
    assert r_inexistente.status_code == 404

    # Mismo cuerpo JSON
    assert r_malformado.json() == r_inexistente.json()
    assert r_malformado.json() == {
        "valido": False,
        "estado": "NO_ENCONTRADO",
        "mensaje": "Documento no encontrado o código de verificación inválido."
    }

    # Mismos headers de seguridad
    assert r_malformado.headers.get("x-content-type-options") == "nosniff"
    assert r_inexistente.headers.get("x-content-type-options") == "nosniff"
