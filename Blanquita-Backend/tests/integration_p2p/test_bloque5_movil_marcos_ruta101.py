"""Pruebas de integración Bloque 5: desnormalización de ítems y catálogo móvil para Marcos Condori (id=9)."""

from fastapi.testclient import TestClient
from app.main import app
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user

client = TestClient(app)


def test_marcos_condori_resumen_y_ruta_items_desnormalizados(db_session_rollback):
    app.dependency_overrides[get_db] = lambda: db_session_rollback
    app.dependency_overrides[get_current_user] = lambda: {
        "IdUsuario": 9,
        "IdRol": 6,
        "IsAdmin": False,
        "IdSucursal": 1,
        "Correo": "marcos@blanquita.com",
    }
    try:
        r_sync = client.get("/api/movil/v1/chofer/resumen-sincronizacion")
        assert r_sync.status_code == 200
        datos_sync = r_sync.json()["datos"]
        catalogo = datos_sync.get("catalogo") or []
        assert len(catalogo) > 0, "El catálogo de sincronización no debe estar vacío"
        ids_cat = {int(c["id_presentacion"]) for c in catalogo}
        # Presentaciones del camión de Marcos (1=Luxury, 10=Mega Rollo, 11=Económico) deben estar en el catálogo
        assert {1, 10, 11}.issubset(ids_cat)
        for c in catalogo:
            assert c["nombre_producto"] and not str(c["nombre_producto"]).startswith("Producto #")
            assert c["unidad"] and "fardo" not in str(c["unidad"]).lower()

        r_ruta = client.get("/api/movil/v1/chofer/hoja-ruta/activa")
        assert r_ruta.status_code == 200
        paradas = r_ruta.json()["datos"].get("paradas") or []
        for p in paradas:
            for it in (p.get("items") or []):
                assert it.get("id_presentacion") is not None
                assert it.get("nombre_producto") and not str(it["nombre_producto"]).startswith("Producto #")
                assert "codigo_presentacion" in it
                assert it.get("unidad") and "fardo" not in str(it["unidad"]).lower()
                assert "precio_unitario" in it
                assert "cantidad_esperada" in it
                assert "stock_camion" in it
    finally:
        app.dependency_overrides.clear()
