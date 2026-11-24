"""Script de Verificación A3:
1. Carga de CertificadoService en ENTORNO=production desde variables de entorno.
2. Comprobación de rechazo estricto de certificado '(DEV)' en producción.
3. Firma incremental de VENTA_ENTREGA con 3 firmas.
4. Verificación completa con verificar_pdf (todas íntegras y válidas).
"""
import os
import io
import sys
from pathlib import Path
from datetime import datetime, timezone

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

# Forzar ENTORNO=production
os.environ["ENTORNO"] = "production"

from app.Config.supabase import SessionLocal
from app.Services.Firma.CertificadoService import (
    CertificadoService,
    CertificadoDevEnProduccion,
)
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Reportes.VentaEntregaReporteService import VentaEntregaReporteService
from app.Reportes.Registro import resolver_slots_dinamicos, construir_slots_geometria
from app.Auth.AlcanceSucursal import AlcanceUsuario
from sqlalchemy import text


def test_rechazo_dev_en_produccion():
    print("--- 1. Probando rechazo de certificado '(DEV)' en ENTORNO=production ---")
    from cryptography import x509
    from cryptography.x509.oid import NameOID
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    import base64

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Papelera Blanquita S.R.L. (DEV)")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(datetime.now(timezone.utc))
        .not_valid_after(datetime.now(timezone.utc))
        .sign(key, hashes.SHA256())
    )
    p12 = pkcs12.serialize_key_and_certificates(
        b"dev", key, cert, None, serialization.BestAvailableEncryption(b"test1234")
    )
    dev_b64 = base64.b64encode(p12).decode("ascii")

    try:
        CertificadoService(p12_b64=dev_b64, password="test1234", environment="production")
        print("ERROR: El certificado DEV debió ser rechazado en production!")
        sys.exit(1)
    except CertificadoDevEnProduccion as e:
        print(f"[OK] Certificado '(DEV)' rechazado exitosamente en production: {e}")


def test_firma_venta_entrega_3_firmas():
    print("\n--- 2. Carga de Certificado Oficial de Producción y Firma de 3 Slots ---")
    CertificadoService.limpiar_cache()
    cert_srv = CertificadoService.get_instance()
    print(f"[OK] Certificado oficial cargado: CN='{cert_srv.cn}'")
    print(f"[OK] Huella SHA-256: {cert_srv.huella_sha256}")
    print(f"[OK] Vigencia: desde {cert_srv.not_valid_before} hasta {cert_srv.not_valid_after}")

    db = SessionLocal()
    try:
        nota_row = db.execute(text('SELECT "IdNotaVenta" FROM public."NotaVenta" ORDER BY "IdNotaVenta" DESC LIMIT 1;')).mappings().first()
        id_nota = nota_row["IdNotaVenta"] if nota_row else 1

        alcance = AlcanceUsuario(
            id_usuario=1,
            puede_ver_todas=True,
            sucursales_permitidas=[1, 2],
            sucursal_efectiva=1,
            sucursal_asignada_defecto=1
        )
        slots_db = resolver_slots_dinamicos(db, "VENTA_ENTREGA")
        slots_proto = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

        pdf_raw, slots_calibrados = VentaEntregaReporteService.generar_pdf(
            db=db,
            parametros={"id_nota_venta": id_nota},
            alcance=alcance,
            codigo_verificacion="REP-PROD-A3-001",
            slots=slots_proto
        )

        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_raw, slots_calibrados)
        print(f"[OK] PDF base VENTA_ENTREGA generado ({len(pdf_con_campos)} bytes)")

        # Estampar 3 firmas usando el certificado de producción
        pdf_actual = pdf_con_campos
        for idx, slot in enumerate(slots_calibrados, 1):
            tipo_firmante = "EXTERNO" if slot.clave == "CLIENTE" else "USUARIO"
            datos = {
                "nombre": f"Firmante Slot {slot.clave}",
                "ci": "1234567 CH",
                "rol": slot.etiqueta,
                "tipo_firmante": tipo_firmante,
                "codigo_verificacion": "REP-PROD-A3-001",
                "motivo": f"Conformidad slot {slot.clave} en producción"
            }
            pdf_actual, meta = PdfFirmaService.firmar_incremental(
                pdf_bytes=pdf_actual,
                slot=slot,
                imagen_firma_bytes=None,
                datos_firmante=datos,
                tsa_url=None,
                certificado_service=cert_srv
            )
            print(f"[OK] Firma {idx}/3 ({slot.clave}) estampada exitosamente. Sha256={meta['sha256'][:16]}...")

        # Verificar PDF con verificar_pdf
        print("\n--- 3. Verificando PDF con verificar_pdf ---")
        val_res = PdfFirmaService.verificar_pdf(pdf_actual)
        total_firmas = len(val_res)
        todas_validas = all(f["valido"] for f in val_res)
        documento_integro = all(f["intacto"] and not f["modificaciones_posteriores"] for f in val_res)

        print(f"Total firmas encontradas: {total_firmas}")
        print(f"Documento íntegro: {documento_integro}")
        print(f"Todas las firmas válidas: {todas_validas}")

        assert total_firmas == 3, f"Esperadas 3 firmas, encontradas {total_firmas}"
        assert documento_integro is True, "El documento final debe ser íntegro"
        assert todas_validas is True, "Todas las firmas deben ser criptográficamente válidas"

        for idx, f in enumerate(val_res, 1):
            print(f"  Firma {idx}: Campo='{f['nombre_campo']}', Válida={f['valido']}, Intacta={f['intacto']}, Cobertura={f['cobertura']}, PAdES={f['es_pades']}")
            assert f["valido"] is True
            assert f["intacto"] is True

        out_path = Path(".temp/VENTA_ENTREGA_3_FIRMAS_PROD_A3.pdf")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(pdf_actual)
        print(f"\n[OK] Documento firmado guardado en: {out_path.as_posix()}")

    finally:
        db.close()


if __name__ == "__main__":
    test_rechazo_dev_en_produccion()
    test_firma_venta_entrega_3_firmas()
    print("\n=======================================================")
    print("VERIFICACIÓN A3 COMPLETADA CON ÉXITO AL 100%")
    print("=======================================================")
