from datetime import date
import pytest
from sqlalchemy import text

from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService


def _buscar_cuentas(db):
    caja = db.execute(text('SELECT "IdCuentaContable" FROM public."PlanCuentas" WHERE "Codigo" = \'1.1.1.01\';')).scalar()
    banco = db.execute(text('SELECT "IdCuentaContable" FROM public."PlanCuentas" WHERE "Codigo" = \'1.1.1.03\';')).scalar()
    padre = db.execute(text('SELECT "IdCuentaContable" FROM public."PlanCuentas" WHERE "Codigo" = \'1.1.1\';')).scalar()
    return int(caja), int(banco), int(padre)


def test_rbac_deniega_chofer(client_chofer):
    r_den = client_chofer.get("/api/contabilidad-general/plan-cuentas")
    assert r_den.status_code == 403


def test_rbac_permite_contador(client_contador):
    r_ok = client_contador.get("/api/contabilidad-general/plan-cuentas")
    assert r_ok.status_code == 200
    assert len(r_ok.json()) >= 50


def test_rechaza_asiento_descuadrado_y_cuenta_grupo(client_contador, db_session_rollback):
    cta_caja, cta_banco, cta_padre = _buscar_cuentas(db_session_rollback)

    # 1. Partida doble incumplida -> 422 Pydantic
    r_descuadre = client_contador.post("/api/contabilidad-general/asientos", json={
        "IdSucursal": 1,
        "TipoComprobante": "TRASPASO",
        "FechaAsiento": "2026-12-10",
        "Glosa": "Prueba descuadre",
        "ContabilizarInmediato": True,
        "Detalles": [
            {"IdCuentaContable": cta_banco, "Debe": 500.0, "Haber": 0.0},
            {"IdCuentaContable": cta_caja, "Debe": 0.0, "Haber": 450.0},
        ],
    })
    assert r_descuadre.status_code in (400, 422)

    # 2. Cuenta de agrupación (PermiteMovimiento = false) -> 400
    r_padre = client_contador.post("/api/contabilidad-general/asientos", json={
        "IdSucursal": 1,
        "TipoComprobante": "TRASPASO",
        "FechaAsiento": "2026-12-10",
        "Glosa": "Prueba cuenta padre",
        "ContabilizarInmediato": True,
        "Detalles": [
            {"IdCuentaContable": cta_padre, "Debe": 100.0, "Haber": 0.0},
            {"IdCuentaContable": cta_caja, "Debe": 0.0, "Haber": 100.0},
        ],
    })
    assert r_padre.status_code == 400


def test_ciclo_asiento_manual_inmutabilidad_reversion_y_exportaciones(client_contador, db_session_rollback):
    cta_caja, cta_banco, _ = _buscar_cuentas(db_session_rollback)

    # Crear asiento manual balanceado
    r_crea = client_contador.post("/api/contabilidad-general/asientos", json={
        "IdSucursal": 1,
        "TipoComprobante": "TRASPASO",
        "FechaAsiento": "2026-12-10",
        "Glosa": "Depósito de recaudación diaria a Banco Unión",
        "ConFactura": True,
        "NumeroFactura": "FAC-TEST-901",
        "NitContraparte": "10203040",
        "RazonSocialContraparte": "Papelera Cliente S.R.L.",
        "ContabilizarInmediato": True,
        "Detalles": [
            {"IdCuentaContable": cta_banco, "GlosaLinea": "Ingreso banco", "Debe": 1200.0, "Haber": 0.0},
            {"IdCuentaContable": cta_caja, "GlosaLinea": "Salida efectivo", "Debe": 0.0, "Haber": 1200.0},
        ],
    })
    assert r_crea.status_code == 201
    asiento = r_crea.json()
    id_asiento = asiento["IdAsiento"]
    assert asiento["Estado"] == "CONTABILIZADO"
    assert float(asiento["TotalDebe"]) == 1200.0
    assert float(asiento["TotalHaber"]) == 1200.0

    # Trigger de inmutabilidad en DB impide borrar líneas de un asiento CONTABILIZADO
    with pytest.raises(Exception):
        with db_session_rollback.begin_nested():
            db_session_rollback.execute(
                text('DELETE FROM public."DetalleAsientoContable" WHERE "IdAsiento" = :id;'),
                {"id": id_asiento},
            )

    # Libro Mayor, Sumas y Saldos y Estados Financieros reflejan equilibrio exacto
    r_mayor = client_contador.get(f"/api/contabilidad-general/libro-mayor?id_cuenta={cta_banco}")
    assert r_mayor.status_code == 200
    assert r_mayor.json()["cuenta"]["Codigo"] == "1.1.1.03"

    r_sumas = client_contador.get("/api/contabilidad-general/sumas-saldos")
    assert r_sumas.status_code == 200
    assert r_sumas.json()["totales"]["cuadra_sumas"] is True
    assert r_sumas.json()["totales"]["cuadra_saldos"] is True

    r_eeff = client_contador.get("/api/contabilidad-general/estados-financieros")
    assert r_eeff.status_code == 200
    assert r_eeff.json()["balance_general"]["ecuacion_cuadrada"] is True

    # Exportación PDF y Excel oficial
    r_pdf = client_contador.get(f"/api/contabilidad-general/exportar/comprobante?formato=pdf&id_asiento={id_asiento}")
    assert r_pdf.status_code == 200
    assert r_pdf.content.startswith(b"%PDF")

    r_xlsx = client_contador.get("/api/contabilidad-general/exportar/sumas-saldos?formato=xlsx")
    assert r_xlsx.status_code == 200
    assert r_xlsx.content[:2] == b"PK"

    # Reversión con contraasiento y bloqueo de doble reversión
    r_rev = client_contador.post(f"/api/contabilidad-general/asientos/{id_asiento}/revertir", json={
        "Motivo": "Prueba de anulación formal con contraasiento",
        "FechaReversion": "2026-12-10",
    })
    assert r_rev.status_code == 200
    rev_data = r_rev.json()
    assert rev_data["asiento_anulado"]["Estado"] == "ANULADO"
    assert rev_data["contraasiento"]["TipoComprobante"] == "REVERSION"
    assert float(rev_data["contraasiento"]["TotalDebe"]) == 1200.0

    r_rev2 = client_contador.post(f"/api/contabilidad-general/asientos/{id_asiento}/revertir", json={
        "Motivo": "Intento duplicado",
    })
    assert r_rev2.status_code == 400


def test_periodo_cerrado_y_gestiones_configurables(client_contador, db_session_rollback):
    cta_caja, cta_banco, _ = _buscar_cuentas(db_session_rollback)

    # Crear gestión comercial 2028 (Enero-Diciembre)
    r_ges = client_contador.post("/api/contabilidad-general/gestiones", json={
        "Nombre": "Gestión Test 2028 (Comercial)",
        "TipoEjercicio": "COMERCIAL_ENE_DIC",
        "AnioInicio": 2028,
        "EsPorDefecto": False,
        "GenerarPeriodosMensuales": True,
    })
    assert r_ges.status_code == 201
    ges = r_ges.json()
    assert ges["FechaInicio"] == "2028-01-01"
    assert ges["FechaFin"] == "2028-12-31"
    assert len(ges["Periodos"]) == 12

    # Solapamiento rechazado
    r_solape = client_contador.post("/api/contabilidad-general/gestiones", json={
        "Nombre": "Gestión Solapada",
        "TipoEjercicio": "PERSONALIZADO",
        "FechaInicio": "2028-06-01",
        "FechaFin": "2029-05-31",
    })
    assert r_solape.status_code == 400

    # Cerrar Enero 2028 y verificar que bloquea nuevos asientos en ese mes
    enero = ges["Periodos"][0]
    r_close = client_contador.patch(f"/api/contabilidad-general/periodos/{enero['IdPeriodo']}/estado?estado=CERRADO")
    assert r_close.status_code == 200

    r_block = client_contador.post("/api/contabilidad-general/asientos", json={
        "IdSucursal": 1,
        "TipoComprobante": "INGRESO",
        "FechaAsiento": "2028-01-15",
        "Glosa": "Asiento en periodo cerrado",
        "ContabilizarInmediato": True,
        "Detalles": [
            {"IdCuentaContable": cta_caja, "Debe": 50.0, "Haber": 0.0},
            {"IdCuentaContable": cta_banco, "Debe": 0.0, "Haber": 50.0},
        ],
    })
    assert r_block.status_code == 400


def test_idempotencia_hooks_automaticos(db_session_rollback):
    svc = ContabilidadGeneralService(db_session_rollback)
    nv_id = db_session_rollback.execute(
        text('SELECT "IdNotaVenta" FROM public."NotaVenta" WHERE COALESCE("EstadoCobranza",\'\') <> \'Anulada\' LIMIT 1;')
    ).scalar()
    if nv_id:
        r1 = svc.RegistrarAsientoNotaVenta(int(nv_id), 1)
        r2 = svc.RegistrarAsientoNotaVenta(int(nv_id), 1)
        assert r1 is not None and r2 is not None
        assert r1["IdAsiento"] == r2["IdAsiento"]
