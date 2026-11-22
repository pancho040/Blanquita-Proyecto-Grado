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
from typing import Optional, Dict, Any, List
from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, status, Query, Response
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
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
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.StorageReportesService import StorageReportesService

logger = logging.getLogger(__name__)

DocumentosFirmablesRouter = APIRouter(
    prefix="/documentos-firmables",
    tags=["Gestión de Documentos Firmables"]
)

VERIFICADOR_URL_BASE = os.getenv("VERIFICADOR_URL_BASE", "https://erp.papelerablanquita.com").rstrip("/")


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

    id_rol_usuario = int(usuario.get("id_rol") or 0)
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
    id_usuario_creador = int(usuario.get("id_usuario") or 1)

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
        "sha256": sha256_hash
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
    id_rol_usuario = int(usuario.get("id_rol") or 0)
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
