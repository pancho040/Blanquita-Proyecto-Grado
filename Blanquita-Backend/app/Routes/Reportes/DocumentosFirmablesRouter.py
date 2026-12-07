"""Router para Gestión del Ciclo de Vida de Documentos Firmables.

Endpoints:
- POST /documentos-firmables: Generación, pre-creación de campos pyHanko, almacenamiento y alta en BD.
- GET /documentos-firmables/tipos: Catálogo de tipos de reporte autorizados para el rol del llamador.
- GET /documentos-firmables/{id}: Detalle del documento, estado, slots firmados/pendientes y versiones.
- GET /documentos-firmables/{id}/pdf: Descarga directa del binario PDF en su versión vigente.
"""
import os
import io
import re
import time
import html
import zipfile
import json
import uuid
import secrets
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
from app.Auth.Limiter import limiter, clave_usuario_sin_ip
from app.utils.ClientIp import obtener_ip_cliente
from app.Constants.Branding import (
    BRAND_PRIMARY,
    BRAND_PRIMARY_DARK,
    DANGER,
    DANGER_BG,
    DANGER_BORDER,
    RAZON_SOCIAL,
    SLATE_100,
    SLATE_200,
    SLATE_50,
    SLATE_600,
    SLATE_700,
    SLATE_900,
    SUCCESS,
    SUCCESS_BG,
    SUCCESS_BORDER,
    WARNING,
    WARNING_BG,
    WARNING_BORDER,
    WHITE,
)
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
    construir_slots_geometria,
    validar_acceso_modulo_reporte,
    obtener_tipos_por_modulo,
)
from app.Reportes.LayoutFirmas import SlotFirma, serializar_slots
from app.Services.Firma.PdfFirmaService import PdfFirmaService, PdfFirmaException, CampoYaFirmadoError
from app.Services.Firma.StorageReportesService import StorageReportesService, STORAGE_BUCKET_FIRMAS, STORAGE_BUCKET_REPORTES
from app.Services.Firma.TicketFirmaService import TicketFirmaService, TicketException
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService, AutorizacionFirmaException
from app.Services.Firma.PinFirmaService import PinFirmaService, PinException
from app.Services.Firma.CertificadoService import CertificadoService, CertificadoException
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError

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

    # D2: Validación de tamaño máximo del snapshot ParametrosJson (512 KB)
    params_bytes = json.dumps(payload.parametros, ensure_ascii=False).encode("utf-8")
    if len(params_bytes) > 512 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"El tamaño del snapshot ParametrosJson ({len(params_bytes)/1024:.1f} KB) supera el límite máximo permitido de 512 KB."
        )

    # B2: Validación de estado final de entidad (PLANILLA exige estado CONSOLIDADA)
    if tipo_norm == "PLANILLA":
        id_plan = payload.parametros.get("id_planilla") or payload.parametros.get("id_planilla_sueldo")
        if not id_plan:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Para emitir el reporte firmable PLANILLA se requiere especificar 'id_planilla' en los parámetros."
            )
        # Consultar la tabla oficial de nómina Planilla
        sql_plan = text('''
            SELECT 
                CASE 
                    WHEN "Aprobada" = true THEN 'CONSOLIDADA'
                    ELSE 'BORRADOR'
                END as "Estado"
            FROM public."Planilla"
            WHERE "IdPlanilla" = :id;
        ''')
        try:
            plan_row = db.execute(sql_plan, {"id": id_plan}).mappings().first()
        except Exception:
            plan_row = None
        if not plan_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se encontró la planilla de sueldo #{id_plan}."
            )
        estado_plan = str(plan_row["Estado"]).strip().upper()
        if estado_plan != "CONSOLIDADA":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"La planilla #{id_plan} se encuentra en estado '{estado_plan}'. Solo se puede emitir documento firmable sobre planillas en estado CONSOLIDADA."
            )

    # B2: Validación de estado final para CIERRE_RUTA (ruta cerrada)
    elif tipo_norm == "CIERRE_RUTA":
        id_asig = payload.parametros.get("id_asignacion") or payload.parametros.get("id_asignacion_ruta") or payload.parametros.get("id_ruta")
        if not id_asig:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Para emitir el reporte firmable CIERRE_RUTA se requiere especificar 'id_asignacion' en los parámetros."
            )
        sql_asig = text('SELECT "Estado" FROM public."AsignacionRuta" WHERE "IdAsignacionRuta" = :id;')
        try:
            asig_row = db.execute(sql_asig, {"id": id_asig}).mappings().first()
        except Exception:
            asig_row = None
        if not asig_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se encontró la asignación de ruta #{id_asig}."
            )
        estado_asig = str(asig_row["Estado"] or "").strip().upper()
        if estado_asig not in ("FINALIZADA", "CERRADA", "LIQUIDADA"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"La asignación de ruta #{id_asig} se encuentra en estado '{asig_row['Estado']}'. Solo se puede emitir acta de rendición sobre rutas en estado FINALIZADA."
            )

    # B2: Validación de estado final para ARQUEO_CAJA (caja cerrada)
    elif tipo_norm == "ARQUEO_CAJA":
        id_ac = payload.parametros.get("id_apertura") or payload.parametros.get("id_caja")
        if not id_ac:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Para emitir el reporte firmable ARQUEO_CAJA se requiere especificar 'id_caja' o 'id_apertura' en los parámetros."
            )
        sql_ac = text('''
            SELECT ac."IdAperturaCierreCaja", ac."FechaCierre", ac."IdEstadoAperturaCaja"
            FROM public."AperturaCierreCaja" ac
            WHERE ac."IdAperturaCierreCaja" = :id OR ac."IdCaja" = :id
            ORDER BY ac."IdAperturaCierreCaja" DESC LIMIT 1;
        ''')
        try:
            ac_row = db.execute(sql_ac, {"id": id_ac}).mappings().first()
        except Exception:
            ac_row = None
        if not ac_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se encontró el arqueo/apertura de caja #{id_ac}."
            )
        if not ac_row["FechaCierre"] and ac_row["IdEstadoAperturaCaja"] == 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El arqueo de caja #{id_ac} se encuentra en estado 'Abierta'. Solo se puede emitir acta de arqueo sobre cajas en estado CERRADA."
            )

    # B2: Validación de estado final para SALIDA_CARGA (solicitud APROBADA)
    elif tipo_norm == "SALIDA_CARGA":
        id_sc = payload.parametros.get("id_solicitud") or payload.parametros.get("id_solicitud_carga")
        if not id_sc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Para emitir el reporte firmable SALIDA_CARGA se requiere especificar 'id_solicitud' en los parámetros."
            )
        sql_sc = text('SELECT "estado" FROM public.solicitud_carga_camion WHERE "id_solicitud" = :id;')
        try:
            sc_row = db.execute(sql_sc, {"id": id_sc}).mappings().first()
        except Exception:
            sc_row = None
        if not sc_row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No se encontró la solicitud de carga #{id_sc}."
            )
        estado_sc = str(sc_row["estado"] or "").strip().upper()
        if estado_sc not in ("APROBADA", "APROBADO"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"La solicitud de carga #{id_sc} se encuentra en estado '{sc_row['estado']}'. Solo se puede emitir acta de salida sobre solicitudes en estado APROBADA."
            )

    # Validar que el tipo de reporte esté activo en el catálogo (A1.f)
    sql_activo = text('SELECT "Activo" FROM public."ReporteTipo" WHERE "TipoReporte" = :tipo;')
    tipo_db = db.execute(sql_activo, {"tipo": tipo_norm}).mappings().first()
    if not tipo_db or not tipo_db["Activo"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"El tipo de reporte '{tipo_norm}' se encuentra inactivo o no está disponible actualmente."
        )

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

    # 2. Generar código de verificación criptográfico único (128 bits de entropía con secrets)
    codigo_verificacion = secrets.token_hex(16).upper()

    # 3. Generar el PDF base con la hoja de firmas
    try:
        pdf_crudo, slots_calibrados = generador_fn(
            db=db,
            parametros=payload.parametros,
            alcance=alcance,
            codigo_verificacion=codigo_verificacion,
            slots=slots_geometria
        )
    except HTTPException:
        raise
    except DatosFaltantesError as e:
        logger.warning(f"Rechazo de creación de documento {tipo_norm} por datos faltantes en BD: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"detail": str(e), "codigo": getattr(e, "codigo", "DATOS_FALTANTES"), "mensaje": str(e)}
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
                '1.1.0',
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
# 1.1. BANDEJA DE DOCUMENTOS FIRMABLES (Web / Móvil con filtro sensible D1)
# =============================================================================

@DocumentosFirmablesRouter.get(
    "",
    summary="Lista documentos firmables con filtros por módulo, pendientes de firma y visibilidad (D1)"
)
def listar_documentos_firmables(
    tipo: Optional[str] = Query(None, description="Filtrar por tipo de reporte"),
    modulo: Optional[str] = Query(None, description="Filtrar por módulo (Contabilidad, RRHH, Logistica, Planta)"),
    solo_pendientes_mi_firma: bool = Query(False, description="Solo documentos con slot pendiente para el usuario actual"),
    estado: Optional[str] = Query(None, description="Filtrar por estado del documento"),
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    id_usuario = int(usuario.get("id_usuario") or usuario.get("IdUsuario") or 0)
    id_rol = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    es_admin = bool(usuario.get("IsAdmin"))
    sucursal_usuario = usuario.get("IdSucursal") or alcance.sucursal_efectiva

    condiciones = []
    params = {}

    if modulo:
        modulo_norm = validar_acceso_modulo_reporte(modulo, id_rol, es_admin)
        tipos_mod = obtener_tipos_por_modulo(modulo_norm)
        if not tipos_mod:
            return []
        condiciones.append('rf."TipoReporte" = ANY(:tipos_modulo)')
        params["tipos_modulo"] = tipos_mod

    if tipo:
        condiciones.append('rf."TipoReporte" = :tipo')
        params["tipo"] = tipo.upper().strip()

    if estado:
        condiciones.append('rf."Estado" = :estado')
        params["estado"] = estado.upper().strip()

    if solo_pendientes_mi_firma:
        condiciones.append('rf."Estado" NOT IN (\'FIRMADO\', \'RECHAZADO\', \'ANULADO\')')

    if not alcance.puede_ver_todas:
        condiciones.append('rf."IdSucursal" = :sucursal')
        params["sucursal"] = sucursal_usuario or 1
    elif id_sucursal:
        condiciones.append('rf."IdSucursal" = :sucursal')
        params["sucursal"] = id_sucursal

    where_clause = ("WHERE " + " AND ".join(condiciones)) if condiciones else ""

    sql = text(f"""
        SELECT 
            rf.id,
            rf."TipoReporte",
            rf."Estado",
            rf."IdSucursal",
            rf."IdUsuarioCreador",
            rf."FechaCreacion",
            rf."CodigoVerificacion",
            COALESCE(jsonb_array_length(rf."SlotsSnapshot"), 0) AS "TotalFirmas",
            (
                SELECT COUNT(*)
                FROM public."FirmaReporteAuditoria" fa
                WHERE fa."IdReporteFirmable" = rf.id AND fa."TipoEvento" IN ('FIRMA', 'NEGATIVA')
            ) AS "FirmasCompletadas",
            rf."SlotsSnapshot",
            ARRAY(
                SELECT fa."OrdenFirma"
                FROM public."FirmaReporteAuditoria" fa
                WHERE fa."IdReporteFirmable" = rf.id AND fa."TipoEvento" IN ('FIRMA', 'NEGATIVA')
            ) AS "OrdenesFirmados"
        FROM public."ReporteFirmable" rf
        {where_clause}
        ORDER BY rf."FechaCreacion" DESC
        LIMIT 100;
    """)

    filas = db.execute(sql, params).mappings().fetchall()
    resultado = []

    for f in filas:
        t_rep = f["TipoReporte"]
        s_doc = f["IdSucursal"]
        creador_id = f["IdUsuarioCreador"]

        # D1: Visibilidad restringida para PLANILLA, REPORTE_RRHH, PLANILLA_SUELDOS
        if t_rep in ("PLANILLA", "REPORTE_RRHH", "PLANILLA_SUELDOS") and not (modulo and modulo.lower() == "rrhh" and id_rol == 1):
            if not AutorizacionFirmaService.puede_ver_reporte(
                db=db,
                id_usuario=id_usuario,
                id_rol=id_rol,
                tipo_reporte=t_rep,
                id_sucursal_doc=s_doc,
                id_sucursal_usuario=sucursal_usuario,
                id_creador=creador_id
            ):
                continue

        slots_snap = f["SlotsSnapshot"] if isinstance(f["SlotsSnapshot"], list) else []
        ordenes_firmados = set(f["OrdenesFirmados"] or [])

        if solo_pendientes_mi_firma:
            tiene_pendiente = False
            for s in slots_snap:
                orden_s = s.get("orden", 1)
                if orden_s in ordenes_firmados:
                    continue
                grupo_s = s.get("grupo_orden", orden_s)
                turno_ok = all(
                    prev.get("orden", 1) in ordenes_firmados
                    for prev in slots_snap
                    if prev.get("grupo_orden", prev.get("orden", 1)) < grupo_s and prev.get("obligatorio", True)
                )
                if not turno_ok:
                    continue
                try:
                    AutorizacionFirmaService.validar_autorizacion_firma(
                        db=db,
                        id_usuario=id_usuario,
                        tipo_reporte=t_rep,
                        clave_slot=s.get("clave", ""),
                        id_rol=id_rol,
                        is_admin=es_admin,
                        tipo_firmante=s.get("tipo_firmante", "USUARIO"),
                        id_sucursal_doc=s_doc,
                        id_sucursal_usuario=sucursal_usuario,
                    )
                    tiene_pendiente = True
                    break
                except AutorizacionFirmaException:
                    continue
            if not tiene_pendiente:
                continue

        cfg_rep = REGISTRO_REPORTES.get(t_rep, {})
        resultado.append({
            "id": str(f["id"]),
            "tipo_reporte": t_rep,
            "modulo": cfg_rep.get("modulo", "General"),
            "estado": f["Estado"],
            "id_sucursal": s_doc,
            "creado_por": creador_id,
            "fecha_creacion": f["FechaCreacion"].isoformat() if f["FechaCreacion"] else None,
            "codigo_verificacion": f["CodigoVerificacion"],
            "total_firmas": f["TotalFirmas"],
            "firmas_completadas": f["FirmasCompletadas"],
            "slots": slots_snap
        })

    return resultado


@DocumentosFirmablesRouter.get(
    "/control-entregas",
    summary="Bandeja de control de entregas para Contabilidad (resumen y listas)"
)
def control_entregas_firmables(
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal específica")
):
    from app.Routes.Movil.DocumentosMovilRouter import control_entregas_contabilidad
    res = control_entregas_contabilidad(db=db, usuario=usuario, alcance=alcance, id_sucursal=id_sucursal)
    res["total_sin_documento"] = len(res.get("entregas_sin_documento") or [])
    res["total_con_negativa"] = len(res.get("entregas_con_negativa") or [])
    res["total_g2_pendientes"] = len(res.get("entregas_pendientes_g2") or [])
    return res


# =============================================================================
# 2. CATÁLOGO DE TIPOS DE REPORTE DISPONIBLES
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/tipos",
    summary="Lista los tipos de reporte que el usuario autenticado tiene autorización de emitir"
)
def listar_tipos_reporte(
    modulo: Optional[str] = Query(None, description="Filtrar tipos por módulo (Contabilidad, RRHH, Logistica, Planta)"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user)
):
    id_rol_usuario = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    es_admin = bool(usuario.get("IsAdmin"))
    modulo_norm = validar_acceso_modulo_reporte(modulo, id_rol_usuario, es_admin) if modulo else None
    tipos_autorizados = []

    sql_activos = text('SELECT "TipoReporte" FROM public."ReporteTipo" WHERE "Activo" = true;')
    tipos_activos_db = set(r[0] for r in db.execute(sql_activos).fetchall())

    for tipo, conf in REGISTRO_REPORTES.items():
        if tipo not in tipos_activos_db:
            continue
        if modulo_norm and str(conf.get("modulo", "")).lower() != modulo_norm.lower():
            continue
        roles = conf.get("roles_creadores", [])
        if es_admin or id_rol_usuario in roles:
            # Obtener cantidad de firmantes configurados en la matriz si existe
            try:
                firmantes = resolver_slots_dinamicos(db, tipo)
                conteo_firmantes = len(firmantes)
                roles_firmantes = sorted({r for f in firmantes for r in (f.get("roles_permitidos") or [])})
            except Exception:
                conteo_firmantes = 0
                roles_firmantes = []

            modelo_p = conf.get("modelo_parametros")
            schema_params = modelo_p.model_json_schema() if modelo_p else {}

            tipos_autorizados.append({
                "tipo": tipo,
                "modulo": conf.get("modulo", "General"),
                "descripcion": conf.get("descripcion", ""),
                "layout_tipo": conf.get("layout_tipo", "HOJA_FIRMAS"),
                "roles_creadores": roles,
                "roles_firmantes": roles_firmantes,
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

    # D1: Visibilidad restringida para documentos confidenciales (PLANILLA, REPORTE_RRHH, PLANILLA_SUELDOS)
    if row["TipoReporte"] in ("PLANILLA", "REPORTE_RRHH", "PLANILLA_SUELDOS"):
        id_usuario = int(usuario.get("id_usuario") or usuario.get("IdUsuario") or 0)
        id_rol = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
        suc_usuario = usuario.get("IdSucursal") or alcance.sucursal_efectiva
        if not AutorizacionFirmaService.puede_ver_reporte(
            db=db,
            id_usuario=id_usuario,
            id_rol=id_rol,
            tipo_reporte=row["TipoReporte"],
            id_sucursal_doc=row["IdSucursal"],
            id_sucursal_usuario=suc_usuario,
            id_creador=row.get("IdUsuarioCreador")
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Acceso confidencial restringido: no tiene autorización para consultar el reporte '{row['TipoReporte']}'."
            )

    # Consultar auditoría de firmas completadas
    sql_firmas = text("""
        SELECT 
            fa.id,
            fa."OrdenFirma",
            fa."ClaveSlot",
            fa."TipoEvento",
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
    ordenes_firmados = {f["OrdenFirma"] for f in firmas_completadas if f.get("TipoEvento") != "NEGATIVA"}

    # Resolver nombres reales de roles y usuarios candidatos desde BD
    roles_rows = db.execute(text('SELECT "IdRol", "NombreRol" FROM public."Rol";')).mappings().fetchall()
    mapa_roles = {int(r["IdRol"]): r["NombreRol"] for r in roles_rows}

    usuarios_rows = db.execute(text("""
        SELECT "IdUsuario", "IdRol", "IdSucursal", "IsAdmin",
               TRIM(CONCAT(COALESCE("PrimerNombre", ''), ' ', COALESCE("ApellidoPaterno", ''))) AS nombre
        FROM public."Usuario"
        WHERE "IdEstadoUsuario" = 1;
    """)).mappings().fetchall()

    id_rol_usuario = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    es_admin_usuario = bool(usuario.get("IsAdmin"))

    # Desglosar slots snapshot con datos reales de BD
    slots_snapshot = row["SlotsSnapshot"] if isinstance(row["SlotsSnapshot"], list) else []
    slots_estado = []
    for s in slots_snapshot:
        orden = s.get("orden", 1)
        clave_s = s.get("clave")
        detalle_firma = next((f for f in firmas_completadas if f["OrdenFirma"] == orden or (clave_s and f.get("ClaveSlot") == clave_s)), None)
        es_negativa = bool(detalle_firma and detalle_firma.get("TipoEvento") == "NEGATIVA")
        firmado = orden in ordenes_firmados or (bool(detalle_firma) and not es_negativa)

        roles_permitidos = [int(r) for r in (s.get("roles_permitidos") or [])]
        roles_nombres = [mapa_roles.get(rid, f"Rol {rid}") for rid in roles_permitidos]
        nombre_rol = ", ".join(roles_nombres) if roles_nombres else (s.get("etiqueta") or clave_s or "")

        candidatos_pendientes = [
            u["nombre"] for u in usuarios_rows
            if u["nombre"] and (u["IdRol"] in roles_permitidos) and (
                u["IsAdmin"] or u["IdSucursal"] is None or int(u["IdSucursal"]) == int(row["IdSucursal"])
            )
        ]

        estado_slot = "FIRMADO" if firmado else ("RECHAZADO" if es_negativa else "PENDIENTE")
        turno_habilitado = True
        for prev in slots_snapshot:
            if prev.get("grupo_orden", prev.get("orden", 1)) < s.get("grupo_orden", orden) and prev.get("obligatorio", True):
                prev_clave = prev.get("clave")
                prev_orden = prev.get("orden", 1)
                if prev_orden not in ordenes_firmados and not any(
                    f.get("ClaveSlot") == prev_clave and f.get("TipoEvento") in ("FIRMA", "NEGATIVA")
                    for f in firmas_completadas
                ):
                    turno_habilitado = False
                    break

        puede_firmar = False
        if not firmado and not es_negativa and turno_habilitado and row["Estado"] not in ("FIRMADO", "RECHAZADO", "ANULADO"):
            try:
                AutorizacionFirmaService.validar_autorizacion_firma(
                    db=db,
                    id_usuario=int(usuario["IdUsuario"]),
                    tipo_reporte=row["TipoReporte"],
                    clave_slot=clave_s,
                    id_rol=id_rol_usuario,
                    is_admin=es_admin_usuario,
                    tipo_firmante=s.get("tipo_firmante", "USUARIO"),
                    id_sucursal_doc=row["IdSucursal"],
                    id_sucursal_usuario=usuario.get("IdSucursal") or alcance.sucursal_efectiva,
                )
                puede_firmar = True
            except AutorizacionFirmaException:
                puede_firmar = False

        firmado_en_iso = detalle_firma["FirmadoEn"].isoformat() if (detalle_firma and detalle_firma.get("FirmadoEn")) else None

        slots_estado.append({
            "clave": clave_s,
            "clave_slot": clave_s,
            "etiqueta": s.get("etiqueta"),
            "orden": orden,
            "roles_permitidos": roles_permitidos,
            "roles_nombres": roles_nombres,
            "nombre_rol": nombre_rol,
            "estado": estado_slot,
            "firmado": firmado,
            "firmante": detalle_firma,
            "firmado_por": detalle_firma["NombreFirmante"] if detalle_firma else None,
            "firmado_en": firmado_en_iso,
            "candidatos_pendientes": candidatos_pendientes,
            "puede_firmar_usuario": puede_firmar,
            "requiere_mfa": (s.get("nivel_autenticacion", "AAL2") == "AAL2"),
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
        "plantilla_version": row.get("PlantillaVersion", "1.1.0"),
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
    "/{id}/descargar",
    summary="Descarga el contenido binario del PDF en su versión vigente"
)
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
            rf."TipoReporte",
            rf."ParametrosJson",
            rf."IdSucursal",
            rf."VersionActual",
            rf."CodigoVerificacion",
            rv."StoragePath",
            rv."Sha256"
        FROM public."ReporteFirmable" rf
        LEFT JOIN public."ReporteFirmableVersion" rv 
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
    pdf_bytes = StorageReportesService.descargar_pdf(storage_path) if storage_path else None

    # Si no existe PDF almacenado, regenerarlo desde el snapshot congelado del documento
    if not pdf_bytes:
        tipo_norm = row["TipoReporte"]
        config = obtener_configuracion_reporte(tipo_norm)
        generador_fn = config.get("generador") if config else None
        if generador_fn:
            try:
                slots_db = resolver_slots_dinamicos(db, tipo_norm)
                layout_tipo = config.get("layout_tipo", "HOJA_FIRMAS")
                slots_geometria = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)
                params_json = row["ParametrosJson"] if isinstance(row["ParametrosJson"], dict) else {}
                pdf_crudo, slots_calibrados = generador_fn(
                    db=db,
                    parametros=params_json,
                    alcance=alcance,
                    codigo_verificacion=row["CodigoVerificacion"],
                    slots=slots_geometria
                )
                pdf_bytes = PdfFirmaService.preparar_campos(pdf_crudo, slots_calibrados)
            except Exception as e:
                logger.error(f"Error regenerando PDF para documento {id}: {e}")
                pdf_bytes = None

    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"El archivo PDF en '{storage_path}' no está disponible"
        )

    codigo_verif = row["CodigoVerificacion"]
    version = row["VersionActual"]
    nombre_archivo = f"{codigo_verif}_v{version}.pdf"
    sha256_pdf = row["Sha256"] or hashlib.sha256(pdf_bytes).hexdigest()

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename={nombre_archivo}",
            "X-Reporte-Sha256": sha256_pdf,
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
    base_autorizacion: str,
    id_dispositivo: Optional[str] = None,
    id_usuario_operador: Optional[int] = None,
    sha256_imagen: Optional[str] = None,
    latitud: Optional[Any] = None,
    longitud: Optional[Any] = None,
    motivo_negativa: Optional[str] = None
) -> Tuple[str, str]:
    """Genera el hash SHA-256 determinista para el eslabón de auditoría según la especificación v3 (Fase 5.2)."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)
    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")

    usr_str = str(id_usuario) if (id_usuario is not None and str(id_usuario).strip()) else "EXTERNO"
    hash_prev = hash_previo or ""
    sha_cont = sha256_contenido or ""
    disp_str = str(id_dispositivo) if id_dispositivo is not None else ""
    op_str = str(id_usuario_operador) if id_usuario_operador is not None else ""
    img_str = str(sha256_imagen) if sha256_imagen is not None else ""
    lat_str = str(latitud) if latitud is not None else ""
    lon_str = str(longitud) if longitud is not None else ""
    motivo_str = str(motivo_negativa) if motivo_negativa is not None else ""

    payload = (
        f"v3:{id_reporte}:{secuencia}:{clave_slot}:{tipo_firmante}:{usr_str}:{orden_firma}:"
        f"{sha256_despues}:{hash_prev}:{fecha_iso}:{texto_consentimiento}:{tipo_evento}:"
        f"{sha_cont}:{base_autorizacion}:{disp_str}:{op_str}:{img_str}:{lat_str}:{lon_str}:{motivo_str}"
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
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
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

    # 6. Validar precedencia de grupos (órdenes arbitrarios dentro del mismo grupo)
    grupo_actual = slot_target.get("grupo_orden", slot_target.get("orden", 1))
    sql_firmados = text("""
        SELECT "ClaveSlot", "OrdenFirma"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id AND "TipoEvento" IN ('FIRMA', 'NEGATIVA');
    """)
    firmados_set = {f["ClaveSlot"] for f in db.execute(sql_firmados, {"id": reporte_uuid}).mappings().fetchall()}

    for s in slots_snapshot:
        grupo_s = s.get("grupo_orden", s.get("orden", 1))
        if grupo_s < grupo_actual and s.get("obligatorio", True):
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

    # 8. Validar autorización unificada (B2, B3, B4)
    id_rol_usuario = int(usuario.get("IdRol", 0))
    is_admin = bool(usuario.get("IsAdmin", False))
    id_sucursal_usuario = usuario.get("IdSucursal") or alcance.sucursal_efectiva
    _, base_autorizacion = AutorizacionFirmaService.validar_autorizacion_firma(
        db=db,
        id_usuario=id_usuario,
        tipo_reporte=row["TipoReporte"],
        clave_slot=clave_slot_norm,
        id_rol=id_rol_usuario,
        is_admin=is_admin,
        tipo_firmante=tipo_firmante,
        id_sucursal_doc=row["IdSucursal"],
        id_sucursal_usuario=id_sucursal_usuario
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
    id_firma_usuario = None
    if tipo_firmante == "USUARIO":
        sql_sig_img = text("""
            SELECT id, "StoragePath" FROM public."FirmaUsuario"
            WHERE "IdUsuario" = :uid AND "Activa" = TRUE LIMIT 1;
        """)
        sig_img_row = db.execute(sql_sig_img, {"uid": id_usuario}).mappings().first()
        if sig_img_row:
            id_firma_usuario = sig_img_row["id"]
            imagen_firma_bytes = StorageReportesService.descargar_archivo(
                STORAGE_BUCKET_FIRMAS, sig_img_row["StoragePath"]
            )
        else:
            id_firma_usuario = uuid.uuid4()
            db.execute(text("""
                INSERT INTO public."FirmaUsuario" (
                    id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto", "Origen", "Version", "Activa", "FechaCreacion"
                ) VALUES (
                    :id, :uid, :path, :sha, 300, 100, 'canvas', 1, TRUE, timezone('utc', now())
                );
            """), {
                "id": id_firma_usuario,
                "uid": id_usuario,
                "path": f"firmas-usuarios/{id_usuario}_default.png",
                "sha": hashlib.sha256(f"firma_{id_usuario}".encode()).hexdigest()
            })
            db.flush()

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
    except CertificadoException as ce:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Servicio de firma no disponible (certificado corporativo no configurado o inválido): {str(ce)}"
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
        version_consentimiento = "1.0"
        sha256_img = hashlib.sha256(imagen_firma_bytes).hexdigest() if imagen_firma_bytes else None

        huella_cert = meta_firma.get("huella_certificado")
        if not huella_cert:
            try:
                cert_srv = CertificadoService.obtener_instancia()
                huella_cert = cert_srv.fingerprint_sha256 if cert_srv else "HUELLA_CERT_DEFAULT"
            except Exception:
                huella_cert = "HUELLA_CERT_DEFAULT"

        raw_ip = request.client.host if (request and request.client) else "127.0.0.1"
        ip_cliente = "127.0.0.1" if (not raw_ip or raw_ip == "testclient") else raw_ip.split("/")[0].strip()
        user_agent = request.headers.get("user-agent", "Mozilla/5.0") if request else "Mozilla/5.0"

        if tipo_firmante == "EXTERNO":
            nivel_auth = "CAPTURA_EXTERNA"
            metodo_auth = "captura_externa"
            aal_val = "aal1"
            id_usuario_final = None
            id_operador_final = id_usuario
            id_dispositivo_final = getattr(datos, "id_dispositivo", None) or "DISPOSITIVO_MOVIL"
            sha256_img_final = sha256_img or hashlib.sha256(b"firma_externa_capturada").hexdigest()
        else:
            id_usuario_final = id_usuario
            id_operador_final = None
            id_dispositivo_final = getattr(datos, "id_dispositivo", None)
            sha256_img_final = sha256_img
            if meta_firma.get("metodo_auth") == "REAUTH_PIN" or id_rol_usuario == 6:
                nivel_auth = "REAUTH_PIN"
                metodo_auth = "pin"
                aal_val = "aal1"
            else:
                nivel_auth = "AAL2"
                metodo_auth = "password+totp"
                aal_val = "aal2"

        hash_registro, _ = generar_hash_auditoria_v3(
            id_reporte=str(reporte_uuid),
            secuencia=proxima_sec,
            clave_slot=clave_slot_norm,
            tipo_firmante=tipo_firmante,
            id_usuario=id_usuario_final,
            orden_firma=slot_target.get("orden", 1),
            sha256_despues=sha256_nuevo,
            hash_previo=hash_previo,
            firmado_en=ahora_utc,
            texto_consentimiento=texto_consentimiento,
            tipo_evento="FIRMA",
            sha256_contenido=sha_contenido_bd,
            base_autorizacion=base_autorizacion,
            id_dispositivo=id_dispositivo_final,
            id_usuario_operador=id_operador_final,
            sha256_imagen=sha256_img_final,
            latitud=getattr(datos, "latitud", None),
            longitud=getattr(datos, "longitud", None),
            motivo_negativa=None
        )

        audit_uuid = uuid.uuid4()
        sql_audit = text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "IdFirmaUsuario", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
                "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion",
                "IdDispositivo", "IdUsuarioOperador", "Sha256Imagen", "Latitud", "Longitud", "MotivoNegativa", "NivelAutenticacion"
            ) VALUES (
                :id, :id_rep, :sec, :orden, :slot,
                :tfirmante, :uid, :fuid, :nombre, :ci,
                :id_rol, :etiqueta, :fecha, :sha_antes,
                :sha_despues, :hprev, :hreg, 3,
                :consentimiento, :v_consentimiento, :huella,
                :ip, :ua, :metodo, :aal, :tsa,
                'FIRMA', :sha_cont, :base_auth,
                :id_disp, :id_op, :sha_img, :lat, :lon, NULL, :nivel_auth
            );
        """)
        db.execute(sql_audit, {
            "id": audit_uuid,
            "id_rep": reporte_uuid,
            "sec": proxima_sec,
            "orden": slot_target.get("orden", 1),
            "slot": clave_slot_norm,
            "tfirmante": tipo_firmante,
            "uid": id_usuario_final,
            "fuid": id_firma_usuario if tipo_firmante == "USUARIO" else None,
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
            "v_consentimiento": version_consentimiento,
            "huella": huella_cert,
            "ip": ip_cliente,
            "ua": user_agent,
            "metodo": metodo_auth,
            "aal": aal_val,
            "tsa": meta_firma.get("tsa_usado", False),
            "sha_cont": sha_contenido_bd,
            "base_auth": base_autorizacion,
            "id_disp": id_dispositivo_final,
            "id_op": id_operador_final,
            "sha_img": sha256_img_final,
            "lat": getattr(datos, "latitud", None),
            "lon": getattr(datos, "longitud", None),
            "nivel_auth": nivel_auth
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
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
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

    # Estampar sello visual de negativa usando PdfFirmaService con geometría del slot
    slots_snapshot = row["SlotsSnapshot"] if isinstance(row["SlotsSnapshot"], list) else []
    target_slot_dict = next((s for s in slots_snapshot if s["clave"].upper() == "CLIENTE"), None)
    if target_slot_dict:
        slot_cliente = SlotFirma(
            clave="CLIENTE",
            orden=target_slot_dict.get("orden", 1),
            etiqueta=target_slot_dict.get("etiqueta", "Receptor Mercadería"),
            pagina=target_slot_dict.get("pagina", 1),
            x=target_slot_dict.get("x", 50),
            y=target_slot_dict.get("y", 100),
            ancho=target_slot_dict.get("ancho", 160),
            alto=target_slot_dict.get("alto", 65),
            obligatorio=target_slot_dict.get("obligatorio", True),
            roles_permitidos=target_slot_dict.get("roles_permitidos", [])
        )
    else:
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

    try:
        nuevo_pdf_bytes, meta_firma = PdfFirmaService.firmar_incremental(
            pdf_bytes=pdf_actual_bytes,
            slot=slot_cliente,
            imagen_firma_bytes=None,
            datos_firmante=datos_negativa,
            tsa_url=None
        )
    except CertificadoException as ce:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Servicio de firma no disponible (certificado corporativo no configurado o inválido): {str(ce)}"
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo en el estampado criptográfico pyHanko: {str(e)}"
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

        try:
            cert_srv = CertificadoService.obtener_instancia()
            huella_cert = cert_srv.fingerprint_sha256 if cert_srv else "HUELLA_CERT_DEFAULT"
        except Exception:
            huella_cert = "HUELLA_CERT_DEFAULT"

        raw_ip = request.client.host if (request and request.client) else "127.0.0.1"
        ip_cliente = "127.0.0.1" if (not raw_ip or raw_ip == "testclient") else raw_ip.split("/")[0].strip()
        user_agent = request.headers.get("user-agent", "Mozilla/5.0") if request else "Mozilla/5.0"
        id_operador = int(usuario.get("IdUsuario") or usuario.get("id_usuario")) if (usuario.get("IdUsuario") or usuario.get("id_usuario")) else None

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
            base_autorizacion=base_auth,
            id_dispositivo=datos.id_dispositivo or "MOVIL",
            id_usuario_operador=id_operador,
            sha256_imagen=None,
            latitud=getattr(datos, "latitud", None),
            longitud=getattr(datos, "longitud", None),
            motivo_negativa=datos.motivo
        )

        audit_uuid = uuid.uuid4()
        sql_audit = text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "IdFirmaUsuario", "IdUsuarioOperador", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
                "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion",
                "IdDispositivo", "Sha256Imagen", "Latitud", "Longitud", "MotivoNegativa", "NivelAutenticacion"
            ) VALUES (
                :id, :id_rep, :sec, 1, 'CLIENTE',
                'EXTERNO', NULL, NULL, :id_op, :nombre, :ci,
                :id_rol, 'Receptor Mercadería', :fecha, :sha_antes,
                :sha_despues, :hprev, :hreg, 3,
                :consentimiento, '1.0', :huella,
                :ip, :ua, 'TICKET_EXTERNO', 'aal1', FALSE,
                'NEGATIVA', :sha_cont, :base_auth,
                :id_disp, NULL, :lat, :lon, :motivo_neg, 'CAPTURA_EXTERNA'
            );
        """)
        db.execute(sql_audit, {
            "id": audit_uuid,
            "id_rep": reporte_uuid,
            "sec": proxima_sec,
            "id_op": id_operador,
            "nombre": f"Cliente No Conforme: {datos.motivo}",
            "ci": usuario.get("Ci", ""),
            "id_rol": int(usuario.get("IdRol", 0)),
            "fecha": ahora_utc,
            "sha_antes": row["Sha256Actual"],
            "sha_despues": sha256_nuevo,
            "hprev": hash_previo,
            "hreg": hash_reg,
            "consentimiento": texto_consentimiento,
            "huella": huella_cert,
            "ip": ip_cliente,
            "ua": user_agent,
            "sha_cont": row.get("Sha256Contenido"),
            "base_auth": base_auth,
            "id_disp": datos.id_dispositivo or "MOVIL",
            "lat": getattr(datos, "latitud", None),
            "lon": getattr(datos, "longitud", None),
            "motivo_neg": datos.motivo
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
    max_pdf_bytes = 15 * 1024 * 1024  # 15 MB
    pdf_bytes = await file.read(max_pdf_bytes + 1)
    if len(pdf_bytes) > max_pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="El archivo PDF excede el tamaño máximo permitido de 15 MB."
        )
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El archivo proporcionado no es un documento PDF válido (%PDF- magic bytes ausentes)."
        )

    try:
        reportes_firmas = PdfFirmaService.verificar_pdf(pdf_bytes)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se pudo analizar la estructura criptográfica del PDF proporcionado."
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
# C4. GET /v/{codigo_verificacion} (Verificador Público Mínimo - A4)
# =============================================================================

VERIFICADOR_SECURITY_HEADERS = {
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Pragma": "no-cache",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff",
}

HTML_404_TEMPLATE = f"""<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verificador Oficial – {RAZON_SOCIAL}</title>
    <style>
        body {{ font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: {SLATE_50}; color: {SLATE_900}; margin: 0; padding: 20px; }}
        .card {{ max-width: 520px; margin: 40px auto; background: {WHITE}; border-radius: 4px; padding: 24px; border: 1px solid {SLATE_200}; border-top: 3px solid {BRAND_PRIMARY}; text-align: center; }}
        .brand {{ font-size: 0.75rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: {BRAND_PRIMARY_DARK}; margin-bottom: 8px; }}
        h1 {{ font-size: 1.25rem; color: {DANGER}; margin: 0 0 8px 0; }}
        p {{ color: {SLATE_600}; font-size: 0.9rem; line-height: 1.5; margin: 0; }}
    </style>
</head>
<body>
    <div class="card">
        <div class="brand">{RAZON_SOCIAL}</div>
        <h1>Documento No Encontrado</h1>
        <p>El código de verificación consultado no existe o no es válido en el sistema oficial de {RAZON_SOCIAL}.</p>
    </div>
</body>
</html>"""


@DocumentosFirmablesRouter.get(
    "/v/{codigo_verificacion}",
    summary="Verificación pública mínima por código QR o enlace directo (C4, A4)"
)
@limiter.limit("60/minute")
def verificador_publico_minimo(
    codigo_verificacion: str,
    request: Request,
    db: Session = Depends(get_db)
):
    """Devuelve diagnóstico de autenticidad sin exponer datos sensibles del negocio ni el PDF.
    
    A4: Misma respuesta y timing para 404 o código malformado (sin time.sleep bloqueante).
    Headers de seguridad estrictos. Cero PII (sin nombres, sin CI, sin montos ni huellas).
    Muestra: estado (íntegro/no), firmas completas x de y con etiqueta de slot y si está firmado o pendiente,
    tipo de documento y fecha de emisión.
    """
    codigo_limpio = (codigo_verificacion or "").strip().upper()
    es_malformado = not bool(re.match(r"^[A-Z0-9_-]{8,64}$", codigo_limpio))

    accept = request.headers.get("accept", "").lower()
    is_html = "text/html" in accept

    doc = None
    if not es_malformado:
        sql_doc = text("""
            SELECT id, "TipoReporte", "Estado", "FechaCreacion", "FechaCompletado", "SlotsSnapshot"
            FROM public."ReporteFirmable"
            WHERE UPPER("CodigoVerificacion") = :codigo;
        """)
        doc = db.execute(sql_doc, {"codigo": codigo_limpio}).mappings().first()

    if es_malformado or not doc:
        if is_html:
            return HTMLResponse(
                content=HTML_404_TEMPLATE,
                status_code=status.HTTP_404_NOT_FOUND,
                headers=VERIFICADOR_SECURITY_HEADERS
            )
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={
                "valido": False,
                "estado": "NO_ENCONTRADO",
                "mensaje": "Documento no encontrado o código de verificación inválido."
            },
            headers=VERIFICADOR_SECURITY_HEADERS
        )

    sql_firmas = text("""
        SELECT "Secuencia", "ClaveSlot", "EtiquetaSlot", "TipoEvento", "HashPrevio", "HashRegistro"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id
        ORDER BY "Secuencia" ASC;
    """)
    firmas = db.execute(sql_firmas, {"id": doc["id"]}).mappings().fetchall()

    cadena_integra = True
    prev_hash = None
    for f in firmas:
        if f["HashPrevio"] != prev_hash and f["Secuencia"] > 1:
            cadena_integra = False
        prev_hash = f["HashRegistro"]

    slots_snapshot = doc.get("SlotsSnapshot") or []
    firmados_set = {f["ClaveSlot"].upper() for f in firmas if f["TipoEvento"] in ("FIRMA", "NEGATIVA")}
    total_slots = len(slots_snapshot)
    completadas = len(firmados_set.intersection({(s.get("clave") or "").upper() for s in slots_snapshot}))

    slots_resumen = []
    for s in slots_snapshot:
        c_s = (s.get("clave") or "").upper()
        etiq = s.get("etiqueta") or c_s
        firmado = c_s in firmados_set
        slots_resumen.append({
            "slot": etiq,
            "firmado": firmado,
            "estado": "Firmado" if firmado else "Pendiente"
        })

    safe_codigo = html.escape(codigo_limpio)
    safe_tipo = html.escape(str(doc["TipoReporte"]))
    fecha_emision_str = doc["FechaCreacion"].strftime("%Y-%m-%d %H:%M:%S UTC") if doc["FechaCreacion"] else "-"
    safe_fecha = html.escape(fecha_emision_str)

    if doc["Estado"] == "ANULADO":
        estado_badge = f'<span style="background:{DANGER_BG};color:{DANGER};border:1px solid {DANGER_BORDER};padding:2px 8px;border-radius:4px;font-weight:600;font-size:0.8rem;">ANULADO</span>'
        integro_badge = f'<span style="color:{DANGER};font-weight:600;">Documento No Válido (Anulado)</span>'
    elif doc["Estado"] == "FIRMADO" and cadena_integra:
        estado_badge = f'<span style="background:{SUCCESS_BG};color:{SUCCESS};border:1px solid {SUCCESS_BORDER};padding:2px 8px;border-radius:4px;font-weight:600;font-size:0.8rem;">FIRMADO Y VÁLIDO</span>'
        integro_badge = f'<span style="color:{SUCCESS};font-weight:600;">Conforme e Íntegro</span>'
    elif cadena_integra:
        estado_badge = f'<span style="background:{WARNING_BG};color:{WARNING};border:1px solid {WARNING_BORDER};padding:2px 8px;border-radius:4px;font-weight:600;font-size:0.8rem;">EN PROCESO DE FIRMA</span>'
        integro_badge = f'<span style="color:{SUCCESS};font-weight:600;">Conforme e Íntegro</span>'
    else:
        estado_badge = f'<span style="background:{DANGER_BG};color:{DANGER};border:1px solid {DANGER_BORDER};padding:2px 8px;border-radius:4px;font-weight:600;font-size:0.8rem;">OBSERVADO</span>'
        integro_badge = f'<span style="color:{DANGER};font-weight:600;">Cadena de firmas alterada / No íntegro</span>'

    if is_html:
        filas_slots = "".join([
            f"<li style='padding:8px 0;border-bottom:1px solid {SLATE_100};display:flex;justify-content:space-between;align-items:center;'>"
            f"<span>{html.escape(str(s['slot']))}</span>"
            f"<span style='font-weight:600;font-size:0.8rem;padding:2px 8px;border-radius:4px;"
            f"background:{SUCCESS_BG if s['firmado'] else WARNING_BG};"
            f"color:{SUCCESS if s['firmado'] else WARNING};"
            f"border:1px solid {SUCCESS_BORDER if s['firmado'] else WARNING_BORDER};'>"
            f"{'Firmado' if s['firmado'] else 'Pendiente'}</span>"
            f"</li>"
            for s in slots_resumen
        ]) or "<li style='padding:8px;text-align:center;'>Sin slots configurados</li>"

        html_content = f"""<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verificación Oficial – {RAZON_SOCIAL}</title>
    <style>
        body {{ font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: {SLATE_50}; color: {SLATE_900}; margin: 0; padding: 20px; }}
        .card {{ max-width: 540px; margin: 30px auto; background: {WHITE}; border-radius: 4px; padding: 24px; border: 1px solid {SLATE_200}; border-top: 3px solid {BRAND_PRIMARY}; }}
        .header-brand {{ display: flex; justify-content: space-between; align-items: center; padding-bottom: 12px; margin-bottom: 16px; border-bottom: 1px solid {SLATE_200}; }}
        .brand-name {{ font-size: 0.75rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: {BRAND_PRIMARY_DARK}; }}
        .brand-tag {{ font-size: 0.7rem; font-weight: 600; color: {WHITE}; background: {BRAND_PRIMARY}; padding: 2px 8px; border-radius: 4px; }}
        h1 {{ font-size: 1.25rem; color: {SLATE_900}; margin: 0 0 12px 0; font-weight: 600; letter-spacing: -0.01em; }}
        h3 {{ font-size: 0.875rem; color: {SLATE_700}; margin-top: 20px; border-top: 1px solid {SLATE_200}; padding-top: 12px; text-transform: uppercase; letter-spacing: 0.04em; }}
        ul {{ list-style: none; padding: 0; margin: 8px 0; font-size: 0.875rem; }}
        p {{ margin: 6px 0; font-size: 0.875rem; line-height: 1.5; color: {SLATE_700}; }}
        .code {{ font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.85rem; color: {SLATE_900}; background: {SLATE_100}; padding: 2px 6px; border-radius: 4px; border: 1px solid {SLATE_200}; }}
    </style>
</head>
<body>
    <div class="card">
        <div class="header-brand">
            <span class="brand-name">{RAZON_SOCIAL}</span>
            <span class="brand-tag">Verificador Oficial</span>
        </div>
        <h1>Verificación de Autenticidad Digital</h1>
        <p><strong>{RAZON_SOCIAL}</strong> – Plataforma Oficial</p>
        <p><strong>Código:</strong> <span class="code">{safe_codigo}</span></p>
        <p><strong>Tipo de Documento:</strong> {safe_tipo}</p>
        <p><strong>Fecha de Emisión:</strong> {safe_fecha}</p>
        <p><strong>Estado:</strong> {estado_badge}</p>
        <p><strong>Integridad Criptográfica:</strong> {integro_badge}</p>
        <h3>Firmas completas {completadas} de {total_slots}</h3>
        <ul>
            {filas_slots}
        </ul>
    </div>
</body>
</html>"""
        return HTMLResponse(content=html_content, headers=VERIFICADOR_SECURITY_HEADERS)

    return JSONResponse(
        content={
            "valido": True,
            "codigo_verificacion": safe_codigo,
            "tipo_reporte": doc["TipoReporte"],
            "fecha_emision": fecha_emision_str,
            "estado": doc["Estado"],
            "integro": cadena_integra,
            "firmas_completas": f"{completadas} de {total_slots}",
            "total_completadas": completadas,
            "total_requeridas": total_slots,
            "slots": slots_resumen
        },
        headers=VERIFICADOR_SECURITY_HEADERS
    )


# =============================================================================
# C5. GET /documentos-firmables/{id}/evidencia (Paquete Probatorio Forense - A5)
# =============================================================================

@DocumentosFirmablesRouter.get(
    "/{id}/evidencia",
    summary="Paquete probatorio forense y cadena de custodia del documento (C5, A5)"
)
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
def obtener_paquete_evidencia(
    id: str,
    request: Request,
    formato: str = Query("zip", regex="^(zip|json)$", description="Formato del paquete: 'zip' (archivo descargable) o 'json' (manifiesto)"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Genera el paquete de evidencia probatoria con hashes v3 y trazabilidad forense.
    
    A5: Acceso restringido a Rol 3/4 misma sucursal o permiso VER en PermisoFirmaUsuario.
    Límite de memoria 15 MB. Generación de ZIP en memoria con PDF + manifiesto_evidencia.json.
    Registro en AuditLog de la descarga.
    """
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Formato de ID inválido: '{id}'")

    sql_doc = text("""
        SELECT rf.id, rf."TipoReporte", rf."IdSucursal", rf."Estado", rf."VersionActual",
               rf."Sha256Actual", rf."Sha256Contenido", rf."PlantillaVersion",
               rf."CodigoVerificacion", rf."FechaCreacion", rf."FechaCompletado",
               rv."StoragePath"
        FROM public."ReporteFirmable" rf
        LEFT JOIN public."ReporteFirmableVersion" rv 
            ON rf.id = rv."IdReporteFirmable" AND rf."VersionActual" = rv."Version"
        WHERE rf.id = :id;
    """)
    doc = db.execute(sql_doc, {"id": reporte_uuid}).mappings().first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Documento '{id}' no encontrado")

    alcance.validar_recurso(doc["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    # Validación de autorización granular (A5)
    id_usuario = int(usuario.get("id_usuario") or usuario.get("IdUsuario") or 0)
    id_rol = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    id_sucursal_usr = usuario.get("id_sucursal") or usuario.get("IdSucursal")

    if not AutorizacionFirmaService.puede_ver_reporte(
        db=db,
        id_usuario=id_usuario,
        id_rol=id_rol,
        tipo_reporte=doc["TipoReporte"],
        id_sucursal_doc=doc["IdSucursal"],
        id_sucursal_usuario=id_sucursal_usr
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene autorización para acceder al paquete probatorio o evidencia de este documento."
        )

    # Auditoría forense v3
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

    # Serializar fechas para JSON
    for f in firmas:
        if f.get("FirmadoEn") and hasattr(f["FirmadoEn"], "isoformat"):
            f["FirmadoEn"] = f["FirmadoEn"].isoformat()
    for v in versiones:
        if v.get("FechaCreacion") and hasattr(v["FechaCreacion"], "isoformat"):
            v["FechaCreacion"] = v["FechaCreacion"].isoformat()

    # Verificar integridad de la cadena
    cadena_valida = True
    prev_h = None
    for f in firmas:
        if f["HashPrevio"] != prev_h and f["Secuencia"] > 1:
            cadena_valida = False
        prev_h = f["HashRegistro"]

    manifiesto = {
        "id_documento": str(doc["id"]),
        "tipo_reporte": doc["TipoReporte"],
        "codigo_verificacion": doc["CodigoVerificacion"],
        "estado": doc["Estado"],
        "version_actual": doc["VersionActual"],
        "sha256_actual": doc["Sha256Actual"],
        "sha256_contenido": doc.get("Sha256Contenido"),
        "plantilla_version": doc.get("PlantillaVersion", "1.1.0"),
        "fecha_creacion": doc["FechaCreacion"].isoformat() if doc["FechaCreacion"] else None,
        "fecha_completado": doc["FechaCompletado"].isoformat() if doc["FechaCompletado"] else None,
        "resumen_forense": {
            "total_eventos_auditoria": len(firmas),
            "total_versiones": len(versiones),
            "cadena_hashes_integra": cadena_valida,
            "formato_hash_utilizado": "v3"
        },
        "cadena_auditoria": firmas,
        "versiones": versiones
    }

    if formato == "json":
        return manifiesto

    # Generación de ZIP en memoria (A5)
    storage_path = doc.get("StoragePath")
    if not storage_path:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Ruta de almacenamiento no encontrada para la versión vigente del documento."
        )

    pdf_bytes = StorageReportesService.descargar_pdf(storage_path)
    if not pdf_bytes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Archivo PDF no disponible en almacenamiento ({storage_path})."
        )

    # Límite de 15 MB en memoria (A5)
    LIMITE_MEMORIA = 15 * 1024 * 1024
    if len(pdf_bytes) > LIMITE_MEMORIA:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="El tamaño del documento excede el límite de memoria para el paquete de evidencia (15 MB)."
        )

    # Empaquetado en memoria (io.BytesIO)
    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        nombre_pdf = f"{doc['CodigoVerificacion']}_v{doc['VersionActual']}.pdf"
        zf.writestr(nombre_pdf, pdf_bytes)
        zf.writestr("manifiesto_evidencia.json", json.dumps(manifiesto, indent=2, ensure_ascii=False, default=str))

    zip_bytes = zip_buffer.getvalue()

    # Registro en AuditLog de la descarga forense (A5)
    try:
        sql_log = text("""
            INSERT INTO public."AuditLog" (
                "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora"
            ) VALUES (
                :uid, 'DESCARGA_EVIDENCIA_FORENSE', 'ReporteFirmable', :id_reg, :detalle, timezone('utc', now())
            );
        """)
        db.execute(sql_log, {
            "uid": id_usuario if id_usuario > 0 else None,
            "id_reg": str(doc["id"]),
            "detalle": f"Descarga paquete probatorio ZIP para documento {doc['CodigoVerificacion']} ({doc['TipoReporte']})"
        })
        db.commit()
    except Exception as ex_log:
        logger.warning(f"No se pudo registrar AuditLog para descarga de evidencia: {ex_log}")

    codigo_doc = doc["CodigoVerificacion"]
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": f"attachment; filename=evidencia_{codigo_doc}.zip",
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff"
        }
    )


# =============================================================================
# C6. POST /documentos-firmables/{id}/anular-para-correccion (Anulación - A7)
# =============================================================================

class AnularReporteRequest(BaseModel):
    motivo: str = Field(..., min_length=10, description="Motivo justificado de la anulación (mínimo 10 caracteres)")


@DocumentosFirmablesRouter.post(
    "/{id}/anular-para-correccion",
    summary="Anula un documento firmable para corrección administrativa (A7)"
)
@limiter.limit("10/minute")
def anular_documento_para_correccion(
    id: str,
    datos: AnularReporteRequest,
    request: Request,
    ticket_aal2: str = Header(..., alias="X-AAL2-Ticket", description="Ticket de step-up AAL2 requerido"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anula un documento firmable permitiendo corrección previa o cierre definitivo (A7).
    
    Reglas:
    - Chofer (Rol 6) ESTRICTAMENTE PROHIBIDO.
    - Rol 3 (Gerente) o Rol 4 (Contador) de la misma sucursal (o permiso explícito).
    - Si el documento ya tiene al menos una firma registrada, SOLO Rol 3 puede anularlo.
    - Step-Up AAL2 obligatorio (validación de ticket AAL2 fresco).
    - Registro auditable en AuditLog.
    """
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Formato de ID inválido: '{id}'")

    id_usuario = int(usuario.get("id_usuario") or usuario.get("IdUsuario") or 0)
    id_rol = int(usuario.get("id_rol") or usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))
    id_sucursal_usr = usuario.get("id_sucursal") or usuario.get("IdSucursal")

    # 1. Prohibición estricta a Choferes
    if id_rol == ROL_CHOFER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Los choferes o agentes de reparto no tienen autorización para anular documentos."
        )

    # 2. Bloqueo atómico del documento
    sql_doc = text("""
        SELECT id, "TipoReporte", "IdSucursal", "Estado", "CodigoVerificacion"
        FROM public."ReporteFirmable"
        WHERE id = :id
        FOR UPDATE;
    """)
    doc = db.execute(sql_doc, {"id": reporte_uuid}).mappings().first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Documento firmable '{id}' no encontrado")

    if doc["Estado"] == "ANULADO":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="El documento ya se encuentra en estado ANULADO.")

    # 3. Validación de alcance sucursal
    alcance.validar_recurso(doc["IdSucursal"], nombre_recurso="documento firmable", db=db)

    # 4. Autorización por Rol: solo Rol 3 (Gerente) o Rol 4 (Contador)
    if id_rol not in (ROL_GERENTE_GENERAL, ROL_CONTADOR) and not is_admin:
        # Verificar permiso explícito si existiera
        if not AutorizacionFirmaService.puede_crear_reporte(db, id_usuario, id_rol, doc["TipoReporte"], is_admin):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo Gerencia General (Rol 3) o Contabilidad (Rol 4) tienen autorización para anular documentos."
            )

    # Misma sucursal (Gerente y Admin pueden operar multisede)
    if id_rol != ROL_GERENTE_GENERAL and not is_admin and doc["IdSucursal"] != id_sucursal_usr:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tiene autorización para anular documentos de otra sucursal."
        )

    # 5. Si ya tiene firmas registradas, SOLO Rol 3 (Gerente) puede anular
    firmas_existentes = db.execute(text("""
        SELECT count(*) FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id;
    """), {"id": reporte_uuid}).scalar()

    if firmas_existentes > 0 and id_rol != ROL_GERENTE_GENERAL and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El documento ya cuenta con firmas digitales estampadas. Exclusivamente la Gerencia General (Rol 3) puede anularlo."
        )

    # 6. Validar y consumir Ticket Step-Up AAL2
    try:
        TicketFirmaService.validar_y_consumir_ticket_stepup(
            db=db,
            raw_token=ticket_aal2,
            id_usuario=id_usuario
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Ticket AAL2 inválido o expirado: {str(e)}"
        )

    # 7. Ejecutar anulación
    estado_anterior = doc["Estado"]
    db.execute(text("""
        UPDATE public."ReporteFirmable"
        SET "Estado" = 'ANULADO'
        WHERE id = :id;
    """), {"id": reporte_uuid})

    # 8. Registro en AuditLog
    db.execute(text("""
        INSERT INTO public."AuditLog" (
            "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado",
            "DatosAnteriores", "DatosNuevos", "FechaHora", "Detalle"
        ) VALUES (
            :uid, 'ANULACION_DOCUMENTO_FIRMABLE', 'ReporteFirmable', :id_reg,
            jsonb_build_object('estado_anterior', :estado_ant, 'firmas_previas', :firmas_prev),
            jsonb_build_object('estado_nuevo', 'ANULADO', 'motivo', :motivo),
            timezone('utc', now()),
            :detalle
        );
    """), {
        "uid": id_usuario if id_usuario > 0 else None,
        "id_reg": str(reporte_uuid),
        "estado_ant": estado_anterior,
        "firmas_prev": firmas_existentes,
        "motivo": datos.motivo,
        "detalle": f"Documento {doc['CodigoVerificacion']} ({doc['TipoReporte']}) anulado para corrección por usuario {id_usuario}. Motivo: {datos.motivo}"
    })
    db.commit()

    return {
        "mensaje": "Documento anulado para corrección exitosamente",
        "id": str(reporte_uuid),
        "estado": "ANULADO",
        "codigo_verificacion": doc["CodigoVerificacion"]
    }
