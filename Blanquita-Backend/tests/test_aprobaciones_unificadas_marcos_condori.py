# Blanquita-Backend/tests/test_aprobaciones_unificadas_marcos_condori.py
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.Config.supabase import SessionLocal
from sqlalchemy import text

client = TestClient(app)

def test_operaciones_pendientes_globales_y_cobro_marcos_condori(db_session_rollback):
    db = db_session_rollback
    # 1. Verificar existencia del cobro de Marcos Condori de Bs. 425.00 en BD
    sql = text("""
        SELECT pp."IdPagoPedido", pp."IdPedido", pp."Monto", pp."NumeroReferencia",
               pp."Observacion", pp."estado_revision_web",
               CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as chofer,
               c."RazonSocial" as cliente
        FROM "PagoPedido" pp
        JOIN "Pedido" p ON pp."IdPedido" = p."IdPedido"
        LEFT JOIN "Cliente" c ON p."IdCliente" = c."IdCliente"
        LEFT JOIN "AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
        LEFT JOIN "Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
        WHERE pp."IdPagoPedido" = 799 OR (pp."Monto" = 425 AND u."PrimerNombre" = 'Marcos')
    """)
    row = db.execute(sql).mappings().fetchone()
    assert row is not None, "El cobro de Marcos Condori (Bs. 425.00) debe existir en la BD"
    assert float(row["Monto"]) == 425.0
    assert "Marcos" in row["chofer"]
    assert row["cliente"] == "Supermercado SAS"
    assert row["NumeroReferencia"] == "MOVIL-1795497829-D42F"

    # 2. Consultar el endpoint de operaciones pendientes globales como Contador (Rol 4)
    from app.Auth.Jwt import crear_access_token_movil
    from app.Constants.Roles import ROL_CONTADOR
    # Token con IdRol = 4 (Contador), Usuario 14 (Contador Sucre)
    token_contador = crear_access_token_movil(
        usuario_id=14,
        rol_id=ROL_CONTADOR,
        correo="contador_sucre@papelerablanquita.com"
    )
    headers = {"Authorization": f"Bearer {token_contador}"}

    resp = client.get("/api/logistica/operaciones/pendientes", headers=headers)
    assert resp.status_code == 200, f"Error al listar pendientes: {resp.text}"
    data = resp.json()

    assert "cobros_pendientes" in data
    assert "entregas_pendientes" in data
    assert "rendiciones_pendientes" in data

    # Buscar el cobro de Marcos Condori
    cobros = data["cobros_pendientes"]
    cobro_marcos = next((c for c in cobros if c["id_operacion"] == row["IdPagoPedido"] or (c["monto"] == 425.0 and "Marcos" in c["chofer"])), None)
    assert cobro_marcos is not None, "El cobro de Marcos Condori debe figurar en la bandeja del Contador"
    assert cobro_marcos["cliente"] == "Supermercado SAS"
    assert cobro_marcos["metodo_pago"] == "Efectivo"
    assert cobro_marcos["numero_referencia"] == "MOVIL-1795497829-D42F"
    assert cobro_marcos["estado_revision_web"] == "PENDIENTE"

    # 3. Probar la revisión 1 a 1 (Aprobar con auditoría)
    resp_rev = client.patch(
        f"/api/logistica/operaciones-ruta/cobro/{cobro_marcos['id_operacion']}/revisar",
        headers=headers,
        json={
            "estado": "APROBADO",
            "observacion": "Cobro verificado y aprobado conforme por Contabilidad - Auditoría exitosa"
        }
    )
    assert resp_rev.status_code == 200, f"Error al revisar cobro: {resp_rev.text}"
    rev_data = resp_rev.json()
    assert rev_data.get("estado_revision_web") == "APROBADO" or rev_data.get("datos", {}).get("estado_revision_web") == "APROBADO"

    # Verificar en base de datos que se persistió el estado y la observación
    db.expire_all()
    cobro_db = db.execute(
        text('SELECT "estado_revision_web", "observacion_revision", "revisado_por_id" FROM "PagoPedido" WHERE "IdPagoPedido" = :id'),
        {"id": cobro_marcos["id_operacion"]}
    ).mappings().fetchone()
    assert cobro_db["estado_revision_web"] == "APROBADO"
    assert "Cobro verificado y aprobado conforme" in cobro_db["observacion_revision"]
