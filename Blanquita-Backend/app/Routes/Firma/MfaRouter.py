"""Router para Gestión de Segundo Factor de Autenticación (MFA TOTP).

Expone:
- POST /mfa/inscribir: Inicia el enrolamiento de un factor TOTP para el usuario en sesión.
- POST /mfa/confirmar-inscripcion: Valida el código inicial y activa el factor.
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field

from app.Auth.Dependencies import get_current_user
from app.Auth.Limiter import limiter
from app.Services.Firma.TotpAuthService import TotpAuthService

MfaRouter = APIRouter(prefix="/mfa", tags=["MFA (Autenticación de Dos Factores)"])
seguridad = HTTPBearer()


class ConfirmarInscripcionRequest(BaseModel):
    id_factor: str = Field(..., description="ID del factor TOTP emitido en /mfa/inscribir")
    codigo_totp: str = Field(..., min_length=6, max_length=8, description="Código de 6 dígitos del autenticador")


@MfaRouter.post("/inscribir")
@limiter.limit("5/minute")
def inscribir_mfa(
    request: Request,
    credenciales: HTTPAuthorizationCredentials = Depends(seguridad),
    usuario: dict = Depends(get_current_user)
):
    """Genera un nuevo factor TOTP en Supabase Auth y retorna el secreto/código QR."""
    user_jwt = credenciales.credentials
    totp_service = TotpAuthService()
    resultado = totp_service.inscribir_factor(user_jwt, nombre_amigable=f"ERP Blanquita (Usuario {usuario['IdUsuario']})")
    return resultado


@MfaRouter.post("/confirmar-inscripcion")
@limiter.limit("10/minute")
def confirmar_inscripcion_mfa(
    request: Request,
    datos: ConfirmarInscripcionRequest,
    credenciales: HTTPAuthorizationCredentials = Depends(seguridad),
    usuario: dict = Depends(get_current_user)
):
    """Confirma el código del autenticador para marcar el factor TOTP como verificado."""
    user_jwt = credenciales.credentials
    totp_service = TotpAuthService()
    resultado = totp_service.confirmar_inscripcion(
        user_jwt=user_jwt,
        factor_id=datos.id_factor,
        codigo_totp=datos.codigo_totp
    )
    return {
        "mensaje": "Factor TOTP verificado exitosamente",
        "factor_id": datos.id_factor,
        "status": "verified"
    }
