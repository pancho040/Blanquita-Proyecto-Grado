"""Router para Elevación de Privilegios (Step-Up), Gestión de PIN y Emisión de Tickets de Firma.

Endpoints:
- POST /firma/step-up: Re-autenticación con contraseña y TOTP (Nivel AAL2) para oficina/gerencia.
- POST /firma/pin/configurar: Alta o cambio de PIN (Argon2id) para choferes móviles.
- POST /firma/step-up-movil: Re-autenticación con PIN (Nivel REAUTH_PIN) para choferes en campo.
- POST /firma/ticket-cliente: Emisión de ticket de un solo uso (Nivel CAPTURA_EXTERNA) para cliente receptor.
"""
import logging
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import text

logger = logging.getLogger(__name__)

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.Auth.Limiter import limiter
from app.utils.ClientIp import obtener_ip_cliente
from app.Services.Firma.TotpAuthService import (
    TotpAuthService,
    MfaCredencialesInvalidasException,
    MfaNoConfiguradoException
)
from app.Services.Firma.PinFirmaService import (
    PinFirmaService,
    PinException,
    PinFormatoInvalidoException,
    PinNoConfiguradoException,
    PinBloqueadoException,
    PinInvalidoException
)
from app.Services.Firma.TicketFirmaService import TicketFirmaService

FirmaRouter = APIRouter(prefix="/firma", tags=["Firma Digital y Step-Up"])
seguridad = HTTPBearer()


# =============================================================================
# MODELOS DE ENTRADA Y SALIDA
# =============================================================================

class StepUpAal2Request(BaseModel):
    correo: str = Field(..., min_length=3, max_length=150, description="Correo electrónico corporativo")
    password: str = Field(..., min_length=6, description="Contraseña de la cuenta")
    codigo_totp: str = Field(..., min_length=6, max_length=8, description="Código de 6 dígitos del autenticador TOTP")
    id_reporte: str = Field(..., description="UUID del reporte a firmar")
    sha256_esperado: str = Field(..., min_length=64, max_length=64, description="Huella SHA-256 del PDF en el cliente")
    clave_slot: str = Field(..., min_length=1, max_length=32, description="Clave de slot en mayúsculas (ej. GERENCIA_GENERAL)")


class ConfigurarPinRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6, description="PIN numérico de 4 a 6 dígitos")


class StepUpMovilRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6, description="PIN de 4 a 6 dígitos del chofer")
    id_reporte: str = Field(..., description="UUID del reporte a firmar")
    sha256_esperado: str = Field(..., min_length=64, max_length=64, description="Huella SHA-256 del PDF")
    clave_slot: str = Field(default="CHOFER", min_length=1, max_length=32, description="Clave de slot")
    id_dispositivo: Optional[str] = Field(None, max_length=100, description="Identificador único del dispositivo móvil")


class TicketClienteRequest(BaseModel):
    id_reporte: str = Field(..., description="UUID del reporte de entrega de mercadería")
    sha256_esperado: str = Field(..., min_length=64, max_length=64, description="Huella SHA-256 actual del PDF")
    id_dispositivo: Optional[str] = Field(None, max_length=100, description="Identificador del dispositivo móvil del chofer")


# =============================================================================
# HELPERS DE AUDITORÍA
# =============================================================================

def registrar_intento_stepup(
    db: Session,
    id_usuario: int,
    exito: bool,
    ip: str,
    metodo: str = "TOTP"
) -> None:
    """Registra en StepUpIntento para trazabilidad de seguridad y rate-limiting forense."""
    ip_limpia = "127.0.0.1"
    if ip and ip not in ("desconocido", "testclient"):
        cand = ip.split(":")[0].split("/")[0].strip()
        partes = cand.split(".")
        if len(partes) == 4 and all(p.isdigit() for p in partes):
            ip_limpia = cand
        elif ":" in cand:
            ip_limpia = cand
    try:
        sql = text("""
            INSERT INTO public."StepUpIntento" ("IdUsuario", "Fecha", "Exito", "Ip", "Metodo")
            VALUES (:usr, timezone('utc', now()), :exito, CAST(:ip AS INET), :metodo);
        """)
        db.execute(sql, {"usr": id_usuario, "exito": exito, "ip": ip_limpia, "metodo": metodo})
        db.flush()
    except Exception as e:
        logger.warning(f"No se pudo registrar StepUpIntento: {e}")


# =============================================================================
# ENDPOINTS
# =============================================================================

@FirmaRouter.post("/step-up")
@limiter.limit("5/minute")
def step_up_aal2(
    request: Request,
    datos: StepUpAal2Request,
    db: Session = Depends(get_db)
):
    """Re-autenticación con contraseña y segundo factor TOTP (AAL2) para oficina.

    Valida identidad fresca y emite un FirmaTicket de 10 minutos para el reporte y slot especificados.
    """
    ip_cliente = obtener_ip_cliente(request)

    # 1. Resolver IdUsuario preliminar para auditoría si existe en auth.users o Usuario
    correo_limpio = datos.correo.strip().lower()
    id_usr_potencial = None
    try:
        row_pre = db.execute(
            text("""
                SELECT u."IdUsuario"
                FROM public."Usuario" u
                LEFT JOIN auth.users a ON u."AuthUserId" = a.id
                WHERE LOWER(COALESCE(a.email, '')) = :ident OR u."AuthUserId"::text = :ident
                LIMIT 1;
            """),
            {"ident": correo_limpio}
        ).fetchone()
        if row_pre:
            id_usr_potencial = row_pre[0]
    except Exception:
        pass

    totp_service = TotpAuthService()

    try:
        resultado_mfa = totp_service.reautenticar_y_verificar_mfa(
            correo=datos.correo,
            password=datos.password,
            codigo_totp=datos.codigo_totp
        )
    except MfaNoConfiguradoException:
        if id_usr_potencial:
            registrar_intento_stepup(db, id_usr_potencial, False, ip_cliente, "TOTP")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "codigo": "MFA_NO_CONFIGURADO",
                "mensaje": "El usuario no tiene autenticación de dos factores configurada en el sistema."
            }
        )
    except MfaCredencialesInvalidasException:
        if id_usr_potencial:
            registrar_intento_stepup(db, id_usr_potencial, False, ip_cliente, "TOTP")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales o código MFA inválido"
        )

    # Resolver IdUsuario a partir del AuthUserId autenticado
    auth_user_id = resultado_mfa.get("usuario_auth_id")
    row_usr = None
    if auth_user_id:
        row_auth = db.execute(
            text('SELECT "IdUsuario", "IdEstadoUsuario" FROM public."Usuario" WHERE "AuthUserId" = :sub LIMIT 1;'),
            {"sub": auth_user_id}
        ).fetchone()
        if row_auth:
            row_usr = row_auth
    elif id_usr_potencial:
        row_usr = db.execute(
            text('SELECT "IdUsuario", "IdEstadoUsuario" FROM public."Usuario" WHERE "IdUsuario" = :u LIMIT 1;'),
            {"u": id_usr_potencial}
        ).fetchone()

    if not row_usr or row_usr[1] != 1:
        if row_usr:
            registrar_intento_stepup(db, row_usr[0], False, ip_cliente, "TOTP")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales o código MFA inválido"
        )

    id_usuario = row_usr[0]

    # 2. Registrar éxito de re-autenticación
    registrar_intento_stepup(db, id_usuario, True, ip_cliente, "TOTP")

    # 3. Emitir FirmaTicket vinculado a AAL2
    ticket_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=datos.id_reporte,
        sha256_esperado=datos.sha256_esperado,
        id_usuario=id_usuario,
        clave_slot=datos.clave_slot,
        tipo_ticket="STEP_UP",
        duracion_minutos=10
    )

    return {
        "mensaje": "Step-up completado exitosamente",
        "ticket": ticket_info["ticket"],
        "expira_en": ticket_info["expira_en"],
        "nivel": "AAL2",
        "clave_slot": ticket_info["clave_slot"]
    }


@FirmaRouter.post("/pin/configurar")
@limiter.limit("5/minute")
def configurar_pin_firma(
    request: Request,
    datos: ConfigurarPinRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Establece o actualiza el PIN de firma móvil del chofer autenticado (Argon2id)."""
    id_usuario = usuario_actual["IdUsuario"]
    id_rol = usuario_actual.get("IdRol")
    is_admin = usuario_actual.get("IsAdmin", False)

    # Permitir exclusivamente a rol Chofer/Repartidor (6) o Administrador
    if id_rol != 6 and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo los repartidores móviles y administradores pueden configurar PIN de firma."
        )

    try:
        PinFirmaService.configurar_pin(db, id_usuario, datos.pin)
    except PinFormatoInvalidoException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    return {"mensaje": "PIN de firma configurado exitosamente"}


@FirmaRouter.post("/step-up-movil")
@limiter.limit("10/minute")
def step_up_movil(
    request: Request,
    datos: StepUpMovilRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Re-autenticación móvil con PIN (Nivel REAUTH_PIN) para choferes en ruta."""
    id_usuario = usuario_actual["IdUsuario"]
    id_rol = usuario_actual.get("IdRol")
    is_admin = usuario_actual.get("IsAdmin", False)
    ip_cliente = obtener_ip_cliente(request)

    # Un token HS256 de chofer solo puede aspirar a REAUTH_PIN
    if id_rol != 6 and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Rol no autorizado para autenticación de firma móvil por PIN."
        )

    try:
        PinFirmaService.verificar_pin(db, id_usuario, datos.pin)
    except PinNoConfiguradoException as e:
        registrar_intento_stepup(db, id_usuario, False, ip_cliente, "PIN")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"codigo": "PIN_NO_CONFIGURADO", "mensaje": str(e)}
        )
    except PinBloqueadoException as e:
        registrar_intento_stepup(db, id_usuario, False, ip_cliente, "PIN")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"codigo": "PIN_BLOQUEADO", "mensaje": str(e)}
        )
    except PinInvalidoException as e:
        registrar_intento_stepup(db, id_usuario, False, ip_cliente, "PIN")
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"codigo": "PIN_INVALIDO", "mensaje": str(e), "intentos_restantes": e.intentos_restantes}
        )

    # Registrar éxito
    registrar_intento_stepup(db, id_usuario, True, ip_cliente, "PIN")

    # Emitir FirmaTicket (10 minutos de vigencia)
    ticket_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=datos.id_reporte,
        sha256_esperado=datos.sha256_esperado,
        id_usuario=id_usuario,
        clave_slot=datos.clave_slot,
        tipo_ticket="STEP_UP",
        id_dispositivo=datos.id_dispositivo,
        duracion_minutos=10
    )

    return {
        "mensaje": "Re-autenticación móvil con PIN exitosa",
        "ticket": ticket_info["ticket"],
        "expira_en": ticket_info["expira_en"],
        "nivel": "REAUTH_PIN",
        "clave_slot": ticket_info["clave_slot"]
    }


@FirmaRouter.post("/ticket-cliente")
@limiter.limit("20/minute")
def generar_ticket_cliente(
    request: Request,
    datos: TicketClienteRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Emite un ticket temporal (5 min) para captura de firma externa de cliente receptor en pantalla táctil."""
    id_chofer = usuario_actual["IdUsuario"]
    id_rol = usuario_actual.get("IdRol")
    is_admin = usuario_actual.get("IsAdmin", False)

    if id_rol != 6 and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo los repartidores en ruta pueden habilitar la captura de firma de cliente."
        )

    # Emisión de ticket de uso único para el cliente
    ticket_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=datos.id_reporte,
        sha256_esperado=datos.sha256_esperado,
        id_usuario=None,  # Cliente externo sin cuenta en ERP
        clave_slot="CLIENTE",
        tipo_ticket="EXTERNO",
        id_usuario_emisor=id_chofer,
        id_dispositivo=datos.id_dispositivo,
        duracion_minutos=5
    )

    return {
        "mensaje": "Ticket para firma de cliente generado exitosamente",
        "ticket": ticket_info["ticket"],
        "expira_en": ticket_info["expira_en"],
        "tipo": "EXTERNO",
        "clave_slot": "CLIENTE"
    }
