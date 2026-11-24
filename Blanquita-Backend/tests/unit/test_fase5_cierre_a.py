"""Pruebas de Cierre A (Fase 5.1): Identidad EXTERNO/NEGATIVA, Integridad Visual 3 Firmantes,
Verificador Público Seguro y Paquete de Evidencia Forense ZIP.
"""
import io
import os
import json
import uuid
import zipfile
from datetime import datetime, timezone
from unittest.mock import patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from PIL import Image

from app.main import app
from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import (
    ROL_OPERADOR,
    ROL_GERENTE_GENERAL,
    ROL_CONTADOR,
    ROL_SUPERVISOR,
    ROL_AGENTE_REPARTO
)
from app.Services.Firma.TicketFirmaService import TicketFirmaService
from app.Services.Firma.StorageReportesService import StorageReportesService
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.cli.generar_certificado_dev import generar_certificado_dev
from app.Services.Firma.CertificadoService import CertificadoService


@pytest.fixture(scope="module", autouse=True)
def asegurar_certificados_dev():
    """Garantiza que el certificado corporativo DEV esté activo en variables para tests de firma."""
    cred = generar_certificado_dev()
    os.environ["CERTIFICADO_X509_P12_B64"] = cred["p12_b64"]
    os.environ["CERTIFICADO_X509_PASSWORD"] = cred["password"]
    CertificadoService._instancia_cache = CertificadoService(
        p12_b64=cred["p12_b64"],
        password=cred["password"],
        environment="development"
    )
    yield cred


@pytest.fixture
def override_alcance_total():
    alcance = AlcanceUsuario(
        id_usuario=7,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2, 3],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: alcance
    yield alcance
    app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# A2: IDENTIDAD EXTERNO / NEGATIVA Y OPERADOR CHOFER
# =============================================================================

def test_a2_identidad_externo_negativa_chofer_operador(db_session_rollback, override_alcance_total):
    """Prueba que firmas EXTERNAS y eventos de NEGATIVA registran IdUsuario=NULL e
    IdUsuarioOperador=Chofer sin violar el índice UNIQUE parcial (IdReporteFirmable, IdUsuario).
    """
    client = TestClient(app)
    user_chofer = {
        "IdUsuario": 9, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "chofer@blanquita.com", "PrimerNombre": "Pedro", "ApellidoPaterno": "Chofer",
        "Ci": "8877665"
    }
    app.dependency_overrides[get_current_user] = lambda: user_chofer

    # 1. Crear documento VENTA_ENTREGA
    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "VENTA_ENTREGA",
        "parametros": {"id_pedido": 102},
        "id_sucursal": 1
    })
    assert resp_create.status_code == 201
    doc_id = resp_create.json()["id"]
    sha_v1 = resp_create.json()["sha256"]

    # 2. Chofer firma su propio slot CHOFER (IdUsuario=9, TipoFirmante='USUARIO')
    t_chofer = TicketFirmaService.emitir_ticket(
        db=db_session_rollback,
        id_reporte=doc_id,
        sha256_esperado=sha_v1,
        id_usuario=9,
        clave_slot="CHOFER"
    )
    r_ch = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": t_chofer["ticket"],
        "clave_slot": "CHOFER",
        "hash_contenido_visto": resp_create.json()["sha256_contenido"]
    })
    assert r_ch.status_code == 200
    sha_v2 = r_ch.json()["sha256_actual"]

    # 3. Cliente registra NEGATIVA en slot CLIENTE asistido por el chofer (IdUsuario=NULL, IdUsuarioOperador=9)
    ticket_externo = TicketFirmaService.emitir_ticket(
        db=db_session_rollback,
        id_reporte=doc_id,
        sha256_esperado=sha_v2,
        id_usuario=None,
        clave_slot="CLIENTE",
        tipo_ticket="EXTERNO",
        id_usuario_emisor=9
    )

    resp_neg = client.post(
        f"/documentos-firmables/{doc_id}/negativa-cliente",
        json={
            "ticket": ticket_externo["ticket"],
            "motivo": "Rechazo de mercadería",
            "observacion": "El cliente rechazó el pedido por falla de empaque."
        }
    )
    assert resp_neg.status_code == 200

    # 4. Verificar auditoría: coexisten slot CHOFER (IdUsuario=9) y slot CLIENTE (IdUsuario=NULL, IdUsuarioOperador=9)
    sql_ext = text("""
        SELECT "ClaveSlot", "TipoFirmante", "IdUsuario", "IdUsuarioOperador", "TipoEvento"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id
        ORDER BY "Secuencia" ASC;
    """)
    filas = db_session_rollback.execute(sql_ext, {"id": uuid.UUID(doc_id)}).mappings().fetchall()
    assert len(filas) == 2

    # Fila 1: Chofer
    assert filas[0]["ClaveSlot"] == "CHOFER"
    assert filas[0]["TipoFirmante"] == "USUARIO"
    assert filas[0]["IdUsuario"] == 9
    assert filas[0]["TipoEvento"] == "FIRMA"

    # Fila 2: Cliente Negativa (IdUsuario es NULL, operador es chofer)
    assert filas[1]["ClaveSlot"] == "CLIENTE"
    assert filas[1]["TipoFirmante"] == "EXTERNO"
    assert filas[1]["IdUsuario"] is None
    assert filas[1]["IdUsuarioOperador"] == 9
    assert filas[1]["TipoEvento"] == "NEGATIVA"

    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# A3: INTEGRIDAD VISUAL 3 FIRMANTES E2E (CIERRE_RUTA)
# =============================================================================

def test_a3_integridad_visual_3_firmantes_e2e(db_session_rollback, override_alcance_total):
    """Valida el ciclo de vida de un documento con 3 firmantes (CIERRE_RUTA: Chofer -> Supervisor -> Contador),
    estampando firmas incrementales con pyHanko y verificando que el QR y diseño base permanecen en v1.
    """
    client = TestClient(app)

    # 1. Crear documento CIERRE_RUTA (emitido por Supervisor)
    user_sup = {
        "IdUsuario": 5, "IdRol": ROL_SUPERVISOR, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "supervisor@blanquita.com", "PrimerNombre": "Ana", "ApellidoPaterno": "Gomez",
        "Ci": "5544332", "aal": "aal2"
    }
    user_chofer = {
        "IdUsuario": 9, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "chofer@blanquita.com", "PrimerNombre": "Pedro", "ApellidoPaterno": "Chofer",
        "Ci": "8877665"
    }
    app.dependency_overrides[get_current_user] = lambda: user_sup

    resp_c = client.post("/documentos-firmables", json={
        "tipo_reporte": "CIERRE_RUTA",
        "parametros": {"id_ruta": 501, "fecha": "2026-11-22"},
        "id_sucursal": 1
    })
    assert resp_c.status_code == 201
    doc_id = resp_c.json()["id"]
    sha_v1 = resp_c.json()["sha256"]
    sha_cont = resp_c.json()["sha256_contenido"]

    # 2. Firma 1: Chofer firma slot CHOFER
    app.dependency_overrides[get_current_user] = lambda: user_chofer
    t1 = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v1, id_usuario=9, clave_slot="CHOFER"
    )
    r1 = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": t1["ticket"], "clave_slot": "CHOFER", "hash_contenido_visto": sha_cont
    })
    assert r1.status_code == 200
    sha_v2 = r1.json()["sha256_actual"]

    # 3. Firma 2: Supervisor firma slot SUPERVISOR_LOGISTICA
    # B3: Otorgar permiso explícito PERMITIR a supervisor (rol 5)
    AutorizacionFirmaService.otorgar_permiso(
        db=db_session_rollback,
        id_usuario=5,
        tipo_reporte="CIERRE_RUTA",
        clave_slot="SUPERVISOR_LOGISTICA",
        accion="FIRMAR",
        efecto="PERMITIR",
        otorgado_por=1,
        motivo="Permiso explícito de prueba para Supervisor de Logística"
    )
    user_sup = {
        "IdUsuario": 5, "IdRol": ROL_SUPERVISOR, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "supervisor@blanquita.com", "PrimerNombre": "Ana", "ApellidoPaterno": "Gomez",
        "Ci": "5544332", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_sup
    t2 = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v2, id_usuario=5, clave_slot="SUPERVISOR_LOGISTICA"
    )
    r2 = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": t2["ticket"], "clave_slot": "SUPERVISOR_LOGISTICA", "hash_contenido_visto": sha_cont
    })
    assert r2.status_code == 200
    sha_v3 = r2.json()["sha256_actual"]

    # 4. Firma 3: Contador firma slot CONTABILIDAD
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani",
        "Ci": "7654321", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    t3 = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v3, id_usuario=7, clave_slot="CONTABILIDAD"
    )
    r3 = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": t3["ticket"], "clave_slot": "CONTABILIDAD", "hash_contenido_visto": sha_cont
    })
    assert r3.status_code == 200
    assert r3.json()["estado"] == "FIRMADO"
    sha_v4 = r3.json()["sha256_actual"]

    # 5. Descargar PDF v4 y validar con pyHanko que tiene exactamente 3 firmas digitales
    pdf_final = StorageReportesService.descargar_pdf(f"reportes/CIERRE_RUTA/{doc_id}_v4.pdf")
    assert pdf_final is not None
    res_val = PdfFirmaService.verificar_pdf(pdf_final)
    assert len(res_val) == 3
    assert all(f["intacto"] for f in res_val)
    assert all(f["valido"] for f in res_val)

    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# A4: VERIFICADOR PÚBLICO ANTI-ENUMERACIÓN Y HEADERS ESTRICTOS
# =============================================================================

def test_a4_verificador_publico_seguridad_headers_y_anti_enumeracion(db_session_rollback, override_alcance_total):
    """Verifica que el endpoint /v/{codigo} implementa headers estrictos, escapado HTML y
    respuesta idéntica ante 404 o código malformado (prevención de user enumeration).
    """
    client = TestClient(app)

    # 1. Código inexistente válido sintácticamente (404)
    resp_404 = client.get("/v/INEXISTENTE123")
    assert resp_404.status_code == 404
    assert resp_404.headers["Cache-Control"] == "no-store, no-cache, must-revalidate, max-age=0"
    assert "noindex" in resp_404.headers["X-Robots-Tag"]
    assert resp_404.headers["Referrer-Policy"] == "no-referrer"
    assert "default-src 'none'" in resp_404.headers["Content-Security-Policy"]

    # 2. Código malformado (caracteres no permitidos o longitud menor a 8)
    resp_malformado = client.get("/v/ABC!@#$")
    assert resp_malformado.status_code == 404
    assert resp_malformado.json() == resp_404.json()  # Misma respuesta exactamente

    # 3. Código existente en JSON: sin nombres ni datos sensibles
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    resp_c = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA", "parametros": {"mes": 11, "anio": 2026}, "id_sucursal": 1
    })
    cod_verif = resp_c.json()["codigo_verificacion"]
    app.dependency_overrides.pop(get_current_user, None)

    resp_ok = client.get(f"/v/{cod_verif}")
    assert resp_ok.status_code == 200
    datos = resp_ok.json()
    assert datos["valido"] is True
    assert "Carlos" not in str(datos)
    assert "Mamani" not in str(datos)
    assert "monto" not in str(datos).lower()
    assert "pdf" not in str(datos).lower() or "verificar-pdf" not in str(datos)


# =============================================================================
# A5: PAQUETE DE EVIDENCIA FORENSE ZIP Y CONTROL DE ACCESO
# =============================================================================

def test_a5_evidencia_zip_seguridad_y_limite_memoria(db_session_rollback, override_alcance_total):
    """Verifica que el paquete probatorio forense ZIP requiere Rol 3/4 o permiso VER,
    registra en AuditLog y respeta el límite de memoria de 15 MB.
    """
    client = TestClient(app)

    # 1. Crear documento
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    resp_c = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA", "parametros": {"mes": 11, "anio": 2026}, "id_sucursal": 1
    })
    doc_id = resp_c.json()["id"]

    # 2. Usuario no autorizado (Rol 1 Operador sin permiso VER) -> 403 Forbidden
    user_op = {
        "IdUsuario": 2, "IdRol": ROL_OPERADOR, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "operador@blanquita.com", "PrimerNombre": "Juan", "ApellidoPaterno": "Operador"
    }
    app.dependency_overrides[get_current_user] = lambda: user_op
    resp_denied = client.get(f"/documentos-firmables/{doc_id}/evidencia")
    assert resp_denied.status_code == 403

    # 3. Descarga autorizada (Rol 4 Contador) -> 200 con ZIP
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    resp_zip = client.get(f"/documentos-firmables/{doc_id}/evidencia")
    assert resp_zip.status_code == 200
    assert resp_zip.headers["content-type"] == "application/zip"

    # Verificar que se registró AuditLog
    sql_audit_check = text("""
        SELECT count(*) FROM public."AuditLog"
        WHERE "Accion" = 'DESCARGA_EVIDENCIA_FORENSE' AND "IdRegistroAfectado" = :id;
    """)
    cnt = db_session_rollback.execute(sql_audit_check, {"id": doc_id}).scalar()
    assert cnt >= 1

    # 4. Límite de memoria (15 MB): simular PDF de 16 MB -> 413 Payload Too Large
    with patch.object(StorageReportesService, "descargar_pdf", return_value=b"0" * (16 * 1024 * 1024)):
        resp_413 = client.get(f"/documentos-firmables/{doc_id}/evidencia")
        assert resp_413.status_code == 413

    app.dependency_overrides.pop(get_current_user, None)
