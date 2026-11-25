"""Router para Elevación de Privilegios (Step-Up), Gestión de PIN y Emisión de Tickets de Firma.

Endpoints:
- POST /firma/step-up: Re-autenticación con contraseña y TOTP (Nivel AAL2) para oficina/gerencia.
- POST /firma/pin/configurar: Alta o cambio de PIN (Argon2id) para choferes móviles.
- POST /firma/step-up-movil: Re-autenticación con PIN (Nivel REAUTH_PIN) para choferes en campo.
- POST /firma/ticket-cliente: Emisión de ticket de un solo uso (Nivel CAPTURA_EXTERNA) para cliente receptor.
"""
import logging
import io
import uuid
import hashlib
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Request, Response, UploadFile, File, Form, Header, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import text
from PIL import Image

logger = logging.getLogger(__name__)

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.Auth.Limiter import limiter, clave_usuario_sin_ip
from app.utils.ClientIp import obtener_ip_cliente
from app.Constants.Roles import ROL_GERENTE_GENERAL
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
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException
from app.Services.Firma.StorageReportesService import StorageReportesService, STORAGE_BUCKET_FIRMAS
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService, AutorizacionFirmaException
from app.Services.Firma.CertificadoService import CertificadoService
from app.Services.Usuario.AuditService import AuditService

CertificadoFirmaService = CertificadoService

FirmaRouter = APIRouter(prefix="/firma", tags=["Firma Digital y Step-Up"])
seguridad = HTTPBearer()


# =============================================================================
# MODELOS DE ENTRADA Y SALIDA
# =============================================================================

class StepUpAal2Request(BaseModel):
    correo: Optional[str] = Field(None, max_length=150, description="Correo electrónico corporativo")
    password: Optional[str] = Field(None, description="Contraseña de la cuenta")
    contrasena: Optional[str] = Field(None, description="Alias para contraseña")
    codigo_totp: Optional[str] = Field(None, description="Código de 6 dígitos del autenticador TOTP")
    id_reporte: Optional[str] = Field(None, description="UUID del reporte a firmar (opcional en registro de firma)")
    sha256_esperado: Optional[str] = Field(None, description="Huella SHA-256 del PDF en el cliente (opcional)")
    clave_slot: Optional[str] = Field(None, max_length=32, description="Clave de slot en mayúsculas (ej. GERENCIA_GENERAL)")


class ConfigurarPinRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6, description="PIN numérico de 4 a 6 dígitos")


class RestablecerPinAdminRequest(BaseModel):
    id_usuario: int = Field(..., description="ID del usuario repartidor/chofer")
    pin: str = Field(..., min_length=4, max_length=6, description="Nuevo PIN numérico de 4 a 6 dígitos")
    motivo: Optional[str] = Field("Configuración / Restablecimiento administrativo de PIN móvil", description="Motivo del cambio para auditoría")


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
@limiter.limit("5/minute", key_func=clave_usuario_sin_ip)
def step_up_aal2(
    request: Request,
    datos: StepUpAal2Request,
    db: Session = Depends(get_db)
):
    """Re-autenticación con contraseña y segundo factor TOTP (AAL2) para oficina.

    Valida identidad fresca y emite un FirmaTicket de 10 minutos para el reporte y slot especificados.
    """
    ip_cliente = obtener_ip_cliente(request)

    password_efectivo = datos.password or datos.contrasena
    if not password_efectivo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"codigo": "PASSWORD_REQUERIDO", "mensaje": "Se requiere la contraseña para re-autenticación."}
        )

    # 1. Resolver correo si no fue enviado en el cuerpo
    correo_limpio = (datos.correo or "").strip().lower()
    auth_header = request.headers.get("authorization") or request.headers.get("Authorization")
    if not correo_limpio and auth_header and auth_header.startswith("Bearer "):
        try:
            from app.Auth.Jwt import verificar_token
            payload = verificar_token(auth_header.split(" ")[1])
            correo_limpio = (payload.get("email") or payload.get("correo") or "").strip().lower()
            if not correo_limpio:
                correo_limpio = (payload.get("sub") or "").strip().lower()
        except Exception:
            pass

    if not correo_limpio:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"codigo": "CORREO_REQUERIDO", "mensaje": "Se requiere el correo corporativo del usuario."}
        )

    # Si no se envió código TOTP, requerir MFA con HTTP 403 claro
    if not datos.codigo_totp or not datos.codigo_totp.strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "codigo": "MFA_REQUERIDO",
                "mensaje": "Se requiere autenticación de dos factores (MFA). Por favor ingresa tu código TOTP o configúralo en /contador/seguridad/mfa."
            }
        )

    id_usr_potencial = None
    try:
        if auth_header and auth_header.startswith("Bearer "):
            from app.Auth.Jwt import verificar_token
            pl = verificar_token(auth_header.split(" ")[1])
            id_usr_potencial = pl.get("IdUsuario") or (pl.get("app_metadata") or {}).get("IdUsuario")
        if not id_usr_potencial:
            row_pre = db.execute(
                text('SELECT u."IdUsuario" FROM public."Usuario" u WHERE u."AuthUserId"::text = :ident LIMIT 1;'),
                {"ident": correo_limpio}
            ).fetchone()
            if row_pre:
                id_usr_potencial = row_pre[0]
    except Exception:
        db.rollback()

    totp_service = TotpAuthService()

    try:
        resultado_mfa = totp_service.reautenticar_y_verificar_mfa(
            correo=correo_limpio,
            password=password_efectivo,
            codigo_totp=datos.codigo_totp.strip()
        )
    except MfaNoConfiguradoException:
        if id_usr_potencial:
            registrar_intento_stepup(db, id_usr_potencial, False, ip_cliente, "TOTP")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "codigo": "MFA_REQUERIDO",
                "mensaje": "Primero configura tu autenticador en Mi perfil → Seguridad"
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

    # 3. Emitir FirmaTicket vinculado a AAL2 (NULL en documento/hash cuando es REGISTRO_FIRMA)
    clave_slot = (datos.clave_slot or "REGISTRO_FIRMA").upper().strip()
    id_rep = datos.id_reporte if (datos.id_reporte and datos.id_reporte != "00000000-0000-0000-0000-000000000000") else None
    sha_esp = datos.sha256_esperado if id_rep else None

    if id_rep:
        row_rep = db.execute(
            text('SELECT "TipoReporte", "IdSucursal", "SlotsSnapshot" FROM public."ReporteFirmable" WHERE id = :id'),
            {"id": id_rep}
        ).mappings().first()
        if row_rep:
            row_u = db.execute(
                text('SELECT "IdRol", "IsAdmin", "IdSucursal" FROM public."Usuario" WHERE "IdUsuario" = :uid'),
                {"uid": id_usuario}
            ).mappings().first()
            slots_snap = row_rep["SlotsSnapshot"] if isinstance(row_rep["SlotsSnapshot"], list) else []
            slot_cfg = next((s for s in slots_snap if str(s.get("clave", "")).upper() == clave_slot), {})
            AutorizacionFirmaService.validar_autorizacion_firma(
                db=db,
                id_usuario=id_usuario,
                tipo_reporte=row_rep["TipoReporte"],
                clave_slot=clave_slot,
                id_rol=int(row_u["IdRol"]) if row_u else 0,
                is_admin=bool(row_u["IsAdmin"]) if row_u else False,
                tipo_firmante=slot_cfg.get("tipo_firmante", "USUARIO"),
                id_sucursal_doc=row_rep["IdSucursal"],
                id_sucursal_usuario=row_u["IdSucursal"] if row_u else None,
            )

    ticket_info = TicketFirmaService.emitir_ticket(
        db=db,
        id_reporte=id_rep,
        sha256_esperado=sha_esp,
        id_usuario=id_usuario,
        clave_slot=clave_slot,
        tipo_ticket="USUARIO",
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
@limiter.limit("5/minute", key_func=clave_usuario_sin_ip)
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


@FirmaRouter.post("/pin/restablecer")
@limiter.limit("5/minute", key_func=clave_usuario_sin_ip)
def restablecer_pin_repartidor(
    request: Request,
    datos: RestablecerPinAdminRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Permite a roles autorizados (Admin, Gerente Rol 3, Supervisor Rol 5) configurar o restablecer el PIN de un repartidor."""
    id_operador = usuario_actual["IdUsuario"]
    id_rol_operador = usuario_actual.get("IdRol")
    is_admin = usuario_actual.get("IsAdmin", False)

    if not is_admin and id_rol_operador not in (3, 5):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo administradores, gerencia y supervisores pueden restablecer el PIN de un repartidor."
        )

    fila_target = db.execute(
        text('SELECT "IdUsuario", "PrimerNombre", "ApellidoPaterno", "IdRol" FROM public."Usuario" WHERE "IdUsuario" = :uid LIMIT 1;'),
        {"uid": datos.id_usuario}
    ).fetchone()

    if not fila_target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Usuario {datos.id_usuario} no encontrado.")

    if fila_target[3] != 6 and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La configuración de PIN móvil solo aplica a usuarios con rol Agente de Reparto."
        )

    try:
        PinFirmaService.configurar_pin(db, datos.id_usuario, datos.pin)
    except PinFormatoInvalidoException as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    ip_cliente = obtener_ip_cliente(request)
    registrar_intento_stepup(db, datos.id_usuario, True, ip_cliente, "PIN")

    try:
        AuditService.registrar_evento(
            db=db,
            id_usuario=id_operador,
            accion="RESTABLECER_PIN_MOVIL",
            modulo="SEGURIDAD_ROLES",
            detalle=f"PIN restablecido para {fila_target[1]} {fila_target[2]} (ID {datos.id_usuario}). Motivo: {datos.motivo}"
        )
    except Exception:
        pass

    return {
        "codigo": "EXITO",
        "mensaje": f"PIN configurado correctamente para {fila_target[1]} {fila_target[2]}",
        "id_usuario": datos.id_usuario
    }


@FirmaRouter.post("/pin/verificar")
@limiter.limit("5/minute", key_func=clave_usuario_sin_ip)
def verificar_pin_chofer(
    request: Request,
    datos: ConfigurarPinRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Verifica el PIN del chofer con rate limit estricto de 5/min por usuario sin IP."""
    id_usuario = usuario_actual["IdUsuario"]
    ip_cliente = obtener_ip_cliente(request)
    try:
        PinFirmaService.verificar_pin(db, id_usuario, datos.pin)
        registrar_intento_stepup(db, id_usuario, True, ip_cliente, "PIN")
        return {"valido": True, "mensaje": "PIN verificado correctamente"}
    except PinBloqueadoException as e:
        registrar_intento_stepup(db, id_usuario, False, ip_cliente, "PIN")
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=str(e))
    except (PinInvalidoException, PinNoConfiguradoException) as e:
        registrar_intento_stepup(db, id_usuario, False, ip_cliente, "PIN")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e))


@FirmaRouter.post("/step-up-movil")
@limiter.limit("5/minute", key_func=clave_usuario_sin_ip)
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
        tipo_ticket="USUARIO",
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
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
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


# =============================================================================
# MODELO PARA ADMINISTRACIÓN DE PERMISOS (B2)
# =============================================================================

class OtorgarPermisoRequest(BaseModel):
    id_usuario: int = Field(..., description="ID del usuario al que se otorga o deniega el permiso")
    tipo_reporte: Optional[str] = Field(None, max_length=100, description="Tipo de reporte específico o None para todos")
    clave_slot: Optional[str] = Field(None, max_length=32, description="Clave de slot específica o None para todos")
    accion: str = Field(default="FIRMAR", description="Acción: CREAR | FIRMAR | VER")
    efecto: str = Field(default="PERMITIR", description="Efecto: PERMITIR | DENEGAR")
    motivo: Optional[str] = Field(None, max_length=255, description="Justificación del permiso")
    ticket: Optional[str] = Field(None, description="Ticket de elevación AAL2 del Gerente")


# =============================================================================
# C1. REGISTRO DE FIRMA PERSONAL MANUSCRITA DE USUARIO
# =============================================================================

@FirmaRouter.post("/registrar-firma")
@limiter.limit("10/minute")
async def registrar_firma_personal(
    request: Request,
    file: UploadFile = File(..., description="Archivo de imagen de la firma (PNG o JPEG)"),
    ticket: Optional[str] = Form(None, description="Ticket de elevación AAL2 reciente"),
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Registra y normaliza la imagen de firma manuscrita de un usuario corporativo (C1).

    Validaciones:
    - Autenticación AAL2 o ticket step-up válido.
    - Magic bytes reales: solo PNG (\x89PNG\r\n\x1a\n) o JPEG (\xff\xd8\xff).
    - Dimensiones máximas: 1200x600 px.
    - Peso máximo: 500 KB.
    - Normalización con Pillow: despoja metadatos EXIF, garantiza canal RGBA limpio.
    - Sube a bucket firmas-usuarios con path {id_usuario}/{uuid}.png.
    - Persiste en FirmaUsuario con Activa=True (desactiva las anteriores del usuario).
    """
    id_usuario = int(usuario_actual["IdUsuario"])

    # 1. Validar elevación AAL2 o Ticket Step-Up
    es_aal2 = (usuario_actual.get("aal") == "aal2")
    if ticket:
        try:
            TicketFirmaService.validar_y_consumir_ticket_stepup(
                db=db,
                raw_token=ticket,
                id_usuario=id_usuario,
                clave_slot="REGISTRO_FIRMA"
            )
            es_aal2 = True
        except TicketException as te:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"codigo": "TICKET_INVALIDO", "mensaje": str(te)}
            )

    if not es_aal2:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Se requiere elevación de privilegios con MFA AAL2 reciente o ticket válido para registrar firmas."
        )

    # 2. Leer contenido y validar tamaño
    contenido_bytes = await file.read()
    if len(contenido_bytes) > 500 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El archivo excede el tamaño máximo permitido de 500 KB ({len(contenido_bytes)} bytes recibidos)."
        )

    # 3. Validar Magic Bytes reales
    es_png = contenido_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    es_jpeg = contenido_bytes.startswith(b"\xff\xd8\xff")
    if not (es_png or es_jpeg):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato de archivo inválido por firma binaria (magic bytes). Solo se admiten archivos PNG o JPEG reales."
        )

    # 4. Decodificar y normalizar con Pillow (sin EXIF, RGBA limpio)
    try:
        img_raw = Image.open(io.BytesIO(contenido_bytes))
        img_raw.load()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se pudo procesar la imagen de firma: {str(e)}"
        )

    ancho, alto = img_raw.size
    if ancho > 1200 or alto > 600:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Las dimensiones de la imagen ({ancho}x{alto} px) exceden el máximo permitido de 1200x600 px."
        )

    # Normalizar a RGBA sin EXIF
    img_rgba = img_raw.convert("RGBA")
    clean_canvas = Image.new("RGBA", (ancho, alto), (255, 255, 255, 0))
    clean_canvas.paste(img_rgba, (0, 0), img_rgba)

    buf_salida = io.BytesIO()
    clean_canvas.save(buf_salida, format="PNG", optimize=True)
    png_normalizado = buf_salida.getvalue()

    sha256_firma = hashlib.sha256(png_normalizado).hexdigest()
    firma_uuid = uuid.uuid4()
    ruta_storage = f"{id_usuario}/{firma_uuid}.png"

    # 5. Subir a Supabase Storage bucket 'firmas-usuarios'
    subida_ok = StorageReportesService.subir_archivo(
        bucket=STORAGE_BUCKET_FIRMAS,
        ruta_destino=ruta_storage,
        contenido_bytes=png_normalizado,
        content_type="image/png"
    )
    if not subida_ok:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Fallo al persistir la imagen de firma en el almacenamiento seguro."
        )

    # 6. Transacción atómica en FirmaUsuario
    try:
        # Desactivar firmas activas previas
        db.execute(text("""
            UPDATE public."FirmaUsuario"
            SET "Activa" = FALSE
            WHERE "IdUsuario" = :uid AND "Activa" = TRUE;
        """), {"uid": id_usuario})

        # Insertar nueva firma
        sql_ins = text("""
            INSERT INTO public."FirmaUsuario" (
                id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto", "Origen", "Version", "Activa", "FechaCreacion"
            )
            VALUES (
                :id, :uid, :path, :sha, :w, :h, 'imagen', 1, TRUE, timezone('utc', now())
            )
            RETURNING id, "FechaCreacion";
        """)
        nueva_fila = db.execute(sql_ins, {
            "id": firma_uuid,
            "uid": id_usuario,
            "path": ruta_storage,
            "sha": sha256_firma,
            "w": ancho,
            "h": alto
        }).mappings().first()
        db.commit()
    except Exception as e:
        db.rollback()
        StorageReportesService.eliminar_archivo(STORAGE_BUCKET_FIRMAS, ruta_storage)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo al registrar la firma en base de datos. Se compensó el almacenamiento: {str(e)}"
        )

    logger.info(f"Firma registrada exitosamente para usuario {id_usuario}: {firma_uuid}")
    return {
        "mensaje": "Firma personal registrada y activada exitosamente",
        "id": str(nueva_fila["id"]),
        "sha256": sha256_firma,
        "storage_path": ruta_storage,
        "ancho": ancho,
        "alto": alto,
        "fecha_creacion": nueva_fila["FechaCreacion"]
    }


@FirmaRouter.get("/mi-firma", summary="Consulta el estado de la firma personal y certificado del usuario (B3.a)")
def obtener_mi_firma(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Consulta la firma manuscrita activa y estado del certificado del usuario en sesión (B3.a)."""
    id_usuario = int(usuario_actual["IdUsuario"])
    id_rol = int(usuario_actual.get("IdRol", 0))

    sql = text("""
        SELECT id, "StoragePath", "Sha256", "Ancho", "Alto", "FechaCreacion"
        FROM public."FirmaUsuario"
        WHERE "IdUsuario" = :uid AND "Activa" = TRUE
        ORDER BY "FechaCreacion" DESC
        LIMIT 1;
    """)
    fila = db.execute(sql, {"uid": id_usuario}).mappings().first()

    nombre_completo = f"{usuario_actual.get('PrimerNombre', '')} {usuario_actual.get('ApellidoPaterno', '')}".strip()
    ci = str(usuario_actual.get("Ci", ""))
    estado_cert = "vigente"
    valido_hasta = None

    try:
        cert_service = CertificadoService.get_instance()
        if cert_service.not_valid_after <= datetime.now(timezone.utc):
            estado_cert = "vencido"
        valido_hasta = cert_service.not_valid_after.isoformat()
    except Exception as e:
        logger.warning(f"No se pudo consultar certificado para usuario {id_usuario}: {e}")

    if not fila:
        return {
            "tiene_firma": False,
            "id": None,
            "sha256": None,
            "fecha_creacion": None,
            "url_firma": None,
            "estado_certificado": estado_cert,
            "certificado_valido_hasta": valido_hasta,
            "requiere_mfa": id_rol in (3, 4)
        }

    return {
        "tiene_firma": True,
        "id": str(fila["id"]),
        "sha256": fila["Sha256"],
        "fecha_creacion": fila["FechaCreacion"].isoformat() if hasattr(fila["FechaCreacion"], "isoformat") else str(fila["FechaCreacion"]),
        "url_firma": "/api/firma/mi-firma/imagen",
        "ancho": fila["Ancho"],
        "alto": fila["Alto"],
        "estado_certificado": estado_cert,
        "certificado_valido_hasta": valido_hasta,
        "requiere_mfa": id_rol in (3, 4)
    }


@FirmaRouter.get("/mi-firma/imagen", summary="Descarga la imagen de firma del usuario autenticado (B3.a)")
def obtener_imagen_mi_firma(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Descarga de forma segura y autenticada la imagen de la firma personal activa."""
    id_usuario = int(usuario_actual["IdUsuario"])
    sql = text("""
        SELECT "StoragePath"
        FROM public."FirmaUsuario"
        WHERE "IdUsuario" = :uid AND "Activa" = TRUE
        ORDER BY "FechaCreacion" DESC
        LIMIT 1;
    """)
    fila = db.execute(sql, {"uid": id_usuario}).mappings().first()
    if not fila:
        raise HTTPException(status_code=404, detail="El usuario no tiene una firma activa registrada")

    img_bytes = StorageReportesService.descargar_archivo(STORAGE_BUCKET_FIRMAS, fila["StoragePath"])
    if not img_bytes:
        raise HTTPException(status_code=404, detail="No se encontró la imagen de la firma en el almacenamiento")

    from fastapi.responses import Response
    return Response(
        content=img_bytes,
        media_type="image/png",
        headers={
            "Cache-Control": "private, no-cache, no-store, must-revalidate",
            "Content-Disposition": 'inline; filename="mi_firma.png"'
        }
    )


# =============================================================================
# ENDPOINTS DE ADMINISTRACIÓN DE PERMISOS GRANULARES DE FIRMA (B2)
# =============================================================================

@FirmaRouter.get("/permisos", summary="Lista los permisos granulares de firma (solo Gerencia)")
@FirmaRouter.get("/admin/permisos", summary="Alias administrativo para listar permisos de firma")
@FirmaRouter.get("/admin/permisos-firma", summary="Alias panel para listar permisos de firma")
def listar_permisos_firma(
    id_usuario: Optional[int] = Query(None, description="Filtrar por ID de usuario"),
    incluir_revocados: bool = Query(False, description="Incluir permisos revocados"),
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Lista los permisos granulares de firma registrados en PermisoFirmaUsuario."""
    id_rol = int(usuario_actual.get("IdRol", 0))
    is_admin = usuario_actual.get("IsAdmin", False)

    if id_rol != ROL_GERENTE_GENERAL and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo Gerencia General o Administradores pueden consultar la matriz de permisos de firma."
        )

    return AutorizacionFirmaService.listar_permisos(db, id_usuario, incluir_revocados)


@FirmaRouter.post("/permisos", summary="Otorga o deniega un permiso granular de firma (solo Gerencia AAL2)")
@FirmaRouter.post("/admin/permisos", summary="Alias administrativo para otorgar permisos de firma")
@FirmaRouter.post("/admin/permisos-firma", summary="Alias panel para otorgar permisos de firma")
def otorgar_permiso_firma(
    request: Request,
    datos: OtorgarPermisoRequest,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Crea un permiso granular en PermisoFirmaUsuario con control estricto de segregación y auditoría."""
    id_rol = int(usuario_actual.get("IdRol", 0))
    is_admin = usuario_actual.get("IsAdmin", False)

    if id_rol != ROL_GERENTE_GENERAL and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo Gerencia General o Administradores pueden otorgar permisos de firma."
        )

    admin_id = int(usuario_actual["IdUsuario"])

    # Validar AAL2
    es_aal2 = (usuario_actual.get("aal") == "aal2")
    if datos.ticket:
        thash = hashlib.sha256(datos.ticket.strip().encode("utf-8")).hexdigest()
        sql_t = text("""
            SELECT id, "Expira", "Usado"
            FROM public."FirmaTicket"
            WHERE "TokenHash" = :thash AND "IdUsuario" = :uid
            FOR UPDATE;
        """)
        t_row = db.execute(sql_t, {"thash": thash, "uid": admin_id}).mappings().first()
        if t_row and not t_row["Usado"]:
            ahora = datetime.now(timezone.utc)
            exp = t_row["Expira"]
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if ahora <= exp:
                db.execute(text('UPDATE public."FirmaTicket" SET "Usado" = TRUE WHERE id = :tid;'), {"tid": t_row["id"]})
                es_aal2 = True

    if not es_aal2:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Se requiere elevación de privilegios con MFA AAL2 reciente o ticket válido para administrar permisos de firma."
        )

    # Otorgar permiso con regla de no auto-otorgarse
    res = AutorizacionFirmaService.otorgar_permiso(
        db=db,
        id_usuario=datos.id_usuario,
        tipo_reporte=datos.tipo_reporte,
        clave_slot=datos.clave_slot,
        accion=datos.accion,
        efecto=datos.efecto,
        otorgado_por=admin_id,
        motivo=datos.motivo
    )

    # Auditoría
    try:
        AuditService(db).RegistrarAccion(
            id_usuario=admin_id,
            accion=f"OTORGAR_PERMISO_{datos.efecto}",
            tabla="PermisoFirmaUsuario",
            id_registro=res["id_permiso"],
            detalles=res
        )
    except Exception as e:
        logger.warning(f"Error registrando auditoría de permiso: {e}")

    return {
        "mensaje": f"Permiso de firma {datos.efecto} registrado exitosamente",
        "permiso": res
    }


@FirmaRouter.delete("/permisos/{id}", summary="Revoca un permiso granular de firma (solo Gerencia AAL2)")
@FirmaRouter.delete("/admin/permisos/{id}", summary="Alias administrativo para revocar permisos de firma")
@FirmaRouter.delete("/admin/permisos-firma/{id}", summary="Alias panel para revocar permisos de firma")
def revocar_permiso_firma(
    id: int,
    motivo: Optional[str] = Query(None, description="Motivo de la revocación"),
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Revoca un permiso granular existente en PermisoFirmaUsuario."""
    id_rol = int(usuario_actual.get("IdRol", 0))
    is_admin = usuario_actual.get("IsAdmin", False)

    if id_rol != ROL_GERENTE_GENERAL and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo Gerencia General o Administradores pueden revocar permisos de firma."
        )

    admin_id = int(usuario_actual["IdUsuario"])

    exito = AutorizacionFirmaService.revocar_permiso(
        db=db,
        id_permiso=id,
        revocado_por=admin_id,
        motivo=motivo
    )

    if not exito:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Permiso de firma #{id} no encontrado o ya revocado."
        )

    # Auditoría
    try:
        AuditService(db).RegistrarAccion(
            id_usuario=admin_id,
            accion="REVOCAR_PERMISO_FIRMA",
            tabla="PermisoFirmaUsuario",
            id_registro=id,
            detalles={"id_permiso": id, "motivo": motivo}
        )
    except Exception as e:
        logger.warning(f"Error registrando auditoría de revocación: {e}")

    return {
        "mensaje": f"Permiso de firma #{id} revocado exitosamente",
        "id_permiso": id
    }


# =============================================================================
# CONSENTIMIENTO OFICIAL DE FIRMA (B2)
# =============================================================================

@FirmaRouter.get(
    "/consentimiento",
    summary="Obtiene el texto oficial y versión del consentimiento para firma (B2)"
)
def obtener_texto_consentimiento(
    tipo: str = Query("USUARIO", regex="^(USUARIO|EXTERNO)$", description="Tipo de firmante: USUARIO o EXTERNO")
):
    """Devuelve el texto exacto e inmutable del consentimiento informado que debe mostrar la UI."""
    if tipo == "EXTERNO":
        return {
            "tipo": "EXTERNO",
            "version": "1.0",
            "texto": "Doy conformidad formal en calidad de cliente/receptor externo y autorizo la captura y estampado de mi rúbrica manuscrita en este documento del sistema ERP Papelera Blanquita."
        }
    return {
        "tipo": "USUARIO",
        "version": "1.0",
        "texto": "Doy conformidad formal y firmo digitalmente este documento en el sistema ERP Blanquita, asumiendo la autoría y responsabilidad del contenido registrado en mi rol oficial."
    }


# =============================================================================
# ESTADO DEL SERVICIO DE FIRMA (A7) - Monitoreo público mínimo sin secretos
# =============================================================================

@FirmaRouter.get(
    "/estado-servicio",
    summary="Estado de salud mínimo del servicio de firma para monitoreo",
    status_code=status.HTTP_200_OK
)
def obtener_estado_servicio_firma(response: Response):
    """Devuelve estado de salud mínimo ({'estado': 'OK' | 'ERROR'}) sin huella ni subject sensible.
    
    Apto para sondas externas de disponibilidad (health checks / uptime).
    Si el certificado no está disponible o falla, responde HTTP 503 con {'estado': 'ERROR'}.
    """
    from datetime import datetime, timezone
    from app.Services.Firma.CertificadoService import CertificadoService, CertificadoException
    try:
        cert_srv = CertificadoService.get_instance()
        ahora = datetime.now(timezone.utc)
        if cert_srv.not_valid_before <= ahora <= cert_srv.not_valid_after:
            return {"estado": "OK"}
        else:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return {"estado": "ERROR"}
    except Exception:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"estado": "ERROR"}


# =============================================================================
# ESTADO DEL CERTIFICADO CORPORATIVO (A4/A7) - Solo rol 3 (Gerencia General)
# =============================================================================

@FirmaRouter.get(
    "/admin/estado-certificado",
    summary="Estado de validez del certificado corporativo interno (solo rol 3)"
)
def obtener_estado_certificado_admin(
    usuario: dict = Depends(get_current_user)
):
    """Devuelve metadatos públicos de validez del certificado corporativo sin ningún secreto."""
    if int(usuario.get("IdRol", 0)) != 3:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: únicamente el Gerente General (rol 3) puede consultar el estado del certificado corporativo."
        )

    from datetime import datetime, timezone
    from app.Services.Firma.CertificadoService import CertificadoService, CertificadoException
    try:
        cert_srv = CertificadoService.get_instance()
        ahora = datetime.now(timezone.utc)
        vencimiento = cert_srv.not_valid_after
        dias_restantes = max(0, (vencimiento - ahora).days)
        vigente = cert_srv.not_valid_before <= ahora <= vencimiento

        # Serializar subject legible
        subject_str = cert_srv.certificate.subject.rfc4514_string()

        return {
            "cargado": True,
            "subject": subject_str,
            "huella_sha256": cert_srv.huella_sha256,
            "vencimiento": vencimiento.isoformat(),
            "dias_restantes": dias_restantes,
            "vigente": vigente,
        }
    except CertificadoException as ce:
        return {
            "cargado": False,
            "subject": None,
            "huella_sha256": None,
            "vencimiento": None,
            "dias_restantes": 0,
            "vigente": False,
            "mensaje": f"Certificado corporativo no disponible: {str(ce)}"
        }
