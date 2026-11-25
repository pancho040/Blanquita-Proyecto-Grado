"""Pruebas de integración reales (BD en transacción rollback) para Bloque 1:
- FirmaTicket con IdReporteFirmable y Sha256Esperado NULL para TipoTicket='USUARIO' (REGISTRO_FIRMA)
- Rechazo de tickets usados, expirados o de otro usuario
- Flujo completo: POST /firma/step-up -> POST /firma/registrar-firma -> GET /firma/mi-firma
- Código estable MFA_REQUERIDO (403) cuando falta TOTP o MFA no está configurado
"""
import io
import uuid
import hashlib
from datetime import datetime, timezone, timedelta
from unittest.mock import patch

import pytest
from PIL import Image
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.main import app
from app.Auth.Jwt import crear_access_token_movil
from app.Services.Firma.TicketFirmaService import (
    TicketFirmaService,
    TicketInvalidoException,
    TicketExpiradoException,
)
from app.Services.Firma.TotpAuthService import MfaNoConfiguradoException

client = TestClient(app)


def _crear_png_valido() -> bytes:
    img = Image.new("RGBA", (120, 60), (255, 255, 255, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_firma_ticket_insert_registro_firma_null_reporte_y_check_externo(db_session_rollback):
    db = db_session_rollback
    # Usuario 12 real en BD de desarrollo
    row_usr = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdUsuario" = 12')).mappings().first()
    assert row_usr is not None, "Usuario 12 debe existir en la BD de desarrollo"

    # 1. Emitir ticket REGISTRO_FIRMA con id_reporte=None y sha256_esperado=None (ya no viola FK)
    t_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=None,
        sha256_esperado=None,
        id_usuario=12,
        clave_slot="REGISTRO_FIRMA",
        tipo_ticket="USUARIO",
        duracion_minutos=10,
    )
    assert t_info["ticket"]
    assert t_info["tipo_ticket"] == "USUARIO"

    thash = hashlib.sha256(t_info["ticket"].encode("utf-8")).hexdigest()
    fila = db.execute(
        text('SELECT "IdReporteFirmable", "Sha256Esperado", "ClaveSlot", "TipoTicket", "Usado" FROM public."FirmaTicket" WHERE "TokenHash" = :h'),
        {"h": thash},
    ).mappings().first()
    assert fila is not None
    assert fila["IdReporteFirmable"] is None
    assert fila["Sha256Esperado"] is None
    assert fila["ClaveSlot"] == "REGISTRO_FIRMA"
    assert fila["TipoTicket"] == "USUARIO"
    assert fila["Usado"] is False

    # 2. Verificar CHECK: TipoTicket='EXTERNO' con IdReporteFirmable NULL debe ser rechazado por la BD
    with pytest.raises(IntegrityError):
        db.execute(text("""
            INSERT INTO public."FirmaTicket" (
                "IdUsuario", "IdReporteFirmable", "Sha256Esperado",
                "TokenHash", "Expira", "Usado", "ClaveSlot",
                "TipoTicket", "IdUsuarioEmisor", "IdDispositivo"
            ) VALUES (
                NULL, NULL, NULL, :th, NOW() + interval '5 minutes', FALSE, 'CLIENTE', 'EXTERNO', 12, 'DEV-TEST'
            )
        """), {"th": uuid.uuid4().hex})
        db.flush()
    db.rollback()


def test_rechazo_ticket_usado_expirado_y_otro_usuario(db_session_rollback):
    db = db_session_rollback

    # Emitir ticket válido para usuario 12
    t_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=None,
        sha256_esperado=None,
        id_usuario=12,
        clave_slot="REGISTRO_FIRMA",
        tipo_ticket="USUARIO",
        duracion_minutos=10,
    )
    raw_token = t_info["ticket"]

    # Otro usuario (ej. 14) no puede consumirlo
    with pytest.raises(TicketInvalidoException, match="otro usuario"):
        TicketFirmaService.validar_y_consumir_ticket_stepup(
            db=db, raw_token=raw_token, id_usuario=14, clave_slot="REGISTRO_FIRMA"
        )

    # Usuario 12 sí lo consume
    res = TicketFirmaService.validar_y_consumir_ticket_stepup(
        db=db, raw_token=raw_token, id_usuario=12, clave_slot="REGISTRO_FIRMA"
    )
    assert res["IdUsuario"] == 12

    # Reutilizar el ticket ya usado debe fallar
    with pytest.raises(TicketInvalidoException, match="ya ha sido utilizado"):
        TicketFirmaService.validar_y_consumir_ticket_stepup(
            db=db, raw_token=raw_token, id_usuario=12, clave_slot="REGISTRO_FIRMA"
        )

    # Ticket expirado debe fallar
    t_exp = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=None,
        sha256_esperado=None,
        id_usuario=12,
        clave_slot="REGISTRO_FIRMA",
        tipo_ticket="USUARIO",
        duracion_minutos=-5,
    )
    with pytest.raises(TicketExpiradoException, match="expirado"):
        TicketFirmaService.validar_y_consumir_ticket_stepup(
            db=db, raw_token=t_exp["ticket"], id_usuario=12, clave_slot="REGISTRO_FIRMA"
        )


def test_stepup_mfa_requerido_403_y_flujo_completo_registro_firma(db_session_rollback):
    db = db_session_rollback
    row_usr = db.execute(
        text('SELECT "IdUsuario", "IdRol", "AuthUserId" FROM public."Usuario" WHERE "IdUsuario" = 12')
    ).mappings().first()
    assert row_usr is not None
    email_usr = "usuario12@papelerablanquita.com"

    token_usr = crear_access_token_movil(
        usuario_id=int(row_usr["IdUsuario"]),
        rol_id=int(row_usr["IdRol"]),
        auth_user_id=str(row_usr["AuthUserId"]) if row_usr["AuthUserId"] else None,
        correo=email_usr,
    )
    headers = {"Authorization": f"Bearer {token_usr}"}

    # 1. Sin código TOTP -> 403 con código estable MFA_REQUERIDO (no 500/422)
    r_sin_totp = client.post(
        "/api/firma/step-up",
        headers=headers,
        json={"correo": email_usr, "contrasena": "PasswordTest123!"},
    )
    assert r_sin_totp.status_code == 403
    assert r_sin_totp.json()["codigo"] == "MFA_REQUERIDO"

    # 2. Con usuario sin MFA configurado en Supabase -> 403 MFA_REQUERIDO
    with patch(
        "app.Services.Firma.TotpAuthService.TotpAuthService.reautenticar_y_verificar_mfa",
        side_effect=MfaNoConfiguradoException("MFA_NO_CONFIGURADO"),
    ):
        r_no_mfa = client.post(
            "/api/firma/step-up",
            headers=headers,
            json={"correo": email_usr, "contrasena": "PasswordTest123!", "codigo_totp": "123456"},
        )
    assert r_no_mfa.status_code == 403
    assert r_no_mfa.json()["codigo"] == "MFA_REQUERIDO"

    # 3. Flujo completo: step-up (200) -> registrar-firma (200) -> GET mi-firma (200)
    with patch(
        "app.Services.Firma.TotpAuthService.TotpAuthService.reautenticar_y_verificar_mfa",
        return_value={"aal": "aal2", "usuario_auth_id": str(row_usr["AuthUserId"]) if row_usr["AuthUserId"] else None, "correo": email_usr},
    ):
        r_step = client.post(
            "/api/firma/step-up",
            headers=headers,
            json={"correo": email_usr, "contrasena": "PasswordTest123!", "codigo_totp": "123456"},
        )
    assert r_step.status_code == 200, r_step.text
    step_data = r_step.json()
    assert step_data.get("ticket")
    assert step_data.get("clave_slot") == "REGISTRO_FIRMA"
    step_redacted = {**step_data, "ticket": "***REDACTED***"}
    print("\n1) POST /api/firma/step-up ->", r_step.status_code, step_redacted)

    png_bytes = _crear_png_valido()
    with patch("app.Services.Firma.StorageReportesService.StorageReportesService.subir_archivo", return_value=True):
        r_reg = client.post(
            "/api/firma/registrar-firma",
            headers=headers,
            data={"ticket": step_data["ticket"]},
            files={"file": ("firma.png", png_bytes, "image/png")},
        )
        assert r_reg.status_code == 200, r_reg.text
        print("2) POST /api/firma/registrar-firma ->", r_reg.status_code, r_reg.json())

        r_mi = client.get("/api/firma/mi-firma", headers=headers)
        assert r_mi.status_code == 200, r_mi.text
        mi_data = r_mi.json()
        assert mi_data["tiene_firma"] is True
        assert mi_data["sha256"]
        print("3) GET /api/firma/mi-firma ->", r_mi.status_code, mi_data)
