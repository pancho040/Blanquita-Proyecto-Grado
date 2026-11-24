from app.Config.supabase import get_db
from sqlalchemy import text
from decimal import Decimal

db = next(get_db())

# 1. PLANILLA: Tomar Planilla #2 (que tiene detalles reales en DetallePlanilla) y #32
for id_plan in [2, 32]:
    print(f"\n=======================================================")
    print(f"DEMOSTRACIÓN SQL: PLANILLA #{id_plan}")
    print(f"=======================================================")
    q_plan = text("""
        SELECT p."IdPlanilla", p."TotalSueldoBruto", p."TotalDeducciones", p."TotalLiquido", p."Aprobada"
        FROM public."Planilla" p
        WHERE p."IdPlanilla" = :id;
    """)
    r_plan = db.execute(q_plan, {"id": id_plan}).mappings().first()
    print("Fila 'Planilla' en BD:", dict(r_plan) if r_plan else "No encontrada")

    q_det = text("""
        SELECT COALESCE(r."NombreRol", 'Personal') as area,
               COUNT(dp."IdUsuario") as personal,
               SUM(dp."TotalGanado") as total_ganado,
               SUM(dp."TotalDescuento") as total_descuentos,
               SUM(dp."LiquidoPagable") as liquido_pagable
        FROM public."DetallePlanilla" dp
        LEFT JOIN public."Usuario" u ON dp."IdUsuario" = u."IdUsuario"
        LEFT JOIN public."Rol" r ON u."IdRol" = r."IdRol"
        WHERE dp."IdPlanilla" = :id
        GROUP BY r."NombreRol";
    """)
    r_dets = db.execute(q_det, {"id": id_plan}).mappings().all()
    print(f"DetallePlanilla ({len(r_dets)} áreas agrupadas):")
    for d in r_dets:
        print(f" - {d['area']}: Personal={d['personal']}, Líquido Pagable=Bs. {d['liquido_pagable']}")

# 2. FLUJO_CAJA: Periodo 2026-10-10 al 2026-11-10
print(f"\n=======================================================")
print(f"DEMOSTRACIÓN SQL: FLUJO DE CAJA (2026-10-10 al 2026-11-10)")
print(f"=======================================================")
q_flujo = text("""
    SELECT c."TipoMovimiento",
           SUM(m."Monto") as total_tipo
    FROM public."MovimientoCaja" m
    JOIN public."CategoriaMovimientoCaja" c ON m."IdCategoriaMovimientoCaja" = c."IdCategoriaMovimientoCaja"
    WHERE m."Anulado" = false
      AND DATE(m."FechaMovimiento") >= '2026-10-10'
      AND DATE(m."FechaMovimiento") <= '2026-11-10'
    GROUP BY c."TipoMovimiento";
""")
r_flujo = db.execute(q_flujo).mappings().all()
ingresos = Decimal('0.00')
egresos = Decimal('0.00')
for f in r_flujo:
    if f["TipoMovimiento"] == "Ingreso":
        ingresos = f["total_tipo"]
    elif f["TipoMovimiento"] == "Egreso":
        egresos = f["total_tipo"]

neto = ingresos - egresos
print(f"SQL Total Ingresos: Bs. {ingresos}")
print(f"SQL Total Egresos : Bs. {egresos}")
print(f"SQL Flujo Neto    : Bs. {neto}")

q_cat = text("""
    SELECT c."NombreCategoria", c."TipoMovimiento", SUM(m."Monto") as total
    FROM public."MovimientoCaja" m
    JOIN public."CategoriaMovimientoCaja" c ON m."IdCategoriaMovimientoCaja" = c."IdCategoriaMovimientoCaja"
    WHERE m."Anulado" = false
      AND DATE(m."FechaMovimiento") >= '2026-10-10'
      AND DATE(m."FechaMovimiento") <= '2026-11-10'
    GROUP BY c."NombreCategoria", c."TipoMovimiento"
    ORDER BY c."TipoMovimiento" DESC, total DESC
    LIMIT 6;
""")
r_cat = db.execute(q_cat).mappings().all()
print("\nTop Categorías de Movimientos:")
for c in r_cat:
    print(f" - [{c['TipoMovimiento']}] {c['NombreCategoria']}: Bs. {c['total']}")
