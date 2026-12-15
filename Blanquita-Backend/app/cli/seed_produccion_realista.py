"""
Seeder integral y realista de producción para Papelera Blanquita (Sucre, Potosí y Tarija).

Qué hace este script:
1. Ejecuta `seed_base.ejecutar_seed_base()` (sucursales, roles, estados, cajas, categorías, turnos, config).
2. Limpia ÚNICAMENTE los datos operacionales/transaccionales de los módulos desarrollados
   (Clientes, Rutas, Despachos, Precios, Stock comercial, Envíos, Distribuidores, Caja, Caja Chica,
    CxC, Notas de Venta, CxP, Asistencia/Planillas/Finiquitos RRHH, Auditoría y Notificaciones).
3. NUNCA toca las tablas de Planta / Producción (Zona Protegida) ni la tabla `"Usuario"` / permisos.
4. Puebla la base de datos con un volumen realista de datos consistentes de producción en todos los
   módulos y sedes, listos para demostración y uso real.

Uso:
    cd Blanquita-Backend
    .\\.venv\\Scripts\\python.exe -m app.cli.seed_produccion_realista
"""

import json
import os
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

backend_dir = Path(__file__).resolve().parent.parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

load_dotenv(dotenv_path=backend_dir / ".env")

from app.Config.supabase import SessionLocal
from app.cli.seed_base import ejecutar_seed_base


def _abrir_sesion_admin():
    admin_url = os.getenv("DATABASE_URL_ADMIN")
    if not admin_url:
        return SessionLocal(), None
    eng = create_engine(admin_url, connect_args={"sslmode": "require"})
    SessionAdmin = sessionmaker(autocommit=False, autoflush=False, bind=eng)
    s = SessionAdmin()
    s.execute(text("SET TIME ZONE 'America/La_Paz'"))
    return s, eng

# Hora fija Bolivia (UTC-4)
TZ_BOLIVIA = timezone(timedelta(hours=-4))
AHORA_BO = datetime.now(TZ_BOLIVIA)
HOY_BO = AHORA_BO.date()

# Orden estricto de limpieza (hijos -> padres). NINGUNA tabla de Zona Protegida ni Usuario.
TABLAS_LIMPIEZA_ORDENADA = [
    'detalles_no_venta_empleado',
    'deudas_no_venta',
    '"DetallePlanilla"',
    '"Planilla"',
    '"PeriodoNomina"',
    '"Finiquito"',
    '"AsistenciaDiaria"',
    '"MarcaBiometrica"',
    '"AlertaPushEnviada"',
    '"NotificacionInterna"',
    '"ClaveIdempotenciaProcesada"',
    '"TrackingChofer"',
    'evento_logistica',
    'detalle_solicitud_carga_camion',
    'solicitud_carga_camion',
    'reintegro_stock_flujo',
    'mermas_envio',
    'detalles_envio_inventario',
    'envios_inventario',
    'pagos_distribuidores',
    'detalles_pedido_distribuidor',
    'pedidos_distribuidores',
    'distribuidores_externos',
    '"PlanPago"',
    '"AbonoCuentaCobrar"',
    '"CuentaCobrar"',
    '"DetalleNotaVenta"',
    '"NotaVenta"',
    '"PagoPedido"',
    '"DetallePedido"',
    '"Pedido"',
    'saldo_favor_cliente',
    '"RendicionRuta"',
    '"CargaInventarioRuta"',
    '"ComisionReparto"',
    '"RutaPuntoVenta"',
    '"PuntoVenta"',
    '"Cliente"',
    '"AsignacionRuta"',
    '"RutaDistribucion"',
    '"ZonaDistribucion"',
    '"RevalorizacionInventarioChofer"',
    'inventario_chofer',
    'inventario_sucursal',
    '"PrecioProducto"',
    '"DetalleGastoCajaChica"',
    '"SolicitudCajaChica"',
    '"PagoCuentaPagar"',
    '"DetalleInsumoCuentaPagar"',
    '"DevolucionProveedor"',
    '"CuentaPagarProveedor"',
    '"ArqueoCajaDetalle"',
    '"ConciliacionBancariaHistorial"',
    '"MovimientoCaja"',
    '"AperturaCierreCaja"',
    '"ComprobanteArchivo"',
]


def _sync_all_sequences(db) -> None:
    pares = [
        ('public."ZonaDistribucion"', "IdZonaDistribucion"),
        ('public."RutaDistribucion"', "IdRutaDistribucion"),
        ('public."Cliente"', "IdCliente"),
        ('public."PuntoVenta"', "IdPuntoVenta"),
        ('public."AsignacionRuta"', "IdAsignacionRuta"),
        ('public."Pedido"', "IdPedido"),
        ('public."DetallePedido"', "IdDetallePedido"),
        ('public."PagoPedido"', "IdPagoPedido"),
        ('public."NotaVenta"', "IdNotaVenta"),
        ('public."DetalleNotaVenta"', "IdDetalleNotaVenta"),
        ('public."CuentaCobrar"', "IdCuentaCobrar"),
        ('public."AbonoCuentaCobrar"', "IdAbonoCuentaCobrar"),
        ('public."PlanPago"', "IdPlanPago"),
        ('public."PrecioProducto"', "IdPrecioProducto"),
        ('public."AperturaCierreCaja"', "IdAperturaCierreCaja"),
        ('public."MovimientoCaja"', "IdMovimientoCaja"),
        ('public."SolicitudCajaChica"', "IdSolicitudCajaChica"),
        ('public."CuentaPagarProveedor"', "IdCuentaPagar"),
        ('public."PagoCuentaPagar"', "IdPagoCuentaPagar"),
        ('public."DevolucionProveedor"', "IdDevolucionProveedor"),
        ('public."PeriodoNomina"', "IdPeriodoNomina"),
        ('public."Planilla"', "IdPlanilla"),
        ('public."Finiquito"', "IdFiniquito"),
        ('public."AsistenciaDiaria"', "IdAsistenciaDiaria"),
        ('public."NotificacionInterna"', "IdNotificacion"),
        ('public."AuditLog"', "IdAuditLog"),
        ('public."ComprobanteArchivo"', "IdComprobante"),
        ('public.envios_inventario', "id"),
        ('public.distribuidores_externos', "id"),
        ('public.pedidos_distribuidores', "id"),
        ('public.pagos_distribuidores', "id"),
        ('public.solicitud_carga_camion', "id_solicitud"),
        ('public.reintegro_stock_flujo', "id"),
        ('public.deudas_no_venta', "id"),
    ]
    for tbl, col in pares:
        try:
            seq = db.execute(text("SELECT pg_get_serial_sequence(:t, :c)"), {"t": tbl, "c": col}).scalar()
            if seq:
                db.execute(
                    text(f'SELECT setval(:s, COALESCE((SELECT MAX("{col}") FROM {tbl}), 0) + 1, false)'),
                    {"s": seq},
                )
        except Exception:
            pass


def limpiar_datos_modulos(db) -> dict:
    """Elimina únicamente registros transaccionales de nuestros módulos conservando Usuarios y Planta."""
    db.execute(text('UPDATE public."MovimientoCaja" SET "IdMovimientoCajaAnulacion" = NULL WHERE "IdMovimientoCajaAnulacion" IS NOT NULL'))
    db.execute(text('UPDATE public."Cliente" SET id_ruta_sugerida = NULL, id_zona_detectada = NULL'))
    conteos = {}
    for tbl in TABLAS_LIMPIEZA_ORDENADA:
        res = db.execute(text(f"DELETE FROM public.{tbl}"))
        conteos[tbl.strip('"')] = res.rowcount or 0
    _sync_all_sequences(db)
    return conteos


ZONAS_DEF_CATALOGO = [
    (1, "Zona 1 - Casco Central e Histórico", "Sucre", "Plaza 25 de Mayo, calles España, Calvo, Estudiantes y supermercados céntricos", -19.0478, -65.2596, 1400),
    (1, "Zona 2 - Mercado Campesino", "Sucre", "Sector mayorista Av. Germán Mendoza, mercado Campesino y distribuidoras", -19.0355, -65.2555, 1600),
    (1, "Zona 3 - San Roque y Barrio Alto", "Sucre", "Barrios del sur, Av. Jaime Mendoza sur, Hospital y tiendas vecinales", -19.0555, -65.2685, 1500),
    (1, "Zona 4 - Lajastambo e Industrial", "Sucre", "Zona norte, Av. Marcelo Quiroga Santa Cruz y almacenes periféricos", -19.0210, -65.2420, 2200),
    (2, "Zona Central Potosí", "Potosí", "Plaza 10 de Noviembre, Calle Bolívar y comercios del centro", -19.5886, -65.7536, 1500),
    (2, "Zona Mercado Uyuni / Feria Popular", "Potosí", "Av. Cívica, Mercado Uyuni y sector comercial mayorista", -19.5785, -65.7510, 1600),
    (2, "Zona Satélite / Ciudadela", "Potosí", "Plan 40, Ciudad Satélite y Av. Universitaria", -19.5655, -65.7615, 1800),
    (3, "Zona 1 - Centro Histórico Tarija", "Tarija", "Plaza Luis de Fuentes, Mercado Central y calle Sucre", -21.5355, -64.7296, 1600),
    (3, "Zona 2 - Mercado Campesino Tarija", "Tarija", "Av. La Paz, Mercado Campesino y mayoristas norte", -21.5190, -64.7220, 1800),
    (3, "Zona 3 - Senac y Juan XXIII", "Tarija", "Zona oeste, Barrio Senac, Juan XXIII y El Tejar", -21.5425, -64.7450, 1700),
]

RUTAS_DEF_CATALOGO = [
    # Sucre (18 rutas: Lunes a Domingo — 2 a 3 por día)
    (0, 1, "Ruta 101 - Supermercados Centro", 1, "Lunes: supermercados, farmacias y tiendas del casco histórico"),
    (1, 1, "Ruta 201 - Campesino Mayoristas Lunes", 1, "Lunes: abarrotes y mayoristas del Mercado Campesino"),
    (1, 1, "Ruta 202 - Campesino II y Abarrotes", 2, "Martes: reposición de volumen en Mercado Campesino"),
    (2, 1, "Ruta 301 - San Roque y Barrio Alto", 2, "Martes: tiendas y minimarkets zona sur y San Roque"),
    (0, 1, "Ruta 102 - Casco Central Miércoles", 3, "Miércoles: reposición media semana centro de Sucre"),
    (3, 1, "Ruta 401 - Lajastambo y Norte", 3, "Miércoles: distribuidoras e industrias zona norte"),
    (2, 1, "Ruta 302 - San Roque y Villa Armonía", 4, "Jueves: zona sur, Villa Armonía y hospitales"),
    (1, 1, "Ruta 203 - Campesino Jueves", 4, "Jueves: feria semanal Campesino y puestos principales"),
    (0, 1, "Ruta 103 - Centro Express Viernes", 5, "Viernes: cierre semanal de pedidos en centro"),
    (3, 1, "Ruta 402 - Norte y Circunvalación", 5, "Viernes: comercios en Av. Circunvalación y Lajastambo"),
    (0, 1, "Ruta 104 - Sábado Centro y Mercados", 6, "Sábado: reparto matinal casco central y Mercado Central"),
    (1, 1, "Ruta 204 - Sábado Campesino Mayoristas", 6, "Sábado: abastecimiento fin de semana Mercado Campesino"),
    (2, 1, "Ruta 303 - Sábado San Roque y Hospital", 6, "Sábado: refuerzo zona sur, San Roque y Villa Armonía"),
    (3, 1, "Ruta 403 - Sábado Norte y Terminal", 6, "Sábado: comercios Av. Circunvalación y Lajastambo"),
    (0, 1, "Ruta 105 - Domingo Centro y Mercados", 7, "Domingo: supermercados, farmacias de turno y Mercado Central"),
    (1, 1, "Ruta 205 - Domingo Campesino Mayoristas", 7, "Domingo: feria dominical Mercado Campesino y abarrotes"),
    (2, 1, "Ruta 304 - Domingo San Roque y Sur", 7, "Domingo: tiendas vecinales San Roque, Barrio Alto y Hospital"),
    (3, 1, "Ruta 404 - Domingo Lajastambo y Norte", 7, "Domingo: reposición dominical zona norte y periferia"),
    # Potosí (10 rutas: Lunes a Domingo)
    (4, 2, "Ruta 501 - Centro Histórico Potosí", 1, "Lunes: comercios calle Bolívar y Plaza 10 de Noviembre"),
    (5, 2, "Ruta 502 - Mercado Uyuni Mayoristas", 2, "Martes: mayoristas Mercado Uyuni y Av. Cívica"),
    (6, 2, "Ruta 503 - Ciudad Satélite y Plan 40", 3, "Miércoles: barrios Satélite, Plan 40 y El Tejar"),
    (4, 2, "Ruta 504 - Potosí Centro Jueves", 4, "Jueves: reposición centro y ferreterías/tiendas"),
    (5, 2, "Ruta 505 - Feria Popular Viernes", 5, "Viernes: abastecimiento previo al fin de semana"),
    (4, 2, "Ruta 506 - Sábado Centro y Uyuni Potosí", 6, "Sábado: ruta combinada central y Mercado Uyuni"),
    (6, 2, "Ruta 507 - Sábado Plan 40 y El Tejar", 6, "Sábado: barrios altos, Satélite y zona universitaria"),
    (4, 2, "Ruta 508 - Domingo Centro Histórico Potosí", 7, "Domingo: comercios abiertos centro y Mercado Central"),
    (5, 2, "Ruta 509 - Domingo Mercado Uyuni y Feria", 7, "Domingo: feria dominical Mercado Uyuni y San Cristóbal"),
    (6, 2, "Ruta 510 - Domingo Satélite y Plan 40", 7, "Domingo: reposición dominical Plan 40 y El Tejar"),
    # Tarija (10 rutas: Lunes a Domingo)
    (7, 3, "Ruta 601 - Tarija Centro Histórico", 1, "Lunes: supermercados y farmacias centro de Tarija"),
    (8, 3, "Ruta 602 - Mercado Campesino Tarija", 2, "Martes: mayoristas y abarrotes Mercado Campesino"),
    (9, 3, "Ruta 603 - Senac y Juan XXIII", 3, "Miércoles: tiendas y minimarkets zona oeste"),
    (7, 3, "Ruta 604 - Centro y El Molino Jueves", 4, "Jueves: reposición centro y El Molino"),
    (8, 3, "Ruta 605 - Campesino Tarija Viernes", 5, "Viernes: carga mayorista previa al sábado"),
    (7, 3, "Ruta 606 - Sábado Tarija Mercados", 6, "Sábado: ruta sabatina Mercado Central y Campesino"),
    (9, 3, "Ruta 607 - Sábado Senac y Las Américas", 6, "Sábado: comercios oeste, Senac y Av. La Paz"),
    (7, 3, "Ruta 608 - Domingo Centro Tarija", 7, "Domingo: supermercados y tiendas centro de Tarija"),
    (8, 3, "Ruta 609 - Domingo Campesino Tarija", 7, "Domingo: feria dominical Mercado Campesino Tarija"),
    (9, 3, "Ruta 610 - Domingo Senac y Juan XXIII", 7, "Domingo: reparto dominical Senac y Barrio Juan XXIII"),
]


CATALOGO_ITEMS_PARADA = [
    (11, "ECN-P20", "Económico Plancha (20 un.)"),
    (10, "MRO-P12", "Mega Rollo Plancha (12 un.)"),
    (5, "ECO-J06", "EcoPack Jaba (6 un.)"),
    (6, "ECO-J12", "EcoPack Jaba (12 un.)"),
    (4, "ECO-J04", "EcoPack Jaba (4 un.)"),
    (2, "LUX-J12", "Luxury Jaba (12 un.)"),
    (1, "LUX-J06", "Luxury Jaba (6 un.)"),
    (3, "LUX-J24", "Luxury Jaba (24 un.)"),
    (7, "SRV-J50", "Servilleta Jaba (50 un.)"),
    (8, "SRV-J200", "Servilleta Jaba (200 un.)"),
    (12, "TOA-J06", "Toalla de Papel Jaba (6 un.)"),
]


def _generar_items_programados_variados(dia: int, orden: int, ruta_id: int, sid: int, precios_map: dict) -> list[dict]:
    """Genera 2 o 3 productos distintos por parada y día de semana con precio vigente y subtotal."""
    base_idx = (dia * 3 + orden * 2 + ruta_id) % len(CATALOGO_ITEMS_PARADA)
    cantidad_skus = 3 if (dia + orden) % 2 == 0 else 2
    items = []
    usados = set()
    for k in range(cantidad_skus):
        pos = (base_idx + k * 3) % len(CATALOGO_ITEMS_PARADA)
        pid, cod, nom = CATALOGO_ITEMS_PARADA[pos]
        if pid in usados:
            continue
        usados.add(pid)
        cant = 6 + ((dia * 2 + orden * 3 + k * 4) % 15)
        p_unit = float(precios_map.get((sid, pid), precios_map.get((1, pid), 25.0)))
        items.append({
            "IdPresentacion": pid,
            "Codigo": cod,
            "Nombre": nom,
            "Cantidad": cant,
            "PrecioUnitario": round(p_unit, 2),
            "Subtotal": round(cant * p_unit, 2),
        })
    return items


def _poligono_desde_centro(lat: float, lng: float, radio_m: int = 1500) -> str:
    d_lat = radio_m / 111320.0
    d_lng = radio_m / (111320.0 * 0.94)
    min_lng, max_lng = round(lng - d_lng, 6), round(lng + d_lng, 6)
    min_lat, max_lat = round(lat - d_lat, 6), round(lat + d_lat, 6)
    return json.dumps({
        "type": "Polygon",
        "coordinates": [[[min_lng, max_lat], [max_lng, max_lat], [max_lng, min_lat], [min_lng, min_lat], [min_lng, max_lat]]],
    })


def seed_todo_realista() -> dict:
    rng = random.Random(20261212)
    base_res = ejecutar_seed_base()
    db, admin_eng = _abrir_sesion_admin()
    try:
        limpiados = limpiar_datos_modulos(db)
        db.commit()

        # ------------------------------------------------------------------
        # 1. Leer usuarios existentes del sistema (SIN MODIFICARLOS)
        # ------------------------------------------------------------------
        usuarios = db.execute(text("""
            SELECT "IdUsuario",
                   TRIM(CONCAT("PrimerNombre", ' ', "ApellidoPaterno")) AS nombre,
                   "Ci", "IdRol", COALESCE("IdSucursal", 1) AS id_sucursal,
                   "IdEstadoUsuario"
            FROM public."Usuario"
            WHERE "IdEstadoUsuario" = 1
            ORDER BY "IdUsuario"
        """)).mappings().all()

        if not usuarios:
            raise RuntimeError("No hay usuarios activos en public.\"Usuario\".")

        por_id = {u["IdUsuario"]: dict(u) for u in usuarios}
        gerentes = [u for u in usuarios if u["IdRol"] == 3]
        contadores = [u for u in usuarios if u["IdRol"] == 4]
        supervisores = [u for u in usuarios if u["IdRol"] == 5]
        choferes_all = [u for u in usuarios if u["IdRol"] == 6]
        operadores = [u for u in usuarios if u["IdRol"] in (1, 2)]

        id_gerente = gerentes[0]["IdUsuario"] if gerentes else usuarios[0]["IdUsuario"]
        nombre_gerente = por_id[id_gerente]["nombre"]

        contadores_suc = {
            1: next((u["IdUsuario"] for u in contadores if u["id_sucursal"] == 1 and "TEST" not in u["nombre"]), contadores[0]["IdUsuario"] if contadores else id_gerente),
            2: next((u["IdUsuario"] for u in contadores if u["id_sucursal"] == 2 and "TEST" not in u["nombre"]), contadores[0]["IdUsuario"] if contadores else id_gerente),
            3: next((u["IdUsuario"] for u in contadores if u["id_sucursal"] == 3), contadores[0]["IdUsuario"] if contadores else id_gerente),
        }
        supervisores_suc = {
            1: next((u["IdUsuario"] for u in supervisores if u["id_sucursal"] == 1 and "TEST" not in u["nombre"]), supervisores[0]["IdUsuario"] if supervisores else id_gerente),
            2: next((u["IdUsuario"] for u in supervisores if u["id_sucursal"] == 2 and "TEST" not in u["nombre"]), supervisores[0]["IdUsuario"] if supervisores else id_gerente),
            3: next((u["IdUsuario"] for u in supervisores if u["id_sucursal"] == 3), supervisores[0]["IdUsuario"] if supervisores else id_gerente),
        }

        choferes_sucre = [u for u in choferes_all if u["id_sucursal"] == 1 and "TEST" not in u["nombre"]] or choferes_all[:2]
        choferes_potosi = [u for u in choferes_all if u["id_sucursal"] == 2 and "TEST" not in u["nombre"]] or choferes_all[:1]

        # Asegurar DatosLaboralesEmpleado para empleados sin registro (sin tocar Usuario)
        existentes_dle = set(
            db.execute(text('SELECT "IdUsuario" FROM public."DatosLaboralesEmpleado"')).scalars().all()
        )
        for u in usuarios:
            if u["IdUsuario"] not in existentes_dle:
                sueldo = {3: 8500, 4: 5800, 5: 4500, 6: 3200, 2: 4100, 1: 3000}.get(u["IdRol"], 3000)
                cargo = {
                    3: "Gerente General",
                    4: "Contador General",
                    5: "Supervisor Comercial y Operaciones",
                    6: "Agente de Reparto",
                    2: "Líder de Producción",
                    1: "Operador de Planta",
                }.get(u["IdRol"], "Personal")
                area = "Distribución" if u["IdRol"] == 6 else ("Administración" if u["IdRol"] in (3, 4) else "Rebobinado")
                db.execute(text("""
                    INSERT INTO public."DatosLaboralesEmpleado"
                        ("IdUsuario", "SueldoBasico", "FechaIngreso", "PorcentajeComisionDefault",
                         "Cargo", "Activo", "Area", "IdSucursal", "EsAsegurado")
                    VALUES (:uid, :sueldo, :fing, :com, :cargo, TRUE, :area, :sid, :aseg)
                """), {
                    "uid": u["IdUsuario"],
                    "sueldo": sueldo,
                    "fing": HOY_BO - timedelta(days=rng.randint(180, 900)),
                    "com": 2.0 if u["IdRol"] == 6 else 0.0,
                    "cargo": cargo,
                    "area": area,
                    "sid": u["id_sucursal"],
                    "aseg": u["IdRol"] in (1, 2, 3, 4),
                })

        # ------------------------------------------------------------------
        # 2. Catálogo real de presentaciones y Precios (Vigentes + Historial)
        # ------------------------------------------------------------------
        presentaciones = db.execute(text("""
            SELECT pp."IdPresentacion", pp."CodigoPresentacion", pr."NombreProducto", pp."TipoContenedor"
            FROM public."PresentacionProducto" pp
            JOIN public."Producto" pr ON pp."IdProducto" = pr."IdProducto"
            WHERE pp."Activo" = TRUE
            ORDER BY pp."IdPresentacion"
        """)).mappings().all()

        # Tarifas realistas base (BOB) por CódigoPresentacion
        TARIFAS_BASE = {
            "LUX-J06": (86.0, 90.0, 84.0, 10),
            "LUX-J12": (88.0, 92.0, 85.0, 10),
            "LUX-J24": (89.0, 94.0, 87.0, 8),
            "ECO-J04": (43.0, 46.0, 42.0, 12),
            "ECO-J06": (64.0, 68.0, 62.0, 10),
            "ECO-J12": (65.0, 69.0, 63.0, 10),
            "SRV-J50": (38.0, 42.0, 37.0, 15),
            "SRV-J200": (54.0, 58.0, 52.0, 10),
            "SRV-J500": (72.0, 78.0, 70.0, 8),
            "MRO-P12": (23.0, 25.0, 22.0, 20),
            "ECN-P20": (22.0, 25.0, 21.0, 20),
            "TOA-J06": (68.0, 74.0, 66.0, 8),
            "MER-P01": (2.5, 3.0, None, None),
            "MER-S01": (3.0, 3.5, None, None),
            "MER-T01": (1.5, 2.0, None, None),
        }

        precios_vigentes = {}  # (id_suc, id_pres) -> (precio_salida, precio_venta)
        for sid, recargo in [(1, 0.0), (2, 2.0), (3, 3.0)]:
            editor_id = contadores_suc[sid]
            editor_nom = por_id[editor_id]["nombre"]
            for pres in presentaciones:
                pid = pres["IdPresentacion"]
                cod = pres["CodigoPresentacion"]
                p_sal_base, p_ven_base, p_may, c_min = TARIFAS_BASE.get(cod, (30.0, 34.0, 29.0, 10))
                is_merma = cod.startswith("MER-")
                delta = 0.0 if is_merma else recargo
                p_sal = round(p_sal_base + delta, 2)
                p_ven = round(p_ven_base + delta, 2)
                p_may_s = round(p_may + delta, 2) if p_may else None

                # Precio histórico anterior (Activo = FALSE) para mostrar historial real con Editado por
                db.execute(text("""
                    INSERT INTO public."PrecioProducto"
                        ("IdPresentacion", "PrecioUnitario", "PrecioMayorista", "CantidadMinimaMayorista",
                         "VigenteDesde", "VigenteHasta", "Activo", "IdSucursal", "FechaVigenciaDesde",
                         precio_salida, precio_venta, editado_por_id, editado_por_nombre)
                    VALUES (:pid, :pv_ant, :pm_ant, :cm, :v_desde, :v_hasta, FALSE, :sid, :f_desde,
                            :ps_ant, :pv_ant, :eid, :enom)
                """), {
                    "pid": pid,
                    "pv_ant": round(max(1.0, p_ven - (0.5 if is_merma else 2.0)), 2),
                    "pm_ant": round(p_may_s - 2.0, 2) if p_may_s else None,
                    "cm": c_min,
                    "v_desde": HOY_BO - timedelta(days=90),
                    "v_hasta": HOY_BO - timedelta(days=15),
                    "sid": sid,
                    "f_desde": AHORA_BO - timedelta(days=90),
                    "ps_ant": round(max(1.0, p_sal - (0.5 if is_merma else 2.0)), 2),
                    "eid": id_gerente,
                    "enom": nombre_gerente,
                })

                # Precio vigente actual (Activo = TRUE)
                db.execute(text("""
                    INSERT INTO public."PrecioProducto"
                        ("IdPresentacion", "PrecioUnitario", "PrecioMayorista", "CantidadMinimaMayorista",
                         "VigenteDesde", "Activo", "IdSucursal", "FechaVigenciaDesde",
                         precio_salida, precio_venta, editado_por_id, editado_por_nombre)
                    VALUES (:pid, :pv, :pm, :cm, :v_desde, TRUE, :sid, :f_desde,
                            :ps, :pv, :eid, :enom)
                """), {
                    "pid": pid,
                    "pv": p_ven,
                    "pm": p_may_s,
                    "cm": c_min,
                    "v_desde": HOY_BO - timedelta(days=14),
                    "sid": sid,
                    "f_desde": AHORA_BO - timedelta(days=14),
                    "ps": p_sal,
                    "eid": editor_id,
                    "enom": editor_nom,
                })
                precios_vigentes[(sid, pid)] = (p_sal, p_ven)

        # ------------------------------------------------------------------
        # 3. Stock Comercial en Almacén (inventario_sucursal) para 3 sedes
        # ------------------------------------------------------------------
        for sid, factor in [(1, 1.0), (2, 0.55), (3, 0.45)]:
            for pres in presentaciones:
                pid = pres["IdPresentacion"]
                cod = pres["CodigoPresentacion"]
                base_qty = 45 if cod.startswith("MER-") else (420 if cod in ("ECN-P20", "MRO-P12", "ECO-J06", "LUX-J12") else 240)
                disp = int(round(base_qty * factor))
                res = 12 if (sid in (1, 2) and not cod.startswith("MER-")) else 0
                db.execute(text("""
                    INSERT INTO public.inventario_sucursal (sucursal_id, presentacion_id, cantidad_disponible, cantidad_reservada, updated_at)
                    VALUES (:sid, :pid, :disp, :res, NOW())
                    ON CONFLICT (sucursal_id, presentacion_id) DO UPDATE SET
                        cantidad_disponible = EXCLUDED.cantidad_disponible,
                        cantidad_reservada = EXCLUDED.cantidad_reservada,
                        updated_at = NOW()
                """), {"sid": sid, "pid": pid, "disp": disp, "res": res})

        # ------------------------------------------------------------------
        # 4. Zonas Geográficas con polígonos en Sucre, Potosí y Tarija
        # ------------------------------------------------------------------
        ZONAS_DEF = ZONAS_DEF_CATALOGO

        zonas_ids = []  # lista de dicts con metadata e id real
        for sid, nombre, ciudad, desc, lat, lng, rad in ZONAS_DEF:
            zid = db.execute(text("""
                INSERT INTO public."ZonaDistribucion"
                    ("NombreZona", "Ciudad", "Descripcion", "Activa", "IdSucursal", centro_lat, centro_lng, radio_metros, poligono_geojson)
                VALUES (:nom, :ciu, :desc, TRUE, :sid, :lat, :lng, :rad, CAST(:poly AS jsonb))
                RETURNING "IdZonaDistribucion"
            """), {
                "nom": nombre, "ciu": ciudad, "desc": desc, "sid": sid,
                "lat": lat, "lng": lng, "rad": rad, "poly": _poligono_desde_centro(lat, lng, rad),
            }).scalar()
            zonas_ids.append({
                "id": zid, "sid": sid, "nombre": nombre, "ciudad": ciudad,
                "lat": lat, "lng": lng, "rad": rad,
            })

        # ------------------------------------------------------------------
        # 5. Rutas de Distribución (Múltiples rutas por día, Lunes..Domingo)
        # ------------------------------------------------------------------
        # z_idx apunta a ZONAS_DEF_CATALOGO (0..9)
        RUTAS_DEF = RUTAS_DEF_CATALOGO

        rutas_list = []
        for idx, (z_idx, sid, nom, dia, desc) in enumerate(RUTAS_DEF):
            z = zonas_ids[z_idx]
            pool_ch = choferes_sucre if sid == 1 else (choferes_potosi if sid == 2 else choferes_sucre)
            ch_def = pool_ch[idx % len(pool_ch)]["IdUsuario"] if pool_ch else None
            rid = db.execute(text("""
                INSERT INTO public."RutaDistribucion"
                    ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion",
                     "Activa", "IdSucursal", es_asignacion_automatica, id_chofer_por_defecto)
                VALUES (:zid, :nom, :dia, :dia, :desc, TRUE, :sid, :auto, :ch)
                RETURNING "IdRutaDistribucion"
            """), {
                "zid": z["id"], "nom": nom, "dia": dia, "desc": desc, "sid": sid,
                "auto": dia in (HOY_BO.isoweekday(), 1, 6, 7), "ch": ch_def,
            }).scalar()
            rutas_list.append({
                "id": rid, "zid": z["id"], "sid": sid, "nombre": nom, "dia": dia, "chofer_def": ch_def,
            })

        # ------------------------------------------------------------------
        # 6. Clientes y Puntos de Venta (42 clientes reales + 4 pendientes)
        # ------------------------------------------------------------------
        CLIENTES_DEF = [
            # Sucre (22 clientes: z_idx 0..3)
            (1, 0, "Supermercado SAS S.R.L.", "Supermercado SAS Central", "1029384015", "6451201", "Calle España #142", "APROBADO"),
            (1, 0, "Supermercados Pompeya S.R.L.", "Supermercado Pompeya", "1028475011", "6452310", "Calle Calvo #215", "APROBADO"),
            (1, 0, "Farmacia San Agustín Ltda.", "Farmacia San Agustín Central", "1015489019", "6458890", "Calle Estudiantes #78", "APROBADO"),
            (1, 0, "Mercamax Comercial S.R.L.", "Mercamax Plaza 25", "1033901014", "6461100", "Av. Hernando Siles #610", "APROBADO"),
            (1, 0, "Elena Quispe Vargas", "Abarrotes Doña Elena", "5678912", "72891011", "Calle Arenales #320", "APROBADO"),
            (1, 0, "Jorge Luís Cabrera", "Minimarket El Solar", "4123980", "71124580", "Av. Jaime Mendoza #850", "APROBADO"),
            (1, 1, "Distribuidora Chuquisaca S.R.L.", "Distribuidora El Chuqui", "1045672018", "6449080", "Av. Germán Mendoza #1180", "APROBADO"),
            (1, 1, "Rosaura Mamani Flores", "Puesto 42 Mercado Campesino", "5120987", "72840120", "Mercado Campesino Pasillo B #42", "APROBADO"),
            (1, 1, "Fidel Choquehuanca", "Mayorista Norte Campesino", "3980124", "71190344", "Calle Guillermo Loayza #490", "APROBADO"),
            (1, 1, "Comercial La Loma Ltda.", "Comercial La Loma", "1088761012", "6432110", "Av. Marcelo Quiroga #340", "APROBADO"),
            (1, 1, "Silvia Mendoza Torrez", "Abarrotes La Preferida", "6641230", "73411220", "Calle J. Prudencio Bustillos #212", "APROBADO"),
            (1, 2, "Mario Alarcón Padilla", "Tienda San Roque Centro", "4871239", "72811900", "Calle Loa #780", "APROBADO"),
            (1, 2, "Clínica Santa Bárbara S.A.", "Almacén Santa Bárbara", "1011223017", "6453000", "Av. San Roque #105", "APROBADO"),
            (1, 2, "Claudia Llanos Pérez", "Minimarket Villa Armonía", "7123409", "71155432", "Av. Destacamento 111 #410", "APROBADO"),
            (1, 2, "Hector Salinas Ríos", "Bodega Barrio Alto", "5561290", "72877654", "Calle Abaroa #540", "APROBADO"),
            (1, 3, "Industrias Alimenticias Fancesa", "Comedor Industrial Lajastambo", "1004521011", "6441120", "Carretera Lajastambo Km 3", "APROBADO"),
            (1, 3, "Nilda Arancibia", "Autoservicio Norte Sucre", "6120934", "73488901", "Av. Juana Azurduy #920", "APROBADO"),
            (1, 3, "Comercial Yurac S.R.L.", "Depósito Yurac", "1067812016", "6465521", "Zona Lajastambo Mz C #14", "APROBADO"),
            (1, 0, "Valeria Peñaranda", "Café & Papelería Central", "7412980", "71188321", "Calle Nicolás Ortiz #64", "PENDIENTE"),
            (1, 1, "Armando Gutiérrez", "Tienda El Progreso Campesino", "5980112", "72833219", "Calle Emilio Hochmann #185", "PENDIENTE"),
            (1, 2, "Roxana Téllez", "Kiosco Hospital Universitario", "6321890", "73455612", "Calle Pastor Sainz #90", "APROBADO"),
            (1, 3, "Óscar Poveda", "Comercial Nuevo Horizonte", "5190876", "71166700", "Av. Circunvalación Norte #450", "APROBADO"),
            # Potosí (12 clientes: z_idx 4..6)
            (2, 4, "Hipermercado El Minero S.R.L.", "Supermercado El Minero", "2029384011", "6224510", "Calle Bolívar #410", "APROBADO"),
            (2, 4, "Farmacia Imperial Potosí", "Farmacia Imperial Central", "2019283015", "6227890", "Calle Hoyos #115", "APROBADO"),
            (2, 4, "Lucía Condori Mamani", "Abarrotes Plaza 10", "6543210", "71822310", "Pasaje Peatonal Boulevar #28", "APROBADO"),
            (2, 5, "Comercial Villa Imperial Ltda.", "Mayorista Mercado Uyuni", "2044556019", "6241120", "Av. Cívica #810", "APROBADO"),
            (2, 5, "Teodoro Quispe Choque", "Puesto 18 Feria Popular", "5512349", "72419820", "Mercado Uyuni Sector Sur #18", "APROBADO"),
            (2, 5, "Gladys Nina Copa", "Distribuidora San Cristóbal", "6634120", "71855400", "Calle Millares #650", "APROBADO"),
            (2, 6, "Supermercado Plan 40 S.R.L.", "Autoservicio Plan 40", "2077889013", "6234400", "Av. Universitaria #310", "APROBADO"),
            (2, 6, "Raúl Villegas Apaza", "Minimarket Satélite", "5098761", "72466710", "Ciudad Satélite Bloque 4 #12", "APROBADO"),
            (2, 6, "Martina Flores", "Tienda El Tejar", "6109823", "71833290", "Av. Las Banderas #204", "APROBADO"),
            (2, 4, "Dario Paredes", "Bodega La Plata", "5889012", "72490812", "Calle Sucre #312 Potosí", "PENDIENTE"),
            (2, 5, "Nora Choque", "Comercial San Pedro Potosí", "6781234", "71877123", "Calle San Pedro #144", "APROBADO"),
            (2, 6, "Renán Calizaya", "Abarrotes Cervecería", "5341908", "72455120", "Av. Serrudo #520", "APROBADO"),
            # Tarija (8 clientes: z_idx 7..9)
            (3, 7, "Supermercado Guadalquivir S.R.L.", "Supermercado Guadalquivir", "3011223014", "6641200", "Calle General Trigo #320", "APROBADO"),
            (3, 7, "Comercial Chapaco Ltda.", "Comercial El Chapaco", "3022334018", "6645510", "Calle Sucre #415 Tarija", "APROBADO"),
            (3, 7, "Carmen Romero Vaca", "Abarrotes Mercado Central", "5812390", "71890123", "Calle Domingo Paz #290", "APROBADO"),
            (3, 8, "Distribuidora Las Américas S.R.L.", "Mayorista Campesino Tarija", "3044556012", "6632210", "Av. La Paz #1140", "APROBADO"),
            (3, 8, "Fabián Mendoza Cruz", "Puesto 9 Campesino Tarija", "5109821", "72911234", "Mercado Campesino Ala Norte #9", "APROBADO"),
            (3, 9, "Minimarket Senac S.R.L.", "Minimarket Senac", "3077881016", "6651190", "Barrio Senac Av. Principal #80", "APROBADO"),
            (3, 9, "Paola Zamora", "Tienda Juan XXIII", "7098123", "72944560", "Barrio Juan XXIII Calle 4 #55", "APROBADO"),
            (3, 8, "Víctor Aramayo", "Abarrotes El Molino Tarija", "5432109", "72977812", "Av. Víctor Paz #680", "PENDIENTE"),
        ]

        clientes_info = []  # lista de dicts completos
        for i, (sid, z_idx, rsocial, ncom, nit, tel, dir_txt, est_aprob) in enumerate(CLIENTES_DEF):
            z = zonas_ids[z_idx]
            # Coordenadas variadas dentro del área de la zona
            lat = round(z["lat"] + rng.uniform(-0.0045, 0.0045), 6)
            lng = round(z["lng"] + rng.uniform(-0.0045, 0.0045), 6)
            # Rutas sugeridas de esa misma zona
            rutas_zona = [{"id": r["id"], "nombre": r["nombre"], "dia_semana": r["dia"]} for r in rutas_list if r["zid"] == z["id"]]
            id_ruta_sug = rutas_zona[0]["id"] if rutas_zona else None
            usr_reg = supervisores_suc[sid]

            cid = db.execute(text("""
                INSERT INTO public."Cliente"
                    ("IdEstadoCliente", "RazonSocial", "NombreComercial", "NitCi", "Telefono",
                     "Direccion", "Latitud", "Longitud", "LimiteCreditoBs", "DiasCredito",
                     "BloqueadoPorMora", "IdUsuarioRegistro", "Observacion", "CiudadDestino",
                     "IdSucursal", "NombrePropietario", modalidad_registro, id_ruta_sugerida,
                     frecuencia_visita, estado_aprobacion_web, id_zona_detectada, rutas_sugeridas_json)
                VALUES (1, :rs, :nc, :nit, :tel, :dir, :lat, :lng, 0, 0, FALSE, :ureg, :obs, :ciu,
                        :sid, :prop, :mod, :rsug, 'SEMANAL', :eaprob, :zdet, CAST(:rsugs AS jsonb))
                RETURNING "IdCliente"
            """), {
                "rs": rsocial, "nc": ncom, "nit": nit, "tel": tel, "dir": dir_txt,
                "lat": lat, "lng": lng, "ureg": usr_reg,
                "obs": "Entrega en horario comercial (08:30 - 18:00)" if est_aprob == "APROBADO" else "Registrado en ruta por chofer — requiere aprobación y asignación web",
                "ciu": z["ciudad"], "sid": sid, "prop": rsocial.split()[0] + " (Gerencia)",
                "mod": "SOLO_REGISTRO" if est_aprob == "PENDIENTE" else "PROGRAMAR_ENTREGA",
                "rsug": id_ruta_sug, "eaprob": est_aprob, "zdet": z["id"],
                "rsugs": json.dumps(rutas_zona),
            }).scalar()

            pvid = db.execute(text("""
                INSERT INTO public."PuntoVenta"
                    ("IdCliente", "NombrePuntoVenta", "Direccion", "Latitud", "Longitud", "Referencia", "Activo")
                VALUES (:cid, :npv, :dir, :lat, :lng, :ref, TRUE)
                RETURNING "IdPuntoVenta"
            """), {
                "cid": cid, "npv": ncom, "dir": dir_txt, "lat": lat, "lng": lng,
                "ref": f"Área {z['nombre']}",
            }).scalar()

            clientes_info.append({
                "id": cid, "pvid": pvid, "sid": sid, "zid": z["id"], "ciudad": z["ciudad"],
                "nombre": ncom, "rsocial": rsocial, "lat": lat, "lng": lng, "aprobado": est_aprob == "APROBADO",
            })

        # Poblar paradas de cada ruta (4 a 6 puntos aprobados por ruta)
        clientes_por_zona = {}
        for c in clientes_info:
            if c["aprobado"]:
                clientes_por_zona.setdefault(c["zid"], []).append(c)

        rutas_paradas = {}  # id_ruta -> [cliente_info, ...]
        for r in rutas_list:
            candidatos = list(clientes_por_zona.get(r["zid"], []))
            if len(candidatos) < 4:
                extras = [c for c in clientes_info if c["sid"] == r["sid"] and c["aprobado"] and c not in candidatos]
                candidatos.extend(extras[:4 - len(candidatos)])
            seleccion = candidatos[:min(5, len(candidatos))]
            rutas_paradas[r["id"]] = seleccion
            frec = ["DIARIO", "CADA_2_DIAS", "SEMANAL"][r["dia"] % 3]
            precios_venta_map = {k: v[1] for k, v in precios_vigentes.items()}
            for orden, cli in enumerate(seleccion, start=1):
                items_prog = json.dumps(
                    _generar_items_programados_variados(r["dia"], orden, r["id"], r["sid"], precios_venta_map),
                    ensure_ascii=False,
                )
                db.execute(text("""
                    INSERT INTO public."RutaPuntoVenta"
                        ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita", frecuencia_visita, dias_visita, items_programados_json)
                    VALUES (:rid, :pvid, :ord, :frec, :dv, CAST(:items AS jsonb))
                """), {
                    "rid": r["id"], "pvid": cli["pvid"], "ord": orden, "frec": frec,
                    "dv": str(r["dia"]), "items": items_prog,
                })

        # ------------------------------------------------------------------
        # 7. Comprobantes de respaldo (ComprobanteArchivo)
        # ------------------------------------------------------------------
        comprobantes_ids = []
        for idx in range(1, 16):
            comp_id = db.execute(text("""
                INSERT INTO public."ComprobanteArchivo"
                    ("EntidadOrigen", "IdRegistroOrigen", "UrlArchivo", "NombreOriginal", "Formato",
                     "TamanoBytes", "StorageProvider", "StoragePath", "ArchivoEliminado")
                VALUES (:ent, :reg, :url, :nom, 'jpg', 142500, 'SUPABASE', :spath, FALSE)
                RETURNING "IdComprobante"
            """), {
                "ent": "PAGO_QR" if idx <= 10 else "CAJA_CHICA",
                "reg": idx,
                "url": f"/api/cxc/comprobantes/{idx}/imagen",
                "nom": f"comprobante_operacion_{idx:03d}.jpg",
                "spath": f"sucursal/1/comprobantes/demo_respaldo_{idx:03d}.jpg",
            }).scalar()
            comprobantes_ids.append(comp_id)

        # ------------------------------------------------------------------
        # 8. Cajas (AperturaCierreCaja: 3 abiertas hoy + 9 cierres históricos)
        # ------------------------------------------------------------------
        cajas_abiertas = {}
        for sid, s_ini in [(1, 8500.0), (2, 4200.0), (3, 3100.0)]:
            # 3 cierres históricos de días previos
            for d_ago in (14, 7, 2):
                f_ap = AHORA_BO - timedelta(days=d_ago, hours=6)
                f_ci = f_ap + timedelta(hours=10)
                db.execute(text("""
                    INSERT INTO public."AperturaCierreCaja"
                        ("IdCaja", "IdUsuarioApertura", "IdUsuarioCierre", "IdUsuarioAutorizaCierre",
                         "IdEstadoAperturaCaja", "FechaApertura", "SaldoInicial", "FechaCierre",
                         "SaldoTeorico", "SaldoReal", "Diferencia", "Observacion", "NumeroArqueo", "HoraInicio", "HoraTermino")
                    VALUES (:cid, :uap, :uap, :uaut, 2, :fap, :sini, :fci, :steo, :sreal, 0,
                            'Cierre diario regular cuadrado sin diferencias', :narq, '08:00:00', '18:00:00')
                """), {
                    "cid": sid, "uap": contadores_suc[sid], "uaut": id_gerente,
                    "fap": f_ap, "sini": s_ini, "fci": f_ci,
                    "steo": s_ini + 2450.0, "sreal": s_ini + 2450.0,
                    "narq": f"ARQ-S{sid}-{HOY_BO.strftime('%Y%m')}-{d_ago:02d}",
                })

            # Caja abierta hoy
            ap_id = db.execute(text("""
                INSERT INTO public."AperturaCierreCaja"
                    ("IdCaja", "IdUsuarioApertura", "IdEstadoAperturaCaja", "FechaApertura",
                     "SaldoInicial", "SaldoTeorico", "Observacion", "NumeroArqueo", "HoraInicio")
                VALUES (:cid, :uap, 1, :fap, :sini, :sini, 'Turno operativo abierto', :narq, '08:00:00')
                RETURNING "IdAperturaCierreCaja"
            """), {
                "cid": sid, "uap": contadores_suc[sid],
                "fap": datetime.combine(HOY_BO, time(8, 0), tzinfo=TZ_BOLIVIA),
                "sini": s_ini, "narq": f"ARQ-S{sid}-HOY",
            }).scalar()
            cajas_abiertas[sid] = ap_id

        # Helper para registrar MovimientoCaja con trazabilidad completa
        def insertar_mov_caja(sid, tipo, cat_id, monto, metodo, desc, fecha_dt, *,
                              origen_mod=None, origen_id=None, id_cli=None, id_chof=None,
                              aprob_id=None, aprob_nom=None, id_comp=None, id_banco=None,
                              ref=None, sol=None, detalle=None):
            return db.execute(text("""
                INSERT INTO public."MovimientoCaja"
                    ("IdAperturaCierreCaja", "IdCategoriaMovimientoCaja", "IdUsuario", "Monto",
                     "MetodoPago", "NumeroReferencia", "FechaMovimiento", "Descripcion", "Anulado",
                     "Solicitante", "IdCuentaBancaria", "IdSucursal", es_corporativo,
                     origen_modulo, origen_id, id_cliente, id_chofer, aprobado_por_id,
                     aprobado_por_nombre, id_comprobante_archivo, detalle_json)
                VALUES (:ap, :cat, :uid, :mto, :met, :ref, :fm, :desc, FALSE,
                        :sol, :ib, :sid, FALSE, :omod, :oid, :icli, :ichof, :aid, :anom, :icomp, CAST(:det AS jsonb))
                RETURNING "IdMovimientoCaja"
            """), {
                "ap": cajas_abiertas[sid], "cat": cat_id, "uid": aprob_id or contadores_suc[sid],
                "mto": round(float(monto), 2), "met": metodo, "ref": ref, "fm": fecha_dt, "desc": desc,
                "sol": sol, "ib": id_banco, "sid": sid, "omod": origen_mod, "oid": origen_id,
                "icli": id_cli, "ichof": id_chof, "aid": aprob_id or contadores_suc[sid],
                "anom": aprob_nom or por_id[contadores_suc[sid]]["nombre"],
                "icomp": id_comp, "det": json.dumps(detalle or {}, ensure_ascii=False),
            }).scalar()

        # ------------------------------------------------------------------
        # 9. Despachos (Asignaciones hoy + históricas), Stock a Bordo, Tracking, Solicitudes y Reintegros
        # ------------------------------------------------------------------
        dia_hoy = HOY_BO.isoweekday()
        rutas_sucre_hoy = [r for r in rutas_list if r["sid"] == 1 and r["dia"] == dia_hoy] or [r for r in rutas_list if r["sid"] == 1][:2]
        rutas_potosi_hoy = [r for r in rutas_list if r["sid"] == 2 and r["dia"] == dia_hoy] or [r for r in rutas_list if r["sid"] == 2][:2]

        asignaciones_hoy = []  # (id_asig, ruta_dict, chofer_dict)
        # Sucre: 3 choferes activos hoy
        sucre_specs = [
            (rutas_sucre_hoy[0], choferes_sucre[0], "En Ruta", "EN_RUTA"),
            (rutas_sucre_hoy[1 % len(rutas_sucre_hoy)], choferes_sucre[1 % len(choferes_sucre)], "En Ruta", "EN_RUTA"),
            (rutas_sucre_hoy[2 % len(rutas_sucre_hoy)], choferes_sucre[2 % len(choferes_sucre)], "Pendiente", "PENDIENTE"),
        ]
        # Potosí: 2 choferes activos hoy
        potosi_specs = [
            (rutas_potosi_hoy[0], choferes_potosi[0], "En Ruta", "EN_RUTA"),
            (rutas_potosi_hoy[1 % len(rutas_potosi_hoy)], choferes_potosi[1 % len(choferes_potosi)], "Pendiente", "PENDIENTE"),
        ]

        placas_demo = ["4821-KLE", "3190-PTX", "5022-LBN", "2940-PTS", "4410-TJA"]
        for i, (r, ch, est, est_op) in enumerate(sucre_specs + potosi_specs):
            aid = db.execute(text("""
                INSERT INTO public."AsignacionRuta"
                    ("IdRutaDistribucion", "IdUsuarioRepartidor", "FechaAsignacion", "IdUsuarioAsigna",
                     "Estado", "KilometrajeInicial", "Observacion", estado_operativo)
                VALUES (:rid, :cid, :fec, :uasig, :est, :kmi, :obs, :eop)
                RETURNING "IdAsignacionRuta"
            """), {
                "rid": r["id"], "cid": ch["IdUsuario"], "fec": HOY_BO,
                "uasig": supervisores_suc[r["sid"]], "est": est,
                "kmi": 45100 + i * 120,
                "obs": f"Despacho programado ({placas_demo[i % len(placas_demo)]})",
                "eop": est_op,
            }).scalar()
            asignaciones_hoy.append((aid, r, ch))

            # Tracking GPS en calles reales
            paradas_r = rutas_paradas.get(r["id"], [])
            p0 = paradas_r[0] if paradas_r else {"lat": -19.0478 if r["sid"] == 1 else -19.5886, "lng": -65.2596 if r["sid"] == 1 else -65.7536, "nombre": "Plaza Central"}
            db.execute(text("""
                INSERT INTO public."TrackingChofer"
                    ("IdUsuarioRepartidor", "IdAsignacionRuta", "Latitud", "Longitud", "Velocidad",
                     "Bateria", "EstadoMovimiento", "DireccionAproximada", "ParadaActual", "TotalParadas",
                     "ParadasCompletadas", "MontoCobradoTotal", "UltimaActualizacion")
                VALUES (:cid, :aid, :lat, :lng, :vel, :bat, :emov, :dir, 1, :tp, :pc, 0, :uact)
                ON CONFLICT ("IdUsuarioRepartidor") DO UPDATE SET
                    "IdAsignacionRuta" = EXCLUDED."IdAsignacionRuta",
                    "Latitud" = EXCLUDED."Latitud",
                    "Longitud" = EXCLUDED."Longitud",
                    "Velocidad" = EXCLUDED."Velocidad",
                    "Bateria" = EXCLUDED."Bateria",
                    "EstadoMovimiento" = EXCLUDED."EstadoMovimiento",
                    "DireccionAproximada" = EXCLUDED."DireccionAproximada",
                    "TotalParadas" = EXCLUDED."TotalParadas",
                    "ParadasCompletadas" = EXCLUDED."ParadasCompletadas",
                    "UltimaActualizacion" = EXCLUDED."UltimaActualizacion"
            """), {
                "cid": ch["IdUsuario"], "aid": aid,
                "lat": round(float(p0["lat"]) + 0.0012, 6), "lng": round(float(p0["lng"]) - 0.0009, 6),
                "vel": 24.5 if est == "En Ruta" else 0.0, "bat": 82 - i * 4,
                "emov": "EN_MOVIMIENTO" if est == "En Ruta" else "DETENIDO",
                "dir": f"Cerca de {p0['nombre']}", "tp": len(paradas_r),
                "pc": 1 if est == "En Ruta" else 0,
                "uact": AHORA_BO - timedelta(minutes=3 + i * 2),
            })

            # Stock cargado a bordo del camión (inventario_chofer)
            skus_camion = [
                (11, 140, 35),  # Económico ECN-P20
                (10, 90, 22),   # Mega Rollo MRO-P12
                (5, 60, 18),    # EcoPack ECO-J06
                (2, 45, 12),    # Luxury LUX-J12
                (7, 30, 30 if i == 0 else 8),  # Servilleta SRV-J50 (agotado en chofer 0!)
                (13, 25, 4),    # Merma MER-P01
            ]
            for pid, carg, vend in skus_camion:
                p_sal = precios_vigentes[(r["sid"], pid)][1]
                db.execute(text("""
                    INSERT INTO public.inventario_chofer
                        (chofer_id, sucursal_id, presentacion_id, cantidad_cargada, cantidad_vendida,
                         cantidad_remanente, precio_vigente_carga, fecha_carga)
                    VALUES (:cid, :sid, :pid, :carg, :vend, :rem, :ps, :fc)
                    ON CONFLICT (chofer_id, sucursal_id, presentacion_id) DO UPDATE SET
                        cantidad_cargada = EXCLUDED.cantidad_cargada,
                        cantidad_vendida = EXCLUDED.cantidad_vendida,
                        cantidad_remanente = EXCLUDED.cantidad_remanente,
                        precio_vigente_carga = EXCLUDED.precio_vigente_carga,
                        fecha_carga = EXCLUDED.fecha_carga
                """), {
                    "cid": ch["IdUsuario"], "sid": r["sid"], "pid": pid,
                    "carg": carg, "vend": vend, "rem": max(0, carg - vend),
                    "ps": p_sal, "fc": AHORA_BO - timedelta(hours=3),
                })

        # Asignaciones históricas finalizadas (últimos 12 días)
        asignaciones_hist = []
        for d_ago in range(1, 11):
            f_hist = HOY_BO - timedelta(days=d_ago)
            r = rutas_list[d_ago % len(rutas_list)]
            sid = r["sid"] if r["sid"] in (1, 2) else 1
            ch = (choferes_sucre if sid == 1 else choferes_potosi)[d_ago % len(choferes_sucre if sid == 1 else choferes_potosi)]
            aid_h = db.execute(text("""
                INSERT INTO public."AsignacionRuta"
                    ("IdRutaDistribucion", "IdUsuarioRepartidor", "FechaAsignacion", "IdUsuarioAsigna",
                     "Estado", "KilometrajeInicial", "KilometrajeFinal", "Observacion", estado_operativo, cerrado_por_id)
                VALUES (:rid, :cid, :fec, :uasig, 'Finalizada', 44800, 44864, 'Jornada completada y liquidada', 'CERRADA', :ucier)
                RETURNING "IdAsignacionRuta"
            """), {
                "rid": r["id"], "cid": ch["IdUsuario"], "fec": f_hist,
                "uasig": supervisores_suc[sid], "ucier": contadores_suc[sid],
            }).scalar()
            asignaciones_hist.append((aid_h, r, ch, f_hist))

        # Solicitudes de carga (3 PENDIENTE + 5 APROBADA)
        for i, (aid, r, ch) in enumerate(asignaciones_hoy[:3]):
            sid_sol = db.execute(text("""
                INSERT INTO public.solicitud_carga_camion
                    (id_asignacion_ruta, id_chofer, estado, observacion_chofer, fecha_solicitud)
                VALUES (:aid, :cid, 'PENDIENTE', :obs, :fs)
                RETURNING id_solicitud
            """), {
                "aid": aid, "cid": ch["IdUsuario"],
                "obs": f"Reposición solicitada para {r['nombre']} — alta demanda de Económico y EcoPack",
                "fs": AHORA_BO - timedelta(minutes=25 + i * 10),
            }).scalar()
            for pid, cant in [(11, 60), (5, 30), (10, 25)]:
                db.execute(text("""
                    INSERT INTO public.detalle_solicitud_carga_camion
                        (id_solicitud, id_presentacion, stock_remanente, stock_adicional_solicitado, observacion)
                    VALUES (:sid, :pid, 15, :cant, 'Reposición para ruta')
                """), {"sid": sid_sol, "pid": pid, "cant": cant})

        for idx, (aid_h, r, ch, f_hist) in enumerate(asignaciones_hist[:5]):
            sid_sol = db.execute(text("""
                INSERT INTO public.solicitud_carga_camion
                    (id_asignacion_ruta, id_chofer, estado, observacion_chofer, observacion_admin,
                     id_admin_revision, fecha_solicitud, fecha_revision)
                VALUES (:aid, :cid, 'APROBADA', 'Carga matinal estándar', 'Despachado conforme desde almacén',
                        :adm, :fs, :fr)
                RETURNING id_solicitud
            """), {
                "aid": aid_h, "cid": ch["IdUsuario"], "adm": supervisores_suc[1],
                "fs": datetime.combine(f_hist, time(7, 45), tzinfo=TZ_BOLIVIA),
                "fr": datetime.combine(f_hist, time(8, 5), tzinfo=TZ_BOLIVIA),
            }).scalar()
            db.execute(text("""
                INSERT INTO public.detalle_solicitud_carga_camion
                    (id_solicitud, id_presentacion, stock_remanente, stock_adicional_solicitado, stock_adicional_aprobado)
                VALUES (:sid, 11, 20, 80, 80), (:sid, 10, 10, 40, 40)
            """), {"sid": sid_sol})

        # Reintegros de Stock en 2 pasos (PENDIENTE_DESPACHO, APROBADO_DESPACHO, APROBADO_CONTABILIDAD)
        reintegro_specs = [
            (asignaciones_hoy[0][0], asignaciones_hoy[0][2]["IdUsuario"], 1, "PENDIENTE_DESPACHO", False),
            (asignaciones_hoy[3][0], asignaciones_hoy[3][2]["IdUsuario"], 2, "PENDIENTE_DESPACHO", False),
            (asignaciones_hist[0][0], asignaciones_hist[0][2]["IdUsuario"], asignaciones_hist[0][1]["sid"], "APROBADO_DESPACHO", False),
            (asignaciones_hist[1][0], asignaciones_hist[1][2]["IdUsuario"], asignaciones_hist[1][1]["sid"], "APROBADO_DESPACHO", False),
            (asignaciones_hist[2][0], asignaciones_hist[2][2]["IdUsuario"], asignaciones_hist[2][1]["sid"], "APROBADO_CONTABILIDAD", False),
            (asignaciones_hist[3][0], asignaciones_hist[3][2]["IdUsuario"], asignaciones_hist[3][1]["sid"], "APROBADO_CONTABILIDAD", True),
        ]
        for aid_r, cid_r, sid_r, est_r, diff_flag in reintegro_specs:
            sup_id = supervisores_suc.get(sid_r, supervisores_suc[1])
            con_id = contadores_suc.get(sid_r, contadores_suc[1])
            items_r = json.dumps([
                {"id_presentacion": 11, "codigo": "ECN-P20", "producto": "Económico", "cantidad": 22, "precio_salida": 22.0},
                {"id_presentacion": 5, "codigo": "ECO-J06", "producto": "EcoPack", "cantidad": 12, "precio_salida": 64.0},
            ])
            db.execute(text("""
                INSERT INTO public.reintegro_stock_flujo
                    (id_asignacion_ruta, id_chofer, id_sucursal, items_json,
                     total_unidades_reintegradas, valor_total_reintegrado, estado,
                     aprobado_despacho_por_id, aprobado_despacho_nombre, fecha_aprobacion_despacho, observacion_despacho,
                     aprobado_contabilidad_por_id, aprobado_contabilidad_nombre, fecha_aprobacion_contabilidad, observacion_contabilidad,
                     diferencia_detectada)
                VALUES (:aid, :cid, :sid, CAST(:items AS jsonb), 34, 1252.00, :est,
                        :sup_id, :sup_nom, :fdesp, :odesp,
                        :con_id, :con_nom, :fcon, :ocon, :diff)
            """), {
                "aid": aid_r, "cid": cid_r, "sid": sid_r, "items": items_r, "est": est_r,
                "sup_id": sup_id if est_r != "PENDIENTE_DESPACHO" else None,
                "sup_nom": por_id[sup_id]["nombre"] if est_r != "PENDIENTE_DESPACHO" else None,
                "fdesp": AHORA_BO - timedelta(hours=2) if est_r != "PENDIENTE_DESPACHO" else None,
                "odesp": "Stock físico verificado y reingresado a galpón" if est_r != "PENDIENTE_DESPACHO" else None,
                "con_id": con_id if est_r == "APROBADO_CONTABILIDAD" else None,
                "con_nom": por_id[con_id]["nombre"] if est_r == "APROBADO_CONTABILIDAD" else None,
                "fcon": AHORA_BO - timedelta(hours=1) if est_r == "APROBADO_CONTABILIDAD" else None,
                "ocon": ("Ajuste menor registrado en 2 paquetes" if diff_flag else "Cuadre 100% conforme con salida") if est_r == "APROBADO_CONTABILIDAD" else None,
                "diff": diff_flag,
            })

        # ------------------------------------------------------------------
        # 10. Pedidos en Ruta, Pagos, Notas de Venta, CxC, Plan de Pagos y Abonos
        # ------------------------------------------------------------------
        # Pedidos hoy para la primera ruta de Sucre y la primera de Potosí (Aprobaciones pendientes + aprobados)
        movs_creados = 0
        for r_idx, (aid, r, ch) in enumerate(asignaciones_hoy[:4]):
            paradas_r = rutas_paradas.get(r["id"], [])
            for p_idx, cli in enumerate(paradas_r[:4]):
                es_aprobado = (p_idx == 0)
                est_rev = "APROBADO" if es_aprobado else "PENDIENTE"
                met_txt = "Efectivo" if p_idx % 2 == 0 else "QR / Transferencia"
                id_met = 1 if met_txt == "Efectivo" else 2
                num_ped = f"PED-{HOY_BO.strftime('%y%m%d')}-{aid}-{p_idx+1}"
                p_unit_1 = precios_vigentes[(r["sid"], 11)][1]
                p_unit_2 = precios_vigentes[(r["sid"], 5)][1]
                cant_1, cant_2 = 10 + p_idx * 2, 4 + p_idx
                total_ped = round(cant_1 * p_unit_1 + cant_2 * p_unit_2, 2)
                f_ped = AHORA_BO - timedelta(minutes=80 - p_idx * 15)

                ped_id = db.execute(text("""
                    INSERT INTO public."Pedido"
                        ("NumeroPedido", "IdCliente", "IdPuntoVenta", "IdUsuarioRepartidor",
                         "IdEstadoPedido", "IdAsignacionRuta", "FechaPedido", "FechaEntrega",
                         "EsVentaDirecta", "SubTotal", "Descuento", "MontoTotal",
                         "LatitudEntrega", "LongitudEntrega", "SincronizadoDesdeMovil",
                         "Observacion", estado_revision_web, revisado_por_id, fecha_revision, estado_visita)
                    VALUES (:num, :cid, :pvid, :repart, 3, :aid, :fp, :fp, TRUE, :tot, 0, :tot,
                            :lat, :lng, TRUE, :obs, :rev, :rpor, :frev, 'ENTREGADO')
                    RETURNING "IdPedido"
                """), {
                    "num": num_ped, "cid": cli["id"], "pvid": cli["pvid"], "repart": ch["IdUsuario"],
                    "aid": aid, "fp": f_ped, "tot": total_ped, "lat": cli["lat"], "lng": cli["lng"],
                    "obs": f"Entrega en {cli['nombre']} ({met_txt})", "rev": est_rev,
                    "rpor": contadores_suc[r["sid"]] if es_aprobado else None,
                    "frev": f_ped + timedelta(minutes=10) if es_aprobado else None,
                }).scalar()

                db.execute(text("""
                    INSERT INTO public."DetallePedido" ("IdPedido", "IdPresentacion", "Cantidad", "PrecioUnitarioAplicado", "Subtotal")
                    VALUES (:pid, 11, :c1, :pu1, :s1), (:pid, 5, :c2, :pu2, :s2)
                """), {
                    "pid": ped_id, "c1": cant_1, "pu1": p_unit_1, "s1": round(cant_1 * p_unit_1, 2),
                    "c2": cant_2, "pu2": p_unit_2, "s2": round(cant_2 * p_unit_2, 2),
                })

                mov_id = None
                if es_aprobado:
                    mov_id = insertar_mov_caja(
                        r["sid"], "Ingreso", 1, total_ped, met_txt,
                        f"Cobro en ruta {num_ped} - {cli['nombre']}", f_ped + timedelta(minutes=10),
                        origen_mod="RUTA_COBRO", origen_id=ped_id, id_cli=cli["id"], id_chof=ch["IdUsuario"],
                        aprob_id=contadores_suc[r["sid"]], id_comp=comprobantes_ids[0] if id_met == 2 else None,
                        id_banco=1 if id_met == 2 else None,
                        ref=f"QR-{aid}{p_idx+1}" if id_met == 2 else f"EF-{aid}{p_idx+1}",
                        sol=ch["nombre"], detalle={"pedido": num_ped, "tipo": "COBRO_RUTA"},
                    )
                    movs_creados += 1

                db.execute(text("""
                    INSERT INTO public."PagoPedido"
                        ("IdPedido", "IdMetodoPago", "IdMovimientoCaja", "Monto", "FechaPago",
                         "NumeroReferencia", "LatitudCobro", "LongitudCobro", "Observacion",
                         estado_revision_web, revisado_por_id, fecha_revision)
                    VALUES (:pid, :mid, :mov, :mto, :fp, :ref, :lat, :lng, :obs, :rev, :rpor, :frev)
                """), {
                    "pid": ped_id, "mid": id_met, "mov": mov_id, "mto": total_ped, "fp": f_ped,
                    "ref": f"QR-{1000+r_idx*10+p_idx}" if id_met == 2 else f"EF-{2000+r_idx*10+p_idx}",
                    "lat": cli["lat"], "lng": cli["lng"],
                    "obs": f"Pago {met_txt} registrado en móvil", "rev": est_rev,
                    "rpor": contadores_suc[r["sid"]] if es_aprobado else None,
                    "frev": f_ped + timedelta(minutes=10) if es_aprobado else None,
                })

        # Rendición de ruta pendiente (para aprobar en Contabilidad > Aprobaciones > Rendiciones)
        db.execute(text("""
            INSERT INTO public."RendicionRuta"
                ("IdUsuarioRepartidor", "IdAperturaCierreCaja", "IdAsignacionRuta", "FechaRendicion",
                 "MontoTotalCobradoRuta", "MontoEfectivoEntregado", "MontoQrReportado",
                 "Conciliada", "EstadoConciliacion", "IdSucursal", "ObservacionesCierre")
            VALUES (:cid, :ap, :aid, :fr, 1480.00, 920.00, 560.00, FALSE, 'PENDIENTE_APROBACION', 1,
                    'Rendición de turno pendiente de verificación en caja Sucre')
        """), {"cid": choferes_sucre[0]["IdUsuario"], "ap": cajas_abiertas[1], "aid": asignaciones_hoy[0][0], "fr": AHORA_BO - timedelta(minutes=15)})

        # Notas de Venta + Cuentas por Cobrar + PlanPago + Abonos (40 Notas de Venta en todos los estados)
        cxc_cuentas_creadas = []
        clientes_aprob = [c for c in clientes_info if c["aprobado"]]
        estados_nv = ["Pagado", "Parcial", "Pendiente", "Anulado"]

        for i in range(40):
            cli = clientes_aprob[i % len(clientes_aprob)]
            sid = cli["sid"]
            ch = (choferes_sucre if sid == 1 else choferes_potosi)[i % len(choferes_sucre if sid == 1 else choferes_potosi)]
            # Primeras 5 notas son vencidas (>35 días) para generar bloqueo por mora >30d real en 3 clientes
            if i < 5:
                dias_atras = 48 + i * 3
                est_nv = "Pendiente" if i % 2 == 0 else "Parcial"
            else:
                dias_atras = (i * 2) % 35
                est_nv = estados_nv[i % 4] if i % 7 != 0 else "Pagado"

            f_venta = HOY_BO - timedelta(days=dias_atras)
            f_dt = datetime.combine(f_venta, time(10 + (i % 7), 15), tzinfo=TZ_BOLIVIA)
            pid_1, pid_2 = 11 if i % 2 == 0 else 10, 5 if i % 3 == 0 else 2
            pu1 = precios_vigentes[(sid, pid_1)][1]
            pu2 = precios_vigentes[(sid, pid_2)][1]
            c1, c2 = 12 + (i % 15), 5 + (i % 6)
            total_nv = round(c1 * pu1 + c2 * pu2, 2)

            if est_nv == "Pagado":
                cancelado = total_nv
                saldo = 0.0
                est_cob = "Pagada"
            elif est_nv == "Parcial":
                cancelado = round(total_nv * 0.45, 2)
                saldo = round(total_nv - cancelado, 2)
                est_cob = "Parcial"
            elif est_nv == "Anulado":
                cancelado = 0.0
                saldo = 0.0
                est_cob = "Anulada"
            else:
                cancelado = 0.0
                saldo = total_nv
                est_cob = "Pendiente"

            met_nv = "Efectivo" if i % 2 == 0 else "QR / Transferencia"
            nro_nv = f"NV-{HOY_BO.year}-{1001 + i}"
            nv_id = db.execute(text("""
                INSERT INTO public."NotaVenta"
                    ("NumeroNotaVenta", "NumeroNotaEntrega", "FechaVenta", "IdCliente", "DestinoDepartamento",
                     "Chofer", "PlacaCamion", "TotalVentaBruto", "ImporteNeto", "TotalCancelado",
                     "SaldoPendiente", "EstadoCobranza", "Observacion", "FechaRegistro",
                     "IdUsuarioRegistro", "IdSucursal", "NroNotaVenta", "IdChofer",
                     "MetodoPago", "MontoEfectivo", "MontoQR", "MontoCredito")
                VALUES (:nro, :ent, :fv, :cid, :dep, :chof, :placa, :tot, :tot, :canc,
                        :sal, :ecob, :obs, :freg, :ureg, :sid, :nro, :ichof,
                        :met, :mef, :mqr, :mcred)
                RETURNING "IdNotaVenta"
            """), {
                "nro": nro_nv, "ent": f"NE-{5001+i}", "fv": f_venta, "cid": cli["id"], "dep": cli["ciudad"],
                "chof": ch["nombre"], "placa": placas_demo[i % len(placas_demo)], "tot": total_nv,
                "canc": cancelado, "sal": saldo, "ecob": est_cob,
                "obs": f"Venta comercial {cli['nombre']} ({est_nv})",
                "freg": f_dt, "ureg": contadores_suc[sid], "sid": sid, "ichof": ch["IdUsuario"],
                "met": met_nv,
                "mef": cancelado if met_nv == "Efectivo" else 0.0,
                "mqr": cancelado if met_nv != "Efectivo" else 0.0,
                "mcred": saldo,
            }).scalar()

            db.execute(text("""
                INSERT INTO public."DetalleNotaVenta"
                    ("IdNotaVenta", "IdPresentacion", "NombreProducto", "Cantidad", "PrecioUnitario", "Subtotal")
                VALUES (:nvid, :p1, :np1, :c1, :pu1, :s1), (:nvid, :p2, :np2, :c2, :pu2, :s2)
            """), {
                "nvid": nv_id,
                "p1": pid_1, "np1": next(p["NombreProducto"] for p in presentaciones if p["IdPresentacion"] == pid_1),
                "c1": c1, "pu1": pu1, "s1": round(c1 * pu1, 2),
                "p2": pid_2, "np2": next(p["NombreProducto"] for p in presentaciones if p["IdPresentacion"] == pid_2),
                "c2": c2, "pu2": pu2, "s2": round(c2 * pu2, 2),
            })

            # Registrar ingreso en Caja si hubo pago aprobado en Nota de Venta
            if cancelado > 0 and est_nv != "Anulado" and i < 20:
                insertar_mov_caja(
                    sid, "Ingreso", 1 if est_nv == "Pagado" else 2, cancelado, met_nv,
                    f"Ingreso Nota de Venta {nro_nv} - {cli['nombre']}", f_dt,
                    origen_mod="NOTA_VENTA", origen_id=nv_id, id_cli=cli["id"], id_chof=ch["IdUsuario"],
                    aprob_id=contadores_suc[sid], id_comp=comprobantes_ids[i % 10] if met_nv != "Efectivo" else None,
                    id_banco=1 if met_nv != "Efectivo" else None,
                    ref=f"NV-{1001+i}", sol=ch["nombre"], detalle={"nota": nro_nv, "estado": est_nv},
                )
                movs_creados += 1

            # Generar CuentaCobrar para todas las no anuladas (pagadas y con saldo)
            if est_nv != "Anulado":
                f_venc = f_venta + timedelta(days=10 if i < 5 else 15)
                dias_mora = max(0, (HOY_BO - f_venc).days) if saldo > 0 else 0
                id_est_cxc = 3 if saldo <= 0 else (2 if dias_mora > 0 else 1)
                cxc_id = db.execute(text("""
                    INSERT INTO public."CuentaCobrar"
                        ("IdCliente", "IdEstadoCuentaCobrar", "MontoTotal", "SaldoPendiente",
                         "FechaEmision", "FechaVencimiento", "IdUsuarioRegistro", "Observacion",
                         "IdNotaVenta", "NumeroNotaVenta", "NumeroNotaEntrega", "FechaDespacho",
                         "DiasMora", "IdSucursal", "EstadoAprobacion", "EstadoCobranza")
                    VALUES (:cid, :est, :tot, :sal, :fe, :fv, :ureg, :obs,
                            :nvid, :nnv, :nne, :fe, :dmora, :sid, 'APROBADO', :ecob)
                    RETURNING "IdCuentaCobrar"
                """), {
                    "cid": cli["id"], "est": id_est_cxc, "tot": total_nv, "sal": saldo,
                    "fe": f_venta, "fv": f_venc, "ureg": contadores_suc[sid],
                    "obs": f"Cuenta por cobrar {nro_nv}", "nvid": nv_id, "nnv": nro_nv,
                    "nne": f"NE-{5001+i}", "dmora": dias_mora, "sid": sid,
                    "ecob": "Pagada" if saldo <= 0 else ("Vencida" if dias_mora > 0 else "Vigente"),
                }).scalar()
                cxc_cuentas_creadas.append((cxc_id, cli, saldo, total_nv, f_venta, nro_nv, ch))

                if saldo > 0:
                    cuotas = 3 if saldo > 900 else 2
                    db.execute(text("SELECT public.fn_generar_plan_pagos(:id, :sal, :cuo, :plz, :fb)"), {
                        "id": cxc_id, "sal": saldo, "cuo": cuotas, "plz": 30, "fb": f_venta,
                    })

        # Abonos CxC (14 aprobados con MovimientoCaja + 6 pendientes en QR / Transferencia y Efectivo)
        for idx, (cxc_id, cli, saldo, total_nv, f_venta, nro_nv, ch) in enumerate(cxc_cuentas_creadas[:20]):
            es_pend = idx >= 14
            mto_ab = round(min(max(saldo * 0.35, 120.0), total_nv * 0.4), 2) if saldo > 0 else round(total_nv * 0.5, 2)
            met_ab = "QR / Transferencia" if idx % 2 == 0 else "Efectivo"
            id_met = 2 if met_ab != "Efectivo" else 1
            comp_id = comprobantes_ids[idx % 10] if met_ab != "Efectivo" else None
            f_ab = AHORA_BO - timedelta(hours=idx * 2 + 1)
            mov_ab = None
            if not es_pend:
                mov_ab = insertar_mov_caja(
                    cli["sid"], "Ingreso", 2, mto_ab, met_ab,
                    f"Abono CxC {nro_nv} - {cli['nombre']}", f_ab,
                    origen_mod="CXC_ABONO", origen_id=cxc_id, id_cli=cli["id"], id_chof=ch["IdUsuario"],
                    aprob_id=contadores_suc[cli["sid"]], id_comp=comp_id,
                    id_banco=1 if id_met == 2 else None, ref=f"AB-{3000+idx}",
                    sol=ch["nombre"], detalle={"nota": nro_nv, "cuenta_id": cxc_id},
                )
                movs_creados += 1

            db.execute(text("""
                INSERT INTO public."AbonoCuentaCobrar"
                    ("IdCuentaCobrar", "IdMovimientoCaja", "IdMetodoPago", "MontoAbonado",
                     "FechaAbono", "IdUsuario", "NumeroReferencia", "Observacion",
                     "IdCuentaBancaria", "BancoSigla", "EstadoAprobacion", "AprobadoPor",
                     "FechaAprobacion", "IdComprobanteArchivo", "MetodoPago")
                VALUES (:cxc, :mov, :mid, :mto, :fab, :uid, :ref, :obs,
                        :ib, :sig, :eap, :apor, :fa, :icomp, :met)
            """), {
                "cxc": cxc_id, "mov": mov_ab, "mid": id_met, "mto": mto_ab, "fab": f_ab,
                "uid": ch["IdUsuario"], "ref": f"QR-AB-{3000+idx}" if id_met == 2 else f"EF-AB-{3000+idx}",
                "obs": f"Abono a cuenta {nro_nv}", "ib": 1 if id_met == 2 else None,
                "sig": "BU" if id_met == 2 else None,
                "eap": "PENDIENTE" if es_pend else "APROBADO",
                "apor": None if es_pend else contadores_suc[cli["sid"]],
                "fa": None if es_pend else f_ab, "icomp": comp_id, "met": met_ab,
            })

        # Sincronizar bloqueo por mora > 30 días automáticamente en BD
        bloqueados_mora = db.execute(text("SELECT public.fn_sincronizar_bloqueo_mora(30)")).scalar()

        # ------------------------------------------------------------------
        # 11. Envíos a Sucursales (Planta Sucre -> Potosí y Tarija)
        # ------------------------------------------------------------------
        ENVIOS_DEF = [
            (2, "RECEPCIONADO", 25), (3, "RECEPCIONADO", 21),
            (2, "RECEPCIONADO", 16), (3, "RECEPCIONADO", 12),
            (2, "RECEPCIONADO", 8),  (3, "RECEPCIONADO", 5),
            (2, "EN_TRANSITO", 1),   (3, "EN_TRANSITO", 0),
            (2, "BORRADOR", 0),      (3, "BORRADOR", 0),
        ]
        for idx, (dest_sid, est_env, d_ago) in enumerate(ENVIOS_DEF):
            guia = f"GUIA-{HOY_BO.year}-{(dest_sid * 100) + idx + 1}"
            items_env = [(11, 180), (10, 120), (5, 90), (2, 60)]
            total_sal = sum(round(cant * precios_vigentes[(1, pid)][0], 2) for pid, cant in items_env)
            f_desp = None if est_env == "BORRADOR" else AHORA_BO - timedelta(days=d_ago, hours=4)
            f_rec = (f_desp + timedelta(hours=6)) if est_env == "RECEPCIONADO" else None
            rec_esp_id = supervisores_suc[dest_sid]
            aprob_dest_id = contadores_suc[dest_sid] if est_env == "RECEPCIONADO" else None

            env_id = db.execute(text("""
                INSERT INTO public.envios_inventario
                    (numero_guia, origen_tipo, origen_id, destino_tipo, destino_id, estado,
                     descuento_planta_aplicado, chofer_nombre, camion_placa,
                     usuario_despacho_id, usuario_recepcion_id, fecha_despacho, fecha_recepcion,
                     observaciones, precio_salida_total, receptor_esperado_id, receptor_esperado_nombre,
                     aprobado_por_id, aprobado_por_nombre, created_at)
                VALUES (:guia, 'PLANTA', 1, 'SUCURSAL', :dsid, :est, FALSE, :chof, :placa,
                        :udesp, :urec, :fd, :fr, :obs, :ptot, :reid, :renom, :apid, :apnom, :cr)
                RETURNING id
            """), {
                "guia": guia, "dsid": dest_sid, "est": est_env,
                "chof": choferes_sucre[idx % len(choferes_sucre)]["nombre"],
                "placa": placas_demo[idx % len(placas_demo)],
                "udesp": supervisores_suc[1], "urec": aprob_dest_id,
                "fd": f_desp, "fr": f_rec,
                "obs": f"Despacho intersucursal Sucre -> {'Potosí' if dest_sid == 2 else 'Tarija'}",
                "ptot": round(total_sal, 2),
                "reid": rec_esp_id, "renom": por_id[rec_esp_id]["nombre"],
                "apid": aprob_dest_id, "apnom": por_id[aprob_dest_id]["nombre"] if aprob_dest_id else None,
                "cr": AHORA_BO - timedelta(days=d_ago, hours=5),
            }).scalar()

            for pid, cant in items_env:
                ps_u = precios_vigentes[(1, pid)][0]
                db.execute(text("""
                    INSERT INTO public.detalles_envio_inventario
                        (envio_id, presentacion_id, cantidad_enviada, cantidad_recibida, precio_salida_unitario)
                    VALUES (:eid, :pid, :ce, :cr, :psu)
                """), {
                    "eid": env_id, "pid": pid, "ce": cant,
                    "cr": cant if est_env == "RECEPCIONADO" else 0, "psu": ps_u,
                })

        # ------------------------------------------------------------------
        # 12. Despachos Externos / Distribuidores (otros departamentos) + Pagos
        # ------------------------------------------------------------------
        DISTRIBUIDORES_DEF = [
            ("Distribuidora Oriente S.R.L.", "Fernando Ribera", "76011223", "Santa Cruz", "1099881012", "Parque Industrial Mz 14"),
            ("Papeles del Valle Cochabamba", "Mónica Salvatierra", "72233445", "Cochabamba", "2099112018", "Av. Blanco Galindo Km 6"),
            ("Comercial Altiplano Oruro", "Edgar Quisbert", "72488990", "Oruro", "3088771015", "Av. 6 de Agosto #420"),
            ("Mayorista La Paz Express", "Carolina Apaza", "71544332", "La Paz", "1077665011", "Zona Villa Fátima Calle 3"),
            ("Distribuidora Amazónica Beni", "Luis Hurtado", "73911220", "Trinidad", "4011223019", "Av. Ganadera #210"),
            ("Comercial Pando Norte", "Erwin Suárez", "74788901", "Cobija", "5022334017", "Av. 9 de Febrero #88"),
        ]
        dist_ids = []
        for nom, cont, tel, ciu, nit, dir_t in DISTRIBUIDORES_DEF:
            did = db.execute(text("""
                INSERT INTO public.distribuidores_externos
                    (nombre_comercial, contacto_nombre, telefono, ciudad, nit_ci, direccion, activo)
                VALUES (:nom, :cont, :tel, :ciu, :nit, :dir, TRUE)
                RETURNING id
            """), {"nom": nom, "cont": cont, "tel": tel, "ciu": ciu, "nit": nit, "dir": dir_t}).scalar()
            dist_ids.append((did, nom, ciu))

        EST_PED_DIST = ["PENDIENTE_APROBACION", "EN_REVISION_KEVIN", "APROBADO_DESPACHO", "DESPACHADO", "FINALIZADO"]
        for i in range(18):
            did, dnom, dciu = dist_ids[i % len(dist_ids)]
            est_pd = EST_PED_DIST[i % len(EST_PED_DIST)]
            tipo_pago = "CONTADO" if i % 2 == 0 else "CUOTAS"
            num_cuotas = 1 if tipo_pago == "CONTADO" else (3 if i % 4 == 1 else 4)
            f_pd = AHORA_BO - timedelta(days=25 - i)
            skus_d = [(11, 200), (10, 120), (5, 80)]
            monto_tot = sum(round(q * precios_vigentes[(1, pid)][1], 2) for pid, q in skus_d)

            if est_pd in ("DESPACHADO", "FINALIZADO") and tipo_pago == "CONTADO":
                pagado_pd = monto_tot
            elif est_pd in ("APROBADO_DESPACHO", "DESPACHADO", "FINALIZADO") and tipo_pago == "CUOTAS":
                pagado_pd = round(monto_tot * (0.5 if i % 3 == 0 else 0.25), 2)
            else:
                pagado_pd = 0.0
            saldo_pd = round(max(0.0, monto_tot - pagado_pd), 2)

            pd_id = db.execute(text("""
                INSERT INTO public.pedidos_distribuidores
                    (codigo_pedido, distribuidor_id, fecha_pedido, estado, monto_total,
                     observacion_kevin, observacion_distribuidor, fecha_aprobacion,
                     tipo_pago, monto_pagado, saldo_pendiente, numero_cuotas, created_at)
                VALUES (:cod, :did, :fp, :est, :tot, :ok, :od, :fa,
                        :tp, :mpag, :sal, :nc, :fp)
                RETURNING id
            """), {
                "cod": f"DIST-{HOY_BO.year}-{101+i}", "did": did, "fp": f_pd, "est": est_pd,
                "tot": monto_tot, "ok": f"Despacho interdepartamental a {dciu}",
                "od": f"Pedido programado ({tipo_pago})",
                "fa": f_pd + timedelta(hours=3) if est_pd in ("APROBADO_DESPACHO", "DESPACHADO", "FINALIZADO") else None,
                "tp": tipo_pago, "mpag": pagado_pd, "sal": saldo_pd, "nc": num_cuotas,
            }).scalar()

            for pid, cant in skus_d:
                pu = precios_vigentes[(1, pid)][1]
                db.execute(text("""
                    INSERT INTO public.detalles_pedido_distribuidor
                        (pedido_id, presentacion_id, cantidad_solicitada, cantidad_aprobada, precio_unitario, subtotal)
                    VALUES (:pd, :pid, :c, :ca, :pu, :sub)
                """), {
                    "pd": pd_id, "pid": pid, "c": cant,
                    "ca": cant if est_pd in ("APROBADO_DESPACHO", "DESPACHADO", "FINALIZADO") else 0,
                    "pu": pu, "sub": round(cant * pu, 2),
                })

            if pagado_pd > 0:
                mov_d = insertar_mov_caja(
                    1, "Ingreso", 1, pagado_pd, "QR / Transferencia",
                    f"Pago distribuidor {dnom} ({dciu}) - DIST-{HOY_BO.year}-{101+i}", f_pd + timedelta(hours=4),
                    origen_mod="DISTRIBUIDOR", origen_id=pd_id, aprob_id=contadores_suc[1],
                    id_comp=comprobantes_ids[i % 10], id_banco=1, ref=f"TR-DIST-{101+i}",
                    sol=dnom, detalle={"ciudad": dciu, "tipo_pago": tipo_pago, "cuotas": num_cuotas},
                )
                movs_creados += 1
                db.execute(text("""
                    INSERT INTO public.pagos_distribuidores
                        (pedido_id, monto, metodo_pago, numero_referencia, id_comprobante_archivo,
                         id_movimiento_caja, registrado_por_id, registrado_por_nombre, fecha_pago, observacion)
                    VALUES (:pd, :mto, 'QR / Transferencia', :ref, :comp, :mov, :uid, :unom, :fp, :obs)
                """), {
                    "pd": pd_id, "mto": pagado_pd, "ref": f"TR-DIST-{101+i}", "comp": comprobantes_ids[i % 10],
                    "mov": mov_d, "uid": contadores_suc[1], "unom": por_id[contadores_suc[1]]["nombre"],
                    "fp": f_pd + timedelta(hours=4), "obs": f"Pago registrado ({tipo_pago})",
                })

        # ------------------------------------------------------------------
        # 13. Caja Chica simplificada (empleados registrados: ENTREGADO y RENDIDO)
        # ------------------------------------------------------------------
        empleados_cc = [u for u in usuarios if u["IdRol"] in (1, 2, 4, 5)] or usuarios
        CAJA_CHICA_DEF = [
            ("Compra de cinta de embalaje y etiquetas de despacho", 250.0, 215.0, "ENTREGADO", 1),
            ("Combustible camión #1 ruta Campesino", 400.0, 380.0, "ENTREGADO", 1),
            ("Materiales menores para rebobinado", 320.0, 295.0, "ENTREGADO", 1),
            ("Envío de encomienda repuestos Potosí", 180.0, 150.0, "ENTREGADO", 2),
            ("Movilidad y viáticos verificación Tarija", 350.0, 310.0, "ENTREGADO", 3),
            ("Compra de insumos de limpieza oficina central", 160.0, 145.0, "RENDIDO", 1),
            ("Mantenimiento preventivo balanza comercial", 450.0, 420.0, "RENDIDO", 1),
            ("Flete encomienda documentación bancaria", 200.0, 185.0, "RENDIDO", 1),
            ("Combustible camión reparto Potosí", 380.0, 360.0, "RENDIDO", 2),
            ("Compra de resmas papel y tóners contabilidad", 520.0, 490.0, "RENDIDO", 1),
            ("Materiales de embalaje sucursal Tarija", 280.0, 265.0, "RENDIDO", 3),
        ]
        for idx, (justif, m_sol, m_real, est_cc, sid) in enumerate(CAJA_CHICA_DEF):
            emp = empleados_cc[(idx + 2) % len(empleados_cc)]
            con_id = contadores_suc[sid]
            f_cc = HOY_BO - timedelta(days=idx % 12)
            cod_cc = f"CC-S{sid}-{HOY_BO.strftime('%y%m')}-{idx+1:03d}"
            reintegro = round(max(0.0, m_sol - m_real), 2)
            mov_cc = None
            if est_cc == "RENDIDO":
                mov_cc = insertar_mov_caja(
                    sid, "Egreso", 6, m_real, "Efectivo",
                    f"Rendición Caja Chica {cod_cc}: {justif}",
                    datetime.combine(f_cc, time(16, 0), tzinfo=TZ_BOLIVIA),
                    origen_mod="CAJA_CHICA", origen_id=idx + 1, aprob_id=con_id,
                    id_comp=comprobantes_ids[10 + (idx % 5)], sol=emp["nombre"],
                    detalle={"codigo": cod_cc, "entregado": m_sol, "gasto_real": m_real, "reintegro_cambio": reintegro},
                )
                movs_creados += 1

            sc_id = db.execute(text("""
                INSERT INTO public."SolicitudCajaChica"
                    ("CodigoSolicitud", "IdCaja", "FechaSolicitud", "NombreSolicitante", "CargoSolicitante",
                     "MontoSolicitado", "DestinoJustificacion", "NombreEntregadoPor", "NombreAprobadoPor",
                     "Estado", "IdCategoriaMovimientoCaja", "IdMovimientoCaja", "IdSucursal",
                     "AprobacionGerencia", "MontoReintegro", "MontoEntregado", "MontoGastoReal",
                     "IdComprobanteArchivo", id_usuario_solicitante)
                VALUES (:cod, :cid, :fs, :nsol, 'Personal Operativo', :msol, :just, :naprob, :naprob,
                        :est, 6, :mov, :sid, 'APROBADO', :mreint, :msol, :mreal, :icomp, :uid_sol)
                RETURNING "IdSolicitudCajaChica"
            """), {
                "cod": cod_cc, "cid": sid, "fs": f_cc, "nsol": emp["nombre"],
                "msol": m_sol, "just": justif, "naprob": por_id[con_id]["nombre"],
                "est": est_cc, "mov": mov_cc, "sid": sid,
                "mreint": reintegro if est_cc == "RENDIDO" else 0.0,
                "mreal": m_real if est_cc == "RENDIDO" else None,
                "icomp": comprobantes_ids[10 + (idx % 5)] if est_cc == "RENDIDO" else None,
                "uid_sol": emp["IdUsuario"],
            }).scalar()

            if est_cc == "RENDIDO":
                db.execute(text("""
                    INSERT INTO public."DetalleGastoCajaChica"
                        (solicitud_id, concepto, nro_factura, proveedor, monto)
                    VALUES (:sid, :conc, :nfac, 'Comercio Local', :mto)
                """), {
                    "sid": sc_id, "conc": justif,
                    "nfac": f"FAC-{4000+idx}", "mto": m_real,
                })

        # ------------------------------------------------------------------
        # 14. Cuentas por Pagar a Proveedores (Contado + Cuotas + Devoluciones + Caja)
        # ------------------------------------------------------------------
        proveedores = db.execute(text('SELECT "IdProveedor", "NombreProveedor" FROM public."Proveedor" ORDER BY "IdProveedor"')).mappings().all()
        CXP_DEF = [
            ("Compra bobinas papel higiénico 18g", 18500.0, "PAGADO", 15),
            ("Adquisición bolsas polietileno pack", 4200.0, "PAGADO", 22),
            ("Tinta flexográfica y solventes", 3600.0, "PAGADO", 18),
            ("Conos de cartón prensado (20.000 u.)", 6800.0, "PARCIAL", 12),
            ("Film stretch embalaje industrial", 5400.0, "PARCIAL", 9),
            ("Bobinas servilleta gofrada lote #4", 14200.0, "PARCIAL", 6),
            ("Cajas cartón corrugado exportación", 9100.0, "PENDIENTE", 3),
            ("Adhesivo industrial rebobinadora", 2950.0, "PENDIENTE", 2),
            ("Repuestos cuchillas cortadora", 4700.0, "PENDIENTE", 38),  # Vencida!
            ("Lubricantes y rodamientos línea 2", 3150.0, "PENDIENTE", 34),  # Vencida!
            ("Materiales empaque sucursal Potosí", 2800.0, "PAGADO", 10),
            ("Flete nacional carga pesada Tarija", 2400.0, "PARCIAL", 4),
        ]
        for idx, (conc, mto, est_p, d_ago) in enumerate(CXP_DEF):
            prov = proveedores[idx % len(proveedores)]
            sid = 2 if "Potosí" in conc else (3 if "Tarija" in conc else 1)
            con_id = contadores_suc[sid]
            f_rec = HOY_BO - timedelta(days=d_ago)
            pagado = mto if est_p == "PAGADO" else (round(mto * 0.5, 2) if est_p == "PARCIAL" else 0.0)
            saldo = round(mto - pagado, 2)

            cxp_id = db.execute(text("""
                INSERT INTO public."CuentaPagarProveedor"
                    ("IdProveedor", "FechaRecepcion", "FechaEnvio", "NumeroNota", "NumeroFactura",
                     "ConceptoMaterial", "PesoTotalKgr", "CantidadUnidades", "PrecioUnitario",
                     "Descuento", "PrecioFacturado", "TotalPagado", "SaldoPendiente", "Estado",
                     "FechaPago", "BancoPago", "Observacion", "IdUsuarioRegistro", "IdSucursal")
                VALUES (:prov, :frec, :frec, :nnota, :nfac, :conc, 850, 100, :pu, 0, :mto, :pag, :sal,
                        :est, :fpag, :bco, :obs, :ureg, :sid)
                RETURNING "IdCuentaPagar"
            """), {
                "prov": prov["IdProveedor"], "frec": f_rec, "nnota": f"NP-{200+idx}",
                "nfac": f"F-{8800+idx}", "conc": conc, "pu": round(mto / 100, 2),
                "mto": mto, "pag": pagado, "sal": saldo, "est": est_p,
                "fpag": HOY_BO - timedelta(days=max(0, d_ago - 2)) if pagado > 0 else None,
                "bco": "BNB" if pagado > 0 else None, "obs": f"Proveedor {prov['NombreProveedor']}",
                "ureg": con_id, "sid": sid,
            }).scalar()

            db.execute(text("""
                INSERT INTO public."DetalleInsumoCuentaPagar"
                    ("IdCuentaPagar", "DescripcionInsumo", "MedidaOFormato", "Cantidad", "PesoKgr", "PrecioUnitario", "Subtotal")
                VALUES (:cxp, :desc, 'Estándar', 100, 850, :pu, :sub)
            """), {"cxp": cxp_id, "desc": conc, "pu": round(mto / 100, 2), "sub": mto})

            if pagado > 0:
                mov_p = insertar_mov_caja(
                    sid, "Egreso", 5, pagado, "QR / Transferencia",
                    f"Pago a proveedor {prov['NombreProveedor']} - {conc}",
                    datetime.combine(f_rec + timedelta(days=1), time(15, 30), tzinfo=TZ_BOLIVIA),
                    origen_mod="CXP_PAGO", origen_id=cxp_id, aprob_id=con_id, id_banco=2,
                    ref=f"TX-CXP-{200+idx}", sol=prov["NombreProveedor"],
                    detalle={"factura": f"F-{8800+idx}", "modalidad": "CONTADO" if est_p == "PAGADO" else "CUOTA"},
                )
                movs_creados += 1
                db.execute(text("""
                    INSERT INTO public."PagoCuentaPagar"
                        ("IdCuentaPagar", "IdCuentaBancaria", "IdMovimientoCaja", "MontoPagado",
                         "FechaPago", "BancoSigla", "NumeroTransaccion", "Observacion", "IdUsuario")
                    VALUES (:cxp, 2, :mov, :mto, :fp, 'BNB', :tx, :obs, :uid)
                """), {
                    "cxp": cxp_id, "mov": mov_p, "mto": pagado, "fp": f_rec + timedelta(days=1),
                    "tx": f"TX-CXP-{200+idx}", "obs": f"Pago {'al contado' if est_p == 'PAGADO' else 'cuota parcial'}",
                    "uid": con_id,
                })

        for idx in range(3):
            prov = proveedores[idx]
            db.execute(text("""
                INSERT INTO public."DevolucionProveedor"
                    ("IdProveedor", "FechaDevolucion", "ProductoMaterial", "Motivo", "TotalPesoKgr", "TotalPaquetes", "Observacion")
                VALUES (:prov, :fd, 'Bobina con defecto de gramaje', 'Control de calidad en recepción', 120.5, 4, 'Nota de crédito acordada con proveedor')
            """), {"prov": prov["IdProveedor"], "fd": HOY_BO - timedelta(days=10 + idx * 5)})

        # ------------------------------------------------------------------
        # 15. RR.HH. Transaccional (Asistencia, Periodos, Planillas, Finiquitos, No Venta)
        # ------------------------------------------------------------------
        personal_planta_oficina = [u for u in usuarios if u["IdRol"] in (1, 2, 3, 4, 5)][:12]
        # Asistencia últimos 15 días hábiles
        for d_ago in range(0, 18):
            f_asis = HOY_BO - timedelta(days=d_ago)
            if f_asis.isoweekday() == 7:
                continue
            for idx_u, emp in enumerate(personal_planta_oficina):
                es_falta = (d_ago == 4 and idx_u == 5)
                min_atr = 18 if (d_ago in (2, 7) and idx_u in (1, 3)) else 0
                h_ext = 2.0 if (d_ago in (3, 8) and idx_u in (0, 2)) else 0.0
                db.execute(text("""
                    INSERT INTO public."AsistenciaDiaria"
                        ("IdUsuario", "IdTurno", "Fecha", "HoraEntrada", "HoraSalida",
                         "MinutosAtraso", "HorasExtraTrabajadas", "EsFalta", "FaltaJustificada", "Area")
                    VALUES (:uid, 4, :fec, :he, :hs, :ma, :hex, :ef, FALSE, :area)
                """), {
                    "uid": emp["IdUsuario"], "fec": f_asis,
                    "he": None if es_falta else time(6, min_atr if min_atr else 0),
                    "hs": None if es_falta else time(15 + int(h_ext), 0),
                    "ma": min_atr, "hex": h_ext, "ef": es_falta,
                    "area": "Rebobinado" if emp["IdRol"] in (1, 2) else "Administración",
                })

        # 2 Periodos de Nómina + Planillas + DetallePlanilla
        mes_ant_ini = (HOY_BO.replace(day=1) - timedelta(days=1)).replace(day=1)
        mes_ant_fin = HOY_BO.replace(day=1) - timedelta(days=1)
        mes_act_ini = HOY_BO.replace(day=1)

        p1_id = db.execute(text("""
            INSERT INTO public."PeriodoNomina" ("Mes", "Anio", "FechaInicio", "FechaFin", "Cerrado")
            VALUES (:m, :a, :fi, :ff, TRUE)
            RETURNING "IdPeriodoNomina"
        """), {"m": mes_ant_ini.month, "a": mes_ant_ini.year, "fi": mes_ant_ini, "ff": mes_ant_fin}).scalar()

        p2_id = db.execute(text("""
            INSERT INTO public."PeriodoNomina" ("Mes", "Anio", "FechaInicio", "FechaFin", "Cerrado")
            VALUES (:m, :a, :fi, :ff, FALSE)
            RETURNING "IdPeriodoNomina"
        """), {"m": HOY_BO.month, "a": HOY_BO.year, "fi": mes_act_ini, "ff": HOY_BO}).scalar()

        plan_id = db.execute(text("""
            INSERT INTO public."Planilla"
                ("IdPeriodoNomina", "IdUsuarioGenera", "TotalSueldoBruto", "TotalDeducciones",
                 "TotalLiquido", "Aprobada", "IdUsuarioAprueba", "FechaAprobacion",
                 "Observacion", "TipoPlanilla", "IdSucursal")
            VALUES (:pid, :ugen, 38400.00, 4880.64, 33519.36, TRUE, :uap, :fap,
                    'Planilla mensual aprobada y pagada', 'INTERNA', 1)
            RETURNING "IdPlanilla"
        """), {"pid": p1_id, "ugen": contadores_suc[1], "uap": id_gerente, "fap": AHORA_BO - timedelta(days=5)}).scalar()

        for emp in personal_planta_oficina[:8]:
            db.execute(text("""
                INSERT INTO public."DetallePlanilla"
                    ("IdPlanilla", "IdUsuario", "SueldoBasico", "MontoHorasExtra", "AporteAFP",
                     "TotalGanado", "TotalDescuento", "LiquidoPagable", "DiasTrabajados", "EsAsegurado")
                VALUES (:pl, :uid, 4200.00, 140.00, 533.82, 4340.00, 533.82, 3806.18, 30, TRUE)
            """), {"pl": plan_id, "uid": emp["IdUsuario"]})

        # ------------------------------------------------------------------
        # 16. Notificaciones y Logs de Auditoría
        # ------------------------------------------------------------------
        for ch in choferes_sucre[:2]:
            db.execute(text("""
                INSERT INTO public."NotificacionInterna"
                    ("IdUsuarioDestinatario", "Titulo", "Mensaje", "Tipo", "CodigoReferencia", "Leido", "FechaCreacion")
                VALUES
                    (:uid, 'Ruta Asignada', 'Se asignó tu hoja de ruta de hoy en Sucre. Revisa las paradas pendientes.', 'RUTA_ASIGNADA', NULL, FALSE, :f1),
                    (:uid, 'Abono QR Aprobado', 'Contabilidad aprobó un cobro QR / Transferencia registrado en ruta.', 'ABONO_QR_APROBADO', NULL, FALSE, :f2)
            """), {"uid": ch["IdUsuario"], "f1": AHORA_BO - timedelta(minutes=35), "f2": AHORA_BO - timedelta(minutes=12)})

        db.execute(text("""
            INSERT INTO public."AuditLog"
                ("IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle",
                 "DatosAnteriores", "DatosNuevos", "FechaHora")
            VALUES
                (:uid, 'ACTUALIZACION', 'ConfiguracionLaboral', '5', 'Actualización de parámetro DiasBloqueoMora a 30 días', '{"Valor": 15}'::jsonb, '{"Valor": 30}'::jsonb, :f1),
                (:uid, 'CREACION', 'ZonaDistribucion', '1', 'Definición de polígonos geográficos en Sucre, Potosí y Tarija', NULL, '{"sucursales": [1,2,3]}'::jsonb, :f2),
                (:uid, 'ACTUALIZACION', 'PrecioProducto', '11', 'Actualización de tarifa vigente con trazabilidad de precio de salida y venta', '{"precio_venta": 23.0}'::jsonb, '{"precio_venta": 25.0}'::jsonb, :f3)
        """), {
            "uid": id_gerente,
            "f1": AHORA_BO - timedelta(hours=3),
            "f2": AHORA_BO - timedelta(hours=2),
            "f3": AHORA_BO - timedelta(minutes=40),
        })

        _sync_all_sequences(db)
        db.commit()

        return {
            "base": base_res,
            "eliminados_total": sum(limpiados.values()),
            "zonas": len(zonas_ids),
            "rutas": len(rutas_list),
            "clientes": len(clientes_info),
            "asignaciones_hoy": len(asignaciones_hoy),
            "asignaciones_historicas": len(asignaciones_hist),
            "notas_venta": 40,
            "cuentas_cobrar": len(cxc_cuentas_creadas),
            "clientes_bloqueados_mora_30d": bloqueados_mora,
            "envios_sucursales": len(ENVIOS_DEF),
            "distribuidores_pedidos": 18,
            "caja_chica": len(CAJA_CHICA_DEF),
            "cuentas_pagar": len(CXP_DEF),
            "movimientos_caja": movs_creados,
        }
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
        if admin_eng is not None:
            admin_eng.dispose()


def seed_rutas_extra_y_domingo() -> dict:
    """Agrega rutas faltantes (incluyendo Domingo) y asignaciones activas de hoy sin borrar datos existentes."""
    db, admin_eng = _abrir_sesion_admin()
    try:
        hoy_bo = datetime.now(TZ_BOLIVIA).date()
        ahora_bo = datetime.now(TZ_BOLIVIA)
        dia_hoy = hoy_bo.isoweekday()

        usuarios = db.execute(text("""
            SELECT "IdUsuario", COALESCE("IdSucursal", 1) AS id_sucursal, "IdRol",
                   TRIM(CONCAT("PrimerNombre", ' ', "ApellidoPaterno")) AS nombre
            FROM public."Usuario"
            WHERE "IdEstadoUsuario" = 1
            ORDER BY "IdUsuario"
        """)).mappings().all()
        supervisores_suc = {
            sid: next((u["IdUsuario"] for u in usuarios if u["IdRol"] == 5 and u["id_sucursal"] == sid and "TEST" not in u["nombre"]),
                      next((u["IdUsuario"] for u in usuarios if u["IdRol"] in (3, 5)), usuarios[0]["IdUsuario"]))
            for sid in (1, 2, 3)
        }
        choferes_sucre = [u for u in usuarios if u["IdRol"] == 6 and u["id_sucursal"] == 1 and "TEST" not in u["nombre"]] or [u for u in usuarios if u["IdRol"] == 6]
        choferes_potosi = [u for u in usuarios if u["IdRol"] == 6 and u["id_sucursal"] == 2 and "TEST" not in u["nombre"]] or choferes_sucre

        zonas_db = db.execute(text('SELECT "IdZonaDistribucion" AS id, "NombreZona" AS nombre, "IdSucursal" AS sid FROM public."ZonaDistribucion" ORDER BY "IdZonaDistribucion"')).mappings().all()
        zona_por_nombre = {z["nombre"]: z for z in zonas_db}
        rutas_existentes = db.execute(text('SELECT "IdRutaDistribucion" AS id, "NombreRuta" AS nombre, "IdZonaDistribucion" AS zid, "IdSucursal" AS sid, COALESCE(dia_semana, "DiaSemana") AS dia FROM public."RutaDistribucion"')).mappings().all()
        ruta_por_nombre = {r["nombre"]: dict(r) for r in rutas_existentes}

        # Puntos de venta aprobados por zona y sucursal
        pvs_aprobados = db.execute(text("""
            SELECT pv."IdPuntoVenta" AS pvid, pv."IdCliente" AS cid, c."IdSucursal" AS sid,
                   c.id_zona_detectada AS zid, pv."Latitud" AS lat, pv."Longitud" AS lng,
                   COALESCE(c."NombreComercial", pv."NombrePuntoVenta") AS nombre
            FROM public."PuntoVenta" pv
            JOIN public."Cliente" c ON pv."IdCliente" = c."IdCliente"
            WHERE pv."Activo" = TRUE AND c."IdEstadoCliente" = 1 AND COALESCE(c.estado_aprobacion_web, 'APROBADO') = 'APROBADO'
            ORDER BY pv."IdPuntoVenta"
        """)).mappings().all()

        rutas_creadas = 0
        paradas_creadas = 0
        for idx, (z_idx, sid, nom, dia, desc) in enumerate(RUTAS_DEF_CATALOGO):
            if nom in ruta_por_nombre:
                continue
            z_nom = ZONAS_DEF_CATALOGO[z_idx][1]
            z_row = zona_por_nombre.get(z_nom) or next((z for z in zonas_db if z["sid"] == sid), None)
            if not z_row:
                continue
            pool_ch = choferes_sucre if sid != 2 else choferes_potosi
            ch_def = pool_ch[idx % len(pool_ch)]["IdUsuario"] if pool_ch else None
            rid = db.execute(text("""
                INSERT INTO public."RutaDistribucion"
                    ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion",
                     "Activa", "IdSucursal", es_asignacion_automatica, id_chofer_por_defecto)
                VALUES (:zid, :nom, :dia, :dia, :desc, TRUE, :sid, :auto, :ch)
                RETURNING "IdRutaDistribucion"
            """), {
                "zid": z_row["id"], "nom": nom, "dia": dia, "desc": desc, "sid": sid,
                "auto": dia in (dia_hoy, 1, 6, 7), "ch": ch_def,
            }).scalar()
            rutas_creadas += 1
            ruta_por_nombre[nom] = {"id": rid, "nombre": nom, "zid": z_row["id"], "sid": sid, "dia": dia}

            candidatos = [p for p in pvs_aprobados if p["zid"] == z_row["id"]]
            if len(candidatos) < 4:
                extras = [p for p in pvs_aprobados if p["sid"] == sid and p not in candidatos]
                candidatos.extend(extras[:4 - len(candidatos)])
            items_prog = json.dumps([
                {"IdPresentacion": 11, "Nombre": "Económico ECN-P20", "Cantidad": 15},
                {"IdPresentacion": 5, "Nombre": "EcoPack ECO-J06", "Cantidad": 6},
            ])
            frec = ["DIARIO", "CADA_2_DIAS", "SEMANAL"][dia % 3]
            for orden, pv in enumerate(candidatos[:5], start=1):
                db.execute(text("""
                    INSERT INTO public."RutaPuntoVenta"
                        ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita", frecuencia_visita, dias_visita, items_programados_json)
                    VALUES (:rid, :pvid, :ord, :frec, :dv, CAST(:items AS jsonb))
                """), {
                    "rid": rid, "pvid": pv["pvid"], "ord": orden, "frec": frec,
                    "dv": str(dia), "items": items_prog,
                })
                paradas_creadas += 1

        # Sincronizar rutas_sugeridas_json en Cliente por zona
        for z_row in zonas_db:
            rutas_z = db.execute(text("""
                SELECT "IdRutaDistribucion" AS id, "NombreRuta" AS nombre, COALESCE(dia_semana, "DiaSemana") AS dia_semana
                FROM public."RutaDistribucion"
                WHERE "IdZonaDistribucion" = :zid AND "Activa" = TRUE
                ORDER BY COALESCE(dia_semana, "DiaSemana"), "IdRutaDistribucion"
            """), {"zid": z_row["id"]}).mappings().all()
            rutas_json = json.dumps([dict(r) for r in rutas_z])
            db.execute(text("""
                UPDATE public."Cliente" SET rutas_sugeridas_json = CAST(:rj AS jsonb)
                WHERE id_zona_detectada = :zid
            """), {"rj": rutas_json, "zid": z_row["id"]})

        # Crear asignaciones operativas de HOY (Domingo) si hoy aún no tiene asignaciones
        asignaciones_hoy_exist = db.execute(
            text('SELECT COUNT(*) FROM public."AsignacionRuta" WHERE "FechaAsignacion" = :hoy'),
            {"hoy": hoy_bo},
        ).scalar() or 0

        asig_creadas = 0
        if asignaciones_hoy_exist == 0:
            rutas_sucre_hoy = [r for r in ruta_por_nombre.values() if r["sid"] == 1 and int(r["dia"] or 0) == dia_hoy]
            rutas_potosi_hoy = [r for r in ruta_por_nombre.values() if r["sid"] == 2 and int(r["dia"] or 0) == dia_hoy]
            specs = []
            if rutas_sucre_hoy:
                specs.extend([
                    (rutas_sucre_hoy[0], choferes_sucre[0], "En Ruta", "EN_RUTA"),
                    (rutas_sucre_hoy[1 % len(rutas_sucre_hoy)], choferes_sucre[1 % len(choferes_sucre)], "En Ruta", "EN_RUTA"),
                    (rutas_sucre_hoy[2 % len(rutas_sucre_hoy)], choferes_sucre[2 % len(choferes_sucre)], "Pendiente", "PENDIENTE"),
                ])
            if rutas_potosi_hoy:
                specs.extend([
                    (rutas_potosi_hoy[0], choferes_potosi[0], "En Ruta", "EN_RUTA"),
                    (rutas_potosi_hoy[1 % len(rutas_potosi_hoy)], choferes_potosi[1 % len(choferes_potosi)], "Pendiente", "PENDIENTE"),
                ])
            placas_demo = ["4821-KLE", "3190-PTX", "5022-LBN", "2940-PTS", "4410-TJA"]
            for i, (r_info, ch, est, est_op) in enumerate(specs):
                aid = db.execute(text("""
                    INSERT INTO public."AsignacionRuta"
                        ("IdRutaDistribucion", "IdUsuarioRepartidor", "FechaAsignacion", "IdUsuarioAsigna",
                         "Estado", "KilometrajeInicial", "Observacion", estado_operativo)
                    VALUES (:rid, :cid, :fec, :uasig, :est, :kmi, :obs, :eop)
                    RETURNING "IdAsignacionRuta"
                """), {
                    "rid": r_info["id"], "cid": ch["IdUsuario"], "fec": hoy_bo,
                    "uasig": supervisores_suc[r_info["sid"]], "est": est,
                    "kmi": 45300 + i * 95,
                    "obs": f"Despacho dominical programado ({placas_demo[i % len(placas_demo)]})",
                    "eop": est_op,
                }).scalar()
                asig_creadas += 1

                p0 = next((p for p in pvs_aprobados if p["zid"] == r_info["zid"]), None) or {"lat": -19.0478 if r_info["sid"] == 1 else -19.5886, "lng": -65.2596 if r_info["sid"] == 1 else -65.7536, "nombre": "Centro"}
                total_p = db.execute(text('SELECT COUNT(*) FROM public."RutaPuntoVenta" WHERE "IdRutaDistribucion" = :rid'), {"rid": r_info["id"]}).scalar() or 4
                db.execute(text("""
                    INSERT INTO public."TrackingChofer"
                        ("IdUsuarioRepartidor", "IdAsignacionRuta", "Latitud", "Longitud", "Velocidad",
                         "Bateria", "EstadoMovimiento", "DireccionAproximada", "ParadaActual", "TotalParadas",
                         "ParadasCompletadas", "MontoCobradoTotal", "UltimaActualizacion")
                    VALUES (:cid, :aid, :lat, :lng, :vel, :bat, :emov, :dir, 1, :tp, :pc, 0, :uact)
                    ON CONFLICT ("IdUsuarioRepartidor") DO UPDATE SET
                        "IdAsignacionRuta" = EXCLUDED."IdAsignacionRuta",
                        "Latitud" = EXCLUDED."Latitud",
                        "Longitud" = EXCLUDED."Longitud",
                        "Velocidad" = EXCLUDED."Velocidad",
                        "Bateria" = EXCLUDED."Bateria",
                        "EstadoMovimiento" = EXCLUDED."EstadoMovimiento",
                        "DireccionAproximada" = EXCLUDED."DireccionAproximada",
                        "TotalParadas" = EXCLUDED."TotalParadas",
                        "ParadasCompletadas" = EXCLUDED."ParadasCompletadas",
                        "UltimaActualizacion" = EXCLUDED."UltimaActualizacion"
                """), {
                    "cid": ch["IdUsuario"], "aid": aid,
                    "lat": round(float(p0["lat"]) + 0.001, 6), "lng": round(float(p0["lng"]) - 0.0008, 6),
                    "vel": 22.0 if est == "En Ruta" else 0.0, "bat": 88 - i * 3,
                    "emov": "EN_MOVIMIENTO" if est == "En Ruta" else "DETENIDO",
                    "dir": f"En ruta cerca de {p0['nombre']}", "tp": total_p,
                    "pc": 1 if est == "En Ruta" else 0,
                    "uact": ahora_bo - timedelta(minutes=2 + i),
                })

                if i < 2:
                    sid_sol = db.execute(text("""
                        INSERT INTO public.solicitud_carga_camion
                            (id_asignacion_ruta, id_chofer, estado, observacion_chofer, fecha_solicitud)
                        VALUES (:aid, :cid, 'PENDIENTE', :obs, :fs)
                        RETURNING id_solicitud
                    """), {
                        "aid": aid, "cid": ch["IdUsuario"],
                        "obs": f"Carga de reposición para {r_info['nombre']}",
                        "fs": ahora_bo - timedelta(minutes=15 + i * 5),
                    }).scalar()
                    db.execute(text("""
                        INSERT INTO public.detalle_solicitud_carga_camion
                            (id_solicitud, id_presentacion, stock_remanente, stock_adicional_solicitado, observacion)
                        VALUES (:sid, 11, 20, 50, 'Reposición urgente'), (:sid, 5, 10, 25, 'Stock de respaldo')
                    """), {"sid": sid_sol})

        _sync_all_sequences(db)
        db.commit()
        return {
            "rutas_nuevas": rutas_creadas,
            "paradas_nuevas": paradas_creadas,
            "asignaciones_hoy_creadas": asig_creadas,
            "total_rutas_activas": len(ruta_por_nombre),
            "dia_hoy": dia_hoy,
        }
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
        if admin_eng is not None:
            admin_eng.dispose()


def enriquecer_paradas_con_productos_variados() -> dict:
    """Actualiza TODAS las paradas de RutaPuntoVenta en BD con productos distintos por día/parada y precios vigentes."""
    db, admin_eng = _abrir_sesion_admin()
    try:
        precios_rows = db.execute(text("""
            SELECT COALESCE("IdSucursal", 1) AS sid, "IdPresentacion" AS pid, "PrecioUnitario" AS pv
            FROM public."PrecioProducto"
            WHERE "Activo" = TRUE
        """)).mappings().all()
        precios_map = {(int(r["sid"]), int(r["pid"])): float(r["pv"] or 0.0) for r in precios_rows}

        paradas = db.execute(text("""
            SELECT rpv."IdRutaPuntoVenta" AS id_rpv,
                   rpv."IdRutaDistribucion" AS rid,
                   rpv."OrdenVisita" AS orden,
                   COALESCE(r.dia_semana, r."DiaSemana", 1) AS dia,
                   COALESCE(r."IdSucursal", 1) AS sid
            FROM public."RutaPuntoVenta" rpv
            JOIN public."RutaDistribucion" r ON rpv."IdRutaDistribucion" = r."IdRutaDistribucion"
            ORDER BY rpv."IdRutaDistribucion", rpv."OrdenVisita"
        """)).mappings().all()

        actualizadas = 0
        for p in paradas:
            items = _generar_items_programados_variados(
                int(p["dia"]), int(p["orden"] or 1), int(p["rid"]), int(p["sid"]), precios_map
            )
            db.execute(
                text('UPDATE public."RutaPuntoVenta" SET items_programados_json = CAST(:it AS jsonb) WHERE "IdRutaPuntoVenta" = :id'),
                {"it": json.dumps(items, ensure_ascii=False), "id": p["id_rpv"]},
            )
            actualizadas += 1

        db.commit()
        return {"paradas_actualizadas": actualizadas}
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
        if admin_eng is not None:
            admin_eng.dispose()


if __name__ == "__main__":
    if "--enriquecer-paradas" in sys.argv:
        res = enriquecer_paradas_con_productos_variados()
        print("=== PARADAS ENRIQUECIDAS CON PRODUCTOS VARIADOS ===")
    elif "--solo-rutas-domingo" in sys.argv:
        res = seed_rutas_extra_y_domingo()
        print("=== RUTAS EXTRA Y DOMINGO INSERTADAS ===")
    else:
        res = seed_todo_realista()
        print("=== SEED DE PRODUCCION REALISTA COMPLETADO ===")
    for k, v in res.items():
        print(f"  {k}: {v}")
