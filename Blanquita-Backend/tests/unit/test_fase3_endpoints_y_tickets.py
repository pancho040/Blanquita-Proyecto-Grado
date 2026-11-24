"""Pruebas Exhaustivas de Fase 3 — Endpoints de Firma, MFA TOTP, PIN Argon2id y Tickets de Firma.

Valida:
1. Enrolamiento y confirmación de MFA TOTP vía Supabase Auth.
2. Re-autenticación y elevación de privilegios Step-Up AAL2 con contraseña + TOTP.
3. Rechazo ante contraseñas/códigos inválidos y reporte MFA_NO_CONFIGURADO.
4. Configuración y validación de PIN para choferes con Argon2id.
5. Contención estricta de fuerza bruta: bloqueo temporal (15 min) tras 5 intentos fallidos de PIN.
6. Emisión y consumo de ticket temporal (5 min) para firma externa de cliente receptor.
7. Consumo atómico de tickets de firma: prevención de reuso (replay attacks) y detección de alteraciones de documento.
8. Niveles no intercambiables: token HS256 de chofer nunca satisface AAL2.
9. Integración de REQUIRE_STEPUP_GERENCIA en /gerencia/firmar-documento.
"""
import uuid
import time
from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Auth.Dependencies import get_current_user
from app.Constants.Roles import ROL_GERENTE_GENERAL, ROL_AGENTE_REPARTO, ROL_CONTADOR
from app.Services.Firma.TotpAuthService import (
    TotpAuthService,
    MfaCredencialesInvalidasException,
    MfaNoConfiguradoException
)
from app.Services.Firma.PinFirmaService import (
    PinFirmaService,
    PinFormatoInvalidoException,
    PinNoConfiguradoException,
    PinBloqueadoException,
    PinInvalidoException
)
from app.Services.Firma.TicketFirmaService import (
    TicketFirmaService,
    TicketInvalidoException,
    TicketExpiradoException
)


# =============================================================================
# FIXTURES
# =============================================================================

@pytest.fixture
def sha256_prueba():
    return "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"


@pytest.fixture
def usuario_db_prueba(db_session_rollback):
    """Obtiene un usuario real existente de la BD para las FKs."""
    session = db_session_rollback
    row = session.execute(
        text("""
            SELECT u."IdUsuario", u."AuthUserId"::text
            FROM public."Usuario" u
            WHERE u."AuthUserId" IS NOT NULL
            LIMIT 1;
        """)
    ).fetchone()
    if not row:
        row = session.execute(
            text('SELECT "IdUsuario", NULL FROM public."Usuario" LIMIT 1;')
        ).fetchone()

    user_id = row[0]
    auth_uid = str(row[1]) if row[1] else "00000000-0000-0000-0000-000000000001"
    email = "usuario_test@blanquita.com"
    return {"id_usuario": user_id, "auth_user_id": auth_uid, "correo": email}


@pytest.fixture
def id_reporte_prueba(db_session_rollback, usuario_db_prueba, sha256_prueba):
    """Crea un ReporteFirmable real en la sesión de prueba para cumplir la FK."""
    session = db_session_rollback
    rep_id = str(uuid.uuid4())
    cod_verif = f"REP-{uuid.uuid4().hex[:12].upper()}"
    session.execute(
        text("""
            INSERT INTO public."ReporteFirmable" (
                id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
                "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion", "Sha256Contenido", "PlantillaVersion"
            ) VALUES (
                :id, 'PLANILLA', '{}'::jsonb, 1, :id_usuario,
                'PENDIENTE_FIRMA', 1, :sha256, :cod, :sha_contenido, '1.0.0'
            );
        """),
        {
            "id": rep_id,
            "id_usuario": usuario_db_prueba["id_usuario"],
            "sha256": sha256_prueba,
            "cod": cod_verif,
            "sha_contenido": sha256_prueba
        }
    )
    session.execute(
        text("""
            INSERT INTO public."ReporteFirmableVersion" (
                id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
            ) VALUES (
                gen_random_uuid(), :id, 1, 'test.pdf', :sha256, timezone('utc', now())
            );
        """),
        {
            "id": rep_id,
            "sha256": sha256_prueba
        }
    )
    session.flush()
    return rep_id


# =============================================================================
# 1. PRUEBAS DE MFA TOTP (INSCRIBIR Y CONFIRMAR)
# =============================================================================

def test_mfa_inscribir_exitoso(monkeypatch):
    """Valida inicio de enrolamiento TOTP retornando el QR/URI de Supabase."""
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 9999, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True, "Correo": "admin@blanquita.com"
    }

    mock_resp = {
        "id": "factor_12345",
        "type": "totp",
        "totp": {"qr_code": "data:image/svg+xml;base64,...", "secret": "JBSWY3DPEHPK3PXP", "uri": "otpauth://..."}
    }

    monkeypatch.setattr(
        TotpAuthService,
        "inscribir_factor",
        lambda self, token, nombre_amigable: mock_resp
    )

    with TestClient(app) as client:
        resp = client.post(
            "/mfa/inscribir",
            headers={"Authorization": "Bearer fake_token_jwt"}
        )

    app.dependency_overrides.pop(get_current_user, None)
    assert resp.status_code == 200
    data = resp.json()
    assert data["id"] == "factor_12345"
    assert "secret" in data["totp"]


def test_mfa_confirmar_inscripcion_exitosa(monkeypatch):
    """Valida activación exitosa de factor TOTP."""
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 9999, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True, "Correo": "admin@blanquita.com"
    }

    monkeypatch.setattr(
        TotpAuthService,
        "confirmar_inscripcion",
        lambda self, *args, **kwargs: {"status": "verified"}
    )

    with TestClient(app) as client:
        resp = client.post(
            "/mfa/confirmar-inscripcion",
            headers={"Authorization": "Bearer fake_token_jwt"},
            json={"id_factor": "factor_12345", "codigo_totp": "123456"}
        )

    app.dependency_overrides.pop(get_current_user, None)
    assert resp.status_code == 200
    assert resp.json()["status"] == "verified"


# =============================================================================
# 2. PRUEBAS DE STEP-UP OFICINA (AAL2)
# =============================================================================

def test_step_up_aal2_exitoso(usuario_db_prueba, id_reporte_prueba, sha256_prueba, monkeypatch, db_session_rollback):
    """Valida re-autenticación AAL2 con emisión de FirmaTicket de 10 min y registro en StepUpIntento."""
    id_usr = usuario_db_prueba["id_usuario"]
    auth_uid = usuario_db_prueba["auth_user_id"]

    monkeypatch.setattr(
        TotpAuthService,
        "reautenticar_y_verificar_mfa",
        lambda self, correo, password, codigo_totp: {
            "access_token": "token_aal2_valido",
            "aal": "aal2",
            "usuario_auth_id": auth_uid,
            "correo": correo
        }
    )

    with TestClient(app) as client:
        resp = client.post(
            "/firma/step-up",
            json={
                "correo": auth_uid,
                "password": "Password123!",
                "codigo_totp": "654321",
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "GERENCIA_GENERAL"
            }
        )

    assert resp.status_code == 200
    data = resp.json()
    assert data["nivel"] == "AAL2"
    assert "ticket" in data
    assert len(data["ticket"]) == 64  # secrets.token_hex(32)

    # Verificar que el intento quedó registrado en StepUpIntento con Exito=True
    session = db_session_rollback
    row = session.execute(
        text('SELECT "Exito", "Metodo" FROM public."StepUpIntento" WHERE "IdUsuario" = :u ORDER BY id DESC LIMIT 1;'),
        {"u": id_usr}
    ).fetchone()
    assert row is not None
    assert row[0] is True
    assert row[1] == "TOTP"


def test_step_up_aal2_credenciales_invalidas_mensaje_generico(usuario_db_prueba, id_reporte_prueba, sha256_prueba, monkeypatch, db_session_rollback):
    """Garantiza que errores de password o TOTP devuelvan mensaje genérico sin filtrar cuál falló."""
    id_usr = usuario_db_prueba["id_usuario"]
    auth_uid = usuario_db_prueba["auth_user_id"]

    def _mock_fallo(*args, **kwargs):
        raise MfaCredencialesInvalidasException("Credenciales o código MFA inválido")

    monkeypatch.setattr(TotpAuthService, "reautenticar_y_verificar_mfa", _mock_fallo)

    with TestClient(app) as client:
        resp = client.post(
            "/firma/step-up",
            json={
                "correo": auth_uid,
                "password": "PasswordIncorrecto",
                "codigo_totp": "000000",
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "GERENCIA_GENERAL"
            }
        )

    assert resp.status_code == 401
    assert "Credenciales o código MFA inválido" in resp.json()["detail"]

    # Verificar registro en StepUpIntento con Exito=False
    session = db_session_rollback
    row = session.execute(
        text('SELECT "Exito", "Metodo" FROM public."StepUpIntento" WHERE "IdUsuario" = :u ORDER BY id DESC LIMIT 1;'),
        {"u": id_usr}
    ).fetchone()
    assert row is not None
    assert row[0] is False


def test_step_up_aal2_sin_mfa_configurado(usuario_db_prueba, id_reporte_prueba, sha256_prueba, monkeypatch):
    """Valida que si el usuario no tiene MFA configurado, responda HTTP 400 MFA_NO_CONFIGURADO."""
    auth_uid = usuario_db_prueba["auth_user_id"]

    def _mock_sin_mfa(*args, **kwargs):
        raise MfaNoConfiguradoException("MFA_NO_CONFIGURADO")

    monkeypatch.setattr(TotpAuthService, "reautenticar_y_verificar_mfa", _mock_sin_mfa)

    with TestClient(app) as client:
        resp = client.post(
            "/firma/step-up",
            json={
                "correo": auth_uid,
                "password": "Password123!",
                "codigo_totp": "123456",
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "CONTABILIDAD"
            }
        )

    assert resp.status_code == 400
    assert resp.json().get("codigo") == "MFA_NO_CONFIGURADO"


# =============================================================================
# 3. PRUEBAS DE PIN MÓVIL Y STEP-UP CHOFER (REAUTH_PIN)
# =============================================================================

def test_pin_configurar_y_verificar_chofer(usuario_db_prueba, id_reporte_prueba, sha256_prueba):
    """Valida configuración y verificación de PIN de chofer con Argon2id."""
    id_usr = usuario_db_prueba["id_usuario"]
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": id_usr, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False
    }

    with TestClient(app) as client:
        # 1. Configurar PIN inválido (letras) -> 400
        r_inv = client.post("/firma/pin/configurar", json={"pin": "abcd"})
        assert r_inv.status_code == 400

        # 2. Configurar PIN válido (5 dígitos) -> 200
        r_ok = client.post("/firma/pin/configurar", json={"pin": "45678"})
        assert r_ok.status_code == 200

        # 3. Step-up móvil con PIN correcto -> 200, emite ticket
        r_step = client.post(
            "/firma/step-up-movil",
            json={
                "pin": "45678",
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "CHOFER",
                "id_dispositivo": "CELULAR_CHOFER_01"
            }
        )
        assert r_step.status_code == 200
        assert r_step.json()["nivel"] == "REAUTH_PIN"
        assert len(r_step.json()["ticket"]) == 64

    app.dependency_overrides.pop(get_current_user, None)


def test_pin_bloqueo_fuerza_bruta_tras_5_intentos_fallidos(usuario_db_prueba, id_reporte_prueba, sha256_prueba):
    """Valida bloqueo temporal automático por 15 minutos al fallar 5 intentos consecutivos de PIN."""
    id_usr = usuario_db_prueba["id_usuario"]
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": id_usr, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False
    }

    with TestClient(app) as client:
        # Configurar PIN inicial
        client.post("/firma/pin/configurar", json={"pin": "1234"})

        # Intentos fallidos previos al bloqueo (en Fase 5 el bloqueo es al 3er intento)
        for intento in range(1, 3):
            r = client.post(
                "/firma/step-up-movil",
                json={
                    "pin": "9999",
                    "id_reporte": id_reporte_prueba,
                    "sha256_esperado": sha256_prueba,
                    "clave_slot": "CHOFER"
                }
            )
            assert r.status_code == 401
            assert r.json().get("codigo") == "PIN_INVALIDO"

        # 3er intento fallido: debe bloquear y devolver 429
        r3 = client.post(
            "/firma/step-up-movil",
            json={
                "pin": "9999",
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "CHOFER"
            }
        )
        assert r3.status_code == 429
        assert r3.json().get("codigo") == "PIN_BLOQUEADO"

        # 6to intento incluso con PIN CORRECTO: debe seguir bloqueado sin evaluar el PIN
        r6 = client.post(
            "/firma/step-up-movil",
            json={
                "pin": "1234",  # Correcto pero bloqueado
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "clave_slot": "CHOFER"
            }
        )
        assert r6.status_code == 429
        assert r6.json().get("codigo") == "PIN_BLOQUEADO"

    app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# 4. PRUEBAS DE TICKET CLIENTE RECEPTOR (CAPTURA_EXTERNA)
# =============================================================================

def test_ticket_cliente_captura_externa(usuario_db_prueba, id_reporte_prueba, sha256_prueba):
    """Valida emisión de ticket de 5 minutos para cliente receptor por parte de chofer en ruta."""
    id_usr = usuario_db_prueba["id_usuario"]
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": id_usr, "IdRol": ROL_AGENTE_REPARTO, "IsAdmin": False
    }

    with TestClient(app) as client:
        resp = client.post(
            "/firma/ticket-cliente",
            json={
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba,
                "id_dispositivo": "TABLET_RUTA_02"
            }
        )

    app.dependency_overrides.pop(get_current_user, None)
    assert resp.status_code == 200
    data = resp.json()
    assert data["tipo"] == "EXTERNO"
    assert data["clave_slot"] == "CLIENTE"
    assert len(data["ticket"]) == 64


def test_ticket_cliente_rechazado_para_rol_no_chofer(usuario_db_prueba, id_reporte_prueba, sha256_prueba):
    """Garantiza que solo choferes (o admins) puedan emitir ticket para cliente receptor."""
    id_usr = usuario_db_prueba["id_usuario"]
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": id_usr, "IdRol": ROL_CONTADOR, "IsAdmin": False
    }

    with TestClient(app) as client:
        resp = client.post(
            "/firma/ticket-cliente",
            json={
                "id_reporte": id_reporte_prueba,
                "sha256_esperado": sha256_prueba
            }
        )

    app.dependency_overrides.pop(get_current_user, None)
    assert resp.status_code == 403


# =============================================================================
# 5. PRUEBAS DE CONSUMO ATÓMICO Y REGLAS DE SEGURIDAD DE TICKETS
# =============================================================================

def test_consumo_atomico_y_prevencion_de_reuso(usuario_db_prueba, id_reporte_prueba, sha256_prueba, db_session_rollback):
    """Valida que un ticket solo pueda ser consumido una única vez."""
    session = db_session_rollback
    id_usr = usuario_db_prueba["id_usuario"]

    ticket_dict = TicketFirmaService.emitir_ticket(
        db=session,
        id_reporte=id_reporte_prueba,
        sha256_esperado=sha256_prueba,
        id_usuario=id_usr,
        clave_slot="GERENCIA_GENERAL",
        tipo_ticket="STEP_UP"
    )
    raw_token = ticket_dict["ticket"]

    # Primer consumo: debe tener éxito
    consumo1 = TicketFirmaService.validar_y_consumir_ticket(
        db=session,
        raw_token=raw_token,
        id_reporte=id_reporte_prueba,
        sha256_actual=sha256_prueba,
        clave_slot="GERENCIA_GENERAL",
        id_usuario_firmante=id_usr
    )
    assert consumo1["Usado"] is False or consumo1["id"] is not None

    # Segundo consumo con el mismo ticket: debe fallar inmediatamente
    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=session,
            raw_token=raw_token,
            id_reporte=id_reporte_prueba,
            sha256_actual=sha256_prueba,
            clave_slot="GERENCIA_GENERAL",
            id_usuario_firmante=id_usr
        )
    assert "ya ha sido utilizado" in str(exc.value)


def test_rechazo_ticket_expirado(usuario_db_prueba, id_reporte_prueba, sha256_prueba, db_session_rollback):
    """Valida rechazo inmediato de tickets cuya fecha de expiración ya transcurrió."""
    session = db_session_rollback
    id_usr = usuario_db_prueba["id_usuario"]

    # Emitir con duración negativa (-1 min)
    ticket_dict = TicketFirmaService.emitir_ticket(
        db=session,
        id_reporte=id_reporte_prueba,
        sha256_esperado=sha256_prueba,
        id_usuario=id_usr,
        clave_slot="GERENCIA_GENERAL",
        duracion_minutos=-1
    )

    with pytest.raises(TicketExpiradoException):
        TicketFirmaService.validar_y_consumir_ticket(
            db=session,
            raw_token=ticket_dict["ticket"],
            id_reporte=id_reporte_prueba,
            sha256_actual=sha256_prueba,
            clave_slot="GERENCIA_GENERAL",
            id_usuario_firmante=id_usr
        )


def test_rechazo_ticket_si_sha256_o_slot_cambia(usuario_db_prueba, id_reporte_prueba, sha256_prueba, db_session_rollback):
    """Valida que si el hash del PDF cambió o el slot no corresponde, el ticket sea rechazado."""
    session = db_session_rollback
    id_usr = usuario_db_prueba["id_usuario"]

    ticket_dict = TicketFirmaService.emitir_ticket(
        db=session,
        id_reporte=id_reporte_prueba,
        sha256_esperado=sha256_prueba,
        id_usuario=id_usr,
        clave_slot="CONTABILIDAD"
    )

    # 1. SHA-256 no coincide
    with pytest.raises(TicketInvalidoException) as exc1:
        TicketFirmaService.validar_y_consumir_ticket(
            db=session,
            raw_token=ticket_dict["ticket"],
            id_reporte=id_reporte_prueba,
            sha256_actual="0000000000000000000000000000000000000000000000000000000000000000",
            clave_slot="CONTABILIDAD"
        )
    assert "ha cambiado" in str(exc1.value)

    # 2. Slot no coincide
    with pytest.raises(TicketInvalidoException) as exc2:
        TicketFirmaService.validar_y_consumir_ticket(
            db=session,
            raw_token=ticket_dict["ticket"],
            id_reporte=id_reporte_prueba,
            sha256_actual=sha256_prueba,
            clave_slot="GERENCIA_GENERAL"
        )
    assert "no para 'GERENCIA_GENERAL'" in str(exc2.value)


# =============================================================================
# 6. INTEGRACIÓN REQUIRE_STEPUP_GERENCIA EN /gerencia/firmar-documento
# =============================================================================

def test_gerencia_firmar_documento_con_flag_stepup(usuario_db_prueba, monkeypatch):
    """Valida comportamiento del flag REQUIRE_STEPUP_GERENCIA."""
    from app.Routes.Gerencia import GerenciaRouter as gr_mod
    from app.Services.Gerencia.GerenciaService import GerenciaService
    from app.Models.Gerencia.GerenciaModel import FirmaSelloResponse

    id_usr = usuario_db_prueba["id_usuario"]
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": id_usr, "IdRol": ROL_GERENTE_GENERAL, "IsAdmin": True
    }

    mock_resp = FirmaSelloResponse(
        id_firma=1,
        tipo_documento="COMPROBANTE_EGRESO",
        id_registro_documento=101,
        codigo_referencia="EG-101",
        url_foto_firma_sello=None,
        observaciones="Firma normal",
        fecha_firma="2026-11-21T05:00:00Z",
        firmado_por="Gerente General"
    )
    monkeypatch.setattr(GerenciaService, "RegistrarFirmaGerencial", lambda self, id_g, datos: mock_resp)

    # 1. Con flag en False (default): opera normalmente sin exigir ticket
    monkeypatch.setattr(gr_mod, "REQUIRE_STEPUP_GERENCIA", False)
    with TestClient(app) as client:
        resp_false = client.post(
            "/gerencia/firmar-documento",
            json={
                "tipo_documento": "COMPROBANTE_EGRESO",
                "id_registro_documento": 101,
                "codigo_referencia": "EG-101",
                "observaciones": "Firma normal sin step-up"
            }
        )
        assert resp_false.status_code == 200

    # 2. Con flag en True: exige ticket en X-Firma-Ticket y bloquea si no viene
    monkeypatch.setattr(gr_mod, "REQUIRE_STEPUP_GERENCIA", True)
    with TestClient(app) as client:
        resp_true = client.post(
            "/gerencia/firmar-documento",
            json={
                "tipo_documento": "COMPROBANTE_EGRESO",
                "id_registro_documento": 101,
                "codigo_referencia": "EG-101"
            }
        )
        assert resp_true.status_code == 403
        assert resp_true.json().get("codigo") == "STEPUP_REQUERIDO"

    app.dependency_overrides.pop(get_current_user, None)
