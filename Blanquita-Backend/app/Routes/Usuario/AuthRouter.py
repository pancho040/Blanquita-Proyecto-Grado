import os
import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.Services.Usuario.Auth import AuthService
from app.Models.Usuario.Auth import (
    LoginRequest,
    LoginResponse,
    RefreshRequest,
    RefreshResponse,
    LogoutResponse,
)
from app.Auth.Limiter import limiter

from app.utils.ClientIp import obtener_ip_cliente

AuthRouter = APIRouter(prefix="/auth", tags=["Autenticación"])


def _ObtenerIp(request: Request) -> str | None:
    return obtener_ip_cliente(request)


def _ObtenerUserAgent(request: Request) -> str | None:
    return request.headers.get("x-client-user-agent") or request.headers.get("user-agent")


def _ObtenerAccessToken(request: Request) -> str | None:
    autorizacion = request.headers.get("authorization")
    if not autorizacion:
        return None
    partes = autorizacion.split()
    if len(partes) != 2 or partes[0].lower() != "bearer":
        return None
    return partes[1]


@AuthRouter.post("/login", response_model=LoginResponse)
@limiter.limit("5/minute")
def login(
    datos: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    service = AuthService(db)
    resultado = service.Login(
        ci=datos.Ci,
        clave=datos.Clave,
        ip=_ObtenerIp(request),
        user_agent=_ObtenerUserAgent(request),
    )

    return LoginResponse(
        AccessToken=resultado["AccessToken"],
        RefreshToken=resultado["RefreshTokenCrudo"],
    )


@AuthRouter.post("/refresh", response_model=RefreshResponse)
@limiter.limit("20/minute")
def refresh(
    datos: RefreshRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    service = AuthService(db)
    resultado = service.RefreshAccessToken(refresh_token_crudo=datos.RefreshToken)

    return RefreshResponse(
        AccessToken=resultado["AccessToken"],
        RefreshToken=resultado["RefreshTokenCrudo"],
    )


@AuthRouter.post("/logout", response_model=LogoutResponse)
def logout(
    request: Request,
    db: Session = Depends(get_db),
):
    access_token = _ObtenerAccessToken(request)

    if access_token is None:
        return LogoutResponse(Revocado=False)

    service = AuthService(db)
    revocado = service.Logout(access_token)

    return LogoutResponse(Revocado=revocado)


class CambiarContrasenaRequest(BaseModel):
    contrasena_actual: str = Field(..., min_length=1)
    contrasena_nueva: str = Field(..., min_length=8)


@AuthRouter.post("/cambiar-contrasena")
def cambiar_contrasena(
    datos: CambiarContrasenaRequest,
    usuario_actual: dict = Depends(get_current_user),
):
    """Cambia la contraseña del usuario autenticado verificando primero su contraseña actual."""
    supabase_url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
    anon_key = os.getenv("SUPABASE_ANON_KEY") or service_key
    correo = usuario_actual.get("Correo")
    auth_user_id = usuario_actual.get("AuthUserId")

    if not correo or not auth_user_id or not supabase_url or not service_key:
        raise HTTPException(status_code=503, detail="Servicio de autenticación no configurado")

    with httpx.Client(timeout=10.0) as client:
        r_ver = client.post(
            f"{supabase_url}/auth/v1/token?grant_type=password",
            headers={"apikey": anon_key, "Content-Type": "application/json"},
            json={"email": correo, "password": datos.contrasena_actual},
        )
        if r_ver.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"codigo": "CONTRASENA_ACTUAL_INVALIDA", "mensaje": "La contraseña actual es incorrecta."}
            )
        r_upd = client.put(
            f"{supabase_url}/auth/v1/admin/users/{auth_user_id}",
            headers={"Authorization": f"Bearer {service_key}", "apikey": service_key, "Content-Type": "application/json"},
            json={"password": datos.contrasena_nueva},
        )
        if r_upd.status_code >= 400:
            raise HTTPException(status_code=400, detail="No se pudo actualizar la contraseña.")

    return {"mensaje": "Contraseña actualizada exitosamente"}


@AuthRouter.post("/logout-todos", response_model=LogoutResponse)
def logout_todos(
    request: Request,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    access_token = _ObtenerAccessToken(request)

    if access_token is None:
        return LogoutResponse(Revocado=False)

    service = AuthService(db)
    revocado = service.LogoutTodasLasSesiones(access_token)

    return LogoutResponse(Revocado=revocado)


class CambiarContrasenaRequest(BaseModel):
    contrasena_actual: str = Field(..., min_length=1)
    contrasena_nueva: str = Field(..., min_length=8)


@AuthRouter.post("/cambiar-contrasena")
def cambiar_contrasena(
    datos: CambiarContrasenaRequest,
    usuario_actual: dict = Depends(get_current_user),
):
    """Cambia la contraseña del usuario autenticado verificando primero su contraseña actual."""
    supabase_url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
    anon_key = os.getenv("SUPABASE_ANON_KEY") or service_key
    correo = usuario_actual.get("Correo")
    auth_user_id = usuario_actual.get("AuthUserId")

    if not correo or not auth_user_id or not supabase_url or not service_key:
        raise HTTPException(status_code=503, detail="Servicio de autenticación no configurado")

    with httpx.Client(timeout=10.0) as client:
        r_ver = client.post(
            f"{supabase_url}/auth/v1/token?grant_type=password",
            headers={"apikey": anon_key, "Content-Type": "application/json"},
            json={"email": correo, "password": datos.contrasena_actual},
        )
        if r_ver.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"codigo": "CONTRASENA_ACTUAL_INVALIDA", "mensaje": "La contraseña actual es incorrecta."}
            )
        r_upd = client.put(
            f"{supabase_url}/auth/v1/admin/users/{auth_user_id}",
            headers={"Authorization": f"Bearer {service_key}", "apikey": service_key, "Content-Type": "application/json"},
            json={"password": datos.contrasena_nueva},
        )
        if r_upd.status_code >= 400:
            raise HTTPException(status_code=400, detail="No se pudo actualizar la contraseña.")

    return {"mensaje": "Contraseña actualizada exitosamente"}