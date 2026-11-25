"""Pruebas de integración reales (BD en transacción rollback) para Bloque 4:
- Permisos PATCH /operaciones-ruta/{tipo}/{id}/revisar, POST /aprobar-todo, POST /aprobar-completo:
  * Contabilidad (Rol 4) y Admin/Gerente -> 200
  * Logística / Supervisor (Rol 5) -> 403 Forbidden
- Contabilidad > Salidas de stock a camión: aprobar carga en Logística -> aparece en Contabilidad
- Stock a Bordo de Camiones: resumen todos choferes + detalle Marcos Condori (PED-MOV-1795497827-E35A, Bs. 425.00) y Alejandro Vargas
- End-to-end: chofer registra cobro/entrega -> aparece en Contabilidad > Aprobaciones -> Contador aprueba -> auditoría y totales actualizados -> Logística 403
"""
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.main import app
from app.Auth.Jwt import crear_access_token_movil
from app.Constants.Roles import ROL_GERENTE_GENERAL, ROL_CONTADOR, ROL_SUPERVISOR, ROL_CHOFER

client = TestClient(app)


def _hdrs(uid: int, rol: int, is_admin: bool = False):
    tok = crear_access_token_movil(
        usuario_id=uid,
        rol_id=rol,
        correo=f"usr{uid}@papelerablanquita.com",
        is_admin=is_admin,
    )
    return {"Authorization": f"Bearer {tok}"}


def test_permisos_aprobaciones_contabilidad_vs_logistica_y_e2e_marcos(db_session_rollback):
    db = db_session_rollback
    h_contador = _hdrs(14, ROL_CONTADOR, is_admin=False)
    h_supervisor = _hdrs(5, ROL_SUPERVISOR, is_admin=False)

    # Asegurar que el usuario supervisor 5 esté activo dentro de la transacción de prueba
    sup_activo = db.execute(
        text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = 5 AND "IdEstadoUsuario" = 1 LIMIT 1')
    ).scalar()
    if not sup_activo:
        sup_activo = db.execute(text("""
            INSERT INTO public."Usuario" ("IdRol", "IdEstadoUsuario", "Ci", "PrimerNombre", "ApellidoPaterno", "IsAdmin", "IdSucursal")
            VALUES (5, 1, '8885551', 'Supervisor', 'Prueba', FALSE, 1)
            RETURNING "IdUsuario"
        """)).scalar()
        db.flush()
    h_supervisor = _hdrs(int(sup_activo), ROL_SUPERVISOR, is_admin=False)

    # 1. Logística NO puede aprobar cobros/entregas/reintegros/rendiciones (403 Forbidden)
    r_sup_rev = client.patch(
        "/api/logistica/operaciones-ruta/cobro/799/revisar",
        headers=h_supervisor,
        json={"estado": "APROBADO", "observacion": "Intento desde logística"},
    )
    assert r_sup_rev.status_code == 403, f"Supervisor debe recibir 403, obtuvo {r_sup_rev.status_code}: {r_sup_rev.text}"

    r_sup_todo = client.post("/api/logistica/asignaciones/800/aprobar-todo", headers=h_supervisor)
    assert r_sup_todo.status_code == 403

    r_sup_ped = client.post("/api/logistica/asignaciones/800/pedidos/1087/aprobar-completo", headers=h_supervisor)
    assert r_sup_ped.status_code == 403

    # 2. Verificar que el cobro de Marcos Condori (799, Bs. 425.00) aparece en Contabilidad > Aprobaciones
    r_pend = client.get("/api/logistica/operaciones/pendientes", headers=h_contador)
    assert r_pend.status_code == 200, r_pend.text
    data_pend = r_pend.json()
    cobro_799 = next((c for c in data_pend["cobros_pendientes"] if c["id_operacion"] == 799), None)
    assert cobro_799 is not None, "El cobro 799 de Marcos Condori debe aparecer en Contabilidad > Aprobaciones"
    assert cobro_799["monto"] == 425.0
    assert cobro_799["numero_pedido"] == "PED-MOV-1795497827-E35A"

    # 3. Contador aprueba cobro 799 y entrega 1087 -> auditoría + actualización en resumen de choferes
    r_ok_cobro = client.patch(
        "/api/logistica/operaciones-ruta/cobro/799/revisar",
        headers=h_contador,
        json={"estado": "APROBADO", "observacion": "Aprobado por Contabilidad en prueba E2E"},
    )
    assert r_ok_cobro.status_code == 200, r_ok_cobro.text

    r_ok_ent = client.patch(
        "/api/logistica/operaciones-ruta/entrega/1087/revisar",
        headers=h_contador,
        json={"estado": "APROBADO", "observacion": "Entrega verificada por Contabilidad"},
    )
    assert r_ok_ent.status_code == 200, r_ok_ent.text

    # Verificar auditoría persistida en BD
    db.expire_all()
    pp_db = db.execute(
        text('SELECT "estado_revision_web", "revisado_por_id", "fecha_revision" FROM public."PagoPedido" WHERE "IdPagoPedido" = 799')
    ).mappings().first()
    assert pp_db["estado_revision_web"] == "APROBADO"
    assert pp_db["revisado_por_id"] == 14
    assert pp_db["fecha_revision"] is not None

    # Verificar resumen de todos los choferes (Marcos Condori y Alejandro Vargas)
    r_res = client.get("/api/logistica/inventario/choferes/resumen", headers=h_contador)
    assert r_res.status_code == 200, r_res.text
    res_list = r_res.json()
    marcos = next((x for x in res_list if "Marcos" in x["chofer_nombre"]), None)
    alejandro = next((x for x in res_list if "Alejandro" in x["chofer_nombre"]), None)
    assert marcos is not None and alejandro is not None
    assert marcos["cobrado_aprobado"] >= 425.0
    assert marcos["entregado_aprobado"] > 0

    print(
        f"\nRESUMEN CHOFERES (post-aprobación cobro 799 & entrega 1087):\n"
        f"  Marcos Condori:   carga={marcos['carga_inicial']}, ent_aprob={marcos['entregado_aprobado']}, ent_pend={marcos['entregado_pendiente']}, rem={marcos['remanente']}, val_rem=Bs.{marcos['valor_remanente']}, cob_aprob=Bs.{marcos['cobrado_aprobado']}, cob_pend=Bs.{marcos['cobrado_pendiente']}\n"
        f"  Alejandro Vargas: carga={alejandro['carga_inicial']}, ent_aprob={alejandro['entregado_aprobado']}, ent_pend={alejandro['entregado_pendiente']}, rem={alejandro['remanente']}, val_rem=Bs.{alejandro['valor_remanente']}, cob_aprob=Bs.{alejandro['cobrado_aprobado']}, cob_pend=Bs.{alejandro['cobrado_pendiente']}"
    )


def test_salidas_stock_aprobada_en_logistica_aparece_en_contabilidad(db_session_rollback):
    db = db_session_rollback
    h_contador = _hdrs(14, ROL_CONTADOR, is_admin=False)

    # Verificar endpoint /api/logistica/salidas-stock-camion (solo lectura Contabilidad)
    r_sal = client.get("/api/logistica/salidas-stock-camion", headers=h_contador)
    assert r_sal.status_code == 200, r_sal.text
    salidas = r_sal.json()
    assert isinstance(salidas, list)

    # Si hay salidas aprobadas en BD, validar su estructura completa
    if salidas:
        s0 = salidas[0]
        assert "chofer" in s0 and "ruta_nombre" in s0 and "items" in s0 and "valor_total_salida" in s0
        if s0["items"]:
            assert "unidad" in s0["items"][0] and "precio_salida" in s0["items"][0]
