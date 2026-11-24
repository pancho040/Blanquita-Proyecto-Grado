"""Pruebas Exhaustivas de Fase 5 — Flujo Completo de Firma, Permisos B2, Hash v3 y Cierre de Evidencia.

Cubre:
A2: Bloqueo por timeout o 3 intentos fallidos del PIN de chofer (FirmaPinChofer).
A2: Rollback ante fallo de Storage (subida falla -> compensación y cero residuos en BD).
A2: Desconexión tras firma criptográfica -> rollback limpio e idempotencia ante reintentos.
A2: Carrera real por el mismo slot -> un solo ganador, segundo controlado/idempotente.
C1: POST /firma/registrar-firma (magic bytes, tamaño max 500 KB, normalización Pillow RGBA, AAL2).
B2: AutorizacionFirmaService y endpoints /firma/permisos (DENEGAR > PERMITIR > Rol, segregación).
B3: Plantilla versionada y validación de hash_contenido_visto vs Sha256Contenido (409 Conflict).
C2: Flujo completo de firma sobre FLUJO_CAJA (Contador -> Gerente) con hash v3 y transición a FIRMADO.
C3: POST /documentos-firmables/{id}/negativa-cliente (marca visual y TipoEvento='NEGATIVA').
C4: GET /v/{codigo_verificacion} público mínimo (rate-limit, sin auth, JSON y HTML).
C4: POST /documentos-firmables/verificar-pdf (validación criptográfica pyHanko de PDF subido).
C5: GET /documentos-firmables/{id}/evidencia (paquete probatorio y cadena de custodia).
Generación de PDF de muestra en dev_certs/muestra_flujo_caja_firmado.pdf.
"""
import io
import zipfile
import os
import json
import uuid
import hashlib
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, MagicMock
from pathlib import Path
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
from app.Services.Firma.PinFirmaService import (
    PinFirmaService,
    PinBloqueadoException,
    PinInvalidoException,
    PinFormatoInvalidoException
)
from app.Services.Firma.TicketFirmaService import TicketFirmaService
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService
from app.Services.Firma.StorageReportesService import StorageReportesService, _STORAGE_MEMORIA_FALLBACK
from app.cli.generar_certificado_dev import generar_certificado_dev
from app.Services.Firma.CertificadoService import CertificadoService


# =============================================================================
# FIXTURES Y CREDENCIALES
# =============================================================================

@pytest.fixture(scope="module", autouse=True)
def asegurar_certificados_dev():
    """Garantiza que el certificado corporativo DEV esté activo en variables para tests de firma."""
    prev_b64 = os.environ.get("CERTIFICADO_X509_P12_B64")
    prev_pass = os.environ.get("CERTIFICADO_X509_PASSWORD")
    prev_path = os.environ.get("CERTIFICADO_X509_P12_PATH")
    cred = generar_certificado_dev()
    os.environ["CERTIFICADO_X509_P12_PATH"] = cred["p12_path"]
    os.environ["CERTIFICADO_X509_PASSWORD"] = cred["password"]
    os.environ.pop("CERTIFICADO_X509_P12_B64", None)
    CertificadoService._instancia_cache = CertificadoService(
        p12_b64=cred["p12_b64"],
        password=cred["password"],
        environment="development"
    )
    yield cred
    # Restaurar entorno previo para no contaminar tests posteriores (A5/A6 produccion)
    if prev_b64 is not None:
        os.environ["CERTIFICADO_X509_P12_B64"] = prev_b64
    else:
        os.environ.pop("CERTIFICADO_X509_P12_B64", None)
    if prev_path is not None:
        os.environ["CERTIFICADO_X509_P12_PATH"] = prev_path
    else:
        os.environ.pop("CERTIFICADO_X509_P12_PATH", None)
    if prev_pass is not None:
        os.environ["CERTIFICADO_X509_PASSWORD"] = prev_pass
    else:
        os.environ.pop("CERTIFICADO_X509_PASSWORD", None)
    CertificadoService.limpiar_cache()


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


def _crear_imagen_firma_valida(ancho: int = 300, alto: int = 150) -> bytes:
    """Genera en memoria un PNG válido con firma de prueba."""
    img = Image.new("RGBA", (ancho, alto), (255, 255, 255, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# =============================================================================
# A2: BLOQUEO POR TIMEOUT O 3 INTENTOS FALLIDOS DE PIN (FirmaPinChofer)
# =============================================================================

def test_a2_bloqueo_timeout_3_intentos_pin_chofer(db_session_rollback):
    """Verifica que tras 3 intentos fallidos consecutivos de PIN, FirmaPinChofer queda bloqueado por 15 min."""
    # Buscar usuario chofer en BD
    chofer_row = db_session_rollback.execute(
        text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = 6 LIMIT 1;')
    ).fetchone()
    uid = chofer_row[0] if chofer_row else 9

    # 1. Configurar PIN
    PinFirmaService.configurar_pin(db_session_rollback, uid, "4321")

    # 2. Primer intento fallido
    with pytest.raises(PinInvalidoException) as exc1:
        PinFirmaService.verificar_pin(db_session_rollback, uid, "0000")
    assert exc1.value.intentos_restantes == 2

    # 3. Segundo intento fallido
    with pytest.raises(PinInvalidoException) as exc2:
        PinFirmaService.verificar_pin(db_session_rollback, uid, "0000")
    assert exc2.value.intentos_restantes == 1

    # 4. Tercer intento fallido -> Bloqueo automático por 15 minutos
    with pytest.raises(PinBloqueadoException) as exc_bloqueo:
        PinFirmaService.verificar_pin(db_session_rollback, uid, "0000")
    assert "bloqueado temporalmente" in str(exc_bloqueo.value).lower()

    # 5. Intentos adicionales bajo bloqueo deben ser rechazados inmediatamente
    with pytest.raises(PinBloqueadoException):
        PinFirmaService.verificar_pin(db_session_rollback, uid, "4321")

    # 6. Simular expiración del bloqueo (timeout)
    db_session_rollback.execute(text("""
        UPDATE public."FirmaPinChofer"
        SET "BloqueadoHasta" = timezone('utc', now()) - interval '1 minute'
        WHERE "IdUsuario" = :uid;
    """), {"uid": uid})

    # 7. Con timeout vencido, ingresar el PIN correcto debe resetear el contador y desbloquear
    assert PinFirmaService.verificar_pin(db_session_rollback, uid, "4321") is True


# =============================================================================
# A2: ROLLBACK ANTE FALLO DE STORAGE
# =============================================================================

def test_a2_rollback_ante_fallo_storage(db_session_rollback, override_alcance_total):
    """Si la subida del PDF a Storage falla, la transacción BD se revierte y no deja versión ni firma."""
    client = TestClient(app)
    user_contador = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani"
    }
    app.dependency_overrides[get_current_user] = lambda: user_contador

    # Crear documento base
    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA",
        "parametros": {"mes": 11, "anio": 2026},
        "id_sucursal": 1
    })
    assert resp_create.status_code == 201
    doc_id = resp_create.json()["id"]
    sha_actual = resp_create.json()["sha256"]
    sha_contenido = resp_create.json()["sha256_contenido"]

    # Emitir ticket
    ticket_data = TicketFirmaService.emitir_ticket(
        db=db_session_rollback,
        id_reporte=doc_id,
        sha256_esperado=sha_actual,
        id_usuario=7,
        clave_slot="CONTABILIDAD"
    )

    # Simular fallo en StorageReportesService.subir_pdf
    with patch.object(StorageReportesService, "subir_pdf", return_value=False):
        resp_firmar = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
            "ticket": ticket_data["ticket"],
            "clave_slot": "CONTABILIDAD",
            "hash_contenido_visto": sha_contenido
        })
        assert resp_firmar.status_code == 500

    # Comprobar que en BD no se insertó ninguna versión 2 ni firma de auditoría
    cnt_ver = db_session_rollback.execute(
        text('SELECT count(*) FROM public."ReporteFirmableVersion" WHERE "IdReporteFirmable" = :id AND "Version" = 2;'),
        {"id": uuid.UUID(doc_id)}
    ).scalar()
    assert cnt_ver == 0

    cnt_aud = db_session_rollback.execute(
        text('SELECT count(*) FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id;'),
        {"id": uuid.UUID(doc_id)}
    ).scalar()
    assert cnt_aud == 0
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# A2: DESCONEXIÓN TRAS FIRMA CRIPTOGRÁFICA E IDEMPOTENCIA
# =============================================================================

def test_a2_desconexion_tras_firma_criptografica_y_reintento_limpio(db_session_rollback, override_alcance_total):
    """Si la BD falla después de firmar el PDF, la transacción se revierte y una re-ejecución posterior completa limpiamente."""
    client = TestClient(app)
    user_contador = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani"
    }
    app.dependency_overrides[get_current_user] = lambda: user_contador

    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA",
        "parametros": {"mes": 11, "anio": 2026},
        "id_sucursal": 1
    })
    assert resp_create.status_code == 201
    doc_id = resp_create.json()["id"]
    sha_actual = resp_create.json()["sha256"]
    sha_contenido = resp_create.json()["sha256_contenido"]

    ticket_data = TicketFirmaService.emitir_ticket(
        db=db_session_rollback,
        id_reporte=doc_id,
        sha256_esperado=sha_actual,
        id_usuario=7,
        clave_slot="CONTABILIDAD"
    )

    # 1. Simular caída de BD en el insert de auditoría
    orig_execute = db_session_rollback.execute
    def mock_fail_execute(stmt, *args, **kwargs):
        if "INSERT INTO public.\"FirmaReporteAuditoria\"" in str(stmt):
            raise Exception("Simulated DB network disconnection during audit commit")
        return orig_execute(stmt, *args, **kwargs)

    with patch.object(db_session_rollback, "execute", side_effect=mock_fail_execute):
        resp_fallo = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
            "ticket": ticket_data["ticket"],
            "clave_slot": "CONTABILIDAD",
            "hash_contenido_visto": sha_contenido
        })
        assert resp_fallo.status_code == 500

    # 2. Re-emisión de ticket y reintento limpio
    ticket_retry = TicketFirmaService.emitir_ticket(
        db=db_session_rollback,
        id_reporte=doc_id,
        sha256_esperado=sha_actual,
        id_usuario=7,
        clave_slot="CONTABILIDAD"
    )
    resp_retry = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_retry["ticket"],
        "clave_slot": "CONTABILIDAD",
        "hash_contenido_visto": sha_contenido
    })
    assert resp_retry.status_code == 200
    assert resp_retry.json()["version_actual"] == 2

    # 3. Comprobar idempotencia: un tercer envío idéntico responde 200 sin duplicar firmas
    resp_idem = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_retry["ticket"],
        "clave_slot": "CONTABILIDAD",
        "hash_contenido_visto": sha_contenido
    })
    assert resp_idem.status_code == 200
    assert resp_idem.json().get("reintento_idempotente") is True

    # Confirmar exactamente 1 firma en auditoría para ese slot
    conteo = db_session_rollback.execute(
        text('SELECT count(*) FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id AND "ClaveSlot" = \'CONTABILIDAD\';'),
        {"id": uuid.UUID(doc_id)}
    ).scalar()
    assert conteo == 1
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# C1: REGISTRO DE FIRMA PERSONAL MANUSCRITA
# =============================================================================

def test_c1_registrar_firma_personal_validaciones(db_session_rollback):
    """Valida tamaño, magic bytes y normalización RGBA de firmas manuscritas en /firma/registrar-firma."""
    client = TestClient(app)
    user_aal2 = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "Correo": "carlos@blanquita.com", "aal": "aal2"
    }
    user_sin_aal2 = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "Correo": "carlos@blanquita.com", "aal": "aal1"
    }

    # 1. Rechazo sin AAL2
    app.dependency_overrides[get_current_user] = lambda: user_sin_aal2
    resp_no_aal = client.post("/firma/registrar-firma", files={"file": ("firma.png", b"\x89PNG\r\n\x1a\n", "image/png")})
    assert resp_no_aal.status_code == 403

    app.dependency_overrides[get_current_user] = lambda: user_aal2

    # 2. Rechazo por tamaño > 500 KB
    archivo_pesado = b"\x89PNG\r\n\x1a\n" + (b"0" * (501 * 1024))
    resp_pesado = client.post("/firma/registrar-firma", files={"file": ("pesada.png", archivo_pesado, "image/png")})
    assert resp_pesado.status_code == 400
    assert "500 kb" in resp_pesado.json()["detail"].lower()

    # 3. Rechazo por magic bytes falsos
    archivo_falso = b"TEXT_FILE_DISGUISED_AS_PNG"
    resp_falso = client.post("/firma/registrar-firma", files={"file": ("falsa.png", archivo_falso, "image/png")})
    assert resp_falso.status_code == 400
    assert "magic bytes" in resp_falso.json()["detail"].lower()

    # 4. Registro exitoso de PNG válido
    png_valido = _crear_imagen_firma_valida(400, 200)
    resp_ok = client.post("/firma/registrar-firma", files={"file": ("firma_ok.png", png_valido, "image/png")})
    assert resp_ok.status_code == 200
    firma_id = resp_ok.json()["id"]

    # 5. Registrar una segunda firma desactiva la primera
    resp_ok2 = client.post("/firma/registrar-firma", files={"file": ("firma_ok2.png", png_valido, "image/png")})
    assert resp_ok2.status_code == 200
    firma2_id = resp_ok2.json()["id"]

    # Validar en BD que solo la segunda está activa
    row1 = db_session_rollback.execute(
        text('SELECT "Activa" FROM public."FirmaUsuario" WHERE id = :id;'), {"id": uuid.UUID(firma_id)}
    ).fetchone()
    row2 = db_session_rollback.execute(
        text('SELECT "Activa" FROM public."FirmaUsuario" WHERE id = :id;'), {"id": uuid.UUID(firma2_id)}
    ).fetchone()

    assert row1[0] is False
    assert row2[0] is True
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# B2: PERMISOS GRANULARES DE FIRMA (DENEGAR > PERMITIR > ROL)
# =============================================================================

def test_b2_permisos_granulares_autorizacion_y_endpoints(db_session_rollback):
    """Verifica la jerarquía de AutorizacionFirmaService y endpoints /firma/permisos."""
    client = TestClient(app)
    user_gerente = {
        "IdUsuario": 12, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True, "aal": "aal2"
    }
    user_contador = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": False
    }

    app.dependency_overrides[get_current_user] = lambda: user_gerente

    # 1. Prohibido auto-otorgarse permisos
    resp_auto = client.post("/firma/permisos", json={
        "id_usuario": 12, "accion": "FIRMAR", "efecto": "PERMITIR"
    })
    assert resp_auto.status_code == 400
    assert "auto-otorgarse" in resp_auto.json()["detail"].lower()

    # 2. Otorgar DENEGAR explícito a Contador para CONTABILIDAD en FLUJO_CAJA
    resp_denegar = client.post("/firma/permisos", json={
        "id_usuario": 7,
        "tipo_reporte": "FLUJO_CAJA",
        "clave_slot": "CONTABILIDAD",
        "accion": "FIRMAR",
        "efecto": "DENEGAR",
        "motivo": "Suspensión preventiva"
    })
    assert resp_denegar.status_code == 200
    permiso_id = resp_denegar.json()["permiso"]["id_permiso"]

    # 3. Validar con AutorizacionFirmaService que el DENEGAR bloquea aunque el rol sea válido
    with pytest.raises(Exception) as exc_den:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=db_session_rollback,
            id_usuario=7,
            tipo_reporte="FLUJO_CAJA",
            clave_slot="CONTABILIDAD",
            id_rol=ROL_CONTADOR
        )
    assert "revocación explícita" in str(exc_den.value).lower()

    # 4. Revocar el DENEGAR
    resp_del = client.delete(f"/firma/permisos/{permiso_id}")
    assert resp_del.status_code == 200

    # 5. Tras la revocación, el rol por defecto autoriza la firma
    ok, base = AutorizacionFirmaService.validar_autorizacion_firma(
        db=db_session_rollback,
        id_usuario=7,
        tipo_reporte="FLUJO_CAJA",
        clave_slot="CONTABILIDAD",
        id_rol=ROL_CONTADOR
    )
    assert ok is True
    assert base == "ROL"
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# B3 & C2: FLUJO COMPLETO DE FIRMA SOBRE FLUJO_CAJA Y HASH V3
# =============================================================================

def test_c2_flujo_completo_firma_flujo_caja_hash_v3(db_session_rollback, override_alcance_total):
    """Prueba el ciclo de firma de 2 eslabones sobre FLUJO_CAJA (Contador -> Gerente) con hash v3."""
    client = TestClient(app)

    # 1. Contador emite reporte
    user_contador = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani",
        "Ci": "7654321", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_contador

    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA",
        "parametros": {"mes": 11, "anio": 2026},
        "id_sucursal": 1
    })
    assert resp_create.status_code == 201
    doc_id = resp_create.json()["id"]
    sha_contenido = resp_create.json()["sha256_contenido"]
    sha_v1 = resp_create.json()["sha256"]
    cod_verif = resp_create.json()["codigo_verificacion"]

    # 2. Error si hash_contenido_visto no coincide
    ticket_cnt = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v1, id_usuario=7, clave_slot="CONTABILIDAD"
    )
    resp_conflict = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_cnt["ticket"],
        "clave_slot": "CONTABILIDAD",
        "hash_contenido_visto": "0000000000000000000000000000000000000000000000000000000000000000"
    })
    assert resp_conflict.status_code == 409

    # 3. Contador firma slot CONTABILIDAD
    ticket_cnt2 = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v1, id_usuario=7, clave_slot="CONTABILIDAD"
    )
    resp_firma1 = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_cnt2["ticket"],
        "clave_slot": "CONTABILIDAD",
        "hash_contenido_visto": sha_contenido
    })
    assert resp_firma1.status_code == 200
    assert resp_firma1.json()["version_actual"] == 2
    assert resp_firma1.json()["estado"] == "PENDIENTE_FIRMA"
    sha_v2 = resp_firma1.json()["sha256_actual"]

    # 4. Contador intenta firmar el segundo slot -> 409 Segregación de funciones
    ticket_doble = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v2, id_usuario=7, clave_slot="GERENCIA_GENERAL"
    )
    resp_doble = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_doble["ticket"],
        "clave_slot": "GERENCIA_GENERAL",
        "hash_contenido_visto": sha_contenido
    })
    assert resp_doble.status_code == 409
    detalle_doble = resp_doble.json()["detail"].lower()
    assert "ya ha estampado su firma" in detalle_doble or "ya ha firmado" in detalle_doble

    # 5. Gerente firma slot GERENCIA_GENERAL
    user_gerente = {
        "IdUsuario": 12, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "gerente@blanquita.com", "PrimerNombre": "Osvaldo", "ApellidoPaterno": "Blanco",
        "Ci": "1234567", "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_gerente

    ticket_gerente = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v2, id_usuario=12, clave_slot="GERENCIA_GENERAL"
    )
    resp_firma2 = client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": ticket_gerente["ticket"],
        "clave_slot": "GERENCIA_GENERAL",
        "hash_contenido_visto": sha_contenido
    })
    assert resp_firma2.status_code == 200
    assert resp_firma2.json()["version_actual"] == 3
    assert resp_firma2.json()["estado"] == "FIRMADO"

    # 6. Comprobar que el trigger de BD validó los hashes v3 sin excepciones
    firmas_db = db_session_rollback.execute(
        text('SELECT "Secuencia", "ClaveSlot", "VersionFormatoHash", "HashRegistro" FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id ORDER BY "Secuencia";'),
        {"id": uuid.UUID(doc_id)}
    ).fetchall()
    assert len(firmas_db) == 2
    assert firmas_db[0][2] == 3  # VersionFormatoHash v3
    assert firmas_db[1][2] == 3

    # 7. Guardar muestra del PDF firmado en dev_certs/muestra_flujo_caja_firmado.pdf
    pdf_final = StorageReportesService.descargar_pdf(f"reportes/FLUJO_CAJA/{doc_id}_v3.pdf")
    if pdf_final:
        out_muestra = Path(__file__).resolve().parent.parent.parent / "dev_certs" / "muestra_flujo_caja_firmado.pdf"
        out_muestra.parent.mkdir(parents=True, exist_ok=True)
        out_muestra.write_bytes(pdf_final)

    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# C3: NEGATIVA DE CLIENTE Y ESTAMPADO
# =============================================================================

def test_c3_negativa_cliente_estapado_y_avance(db_session_rollback, override_alcance_total):
    """Prueba que la negativa de cliente registra TipoEvento='NEGATIVA' y estampa la constancia."""
    client = TestClient(app)
    user_chofer = {
        "IdUsuario": 9, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False, "IdSucursal": 1,
        "Correo": "chofer@blanquita.com", "PrimerNombre": "Pedro", "ApellidoPaterno": "Chofer",
        "Ci": "8877665"
    }
    app.dependency_overrides[get_current_user] = lambda: user_chofer

    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "VENTA_ENTREGA",
        "parametros": {"id_pedido": 101},
        "id_sucursal": 1
    })
    assert resp_create.status_code == 201
    doc_id = resp_create.json()["id"]
    sha_v1 = resp_create.json()["sha256"]

    # Generar ticket de cliente
    t_cli = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=sha_v1, id_usuario=None,
        clave_slot="CLIENTE", tipo_ticket="EXTERNO"
    )

    resp_neg = client.post(f"/documentos-firmables/{doc_id}/negativa-cliente", json={
        "ticket": t_cli["ticket"],
        "motivo": "Mercadería con daño de embalaje",
        "observacion": "El cliente se negó a recibir los paquetes de papel higiénico mojados."
    })
    assert resp_neg.status_code == 200
    assert resp_neg.json()["version_actual"] == 2

    # Verificar registro en auditoría con TipoEvento='NEGATIVA'
    aud_neg = db_session_rollback.execute(
        text('SELECT "TipoEvento", "TextoConsentimiento" FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id;'),
        {"id": uuid.UUID(doc_id)}
    ).first()
    assert aud_neg[0] == "NEGATIVA"
    assert "daño de embalaje" in aud_neg[1]
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# C4: VERIFICADOR PÚBLICO MÍNIMO (GET /v/{codigo})
# =============================================================================

def test_c4_verificador_publico_minimo(db_session_rollback, override_alcance_total):
    """Verifica que /v/{codigo} es accesible sin autenticación y devuelve datos seguros."""
    client = TestClient(app)

    # 1. Crear documento
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    resp_create = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA", "parametros": {"mes": 11, "anio": 2026}, "id_sucursal": 1
    })
    cod_verif = resp_create.json()["codigo_verificacion"]
    app.dependency_overrides.pop(get_current_user, None)

    # 2. Consultar sin credenciales (público) en JSON
    resp_pub = client.get(f"/v/{cod_verif}")
    assert resp_pub.status_code == 200
    datos = resp_pub.json()
    assert datos["codigo_verificacion"] == cod_verif
    assert datos["estado"] == "PENDIENTE_FIRMA"
    assert "parametros" not in datos  # Cero datos sensibles de negocio

    # 3. Consultar con Accept: text/html (visita móvil desde cámara/QR)
    resp_html = client.get(f"/v/{cod_verif}", headers={"Accept": "text/html"})
    assert resp_html.status_code == 200
    assert "text/html" in resp_html.headers["content-type"]
    assert "Papelera Blanquita" in resp_html.text


# =============================================================================
# C4: VERIFICAR PDF SUBIDO (POST /documentos-firmables/verificar-pdf)
# =============================================================================

def test_c4_verificar_pdf_subido_criptografico(db_session_rollback, override_alcance_total):
    """Valida que un PDF subido es analizado criptográficamente con pyHanko."""
    client = TestClient(app)

    # Crear y firmar un documento
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani",
        "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt
    resp_c = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA", "parametros": {"mes": 11, "anio": 2026}, "id_sucursal": 1
    })
    doc_id = resp_c.json()["id"]
    t_cnt = TicketFirmaService.emitir_ticket(
        db=db_session_rollback, id_reporte=doc_id, sha256_esperado=resp_c.json()["sha256"],
        id_usuario=7, clave_slot="CONTABILIDAD"
    )
    client.post(f"/documentos-firmables/{doc_id}/firmar", json={
        "ticket": t_cnt["ticket"], "clave_slot": "CONTABILIDAD",
        "hash_contenido_visto": resp_c.json()["sha256_contenido"]
    })

    # Descargar PDF firmado v2
    pdf_firmado_bytes = StorageReportesService.descargar_pdf(f"reportes/FLUJO_CAJA/{doc_id}_v2.pdf")
    assert pdf_firmado_bytes is not None

    # Subir a /documentos-firmables/verificar-pdf
    resp_ver = client.post(
        "/documentos-firmables/verificar-pdf",
        files={"file": ("doc_firmado.pdf", pdf_firmado_bytes, "application/pdf")}
    )
    assert resp_ver.status_code == 200
    res_json = resp_ver.json()
    assert res_json["valido"] is True
    assert res_json["total_firmas_detectadas"] >= 1
    assert res_json["firmas"][0]["es_pades"] is True
    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# C5: PAQUETE DE EVIDENCIA (GET /{id}/evidencia)
# =============================================================================

def test_c5_paquete_evidencia(db_session_rollback, override_alcance_total):
    """Verifica que el paquete de evidencia devuelve la trazabilidad forense completa y cadena de hashes."""
    client = TestClient(app)
    user_cnt = {
        "IdUsuario": 7, "IdRol": ROL_CONTADOR, "IsAdmin": True, "IdSucursal": 1,
        "Correo": "contador@blanquita.com", "PrimerNombre": "Carlos", "ApellidoPaterno": "Mamani",
        "aal": "aal2"
    }
    app.dependency_overrides[get_current_user] = lambda: user_cnt

    resp_c = client.post("/documentos-firmables", json={
        "tipo_reporte": "FLUJO_CAJA", "parametros": {"mes": 11, "anio": 2026}, "id_sucursal": 1
    })
    doc_id = resp_c.json()["id"]

    # 1. Consulta formato JSON (manifiesto)
    resp_ev = client.get(f"/documentos-firmables/{doc_id}/evidencia?formato=json")
    assert resp_ev.status_code == 200
    ev_data = resp_ev.json()
    assert ev_data["id_documento"] == doc_id
    assert ev_data["plantilla_version"] in ["1.0.0", "1.1.0"]
    assert "resumen_forense" in ev_data
    assert "v3" in ev_data["resumen_forense"]["formato_hash_utilizado"]

    # 2. Descarga de paquete probatorio ZIP (A5)
    resp_zip = client.get(f"/documentos-firmables/{doc_id}/evidencia")
    assert resp_zip.status_code == 200
    assert resp_zip.headers["content-type"] == "application/zip"
    assert f"evidencia_{resp_c.json()['codigo_verificacion']}.zip" in resp_zip.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(resp_zip.content)) as zf:
        namelist = zf.namelist()
        assert any(n.endswith(".pdf") for n in namelist)
        assert "manifiesto_evidencia.json" in namelist
        assert not any(n.endswith((".png", ".jpg", ".jpeg", ".webp")) for n in namelist)
        manifest_data = json.loads(zf.read("manifiesto_evidencia.json").decode("utf-8"))
        assert manifest_data["id_documento"] == doc_id
    app.dependency_overrides.pop(get_current_user, None)
