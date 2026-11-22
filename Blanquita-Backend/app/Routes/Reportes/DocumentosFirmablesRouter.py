"""Router para Gestión del Ciclo de Vida de Documentos Firmables.

Endpoints:
- POST /documentos-firmables: Generación, pre-creación de campos pyHanko, almacenamiento y alta en BD.
- GET /documentos-firmables/tipos: Catálogo de tipos de reporte autorizados para el rol del llamador.
- GET /documentos-firmables/{id}: Detalle del documento, estado, slots firmados/pendientes y versiones.
- GET /documentos-firmables/{id}/pdf: Descarga directa del binario PDF en su versión vigente.
"""
import os
import json
import uuid
import hashlib
import logging
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List, Tuple
from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, status, Query, Response, UploadFile, File, Request, Header
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Auth.Limiter import limiter
from app.utils.ClientIp import obtener_ip_cliente
from app.Constants.Roles import (
    ROL_OPERADOR,
    ROL_LIDER_INVENTARIO_PRODUCCION,
    ROL_GERENTE_GENERAL,
    ROL_CONTADOR,
    ROL_SUPERVISOR,
    ROL_CHOFER
)
from app.Reportes.Registro import (
    REGISTRO_REPORTES,
    obtener_configuracion_reporte,
    resolver_slots_dinamicos,
    construir_slots_geometria
)
from app.Reportes.LayoutFirmas import SlotFirma, serializar_slots
from app.Services.Firma.PdfFirmaService import PdfFirmaService, PdfFirmaException, CampoYaFirmadoError
from app.Services.Firma.StorageReportesService import StorageReportesService, STORAGE_BUCKET_FIRMAS, STORAGE_BUCKET_REPORTES
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService, AutorizacionFirmaException
from app.Services.Firma.PinFirmaService import PinFirmaService, PinException
from app.Services.Firma.CertificadoService import CertificadoService

logger = logging.getLogger(__name__)

DocumentosFirmablesRouter = APIRouter(
    prefix="/documentos-firmables",
    tags=["Gestión de Documentos Firmables"]
)

VERIFICADOR_URL_BASE = os.getenv("VERIFICADOR_URL_BASE", "https://blanquita-proyecto-grado.vercel.app").rstrip("/")


# =============================================================================
# MODELOS DE ENTRADA Y SALIDA
# =============================================================================

class CrearDocumentoFirmableRequest(BaseModel):
    tipo_reporte: str = Field(..., description="Identificador del tipo de reporte (ej. FLUJO_CAJA)")
    parametros: Dict[str, Any] = Field(default_factory=dict, description="Parámetros de filtrado específicos del reporte")
    id_sucursal: Optional[int] = Field(None, description="ID de la sucursal emisora (obligatorio en sedes fijas)")
    metadata_adicional: Optional[Dict[str, Any]] = Field(default_factory=dict, description="Metadatos auxiliares de contexto")


# =============================================================================
# 1. GENERAR Y DAR DE ALTA DOCUMENTO FIRMABLE
# =============================================================================

@DocumentosFirmablesRouter.post(
    "",
    status_code=status.HTTP_201_CREATED,
    summary="Genera un documento PDF firmable con campos AcroForm y almacenamiento inmutable"
)
def crear_documento_firmable(
    payload: CrearDocumentoFirmableRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    tipo_norm = payload.tipo_reporte.upper().strip()
    config = obtener_configuracion_reporte(tipo_norm)

    id_rol_usuario = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    roles_permitidos = config.get("roles_creadores", [])
    if id_rol_usuario not in roles_permitidos:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Rol {id_rol_usuario} no autorizado para generar reportes del tipo '{tipo_norm}'"
        )

    # Validación de AlcanceSucursal
    if not alcance.puede_ver_todas:
        if payload.id_sucursal is not None and not alcance.tiene_acceso_a_sucursal(payload.id_sucursal):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"No tiene permisos para emitir reportes en la sucursal #{payload.id_sucursal}"
            )
        id_sucursal_final = alcance.sucursal_efectiva or alcance.sucursal_asignada_defecto or 1
    else:
        id_sucursal_final = payload.id_sucursal or alcance.sucursal_efectiva or 1

    # Validar parámetros contra el esquema de negocio del reporte
    modelo_params = config.get("modelo_parametros")
    if modelo_params:
        try:
            modelo_params(**payload.parametros)
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Parámetros inválidos para '{tipo_norm}': {str(e)}"
            )

    generador_fn = config.get("generador")
    if not generador_fn:
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=f"El generador para '{tipo_norm}' aún no está implementado en esta fase"
        )

    # 1. Resolver slots dinámicamente desde ReporteTipoFirmante
    slots_db = resolver_slots_dinamicos(db, tipo_norm)
    layout_tipo = config.get("layout_tipo", "HOJA_FIRMAS")
    slots_geometria = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)

    # 2. Generar código de verificación criptográfico único
    codigo_verificacion = uuid.uuid4().hex[:16].upper()

    # 3. Generar el PDF base con la hoja de firmas
    try:
        pdf_crudo, slots_calibrados = generador_fn(
            db=db,
            parametros=payload.parametros,
            alcance=alcance,
            codigo_verificacion=codigo_verificacion,
            slots=slots_geometria
        )
    except Exception as e:
        logger.error(f"Error generando PDF para {tipo_norm}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error en la generación del documento PDF: {str(e)}"
        )

    # 4. Pre-crear campos AcroForm pyHanko vacíos en el PDF
    try:
        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_crudo, slots_calibrados)
    except Exception as e:
        logger.error(f"Error preparando campos pyHanko: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al preparar campos AcroForm en el PDF: {str(e)}"
        )

    # 5. Calcular SHA-256 del PDF base completo
    sha256_hash = hashlib.sha256(pdf_con_campos).hexdigest()

    # 6. Guardar en Supabase Storage bucket 'reportes-firmados'
    ahora = datetime.now(timezone.utc)
    ruta_storage = f"{tipo_norm}/{ahora.year}/{ahora.month:02d}/{codigo_verificacion}_base.pdf"

    subida_ok = StorageReportesService.subir_pdf(ruta_storage, pdf_con_campos)
    if not subida_ok:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Error al almacenar el archivo en Supabase Storage"
        )

    # 7. Persistir en base de datos con compensación (rollback) ante fallos
    id_reporte = uuid.uuid4()
    id_usuario_creador = int(usuario.get("id_usuario") or usuario.get("IdUsuario") or 1)

    slots_snapshot_json = [
        {
            "clave": s["clave"],
            "etiqueta": s["etiqueta"],
            "orden": s["orden"],
            "roles_permitidos": s["roles_permitidos"],
            "tipo_firmante": s.get("tipo_firmante", "USUARIO"),
            "nivel_autenticacion": s.get("nivel_autenticacion", "AAL2"),
            "obligatorio": s.get("obligatorio", True)
        }
        for s in slots_db
    ]

    # Calcular huella digital del contenido estructurado (B3)
    sha256_contenido = hashlib.sha256(
        json.dumps(payload.parametros, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()

    try:
        sql_insert_reporte = text("""
            INSERT INTO public."ReporteFirmable" (
                id,
                "TipoReporte",
                "ParametrosJson",
                "IdSucursal",
                "IdUsuarioCreador",
                "Estado",
                "VersionActual",
                "Sha256Actual",
                "Sha256Contenido",
                "PlantillaVersion",
                "CodigoVerificacion",
                "SlotsSnapshot",
                "FechaCreacion"
            ) VALUES (
                :id,
                :tipo,
                CAST(:params AS JSONB),
                :sucursal,
                :creador,
                'PENDIENTE_FIRMA',
                1,
                :sha256,
                :sha_contenido,
                '1.0.0',
                :codigo,
                CAST(:snapshot AS JSONB),
                timezone('utc', now())
            );
        """)
        db.execute(sql_insert_reporte, {
            "id": id_reporte,
            "tipo": tipo_norm,
            "params": json.dumps(payload.parametros, ensure_ascii=False),
            "sucursal": id_sucursal_final,
            "creador": id_usuario_creador,
            "sha256": sha256_hash,
            "sha_contenido": sha256_contenido,
            "codigo": codigo_verificacion,
            "snapshot": json.dumps(slots_snapshot_json, ensure_ascii=False)
        })

        sql_insert_version = text("""
            INSERT INTO public."ReporteFirmableVersion" (
                id,
                "IdReporteFirmable",
                "Version",
                "StoragePath",
                "Sha256",
                "FechaCreacion"
            ) VALUES (
                gen_random_uuid(),
                :id_rep,
                1,
                :path,
                :sha256,
                timezone('utc', now())
            );
        """)
        db.execute(sql_insert_version, {
            "id_rep": id_reporte,
            "path": ruta_storage,
            "sha256": sha256_hash
        })

        db.commit()
    except Exception as e:
        db.rollback()
        logger.critical(f"Fallo en transacción BD al crear ReporteFirmable. Ejecutando compensación en Storage: {e}")
        StorageReportesService.eliminar_pdf(ruta_storage)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error registrando el documento firmable en base de datos. Se ha compensado el almacenamiento: {str(e)}"
        )

    proximo_slot = slots_snapshot_json[0]["clave"] if slots_snapshot_json else None

    return {
        "id": str(id_reporte),
        "codigo_verificacion": codigo_verificacion,
        "tipo": tipo_norm,
        "estado": "PENDIENTE_FIRMA",
        "total_firmas_requeridas": len(slots_snapshot_json),
        "proximo_slot": proximo_slot,
        "url_verificacion": f"{VERIFICADOR_URL_BASE}/verificar-firma/{codigo_verificacion}",
        "sha256": sha256_hash,
        "sha256_contenido": sha256_contenido,
        "plantilla_version": "1.0.0"
    }


# =============================================================================
# 2. CATÁLOGO DE TIPOS DE REPORTE DISPONIBLES
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/tipos",
    summary="Lista los tipos de reporte que el usuario autenticado tiene autorización de emitir"
)
def listar_tipos_reporte(
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user)
):
    id_rol_usuario = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    tipos_autorizados = []

    for tipo, conf in REGISTRO_REPORTES.items():
        roles = conf.get("roles_creadores", [])
        if id_rol_usuario in roles:
            # Obtener cantidad de firmantes configurados en la matriz si existe
            try:
                firmantes = resolver_slots_dinamicos(db, tipo)
                conteo_firmantes = len(firmantes)
            except Exception:
                conteo_firmantes = 0

            modelo_p = conf.get("modelo_parametros")
            schema_params = modelo_p.model_json_schema() if modelo_p else {}

            tipos_autorizados.append({
                "tipo": tipo,
                "modulo": conf.get("modulo", "General"),
                "descripcion": conf.get("descripcion", ""),
                "layout_tipo": conf.get("layout_tipo", "HOJA_FIRMAS"),
                "roles_creadores": roles,
                "total_firmantes_configurados": conteo_firmantes,
                "parametros_schema": schema_params
            })

    return tipos_autorizados


# =============================================================================
# 3. DETALLE Y ESTADO DE UN DOCUMENTO FIRMABLE
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/{id}",
    summary="Obtiene el detalle, slots completados/pendientes y versiones de un documento firmable"
)
def obtener_detalle_documento(
    id: str,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato de ID inválido: '{id}'"
        )

    sql_reporte = text("""
        SELECT 
            rf.id,
            rf."TipoReporte",
            rf."ParametrosJson",
            rf."IdSucursal",
            rf."IdUsuarioCreador",
            rf."Estado",
            rf."VersionActual",
            rf."Sha256Actual",
            rf."Sha256Contenido",
            rf."PlantillaVersion",
            rf."CodigoVerificacion",
            rf."SlotsSnapshot",
            rf."FechaCreacion",
            rf."FechaCompletado",
            (COALESCE(u."PrimerNombre", '') || ' ' || COALESCE(u."ApellidoPaterno", '')) as "NombreCreador"
        FROM public."ReporteFirmable" rf
        JOIN public."Usuario" u ON rf."IdUsuarioCreador" = u."IdUsuario"
        WHERE rf.id = :id;
    """)
    row = db.execute(sql_reporte, {"id": reporte_uuid}).mappings().first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Documento firmable '{id}' no encontrado"
        )

    # Filtrar por AlcanceSucursal para prevenir IDOR
    alcance.validar_recurso(row["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    # Consultar auditoría de firmas completadas
    sql_firmas = text("""
        SELECT 
            fa.id,
            fa."OrdenFirma",
            fa."IdUsuario",
            fa."NombreFirmante",
            fa."CiFirmante",
            fa."IdRolAlFirmar",
            fa."EtiquetaSlot",
            fa."FirmadoEn",
            fa."MetodoAuth",
            fa."Aal",
            fa."TsaUsado"
        FROM public."FirmaReporteAuditoria" fa
        WHERE fa."IdReporteFirmable" = :id
        ORDER BY fa."OrdenFirma" ASC;
    """)
    firmas_rows = db.execute(sql_firmas, {"id": reporte_uuid}).mappings().fetchall()
    firmas_completadas = [dict(f) for f in firmas_rows]
    ordenes_firmados = {f["OrdenFirma"] for f in firmas_completadas}

    # Desglosar slots snapshot
    slots_snapshot = row["SlotsSnapshot"] if isinstance(row["SlotsSnapshot"], list) else []
    slots_estado = []
    for s in slots_snapshot:
        orden = s.get("orden", 1)
        firmado = orden in ordenes_firmados
        detalle_firma = next((f for f in firmas_completadas if f["OrdenFirma"] == orden), None)
        slots_estado.append({
            "clave": s.get("clave"),
            "etiqueta": s.get("etiqueta"),
            "orden": orden,
            "roles_permitidos": s.get("roles_permitidos", []),
            "firmado": firmado,
            "firmante": detalle_firma
        })

    # Consultar histórico de versiones
    sql_versiones = text("""
        SELECT 
            rv.id,
            rv."Version",
            rv."StoragePath",
            rv."Sha256",
            rv."FechaCreacion",
            rv."IdFirmaAuditoria"
        FROM public."ReporteFirmableVersion" rv
        WHERE rv."IdReporteFirmable" = :id
        ORDER BY rv."Version" ASC;
    """)
    versiones_rows = db.execute(sql_versiones, {"id": reporte_uuid}).mappings().fetchall()
    versiones = [dict(v) for v in versiones_rows]

    return {
        "id": str(row["id"]),
        "tipo_reporte": row["TipoReporte"],
        "parametros": row["ParametrosJson"],
        "id_sucursal": row["IdSucursal"],
        "creador": {
            "id": row["IdUsuarioCreador"],
            "nombre": row["NombreCreador"].strip() if row["NombreCreador"] else "Usuario"
        },
        "estado": row["Estado"],
        "version_actual": row["VersionActual"],
        "sha256_actual": row["Sha256Actual"],
        "sha256_contenido": row.get("Sha256Contenido"),
        "plantilla_version": row.get("PlantillaVersion", "1.0.0"),
        "codigo_verificacion": row["CodigoVerificacion"],
        "fecha_creacion": row["FechaCreacion"],
        "fecha_completado": row["FechaCompletado"],
        "slots": slots_estado,
        "versiones": versiones
    }


# =============================================================================
# 4. DESCARGA DEL PDF VIGENTE
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/{id}/pdf",
    summary="Descarga el contenido binario del PDF en su versión vigente"
)
def descargar_pdf_documento(
    id: str,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato de ID inválido: '{id}'"
        )

    sql = text("""
        SELECT 
            rf.id,
            rf."IdSucursal",
            rf."VersionActual",
            rf."CodigoVerificacion",
            rv."StoragePath",
            rv."Sha256"
        FROM public."ReporteFirmable" rf
        JOIN public."ReporteFirmableVersion" rv 
            ON rf.id = rv."IdReporteFirmable" AND rf."VersionActual" = rv."Version"
        WHERE rf.id = :id;
    """)
    row = db.execute(sql, {"id": reporte_uuid}).mappings().first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Documento firmable '{id}' no encontrado"
        )

    alcance.validar_recurso(row["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    storage_path = row["StoragePath"]
    pdf_bytes = StorageReportesService.descargar_pdf(storage_path)

    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El archivo PDF en '{storage_path}' no está disponible"
        )

    codigo_verif = row["CodigoVerificacion"]
    version = row["VersionActual"]
    nombre_archivo = f"{codigo_verif}_v{version}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={nombre_archivo}",
            "X-Reporte-Sha256": row["Sha256"],
            "X-Reporte-Version": str(version),
        }
    )


# =============================================================================
# MODELOS DE ENTRADA PARA FIRMA Y NEGATIVA (C2, C3)
# =============================================================================

class FirmarDocumentoRequest(BaseModel):
    ticket: str = Field(..., description="Ticket temporal emitido tras step-up / autenticación")
    clave_slot: str = Field(..., min_length=1, max_length=32, description="Clave de slot a firmar (ej. CONTABILIDAD)")
    hash_contenido_visto: str = Field(..., min_length=64, max_length=64, description="Hash SHA-256 del contenido estructurado visto por el usuario")
    id_dispositivo: Optional[str] = Field(None, max_length=100, description="Identificador único del dispositivo móvil")


class NegativaClienteRequest(BaseModel):
    ticket: str = Field(..., description="Ticket de entrega emitido por el chofer")
    motivo: str = Field(..., min_length=3, max_length=150, description="Motivo de rechazo de mercadería o negativa a firmar")
    observacion: Optional[str] = Field(None, max_length=500, description="Observaciones complementarias")
    id_dispositivo: Optional[str] = Field(None, max_length=100, description="Identificador del dispositivo móvil")


# =============================================================================
# HELPER DE HASH CRIPTOGRÁFICO DE AUDITORÍA V3 (Fase 5)
# =============================================================================

def generar_hash_auditoria_v3(
    id_reporte: str,
    secuencia: int,
    clave_slot: str,
    tipo_firmante: str,
    id_usuario: Optional[int],
    orden_firma: int,
    sha256_despues: str,
    hash_previo: Optional[str],
    firmado_en: datetime,
    texto_consentimiento: str,
    tipo_evento: str,
    sha256_contenido: Optional[str],
    base_autorizacion: str
) -> Tuple[str, str]:
    """Genera el hash SHA-256 determinista para el eslabón de auditoría según la especificación v3."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)
    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")

    usr_str = str(id_usuario) if (id_usuario is not None and str(id_usuario).strip()) else "EXTERNO"
    hash_prev = hash_previo or ""
    sha_cont = sha256_contenido or ""

    payload = (
        f"v3:{id_reporte}:{secuencia}:{clave_slot}:{tipo_firmante}:{usr_str}:{orden_firma}:"
        f"{sha256_despues}:{hash_prev}:{fecha_iso}:{texto_consentimiento}:{tipo_evento}:"
        f"{sha_cont}:{base_autorizacion}"
    )
    calc_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return calc_hash, fecha_iso


# =============================================================================
# C2. POST /documentos-firmables/{id}/firmar
# =============================================================================

@DocumentosFirmablesRouter.post(
    "/{id}/firmar",
    summary="Estampa y registra la firma digital e incremental de un slot (C2)"
)
@limiter.limit("20/minute")
def firmar_documento(
    id: str,
    request: Request,
    datos: FirmarDocumentoRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Ejecuta el flujo transaccional y criptográfico de firma sobre un slot."""
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato de ID inválido: '{id}'"
        )

    clave_slot_norm = datos.clave_slot.upper().strip()

    # 1. Bloqueo atómico SELECT ... FOR UPDATE sobre ReporteFirmable
    sql_lock = text("""
        SELECT 
            rf.id,
            rf."TipoReporte",
            rf."IdSucursal",
            rf."Estado",
            rf."VersionActual",
            rf."Sha256Actual",
            rf."Sha256Contenido",
            rf."CodigoVerificacion",
            rf."SlotsSnapshot"
        FROM public."ReporteFirmable" rf
        WHERE rf.id = :id
        FOR UPDATE;
    """)
    row = db.execute(sql_lock, {"id": reporte_uuid}).mappings().first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Documento firmable '{id}' no encontrado"
        )

    alcance.validar_recurso(row["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    # 2. Idempotencia ante reintentos de red: si el slot ya fue firmado, responder 200
    sql_check_slot = text("""
        SELECT "OrdenFirma", "ClaveSlot", "FirmadoEn", "Sha256Despues", "HashRegistro"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id AND "ClaveSlot" = :slot;
    """)
    slot_ya_firmado = db.execute(sql_check_slot, {"id": reporte_uuid, "slot": clave_slot_norm}).mappings().first()
    if slot_ya_firmado:
        logger.info(f"Reintento de red detectado: Slot '{clave_slot_norm}' ya firmado en reporte {id}. Retornando versión existente.")
        return {
            "mensaje": "Firma ya registrada previamente (idempotente)",
            "id": str(reporte_uuid),
            "clave_slot": clave_slot_norm,
            "version_actual": row["VersionActual"],
            "sha256_actual": row["Sha256Actual"],
            "estado": row["Estado"],
            "reintento_idempotente": True
        }

    # 3. Validar estado del documento
    if row["Estado"] != "PENDIENTE_FIRMA":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"El documento se encuentra en estado '{row['Estado']}' y no admite más firmas."
        )

    # 4. Validar integridad del contenido visto (B3)
    sha_contenido_bd = row.get("Sha256Contenido")
    if sha_contenido_bd and datos.hash_contenido_visto.lower().strip() != sha_contenido_bd.lower().strip():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="El contenido del reporte cambió mientras revisaba (el hash de contenido visto difiere del registrado)."
        )

    # 5. Localizar slot en SlotsSnapshot
    slots_snapshot = row["SlotsSnapshot"] if isinstance(row["SlotsSnapshot"], list) else []
    slot_target = next((s for s in slots_snapshot if s["clave"].upper() == clave_slot_norm), None)
    if not slot_target:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El slot '{clave_slot_norm}' no existe en la configuración de este documento."
        )

    # 6. Validar precedencia de grupos
    orden_actual = slot_target.get("orden", 1)
    sql_firmados = text("""
        SELECT "ClaveSlot", "OrdenFirma"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id AND "TipoEvento" IN ('FIRMA', 'NEGATIVA');
    """)
    firmados_set = {f["ClaveSlot"] for f in db.execute(sql_firmados, {"id": reporte_uuid}).mappings().fetchall()}

    for s in slots_snapshot:
        if s.get("orden", 1) < orden_actual and s.get("obligatorio", True):
            if s["clave"] not in firmados_set:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"No se puede firmar el slot '{clave_slot_norm}': el turno corresponde a '{s['clave']}' del grupo precedente."
                )

    # 7. Validar restricción de unicidad de firmante (un usuario no puede firmar dos slots)
    id_usuario = int(usuario["IdUsuario"])
    tipo_firmante = slot_target.get("tipo_firmante", "USUARIO")

    if tipo_firmante == "USUARIO":
        sql_usuario_ya_firmo = text("""
            SELECT "ClaveSlot" FROM public."FirmaReporteAuditoria"
            WHERE "IdReporteFirmable" = :id AND "IdUsuario" = :uid;
        """)
        firma_previa = db.execute(sql_usuario_ya_firmo, {"id": reporte_uuid, "uid": id_usuario}).mappings().first()
        if firma_previa:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Segregación de funciones: El usuario {id_usuario} ya ha estampado su firma en el slot '{firma_previa['ClaveSlot']}' de este documento."
            )

    # 8. Validar autorización unificada (B2)
    id_rol_usuario = int(usuario.get("IdRol", 0))
    is_admin = bool(usuario.get("IsAdmin", False))
    _, base_autorizacion = AutorizacionFirmaService.validar_autorizacion_firma(
        db=db,
        id_usuario=id_usuario,
        tipo_reporte=row["TipoReporte"],
        clave_slot=clave_slot_norm,
        id_rol=id_rol_usuario,
        is_admin=is_admin,
        tipo_firmante=tipo_firmante
    )

    # 9. Validar y consumir Ticket (atómico)
    TicketFirmaService.validar_y_consumir_ticket(
        db=db,
        raw_token=datos.ticket,
        id_reporte=str(reporte_uuid),
        sha256_actual=row["Sha256Actual"],
        clave_slot=clave_slot_norm,
        id_usuario_firmante=id_usuario if tipo_firmante == "USUARIO" else None
    )

    # 10. Descargar versión actual del PDF
    sql_ver = text("""
        SELECT "StoragePath" FROM public."ReporteFirmableVersion"
        WHERE "IdReporteFirmable" = :id AND "Version" = :ver;
    """)
    ver_actual_row = db.execute(sql_ver, {"id": reporte_uuid, "ver": row["VersionActual"]}).mappings().first()
    if not ver_actual_row:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"No se encontró la versión {row['VersionActual']} del documento para aplicar la firma."
        )

    pdf_bytes_actual = StorageReportesService.descargar_pdf(ver_actual_row["StoragePath"])
    if not pdf_bytes_actual:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="El archivo binario del documento actual no está disponible en Storage."
        )

    # 11. Obtener imagen de firma si corresponde a USUARIO
    imagen_firma_bytes = None
    if tipo_firmante == "USUARIO":
        sql_sig_img = text("""
            SELECT "StoragePath" FROM public."FirmaUsuario"
            WHERE "IdUsuario" = :uid AND "Activa" = TRUE;
        """)
        sig_img_row = db.execute(sql_sig_img, {"uid": id_usuario}).mappings().first()
        if sig_img_row:
            imagen_firma_bytes = StorageReportesService.descargar_archivo(
                STORAGE_BUCKET_FIRMAS, sig_img_row["StoragePath"]
            )

    # Construir geometría del slot
    slot_obj = SlotFirma(
        clave=clave_slot_norm,
        orden=slot_target.get("orden", 1),
        etiqueta=slot_target.get("etiqueta", clave_slot_norm),
        pagina=1,  # pyHanko busca el campo por nombre Firma_{clave}
        x=50,
        y=100,
        ancho=160,
        alto=65
    )

    datos_firmante = {
        "nombre": f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or "Firmante ERP",
        "ci": usuario.get("Ci", ""),
        "rol": usuario.get("RolNombre") or slot_target.get("etiqueta", ""),
        "tipo_firmante": tipo_firmante,
        "codigo_verificacion": row["CodigoVerificacion"]
    }

    # 12. Firmar incrementalmente con pyHanko en memoria
    tsa_url = os.getenv("TSA_URL") or None
    try:
        nuevo_pdf_bytes, meta_firma = PdfFirmaService.firmar_incremental(
            pdf_bytes=pdf_bytes_actual,
            slot=slot_obj,
            imagen_firma_bytes=imagen_firma_bytes,
            datos_firmante=datos_firmante,
            tsa_url=tsa_url
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo en el estampado criptográfico pyHanko: {str(e)}"
        )

    sha256_nuevo = hashlib.sha256(nuevo_pdf_bytes).hexdigest()
    nueva_version = row["VersionActual"] + 1
    nueva_ruta_storage = f"reportes/{row['TipoReporte']}/{reporte_uuid}_v{nueva_version}.pdf"

    # 13. Subir nueva versión a Storage ANTES de comitear en BD
    subida_ok = StorageReportesService.subir_pdf(nueva_ruta_storage, nuevo_pdf_bytes)
    if not subida_ok:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Fallo al subir la nueva versión firmada a Supabase Storage."
        )

    # 14. Insertar en BD con compensación garantizada ante errores
    try:
        # Consultar secuencia y hash previo
        sql_sec = text("""
            SELECT 
                COALESCE(MAX("Secuencia"), 0) + 1 as prox_sec,
                (SELECT "HashRegistro" FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id ORDER BY "Secuencia" DESC LIMIT 1) as prev_hash
            FROM public."FirmaReporteAuditoria"
            WHERE "IdReporteFirmable" = :id;
        """)
        sec_res = db.execute(sql_sec, {"id": reporte_uuid}).mappings().first()
        proxima_sec = int(sec_res["prox_sec"])
        hash_previo = sec_res["prev_hash"]

        ahora_utc = datetime.now(timezone.utc)
        texto_consentimiento = "Doy conformidad formal y firmo digitalmente este documento en el sistema ERP Blanquita."

        hash_registro, _ = generar_hash_auditoria_v3(
            id_reporte=str(reporte_uuid),
            secuencia=proxima_sec,
            clave_slot=clave_slot_norm,
            tipo_firmante=tipo_firmante,
            id_usuario=id_usuario if tipo_firmante == "USUARIO" else None,
            orden_firma=slot_target.get("orden", 1),
            sha256_despues=sha256_nuevo,
            hash_previo=hash_previo,
            firmado_en=ahora_utc,
            texto_consentimiento=texto_consentimiento,
            tipo_evento="FIRMA",
            sha256_contenido=sha_contenido_bd,
            base_autorizacion=base_autorizacion
        )

        audit_uuid = uuid.uuid4()
        sql_audit = text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion"
            ) VALUES (
                :id, :id_rep, :sec, :orden, :slot,
                :tfirmante, :uid, :nombre, :ci,
                :id_rol, :etiqueta, :fecha, :sha_antes,
                :sha_despues, :hprev, :hreg, 3,
                :consentimiento, :metodo, :aal, :tsa,
                'FIRMA', :sha_cont, :base_auth
            );
        """)
        db.execute(sql_audit, {
            "id": audit_uuid,
            "id_rep": reporte_uuid,
            "sec": proxima_sec,
            "orden": slot_target.get("orden", 1),
            "slot": clave_slot_norm,
            "tfirmante": tipo_firmante,
            "uid": id_usuario if tipo_firmante == "USUARIO" else None,
            "nombre": datos_firmante["nombre"],
            "ci": datos_firmante["ci"],
            "id_rol": id_rol_usuario,
            "etiqueta": slot_target.get("etiqueta", clave_slot_norm),
            "fecha": ahora_utc,
            "sha_antes": row["Sha256Actual"],
            "sha_despues": sha256_nuevo,
            "hprev": hash_previo,
            "hreg": hash_registro,
            "consentimiento": texto_consentimiento,
            "metodo": meta_firma.get("metodo_auth", "AAL2"),
            "aal": "aal2" if tipo_firmante == "USUARIO" else "aal1",
            "tsa": meta_firma.get("tsa_usado", False),
            "sha_cont": sha_contenido_bd,
            "base_auth": base_autorizacion
        })

        sql_ver_ins = text("""
            INSERT INTO public."ReporteFirmableVersion" (
                id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "IdFirmaAuditoria", "FechaCreacion"
            ) VALUES (
                gen_random_uuid(), :id_rep, :ver, :path, :sha, :aid, :fecha
            );
        """)
        db.execute(sql_ver_ins, {
            "id_rep": reporte_uuid,
            "ver": nueva_version,
            "path": nueva_ruta_storage,
            "sha": sha256_nuevo,
            "aid": audit_uuid,
            "fecha": ahora_utc
        })

        # Evaluar si todos los slots fueron cubiertos
        total_slots = len(slots_snapshot)
        firmados_cnt = db.execute(text("""
            SELECT count(*) FROM public."FirmaReporteAuditoria"
            WHERE "IdReporteFirmable" = :id AND "TipoEvento" IN ('FIRMA', 'NEGATIVA');
        """), {"id": reporte_uuid}).scalar()

        nuevo_estado = "FIRMADO" if firmados_cnt >= total_slots else "PENDIENTE_FIRMA"

        db.execute(text("""
            UPDATE public."ReporteFirmable"
            SET "VersionActual" = :ver,
                "Sha256Actual" = :sha,
                "Estado" = :estado,
                "FechaCompletado" = (CASE WHEN :estado = 'FIRMADO' THEN timezone('utc', now()) ELSE NULL END)
            WHERE id = :id;
        """), {
            "ver": nueva_version,
            "sha": sha256_nuevo,
            "estado": nuevo_estado,
            "id": reporte_uuid
        })

        db.commit()
    except Exception as e:
        db.rollback()
        logger.critical(f"Fallo en BD al persistir firma. Ejecutando compensación en Storage: {e}")
        StorageReportesService.eliminar_pdf(nueva_ruta_storage)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo al registrar la firma en base de datos. Se ejecutó compensación en Storage: {str(e)}"
        )

    logger.info(f"Firma completada exitosamente en documento {id}, slot '{clave_slot_norm}', v{nueva_version}")
    return {
        "mensaje": "Firma digital estampada y registrada exitosamente",
        "id": str(reporte_uuid),
        "clave_slot": clave_slot_norm,
        "version_actual": nueva_version,
        "sha256_actual": sha256_nuevo,
        "estado": nuevo_estado,
        "tsa_usado": meta_firma.get("tsa_usado", False),
        "hash_auditoria": hash_registro
    }


# =============================================================================
# C3. POST /documentos-firmables/{id}/negativa-cliente
# =============================================================================

@DocumentosFirmablesRouter.post(
    "/{id}/negativa-cliente",
    summary="Registra negativa de firma o entrega no conforme por parte del cliente (C3)"
)
@limiter.limit("20/minute")
def registrar_negativa_cliente(
    id: str,
    request: Request,
    datos: NegativaClienteRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Estampa la marca visual de rechazo y avanza el flujo del reporte."""
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Formato de ID inválido: '{id}'")

    sql_lock = text("""
        SELECT rf.id, rf."TipoReporte", rf."IdSucursal", rf."Estado", rf."VersionActual",
               rf."Sha256Actual", rf."Sha256Contenido", rf."CodigoVerificacion", rf."SlotsSnapshot"
        FROM public."ReporteFirmable" rf
        WHERE rf.id = :id
        FOR UPDATE;
    """)
    row = db.execute(sql_lock, {"id": reporte_uuid}).mappings().first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Documento '{id}' no encontrado")

    alcance.validar_recurso(row["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    # Validar y consumir ticket de chofer
    TicketFirmaService.validar_y_consumir_ticket(
        db=db,
        raw_token=datos.ticket,
        id_reporte=str(reporte_uuid),
        sha256_actual=row["Sha256Actual"],
        clave_slot="CLIENTE"
    )

    sql_ver = text("""
        SELECT "StoragePath" FROM public."ReporteFirmableVersion"
        WHERE "IdReporteFirmable" = :id AND "Version" = :ver;
    """)
    ver_row = db.execute(sql_ver, {"id": reporte_uuid, "ver": row["VersionActual"]}).mappings().first()
    pdf_actual_bytes = StorageReportesService.descargar_pdf(ver_row["StoragePath"])

    # Estampar sello visual de negativa usando PdfFirmaService
    slot_cliente = SlotFirma(
        clave="CLIENTE",
        orden=1,
        etiqueta="Receptor Mercadería",
        pagina=1,
        x=50,
        y=100,
        ancho=160,
        alto=65
    )

    datos_negativa = {
        "nombre": f"ENTREGA RECHAZADA - {datos.motivo}",
        "ci": usuario.get("Ci", ""),
        "rol": "Cliente Rehúsa Firmar",
        "tipo_firmante": "EXTERNO",
        "codigo_verificacion": row["CodigoVerificacion"]
    }

    nuevo_pdf_bytes, meta_firma = PdfFirmaService.firmar_incremental(
        pdf_bytes=pdf_actual_bytes,
        slot=slot_cliente,
        imagen_firma_bytes=None,
        datos_firmante=datos_negativa,
        tsa_url=None
    )

    sha256_nuevo = hashlib.sha256(nuevo_pdf_bytes).hexdigest()
    nueva_version = row["VersionActual"] + 1
    nueva_ruta_storage = f"reportes/{row['TipoReporte']}/{reporte_uuid}_v{nueva_version}.pdf"

    StorageReportesService.subir_pdf(nueva_ruta_storage, nuevo_pdf_bytes)

    try:
        sql_sec = text("""
            SELECT 
                COALESCE(MAX("Secuencia"), 0) + 1 as prox_sec,
                (SELECT "HashRegistro" FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id ORDER BY "Secuencia" DESC LIMIT 1) as prev_hash
            FROM public."FirmaReporteAuditoria"
            WHERE "IdReporteFirmable" = :id;
        """)
        sec_res = db.execute(sql_sec, {"id": reporte_uuid}).mappings().first()
        proxima_sec = int(sec_res["prox_sec"])
        hash_previo = sec_res["prev_hash"]

        ahora_utc = datetime.now(timezone.utc)
        texto_consentimiento = f"Constancia de disconformidad: {datos.motivo}. Obs: {datos.observacion or 'Ninguna'}"

        base_auth = f"DISPOSITIVO:{datos.id_dispositivo or 'MOVIL'}"

        hash_reg, _ = generar_hash_auditoria_v3(
            id_reporte=str(reporte_uuid),
            secuencia=proxima_sec,
            clave_slot="CLIENTE",
            tipo_firmante="EXTERNO",
            id_usuario=None,
            orden_firma=1,
            sha256_despues=sha256_nuevo,
            hash_previo=hash_previo,
            firmado_en=ahora_utc,
            texto_consentimiento=texto_consentimiento,
            tipo_evento="NEGATIVA",
            sha256_contenido=row.get("Sha256Contenido"),
            base_autorizacion=base_auth
        )

        audit_uuid = uuid.uuid4()
        sql_audit = text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion"
            ) VALUES (
                :id, :id_rep, :sec, 1, 'CLIENTE',
                'EXTERNO', NULL, :nombre, :ci,
                :id_rol, 'Receptor Mercadería', :fecha, :sha_antes,
                :sha_despues, :hprev, :hreg, 3,
                :consentimiento, 'TICKET_EXTERNO', 'aal1', FALSE,
                'NEGATIVA', :sha_cont, :base_auth
            );
        """)
        db.execute(sql_audit, {
            "id": audit_uuid,
            "id_rep": reporte_uuid,
            "sec": proxima_sec,
            "nombre": f"Cliente No Conforme: {datos.motivo}",
            "ci": usuario.get("Ci", ""),
            "id_rol": int(usuario.get("IdRol", 0)),
            "fecha": ahora_utc,
            "sha_antes": row["Sha256Actual"],
            "sha_despues": sha256_nuevo,
            "hprev": hash_previo,
            "hreg": hash_reg,
            "consentimiento": texto_consentimiento,
            "sha_cont": row.get("Sha256Contenido"),
            "base_auth": base_auth
        })

        sql_ver_ins = text("""
            INSERT INTO public."ReporteFirmableVersion" (
                id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "IdFirmaAuditoria", "FechaCreacion"
            ) VALUES (
                gen_random_uuid(), :id_rep, :ver, :path, :sha, :aid, :fecha
            );
        """)
        db.execute(sql_ver_ins, {
            "id_rep": reporte_uuid,
            "ver": nueva_version,
            "path": nueva_ruta_storage,
            "sha": sha256_nuevo,
            "aid": audit_uuid,
            "fecha": ahora_utc
        })

        db.execute(text("""
            UPDATE public."ReporteFirmable"
            SET "VersionActual" = :ver, "Sha256Actual" = :sha
            WHERE id = :id;
        """), {"ver": nueva_version, "sha": sha256_nuevo, "id": reporte_uuid})

        db.commit()
    except Exception as e:
        db.rollback()
        StorageReportesService.eliminar_pdf(nueva_ruta_storage)
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Fallo al registrar negativa: {e}")

    return {
        "mensaje": "Constancia de entrega no conforme registrada exitosamente",
        "id": str(reporte_uuid),
        "motivo": datos.motivo,
        "version_actual": nueva_version,
        "sha256_actual": sha256_nuevo
    }


# =============================================================================
# C4. POST /documentos-firmables/verificar-pdf
# =============================================================================

@DocumentosFirmablesRouter.post(
    "/verificar-pdf",
    summary="Valida la integridad criptográfica PAdES de un archivo PDF subido (C4)"
)
@limiter.limit("20/minute")
async def verificar_pdf_subido(
    request: Request,
    file: UploadFile = File(..., description="Documento PDF a validar")
):
    """Extrae las firmas con pyHanko y emite un dictamen completo de validez criptográfica."""
    pdf_bytes = await file.read()
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El archivo proporcionado no es un documento PDF válido (%PDF- magic bytes ausentes)."
        )

    try:
        reportes_firmas = PdfFirmaService.verificar_pdf(pdf_bytes)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Fallo analizando la estructura criptográfica del PDF: {str(e)}"
        )

    total = len(reportes_firmas)
    todas_validas = total > 0 and all(f["valido"] and f["intacto"] for f in reportes_firmas)

    return {
        "valido": todas_validas,
        "total_firmas_detectadas": total,
        "firmas": reportes_firmas,
        "sha256_archivo": hashlib.sha256(pdf_bytes).hexdigest(),
        "diagnostico": (
            "Documento íntegro y auténtico con todas sus firmas digitales válidas."
            if todas_validas else
            ("No se encontraron firmas digitales en el documento." if total == 0 else "Se detectaron firmas inválidas o adulteraciones.")
        )
    }


# =============================================================================
# C4. GET /v/{codigo_verificacion} (Verificador Público Mínimo)
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/v/{codigo_verificacion}",
    summary="Verificación pública mínima por código QR o enlace directo (C4)"
)
@limiter.limit("30/minute")
def verificador_publico_minimo(
    codigo_verificacion: str,
    request: Request,
    db: Session = Depends(get_db)
):
    """Devuelve diagnóstico de autenticidad sin exponer datos sensibles del negocio ni el PDF."""
    codigo_limpio = codigo_verificacion.strip().upper()

    sql_doc = text("""
        SELECT id, "TipoReporte", "Estado", "FechaCreacion", "FechaCompletado", "Sha256Actual", "VersionActual"
        FROM public."ReporteFirmable"
        WHERE UPPER("CodigoVerificacion") = :codigo;
    """)
    doc = db.execute(sql_doc, {"codigo": codigo_limpio}).mappings().first()
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Código de verificación '{codigo_limpio}' no encontrado o inválido."
        )

    sql_firmas = text("""
        SELECT "Secuencia", "NombreFirmante", "EtiquetaSlot", "FirmadoEn", "TipoEvento", "TsaUsado", "HashPrevio", "HashRegistro"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id
        ORDER BY "Secuencia" ASC;
    """)
    firmas = db.execute(sql_firmas, {"id": doc["id"]}).mappings().fetchall()

    # Validar integridad de la cadena de hashes
    cadena_integra = True
    prev_hash = None
    for f in firmas:
        if f["HashPrevio"] != prev_hash and f["Secuencia"] > 1:
            cadena_integra = False
        prev_hash = f["HashRegistro"]

    firmantes_resumen = [
        {
            "nombre": f["NombreFirmante"],
            "cargo": f["EtiquetaSlot"],
            "fecha": f["FirmadoEn"].isoformat() if f["FirmadoEn"] else None,
            "evento": f["TipoEvento"],
            "tsa": f["TsaUsado"]
        }
        for f in firmas
    ]

    accept = request.headers.get("accept", "").lower()
    if "text/html" in accept:
        # Respuesta HTML responsive corporativa para visitas desde navegador móvil/escritorio
        estado_badge = (
            '<span style="background:#22c55e;color:#fff;padding:4px 10px;border-radius:12px;font-weight:bold;">FIRMADO Y VÁLIDO</span>'
            if doc["Estado"] == "FIRMADO" else
            '<span style="background:#eab308;color:#000;padding:4px 10px;border-radius:12px;font-weight:bold;">EN PROCESO DE FIRMA</span>'
        )
        filas_html = "".join([
            f"<tr><td style='padding:8px;border-bottom:1px solid #e5e7eb;'>{f['nombre']}</td>"
            f"<td style='padding:8px;border-bottom:1px solid #e5e7eb;'>{f['cargo']}</td>"
            f"<td style='padding:8px;border-bottom:1px solid #e5e7eb;'>{f['fecha'] or '-'}</td></tr>"
            for f in firmantes_resumen
        ]) or "<tr><td colspan='3' style='padding:8px;text-align:center;'>Pendiente de firmas</td></tr>"

        html_content = f"""<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verificador Oficial de Documentos – Papelera Blanquita</title>
    <style>
        body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }}
        .card {{ max-width: 580px; margin: 30px auto; background: #ffffff; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); padding: 24px; border: 1px solid #e2e8f0; }}
        h1 {{ font-size: 1.25rem; color: #0f172a; margin-top: 0; }}
        table {{ width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 0.9rem; }}
        th {{ background: #f1f5f9; text-align: left; padding: 8px; font-weight: 600; }}
        .hash {{ font-family: monospace; font-size: 0.75rem; background: #f1f5f9; padding: 4px 8px; border-radius: 4px; word-break: break-all; }}
    </style>
</head>
<body>
    <div class="card">
        <h1>Verificación de Autenticidad Digital</h1>
        <p><strong>Papelera Blanquita S.R.L.</strong> – Sistema Integral ERP</p>
        <p><strong>Código de Verificación:</strong> {codigo_limpio}</p>
        <p><strong>Tipo de Reporte:</strong> {doc['TipoReporte']}</p>
        <p><strong>Estado:</strong> {estado_badge}</p>
        <p><strong>Cadena Criptográfica:</strong> {'Integra y Conforme' if cadena_integra else 'Observada'}</p>
        <p><strong>Huella SHA-256 Vigente:</strong></p>
        <div class="hash">{doc['Sha256Actual']}</div>
        <h3>Firmantes Certificados</h3>
        <table>
            <thead>
                <tr><th>Nombre</th><th>Cargo / Rol</th><th>Fecha (UTC)</th></tr>
            </thead>
            <tbody>
                {filas_html}
            </tbody>
        </table>
    </div>
</body>
</html>"""
        return HTMLResponse(content=html_content)

    return {
        "codigo_verificacion": codigo_limpio,
        "tipo_reporte": doc["TipoReporte"],
        "estado": doc["Estado"],
        "version_actual": doc["VersionActual"],
        "sha256_actual": doc["Sha256Actual"],
        "cadena_criptografica_integra": cadena_integra,
        "fecha_creacion": doc["FechaCreacion"].isoformat() if doc["FechaCreacion"] else None,
        "fecha_completado": doc["FechaCompletado"].isoformat() if doc["FechaCompletado"] else None,
        "firmantes": firmantes_resumen
    }


# =============================================================================
# C5. GET /documentos-firmables/{id}/evidencia
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/{id}/evidencia",
    summary="Paquete probatorio forense y cadena de custodia del documento (C5)"
)
def obtener_paquete_evidencia(
    id: str,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Genera el paquete de evidencia probatoria con hashes v3 y trazabilidad completa."""
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Formato de ID inválido: '{id}'")

    sql_doc = text("""
        SELECT rf.id, rf."TipoReporte", rf."IdSucursal", rf."Estado", rf."VersionActual",
               rf."Sha256Actual", rf."Sha256Contenido", rf."PlantillaVersion",
               rf."CodigoVerificacion", rf."FechaCreacion", rf."FechaCompletado"
        FROM public."ReporteFirmable" rf
        WHERE rf.id = :id;
    """)
    doc = db.execute(sql_doc, {"id": reporte_uuid}).mappings().first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Documento '{id}' no encontrado")

    alcance.validar_recurso(doc["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    # Auditoría
    sql_audit = text("""
        SELECT 
            fa.id,
            fa."Secuencia",
            fa."OrdenFirma",
            fa."ClaveSlot",
            fa."TipoFirmante",
            fa."IdUsuario",
            fa."NombreFirmante",
            fa."CiFirmante",
            fa."IdRolAlFirmar",
            fa."EtiquetaSlot",
            fa."FirmadoEn",
            fa."Sha256Antes",
            fa."Sha256Despues",
            fa."HashPrevio",
            fa."HashRegistro",
            COALESCE(fa."VersionFormatoHash", 3) as "VersionFormatoHash",
            fa."TipoEvento",
            fa."Sha256Contenido",
            fa."BaseAutorizacion",
            fa."MetodoAuth",
            fa."Aal",
            fa."TsaUsado"
        FROM public."FirmaReporteAuditoria" fa
        WHERE fa."IdReporteFirmable" = :id
        ORDER BY fa."Secuencia" ASC;
    """)
    firmas = [dict(r) for r in db.execute(sql_audit, {"id": reporte_uuid}).mappings().fetchall()]

    # Versiones
    sql_ver = text("""
        SELECT rv.id, rv."Version", rv."StoragePath", rv."Sha256", rv."FechaCreacion", rv."IdFirmaAuditoria"
        FROM public."ReporteFirmableVersion" rv
        WHERE rv."IdReporteFirmable" = :id
        ORDER BY rv."Version" ASC;
    """)
    versiones = [dict(r) for r in db.execute(sql_ver, {"id": reporte_uuid}).mappings().fetchall()]

    # Verificar cadena de custodia
    cadena_valida = True
    prev_h = None
    for f in firmas:
        if f["HashPrevio"] != prev_h and f["Secuencia"] > 1:
            cadena_valida = False
        prev_h = f["HashRegistro"]

    return {
        "id_documento": str(doc["id"]),
        "tipo_reporte": doc["TipoReporte"],
        "codigo_verificacion": doc["CodigoVerificacion"],
        "estado": doc["Estado"],
        "version_actual": doc["VersionActual"],
        "sha256_actual": doc["Sha256Actual"],
        "sha256_contenido": doc.get("Sha256Contenido"),
        "plantilla_version": doc.get("PlantillaVersion", "1.0.0"),
        "fecha_creacion": doc["FechaCreacion"].isoformat() if doc["FechaCreacion"] else None,
        "fecha_completado": doc["FechaCompletado"].isoformat() if doc["FechaCompletado"] else None,
        "resumen_forense": {
            "total_eventos_auditoria": len(firmas),
            "total_versiones": len(versiones),
            "cadena_hashes_integra": cadena_valida,
            "formato_hash_utilizado": "v3 (Fase 5)"
        },
        "cadena_auditoria": firmas,
        "versiones": versiones
    }
