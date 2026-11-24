"""Pruebas Exhaustivas de Fase 4 — Registro de Reportes, Documentos Firmables, Hoja de Firmas y Piloto.

Valida:
1. POST /documentos-firmables con datos válidos -> 201, BD poblada, archivo en storage mock y campos pyHanko presentes.
2. Intento de crear con rol no autorizado -> 403.
3. Intento de crear para sucursal ajena -> 403.
4. El hash del PDF guardado coincide EXACTAMENTE con el SHA-256 calculado.
5. Compensación de almacenamiento: si falla la inserción en BD, el archivo en Storage se elimina.
6. Zero side-effects: los reportes legacy continúan funcionando intactos y sin hoja de firmas.
7. Consulta de /documentos-firmables/tipos filtra estrictamente según el rol del usuario autenticado.
8. Aislamiento IDOR por sucursal en /documentos-firmables/{id} y descarga de PDF.
"""
import io
import uuid
import hashlib
from datetime import datetime
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from pyhanko.pdf_utils.reader import PdfFileReader

from app.main import app
from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import (
    ROL_OPERADOR,
    ROL_GERENTE_GENERAL,
    ROL_CONTADOR,
    ROL_SUPERVISOR,
    ROL_CHOFER
)
from app.Reportes.reporte import Reporte
from app.Reportes.Registro import REGISTRO_REPORTES
from app.Services.Firma.StorageReportesService import StorageReportesService, _STORAGE_MEMORIA_FALLBACK


# =============================================================================
# HELPERS
# =============================================================================

def _obtener_usuario_bd(db_session, rol_id=4):
    """Busca un usuario con el rol dado para cumplir las FKs."""
    row = db_session.execute(
        text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = :rol LIMIT 1;'),
        {"rol": rol_id}
    ).fetchone()
    if row:
        return {"id_usuario": row[0], "email": f"usuario_{row[0]}@blanquita.com", "id_rol": rol_id}

    row_alt = db_session.execute(text('SELECT "IdUsuario" FROM public."Usuario" LIMIT 1;')).fetchone()
    if row_alt:
        return {"id_usuario": row_alt[0], "email": f"usuario_{row_alt[0]}@blanquita.com", "id_rol": rol_id}

    return {"id_usuario": 1, "email": "usuario_test@blanquita.com", "id_rol": rol_id}


# =============================================================================
# 1. CREACIÓN EXITOSA, CAMPOS PYHANKO Y HASH EXACTO
# =============================================================================

def test_crear_documento_firmable_exitoso_y_campos_pyhanko(db_session_rollback):
    """POST /documentos-firmables genera PDF, pre-crea campos pyHanko y persiste en BD y Storage."""
    usuario_contador = _obtener_usuario_bd(db_session_rollback, ROL_CONTADOR)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": usuario_contador["id_usuario"],
        "id_rol": ROL_CONTADOR,
        "is_admin": False,
        "email": usuario_contador["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=usuario_contador["id_usuario"],
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        payload = {
            "tipo_reporte": "FLUJO_CAJA",
            "parametros": {
                "tipo": "TODOS",
                "metodo_pago": "TODOS"
            },
            "id_sucursal": 1
        }
        resp = client.post("/documentos-firmables", json=payload)
        assert resp.status_code == 201, f"Error en creación: {resp.text}"
        data = resp.json()

        assert "id" in data
        assert "codigo_verificacion" in data
        assert data["tipo"] == "FLUJO_CAJA"
        assert data["estado"] == "PENDIENTE_FIRMA"
        assert data["total_firmas_requeridas"] == 2
        assert data["proximo_slot"] == "CONTABILIDAD"
        assert "sha256" in data
        sha256_creado = data["sha256"]

        # Verificar persistencia en ReporteFirmable y SlotsSnapshot
        reporte_id = data["id"]
        row_rep = db_session_rollback.execute(
            text('SELECT "TipoReporte", "Estado", "SlotsSnapshot", "Sha256Actual" FROM public."ReporteFirmable" WHERE id = :id;'),
            {"id": reporte_id}
        ).fetchone()
        assert row_rep is not None
        assert row_rep[0] == "FLUJO_CAJA"
        assert row_rep[1] == "PENDIENTE_FIRMA"
        assert len(row_rep[2]) == 2
        assert row_rep[3] == sha256_creado

        # Descargar el PDF mediante el endpoint oficial
        resp_pdf = client.get(f"/documentos-firmables/{reporte_id}/pdf")
        assert resp_pdf.status_code == 200
        assert resp_pdf.headers["content-type"] == "application/pdf"
        pdf_bytes = resp_pdf.content

        # 4. Validar que el SHA-256 del binario coincide EXACTAMENTE
        hash_calculado = hashlib.sha256(pdf_bytes).hexdigest()
        assert hash_calculado == sha256_creado

        # Validar campos pyHanko presentes en el PDF
        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        total_paginas = int(reader.root["/Pages"]["/Count"])
        assert total_paginas >= 2, "Debe contener al menos la página de contenido y la hoja de firmas"

        # pyHanko: verificar los campos AcroForm existentes
        from pyhanko.sign import fields as pyhanko_fields
        field_names = [name for name, _, _ in pyhanko_fields.enumerate_sig_fields(reader)]

        assert "Firma_CONTABILIDAD" in field_names
        assert "Firma_GERENCIA_GENERAL" in field_names

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 2. INTENTO DE CREAR CON ROL NO AUTORIZADO (403)
# =============================================================================

def test_crear_documento_firmable_rol_no_autorizado(db_session_rollback):
    """Un chofer u operador no puede emitir un reporte de Flujo de Caja (403)."""
    usuario_chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": usuario_chofer["id_usuario"],
        "id_rol": ROL_CHOFER,
        "is_admin": False,
        "email": usuario_chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=usuario_chofer["id_usuario"],
        puede_ver_todas=False,
        sucursales_permitidas=[1],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        payload = {
            "tipo_reporte": "FLUJO_CAJA",
            "parametros": {},
            "id_sucursal": 1
        }
        resp = client.post("/documentos-firmables", json=payload)
        assert resp.status_code == 403
        assert "no autorizado" in resp.text.lower()
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 3. INTENTO DE CREAR PARA SUCURSAL AJENA (403)
# =============================================================================

def test_crear_documento_firmable_sucursal_ajena_403(db_session_rollback):
    """Un contador de sede fija Potosí (sucursal 2) intentando emitir en Sucre (1) es rechazado con 403."""
    usuario_contador = _obtener_usuario_bd(db_session_rollback, ROL_CONTADOR)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": usuario_contador["id_usuario"],
        "id_rol": ROL_CONTADOR,
        "is_admin": False,
        "email": usuario_contador["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=usuario_contador["id_usuario"],
        puede_ver_todas=False,
        sucursales_permitidas=[2],
        sucursal_efectiva=2,
        sucursal_asignada_defecto=2
    )

    client = TestClient(app)
    try:
        payload = {
            "tipo_reporte": "FLUJO_CAJA",
            "parametros": {},
            "id_sucursal": 1  # Intento de emitir para Sucre teniendo sede fija en Potosí
        }
        resp = client.post("/documentos-firmables", json=payload)
        assert resp.status_code == 403
        assert "no tiene permisos" in resp.text.lower()
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 4. COMPENSACIÓN EN STORAGE ANTE FALLO EN BD
# =============================================================================

def test_compensacion_storage_si_falla_bd(db_session_rollback, monkeypatch):
    """Si la BD falla después de subir el archivo a Storage, se compensa borrando el archivo."""
    usuario_contador = _obtener_usuario_bd(db_session_rollback, ROL_CONTADOR)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": usuario_contador["id_usuario"],
        "id_rol": ROL_CONTADOR,
        "is_admin": False,
        "email": usuario_contador["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=usuario_contador["id_usuario"],
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    archivo_eliminado_tracker = {"eliminado": False, "ruta": None}

    def mock_eliminar_pdf(ruta):
        archivo_eliminado_tracker["eliminado"] = True
        archivo_eliminado_tracker["ruta"] = ruta
        return True

    monkeypatch.setattr(StorageReportesService, "eliminar_pdf", mock_eliminar_pdf)

    # Forzar error de BD al hacer commit o insert
    orig_execute = db_session_rollback.execute

    def mock_execute_fallo(*args, **kwargs):
        query_str = str(args[0]) if args else ""
        if "INSERT INTO public.\"ReporteFirmable\"" in query_str:
            raise RuntimeError("Fallo simulado de base de datos para probar compensación")
        return orig_execute(*args, **kwargs)

    client = TestClient(app)
    try:
        with patch.object(db_session_rollback, "execute", side_effect=mock_execute_fallo):
            payload = {
                "tipo_reporte": "FLUJO_CAJA",
                "parametros": {},
                "id_sucursal": 1
            }
            resp = client.post("/documentos-firmables", json=payload)
            assert resp.status_code == 500

        # Verificar que se invocó la compensación de borrado
        assert archivo_eliminado_tracker["eliminado"] is True
        assert "FLUJO_CAJA" in str(archivo_eliminado_tracker["ruta"])
        assert "_base.pdf" in str(archivo_eliminado_tracker["ruta"])
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 5. ZERO SIDE-EFFECTS EN REPORTES LEGACY
# =============================================================================

def test_reportes_legacy_sin_hoja_firmas_y_zero_side_effects():
    """Reporte.a_pdf() sin con_firmas() produce exactamente el reporte estándar sin hoja anexa ni campos."""
    rep_legacy = Reporte(
        titulo="Reporte Legacy Operativo",
        subtitulo="Prueba de Cero Efectos Secundarios"
    )
    rep_legacy.titulo_seccion("Datos de Producción")
    columnas = [("Item", "item"), ("Cantidad", "cant")]
    filas = [{"item": "Bobina Kraft 100g", "cant": 15}]
    rep_legacy.tabla(columnas, filas)

    pdf_bytes = rep_legacy.a_pdf()
    assert pdf_bytes is not None and len(pdf_bytes) > 0

    reader = PdfFileReader(io.BytesIO(pdf_bytes))
    total_paginas = int(reader.root["/Pages"]["/Count"])
    assert total_paginas == 1, "Un reporte corto legacy sin firmas debe tener 1 sola página"

    # Verificar que no tiene campos AcroForm ni hoja de firmas
    acro_form = reader.root.get("/AcroForm")
    assert acro_form is None or len(acro_form.get("/Fields", [])) == 0

    # Segundo reporte legacy para verificar determinismo y estabilidad
    rep_legacy_2 = Reporte(
        titulo="Reporte Legacy Operativo 2",
        subtitulo="Prueba de Cero Efectos Secundarios 2"
    )
    rep_legacy_2.titulo_seccion("Ventas Diarias")
    rep_legacy_2.tabla([("Vendedor", "vendedor"), ("Total", "total")], [{"vendedor": "Kevin", "total": 1200}])
    pdf_bytes_2 = rep_legacy_2.a_pdf()

    reader_2 = PdfFileReader(io.BytesIO(pdf_bytes_2))
    assert int(reader_2.root["/Pages"]["/Count"]) == 1


# =============================================================================
# 6. FILTRADO DE /TIPOS SEGÚN EL ROL DEL LLAMADOR
# =============================================================================

def test_catalogo_tipos_filtra_por_rol(db_session_rollback):
    """GET /documentos-firmables/tipos solo lista los tipos autorizados para el rol del llamador."""
    # Caso A: Contador (rol 4)
    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": 1, "id_rol": ROL_CONTADOR, "is_admin": False, "email": "contador@blanquita.com"
    }

    client = TestClient(app)
    try:
        resp = client.get("/documentos-firmables/tipos")
        assert resp.status_code == 200
        tipos_contador = resp.json()
        tipos_nombres = [t["tipo"] for t in tipos_contador]
        assert "FLUJO_CAJA" in tipos_nombres
        assert "PLANILLA" in tipos_nombres
        assert "REPORTE_RRHH" in tipos_nombres
        assert "SALIDA_CARGA" not in tipos_nombres  # Salida de carga es para Producción / Chofer

        # Verificar que expone el esquema JSON de parámetros
        flujo_tipo = next(t for t in tipos_contador if t["tipo"] == "FLUJO_CAJA")
        assert "parametros_schema" in flujo_tipo
        assert "properties" in flujo_tipo["parametros_schema"]
        assert "fecha_inicio" in flujo_tipo["parametros_schema"]["properties"]

        # Caso B: Chofer (rol 6)
        app.dependency_overrides[get_current_user] = lambda: {
            "id_usuario": 2, "id_rol": ROL_CHOFER, "is_admin": False, "email": "chofer@blanquita.com"
        }
        resp_chofer = client.get("/documentos-firmables/tipos")
        assert resp_chofer.status_code == 200
        tipos_chofer = [t["tipo"] for t in resp_chofer.json()]
        assert "FLUJO_CAJA" not in tipos_chofer
        assert "ARQUEO_CAJA" not in tipos_chofer
        assert "PLANILLA" not in tipos_chofer

        # Caso C: Supervisor (rol 5)
        app.dependency_overrides[get_current_user] = lambda: {
            "id_usuario": 3, "id_rol": ROL_SUPERVISOR, "is_admin": False, "email": "supervisor@blanquita.com"
        }
        resp_sup = client.get("/documentos-firmables/tipos")
        assert resp_sup.status_code == 200
        tipos_sup = [t["tipo"] for t in resp_sup.json()]
        assert "CIERRE_RUTA" in tipos_sup
        assert "FLUJO_CAJA" not in tipos_sup

    finally:
        app.dependency_overrides.pop(get_current_user, None)


# =============================================================================
# 7. DETALLE DEL DOCUMENTO Y AISLAMIENTO IDOR
# =============================================================================

def test_obtener_detalle_documento_y_aislamiento_idor(db_session_rollback):
    """GET /documentos-firmables/{id} retorna detalle enriquecido y protege contra IDOR de otra sede."""
    usuario_contador = _obtener_usuario_bd(db_session_rollback, ROL_CONTADOR)

    # 1. Crear documento en sucursal 1 (Sucre)
    rep_id = str(uuid.uuid4())
    cod_verif = f"REP-{uuid.uuid4().hex[:12].upper()}"
    slots_json = [
        {"clave": "CONTABILIDAD", "etiqueta": "Contador Responsable", "orden": 1, "roles_permitidos": [4]},
        {"clave": "GERENCIA_GENERAL", "etiqueta": "Gerente General", "orden": 2, "roles_permitidos": [3]}
    ]
    db_session_rollback.execute(
        text("""
            INSERT INTO public."ReporteFirmable" (
                id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
                "Estado", "VersionActual", "Sha256Actual", "Sha256Contenido", "PlantillaVersion", "CodigoVerificacion", "SlotsSnapshot"
            ) VALUES (
                :id, 'FLUJO_CAJA', '{}'::jsonb, 1, :creador,
                'PENDIENTE_FIRMA', 1, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 1, :cod, CAST(:snapshot AS JSONB)
            );
        """),
        {"id": rep_id, "creador": usuario_contador["id_usuario"], "cod": cod_verif, "snapshot": str(slots_json).replace("'", '"')}
    )
    db_session_rollback.execute(
        text("""
            INSERT INTO public."ReporteFirmableVersion" (
                id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
            ) VALUES (
                gen_random_uuid(), :id, 1, 'test.pdf', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', timezone('utc', now())
            );
        """),
        {"id": rep_id}
    )
    db_session_rollback.flush()

    client = TestClient(app)

    # Usuario con alcance global puede consultar
    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": usuario_contador["id_usuario"], "id_rol": ROL_CONTADOR, "email": usuario_contador["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=usuario_contador["id_usuario"],
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    try:
        resp = client.get(f"/documentos-firmables/{rep_id}")
        assert resp.status_code == 200
        data = resp.json()
        assert data["id"] == rep_id
        assert data["tipo_reporte"] == "FLUJO_CAJA"
        assert len(data["slots"]) == 2
        assert data["slots"][0]["clave"] == "CONTABILIDAD"
        assert data["slots"][0]["firmado"] is False

        # Usuario de sede fija Potosí (sucursal 2) intentando consultar reporte de Sucre (1) recibe 404
        app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
            id_usuario=usuario_contador["id_usuario"],
            puede_ver_todas=False,
            sucursales_permitidas=[2],
            sucursal_efectiva=2,
            sucursal_asignada_defecto=2
        )
        resp_idor = client.get(f"/documentos-firmables/{rep_id}")
        assert resp_idor.status_code == 404
        assert "no encontrado" in resp_idor.text.lower()

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)
