"""
Seeder base idempotente para Papelera Blanquita.

Restaura los catálogos esenciales del sistema después de limpiar la base de datos:
- Sucursales (Sucre, Potosí, Tarija)
- Roles del sistema
- Estados (Usuario, Cliente, Pedido, Cuenta por Cobrar, Apertura de Caja)
- Cajas principales por sucursal
- Categorías base de movimientos de caja
- Configuración laboral (Bolivia)
- Turnos base de trabajo

Es 100 % idempotente (puede ejecutarse múltiples veces sin duplicar ni sobrescribir datos).
Respeta estrictamente la Zona Protegida: no toca tablas ni esquemas de planta/producción.

Uso:
    cd Blanquita-Backend
    .\\.venv\\Scripts\\python.exe -m app.cli.seed_base
"""

from datetime import time
from sqlalchemy import text
from app.Config.supabase import SessionLocal


SUCURSALES_BASE = [
    (1, "Sucursal Central Sucre", "Sucre", "Av. Jaime Mendoza #450", "46412345", True),
    (2, "Sucursal Potosí", "Potosí", "Calle Bolívar #120", "26212345", True),
    (3, "Sucursal Tarija", "Tarija", "Av. Las Américas #210", "46612345", True),
]

ROLES_BASE = [
    (1, "Operador", "Personal encargado de registrar movimientos de materia prima y producción"),
    (2, "Líder de Inventario y Producción", "Encargado de validar los ajustes/movimientos de inventario y producción"),
    (3, "Gerente General", "Acceso total a dashboards, reportes ejecutivos, aprobaciones y configuración del sistema"),
    (4, "Contador", "Gestión de tesorería, caja, cuentas por cobrar, planillas y conciliaciones contables"),
    (5, "Supervisor", "Supervisión de logística, monitoreo de rutas, auditoría y desempeño de repartidores"),
    (6, "Agente de Reparto", "Registro de pedidos/ventas en ruta, cobros y sincronización móvil"),
]

ESTADOS_USUARIO_BASE = [
    (1, "Activo", "Usuario habilitado para operar el sistema"),
    (2, "Inactivo", "Usuario deshabilitado temporalmente"),
    (3, "Suspendido", "Usuario bloqueado por incumplimiento de políticas"),
]

ESTADOS_CLIENTE_BASE = [
    (1, "Activo"),
    (2, "Inactivo"),
    (3, "Bloqueado por Mora"),
]

ESTADOS_PEDIDO_BASE = [
    (1, "Pendiente"),
    (2, "En Camino"),
    (3, "Entregado"),
    (4, "Cancelado"),
    (5, "Parcialmente Entregado"),
]

ESTADOS_CUENTA_COBRAR_BASE = [
    (1, "Vigente"),
    (2, "Vencida"),
    (3, "Pagada"),
    (4, "Bloqueada"),
    (5, "Anulada"),
]

ESTADOS_APERTURA_CAJA_BASE = [
    (1, "Abierta"),
    (2, "Cerrada"),
    (3, "Cerrada con Diferencia"),
]

CAJAS_BASE = [
    (1, "Caja Principal Planta", "Caja central en planta de producción para ingresos y egresos diarios", True, 1),
    (2, "Caja Sucursal Potosí", "Caja operativa comercial en sucursal Potosí", True, 2),
    (3, "Caja Sucursal Tarija", "Caja operativa comercial en sucursal Tarija", True, 3),
]

CATEGORIAS_CAJA_BASE = [
    (1, "Ingreso por Venta Directa", "Ingreso", "Cobro inmediato por venta en planta o ruta"),
    (2, "Ingreso por Cobro de Crédito", "Ingreso", "Abono o liquidación de cuenta por cobrar"),
    (3, "Ingreso por Rendición de Ruta", "Ingreso", "Dinero en efectivo liquidado por repartidor al cerrar ruta"),
    (4, "Ingreso Extraordinario", "Ingreso", "Otros ingresos no clasificados"),
    (5, "Egreso a Proveedor", "Egreso", "Pago a proveedores de materia prima o insumos"),
    (6, "Egreso Operativo", "Egreso", "Gastos operativos menores de planta y distribución"),
    (7, "Egreso Nómina", "Egreso", "Pago de sueldos y salarios"),
    (8, "Egreso Extraordinario", "Egreso", "Otros egresos no clasificados"),
    (9, "Depósito Bancario (BMSC)", "Egreso", "Efectivo de caja depositado en Banco Mercantil Santa Cruz"),
    (10, "Depósito Bancario (BNB)", "Egreso", "Efectivo de caja depositado en Banco BNB"),
    (11, "Compra de dólar", "Egreso", "Salida de caja para adquisición de divisas / giro a proveedores exteriores"),
    (12, "Combustible y Lubricantes", "Egreso", "Compra de gasolina/diésel para camiones de distribución y reparto"),
    (13, "Compra de materiales", "Egreso", "Adquisición de insumos menores, cintas, materiales operativos"),
    (14, "Flete y Transporte", "Egreso", "Fletes de transporte interdepartamental y encomiendas pesadas"),
    (15, "Encomiendas", "Egreso", "Envíos y recepción de paquetes y sobres"),
]

CONFIGURACION_LABORAL_BASE = [
    ("ToleranciaAtrasoMinutos", 10, "Máximo de minutos de tolerancia antes de computar atraso"),
    ("RecargoHoraExtraPorcentaje", 0, "Porcentaje de recargo sobre hora extra (0% = hora simple 1.0x; 100% = 2.0x Art. 55 LGT)"),
    ("SalarioMinimoNacional", 2500, "Salario mínimo nacional vigente en BOB"),
    ("DiasVacacionesPrimerAnio", 15, "Días hábiles de vacación primer año - Art. 44 LGT"),
    ("DiasBloqueoMora", 30, "Días de mora máximos antes de bloquear crédito y ventas futuras al cliente (30 días)"),
    ("PorcentajeAporteAFPGestora", 12.71, "Total aporte laboral Gestora Pública (10% + 1.71% + 0.5% + 0.5% = 12.71%; Externos 0%)"),
    ("DiasMesComercial", 30, "Días base del mes comercial para cálculo de haber diario (Haber / 30)"),
    ("HorasJornadaDiaria", 8, "Horas de jornada diaria para valor hora ((Haber / 30) / 8 = Haber / 240)"),
    ("PorcentajeAporteAFPVejez", 10.0, "Aporte Vejez AFP / Gestora Pública (Personal Interno Asegurado)"),
    ("PorcentajeRiesgoComun", 1.71, "Riesgo Común AFP / Gestora Pública (Personal Interno Asegurado)"),
    ("PorcentajeComisionAFP", 0.5, "Comisión AFP / Gestora Pública (Personal Interno Asegurado)"),
    ("PorcentajeAporteSolidario", 0.5, "Aporte Solidario Laboral (Personal Interno Asegurado)"),
    ("AfpAplicaSobreHorasExtras", 0, "0 = AFP solo sobre Haber Ganado; 1 = AFP sobre Total Ganado incluyendo horas extras"),
]

TURNOS_BASE = [
    (1, "Mañana", time(6, 0), time(11, 59, 59), "Turno regular, el más habitual (entra 06:00, suele extenderse hasta las 15:00)", None, None),
    (2, "Tarde", time(12, 0), time(17, 59, 59), "Segundo turno regular, poco frecuente", None, None),
    (3, "Horas Extra", time(18, 0), time(5, 59, 59), "Extensión del turno mañana para completar 8 horas", None, None),
    (4, "Rebobinado Mañana", time(6, 0), time(15, 0), "Turno habitual planta rebobinado (8 hrs + 1 hr refrigerio)", "Rebobinado", "#0284c7"),
    (5, "Servilletas Mañana", time(7, 30), time(15, 30), "Turno habitual en área servilletas", "Servilletas", "#059669"),
    (6, "Horas Extras Rebobinado", time(15, 0), time(19, 0), "Extensión de jornada laboral para alta demanda", "Rebobinado", "#d97706"),
    (7, "Turno Tarde General", time(13, 30), time(21, 30), "Turno vespertino para despacho o producción", "General", "#7c3aed"),
]


def _sync_sequence(db, table_sql: str, id_col: str) -> None:
    """Sincroniza la secuencia serial/identity de una tabla tras insertar IDs explícitos."""
    try:
        seq = db.execute(
            text("SELECT pg_get_serial_sequence(:tbl, :col)"),
            {"tbl": table_sql, "col": id_col},
        ).scalar()
        if seq:
            db.execute(
                text(
                    f'SELECT setval(:seq, COALESCE((SELECT MAX("{id_col}") FROM {table_sql}), 1), true)'
                ),
                {"seq": seq},
            )
    except Exception:
        db.rollback()


def ejecutar_seed_base() -> dict:
    db = SessionLocal()
    resumen = {}
    try:
        # 1. Sucursales
        n = 0
        for sid, nombre, ciudad, direccion, telefono, activa in SUCURSALES_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public.sucursales (id, nombre, ciudad, direccion, telefono, activa)
                    VALUES (:id, :nombre, :ciudad, :direccion, :telefono, :activa)
                    ON CONFLICT (id) DO NOTHING
                """),
                {"id": sid, "nombre": nombre, "ciudad": ciudad, "direccion": direccion, "telefono": telefono, "activa": activa},
            )
            n += res.rowcount or 0
        resumen["sucursales_insertadas"] = n
        db.commit()
        _sync_sequence(db, "public.sucursales", "id")

        # 2. Roles
        n = 0
        for rid, nombre, desc in ROLES_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."Rol" ("IdRol", "NombreRol", "Descripcion")
                    VALUES (:id, :nombre, :desc)
                    ON CONFLICT ("IdRol") DO NOTHING
                """),
                {"id": rid, "nombre": nombre, "desc": desc},
            )
            n += res.rowcount or 0
        resumen["roles_insertados"] = n

        # 3. EstadoUsuario
        n = 0
        for eid, nombre, desc in ESTADOS_USUARIO_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."EstadoUsuario" ("IdEstadoUsuario", "NombreEstadoUsuario", "DescripcionEstadoUsuario")
                    VALUES (:id, :nombre, :desc)
                    ON CONFLICT ("IdEstadoUsuario") DO NOTHING
                """),
                {"id": eid, "nombre": nombre, "desc": desc},
            )
            n += res.rowcount or 0
        resumen["estados_usuario_insertados"] = n

        # 4. EstadoCliente
        n = 0
        for eid, nombre in ESTADOS_CLIENTE_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."EstadoCliente" ("IdEstadoCliente", "NombreEstado")
                    VALUES (:id, :nombre)
                    ON CONFLICT ("IdEstadoCliente") DO NOTHING
                """),
                {"id": eid, "nombre": nombre},
            )
            n += res.rowcount or 0
        resumen["estados_cliente_insertados"] = n

        # 5. EstadoPedido
        n = 0
        for eid, nombre in ESTADOS_PEDIDO_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."EstadoPedido" ("IdEstadoPedido", "NombreEstado")
                    VALUES (:id, :nombre)
                    ON CONFLICT ("IdEstadoPedido") DO NOTHING
                """),
                {"id": eid, "nombre": nombre},
            )
            n += res.rowcount or 0
        resumen["estados_pedido_insertados"] = n

        # 6. EstadoCuentaCobrar
        n = 0
        for eid, nombre in ESTADOS_CUENTA_COBRAR_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."EstadoCuentaCobrar" ("IdEstadoCuentaCobrar", "NombreEstado")
                    VALUES (:id, :nombre)
                    ON CONFLICT ("IdEstadoCuentaCobrar") DO NOTHING
                """),
                {"id": eid, "nombre": nombre},
            )
            n += res.rowcount or 0
        resumen["estados_cxc_insertados"] = n

        # 7. EstadoAperturaCaja
        n = 0
        for eid, nombre in ESTADOS_APERTURA_CAJA_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."EstadoAperturaCaja" ("IdEstadoAperturaCaja", "NombreEstado")
                    VALUES (:id, :nombre)
                    ON CONFLICT ("IdEstadoAperturaCaja") DO NOTHING
                """),
                {"id": eid, "nombre": nombre},
            )
            n += res.rowcount or 0
        resumen["estados_caja_insertados"] = n

        # 8. Cajas por sucursal
        n = 0
        for cid, nombre, desc, activa, id_suc in CAJAS_BASE:
            existe = db.execute(
                text('SELECT 1 FROM public."Caja" WHERE "IdCaja" = :id OR "IdSucursal" = :sid LIMIT 1'),
                {"id": cid, "sid": id_suc},
            ).fetchone()
            if not existe:
                db.execute(
                    text("""
                        INSERT INTO public."Caja" ("IdCaja", "NombreCaja", "Descripcion", "Activa", "IdSucursal")
                        VALUES (:id, :nombre, :desc, :activa, :sid)
                        ON CONFLICT ("IdCaja") DO NOTHING
                    """),
                    {"id": cid, "nombre": nombre, "desc": desc, "activa": activa, "sid": id_suc},
                )
                n += 1
        resumen["cajas_insertadas"] = n

        # 9. Categorías base de movimiento de caja
        n = 0
        for cid, nombre, tipo, desc in CATEGORIAS_CAJA_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."CategoriaMovimientoCaja"
                        ("IdCategoriaMovimientoCaja", "NombreCategoria", "TipoMovimiento", "Descripcion")
                    VALUES (:id, :nombre, :tipo, :desc)
                    ON CONFLICT ("IdCategoriaMovimientoCaja") DO NOTHING
                """),
                {"id": cid, "nombre": nombre, "tipo": tipo, "desc": desc},
            )
            n += res.rowcount or 0
        resumen["categorias_caja_insertadas"] = n

        # 10. Configuración laboral (Bolivia)
        n = 0
        for param, val, desc in CONFIGURACION_LABORAL_BASE:
            existe = db.execute(
                text('SELECT 1 FROM public."ConfiguracionLaboral" WHERE "Parametro" = :p LIMIT 1'),
                {"p": param},
            ).fetchone()
            if not existe:
                db.execute(
                    text("""
                        INSERT INTO public."ConfiguracionLaboral" ("Parametro", "Valor", "Descripcion")
                        VALUES (:p, :v, :d)
                    """),
                    {"p": param, "v": val, "d": desc},
                )
                n += 1
        resumen["configuracion_laboral_insertada"] = n

        # 11. Turnos base
        n = 0
        for tid, nombre, h_ini, h_fin, desc, area, color in TURNOS_BASE:
            res = db.execute(
                text("""
                    INSERT INTO public."Turno"
                        ("IdTurno", "NombreTurno", "HoraInicio", "HoraFin", "DescripcionTurno", "Area", "Color")
                    VALUES (:id, :nombre, :h_ini, :h_fin, :desc, :area, :color)
                    ON CONFLICT ("IdTurno") DO NOTHING
                """),
                {"id": tid, "nombre": nombre, "h_ini": h_ini, "h_fin": h_fin, "desc": desc, "area": area, "color": color},
            )
            n += res.rowcount or 0
        resumen["turnos_insertados"] = n

        db.commit()

        # Sincronizar secuencias para evitar colisiones en futuros INSERTs
        for tbl, col in [
            ('public."Rol"', "IdRol"),
            ('public."EstadoUsuario"', "IdEstadoUsuario"),
            ('public."EstadoCliente"', "IdEstadoCliente"),
            ('public."EstadoPedido"', "IdEstadoPedido"),
            ('public."EstadoCuentaCobrar"', "IdEstadoCuentaCobrar"),
            ('public."EstadoAperturaCaja"', "IdEstadoAperturaCaja"),
            ('public."Caja"', "IdCaja"),
            ('public."CategoriaMovimientoCaja"', "IdCategoriaMovimientoCaja"),
            ('public."ConfiguracionLaboral"', "IdConfiguracionLaboral"),
            ('public."Turno"', "IdTurno"),
        ]:
            _sync_sequence(db, tbl, col)
        db.commit()

        return resumen
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    resultado = ejecutar_seed_base()
    print("=== SEED BASE COMPLETADO ===")
    for k, v in resultado.items():
        print(f"  {k}: {v}")
