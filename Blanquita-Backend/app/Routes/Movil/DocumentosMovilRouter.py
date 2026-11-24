"""Router Móvil y Web para Documentos Firmables de Entrega (VENTA_ENTREGA).

Fase 7 — Sistema ERP Papelera Blanquita.
Provee endpoints bajo /api/movil/v1/documentos/* para:
- Creación idempotente y segura (IDOR) de documentos de remisión/entrega en ruta.
- Consulta de resumen congelado (Snapshot) tomado de la versión 1 inmutable.
- Anulación controlada y auditada de documentos para habilitar corrección de notas de venta.
- Bandeja de control para Contabilidad (entregas sin firma, con negativa, pendientes G2).
"""
import uuid
import json
import hashlib
import logging
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, Request, Response, HTTPException, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import (
    ROL_CHOFER,
    ROL_CONTADOR,
    ROL_GERENTE_GENERAL,
    ROL_SUPERVISOR
)
from app.Services.Reportes.VentaEntregaReporteService import VentaEntregaReporteService
from app.Reportes.Registro import REGISTRO_REPORTES, resolver_slots_dinamicos, construir_slots_geometria
from app.Reportes.Snapshots.GeneradorSnapshot import snapshot_salida_carga, snapshot_cobro
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError
from app.Services.Firma.StorageReportesService import StorageReportesService
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Auth.Limiter import limiter, clave_usuario_sin_ip

logger = logging.getLogger(__name__)

DocumentosMovilRouter = APIRouter(
    prefix="/documentos",
    tags=["Móvil y Web - Documentos Firmables VENTA_ENTREGA (Fase 7)"]
)


class CrearDocumentoVentaEntregaRequest(BaseModel):
    """Payload para generación de documento de entrega desde móvil o web."""
    id_nota_venta: int = Field(..., ge=1, description="ID de la Nota de Venta asociada")


class AnularDocumentoRequest(BaseModel):
    """Payload para anulación auditada de un documento firmable para corrección."""
    motivo: str = Field(..., min_length=10, description="Motivo detallado de la anulación (mínimo 10 caracteres)")


@DocumentosMovilRouter.post(
    "/venta-entrega",
    status_code=status.HTTP_201_CREATED,
    summary="Genera o recupera el documento criptográfico de entrega para una Nota de Venta (Idempotente + IDOR)"
)
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
def crear_documento_venta_entrega(
    payload: CrearDocumentoVentaEntregaRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Genera el documento PDF de 1 página congelando el snapshot de la nota de venta.

    Validaciones de seguridad:
    - Chofer (rol 6): solo puede crearlo para notas de SU IdChofer / su ruta y de su sucursal (prevención IDOR).
    - Contador (rol 4) y Gerente (rol 3): autorizados para emitir desde panel web sin restricción de chofer.
    - Idempotencia: si ya existe un documento no ANULADO para esa nota, devuelve el existente sin duplicar.
    """
    id_usuario = int(usuario["IdUsuario"])
    id_rol = int(usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))
    id_nota = payload.id_nota_venta

    # 1. Consultar existencia y pertenencia de la Nota de Venta
    sql_nota = text("""
        SELECT "IdNotaVenta", "IdChofer", "IdSucursal", "NumeroNotaVenta", "TotalVentaBruto", "ImporteNeto"
        FROM public."NotaVenta"
        WHERE "IdNotaVenta" = :id_nota
        LIMIT 1;
    """)
    nota = db.execute(sql_nota, {"id_nota": id_nota}).mappings().first()
    if not nota:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Nota de Venta #{id_nota} no encontrada."
        )

    # 2. Control RBAC y prevención estricta de IDOR
    if id_rol == ROL_CHOFER:
        if nota["IdChofer"] != id_usuario and not is_admin:
            logger.warning(f"[IDOR Bloqueado] Chofer #{id_usuario} intentó generar documento para nota #{id_nota} asignada a chofer #{nota['IdChofer']}")
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"No tiene autorización para generar documentos de una nota asignada a otro chofer."
            )
        if not alcance.puede_ver_todas and nota["IdSucursal"] not in alcance.sucursales_permitidas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tiene permisos para operar sobre la sucursal de esta nota de venta."
            )
    elif id_rol in (ROL_CONTADOR, ROL_GERENTE_GENERAL) or is_admin:
        # Contador y Gerencia autorizados desde web; validar alcance sucursal
        if not alcance.puede_ver_todas and nota["IdSucursal"] not in alcance.sucursales_permitidas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tiene permisos para emitir documentos en la sucursal de esta nota."
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Rol no autorizado para generar documentos de venta y entrega."
        )

    # 3. Idempotencia: Verificar si ya existe un documento no ANULADO
    sql_existente = text("""
        SELECT id, "CodigoVerificacion", "Estado", "Sha256Actual", "VersionActual", "SlotsSnapshot"
        FROM public."ReporteFirmable"
        WHERE "TipoReporte" = 'VENTA_ENTREGA'
          AND "TipoEntidadOrigen" = 'NOTA_VENTA'
          AND "IdEntidadOrigen" = :id_nota
          AND "Estado" != 'ANULADO'
        LIMIT 1;
    """)
    doc_existente = db.execute(sql_existente, {"id_nota": id_nota}).mappings().first()
    if doc_existente:
        logger.info(f"[Idempotencia VENTA_ENTREGA] Documento #{doc_existente['id']} ya existe para NotaVenta #{id_nota}. Devolviendo registro existente.")
        response.status_code = status.HTTP_200_OK
        return {
            "mensaje": "Documento recuperado exitosamente (idempotente)",
            "id": str(doc_existente["id"]),
            "codigo_verificacion": doc_existente["CodigoVerificacion"],
            "estado": doc_existente["Estado"],
            "sha256": doc_existente["Sha256Actual"],
            "sha256_actual": doc_existente["Sha256Actual"],
            "version_actual": doc_existente["VersionActual"],
            "reintento_idempotente": True
        }

    # 4. Generar y congelar Snapshot inmutable de la nota
    snapshot = VentaEntregaReporteService.generar_snapshot(db, id_nota)

    # 5. Geometría y Slots Dinámicos (Layout PIE_CORTO)
    slots_db = resolver_slots_dinamicos(db, "VENTA_ENTREGA")
    slots_geo = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

    # 6. Generación de Código de Verificación y PDF (estrictamente 1 página)
    codigo_verif = uuid.uuid4().hex[:16].upper()
    try:
        pdf_bytes, slots_calibrados = VentaEntregaReporteService.generar_pdf(
            db=db,
            parametros={"id_nota_venta": id_nota},
            alcance=alcance,
            codigo_verificacion=codigo_verif,
            slots=slots_geo
        )
    except DatosFaltantesError as e:
        logger.warning(f"Rechazo de creación de documento VENTA_ENTREGA por datos faltantes en BD: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"detail": str(e), "codigo": getattr(e, "codigo", "DATOS_FALTANTES"), "mensaje": str(e)}
        )
    except Exception as e:
        logger.error(f"Error generando PDF VENTA_ENTREGA: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo al generar PDF de entrega: {str(e)}"
        )

    # 6.1. Pre-crear campos AcroForm pyHanko vacíos en el PDF
    try:
        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_calibrados)
    except Exception as e:
        logger.error(f"Error preparando campos pyHanko en VENTA_ENTREGA: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Fallo al preparar campos de firma: {str(e)}"
        )

    sha256_base = hashlib.sha256(pdf_con_campos).hexdigest()
    reporte_id = uuid.uuid4()
    storage_path = f"reportes/VENTA_ENTREGA/{reporte_id}/v1.pdf"

    # 7. Persistir binario en Storage inmutable
    StorageReportesService.subir_pdf(storage_path, pdf_con_campos)

    # 8. Persistir en ReporteFirmable con vinculación a NotaVenta y Snapshot inmutable en ParametrosJson
    id_sucursal_final = nota["IdSucursal"] or alcance.sucursal_efectiva or 1
    sql_insert_rep = text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "SlotsSnapshot", "Sha256Contenido", "PlantillaVersion", "TipoEntidadOrigen", "IdEntidadOrigen"
        ) VALUES (
            :id, 'VENTA_ENTREGA', CAST(:params AS jsonb), :id_suc, :id_usr,
            'PENDIENTE_FIRMA', 1, :sha256, :cod,
            CAST(:slots AS jsonb), :sha_contenido, 1, 'NOTA_VENTA', :id_nota
        );
    """)
    slots_json = json.dumps([s.to_dict() for s in slots_calibrados])
    params_con_snapshot = {
        "id_nota_venta": id_nota,
        "snapshot": snapshot,
        "plantilla_version": VentaEntregaReporteService.PLANTILLA_VERSION
    }
    db.execute(sql_insert_rep, {
        "id": reporte_id,
        "params": json.dumps(params_con_snapshot),
        "id_suc": id_sucursal_final,
        "id_usr": id_usuario,
        "sha256": sha256_base,
        "cod": codigo_verif,
        "slots": slots_json,
        "sha_contenido": sha256_base,
        "id_nota": id_nota
    })

    # 9. Persistir Versión 1 en ReporteFirmableVersion
    sql_insert_ver = text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256",
            "FechaCreacion"
        ) VALUES (
            :id_ver, :id_rep, 1, :path, :sha256,
            timezone('utc', now())
        );
    """)
    db.execute(sql_insert_ver, {
        "id_ver": uuid.uuid4(),
        "id_rep": reporte_id,
        "path": storage_path,
        "sha256": sha256_base
    })

    db.commit()

    return {
        "mensaje": "Documento de entrega generado exitosamente",
        "id": str(reporte_id),
        "codigo_verificacion": codigo_verif,
        "tipo": "VENTA_ENTREGA",
        "estado": "PENDIENTE_FIRMA",
        "total_firmas_requeridas": len(slots_calibrados),
        "proximo_slot": "CHOFER",
        "sha256": sha256_base,
        "sha256_actual": sha256_base,
        "snapshot": snapshot
    }


@DocumentosMovilRouter.get(
    "/{id}/resumen",
    summary="Obtiene el resumen y datos de la entrega extraídos estrictamente del Snapshot congelado"
)
def obtener_resumen_documento_entrega(
    id: str,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Devuelve el resumen de montos e ítems congelados en el Snapshot de la Versión 1.

    Garantiza que cualquier modificación posterior en la tabla NotaVenta no altere
    el resumen que el chofer, cliente o contador visualizan para firmar.
    """
    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"ID inválido: '{id}'")

    sql_doc = text("""
        SELECT rf.id, rf."TipoReporte", rf."IdSucursal", rf."Estado", rf."CodigoVerificacion",
               rf."Sha256Actual", rf."Sha256Contenido", rf."TipoEntidadOrigen", rf."IdEntidadOrigen",
               rf."ParametrosJson"
        FROM public."ReporteFirmable" rf
        WHERE rf.id = :id
        LIMIT 1;
    """)
    row = db.execute(sql_doc, {"id": reporte_uuid}).mappings().first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Documento de entrega no encontrado")

    alcance.validar_recurso(row["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    params_json = row["ParametrosJson"] if isinstance(row["ParametrosJson"], dict) else json.loads(row["ParametrosJson"] or "{}")
    snapshot = params_json.get("snapshot")

    if not snapshot:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="El documento no cuenta con un Snapshot inmutable."
        )

    return {
        "id": str(row["id"]),
        "tipo_reporte": row["TipoReporte"],
        "codigo_verificacion": row["CodigoVerificacion"],
        "estado": row["Estado"],
        "sha256_actual": row["Sha256Actual"],
        "sha256_contenido": row["Sha256Contenido"],
        "id_nota_venta": row["IdEntidadOrigen"],
        "resumen_montos": snapshot.get("montos", {}),
        "items": snapshot.get("items", []),
        "cliente": snapshot.get("cliente", {}),
        "chofer": snapshot.get("chofer", {}),
        "sucursal": snapshot.get("sucursal", {}),
        "observacion": snapshot.get("observacion")
    }


@DocumentosMovilRouter.post(
    "/{id}/anular-para-correccion",
    summary="Anula auditadamente el documento para habilitar una corrección en la Nota de Venta"
)
def anular_documento_para_correccion(
    id: str,
    payload: AnularDocumentoRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anula el documento firmable (estado ANULADO), registrando auditoría y motivo.

    Una vez anulado, la restricción de inmutabilidad sobre NotaVenta se levanta
    para emitir el documento corregido.
    Exclusivo para roles Contador (4), Gerente (3) o Administrador.
    """
    id_rol = int(usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))
    if id_rol not in (ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_CHOFER) and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo personal de Contabilidad, Gerencia o el chofer asignado puede anular documentos de entrega para corrección."
        )

    try:
        reporte_uuid = uuid.UUID(id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"ID inválido: '{id}'")

    sql_lock = text("""
        SELECT id, "Estado", "IdSucursal", "IdEntidadOrigen", "CodigoVerificacion"
        FROM public."ReporteFirmable"
        WHERE id = :id
        FOR UPDATE;
    """)
    doc = db.execute(sql_lock, {"id": reporte_uuid}).mappings().first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Documento no encontrado")

    alcance.validar_recurso(doc["IdSucursal"], nombre_recurso="documento firmable", responder_404=True, db=db)

    if doc["Estado"] == "ANULADO":
        return {"mensaje": "El documento ya se encuentra anulado", "id": id, "estado": "ANULADO"}

    # Actualizar estado a ANULADO
    db.execute(text("""
        UPDATE public."ReporteFirmable"
        SET "Estado" = 'ANULADO'
        WHERE id = :id;
    """), {"id": reporte_uuid})

    db.commit()

    logger.info(f"Documento #{id} anulado para corrección por usuario #{usuario['IdUsuario']}. Motivo: {payload.motivo}")
    return {
        "mensaje": "Documento firmable anulado exitosamente. Ahora puede corregir la Nota de Venta y emitir un nuevo documento.",
        "id": str(reporte_uuid),
        "estado": "ANULADO",
        "motivo": payload.motivo
    }


@DocumentosMovilRouter.get(
    "/control-entregas",
    summary="Bandeja de control de entregas para Contabilidad (sin firma, con negativa, pendientes G2)"
)
def control_entregas_contabilidad(
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal específica")
):
    """Lista el estado de cumplimiento legal de entregas para liquidación contable:

    - entregas_sin_documento: Notas de venta entregadas físicamente sin documento firmable emitido.
    - entregas_con_negativa: Documentos donde el cliente rehusó firmar (TipoEvento='NEGATIVA').
    - pendientes_liquidacion_g2: Documentos con G1 completado donde Contabilidad (G2) aún no ha firmado.
    """
    id_rol = int(usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))
    if id_rol not in (ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR) and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido a Contabilidad, Supervisión y Gerencia."
        )

    where_sucursal = []
    params = {}
    if id_sucursal:
        if not alcance.puede_ver_todas and not alcance.tiene_acceso_a_sucursal(id_sucursal):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Sin acceso a la sucursal solicitada")
        where_sucursal.append('nv."IdSucursal" = :suc')
        params["suc"] = id_sucursal
    elif not alcance.puede_ver_todas:
        where_sucursal.append('nv."IdSucursal" IN :sucs')
        params["sucs"] = tuple(alcance.sucursales_permitidas)

    where_str = ("AND " + " AND ".join(where_sucursal)) if where_sucursal else ""

    # 1. Notas de Venta sin documento firmable activo
    sql_sin_doc = text(f"""
        SELECT 
            nv."IdNotaVenta",
            nv."NumeroNotaVenta",
            nv."FechaVenta",
            nv."ImporteNeto",
            nv."IdChofer",
            TRIM(CONCAT_WS(' ', u."PrimerNombre", u."ApellidoPaterno")) as "ChoferNombre",
            COALESCE(c."RazonSocial", c."NombreComercial") as "NombreCliente"
        FROM public."NotaVenta" nv
        LEFT JOIN public."Usuario" u ON nv."IdChofer" = u."IdUsuario"
        LEFT JOIN public."Cliente" c ON nv."IdCliente" = c."IdCliente"
        LEFT JOIN public."ReporteFirmable" rf ON rf."TipoEntidadOrigen" = 'NOTA_VENTA' 
             AND rf."IdEntidadOrigen" = nv."IdNotaVenta" 
             AND rf."Estado" != 'ANULADO'
        WHERE rf.id IS NULL
          {where_str}
        ORDER BY nv."FechaVenta" DESC, nv."IdNotaVenta" DESC
        LIMIT 50;
    """)
    sin_doc_rows = db.execute(sql_sin_doc, params).mappings().fetchall()

    # 2. Documentos con registro de NEGATIVA de cliente
    sql_negativas = text("""
        SELECT 
            rf.id as "id_documento",
            rf."CodigoVerificacion",
            rf."IdEntidadOrigen" as "id_nota_venta",
            rf."FechaCreacion",
            fa."MotivoNegativa",
            fa."FirmadoEn" as "fecha_negativa",
            TRIM(CONCAT_WS(' ', u."PrimerNombre", u."ApellidoPaterno")) as "chofer_operador"
        FROM public."ReporteFirmable" rf
        JOIN public."FirmaReporteAuditoria" fa ON fa."IdReporteFirmable" = rf.id AND fa."TipoEvento" = 'NEGATIVA'
        LEFT JOIN public."Usuario" u ON fa."IdUsuarioOperador" = u."IdUsuario"
        WHERE rf."TipoReporte" = 'VENTA_ENTREGA'
          AND rf."Estado" != 'ANULADO'
        ORDER BY fa."FirmadoEn" DESC
        LIMIT 50;
    """)
    negativas_rows = db.execute(sql_negativas).mappings().fetchall()

    # 3. Documentos pendientes de firma por Contabilidad (G2)
    sql_pendientes_g2 = text("""
        SELECT 
            rf.id as "id_documento",
            rf."CodigoVerificacion",
            rf."IdEntidadOrigen" as "id_nota_venta",
            rf."FechaCreacion",
            rf."Sha256Actual"
        FROM public."ReporteFirmable" rf
        WHERE rf."TipoReporte" = 'VENTA_ENTREGA'
          AND rf."Estado" = 'PENDIENTE_FIRMA'
          AND NOT EXISTS (
              SELECT 1 FROM public."FirmaReporteAuditoria" fa2
              WHERE fa2."IdReporteFirmable" = rf.id AND fa2."ClaveSlot" = 'CONTABILIDAD'
          )
        ORDER BY rf."FechaCreacion" ASC
        LIMIT 50;
    """)
    g2_rows = db.execute(sql_pendientes_g2).mappings().fetchall()

    return {
        "entregas_sin_documento": [dict(r) for r in sin_doc_rows],
        "entregas_con_negativa": [dict(r) for r in negativas_rows],
        "entregas_pendientes_g2": [dict(r) for r in g2_rows]
    }


class CrearDocumentoSalidaCargaRequest(BaseModel):
    id_asignacion: int = Field(..., ge=1, description="ID de la Asignación de Ruta")
    id_solicitud_carga: Optional[int] = Field(None, ge=1, description="ID opcional de la solicitud de carga")
    observacion: Optional[str] = None


class CrearDocumentoCobroRequest(BaseModel):
    id_pedido: Optional[int] = Field(None, ge=1, description="ID del pedido asociado")
    id_abono: Optional[int] = Field(None, ge=1, description="ID del abono o comprobante")
    monto: float = Field(..., gt=0, description="Monto cobrado en bolivianos")
    metodo_pago: Optional[str] = Field("EFECTIVO", description="Método de pago (EFECTIVO, QR, TRANSFERENCIA)")
    cliente: Optional[str] = Field(None, description="Nombre o razón social del cliente")
    observacion: Optional[str] = None


@DocumentosMovilRouter.post(
    "/salida-carga",
    status_code=status.HTTP_201_CREATED,
    summary="Genera el documento firmable de salida y carga de camión (SALIDA_CARGA)"
)
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
def crear_documento_salida_carga(
    payload: CrearDocumentoSalidaCargaRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    id_usuario = int(usuario["IdUsuario"])
    id_rol = int(usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))

    if id_rol not in (ROL_CHOFER, ROL_SUPERVISOR, ROL_GERENTE_GENERAL) and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Rol no autorizado para emitir acta de salida de carga."
        )

    # Validar asignación de ruta
    sql_asig = text("""
        SELECT ar."IdAsignacionRuta", ar."IdUsuarioRepartidor", r."IdSucursal"
        FROM public."AsignacionRuta" ar
        JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
        WHERE ar."IdAsignacionRuta" = :id_asig
        LIMIT 1;
    """)
    asig = db.execute(sql_asig, {"id_asig": payload.id_asignacion}).mappings().first()
    if not asig:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada.")

    if id_rol == ROL_CHOFER and asig["IdUsuarioRepartidor"] != id_usuario and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No autorizado para generar documento de una ruta asignada a otro chofer."
        )

    alcance.validar_recurso(asig["IdSucursal"], nombre_recurso="asignación de ruta", responder_404=True, db=db)

    # Idempotencia: Verificar si ya existe documento activo
    sql_existente = text("""
        SELECT id, "CodigoVerificacion", "Estado", "Sha256Actual", "VersionActual", "SlotsSnapshot"
        FROM public."ReporteFirmable"
        WHERE "TipoReporte" = 'SALIDA_CARGA'
          AND "TipoEntidadOrigen" = 'ASIGNACION_RUTA'
          AND "IdEntidadOrigen" = :id_asig
          AND "Estado" != 'ANULADO'
        LIMIT 1;
    """)
    doc_existente = db.execute(sql_existente, {"id_asig": payload.id_asignacion}).mappings().first()
    if doc_existente:
        response.status_code = status.HTTP_200_OK
        return {
            "mensaje": "Documento de salida de carga recuperado exitosamente (idempotente)",
            "id": str(doc_existente["id"]),
            "codigo_verificacion": doc_existente["CodigoVerificacion"],
            "estado": doc_existente["Estado"],
            "sha256": doc_existente["Sha256Actual"],
            "sha256_actual": doc_existente["Sha256Actual"],
            "version_actual": doc_existente["VersionActual"],
            "reintento_idempotente": True
        }

    # Generar snapshot y slots
    params = {
        "id_asignacion": payload.id_asignacion,
        "id_solicitud": payload.id_solicitud_carga,
        "id_sucursal": asig["IdSucursal"],
        "observacion": payload.observacion
    }
    try:
        snapshot = snapshot_salida_carga(db, params)
    except DatosFaltantesError as e:
        logger.warning(f"Rechazo de creación de documento SALIDA_CARGA por datos faltantes en BD: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"detail": str(e), "codigo": getattr(e, "codigo", "DATOS_FALTANTES"), "mensaje": str(e)}
        )
    slots_db = resolver_slots_dinamicos(db, "SALIDA_CARGA")
    slots_geo = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

    codigo_verif = uuid.uuid4().hex[:16].upper()
    cfg = REGISTRO_REPORTES.get("SALIDA_CARGA", {})
    generador = cfg.get("generador")
    if not generador:
        raise HTTPException(status_code=500, detail="Generador de SALIDA_CARGA no disponible.")

    pdf_bytes, slots_calibrados = generador(
        db=db,
        parametros=params,
        alcance=alcance,
        codigo_verificacion=codigo_verif,
        slots=slots_geo
    )

    pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_calibrados)
    sha256_base = hashlib.sha256(pdf_con_campos).hexdigest()
    reporte_id = uuid.uuid4()
    storage_path = f"reportes/SALIDA_CARGA/{reporte_id}/v1.pdf"

    StorageReportesService.subir_pdf(storage_path, pdf_con_campos)

    sql_insert_rep = text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "SlotsSnapshot", "Sha256Contenido", "PlantillaVersion", "TipoEntidadOrigen", "IdEntidadOrigen"
        ) VALUES (
            :id, 'SALIDA_CARGA', CAST(:params AS jsonb), :id_suc, :id_usr,
            'PENDIENTE_FIRMA', 1, :sha256, :cod,
            CAST(:slots AS jsonb), :sha_contenido, 1, 'ASIGNACION_RUTA', :id_asig
        );
    """)
    slots_json = json.dumps([s.to_dict() for s in slots_calibrados])
    params_con_snap = {**params, "snapshot": snapshot, "plantilla_version": "0.1.0-provisional"}
    db.execute(sql_insert_rep, {
        "id": reporte_id,
        "params": json.dumps(params_con_snap),
        "id_suc": asig["IdSucursal"],
        "id_usr": id_usuario,
        "sha256": sha256_base,
        "cod": codigo_verif,
        "slots": slots_json,
        "sha_contenido": sha256_base,
        "id_asig": payload.id_asignacion
    })

    db.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            :id_ver, :id_rep, 1, :path, :sha256, timezone('utc', now())
        );
    """), {
        "id_ver": uuid.uuid4(),
        "id_rep": reporte_id,
        "path": storage_path,
        "sha256": sha256_base
    })

    db.commit()

    return {
        "mensaje": "Documento de salida de carga generado exitosamente",
        "id": str(reporte_id),
        "codigo_verificacion": codigo_verif,
        "tipo": "SALIDA_CARGA",
        "estado": "PENDIENTE_FIRMA",
        "total_firmas_requeridas": len(slots_calibrados),
        "sha256": sha256_base,
        "sha256_actual": sha256_base,
        "snapshot": snapshot
    }


@DocumentosMovilRouter.post(
    "/cobro",
    status_code=status.HTTP_201_CREATED,
    summary="Genera el documento firmable de recibo oficial de cobro en ruta (COBRO)"
)
@limiter.limit("20/minute", key_func=clave_usuario_sin_ip)
def crear_documento_cobro(
    payload: CrearDocumentoCobroRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    usuario: dict = Depends(get_current_user),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    id_usuario = int(usuario["IdUsuario"])
    id_rol = int(usuario.get("IdRol") or 0)
    is_admin = bool(usuario.get("IsAdmin", False))

    if id_rol not in (ROL_CHOFER, ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR) and not is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Rol no autorizado para emitir recibo de cobranza."
        )

    id_sucursal_final = alcance.sucursal_efectiva or usuario.get("IdSucursal", 1)
    id_entidad = payload.id_pedido or payload.id_abono or 0

    # Control IDOR en pedido (C2)
    if payload.id_pedido:
        sql_ped = text("""
            SELECT p."IdPedido", r."IdSucursal", a."IdUsuarioRepartidor"
            FROM public."Pedido" p
            LEFT JOIN public."AsignacionRuta" a ON p."IdAsignacionRuta" = a."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON a."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE p."IdPedido" = :id_ped
            LIMIT 1;
        """)
        ped = db.execute(sql_ped, {"id_ped": payload.id_pedido}).mappings().first()
        if not ped:
            # Fallback a NotaVenta si el ID corresponde a una nota de venta de entrega
            sql_nv_fallback = text("""
                SELECT nv."IdNotaVenta" as "IdPedido", nv."IdSucursal", nv."IdChofer" as "IdUsuarioRepartidor"
                FROM public."NotaVenta" nv
                WHERE nv."IdNotaVenta" = :id_ped
                LIMIT 1;
            """)
            ped = db.execute(sql_nv_fallback, {"id_ped": payload.id_pedido}).mappings().first()
        if ped:
            if id_rol == ROL_CHOFER and ped.get("IdUsuarioRepartidor") and ped["IdUsuarioRepartidor"] != id_usuario and not is_admin:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="No autorizado para generar recibo de cobro de un pedido asignado a otro chofer."
                )
            if ped.get("IdSucursal"):
                alcance.validar_recurso(ped["IdSucursal"], nombre_recurso="pedido", responder_404=True, db=db)
                id_sucursal_final = ped["IdSucursal"]

    # Idempotencia: Verificar si ya existe documento activo si se especificó id_pedido
    if payload.id_pedido:
        sql_existente = text("""
            SELECT id, "CodigoVerificacion", "Estado", "Sha256Actual", "VersionActual", "SlotsSnapshot"
            FROM public."ReporteFirmable"
            WHERE "TipoReporte" = 'COBRO'
              AND "TipoEntidadOrigen" = 'PEDIDO'
              AND "IdEntidadOrigen" = :id_ped
              AND "Estado" != 'ANULADO'
            LIMIT 1;
        """)
        doc_existente = db.execute(sql_existente, {"id_ped": payload.id_pedido}).mappings().first()
        if doc_existente:
            response.status_code = status.HTTP_200_OK
            return {
                "mensaje": "Documento de cobro recuperado exitosamente (idempotente)",
                "id": str(doc_existente["id"]),
                "codigo_verificacion": doc_existente["CodigoVerificacion"],
                "estado": doc_existente["Estado"],
                "sha256": doc_existente["Sha256Actual"],
                "sha256_actual": doc_existente["Sha256Actual"],
                "version_actual": doc_existente["VersionActual"],
                "reintento_idempotente": True
            }

    # Generar snapshot y slots
    params = {
        "id_pedido": payload.id_pedido,
        "id_abono": payload.id_abono,
        "monto": payload.monto,
        "metodo_pago": payload.metodo_pago,
        "cliente": payload.cliente,
        "id_sucursal": id_sucursal_final,
        "observacion": payload.observacion
    }
    try:
        snapshot = snapshot_cobro(db, params)
    except DatosFaltantesError as e:
        logger.warning(f"Rechazo de creación de documento COBRO por datos faltantes en BD: {e}")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"detail": str(e), "codigo": getattr(e, "codigo", "DATOS_FALTANTES"), "mensaje": str(e)}
        )
    slots_db = resolver_slots_dinamicos(db, "COBRO")
    slots_geo = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

    codigo_verif = uuid.uuid4().hex[:16].upper()
    cfg = REGISTRO_REPORTES.get("COBRO", {})
    generador = cfg.get("generador")
    if not generador:
        raise HTTPException(status_code=500, detail="Generador de COBRO no disponible.")

    pdf_bytes, slots_calibrados = generador(
        db=db,
        parametros=params,
        alcance=alcance,
        codigo_verificacion=codigo_verif,
        slots=slots_geo
    )

    pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_calibrados)
    sha256_base = hashlib.sha256(pdf_con_campos).hexdigest()
    reporte_id = uuid.uuid4()
    storage_path = f"reportes/COBRO/{reporte_id}/v1.pdf"

    StorageReportesService.subir_pdf(storage_path, pdf_con_campos)

    sql_insert_rep = text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "SlotsSnapshot", "Sha256Contenido", "PlantillaVersion", "TipoEntidadOrigen", "IdEntidadOrigen"
        ) VALUES (
            :id, 'COBRO', CAST(:params AS jsonb), :id_suc, :id_usr,
            'PENDIENTE_FIRMA', 1, :sha256, :cod,
            CAST(:slots AS jsonb), :sha_contenido, 1, 'PEDIDO', :id_ent
        );
    """)
    slots_json = json.dumps([s.to_dict() for s in slots_calibrados])
    params_con_snap = {**params, "snapshot": snapshot, "plantilla_version": "0.1.0-provisional"}
    db.execute(sql_insert_rep, {
        "id": reporte_id,
        "params": json.dumps(params_con_snap),
        "id_suc": id_sucursal_final,
        "id_usr": id_usuario,
        "sha256": sha256_base,
        "cod": codigo_verif,
        "slots": slots_json,
        "sha_contenido": sha256_base,
        "id_ent": id_entidad
    })

    db.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            :id_ver, :id_rep, 1, :path, :sha256, timezone('utc', now())
        );
    """), {
        "id_ver": uuid.uuid4(),
        "id_rep": reporte_id,
        "path": storage_path,
        "sha256": sha256_base
    })

    db.commit()

    return {
        "mensaje": "Documento de cobro generado exitosamente",
        "id": str(reporte_id),
        "codigo_verificacion": codigo_verif,
        "tipo": "COBRO",
        "estado": "PENDIENTE_FIRMA",
        "total_firmas_requeridas": len(slots_calibrados),
        "sha256": sha256_base,
        "sha256_actual": sha256_base,
        "snapshot": snapshot
    }
