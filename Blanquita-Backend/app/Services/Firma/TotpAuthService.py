"""Servicio de Autenticación de Dos Factores (MFA TOTP) vía Supabase Auth REST API.

Maneja:
1. Inscripción de factor TOTP (RFC 6238) en Supabase Auth (/auth/v1/factors).
2. Verificación de confirmación inicial de factor.
3. Desafío (challenge) y verificación para elevación de privilegios (Step-Up AAL2).
4. Re-autenticación de contraseña para garantizar identidad fresca al firmar.
"""
import os
import logging
from typing import Dict, Any, Optional
import httpx
from fastapi import HTTPException, status

logger = logging.getLogger(__name__)


class MfaException(Exception):
    """Excepción base para errores de MFA."""
    pass


class MfaNoConfiguradoException(MfaException):
    """El usuario no tiene factor MFA TOTP configurado o verificado."""
    pass


class MfaCredencialesInvalidasException(MfaException):
    """Contraseña o código TOTP inválido."""
    pass


class TotpAuthService:
    """Cliente para las APIs de MFA TOTP de Supabase Auth."""

    def __init__(self, supabase_url: Optional[str] = None, service_key: Optional[str] = None, timeout: float = 10.0):
        self.supabase_url = (supabase_url or os.getenv("SUPABASE_URL") or "https://blanquita.supabase.co").rstrip("/")
        self.service_key = service_key or os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
        self.timeout = timeout

    def _headers_usuario(self, user_jwt: str) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {user_jwt}",
            "apikey": self.service_key,
            "Content-Type": "application/json"
        }

    def _headers_admin(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {self.service_key}",
            "apikey": self.service_key,
            "Content-Type": "application/json"
        }

    @staticmethod
    def _verificar_sesion_invalida(resp: httpx.Response) -> None:
        if resp.status_code in (401, 403):
            texto = (resp.text or "").lower()
            if "session_not_found" in texto or "bad_jwt" in texto or "invalid_jwt" in texto or "jwt expired" in texto or resp.status_code == 401:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail={
                        "codigo": "SESION_INVALIDA",
                        "mensaje": "Tu sesión ha expirado o fue cerrada. Inicia sesión nuevamente."
                    }
                )

    def consultar_factores_admin(self, auth_user_id: str) -> Dict[str, Any]:
        """Consulta los factores MFA del usuario usando Supabase Admin API (sin depender de session_id del JWT)."""
        if not auth_user_id or not self.service_key:
            return {"verificable": False, "factores": []}

        url_user = f"{self.supabase_url}/auth/v1/admin/users/{auth_user_id}"
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.get(url_user, headers=self._headers_admin())
                if resp.status_code == 200:
                    data = resp.json()
                    return {"verificable": True, "factores": data.get("factors") or []}
                logger.warning(f"Supabase Admin GET user {auth_user_id} respondió HTTP {resp.status_code}")
                return {"verificable": False, "factores": []}
        except Exception as e:
            logger.error(f"Error consultando factores MFA admin para {auth_user_id}: {e}")
            return {"verificable": False, "factores": []}

    def _headers_anon(self) -> Dict[str, str]:
        anon_key = os.getenv("SUPABASE_ANON_KEY") or self.service_key
        return {
            "apikey": anon_key,
            "Content-Type": "application/json"
        }

    def inscribir_factor(self, user_jwt: str, nombre_amigable: str = "Dispositivo ERP") -> Dict[str, Any]:
        """Inscribe un nuevo factor TOTP para el usuario autenticado.
        Si existen factores sin verificar previos, los limpia antes de inscribir para evitar conflictos.
        """
        factores_existentes = self.consultar_factores(user_jwt)
        # Limpiar factores unverified previos que causen mfa_factor_name_conflict
        for f in factores_existentes:
            if f.get("status") == "unverified":
                fid = f.get("id")
                if fid:
                    self.eliminar_factor(user_jwt, fid)

        url = f"{self.supabase_url}/auth/v1/factors"
        payload = {
            "factor_type": "totp",
            "friendly_name": nombre_amigable,
            "issuer": "Papelera Blanquita"
        }

        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.post(url, headers=self._headers_usuario(user_jwt), json=payload)
                if resp.status_code >= 400:
                    self._verificar_sesion_invalida(resp)
                    err_json = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                    err_msg = err_json.get("msg") or err_json.get("message") or resp.text
                    for f in factores_existentes:
                        if f.get("status") == "verified":
                            raise HTTPException(
                                status_code=status.HTTP_400_BAD_REQUEST,
                                detail="El usuario ya tiene un factor MFA TOTP activo. Para reconfigurarlo, primero desactiva el factor actual."
                            )
                    logger.error(f"Error inscribiendo factor MFA: {resp.status_code} - {resp.text}")
                    raise HTTPException(
                        status_code=resp.status_code,
                        detail=f"No se pudo iniciar la inscripción de autenticación de dos factores: {err_msg}"
                    )
                return resp.json()
        except httpx.RequestError as e:
            logger.error(f"Fallo de conexión al inscribir factor MFA: {e}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Servicio de autenticación no disponible"
            )

    def confirmar_inscripcion(self, user_jwt: str, factor_id: str, codigo_totp: str) -> Dict[str, Any]:
        """Verifica el código inicial para marcar el factor TOTP como verificado creando challenge previo."""
        challenge_url = f"{self.supabase_url}/auth/v1/factors/{factor_id}/challenge"
        verify_url = f"{self.supabase_url}/auth/v1/factors/{factor_id}/verify"

        try:
            with httpx.Client(timeout=self.timeout) as client:
                # 1. Crear challenge de verificación inicial
                resp_chall = client.post(challenge_url, headers=self._headers_usuario(user_jwt), json={})
                if resp_chall.status_code >= 400:
                    self._verificar_sesion_invalida(resp_chall)
                    logger.warning(f"Error creando challenge para confirmar factor: {resp_chall.status_code}")
                    raise HTTPException(
                        status_code=resp_chall.status_code,
                        detail="No se pudo iniciar el desafío de verificación TOTP"
                    )
                challenge_id = resp_chall.json().get("id")

                # 2. Verificar código con el challenge_id
                payload = {
                    "challenge_id": challenge_id,
                    "code": codigo_totp.strip()
                }
                resp = client.post(verify_url, headers=self._headers_usuario(user_jwt), json=payload)
                if resp.status_code >= 400:
                    logger.warning(f"Código TOTP inválido al confirmar inscripción: {resp.status_code}")
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Código de verificación TOTP inválido o expirado"
                    )
                return resp.json()
        except httpx.RequestError as e:
            logger.error(f"Fallo de conexión al confirmar inscripción MFA: {e}")
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Servicio de autenticación no disponible"
            )

    def consultar_factores(self, user_jwt: str) -> list[Dict[str, Any]]:
        """Consulta los factores MFA asociados al usuario desde /auth/v1/user."""
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.get(
                    f"{self.supabase_url}/auth/v1/user",
                    headers=self._headers_usuario(user_jwt)
                )
                if resp.status_code == 200:
                    data = resp.json()
                    return data.get("factors", [])
                resp_f = client.get(
                    f"{self.supabase_url}/auth/v1/factors",
                    headers=self._headers_usuario(user_jwt)
                )
                if resp_f.status_code == 200:
                    data_f = resp_f.json()
                    if isinstance(data_f, list):
                        return data_f
                    elif isinstance(data_f, dict) and "all" in data_f:
                        return data_f["all"]
                return []
        except Exception as e:
            logger.error(f"Error consultando factores MFA: {e}")
            return []

    def eliminar_factor(self, user_jwt: str, factor_id: str) -> bool:
        """Elimina o desactiva un factor MFA registrado en Supabase."""
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.delete(
                    f"{self.supabase_url}/auth/v1/factors/{factor_id}",
                    headers=self._headers_usuario(user_jwt)
                )
                return resp.status_code in (200, 204)
        except Exception as e:
            logger.error(f"Error eliminando factor MFA {factor_id}: {e}")
            return False

    def reautenticar_y_verificar_mfa(
        self,
        correo: str,
        password: str,
        codigo_totp: str
    ) -> Dict[str, Any]:
        """Autentica con contraseña y resuelve el desafío TOTP elevando a AAL2.

        Retorna diccionario con el access_token resultante (con claim aal2) y metadatos.
        """
        # 1. Login con contraseña para obtener sesión AAL1
        login_url = f"{self.supabase_url}/auth/v1/token?grant_type=password"
        login_payload = {"email": correo.strip().lower(), "password": password}

        with httpx.Client(timeout=self.timeout) as client:
            try:
                resp_login = client.post(login_url, headers=self._headers_anon(), json=login_payload)
            except httpx.RequestError as e:
                logger.error(f"Error de red en reautenticación: {e}")
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Servicio de autenticación no disponible"
                )

            if resp_login.status_code != 200:
                logger.warning(f"Reautenticación fallida para {correo}: HTTP {resp_login.status_code}")
                raise MfaCredencialesInvalidasException("Credenciales o código MFA inválido")

            datos_login = resp_login.json()
            user_jwt = datos_login.get("access_token")
            user_data = datos_login.get("user", {})

            # 2. Verificar si el usuario tiene factores TOTP verificados
            factores = user_data.get("factors", [])
            factores_verificados = [
                f for f in factores
                if f.get("factor_type") == "totp" and f.get("status") == "verified"
            ]

            if not factores_verificados:
                # Comprobar si se pueden consultar factores directamente
                try:
                    resp_factors = client.get(
                        f"{self.supabase_url}/auth/v1/factors",
                        headers=self._headers_usuario(user_jwt)
                    )
                    if resp_factors.status_code == 200:
                        all_factors = resp_factors.json()
                        factores_verificados = [
                            f for f in all_factors
                            if f.get("factor_type") == "totp" and f.get("status") == "verified"
                        ]
                except Exception:
                    pass

            if not factores_verificados:
                logger.warning(f"Usuario {correo} intentó step-up sin MFA configurado.")
                raise MfaNoConfiguradoException("MFA_NO_CONFIGURADO")

            factor_id = factores_verificados[0]["id"]

            # 3. Crear desafío (challenge)
            challenge_url = f"{self.supabase_url}/auth/v1/factors/{factor_id}/challenge"
            resp_chall = client.post(challenge_url, headers=self._headers_usuario(user_jwt), json={})
            if resp_chall.status_code >= 400:
                logger.error(f"Error creando challenge MFA: {resp_chall.text}")
                raise MfaCredencialesInvalidasException("Credenciales o código MFA inválido")

            challenge_id = resp_chall.json().get("id")

            # 4. Verificar código TOTP en el challenge
            verify_url = f"{self.supabase_url}/auth/v1/factors/{factor_id}/verify"
            verify_payload = {
                "challenge_id": challenge_id,
                "code": codigo_totp.strip()
            }
            resp_verify = client.post(verify_url, headers=self._headers_usuario(user_jwt), json=verify_payload)
            if resp_verify.status_code != 200:
                logger.warning(f"Código TOTP incorrecto en step-up para {correo}")
                raise MfaCredencialesInvalidasException("Credenciales o código MFA inválido")

            datos_verify = resp_verify.json()
            token_aal2 = datos_verify.get("access_token") or user_jwt

            return {
                "access_token": token_aal2,
                "aal": "aal2",
                "usuario_auth_id": user_data.get("id"),
                "correo": correo
            }

    def resetear_factores_usuario_admin(self, auth_user_id: str) -> int:
        """Elimina todos los factores MFA del usuario usando la API administrativa de Supabase Auth."""
        if not auth_user_id:
            return 0

        headers = {
            "Authorization": f"Bearer {self.service_key}",
            "apikey": self.service_key,
            "Content-Type": "application/json"
        }
        url_user = f"{self.supabase_url}/auth/v1/admin/users/{auth_user_id}"

        eliminados = 0
        try:
            with httpx.Client(timeout=self.timeout) as client:
                resp = client.get(url_user, headers=headers)
                if resp.status_code == 200:
                    user_data = resp.json()
                    factores = user_data.get("factors") or []
                    for f in factores:
                        fid = f.get("id")
                        if fid:
                            del_resp = client.delete(f"{url_user}/factors/{fid}", headers=headers)
                            if del_resp.status_code in (200, 204):
                                eliminados += 1
                elif resp.status_code == 404:
                    logger.warning(f"Usuario {auth_user_id} no encontrado en Supabase Auth")
        except Exception as e:
            logger.error(f"Error reseteando factores admin para {auth_user_id}: {e}")
            raise HTTPException(status_code=503, detail="Fallo de conexión con servicio de autenticación")

        return eliminados
