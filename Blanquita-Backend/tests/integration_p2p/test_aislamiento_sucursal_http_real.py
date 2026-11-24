"""
Pruebas HTTP Reales de Aislamiento por Sucursal (Punto 3 - SUCURSAL)
Sistema Integral ERP Papelera Blanquita

Valida con tokens HTTP reales (Bearer JWT) de Sede 1 (Sucre) y Sede 2 (Potosí):
1. Escritura cruzada rechazada en Pedidos.
2. Escritura cruzada rechazada en Documentos (/documentos/venta-entrega).
3. Escritura cruzada rechazada en Cobros (/documentos/cobro).
4. Caso B4: Contador de Sede 1 no puede firmar documento perteneciente a Sede 2.
"""

import pytest
import uuid
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Auth.Jwt import crear_access_token_movil
from app.Services.Firma.AutorizacionFirmaService import AutorizacionFirmaService, AutorizacionFirmaException


@pytest.fixture
def tokens_sucursales():
    """Genera tokens HTTP JWT reales para operadores de Sede 1 (Sucre) y Sede 2 (Potosí)."""
    # Usuario 14: Contador Sucre (Sede 1)
    tok_contador_sucre = crear_access_token_movil(
        usuario_id=14,
        rol_id=4,
        correo="contador_sucre@papelerablanquita.com"
    )
    # Usuario 15: Contador Potosí (Sede 2)
    tok_contador_potosi = crear_access_token_movil(
        usuario_id=15,
        rol_id=4,
        correo="contador_potosi@papelerablanquita.com"
    )
    # Usuario 10: Chofer Sucre (Sede 1)
    tok_chofer_sucre = crear_access_token_movil(
        usuario_id=10,
        rol_id=6,
        correo="chofer_sucre@papelerablanquita.com"
    )
    # Usuario 17: Chofer Potosí (Sede 2)
    tok_chofer_potosi = crear_access_token_movil(
        usuario_id=17,
        rol_id=6,
        correo="chofer_potosi@papelerablanquita.com"
    )
    return {
        "contador_sucre": tok_contador_sucre,
        "contador_potosi": tok_contador_potosi,
        "chofer_sucre": tok_chofer_sucre,
        "chofer_potosi": tok_chofer_potosi,
    }


def test_http_escritura_cruzada_rechazada_pedidos(db_session_rollback, tokens_sucursales):
    """Un chofer de Sede 1 (Sucre) que intenta registrar entrega de un pedido de Sede 2 (Potosí) es rechazado."""
    client = TestClient(app)

    # 1. Sembrar asignación en Potosí (Sucursal 2, Ruta 57 existente)
    res_asig = db_session_rollback.execute(text("""
        INSERT INTO public."AsignacionRuta" ("IdRutaDistribucion", "IdUsuarioRepartidor", "IdUsuarioAsigna", "FechaAsignacion", "Estado")
        VALUES (57, 17, 12, CURRENT_DATE, 'En Ruta')
        RETURNING "IdAsignacionRuta";
    """))
    id_asig = res_asig.scalar()

    # 2. Sembrar cliente y pedido en Potosí
    res_c = db_session_rollback.execute(text("""
        INSERT INTO public."Cliente" ("RazonSocial", "NitCi", "IdEstadoCliente", "IdSucursal", "IdUsuarioRegistro")
        VALUES ('CLIENTE_POTOSI_ORDEN', '8881234', 1, 2, 12)
        RETURNING "IdCliente";
    """))
    id_c = res_c.scalar()

    res_ped = db_session_rollback.execute(text("""
        INSERT INTO public."Pedido" (
            "NumeroPedido", "IdCliente", "IdUsuarioRepartidor", "IdAsignacionRuta",
            "IdEstadoPedido", "FechaPedido", "MontoTotal", "EsVentaDirecta"
        ) VALUES (
            'PED-POTOSI-TEST', :c, 17, :a, 1, CURRENT_DATE, 100.0, false
        ) RETURNING "IdPedido";
    """), {"c": id_c, "a": id_asig})
    id_ped_potosi = res_ped.scalar()
    db_session_rollback.flush()

    # 3. Chofer de Sucre (IdUsuario 10) intenta entregar el pedido de Potosí
    resp = client.post(
        "/logistica/chofer/entregar",
        headers={"Authorization": f"Bearer {tokens_sucursales['chofer_sucre']}"},
        json={
            "IdPedido": id_ped_potosi,
            "LatitudEntrega": -19.58,
            "LongitudEntrega": -65.75,
            "FotoComprobante": "http://img.com/foto.jpg"
        }
    )
    # Debe ser rechazado (403 o 404 por IDOR con mínima revelación OWASP)
    assert resp.status_code in (403, 404), f"Se esperaba 403 o 404, obtenido: {resp.status_code} {resp.text}"


def test_http_escritura_cruzada_rechazada_documentos(db_session_rollback, tokens_sucursales):
    """Un chofer de Sede 1 (Sucre) intentando emitir documento para una NotaVenta de Sede 2 (Potosí) es rechazado."""
    client = TestClient(app)

    # Sembrar NotaVenta en Potosí (Sucursal 2)
    res_nv = db_session_rollback.execute(text("""
        INSERT INTO public."NotaVenta" (
            "NumeroNotaVenta", "FechaVenta", "DestinoDepartamento",
            "TotalVentaBruto", "ImporteNeto", "TotalCancelado", "SaldoPendiente",
            "EstadoCobranza", "IdSucursal", "IdChofer"
        ) VALUES (
            'NV-POTOSI-CROSS-DOC', CURRENT_DATE, 'Potosí',
            350.0, 350.0, 0.0, 350.0, 'Crédito Pendiente', 2, 17
        ) RETURNING "IdNotaVenta";
    """))
    id_nv_potosi = res_nv.scalar()
    db_session_rollback.flush()

    # Chofer Sucre envía solicitud de emisión de documento para NotaVenta de Potosí
    resp = client.post(
        "/api/movil/v1/documentos/venta-entrega",
        headers={"Authorization": f"Bearer {tokens_sucursales['chofer_sucre']}"},
        json={"id_nota_venta": id_nv_potosi}
    )
    assert resp.status_code in (403, 404), f"Se esperaba 403 o 404, obtenido: {resp.status_code} {resp.text}"


def test_http_escritura_cruzada_rechazada_cobros(db_session_rollback, tokens_sucursales):
    """Un chofer de Sede 1 (Sucre) intentando emitir recibo oficial de cobro para entidad de Sede 2 es rechazado."""
    client = TestClient(app)

    # Sembrar NotaVenta en Potosí
    res_nv = db_session_rollback.execute(text("""
        INSERT INTO public."NotaVenta" (
            "NumeroNotaVenta", "FechaVenta", "DestinoDepartamento",
            "TotalVentaBruto", "ImporteNeto", "TotalCancelado", "SaldoPendiente",
            "EstadoCobranza", "IdSucursal", "IdChofer"
        ) VALUES (
            'NV-POTOSI-CROSS-COBRO', CURRENT_DATE, 'Potosí',
            200.0, 200.0, 200.0, 0.0, 'Pagado', 2, 17
        ) RETURNING "IdNotaVenta";
    """))
    id_nv_potosi = res_nv.scalar()
    db_session_rollback.flush()

    # Chofer Sucre intenta emitir recibo de cobranza para esta nota de Potosí
    resp = client.post(
        "/api/movil/v1/documentos/cobro",
        headers={"Authorization": f"Bearer {tokens_sucursales['chofer_sucre']}"},
        json={
            "id_pedido": id_nv_potosi,
            "monto": 200.0,
            "metodo_pago": "EFECTIVO",
            "cliente": "Cliente Potosi"
        }
    )
    assert resp.status_code in (403, 404), f"Se esperaba 403 o 404, obtenido: {resp.status_code} {resp.text}"


def test_caso_b4_contador_sede_1_no_firma_documento_sede_2(db_session_rollback, tokens_sucursales):
    """Caso B4: Contador de Sede 1 (Sucre) intenta firmar documento perteneciente a Sede 2 (Potosí).

    Se verifica tanto vía HTTP (/documentos-firmables/{id}/firmar) como a nivel del servicio
    de autorización estricto AutorizacionFirmaService.
    """
    client = TestClient(app)

    # 1. Sembrar documento firmable perteneciente a Sede 2 (Potosí, IdSucursal=2)
    id_doc_potosi = uuid.uuid4()
    dummy_sha = "d" * 64
    slots_json = '[{"clave": "CONTADOR", "etiqueta": "Contador Regional", "orden": 1, "grupo_orden": 1, "tipo_firmante": "USUARIO"}]'

    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "Sha256Contenido",
            "PlantillaVersion", "CodigoVerificacion", "SlotsSnapshot"
        ) VALUES (
            :id, 'VENTA_ENTREGA', '{}', 2, 15,
            'PENDIENTE_FIRMA', 1, :sha, :sha,
            '1.1.0', 'VERIFB4POTOSI01', CAST(:slots AS jsonb)
        );
    """), {"id": id_doc_potosi, "sha": dummy_sha, "slots": slots_json})

    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            "IdReporteFirmable", "Version", "Sha256", "StoragePath", "FechaCreacion"
        ) VALUES (
            :id, 1, :sha, 'reportes/test_b4.pdf', NOW()
        );
    """), {"id": id_doc_potosi, "sha": dummy_sha})
    db_session_rollback.flush()

    # 2. Intento HTTP: Contador Sucre (Sede 1) envía POST /documentos-firmables/{id}/firmar
    resp_http = client.post(
        f"/documentos-firmables/{id_doc_potosi}/firmar",
        headers={"Authorization": f"Bearer {tokens_sucursales['contador_sucre']}"},
        json={
            "clave_slot": "CONTADOR",
            "ticket": "TICKET_DUMMY_B4",
            "hash_contenido_visto": dummy_sha,
            "metadatos_dispositivo": {"ip": "192.168.1.50"}
        }
    )
    # Debe ser denegado por aislamiento de sede (403 o 404 por alcance de sucursal)
    assert resp_http.status_code in (403, 404), (
        f"Se esperaba 403 Forbidden o 404 Not Found para contador sede 1 firmando documento sede 2, "
        f"obtenido: {resp_http.status_code} {resp_http.text}"
    )

    # 3. Verificación exacta de la regla B4 en AutorizacionFirmaService:
    # Debe lanzar AutorizacionFirmaException con el mensaje específico de aislamiento
    with pytest.raises(AutorizacionFirmaException) as excinfo:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=db_session_rollback,
            id_usuario=14,              # Contador Sucre
            tipo_reporte="VENTA_ENTREGA",
            clave_slot="CONTADOR",
            id_rol=4,                   # Rol Contador
            is_admin=False,
            tipo_firmante="USUARIO",
            id_sucursal_doc=2,          # Documento de Potosí
            id_sucursal_usuario=1       # Usuario de Sucre
        )

    assert "Aislamiento de sucursal" in str(excinfo.value.detail)
    assert "sede 1" in str(excinfo.value.detail)
    assert "sede 2" in str(excinfo.value.detail)


def test_http_header_x_sucursal_id_rechaza_sede_no_autorizada_403(tokens_sucursales):
    """Un usuario con token de Sede 1 (Sucre) enviando X-Sucursal-Id: 2 (Potosí) recibe HTTP 403 SUCURSAL_NO_PERMITIDA."""
    client = TestClient(app)
    resp = client.get(
        "/cxc/notas-venta",
        headers={
            "Authorization": f"Bearer {tokens_sucursales['contador_sucre']}",
            "X-Sucursal-Id": "2"
        }
    )
    assert resp.status_code == 403
    assert resp.json().get("codigo") == "SUCURSAL_NO_PERMITIDA"

