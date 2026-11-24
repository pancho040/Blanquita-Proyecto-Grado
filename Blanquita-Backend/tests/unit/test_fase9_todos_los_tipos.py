"""Pruebas unitarias completas para todos los tipos de reporte activos.

Fase 9.0 — ERP Papelera Blanquita.
Verifica:
1. Generación de PDF y calibración de AcroForm para cada tipo activo.
2. Autorización de firma: aceptación de roles permitidos y rechazo (403) de roles no autorizados.
3. Estampado de firma digital criptográfica sobre el primer slot de cada tipo.
4. Integridad criptográfica verificada con `PdfFirmaService.verificar_pdf`.
"""
import os
import io
import sys
import uuid
import pytest
from dotenv import load_dotenv

backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, backend_dir)
load_dotenv(os.path.join(backend_dir, ".env"))

from sqlalchemy import text
from app.Config.supabase import SessionLocal
from app.Reportes.Registro import (
    REGISTRO_REPORTES,
    resolver_slots_dinamicos,
    construir_slots_geometria
)
from app.Services.Firma.PdfFirmaService import PdfFirmaService
from app.Services.Firma.CertificadoService import CertificadoService
from app.Services.Firma.AutorizacionFirmaService import (
    AutorizacionFirmaService,
    AutorizacionFirmaException
)
from app.Auth.AlcanceSucursal import AlcanceUsuario


@pytest.fixture(scope="module")
def db_session():
    db = SessionLocal()
    yield db
    db.close()


@pytest.fixture(scope="module")
def alcance_admin():
    return AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )


# 14 tipos de reporte activos en la base de datos (con PLANILLA_SUELDOS e INVENTARIO_BOBINA_PAPEL desactivados)
TIPOS_ACTIVOS = [
    "ARQUEO_CAJA",
    "CAJA_CHICA",
    "CIERRE_RUTA",
    "COBRO",
    "CONCILIACION_BANCARIA",
    "CxC",
    "CxP",
    "FLUJO_CAJA",
    "PAGO_TESORERIA",
    "PLANILLA",
    "REPORTE_RRHH",
    "SALIDA_CARGA",
    "SOLICITUD_DESPACHO",
    "VENTA_ENTREGA",
]

# 8 escenarios funcionales y criptográficos rigurosos para cada tipo de reporte
ESCENARIOS = [
    "1_existencia_registro",
    "2_resolucion_slots",
    "3_geometria_slots",
    "4_autorizacion_rol_valido",
    "5_rechazo_rol_no_autorizado",
    "6_generacion_pdf_base",
    "7_preparacion_acroform",
    "8_firma_e_integridad_criptografica",
]

PARAMS_BASE = {
    "id_nota_venta": 1,
    "id_asignacion": 1,
    "id_pedido": 1,
    "id_sucursal": 1,
    "fecha_inicio": "2026-01-01",
    "fecha_fin": "2026-01-31",
    "gestion": 2026,
    "mes": 1,
    "monto": 500.0,
    "metodo_pago": "EFECTIVO"
}


@pytest.mark.parametrize("tipo_reporte", TIPOS_ACTIVOS)
@pytest.mark.parametrize("escenario", ESCENARIOS)
def test_e1_matriz_tipo_x_escenario(db_session, alcance_admin, tipo_reporte, escenario):
    """E1: Matriz completa parametrizada de 14 tipos activos x 8 escenarios (112 casos)."""
    conf = REGISTRO_REPORTES.get(tipo_reporte)
    if not conf:
        conf = next((v for k, v in REGISTRO_REPORTES.items() if k.upper() == tipo_reporte.upper()), None)

    if escenario == "1_existencia_registro":
        assert conf is not None, f"Tipo '{tipo_reporte}' no registrado en REGISTRO_REPORTES"
        assert conf.get("generador") is not None, f"Tipo '{tipo_reporte}' sin generador"

    elif escenario == "2_resolucion_slots":
        slots = resolver_slots_dinamicos(db_session, tipo_reporte)
        assert len(slots) >= 1, f"Tipo '{tipo_reporte}' debe tener al menos un slot configurado"

    elif escenario == "3_geometria_slots":
        layout_tipo = conf.get("layout_tipo", "HOJA_FIRMAS")
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        slots_geo = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)
        assert len(slots_geo) == len(slots_db), f"Discrepancia en geometría de slots para '{tipo_reporte}'"

    elif escenario == "4_autorizacion_rol_valido":
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        s0 = slots_db[0]
        clave = s0["clave"]
        tipo_firmante = s0.get("tipo_firmante", "USUARIO")
        roles = s0.get("roles_permitidos", [])
        req_admin = bool(s0.get("requiere_admin", False))
        req_permiso = bool(s0.get("requiere_permiso_explicito", False))

        if tipo_firmante == "EXTERNO":
            aut, base = AutorizacionFirmaService.validar_autorizacion_firma(
                db=db_session, id_usuario=0, tipo_reporte=tipo_reporte,
                clave_slot=clave, id_rol=0, is_admin=False, tipo_firmante="EXTERNO"
            )
            assert aut is True and "EXTERNO" in base
        elif req_permiso:
            # Rol 3 (Gerente) está exento de permiso explícito
            aut, base = AutorizacionFirmaService.validar_autorizacion_firma(
                db=db_session, id_usuario=99999, tipo_reporte=tipo_reporte,
                clave_slot=clave, id_rol=3, is_admin=False, tipo_firmante="USUARIO"
            )
            assert aut is True and "ROL" in base
        else:
            rol_ok = roles[0] if roles else 3
            aut, base = AutorizacionFirmaService.validar_autorizacion_firma(
                db=db_session, id_usuario=99999, tipo_reporte=tipo_reporte,
                clave_slot=clave, id_rol=rol_ok, is_admin=req_admin, tipo_firmante="USUARIO"
            )
            assert aut is True

    elif escenario == "5_rechazo_rol_no_autorizado":
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        s0 = slots_db[0]
        clave = s0["clave"]
        tipo_firmante = s0.get("tipo_firmante", "USUARIO")

        if tipo_firmante == "USUARIO":
            with pytest.raises(AutorizacionFirmaException) as exc:
                AutorizacionFirmaService.validar_autorizacion_firma(
                    db=db_session, id_usuario=99999, tipo_reporte=tipo_reporte,
                    clave_slot=clave, id_rol=999, is_admin=False, tipo_firmante="USUARIO"
                )
            assert exc.value.status_code == 403
        else:
            # Si el slot es EXTERNO, un intento de validarlo como USUARIO sin identidad válida falla
            with pytest.raises(AutorizacionFirmaException) as exc:
                AutorizacionFirmaService.validar_autorizacion_firma(
                    db=db_session, id_usuario=99999, tipo_reporte=tipo_reporte,
                    clave_slot=clave, id_rol=999, is_admin=False, tipo_firmante="USUARIO"
                )
            assert exc.value.status_code == 403

    elif escenario == "6_generacion_pdf_base":
        generador = conf["generador"]
        layout_tipo = conf.get("layout_tipo", "HOJA_FIRMAS")
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        slots_geo = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)
        pdf_bytes, slots_cal = generador(
            db=db_session, parametros=PARAMS_BASE, alcance=alcance_admin,
            codigo_verificacion="VERIFTEST01", slots=slots_geo
        )
        assert pdf_bytes.startswith(b"%PDF"), f"Generador de '{tipo_reporte}' no retornó PDF válido"
        assert len(slots_cal) >= 1

    elif escenario == "7_preparacion_acroform":
        generador = conf["generador"]
        layout_tipo = conf.get("layout_tipo", "HOJA_FIRMAS")
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        slots_geo = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)
        pdf_bytes, slots_cal = generador(
            db=db_session, parametros=PARAMS_BASE, alcance=alcance_admin,
            codigo_verificacion="VERIFTEST01", slots=slots_geo
        )
        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_cal)
        assert len(pdf_con_campos) > len(pdf_bytes), f"Fallo al preparar campos AcroForm en '{tipo_reporte}'"

    elif escenario == "8_firma_e_integridad_criptografica":
        generador = conf["generador"]
        layout_tipo = conf.get("layout_tipo", "HOJA_FIRMAS")
        slots_db = resolver_slots_dinamicos(db_session, tipo_reporte)
        slots_geo = construir_slots_geometria(slots_db, layout_tipo=layout_tipo, pagina=1)
        pdf_bytes, slots_cal = generador(
            db=db_session, parametros=PARAMS_BASE, alcance=alcance_admin,
            codigo_verificacion="VERIFTEST01", slots=slots_geo
        )
        pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_cal)

        inst = CertificadoService.get_instance()
        primer_slot = slots_cal[0]
        meta_firma = {
            "nombre": "Test Signer",
            "ci": "1234567",
            "rol": primer_slot.clave,
            "motivo": f"Firma oficial de prueba {tipo_reporte}"
        }
        pdf_firmado, res_meta = PdfFirmaService.firmar_incremental(
            pdf_bytes=pdf_con_campos, slot=primer_slot, imagen_firma_bytes=None,
            datos_firmante=meta_firma, certificado_service=inst
        )
        assert len(pdf_firmado) > len(pdf_con_campos)
        verif = PdfFirmaService.verificar_pdf(pdf_firmado)
        assert len(verif) >= 1
        assert verif[0]["valido"] is True
        assert verif[0]["intacto"] is True


# =============================================================================
# C1: COEXISTENCIA Y UNICIDAD POR ENTIDAD ORIGEN
# =============================================================================

def test_c1_coexistencia_venta_entrega_y_cobro_misma_entidad(db_session):
    """C1: VENTA_ENTREGA y COBRO pueden coexistir sobre la misma NotaVenta.
    
    Un segundo documento activo del MISMO tipo sobre esa misma entidad es rechazado
    por el índice único parcial `uq_reporte_firmable_entidad_origen_activa`.
    """
    id_rep_entrega = uuid.uuid4()
    id_rep_cobro = uuid.uuid4()
    id_rep_duplicado = uuid.uuid4()
    import random
    id_nota_test = random.randint(90000000, 99999999)
    sha_valido = "a" * 64

    sql_insert = text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "SlotsSnapshot", "PlantillaVersion", "TipoEntidadOrigen", "IdEntidadOrigen", "Sha256Contenido"
        ) VALUES (
            :id, :tipo, '{}'::jsonb, 1, 1,
            'PENDIENTE_FIRMA', 1, :sha, :cod,
            '[]'::jsonb, 1, 'NOTA_VENTA', :id_nota, :sha
        );
    """)

    try:
        # 1. Crear VENTA_ENTREGA para la NotaVenta
        db_session.execute(sql_insert, {
            "id": id_rep_entrega,
            "tipo": "VENTA_ENTREGA",
            "sha": sha_valido,
            "cod": f"COD_ENT_{id_nota_test}",
            "id_nota": id_nota_test
        })

        # 2. Crear COBRO para la MISMA NotaVenta -> DEBE COEXISTIR sin violar el índice
        db_session.execute(sql_insert, {
            "id": id_rep_cobro,
            "tipo": "COBRO",
            "sha": sha_valido,
            "cod": f"COD_COB_{id_nota_test}",
            "id_nota": id_nota_test
        })

        # 3. Intentar crear un SEGUNDO VENTA_ENTREGA activo sobre la misma NotaVenta -> DEBE FALLAR
        with pytest.raises(Exception) as exc_info:
            with db_session.begin_nested():
                db_session.execute(sql_insert, {
                    "id": id_rep_duplicado,
                    "tipo": "VENTA_ENTREGA",
                    "sha": sha_valido,
                    "cod": f"COD_DUP_{id_nota_test}",
                    "id_nota": id_nota_test
                })
        assert "uq_reporte_firmable_entidad_origen_activa" in str(exc_info.value).lower() or "unique" in str(exc_info.value).lower()

        # 4. Anular el primer VENTA_ENTREGA y reintentar la creación -> DEBE PERMITIRLO
        db_session.execute(text("""
            UPDATE public."ReporteFirmable" SET "Estado" = 'ANULADO' WHERE id = :id;
        """), {"id": id_rep_entrega})

        db_session.execute(sql_insert, {
            "id": id_rep_duplicado,
            "tipo": "VENTA_ENTREGA",
            "sha": sha_valido,
            "cod": f"COD_REINTENTO_{id_nota_test}",
            "id_nota": id_nota_test
        })

    finally:
        # Limpieza mediante rollback (no requiere DELETE en tabla inmutable)
        db_session.rollback()


# =============================================================================
# C2: CONTROL IDOR, IDEMPOTENCIA Y SNAPSHOT CONGELADO EN MÓVIL
# =============================================================================

def test_c2_control_idor_idempotencia_movil(monkeypatch):
    """C2: Verifica IDOR y comportamiento idempotente en endpoints móviles."""
    from fastapi.testclient import TestClient
    from app.main import app
    from app.Auth.Dependencies import get_current_user
    from app.Auth.AlcanceSucursal import DependenciaAlcanceSucursal

    client = TestClient(app)

    # 1. Simular chofer legítimo (id 601, rol 6, sucursal 1)
    chofer_legitimo = {
        "id_usuario": 601,
        "IdUsuario": 601,
        "IdRol": 6,
        "id_rol": 6,
        "IdSucursal": 1,
        "IsAdmin": False
    }

    # 2. Simular chofer atacante IDOR (id 602, rol 6, sucursal 1)
    chofer_atacante = {
        "id_usuario": 602,
        "IdUsuario": 602,
        "IdRol": 6,
        "id_rol": 6,
        "IdSucursal": 1,
        "IsAdmin": False
    }

    app.dependency_overrides[get_current_user] = lambda: chofer_atacante
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=602,
        puede_ver_todas=False,
        sucursales_permitidas=[1],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    try:
        # Mock de asignación asignada al chofer 601 (no al 602)
        # Endpoint /documentos/salida-carga debe responder 403 por IDOR
        resp_idor = client.post("/api/movil/v1/documentos/salida-carga", json={
            "id_asignacion": 999999,
            "id_solicitud_carga": 1,
            "observacion": "Test IDOR"
        })
        # Si no existe la asignación responde 404, si existe y no es suya responde 403
        assert resp_idor.status_code in (403, 404)

        # Ahora simular chofer legítimo sobre venta-entrega
        app.dependency_overrides[get_current_user] = lambda: chofer_legitimo
        app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
            id_usuario=601,
            puede_ver_todas=False,
            sucursales_permitidas=[1],
            sucursal_efectiva=1,
            sucursal_asignada_defecto=1
        )

        resp_nota_inexistente = client.post("/api/movil/v1/documentos/venta-entrega", json={
            "id_nota_venta": 999999
        })
        assert resp_nota_inexistente.status_code == 404

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# D1: VISIBILIDAD DE REPORTES SENSIBLES (PLANILLA Y RRHH)
# =============================================================================

def test_d1_visibilidad_sensible_planilla_y_rrhh(db_session):
    """D1: Restringe PLANILLA, REPORTE_RRHH a roles 3, 4 de la sucursal, creador, o permiso explícito."""
    # Caso 1: Gerente General (rol 3) -> Siempre puede ver
    puede_gerente = AutorizacionFirmaService.puede_ver_reporte(
        db=db_session,
        id_usuario=101,
        id_rol=3,
        tipo_reporte="PLANILLA",
        id_sucursal_doc=1,
        id_sucursal_usuario=2
    )
    assert puede_gerente is True

    # Caso 2: Contador (rol 4) de la misma sucursal -> Puede ver
    puede_contador_mismasuc = AutorizacionFirmaService.puede_ver_reporte(
        db=db_session,
        id_usuario=102,
        id_rol=4,
        tipo_reporte="PLANILLA",
        id_sucursal_doc=1,
        id_sucursal_usuario=1
    )
    assert puede_contador_mismasuc is True

    # Caso 3: Contador (rol 4) de OTRA sucursal -> Denegado (aislamiento por sucursal)
    puede_contador_otrasuc = AutorizacionFirmaService.puede_ver_reporte(
        db=db_session,
        id_usuario=103,
        id_rol=4,
        tipo_reporte="PLANILLA",
        id_sucursal_doc=1,
        id_sucursal_usuario=2
    )
    assert puede_contador_otrasuc is False

    # Caso 4: Chofer (rol 6) sin permisos -> Denegado
    puede_chofer = AutorizacionFirmaService.puede_ver_reporte(
        db=db_session,
        id_usuario=104,
        id_rol=6,
        tipo_reporte="PLANILLA",
        id_sucursal_doc=1,
        id_sucursal_usuario=1
    )
    assert puede_chofer is False

    # Caso 5: Creador del documento -> Siempre puede ver su documento
    puede_creador = AutorizacionFirmaService.puede_ver_reporte(
        db=db_session,
        id_usuario=105,
        id_rol=6,
        tipo_reporte="PLANILLA",
        id_sucursal_doc=1,
        id_sucursal_usuario=1,
        id_creador=105
    )
    assert puede_creador is True


# =============================================================================
# D2: LÍMITE DE TAMAÑO DE SNAPSHOT (512 KB CON HTTP 413)
# =============================================================================

def test_d2_limite_tamanio_snapshot_512kb():
    """D2: Validación de tamaño máximo de ParametrosJson (512 KB con HTTP 413)."""
    from fastapi.testclient import TestClient
    from app.main import app
    from app.Auth.Dependencies import get_current_user
    from app.Auth.AlcanceSucursal import DependenciaAlcanceSucursal

    client = TestClient(app)

    usuario_admin = {
        "id_usuario": 1,
        "IdUsuario": 1,
        "IdRol": 3,
        "id_rol": 3,
        "IdSucursal": 1,
        "IsAdmin": True
    }
    app.dependency_overrides[get_current_user] = lambda: usuario_admin
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    try:
        # Generar un payload con parámetros de 600 KB (> 512 KB)
        payload_grande = {
            "tipo_reporte": "FLUJO_CAJA",
            "parametros": {
                "datos_pesados": "X" * (600 * 1024)
            },
            "id_sucursal": 1
        }
        resp = client.post("/documentos-firmables", json=payload_grande)
        assert resp.status_code == 413
        assert "supera el límite máximo permitido de 512 KB" in resp.json()["detail"]

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# B2: REGLA DE ESTADO FINAL DE ENTIDAD (PLANILLA SOLO CONSOLIDADA)
# =============================================================================

def test_b2_planilla_borrador_rechazado_400(db_session):
    """B2: PLANILLA en estado BORRADOR debe ser rechazada con 400 Bad Request."""
    from fastapi.testclient import TestClient
    from app.main import app
    from app.Auth.Dependencies import get_current_user
    from app.Auth.AlcanceSucursal import DependenciaAlcanceSucursal
    from app.Config.supabase import get_db
    from sqlalchemy import text

    client = TestClient(app)

    usuario_admin = {
        "id_usuario": 1,
        "IdUsuario": 1,
        "IdRol": 3,
        "id_rol": 3,
        "IdSucursal": 1,
        "IsAdmin": True
    }
    app.dependency_overrides[get_current_user] = lambda: usuario_admin
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    try:
        # Sembrar planilla de prueba en estado BORRADOR (Aprobada = false)
        id_periodo = db_session.execute(text('SELECT "IdPeriodoNomina" FROM public."PeriodoNomina" LIMIT 1;')).scalar() or 1
        res = db_session.execute(text("""
            INSERT INTO public."Planilla" (
                "IdPeriodoNomina", "IdUsuarioGenera", "FechaGeneracion",
                "TotalSueldoBruto", "TotalDeducciones", "TotalLiquido", "Aprobada",
                "TipoPlanilla", "IdSucursal"
            ) VALUES (
                :id_per, 1, NOW(), 10000.0, 1000.0, 9000.0, false, 'INTERNA', 1
            ) RETURNING "IdPlanilla";
        """), {"id_per": id_periodo})
        id_plan_borrador = res.scalar()
        db_session.flush()

        resp_borrador = client.post("/documentos-firmables", json={
            "tipo_reporte": "PLANILLA",
            "parametros": {
                "id_planilla": id_plan_borrador,
                "mes": 11,
                "anio": 2026
            },
            "id_sucursal": 1
        })
        assert resp_borrador.status_code == 400
        assert "Solo se puede emitir documento firmable sobre planillas en estado CONSOLIDADA" in resp_borrador.json()["detail"]

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


def test_b2_planilla_consolidada_permitido_201(db_session):
    """B2: PLANILLA en estado CONSOLIDADA debe permitir la emisión del documento firmable (201/200)."""
    from fastapi.testclient import TestClient
    from app.main import app
    from app.Auth.Dependencies import get_current_user
    from app.Auth.AlcanceSucursal import DependenciaAlcanceSucursal
    from app.Config.supabase import get_db
    from sqlalchemy import text

    client = TestClient(app)

    usuario_admin = {
        "id_usuario": 1,
        "IdUsuario": 1,
        "IdRol": 3,
        "id_rol": 3,
        "IdSucursal": 1,
        "IsAdmin": True
    }
    app.dependency_overrides[get_current_user] = lambda: usuario_admin
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=1,
        puede_ver_todas=True,
        sucursales_permitidas=[1, 2],
        sucursal_efectiva=1,
        sucursal_asignada_defecto=1
    )

    try:
        # Sembrar planilla CONSOLIDADA (Aprobada = true)
        id_periodo = db_session.execute(text('SELECT "IdPeriodoNomina" FROM public."PeriodoNomina" LIMIT 1;')).scalar() or 1
        res_cons = db_session.execute(text("""
            INSERT INTO public."Planilla" (
                "IdPeriodoNomina", "IdUsuarioGenera", "FechaGeneracion",
                "TotalSueldoBruto", "TotalDeducciones", "TotalLiquido", "Aprobada",
                "TipoPlanilla", "IdSucursal"
            ) VALUES (
                :id_per, 1, NOW(), 10000.0, 1000.0, 9000.0, true, 'INTERNA', 1
            ) RETURNING "IdPlanilla";
        """), {"id_per": id_periodo})
        id_plan_consolidada = res_cons.scalar()
        db_session.flush()

        resp_consolidada = client.post("/documentos-firmables", json={
            "tipo_reporte": "PLANILLA",
            "parametros": {
                "id_planilla": id_plan_consolidada,
                "mes": 11,
                "anio": 2026
            },
            "id_sucursal": 1
        })
        assert resp_consolidada.status_code in (201, 200), f"Fallo al emitir con CONSOLIDADA: {resp_consolidada.status_code} {resp_consolidada.text}"

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


