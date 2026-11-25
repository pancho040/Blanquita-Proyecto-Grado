"""Router para Gestión de Segundo Factor de Autenticación (MFA TOTP).

Expone:
- POST /mfa/inscribir: Inicia el enrolamiento de un factor TOTP para el usuario en sesión.
- POST /mfa/confirmar-inscripcion: Valida el código inicial y activa el factor.
"""
from fastapi import APIRouter, Depends, HTTPException, status, Request, Header
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Auth.Dependencies import get_current_user
from app.Config.supabase import get_db
from app.Auth.Limiter import limiter, clave_usuario_sin_ip
from app.Services.Firma.TotpAuthService import TotpAuthService
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException

MfaRouter = APIRouter(prefix="/mfa", tags=["MFA (Autenticación de Dos Factores)"])
seguridad = HTTPBearer()


class ConfirmarInscripcionRequest(BaseModel):
    id_factor: str = Field(..., description="ID del factor TOTP emitido en /mfa/inscribir")
    codigo_totp: str = Field(..., min_length=6, max_length=8, description="Código de 6 dígitos del autenticador")


class DesactivarMfaRequest(BaseModel):
    contrasena: str = Field(..., description="Contraseña actual del usuario")
    codigo_totp: str = Field(..., min_length=6, max_length=8, description="Código actual de 6 dígitos del autenticador")


@MfaRouter.get("/estado")
def estado_mfa(
    credenciales: HTTPAuthorizationCredentials = Depends(seguridad),
    usuario: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Consulta si el usuario tiene activo el segundo factor MFA TOTP vía Supabase Admin API."""
    totp_service = TotpAuthService()
    auth_user_id = usuario.get("AuthUserId")
    if not auth_user_id:
        row_auth = db.execute(
            text('SELECT "AuthUserId" FROM public."Usuario" WHERE "IdUsuario" = :uid;'),
            {"uid": usuario["IdUsuario"]}
        ).fetchone()
        auth_user_id = row_auth[0] if row_auth else None

    if auth_user_id:
        res_admin = totp_service.consultar_factores_admin(str(auth_user_id))
        if not res_admin.get("verificable"):
            return {
                "estado": "NO_VERIFICABLE",
                "activo": None,
                "factores": [],
                "total_factores": 0
            }
        factores = res_admin.get("factores") or []
    else:
        factores = totp_service.consultar_factores(credenciales.credentials)

    factores_verificados = [f for f in factores if f.get("factor_type") == "totp" and f.get("status") == "verified"]
    estado = "ACTIVO" if len(factores_verificados) > 0 else "INACTIVO"

    return {
        "estado": estado,
        "activo": estado == "ACTIVO",
        "factores": factores_verificados,
        "total_factores": len(factores)
    }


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
@limiter.limit("10/minute", key_func=clave_usuario_sin_ip)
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


@MfaRouter.post("/desactivar")
@limiter.limit("5/minute")
def desactivar_mfa(
    request: Request,
    datos: DesactivarMfaRequest,
    credenciales: HTTPAuthorizationCredentials = Depends(seguridad),
    usuario: dict = Depends(get_current_user)
):
    """Desactiva el factor TOTP del usuario tras reautenticación estricta con contraseña y código actual."""
    user_jwt = credenciales.credentials
    totp_service = TotpAuthService()
    correo = usuario.get("Correo")
    if not correo:
        raise HTTPException(status_code=400, detail="Usuario sin correo registrado")

    # Reautenticar para validar contraseña y código
    totp_service.reautenticar_y_verificar_mfa(correo, datos.contrasena, datos.codigo_totp)

    factores = totp_service.consultar_factores(user_jwt)
    eliminados = 0
    for f in factores:
        if f.get("factor_type") == "totp":
            if totp_service.eliminar_factor(user_jwt, f["id"]):
                eliminados += 1

    return {"mensaje": "MFA desactivado exitosamente", "factores_eliminados": eliminados}


@MfaRouter.post("/restablecer")
@limiter.limit("5/minute")
def restablecer_mfa_propio(
    request: Request,
    datos: DesactivarMfaRequest,
    credenciales: HTTPAuthorizationCredentials = Depends(seguridad),
    usuario: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Permite al usuario restablecer su propio autenticador tras reautenticarse y devuelve nuevo QR."""
    totp_service = TotpAuthService()
    correo = usuario.get("Correo")
    if not correo:
        raise HTTPException(status_code=400, detail="Usuario sin correo registrado")

    reauth = totp_service.reautenticar_y_verificar_mfa(correo, datos.contrasena, datos.codigo_totp)
    fresh_jwt = reauth.get("access_token") or credenciales.credentials

    auth_user_id = usuario.get("AuthUserId") or reauth.get("usuario_auth_id")
    if auth_user_id:
        totp_service.resetear_factores_usuario_admin(str(auth_user_id))
    else:
        for f in totp_service.consultar_factores(fresh_jwt):
            if f.get("factor_type") == "totp" and f.get("id"):
                totp_service.eliminar_factor(fresh_jwt, f["id"])

    return totp_service.inscribir_factor(
        fresh_jwt,
        nombre_amigable=f"ERP Blanquita (Usuario {usuario['IdUsuario']})"
    )


class ResetearFactorRequest(BaseModel):
    id_usuario: int = Field(..., description="ID del usuario interno a resetear")
    motivo: str = Field(..., min_length=10, description="Motivo administrativo justificado (mínimo 10 caracteres)")


@MfaRouter.post("/admin/resetear-factor")
@limiter.limit("5/minute")
def resetear_factor_admin(
    request: Request,
    datos: ResetearFactorRequest,
    ticket_aal2: str = Header(..., alias="X-AAL2-Ticket", description="Ticket de step-up AAL2 del Gerente"),
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Permite a la Gerencia General (Rol 3) resetear los factores MFA de un empleado (A5)."""
    admin_id = usuario_actual["IdUsuario"]
    admin_rol = usuario_actual.get("IdRol")
    is_admin = usuario_actual.get("IsAdmin", False)

    # 1. Exclusivo para Rol 3 (Gerente General) o Administrador
    if admin_rol != 3 and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Exclusivo para Gerencia General (Rol 3)."
        )

    # 2. No sobre sí mismo
    if datos.id_usuario == admin_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No puede resetear su propio factor MFA mediante esta vía administrativa."
        )

    # 3. Validar ticket Step-Up AAL2 del administrador
    try:
        TicketFirmaService.validar_y_consumir_ticket_stepup(
            db=db,
            raw_token=ticket_aal2,
            id_usuario=admin_id
        )
    except TicketException as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Ticket AAL2 inválido o expirado: {str(e)}"
        )

    # 4. Obtener AuthUserId del usuario target
    sql_usr = text('SELECT "IdUsuario", "AuthUserId", "PrimerNombre", "ApellidoPaterno" FROM public."Usuario" WHERE "IdUsuario" = :uid;')
    usr = db.execute(sql_usr, {"uid": datos.id_usuario}).mappings().first()
    if not usr:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Usuario no encontrado")

    auth_user_id = usr.get("AuthUserId")
    totp_service = TotpAuthService()
    factores_eliminados = totp_service.resetear_factores_usuario_admin(auth_user_id) if auth_user_id else 0

    # 5. Registro obligatorio en AuditLog
    db.execute(text("""
        INSERT INTO public."AuditLog" (
            "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado",
            "DatosAnteriores", "DatosNuevos", "FechaHora", "Detalle"
        ) VALUES (
            :admin_id, 'RESETEO_MFA_ADMIN', 'Usuario', :id_target,
            jsonb_build_object('factores_eliminados', :eliminados),
            jsonb_build_object('motivo', :motivo, 'reseteado_por', :admin_id),
            timezone('utc', now()),
            :detalle
        );
    """), {
        "admin_id": admin_id,
        "id_target": str(datos.id_usuario),
        "eliminados": factores_eliminados,
        "motivo": datos.motivo,
        "detalle": f"Reseteo de factores TOTP para {usr['PrimerNombre']} {usr['ApellidoPaterno']} (ID {datos.id_usuario}) por Gerente {admin_id}. Motivo: {datos.motivo}"
    })
    db.commit()

    return {
        "mensaje": "Factores MFA reseteados exitosamente. El usuario deberá reiniciar su enrolamiento.",
        "id_usuario": datos.id_usuario,
        "factores_eliminados": factores_eliminados
    }
