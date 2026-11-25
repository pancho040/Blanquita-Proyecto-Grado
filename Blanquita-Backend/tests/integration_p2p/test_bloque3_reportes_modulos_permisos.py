"""Pruebas de integración reales (BD en transacción rollback) para Bloque 3:
- Fuente de verdad única REGISTRO_REPORTES (tipo -> módulo -> roles creadores/firmantes)
- Filtro por módulo y permisos en GET /documentos-firmables y GET /documentos-firmables/tipos (200/403)
- Filtro solo_pendientes_mi_firma=true
- Matriz rol x módulo x (lista/crear/firmar) para Admin, Contador, Supervisor/Logística y RRHH
"""
from fastapi.testclient import TestClient
from app.main import app
from app.Auth.Jwt import crear_access_token_movil
from app.Constants.Roles import (
    ROL_OPERADOR,
    ROL_GERENTE_GENERAL,
    ROL_CONTADOR,
    ROL_SUPERVISOR,
)
from app.Reportes.Registro import REGISTRO_REPORTES, resolver_slots_dinamicos

client = TestClient(app)


def _headers_rol(uid: int, rol: int, is_admin: bool = False):
    tok = crear_access_token_movil(
        usuario_id=uid,
        rol_id=rol,
        correo=f"usr{uid}@papelerablanquita.com",
        is_admin=is_admin,
    )
    return {"Authorization": f"Bearer {tok}"}


def _usuario_activo_para_rol(db, id_rol: int, is_admin: bool = False) -> int:
    from sqlalchemy import text
    uid = db.execute(
        text('SELECT "IdUsuario" FROM public."Usuario" WHERE "IdRol" = :r AND "IdEstadoUsuario" = 1 AND "IsAdmin" = :adm LIMIT 1'),
        {"r": id_rol, "adm": is_admin}
    ).scalar()
    if uid:
        return int(uid)
    uid_new = db.execute(text("""
        INSERT INTO public."Usuario" ("IdRol", "IdEstadoUsuario", "Ci", "PrimerNombre", "ApellidoPaterno", "IsAdmin", "IdSucursal")
        VALUES (:r, 1, :ci, 'Test', 'Rol', :adm, 1)
        RETURNING "IdUsuario"
    """), {"r": id_rol, "ci": f"99900{id_rol}{1 if is_admin else 0}", "adm": is_admin}).scalar()
    db.flush()
    return int(uid_new)


def test_mapa_unico_y_matriz_rol_modulo_200_403(db_session_rollback):
    db = db_session_rollback

    # 1. Imprimir mapa final desde fuente de verdad única (REGISTRO_REPORTES + ReporteTipoFirmante)
    print("\nMAPA FINAL (tipo -> modulo -> roles_creadores -> roles_firmantes):")
    for tipo, cfg in REGISTRO_REPORTES.items():
        slots = resolver_slots_dinamicos(db, tipo)
        firmantes = sorted({r for s in slots for r in (s.get("roles_permitidos") or [])})
        print(f"  {tipo:25s} | {cfg['modulo']:13s} | creadores={cfg['roles_creadores']} | firmantes={firmantes}")

    # Verificar defaults acordados
    assert REGISTRO_REPORTES["COBRO"]["modulo"] == "Contabilidad"
    assert REGISTRO_REPORTES["VENTA_ENTREGA"]["modulo"] == "Contabilidad"
    assert REGISTRO_REPORTES["FLUJO_CAJA"]["modulo"] == "Contabilidad"
    assert REGISTRO_REPORTES["PLANILLA"]["modulo"] == "RRHH"
    assert REGISTRO_REPORTES["REPORTE_RRHH"]["modulo"] == "RRHH"
    assert REGISTRO_REPORTES["SALIDA_CARGA"]["modulo"] == "Logistica"
    assert REGISTRO_REPORTES["SOLICITUD_DESPACHO"]["modulo"] == "Logistica"
    assert REGISTRO_REPORTES["CIERRE_RUTA"]["modulo"] == "Logistica"

    # Resolver usuarios reales activos en BD (o en transacción rollback)
    uid_admin = _usuario_activo_para_rol(db, ROL_GERENTE_GENERAL, is_admin=True)
    uid_contador = _usuario_activo_para_rol(db, ROL_CONTADOR, is_admin=False)
    uid_supervisor = _usuario_activo_para_rol(db, ROL_SUPERVISOR, is_admin=False)
    uid_rrhh = _usuario_activo_para_rol(db, ROL_OPERADOR, is_admin=False)

    # 2. Matriz rol x módulo -> GET /documentos-firmables?modulo=X y GET /tipos?modulo=X
    roles_prueba = [
        ("Admin", _headers_rol(uid_admin, ROL_GERENTE_GENERAL, is_admin=True), {"Contabilidad": 200, "RRHH": 200, "Logistica": 200, "Planta": 200}),
        ("Contador", _headers_rol(uid_contador, ROL_CONTADOR, is_admin=False), {"Contabilidad": 200, "RRHH": 200, "Logistica": 403, "Planta": 403}),
        ("Supervisor", _headers_rol(uid_supervisor, ROL_SUPERVISOR, is_admin=False), {"Contabilidad": 403, "RRHH": 403, "Logistica": 200, "Planta": 403}),
        ("RRHH", _headers_rol(uid_rrhh, ROL_OPERADOR, is_admin=False), {"Contabilidad": 403, "RRHH": 200, "Logistica": 403, "Planta": 403}),
    ]

    print("\nTABLA ROL x MODULO (GET lista / GET tipos):")
    for nombre_rol, hdrs, esperado in roles_prueba:
        fila_res = []
        for mod, code_exp in esperado.items():
            r_list = client.get(f"/api/documentos-firmables?modulo={mod}", headers=hdrs)
            r_tipos = client.get(f"/api/documentos-firmables/tipos?modulo={mod}", headers=hdrs)
            assert r_list.status_code == code_exp, f"{nombre_rol} lista {mod}: {r_list.status_code} != {code_exp} ({r_list.text})"
            assert r_tipos.status_code == code_exp, f"{nombre_rol} tipos {mod}: {r_tipos.status_code} != {code_exp} ({r_tipos.text})"
            if code_exp == 200:
                for item in r_tipos.json():
                    assert item["modulo"].lower() == mod.lower()
            fila_res.append(f"{mod}={r_list.status_code}")
        print(f"  {nombre_rol:12s}: " + " | ".join(fila_res))

    # 3. Validar creación (POST /documentos-firmables): Supervisor NO puede crear FLUJO_CAJA (403), RRHH NO puede crear FLUJO_CAJA (403)
    for nombre_rol, hdrs in [("Supervisor", _headers_rol(uid_supervisor, ROL_SUPERVISOR)), ("RRHH", _headers_rol(uid_rrhh, ROL_OPERADOR))]:
        r_post = client.post(
            "/api/documentos-firmables",
            headers=hdrs,
            json={"tipo_reporte": "FLUJO_CAJA", "parametros": {"fecha_inicio": "2026-11-01", "fecha_fin": "2026-11-10"}, "id_sucursal": 1},
        )
        assert r_post.status_code == 403, f"{nombre_rol} no debe poder crear FLUJO_CAJA: {r_post.status_code}"

    # 4. Bandeja "solo_pendientes_mi_firma=true" para Contador (200)
    r_pend = client.get("/api/documentos-firmables?solo_pendientes_mi_firma=true", headers=_headers_rol(uid_contador, ROL_CONTADOR))
    assert r_pend.status_code == 200, r_pend.text
    for doc in r_pend.json():
        assert doc["estado"] not in ("FIRMADO", "RECHAZADO", "ANULADO")
