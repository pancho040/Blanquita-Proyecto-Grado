"""Pruebas Exhaustivas de Fase 7 — VENTA_ENTREGA, Layout Unipágina, IDOR Chofer, Snapshot Inmutable e Idempotencia.

Cubre:
1. test_layout_unipagina_reporte_venta_entrega: ReportLab genera exactamente 1 página sin desborde con PIE_CORTO.
2. test_venta_entrega_idor_chofer_ajeno: Chofer A intentando emitir documento de nota asignada a Chofer B recibe 403.
3. test_venta_entrega_idempotencia: Múltiples emisiones de la misma nota retornan el mismo reporte existente.
4. test_resumen_inmutable_snapshot: /resumen lee estrictamente del snapshot inmutable y no de la BD viva.
5. test_inmutabilidad_nota_venta_con_documento_activo_y_anular_para_correccion: Edición directa de NotaVenta da 409 con documento activo; al anular-para-corrección, se desbloquea.
6. test_precedencia_g1_chofer_cliente_antes_de_g2_contabilidad: G2 no puede firmar hasta que G1 (Chofer y Cliente) esté resuelto.
7. test_token_movil_hs256_no_satisface_aal2: Token HS256 móvil permite step-up-movil pero nunca satisface AAL2 de Contabilidad.
"""
import io
import uuid
from datetime import datetime, timezone
import pytest
from fastapi.testclient import TestClient
from fastapi import HTTPException
from sqlalchemy import text
from pyhanko.pdf_utils.reader import PdfFileReader

from app.main import app
from app.Auth.Dependencies import get_current_user
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import (
    ROL_CHOFER,
    ROL_CONTADOR,
    ROL_GERENTE_GENERAL
)
from app.Services.Reportes.VentaEntregaReporteService import VentaEntregaReporteService
from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
from app.Models.Contabilidad.CuentasCobrarModel import NotaVentaAjustarKevin


# =============================================================================
# HELPERS
# =============================================================================

def _obtener_usuario_bd(db_session, rol_id=ROL_CHOFER):
    """Busca un usuario existente con el rol solicitado."""
    row = db_session.execute(
        text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = :rol LIMIT 1;'),
        {"rol": rol_id}
    ).fetchone()
    if row:
        return {"id_usuario": row[0], "email": f"usuario_{row[0]}@blanquita.com", "id_rol": rol_id}
    row_any = db_session.execute(text('SELECT "IdUsuario" FROM public."Usuario" LIMIT 1;')).fetchone()
    return {"id_usuario": row_any[0], "email": f"usuario_{row_any[0]}@blanquita.com", "id_rol": rol_id}


def _crear_nota_venta_prueba(db_session, id_chofer, id_sucursal=1):
    """Inserta una NotaVenta con DetalleNotaVenta en la transacción rollback."""
    # Buscar un cliente válido existente
    cliente_id = db_session.execute(text('SELECT "IdCliente" FROM public."Cliente" LIMIT 1;')).scalar()
    if not cliente_id:
        cliente_id = 1

    # Insertar NotaVenta con columnas reales de producción
    num_nota = f"NV-{uuid.uuid4().hex[:8].upper()}"
    res = db_session.execute(
        text("""
            INSERT INTO public."NotaVenta" (
                "NumeroNotaVenta", "IdCliente", "IdSucursal", "IdChofer",
                "FechaVenta", "DestinoDepartamento", "TotalVentaBruto",
                "DescuentoBonificacion", "Promocion", "ImporteNeto",
                "SaldoAnterior", "TotalCancelado", "SaldoPendiente",
                "EstadoCobranza", "FechaRegistro"
            ) VALUES (
                :num, :cliente, :suc, :chofer,
                CURRENT_DATE, 'Sucre', 150.00,
                0.00, 0.00, 150.00,
                0.00, 150.00, 0.00,
                'CANCELADO', CURRENT_TIMESTAMP
            ) RETURNING "IdNotaVenta";
        """),
        {"num": num_nota, "cliente": cliente_id, "suc": id_sucursal, "chofer": id_chofer}
    )
    id_nota = res.scalar()

    # Buscar una presentación válida existente
    pres_id = db_session.execute(text('SELECT "IdPresentacion" FROM public."PresentacionProducto" LIMIT 1;')).scalar()
    if not pres_id:
        pres_id = 1

    # Insertar DetalleNotaVenta con columnas reales de producción
    db_session.execute(
        text("""
            INSERT INTO public."DetalleNotaVenta" (
                "IdNotaVenta", "IdPresentacion", "NombreProducto", "Cantidad", "PrecioUnitario", "Subtotal", "EsBonificacionBandeo"
            ) VALUES (
                :id_nota, :pres, 'Bobina Kraft 100m', 5, 30.00, 150.00, FALSE
            );
        """),
        {"id_nota": id_nota, "pres": pres_id}
    )
    db_session.flush()
    return id_nota


# =============================================================================
# 1. LAYOUT STRICTAMENTE UNIPÁGINA
# =============================================================================

def test_layout_unipagina_reporte_venta_entrega(db_session_rollback):
    """Valida que VentaEntregaReporteService genera un PDF de exactamente 1 página con campos AcroForm."""
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=chofer["id_usuario"], id_sucursal=1)

    alcance = AlcanceUsuario(
        id_usuario=chofer["id_usuario"], puede_ver_todas=True, sucursales_permitidas=[1, 2], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )
    cod_verif = "REP-VENTA-TEST01"

    from app.Reportes.Registro import resolver_slots_dinamicos, construir_slots_geometria
    slots_db = resolver_slots_dinamicos(db_session_rollback, "VENTA_ENTREGA")
    slots = construir_slots_geometria(slots_db, layout_tipo="PIE_CORTO", pagina=1)

    res_pdf = VentaEntregaReporteService.generar_pdf(
        db=db_session_rollback,
        parametros={"id_nota_venta": id_nota},
        alcance=alcance,
        codigo_verificacion=cod_verif,
        slots=slots
    )
    pdf_bytes = res_pdf[0] if isinstance(res_pdf, tuple) else res_pdf
    slots_calibrados = res_pdf[1] if isinstance(res_pdf, tuple) else slots
    assert pdf_bytes is not None and len(pdf_bytes) > 0

    from app.Services.Firma.PdfFirmaService import PdfFirmaService
    pdf_con_campos = PdfFirmaService.preparar_campos(pdf_bytes, slots_calibrados)

    reader = PdfFileReader(io.BytesIO(pdf_con_campos))
    num_paginas = int(reader.root["/Pages"]["/Count"])
    assert num_paginas == 1, f"El reporte VENTA_ENTREGA debe ser estrictamente unipágina. Páginas: {num_paginas}"

    fields = reader.root["/AcroForm"]["/Fields"]
    assert len(fields) == 3, f"Debe tener exactamente 3 campos de firma (CHOFER, CLIENTE, CONTABILIDAD). Encontrados: {len(fields)}"


# =============================================================================
# 2. AISLAMIENTO IDOR POR CHOFER
# =============================================================================

def test_venta_entrega_idor_chofer_ajeno(db_session_rollback):
    """Un chofer no puede emitir documento para una nota asignada a otro chofer (403)."""
    chofer_asignado = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=chofer_asignado["id_usuario"], id_sucursal=1)

    chofer_atacante_id = chofer_asignado["id_usuario"] + 9999

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": chofer_atacante_id,
        "IdUsuario": chofer_atacante_id,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": "chofer_atacante@blanquita.com"
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=chofer_atacante_id, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        resp = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp.status_code == 403
        assert "otro chofer" in resp.text.lower()
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 3. IDEMPOTENCIA EN EMISIÓN DE DOCUMENTO
# =============================================================================

def test_venta_entrega_idempotencia(db_session_rollback):
    """Múltiples llamadas a /venta-entrega con el mismo id_nota_venta devuelven el mismo reporte existente."""
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_chofer = chofer["id_usuario"]
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=id_chofer, id_sucursal=1)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": id_chofer,
        "IdUsuario": id_chofer,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=id_chofer, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        # Primera llamada: Crea el documento
        resp1 = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp1.status_code in (200, 201)
        data1 = resp1.json()
        assert "id" in data1
        id_reporte_1 = data1["id"]

        # Segunda llamada: Idempotente, devuelve el existente
        resp2 = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp2.status_code == 200
        data2 = resp2.json()
        assert data2["id"] == id_reporte_1
        assert data2["mensaje"] == "Documento recuperado exitosamente (idempotente)"

        # Validar en BD que solo existe 1 documento no ANULADO
        count = db_session_rollback.execute(
            text("""
                SELECT COUNT(*) FROM public."ReporteFirmable"
                WHERE "TipoEntidadOrigen" = 'NOTA_VENTA' AND "IdEntidadOrigen" = :nota AND "Estado" != 'ANULADO';
            """),
            {"nota": id_nota}
        ).scalar()
        assert count == 1
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 4. RESUMEN INMUTABLE PROVENIENTE DE SNAPSHOT
# =============================================================================

def test_resumen_inmutable_snapshot(db_session_rollback):
    """GET /documentos/{id}/resumen lee del snapshot congelado, ignorando mutaciones vivas en NotaVenta."""
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_chofer = chofer["id_usuario"]
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=id_chofer, id_sucursal=1)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": id_chofer,
        "IdUsuario": id_chofer,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=id_chofer, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        # Emitir documento
        resp_emit = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp_emit.status_code in (200, 201)
        rep_id = resp_emit.json()["id"]

        # Consultar resumen original
        resp_resumen1 = client.get(f"/api/movil/v1/documentos/{rep_id}/resumen")
        assert resp_resumen1.status_code == 200
        data1 = resp_resumen1.json()
        assert float(data1["resumen_montos"]["importe_neto"]) == 150.00

        # Mutar directamente la NotaVenta en BD (simulando alteración posterior de datos vivos)
        db_session_rollback.execute(
            text('UPDATE public."NotaVenta" SET "ImporteNeto" = 999.99, "TotalVentaBruto" = 999.99 WHERE "IdNotaVenta" = :id;'),
            {"id": id_nota}
        )
        db_session_rollback.flush()

        # Volver a consultar resumen: Debe mantener el valor original congelado (150.00)
        resp_resumen2 = client.get(f"/api/movil/v1/documentos/{rep_id}/resumen")
        assert resp_resumen2.status_code == 200
        data2 = resp_resumen2.json()
        assert float(data2["resumen_montos"]["importe_neto"]) == 150.00, "El resumen debe ser inmutable y provenir del snapshot histórico"
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 5. INMUTABILIDAD DE NOTAVENTA Y ANULACIÓN PARA CORRECCIÓN
# =============================================================================

def test_inmutabilidad_nota_venta_con_documento_activo_y_anular_para_correccion(db_session_rollback):
    """NotaVenta no puede ser modificada con documento activo (409); se desbloquea tras anular-para-correccion."""
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_chofer = chofer["id_usuario"]
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=id_chofer, id_sucursal=1)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": id_chofer,
        "IdUsuario": id_chofer,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=id_chofer, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        # Emitir documento
        resp_emit = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp_emit.status_code in (200, 201)
        rep_id = resp_emit.json()["id"]

        # 1. Intentar ajustar nota de venta directamente mediante CuentasCobrarService: 409 Conflict
        service = CuentasCobrarService(db_session_rollback)
        dto_ajuste = NotaVentaAjustarKevin(
            ObservacionAjuste="Ajuste de prueba",
            NuevoImporteNeto=100.00,
            NuevoTotalCancelado=100.00,
            NuevoSaldoPendiente=0.00
        )
        with pytest.raises(HTTPException) as exc_info:
            service.AjustarNotaVentaKevin(
                id_nota=id_nota,
                dto=dto_ajuste,
                id_kevin=id_chofer
            )
        assert exc_info.value.status_code == 409
        assert "documento" in exc_info.value.detail.lower()

        # 2. Anular el documento para corrección
        resp_anular = client.post(
            f"/api/movil/v1/documentos/{rep_id}/anular-para-correccion",
            json={"motivo": "Corrección de cantidad por devolución parcial en entrega"}
        )
        assert resp_anular.status_code == 200
        assert resp_anular.json()["estado"] == "ANULADO"

        # 3. Tras la anulación, el guard de documento activo ya no bloquea con 409 de documento
        try:
            service.AjustarNotaVentaKevin(
                id_nota=id_nota,
                dto=dto_ajuste,
                id_kevin=id_chofer
            )
        except HTTPException as exc_after:
            assert exc_after.status_code != 409 or "documento" not in exc_after.detail.lower()

    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 6. PRECEDENCIA: G1 ANTES DE G2 (CONTABILIDAD)
# =============================================================================

def test_precedencia_g1_chofer_cliente_antes_de_g2_contabilidad(db_session_rollback):
    """Contabilidad (G2) es rechazado con 400/409 si los slots de G1 (Chofer o Cliente) están pendientes."""
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_chofer = chofer["id_usuario"]
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=id_chofer, id_sucursal=1)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": id_chofer,
        "IdUsuario": id_chofer,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=id_chofer, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        # Emitir documento
        resp_emit = client.post("/api/movil/v1/documentos/venta-entrega", json={"id_nota_venta": id_nota})
        assert resp_emit.status_code in (200, 201)
        data_doc = resp_emit.json()
        rep_id = data_doc["id"]
        sha_cont = data_doc["sha256_actual"]

        # Cambiar autenticación a Contador (rol 4)
        contador = _obtener_usuario_bd(db_session_rollback, ROL_CONTADOR)
        id_contador = contador["id_usuario"]
        app.dependency_overrides[get_current_user] = lambda: {
            "id_usuario": id_contador,
            "IdUsuario": id_contador,
            "id_rol": ROL_CONTADOR,
            "IdRol": ROL_CONTADOR,
            "is_admin": False,
            "email": contador["email"],
            "aal": "aal2"
        }

        # Intentar firmar slot CONTABILIDAD directamente: Debe fallar por precedencia de grupo G1
        resp_firma_g2 = client.post(
            f"/documentos-firmables/{rep_id}/firmar",
            json={
                "ticket": "ticket_dummy_g2",
                "clave_slot": "CONTABILIDAD",
                "hash_contenido_visto": sha_cont,
                "id_dispositivo": str(uuid.uuid4())
            }
        )
        assert resp_firma_g2.status_code in (400, 409)
        assert "grupo precedente" in resp_firma_g2.text.lower() or "turno" in resp_firma_g2.text.lower()
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)


# =============================================================================
# 7. TOKEN MÓVIL HS256 NO SATISFACE AAL2
# =============================================================================

def test_token_movil_hs256_no_satisface_aal2():
    """Un token móvil firmado con JWT_SECRET_LOCAL (HS256) carece de claim AAL2 y no permite operaciones de nivel AAL2."""
    from app.Auth.Jwt import crear_access_token_movil, verificar_token

    token = crear_access_token_movil(
        usuario_id=10,
        rol_id=ROL_CHOFER,
        correo="chofer@blanquita.com"
    )
    payload = verificar_token(token)
    assert payload is not None
    # No contiene AAL2 (móvil opera con HS256 local y PIN step-up, no es Supabase Auth AAL2)
    assert payload.get("aal") != "aal2"


# =============================================================================
# 8. SNAPSHOTS CONSTRUIDOS EN SERVIDOR: RECHAZO DE MONTOS MANIPULADOS
# =============================================================================

def test_snapshot_construido_en_servidor_ignora_montos_manipulados_cliente(db_session_rollback):
    """Demuestra que los snapshots de /documentos/venta-entrega y /documentos/cobro se generan en el
    servidor desde NotaVenta y registros reales, descartando montos manipulados enviados por el cliente.
    """
    chofer = _obtener_usuario_bd(db_session_rollback, ROL_CHOFER)
    id_chofer = chofer["id_usuario"]
    id_nota = _crear_nota_venta_prueba(db_session_rollback, id_chofer=id_chofer, id_sucursal=1)

    app.dependency_overrides[get_current_user] = lambda: {
        "id_usuario": id_chofer,
        "IdUsuario": id_chofer,
        "id_rol": ROL_CHOFER,
        "IdRol": ROL_CHOFER,
        "is_admin": False,
        "email": chofer["email"]
    }
    app.dependency_overrides[DependenciaAlcanceSucursal] = lambda: AlcanceUsuario(
        id_usuario=id_chofer, puede_ver_todas=False, sucursales_permitidas=[1], sucursal_efectiva=1, sucursal_asignada_defecto=1
    )

    client = TestClient(app)
    try:
        # A. VENTA_ENTREGA con payload que incluye montos manipulados
        payload_manipulado_ve = {
            "id_nota_venta": id_nota,
            "monto_falso": 999999.99,
            "TotalVentaBruto": 0.01,
            "ImporteNeto": 0.01
        }
        resp_ve = client.post("/api/movil/v1/documentos/venta-entrega", json=payload_manipulado_ve)
        assert resp_ve.status_code in (200, 201)
        data_ve = resp_ve.json()
        snap_ve = data_ve["snapshot"]

        # El snapshot de VENTA_ENTREGA debe contener exactamente los 150.0 Bs reales de la BD
        monto_neto_servidor = snap_ve["montos"]["importe_neto"]
        assert monto_neto_servidor == 150.0, f"Se esperaba 150.0 de la BD, se obtuvo: {monto_neto_servidor}"
        assert snap_ve["montos"]["bruto"] == 150.0

        # B. COBRO con payload que envía monto manipulado de 999,999 Bs
        payload_manipulado_cobro = {
            "id_pedido": id_nota,
            "monto": 999999.0,
            "metodo_pago": "EFECTIVO",
            "cliente": "Cliente Atacante Manipulado"
        }
        resp_cobro = client.post("/api/movil/v1/documentos/cobro", json=payload_manipulado_cobro)
        assert resp_cobro.status_code in (200, 201)
        data_cobro = resp_cobro.json()
        snap_cobro = data_cobro["snapshot"]

        # El snapshot de COBRO debe haber extraído el monto real de la base de datos (150.00)
        monto_recaudado_resumen = snap_cobro["resumen"]["Monto Recaudado"]
        assert "150.00" in monto_recaudado_resumen, f"Se esperaba Bs. 150.00 en el resumen, se obtuvo: {monto_recaudado_resumen}"
        assert "999999" not in monto_recaudado_resumen, "El monto manipulado del cliente NO debe ser aceptado"

        fila_importe = snap_cobro["tablas"][0]["filas"][0]["importe"]
        assert fila_importe == "150.00", f"Se esperaba 150.00 en la tabla de liquidación, se obtuvo: {fila_importe}"
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(DependenciaAlcanceSucursal, None)
