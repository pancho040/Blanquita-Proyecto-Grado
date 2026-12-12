import csv
import io
import json
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.cache import memory_cache
from app.utils.fechas import fecha_actual_bolivia


def _resolver_rango(
    fecha_inicio: Optional[date],
    fecha_fin: Optional[date],
    dias_default: int = 30,
) -> Tuple[date, date, date, date]:
    hoy = fecha_actual_bolivia()
    f_fin = fecha_fin or hoy
    f_ini = fecha_inicio or (f_fin - timedelta(days=dias_default - 1))
    if f_ini > f_fin:
        f_ini, f_fin = f_fin, f_ini
    span = (f_fin - f_ini).days + 1
    prev_fin = f_ini - timedelta(days=1)
    prev_ini = prev_fin - timedelta(days=span - 1)
    return f_ini, f_fin, prev_ini, prev_fin


def _variacion_pct(actual: float, anterior: float) -> Optional[float]:
    if anterior is None or anterior == 0:
        return None if actual == 0 else 100.0
    return round(((actual - anterior) / abs(anterior)) * 100.0, 1)


def _as_dict(val: Any) -> Dict[str, Any]:
    if isinstance(val, dict):
        return val
    if isinstance(val, str):
        return json.loads(val)
    return {}


class GerenciaAnalyticsService:
    """
    Servicio de analitica gerencial consolidada sobre las vistas SQL (vw_*).
    Cada pestana del Panel Gerencial se resuelve en 1 sola consulta CTE contra PostgreSQL
    + cache en memoria TTL 60s.
    """

    TTL_SEGUNDOS = 60

    def __init__(self, db: Session):
        self.db = db
        self.last_cache_hit = False

    # =========================================================================
    # 1. RESUMEN EJECUTIVO (1 sola consulta SQL con CTEs)
    # =========================================================================
    def obtener_resumen(
        self,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        f_ini, f_fin, p_ini, p_fin = _resolver_rango(fecha_inicio, fecha_fin, 30)
        cache_key = f"gerencia:analitica:resumen:{id_sucursal or 'todas'}:{f_ini}:{f_fin}"
        if not force_refresh:
            cached = memory_cache.get(cache_key)
            if cached is not None:
                self.last_cache_hit = True
                return cached
        self.last_cache_hit = False

        sql = text("""
            WITH
            sucs AS (
                SELECT id, nombre, ciudad
                FROM public.sucursales
                WHERE COALESCE(activa, true) = true
                ORDER BY id
            ),
            v_cur AS (
                SELECT
                    COALESCE(SUM(venta_neta), 0) AS ventas_netas,
                    COALESCE(SUM(cobrado), 0) AS cobrado_ventas,
                    COALESCE(SUM(cantidad_notas), 0) AS cantidad_notas,
                    COALESCE(SUM(monto_efectivo), 0) AS monto_efectivo,
                    COALESCE(SUM(monto_qr), 0) AS monto_qr,
                    COALESCE(SUM(monto_credito), 0) AS monto_credito
                FROM public.vw_ventas_diarias_sucursal
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            v_prev AS (
                SELECT
                    COALESCE(SUM(venta_neta), 0) AS ventas_netas,
                    COALESCE(SUM(cobrado), 0) AS cobrado_ventas
                FROM public.vw_ventas_diarias_sucursal
                WHERE fecha BETWEEN :p_ini AND :p_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            flujo_cur AS (
                SELECT
                    COALESCE(SUM(CASE WHEN tipo_movimiento = 'Ingreso' THEN monto_total ELSE 0 END), 0) AS ingresos,
                    COALESCE(SUM(CASE WHEN tipo_movimiento = 'Egreso' THEN monto_total ELSE 0 END), 0) AS egresos
                FROM public.vw_flujo_caja_categorias
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            flujo_prev AS (
                SELECT
                    COALESCE(SUM(CASE WHEN tipo_movimiento = 'Ingreso' THEN monto_total ELSE 0 END), 0) AS ingresos,
                    COALESCE(SUM(CASE WHEN tipo_movimiento = 'Egreso' THEN monto_total ELSE 0 END), 0) AS egresos
                FROM public.vw_flujo_caja_categorias
                WHERE fecha BETWEEN :p_ini AND :p_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            bancos_agg AS (
                SELECT
                    COALESCE(SUM(CASE WHEN COALESCE("Moneda", 'BOB') = 'BOB' THEN "SaldoActual" ELSE 0 END), 0) AS bob,
                    COALESCE(SUM(CASE WHEN "Moneda" = 'USD' THEN "SaldoActual" ELSE 0 END), 0) AS usd,
                    COALESCE(json_agg(json_build_object(
                        'id', "IdCuentaBancaria",
                        'banco', "NombreBanco",
                        'sigla', COALESCE("Sigla", "NombreBanco"),
                        'moneda', COALESCE("Moneda", 'BOB'),
                        'saldo', COALESCE("SaldoActual", 0)
                    ) ORDER BY "IdCuentaBancaria"), '[]'::json) AS detalle
                FROM public."CuentaBancariaEmpresa"
                WHERE COALESCE("Activa", true) = true
            ),
            caja_agg AS (
                SELECT
                    COALESCE(SUM(COALESCE(acc."SaldoTeorico", acc."SaldoInicial", 0)), 0) AS saldo_caja,
                    COUNT(*) AS cajas_abiertas
                FROM public."AperturaCierreCaja" acc
                LEFT JOIN public."Caja" c ON c."IdCaja" = acc."IdCaja"
                WHERE acc."FechaCierre" IS NULL
                  AND (:sid IS NULL OR COALESCE(c."IdSucursal", 1) = :sid)
            ),
            cartera_agg AS (
                SELECT
                    COALESCE(SUM(saldo_pendiente), 0) AS total_pendiente,
                    COALESCE(SUM(CASE WHEN en_mora THEN saldo_pendiente ELSE 0 END), 0) AS total_mora,
                    COUNT(*) FILTER (WHERE en_mora) AS cuentas_mora,
                    COUNT(DISTINCT id_cliente) FILTER (WHERE en_mora) AS clientes_mora
                FROM public.vw_cartera_aging_sucursal
                WHERE (:sid IS NULL OR id_sucursal = :sid)
            ),
            cxp_agg AS (
                SELECT
                    COALESCE(SUM(saldo_pendiente), 0) AS total_pendiente,
                    COUNT(*) FILTER (WHERE vencida_30d) AS facturas_vencidas
                FROM public.vw_cxp_proveedores_resumen
                WHERE saldo_pendiente > 0
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            log_cur AS (
                SELECT
                    COUNT(*) AS total_rutas,
                    COUNT(*) FILTER (WHERE UPPER(estado_ruta) IN ('COMPLETADA', 'FINALIZADA', 'CERRADA')) AS completadas,
                    COALESCE(SUM(cobrado_ruta), 0) AS cobrado_rutas,
                    COALESCE(SUM(monto_faltante), 0) AS faltantes
                FROM public.vw_logistica_rendimiento_diario
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            serie_fechas AS (
                SELECT d::date AS fecha
                FROM generate_series(CAST(:f_ini AS date), CAST(:f_fin AS date), interval '1 day') d
            ),
            serie_diaria AS (
                SELECT
                    sf.fecha,
                    COALESCE(v.venta_neta, 0) AS ventas,
                    COALESCE(f.ingresos, 0) AS ingresos,
                    COALESCE(f.egresos, 0) AS egresos
                FROM serie_fechas sf
                LEFT JOIN (
                    SELECT fecha, SUM(venta_neta) AS venta_neta
                    FROM public.vw_ventas_diarias_sucursal
                    WHERE fecha BETWEEN :f_ini AND :f_fin
                      AND (:sid IS NULL OR id_sucursal = :sid)
                    GROUP BY fecha
                ) v ON v.fecha = sf.fecha
                LEFT JOIN (
                    SELECT
                        fecha,
                        SUM(CASE WHEN tipo_movimiento = 'Ingreso' THEN monto_total ELSE 0 END) AS ingresos,
                        SUM(CASE WHEN tipo_movimiento = 'Egreso' THEN monto_total ELSE 0 END) AS egresos
                    FROM public.vw_flujo_caja_categorias
                    WHERE fecha BETWEEN :f_ini AND :f_fin
                      AND (:sid IS NULL OR id_sucursal = :sid)
                    GROUP BY fecha
                ) f ON f.fecha = sf.fecha
                ORDER BY sf.fecha
            ),
            comp_suc AS (
                SELECT
                    s.id AS id_sucursal,
                    s.nombre,
                    s.ciudad,
                    COALESCE(v.ventas, 0) AS ventas,
                    COALESCE(v.cobrado, 0) AS cobrado,
                    COALESCE(v.notas, 0) AS notas,
                    COALESCE(cc.pendiente, 0) AS cartera_pendiente,
                    COALESCE(cc.mora, 0) AS cartera_mora,
                    COALESCE(lg.rutas, 0) AS rutas
                FROM sucs s
                LEFT JOIN (
                    SELECT id_sucursal, SUM(venta_neta) AS ventas, SUM(cobrado) AS cobrado, SUM(cantidad_notas) AS notas
                    FROM public.vw_ventas_diarias_sucursal
                    WHERE fecha BETWEEN :f_ini AND :f_fin
                    GROUP BY id_sucursal
                ) v ON v.id_sucursal = s.id
                LEFT JOIN (
                    SELECT id_sucursal, SUM(saldo_pendiente) AS pendiente, SUM(CASE WHEN en_mora THEN saldo_pendiente ELSE 0 END) AS mora
                    FROM public.vw_cartera_aging_sucursal
                    GROUP BY id_sucursal
                ) cc ON cc.id_sucursal = s.id
                LEFT JOIN (
                    SELECT id_sucursal, COUNT(*) AS rutas
                    FROM public.vw_logistica_rendimiento_diario
                    WHERE fecha BETWEEN :f_ini AND :f_fin
                    GROUP BY id_sucursal
                ) lg ON lg.id_sucursal = s.id
                ORDER BY v.ventas DESC NULLS LAST, s.id
            ),
            audit_rec AS (
                SELECT
                    a."IdAuditLog" AS id,
                    a."Accion" AS accion,
                    a."TablaAfectada" AS tabla,
                    a."FechaHora" AS fecha_hora,
                    COALESCE(a."Detalle", '') AS detalle,
                    TRIM(COALESCE(u."PrimerNombre", '') || ' ' || COALESCE(u."ApellidoPaterno", '')) AS usuario
                FROM public."AuditLog" a
                LEFT JOIN public."Usuario" u ON u."IdUsuario" = a."IdUsuario"
                WHERE (:sid IS NULL OR u."IdSucursal" = :sid)
                ORDER BY a."FechaHora" DESC
                LIMIT 8
            ),
            vales_pend AS (
                SELECT COUNT(*) AS cantidad, COALESCE(SUM("MontoSolicitado"), 0) AS monto
                FROM public."SolicitudCajaChica"
                WHERE UPPER(COALESCE("Estado", '')) IN ('PENDIENTE', 'SOLICITADO', 'EN_REVISION')
                  AND (:sid IS NULL OR COALESCE("IdSucursal", 1) = :sid)
            )
            SELECT json_build_object(
                'sucursales', (SELECT COALESCE(json_agg(row_to_json(sucs)), '[]'::json) FROM sucs),
                'v_cur', (SELECT row_to_json(v_cur) FROM v_cur),
                'v_prev', (SELECT row_to_json(v_prev) FROM v_prev),
                'flujo_cur', (SELECT row_to_json(flujo_cur) FROM flujo_cur),
                'flujo_prev', (SELECT row_to_json(flujo_prev) FROM flujo_prev),
                'bancos', (SELECT row_to_json(bancos_agg) FROM bancos_agg),
                'caja', (SELECT row_to_json(caja_agg) FROM caja_agg),
                'cartera', (SELECT row_to_json(cartera_agg) FROM cartera_agg),
                'cxp', (SELECT row_to_json(cxp_agg) FROM cxp_agg),
                'logistica', (SELECT row_to_json(log_cur) FROM log_cur),
                'vales', (SELECT row_to_json(vales_pend) FROM vales_pend),
                'serie_diaria', (SELECT COALESCE(json_agg(row_to_json(serie_diaria)), '[]'::json) FROM serie_diaria),
                'comparativo_sucursales', (SELECT COALESCE(json_agg(row_to_json(comp_suc)), '[]'::json) FROM comp_suc),
                'auditoria', (SELECT COALESCE(json_agg(row_to_json(audit_rec)), '[]'::json) FROM audit_rec)
            ) AS payload;
        """)

        raw = _as_dict(
            self.db.execute(
                sql,
                {"f_ini": f_ini, "f_fin": f_fin, "p_ini": p_ini, "p_fin": p_fin, "sid": id_sucursal},
            ).scalar()
        )

        v_cur = raw.get("v_cur") or {}
        v_prev = raw.get("v_prev") or {}
        f_cur = raw.get("flujo_cur") or {}
        f_prev = raw.get("flujo_prev") or {}
        bancos = raw.get("bancos") or {}
        caja = raw.get("caja") or {}
        cartera = raw.get("cartera") or {}
        cxp = raw.get("cxp") or {}
        logistica = raw.get("logistica") or {}
        vales = raw.get("vales") or {}

        ventas_act = float(v_cur.get("ventas_netas") or 0)
        ventas_ant = float(v_prev.get("ventas_netas") or 0)
        cobrado_act = float(v_cur.get("cobrado_ventas") or 0)
        cobrado_ant = float(v_prev.get("cobrado_ventas") or 0)
        egresos_act = float(f_cur.get("egresos") or 0)
        egresos_ant = float(f_prev.get("egresos") or 0)
        ingresos_act = float(f_cur.get("ingresos") or 0)

        bancos_bob = float(bancos.get("bob") or 0)
        bancos_usd = float(bancos.get("usd") or 0)
        saldo_caja = float(caja.get("saldo_caja") or 0)

        alertas = []
        if float(cartera.get("total_mora") or 0) > 0:
            alertas.append({
                "nivel": "danger",
                "titulo": f"{int(cartera.get('clientes_mora') or 0)} clientes con cartera vencida (>15 días)",
                "valor": float(cartera.get("total_mora") or 0),
                "ruta": "/contabilidad/cuentas-cobrar",
            })
        if int(cxp.get("facturas_vencidas") or 0) > 0:
            alertas.append({
                "nivel": "warning",
                "titulo": f"{int(cxp.get('facturas_vencidas') or 0)} cuentas por pagar vencidas (>30 días)",
                "valor": float(cxp.get("total_pendiente") or 0),
                "ruta": "/contabilidad/cuentas-pagar",
            })
        if int(vales.get("cantidad") or 0) > 0:
            alertas.append({
                "nivel": "info",
                "titulo": f"{int(vales.get('cantidad') or 0)} solicitudes de caja chica por revisar",
                "valor": float(vales.get("monto") or 0),
                "ruta": "/contabilidad/caja-chica",
            })
        if float(logistica.get("faltantes") or 0) > 0:
            alertas.append({
                "nivel": "warning",
                "titulo": "Faltantes registrados en rendiciones de ruta del período",
                "valor": float(logistica.get("faltantes") or 0),
                "ruta": "/logistica/rutas",
            })

        result = {
            "periodo": {
                "fecha_inicio": str(f_ini),
                "fecha_fin": str(f_fin),
                "anterior_inicio": str(p_ini),
                "anterior_fin": str(p_fin),
            },
            "sucursales": raw.get("sucursales") or [],
            "kpis": {
                "ventas_netas": ventas_act,
                "ventas_variacion_pct": _variacion_pct(ventas_act, ventas_ant),
                "cantidad_notas": int(v_cur.get("cantidad_notas") or 0),
                "cobranza_ventas": cobrado_act,
                "cobranza_variacion_pct": _variacion_pct(cobrado_act, cobrado_ant),
                "liquidez_total_bob": round(bancos_bob + saldo_caja, 2),
                "bancos_bob": bancos_bob,
                "bancos_usd": bancos_usd,
                "saldo_caja": saldo_caja,
                "cajas_abiertas": int(caja.get("cajas_abiertas") or 0),
                "cartera_pendiente": float(cartera.get("total_pendiente") or 0),
                "cartera_mora": float(cartera.get("total_mora") or 0),
                "clientes_mora": int(cartera.get("clientes_mora") or 0),
                "cxp_pendiente": float(cxp.get("total_pendiente") or 0),
                "ingresos_caja": ingresos_act,
                "egresos_caja": egresos_act,
                "egresos_variacion_pct": _variacion_pct(egresos_act, egresos_ant),
                "flujo_neto": round(ingresos_act - egresos_act, 2),
                "rutas_periodo": int(logistica.get("total_rutas") or 0),
                "rutas_completadas": int(logistica.get("completadas") or 0),
            },
            "bancos": bancos.get("detalle") or [],
            "serie_diaria": raw.get("serie_diaria") or [],
            "comparativo_sucursales": raw.get("comparativo_sucursales") or [],
            "alertas": alertas,
            "auditoria": raw.get("auditoria") or [],
        }

        memory_cache.set(cache_key, result, self.TTL_SEGUNDOS)
        return result

    # =========================================================================
    # 2. ANALISIS COMERCIAL (1 sola consulta SQL con CTEs)
    # =========================================================================
    def obtener_comercial(
        self,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        f_ini, f_fin, _, _ = _resolver_rango(fecha_inicio, fecha_fin, 30)
        cache_key = f"gerencia:analitica:comercial:{id_sucursal or 'todas'}:{f_ini}:{f_fin}"
        if not force_refresh:
            cached = memory_cache.get(cache_key)
            if cached is not None:
                self.last_cache_hit = True
                return cached
        self.last_cache_hit = False

        sql = text("""
            WITH
            prod_agg AS (
                SELECT
                    producto,
                    SUM(cantidad_vendida) AS cantidad,
                    SUM(monto_total) AS monto,
                    SUM(notas_con_producto) AS notas
                FROM public.vw_top_productos_ventas
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY producto
                ORDER BY monto DESC
                LIMIT 15
            ),
            cli_agg AS (
                SELECT
                    COALESCE(nv."IdCliente", 0) AS id_cliente,
                    COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), NULLIF(TRIM(c."RazonSocial"), ''), NULLIF(TRIM(nv."ClienteNombreLibre"), ''), 'Consumidor final') AS cliente,
                    COUNT(*) AS notas,
                    COALESCE(SUM(nv."ImporteNeto"), 0)::numeric(14,2) AS monto_ventas,
                    COALESCE(SUM(nv."TotalCancelado"), 0)::numeric(14,2) AS cobrado,
                    COALESCE(SUM(nv."SaldoPendiente"), 0)::numeric(14,2) AS saldo_pendiente
                FROM public."NotaVenta" nv
                LEFT JOIN public."Cliente" c ON c."IdCliente" = nv."IdCliente"
                WHERE nv."FechaVenta"::date BETWEEN :f_ini AND :f_fin
                  AND COALESCE(nv."EstadoCobranza", '') NOT IN ('ANULADA', 'Anulada')
                  AND (:sid IS NULL OR COALESCE(nv."IdSucursal", 1) = :sid)
                GROUP BY COALESCE(nv."IdCliente", 0),
                         COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), NULLIF(TRIM(c."RazonSocial"), ''), NULLIF(TRIM(nv."ClienteNombreLibre"), ''), 'Consumidor final')
                ORDER BY monto_ventas DESC
                LIMIT 15
            ),
            pago_agg AS (
                SELECT
                    COALESCE(SUM(monto_efectivo), 0) AS efectivo,
                    COALESCE(SUM(monto_qr), 0) AS qr,
                    COALESCE(SUM(monto_credito), 0) AS credito,
                    COALESCE(SUM(venta_neta), 0) AS total_neto
                FROM public.vw_ventas_diarias_sucursal
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            chofer_agg AS (
                SELECT
                    COALESCE(NULLIF(TRIM(nv."Chofer"), ''), TRIM(COALESCE(u."PrimerNombre", '') || ' ' || COALESCE(u."ApellidoPaterno", '')), 'Sin asignar') AS vendedor,
                    COUNT(*) AS notas,
                    COALESCE(SUM(nv."ImporteNeto"), 0)::numeric(14,2) AS monto_ventas,
                    COALESCE(SUM(nv."TotalCancelado"), 0)::numeric(14,2) AS cobrado
                FROM public."NotaVenta" nv
                LEFT JOIN public."Usuario" u ON u."IdUsuario" = nv."IdChofer"
                WHERE nv."FechaVenta"::date BETWEEN :f_ini AND :f_fin
                  AND COALESCE(nv."EstadoCobranza", '') NOT IN ('ANULADA', 'Anulada')
                  AND (:sid IS NULL OR COALESCE(nv."IdSucursal", 1) = :sid)
                GROUP BY COALESCE(NULLIF(TRIM(nv."Chofer"), ''), TRIM(COALESCE(u."PrimerNombre", '') || ' ' || COALESCE(u."ApellidoPaterno", '')), 'Sin asignar')
                ORDER BY monto_ventas DESC
                LIMIT 12
            )
            SELECT json_build_object(
                'top_productos', (SELECT COALESCE(json_agg(row_to_json(prod_agg)), '[]'::json) FROM prod_agg),
                'top_clientes', (SELECT COALESCE(json_agg(row_to_json(cli_agg)), '[]'::json) FROM cli_agg),
                'mezcla_pago', (SELECT row_to_json(pago_agg) FROM pago_agg),
                'vendedores', (SELECT COALESCE(json_agg(row_to_json(chofer_agg)), '[]'::json) FROM chofer_agg)
            ) AS payload;
        """)

        raw = _as_dict(
            self.db.execute(sql, {"f_ini": f_ini, "f_fin": f_fin, "sid": id_sucursal}).scalar()
        )

        # Calcular participacion y acumulado Pareto en productos
        prods = raw.get("top_productos") or []
        total_prod = sum(float(p.get("monto") or 0) for p in prods) or 1.0
        acum = 0.0
        for p in prods:
            m = float(p.get("monto") or 0)
            pct = round((m / total_prod) * 100.0, 1)
            acum = min(100.0, round(acum + pct, 1))
            p["participacion_pct"] = pct
            p["pareto_acumulado_pct"] = acum

        result = {
            "periodo": {"fecha_inicio": str(f_ini), "fecha_fin": str(f_fin)},
            "top_productos": prods,
            "top_clientes": raw.get("top_clientes") or [],
            "mezcla_pago": raw.get("mezcla_pago") or {"efectivo": 0, "qr": 0, "credito": 0, "total_neto": 0},
            "vendedores": raw.get("vendedores") or [],
        }
        memory_cache.set(cache_key, result, self.TTL_SEGUNDOS)
        return result

    # =========================================================================
    # 3. TESORERIA Y CARTERA (AGING + FLUJO + CXP)
    # =========================================================================
    def obtener_tesoreria(
        self,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        f_ini, f_fin, _, _ = _resolver_rango(fecha_inicio, fecha_fin, 30)
        cache_key = f"gerencia:analitica:tesoreria:{id_sucursal or 'todas'}:{f_ini}:{f_fin}"
        if not force_refresh:
            cached = memory_cache.get(cache_key)
            if cached is not None:
                self.last_cache_hit = True
                return cached
        self.last_cache_hit = False

        sql = text("""
            WITH
            aging AS (
                SELECT
                    tramo_aging AS tramo,
                    COUNT(*) AS cuentas,
                    COALESCE(SUM(saldo_pendiente), 0)::numeric(14,2) AS monto
                FROM public.vw_cartera_aging_sucursal
                WHERE (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY tramo_aging
            ),
            morosos AS (
                SELECT
                    id_cliente,
                    cliente_nombre,
                    sucursal_nombre,
                    COUNT(*) AS cuentas,
                    MAX(dias_antiguedad) AS max_dias,
                    COALESCE(SUM(saldo_pendiente), 0)::numeric(14,2) AS saldo_total
                FROM public.vw_cartera_aging_sucursal
                WHERE (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY id_cliente, cliente_nombre, sucursal_nombre
                ORDER BY saldo_total DESC
                LIMIT 15
            ),
            flujo_cat AS (
                SELECT
                    tipo_movimiento,
                    categoria,
                    SUM(cantidad_movimientos) AS movimientos,
                    COALESCE(SUM(monto_total), 0)::numeric(14,2) AS monto
                FROM public.vw_flujo_caja_categorias
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY tipo_movimiento, categoria
                ORDER BY monto DESC
                LIMIT 20
            ),
            cxp_prov AS (
                SELECT
                    proveedor_nombre,
                    sucursal_nombre,
                    COUNT(*) AS documentos,
                    COUNT(*) FILTER (WHERE vencida_30d) AS vencidos,
                    COALESCE(SUM(saldo_pendiente), 0)::numeric(14,2) AS saldo_pendiente
                FROM public.vw_cxp_proveedores_resumen
                WHERE saldo_pendiente > 0
                  AND (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY proveedor_nombre, sucursal_nombre
                ORDER BY saldo_pendiente DESC
                LIMIT 12
            ),
            bancos AS (
                SELECT
                    "IdCuentaBancaria" AS id,
                    "NombreBanco" AS banco,
                    COALESCE("Sigla", "NombreBanco") AS sigla,
                    COALESCE("NumeroCuenta", '') AS numero_cuenta,
                    COALESCE("Moneda", 'BOB') AS moneda,
                    COALESCE("SaldoActual", 0)::numeric(14,2) AS saldo
                FROM public."CuentaBancariaEmpresa"
                WHERE COALESCE("Activa", true) = true
                ORDER BY "IdCuentaBancaria"
            )
            SELECT json_build_object(
                'aging', (SELECT COALESCE(json_agg(row_to_json(aging)), '[]'::json) FROM aging),
                'top_morosos', (SELECT COALESCE(json_agg(row_to_json(morosos)), '[]'::json) FROM morosos),
                'flujo_categorias', (SELECT COALESCE(json_agg(row_to_json(flujo_cat)), '[]'::json) FROM flujo_cat),
                'cxp_proveedores', (SELECT COALESCE(json_agg(row_to_json(cxp_prov)), '[]'::json) FROM cxp_prov),
                'bancos', (SELECT COALESCE(json_agg(row_to_json(bancos)), '[]'::json) FROM bancos)
            ) AS payload;
        """)

        raw = _as_dict(
            self.db.execute(sql, {"f_ini": f_ini, "f_fin": f_fin, "sid": id_sucursal}).scalar()
        )

        # Normalizar orden de los 4 tramos de aging
        orden_tramos = ["0-15 dias", "16-30 dias", "31-60 dias", "Mas de 60 dias"]
        aging_map = {a["tramo"]: a for a in (raw.get("aging") or [])}
        aging_ordenado = [
            {
                "tramo": t,
                "cuentas": int((aging_map.get(t) or {}).get("cuentas") or 0),
                "monto": float((aging_map.get(t) or {}).get("monto") or 0),
            }
            for t in orden_tramos
        ]

        result = {
            "periodo": {"fecha_inicio": str(f_ini), "fecha_fin": str(f_fin)},
            "aging_cartera": aging_ordenado,
            "top_morosos": raw.get("top_morosos") or [],
            "flujo_categorias": raw.get("flujo_categorias") or [],
            "cxp_proveedores": raw.get("cxp_proveedores") or [],
            "bancos": raw.get("bancos") or [],
        }
        memory_cache.set(cache_key, result, self.TTL_SEGUNDOS)
        return result

    # =========================================================================
    # 4. OPERACIONES (LOGISTICA Y RRHH)
    # =========================================================================
    def obtener_operaciones(
        self,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
        force_refresh: bool = False,
    ) -> Dict[str, Any]:
        f_ini, f_fin, _, _ = _resolver_rango(fecha_inicio, fecha_fin, 30)
        cache_key = f"gerencia:analitica:operaciones:{id_sucursal or 'todas'}:{f_ini}:{f_fin}"
        if not force_refresh:
            cached = memory_cache.get(cache_key)
            if cached is not None:
                self.last_cache_hit = True
                return cached
        self.last_cache_hit = False

        sql = text("""
            WITH
            log_res AS (
                SELECT
                    COUNT(*) AS total_rutas,
                    COUNT(*) FILTER (WHERE UPPER(estado_ruta) IN ('COMPLETADA', 'FINALIZADA', 'CERRADA')) AS completadas,
                    COUNT(*) FILTER (WHERE conciliada = true) AS conciliadas,
                    COALESCE(SUM(cobrado_ruta), 0)::numeric(14,2) AS cobrado_total,
                    COALESCE(SUM(efectivo_entregado), 0)::numeric(14,2) AS efectivo_total,
                    COALESCE(SUM(qr_reportado), 0)::numeric(14,2) AS qr_total,
                    COALESCE(SUM(monto_faltante), 0)::numeric(14,2) AS faltantes_total
                FROM public.vw_logistica_rendimiento_diario
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            rutas_rec AS (
                SELECT
                    fecha,
                    sucursal_nombre,
                    nombre_ruta,
                    repartidor_nombre,
                    estado_ruta,
                    cobrado_ruta,
                    monto_faltante,
                    conciliada
                FROM public.vw_logistica_rendimiento_diario
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
                ORDER BY fecha DESC, id_asignacion DESC
                LIMIT 15
            ),
            planillas_rec AS (
                SELECT
                    anio,
                    mes,
                    sucursal_nombre,
                    tipo_planilla,
                    aprobada,
                    total_empleados,
                    total_bruto,
                    total_horas_extra,
                    total_deducciones,
                    total_liquido
                FROM public.vw_rrhh_planillas_resumen
                WHERE (:sid IS NULL OR id_sucursal = :sid)
                ORDER BY anio DESC NULLS LAST, mes DESC NULLS LAST, id_planilla DESC
                LIMIT 12
            ),
            asist_res AS (
                SELECT
                    COALESCE(SUM(registros), 0) AS registros,
                    COALESCE(SUM(faltas), 0) AS faltas,
                    COALESCE(SUM(faltas_justificadas), 0) AS faltas_justificadas,
                    COALESCE(SUM(atrasos), 0) AS atrasos,
                    COALESCE(SUM(minutos_atraso_total), 0) AS minutos_atraso,
                    COALESCE(SUM(horas_extra_total), 0)::numeric(10,2) AS horas_extra
                FROM public.vw_rrhh_asistencia_diaria
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
            ),
            asist_suc AS (
                SELECT
                    sucursal_nombre,
                    COALESCE(SUM(registros), 0) AS registros,
                    COALESCE(SUM(faltas), 0) AS faltas,
                    COALESCE(SUM(atrasos), 0) AS atrasos,
                    COALESCE(SUM(horas_extra_total), 0)::numeric(10,2) AS horas_extra
                FROM public.vw_rrhh_asistencia_diaria
                WHERE fecha BETWEEN :f_ini AND :f_fin
                  AND (:sid IS NULL OR id_sucursal = :sid)
                GROUP BY sucursal_nombre
                ORDER BY sucursal_nombre
            )
            SELECT json_build_object(
                'logistica_kpis', (SELECT row_to_json(log_res) FROM log_res),
                'rutas_recientes', (SELECT COALESCE(json_agg(row_to_json(rutas_rec)), '[]'::json) FROM rutas_rec),
                'planillas', (SELECT COALESCE(json_agg(row_to_json(planillas_rec)), '[]'::json) FROM planillas_rec),
                'asistencia_kpis', (SELECT row_to_json(asist_res) FROM asist_res),
                'asistencia_sucursales', (SELECT COALESCE(json_agg(row_to_json(asist_suc)), '[]'::json) FROM asist_suc)
            ) AS payload;
        """)

        raw = _as_dict(
            self.db.execute(sql, {"f_ini": f_ini, "f_fin": f_fin, "sid": id_sucursal}).scalar()
        )
        lk = raw.get("logistica_kpis") or {}
        total_r = int(lk.get("total_rutas") or 0)
        comp_r = int(lk.get("completadas") or 0)
        lk["tasa_cumplimiento_pct"] = round((comp_r / total_r) * 100.0, 1) if total_r > 0 else 0.0

        result = {
            "periodo": {"fecha_inicio": str(f_ini), "fecha_fin": str(f_fin)},
            "logistica_kpis": lk,
            "rutas_recientes": raw.get("rutas_recientes") or [],
            "planillas": raw.get("planillas") or [],
            "asistencia_kpis": raw.get("asistencia_kpis") or {},
            "asistencia_sucursales": raw.get("asistencia_sucursales") or [],
        }
        memory_cache.set(cache_key, result, self.TTL_SEGUNDOS)
        return result

    # =========================================================================
    # 5. EXPORTACION CSV (UTF-8 BOM compatible con Excel)
    # =========================================================================
    def exportar_csv(
        self,
        tipo: str,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Tuple[str, str]:
        f_ini, f_fin, _, _ = _resolver_rango(fecha_inicio, fecha_fin, 30)
        params = {"f_ini": f_ini, "f_fin": f_fin, "sid": id_sucursal}

        queries = {
            "ventas": (
                "ventas_diarias",
                ["Fecha", "Sucursal", "Notas", "Venta Bruta (Bs)", "Descuentos (Bs)", "Venta Neta (Bs)", "Cobrado (Bs)", "Saldo Pendiente (Bs)", "Efectivo (Bs)", "QR (Bs)", "Credito (Bs)"],
                text("""
                    SELECT fecha, sucursal_nombre, cantidad_notas, venta_bruta, descuentos, venta_neta,
                           cobrado, saldo_pendiente, monto_efectivo, monto_qr, monto_credito
                    FROM public.vw_ventas_diarias_sucursal
                    WHERE fecha BETWEEN :f_ini AND :f_fin AND (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY fecha DESC, sucursal_nombre
                """),
            ),
            "productos": (
                "ranking_productos",
                ["Producto", "Sucursal", "Notas", "Cantidad Vendida", "Monto Total (Bs)"],
                text("""
                    SELECT producto, sucursal_nombre, SUM(notas_con_producto), SUM(cantidad_vendida), SUM(monto_total)
                    FROM public.vw_top_productos_ventas
                    WHERE fecha BETWEEN :f_ini AND :f_fin AND (:sid IS NULL OR id_sucursal = :sid)
                    GROUP BY producto, sucursal_nombre
                    ORDER BY SUM(monto_total) DESC
                """),
            ),
            "cartera": (
                "cartera_aging",
                ["Sucursal", "Cliente", "Nro Nota", "Fecha Emision", "Dias Antiguedad", "Tramo Aging", "Monto Total (Bs)", "Saldo Pendiente (Bs)", "En Mora"],
                text("""
                    SELECT sucursal_nombre, cliente_nombre, numero_nota, fecha_emision, dias_antiguedad,
                           tramo_aging, monto_total, saldo_pendiente, CASE WHEN en_mora THEN 'Si' ELSE 'No' END
                    FROM public.vw_cartera_aging_sucursal
                    WHERE (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY dias_antiguedad DESC, saldo_pendiente DESC
                """),
            ),
            "flujo_caja": (
                "flujo_caja_categorias",
                ["Fecha", "Sucursal", "Tipo", "Categoria", "Metodo Pago", "Movimientos", "Monto Total (Bs)"],
                text("""
                    SELECT fecha, sucursal_nombre, tipo_movimiento, categoria, metodo_pago, cantidad_movimientos, monto_total
                    FROM public.vw_flujo_caja_categorias
                    WHERE fecha BETWEEN :f_ini AND :f_fin AND (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY fecha DESC, tipo_movimiento, monto_total DESC
                """),
            ),
            "logistica": (
                "rendimiento_logistico",
                ["Fecha", "Sucursal", "Ruta", "Repartidor", "Estado", "Cobrado (Bs)", "Efectivo (Bs)", "QR (Bs)", "Faltante (Bs)", "Conciliada"],
                text("""
                    SELECT fecha, sucursal_nombre, nombre_ruta, repartidor_nombre, estado_ruta,
                           cobrado_ruta, efectivo_entregado, qr_reportado, monto_faltante,
                           CASE WHEN conciliada THEN 'Si' ELSE 'No' END
                    FROM public.vw_logistica_rendimiento_diario
                    WHERE fecha BETWEEN :f_ini AND :f_fin AND (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY fecha DESC
                """),
            ),
            "rrhh": (
                "planillas_rrhh",
                ["Anio", "Mes", "Sucursal", "Tipo", "Aprobada", "Empleados", "Total Bruto (Bs)", "Horas Extra (Bs)", "Deducciones (Bs)", "Liquido Pagable (Bs)"],
                text("""
                    SELECT anio, mes, sucursal_nombre, tipo_planilla, CASE WHEN aprobada THEN 'Si' ELSE 'No' END,
                           total_empleados, total_bruto, total_horas_extra, total_deducciones, total_liquido
                    FROM public.vw_rrhh_planillas_resumen
                    WHERE (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY anio DESC, mes DESC
                """),
            ),
            "cxp": (
                "cuentas_por_pagar",
                ["Sucursal", "Proveedor", "Fecha Recepcion", "Concepto", "Facturado (Bs)", "Pagado (Bs)", "Saldo Pendiente (Bs)", "Estado", "Vencida >30d"],
                text("""
                    SELECT sucursal_nombre, proveedor_nombre, fecha_recepcion, concepto,
                           monto_facturado, total_pagado, saldo_pendiente, estado,
                           CASE WHEN vencida_30d THEN 'Si' ELSE 'No' END
                    FROM public.vw_cxp_proveedores_resumen
                    WHERE saldo_pendiente > 0 AND (:sid IS NULL OR id_sucursal = :sid)
                    ORDER BY saldo_pendiente DESC
                """),
            ),
        }

        if tipo not in queries:
            tipo = "ventas"
        slug, headers, query_sql = queries[tipo]
        rows = self.db.execute(query_sql, params).fetchall()

        buf = io.StringIO()
        buf.write("\ufeff")  # UTF-8 BOM para Excel
        writer = csv.writer(buf, delimiter=";")
        writer.writerow(headers)
        for r in rows:
            writer.writerow(["" if v is None else v for v in r])

        filename = f"blanquita_{slug}_{f_ini}_a_{f_fin}.csv"
        return filename, buf.getvalue()
