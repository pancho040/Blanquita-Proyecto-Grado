"""Script CLI para probar flujo REAL de TOTP MFA contra Supabase Auth.

Flujo probado:
1. Autenticación con contraseña (sesión AAL1).
2. Inscripción de factor TOTP (/auth/v1/factors).
3. Confirmación de factor con código TOTP RFC 6238 generado en tiempo real.
4. Desafío y Step-Up completo a AAL2.
5. Verificación de claims en JWT: aal == 'aal2' y amr conteniendo 'totp'.
6. Limpieza del factor para garantizar idempotencia.
"""
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

import time
import json
import base64
import hmac
import hashlib
import struct
import logging
from typing import Dict, Any, Optional

import httpx
from dotenv import load_dotenv

# Cargar variables de entorno
load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("probar_totp")


def generar_totp_rfc6238(secret_b32: str, step: int = 30, digits: int = 6) -> str:
    """Genera un código TOTP según RFC 6238 usando únicamente la biblioteca estándar."""
    limpio = secret_b32.strip().replace(" ", "").upper()
    padding = "=" * ((8 - len(limpio) % 8) % 8)
    key = base64.b32decode(limpio + padding)
    intervals_no = int(time.time()) // step
    msg = struct.pack(">Q", intervals_no)
    h = hmac.new(key, msg, hashlib.sha1).digest()
    offset = h[19] & 15
    code_bin = (struct.unpack(">I", h[offset:offset + 4])[0] & 0x7fffffff) % (10 ** digits)
    return str(code_bin).zfill(digits)


def decodificar_jwt_payload_inseguro(jwt_token: str) -> Dict[str, Any]:
    """Decodifica el payload de un JWT sin validar firma (solo para inspeccionar claims en cliente/test)."""
    partes = jwt_token.split(".")
    if len(partes) != 3:
        raise ValueError("Formato de JWT inválido")
    padding = "=" * ((4 - len(partes[1]) % 4) % 4)
    payload_bytes = base64.urlsafe_b64decode(partes[1] + padding)
    return json.loads(payload_bytes.decode("utf-8"))


def ejecutar_prueba_real_totp() -> Dict[str, Any]:
    supabase_url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""

    if not supabase_url or not service_key:
        logger.error("SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY no configurados.")
        return {"exito": False, "motivo": "Faltan variables de entorno SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY"}

    admin_headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json"
    }

    test_email = "dev_mfa_tester@blanquita.com"
    test_password = "PasswordTestMfa2026!#"

    logger.info(f"1. Verificando o creando usuario de prueba: {test_email}...")

    with httpx.Client(timeout=15.0) as client:
        # A. Crear o asegurar usuario dev en Supabase Auth Admin
        user_id = None
        resp_users = client.get(f"{supabase_url}/auth/v1/admin/users", headers=admin_headers)
        if resp_users.status_code == 200:
            users_list = resp_users.json().get("users", [])
            for u in users_list:
                if u.get("email") == test_email:
                    user_id = u.get("id")
                    break

        if not user_id:
            logger.info("Creando usuario de prueba vía Admin API...")
            resp_create = client.post(
                f"{supabase_url}/auth/v1/admin/users",
                headers=admin_headers,
                json={
                    "email": test_email,
                    "password": test_password,
                    "email_confirm": True
                }
            )
            if resp_create.status_code not in (200, 201):
                logger.error(f"Fallo al crear usuario de prueba: {resp_create.status_code} {resp_create.text}")
                return {"exito": False, "motivo": f"No se pudo crear usuario en Supabase: {resp_create.text}"}
            user_id = resp_create.json().get("id")
        else:
            # Asegurar contraseña válida
            client.put(
                f"{supabase_url}/auth/v1/admin/users/{user_id}",
                headers=admin_headers,
                json={"password": test_password, "email_confirm": True}
            )

        logger.info(f"Usuario dev ID: {user_id}")

        # B. Autenticación con contraseña para obtener sesión AAL1
        logger.info("2. Autenticando con contraseña (AAL1)...")
        resp_login = client.post(
            f"{supabase_url}/auth/v1/token?grant_type=password",
            headers={"apikey": service_key, "Content-Type": "application/json"},
            json={"email": test_email, "password": test_password}
        )
        if resp_login.status_code != 200:
            logger.error(f"Error de login inicial: {resp_login.status_code} {resp_login.text}")
            return {"exito": False, "motivo": f"Login fallido: {resp_login.text}"}

        login_data = resp_login.json()
        aal1_token = login_data["access_token"]
        claims_aal1 = decodificar_jwt_payload_inseguro(aal1_token)
        logger.info(f"Sesión AAL1 obtenida. Claim aal actual: '{claims_aal1.get('aal')}'")

        user_auth_headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {aal1_token}",
            "Content-Type": "application/json"
        }

        # C. Limpiar factores previos del usuario si existían
        resp_user = client.get(f"{supabase_url}/auth/v1/user", headers=user_auth_headers)
        if resp_user.status_code == 200:
            for f in resp_user.json().get("factors", []):
                fid = f.get("id")
                client.delete(f"{supabase_url}/auth/v1/factors/{fid}", headers=user_auth_headers)

        # D. Inscribir factor TOTP
        logger.info("3. Inscribiendo nuevo factor TOTP (/auth/v1/factors)...")
        resp_enroll = client.post(
            f"{supabase_url}/auth/v1/factors",
            headers=user_auth_headers,
            json={
                "factor_type": "totp",
                "friendly_name": "Test CLI Unit",
                "issuer": "Papelera Blanquita Test"
            }
        )

        if resp_enroll.status_code >= 400:
            logger.error(f"Fallo al inscribir factor TOTP: {resp_enroll.status_code} - {resp_enroll.text}")
            err_text = resp_enroll.text.lower()
            if "mfa" in err_text and ("disabled" in err_text or "not supported" in err_text):
                return {
                    "exito": False,
                    "mfa_habilitado": False,
                    "motivo": "MFA TOTP no está habilitado en la configuración de Supabase Auth en este proyecto.",
                    "instrucciones": (
                        "Para habilitar TOTP en Supabase: "
                        "1. Ingresar a https://supabase.com/dashboard/project/<PROJECT_ID>/auth/providers. "
                        "2. En la sección 'Auth' -> 'User Management' / 'MFA', activar 'Enable MFA via Authenticator App (TOTP)'. "
                        "3. Guardar cambios y reintentar."
                    )
                }
            return {"exito": False, "motivo": f"Inscripción fallida: {resp_enroll.text}"}

        enroll_data = resp_enroll.json()
        factor_id = enroll_data.get("id")
        totp_secret = enroll_data.get("totp", {}).get("secret")
        logger.info(f"Factor TOTP inscrito con éxito. Factor ID: {factor_id}")

        # E. Generar código TOTP y confirmar inscripción vía TotpAuthService
        logger.info("4. Generando código TOTP y confirmando factor...")
        codigo_actual = generar_totp_rfc6238(totp_secret)
        from app.Services.Firma.TotpAuthService import TotpAuthService
        totp_svc = TotpAuthService(supabase_url=supabase_url, service_key=service_key)
        try:
            confirm_data = totp_svc.confirmar_inscripcion(aal1_token, factor_id, codigo_actual)
            logger.info("Factor TOTP confirmado y verificado satisfactoriamente.")
        except Exception as e:
            logger.error(f"Fallo al confirmar factor con TotpAuthService: {e}")
            return {"exito": False, "motivo": f"Confirmación fallida: {e}"}

        # F. Crear challenge y verificar para Step-Up AAL2
        logger.info("5. Creando challenge y elevando a Step-Up AAL2...")
        resp_chall = client.post(
            f"{supabase_url}/auth/v1/factors/{factor_id}/challenge",
            headers=user_auth_headers,
            json={}
        )
        if resp_chall.status_code != 200:
            logger.error(f"Fallo al crear challenge: {resp_chall.status_code} - {resp_chall.text}")
            return {"exito": False, "motivo": f"Challenge fallido: {resp_chall.text}"}

        challenge_id = resp_chall.json().get("id")
        codigo_stepup = generar_totp_rfc6238(totp_secret)

        resp_verify_stepup = client.post(
            f"{supabase_url}/auth/v1/factors/{factor_id}/verify",
            headers=user_auth_headers,
            json={"challenge_id": challenge_id, "code": codigo_stepup}
        )

        if resp_verify_stepup.status_code != 200:
            logger.error(f"Fallo al verificar challenge Step-Up: {resp_verify_stepup.status_code} - {resp_verify_stepup.text}")
            return {"exito": False, "motivo": f"Verificación Step-Up fallida: {resp_verify_stepup.text}"}

        stepup_data = resp_verify_stepup.json()
        aal2_token = stepup_data.get("access_token")
        claims_aal2 = decodificar_jwt_payload_inseguro(aal2_token)

        logger.info("6. Verificando claims del JWT resultante:")
        aal_claim = claims_aal2.get("aal")
        amr_claim = claims_aal2.get("amr", [])
        logger.info(f"   -> aal: '{aal_claim}' (esperado: 'aal2')")
        logger.info(f"   -> amr: {amr_claim} (esperado: contiene 'totp')")

        exito_aal2 = (aal_claim == "aal2")
        exito_amr = any(
            isinstance(m, dict) and m.get("method") == "totp" or m == "totp"
            for m in amr_claim
        )

        # G. Limpieza final del factor y usuario para dejar Supabase completamente limpio
        try:
            if factor_id:
                client.delete(f"{supabase_url}/auth/v1/factors/{factor_id}", headers=user_auth_headers)
        except Exception as e:
            logger.warning(f"No se pudo limpiar el factor: {e}")
        try:
            if user_id:
                client.delete(f"{supabase_url}/auth/v1/admin/users/{user_id}", headers=admin_headers)
                logger.info("Usuario de prueba eliminado exitosamente de Supabase Auth Admin (sin dejar residuos).")
        except Exception as e:
            logger.warning(f"No se pudo eliminar el usuario de prueba: {e}")

        return {
            "exito": exito_aal2 and exito_amr,
            "aal": aal_claim,
            "amr": amr_claim,
            "mfa_habilitado": True,
            "usuario_test": test_email
        }


if __name__ == "__main__":
    resultado = ejecutar_prueba_real_totp()
    print("\n--- RESULTADO DE PRUEBA REAL TOTP ---")
    print(json.dumps(resultado, indent=2))
    if not resultado.get("exito"):
        sys.exit(1)
    sys.exit(0)
