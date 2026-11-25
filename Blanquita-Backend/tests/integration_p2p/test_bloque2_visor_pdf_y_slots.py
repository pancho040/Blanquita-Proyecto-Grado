"""Pruebas de integración reales (BD en transacción rollback) para Bloque 2:
- GET /documentos-firmables/{id}/descargar y /pdf -> 200 application/pdf (con regeneración si no está en Storage)
- GET /documentos-firmables/{id}/evidencia?formato=zip -> 200 application/zip
- Coincidencia de SHA-256 del PDF descargado con sha256_actual del expediente
- Slots con nombre_rol real, estado y candidatos_pendientes desde BD
- 404 solo cuando el documento no existe en BD
"""
import hashlib
from unittest.mock import patch
from fastapi.testclient import TestClient

from app.main import app
from app.Auth.Jwt import crear_access_token_movil

client = TestClient(app)
DOC_ID = "e848a03b-3c93-4c1d-b588-a7598f7b7628"


def _headers_admin():
    tok = crear_access_token_movil(
        usuario_id=1,
        rol_id=3,
        correo="gerencia@papelerablanquita.com",
        is_admin=True,
    )
    return {"Authorization": f"Bearer {tok}"}


def test_visor_descargar_pdf_evidencia_y_slots_e848a03b(db_session_rollback):
    headers = _headers_admin()

    # 1. Expediente detalle -> slots con roles reales (sin "Autorizado")
    r_det = client.get(f"/api/documentos-firmables/{DOC_ID}", headers=headers)
    assert r_det.status_code == 200, r_det.text
    det = r_det.json()
    assert det["id"] == DOC_ID
    assert det["tipo_reporte"] == "PLANILLA"
    assert len(det["slots"]) >= 1
    for s in det["slots"]:
        assert s["nombre_rol"] and s["nombre_rol"] != "Autorizado"
        assert s["clave_slot"]
        assert s["estado"] in ("PENDIENTE", "FIRMADO", "RECHAZADO")
        if s["estado"] == "PENDIENTE":
            assert isinstance(s["candidatos_pendientes"], list)

    # 2. Visor / Descargar PDF (/descargar y /pdf)
    r_desc = client.get(f"/api/documentos-firmables/{DOC_ID}/descargar", headers=headers)
    assert r_desc.status_code == 200, r_desc.text
    assert r_desc.headers["content-type"].startswith("application/pdf")
    assert "inline; filename=" in r_desc.headers.get("content-disposition", "")
    assert r_desc.content.startswith(b"%PDF-")

    sha_desc = hashlib.sha256(r_desc.content).hexdigest()
    assert sha_desc == det["sha256_actual"], f"SHA mismatch: {sha_desc} != {det['sha256_actual']}"

    r_pdf = client.get(f"/api/documentos-firmables/{DOC_ID}/pdf", headers=headers)
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"].startswith("application/pdf")

    # 3. Paquete Evidencia (ZIP)
    r_zip = client.get(f"/api/documentos-firmables/{DOC_ID}/evidencia?formato=zip", headers=headers)
    assert r_zip.status_code == 200, r_zip.text
    assert r_zip.headers["content-type"].startswith("application/zip")

    print(
        f"\nEXPEDIENTE {DOC_ID}: sha256_actual={det['sha256_actual']}\n"
        f"  /descargar: HTTP {r_desc.status_code}, Content-Type={r_desc.headers['content-type']}, bytes={len(r_desc.content)}, sha256={sha_desc}\n"
        f"  /pdf:       HTTP {r_pdf.status_code}, Content-Type={r_pdf.headers['content-type']}, bytes={len(r_pdf.content)}\n"
        f"  /evidencia: HTTP {r_zip.status_code}, Content-Type={r_zip.headers['content-type']}, bytes={len(r_zip.content)}"
    )


def test_descargar_regenera_si_no_hay_pdf_en_storage_y_404_si_no_existe(db_session_rollback):
    import uuid
    import json
    from sqlalchemy import text
    db = db_session_rollback
    headers = _headers_admin()

    # Buscar una planilla real con detalles para probar regeneración cuando no hay PDF en Storage
    id_plan = db.execute(text('SELECT DISTINCT "IdPlanilla" FROM public."DetallePlanilla" ORDER BY "IdPlanilla" LIMIT 1')).scalar()
    assert id_plan is not None, "Debe existir al menos una planilla con detalles"

    doc_temp_id = str(uuid.uuid4())
    db.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "Sha256Contenido",
            "PlantillaVersion", "CodigoVerificacion", "SlotsSnapshot", "FechaCreacion"
        ) VALUES (
            :id, 'PLANILLA', CAST(:params AS JSONB), 1, 1,
            'PENDIENTE_FIRMA', 1, :sha, :sha,
            '1.1.0', :cod, '[]'::jsonb, NOW()
        )
    """), {
        "id": doc_temp_id,
        "params": json.dumps({"id_planilla": int(id_plan)}),
        "sha": "a" * 64,
        "cod": "TESTREGEN" + uuid.uuid4().hex[:8].upper(),
    })
    db.flush()

    # Sin fila en ReporteFirmableVersion ni archivo en Storage -> debe regenerar desde snapshot sin 404
    with patch("app.Services.Firma.StorageReportesService.StorageReportesService.descargar_pdf", return_value=None):
        r_regen = client.get(f"/api/documentos-firmables/{doc_temp_id}/descargar", headers=headers)
    assert r_regen.status_code == 200, r_regen.text
    assert r_regen.headers["content-type"].startswith("application/pdf")
    assert r_regen.content.startswith(b"%PDF-")

    # 404 solo si el documento realmente no existe
    r_404 = client.get("/api/documentos-firmables/00000000-0000-0000-0000-000000000001/descargar", headers=headers)
    assert r_404.status_code == 404
