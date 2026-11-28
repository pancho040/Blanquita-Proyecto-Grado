import logging
from decimal import Decimal
from datetime import date, timedelta
from typing import List, Dict, Any, Optional, Callable
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.core.cache import memory_cache
from app.utils.fechas import fecha_actual_bolivia, ahora_bolivia

logger = logging.getLogger(__name__)


class GerenciaRepository:
    def __init__(self, session: Session):
        self.session = session
        self.last_cache_hit = False

    def _safe_rollback(self) -> None:
        try:
            self.session.rollback()
        except Exception:
            pass

    # =========================================================================
    # 1. BUSCADOR GLOBAL POR CÓDIGO NUMÉRICO O TEXTO
    # =========================================================================
    def BuscarDocumentosGlobal(self, query: str, id_sucursal: int | None = None) -> List[Dict[str, Any]]:
        resultados = []
        codigo_limpio = query.strip()
        es_num = codigo_limpio.isdigit()
        codigo_num = int(codigo_limpio) if es_num else -1
        patron = f"%{codigo_limpio}%"

        suc_nv_filter = 'AND nv."IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_cc_filter = 'AND c_caja."IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_abono_filter = 'AND cc."IdSucursal" = :id_s' if id_sucursal is not None else ""

        # 1. Buscar en Notas de Venta (usando índice exacto por ID o NumeroNota si es numérico)
        if es_num:
            sql_nv = text(f"""
                SELECT 
                    nv."IdNotaVenta",
                    nv."NumeroNotaVenta",
                    COALESCE(nv."FechaVenta", nv."FechaRegistro") as "FechaNota",
                    COALESCE(nv."ImporteNeto", nv."TotalVentaBruto", 0) as "MontoTotal",
                    COALESCE(nv."EstadoCobranza", 'EMITIDA') as "EstadoNota",
                    COALESCE(c."NombreComercial", c."RazonSocial", nv."ClienteNombreLibre", 'Sin nombre') as cliente,
                    s."nombre" as sucursal
                FROM public."NotaVenta" nv
                LEFT JOIN public."Cliente" c ON nv."IdCliente" = c."IdCliente"
                LEFT JOIN public.sucursales s ON nv."IdSucursal" = s.id
                WHERE (nv."IdNotaVenta" = :codigo_num 
                   OR nv."NumeroNotaVenta" = :codigo_limpio
                   OR nv."NumeroNotaVenta" ILIKE :patron)
                   {suc_nv_filter}
                ORDER BY nv."IdNotaVenta" DESC
                LIMIT 5;
            """)
            params_nv = {"patron": patron, "codigo_limpio": codigo_limpio, "codigo_num": codigo_num}
        else:
            sql_nv = text(f"""
                SELECT 
                    nv."IdNotaVenta",
                    nv."NumeroNotaVenta",
                    COALESCE(nv."FechaVenta", nv."FechaRegistro") as "FechaNota",
                    COALESCE(nv."ImporteNeto", nv."TotalVentaBruto", 0) as "MontoTotal",
                    COALESCE(nv."EstadoCobranza", 'EMITIDA') as "EstadoNota",
                    COALESCE(c."NombreComercial", c."RazonSocial", nv."ClienteNombreLibre", 'Sin nombre') as cliente,
                    s."nombre" as sucursal
                FROM public."NotaVenta" nv
                LEFT JOIN public."Cliente" c ON nv."IdCliente" = c."IdCliente"
                LEFT JOIN public.sucursales s ON nv."IdSucursal" = s.id
                WHERE nv."NumeroNotaVenta" ILIKE :patron
                   {suc_nv_filter}
                ORDER BY nv."IdNotaVenta" DESC
                LIMIT 5;
            """)
            params_nv = {"patron": patron}

        if id_sucursal is not None:
            params_nv["id_s"] = id_sucursal

        for r in self.session.execute(sql_nv, params_nv):
            resultados.append({
                "tipo_documento": "NOTA_VENTA",
                "id_registro": r.IdNotaVenta,
                "codigo": r.NumeroNotaVenta or f"NV-{r.IdNotaVenta}",
                "titulo": f"Nota de Venta {r.NumeroNotaVenta or r.IdNotaVenta}",
                "descripcion": f"Cliente: {r.cliente or 'Sin nombre'} - Sucursal: {r.sucursal or 'Sucre'}",
                "monto": Decimal(str(r.MontoTotal or 0)),
                "fecha": str(r.FechaNota) if r.FechaNota else None,
                "estado": str(r.EstadoNota or "EMITIDA"),
                "solicitante_o_cliente": r.cliente,
                "sucursal": r.sucursal,
                "ruta_acceso": f"/supervisor/entrega-chofer?id={r.IdNotaVenta}",
                "detalles": {"id_nota": r.IdNotaVenta}
            })

        # 2. Buscar en Vales de Caja Chica
        if es_num:
            sql_cc = text(f"""
                SELECT 
                    sc."IdSolicitudCajaChica",
                    sc."CodigoSolicitud",
                    sc."FechaSolicitud",
                    sc."MontoSolicitado",
                    sc."MontoGastoReal",
                    sc."MontoEntregado",
                    sc."Estado",
                    sc."AprobacionGerencia",
                    sc."NombreSolicitante",
                    sc."DestinoJustificacion",
                    s."nombre" as sucursal
                FROM public."SolicitudCajaChica" sc
                LEFT JOIN public."Caja" c_caja ON sc."IdCaja" = c_caja."IdCaja"
                LEFT JOIN public.sucursales s ON c_caja."IdSucursal" = s.id
                WHERE (sc."IdSolicitudCajaChica" = :codigo_num
                   OR sc."CodigoSolicitud" = :codigo_limpio
                   OR sc."CodigoSolicitud" ILIKE :patron)
                   {suc_cc_filter}
                ORDER BY sc."IdSolicitudCajaChica" DESC
                LIMIT 5;
            """)
            params_cc = {"patron": patron, "codigo_limpio": codigo_limpio, "codigo_num": codigo_num}
        else:
            sql_cc = text(f"""
                SELECT 
                    sc."IdSolicitudCajaChica",
                    sc."CodigoSolicitud",
                    sc."FechaSolicitud",
                    sc."MontoSolicitado",
                    sc."MontoGastoReal",
                    sc."MontoEntregado",
                    sc."Estado",
                    sc."AprobacionGerencia",
                    sc."NombreSolicitante",
                    sc."DestinoJustificacion",
                    s."nombre" as sucursal
                FROM public."SolicitudCajaChica" sc
                LEFT JOIN public."Caja" c_caja ON sc."IdCaja" = c_caja."IdCaja"
                LEFT JOIN public.sucursales s ON c_caja."IdSucursal" = s.id
                WHERE sc."CodigoSolicitud" ILIKE :patron
                   {suc_cc_filter}
                ORDER BY sc."IdSolicitudCajaChica" DESC
                LIMIT 5;
            """)
            params_cc = {"patron": patron}

        if id_sucursal is not None:
            params_cc["id_s"] = id_sucursal

        for r in self.session.execute(sql_cc, params_cc):
            monto_final = r.MontoGastoReal if r.MontoGastoReal is not None else r.MontoSolicitado
            resultados.append({
                "tipo_documento": "CAJA_CHICA",
                "id_registro": r.IdSolicitudCajaChica,
                "codigo": r.CodigoSolicitud or f"VALE-{r.IdSolicitudCajaChica}",
                "titulo": f"Vale de Caja Chica {r.CodigoSolicitud or r.IdSolicitudCajaChica}",
                "descripcion": f"Solicitante: {r.NombreSolicitante} - {r.DestinoJustificacion or ''}",
                "monto": Decimal(str(monto_final or 0)),
                "fecha": str(r.FechaSolicitud) if r.FechaSolicitud else None,
                "estado": f"{r.Estado} (Gerencia: {r.AprobacionGerencia})",
                "solicitante_o_cliente": r.NombreSolicitante,
                "sucursal": r.sucursal or "Central Sucre",
                "ruta_acceso": f"/contador/caja-chica?id={r.IdSolicitudCajaChica}",
                "detalles": {
                    "monto_entregado": float(r.MontoEntregado or 0),
                    "aprobacion_gerencia": r.AprobacionGerencia
                }
            })

        # 3. Buscar en Abonos de Cuentas por Cobrar
        if es_num:
            sql_abono = text(f"""
                SELECT 
                    a."IdAbonoCuentaCobrar" as "IdAbono",
                    a."MontoAbonado",
                    a."FechaAbono",
                    a."EstadoAprobacion",
                    COALESCE(c."NombreComercial", c."RazonSocial", 'Cliente') as cliente,
                    s."nombre" as sucursal
                FROM public."AbonoCuentaCobrar" a
                LEFT JOIN public."CuentaCobrar" cc ON a."IdCuentaCobrar" = cc."IdCuentaCobrar"
                LEFT JOIN public."Cliente" c ON cc."IdCliente" = c."IdCliente"
                LEFT JOIN public.sucursales s ON cc."IdSucursal" = s.id
                WHERE a."IdAbonoCuentaCobrar" = :codigo_num
                   {suc_abono_filter}
                LIMIT 3;
            """)
            params_abono = {"codigo_num": codigo_num}
            if id_sucursal is not None:
                params_abono["id_s"] = id_sucursal
            for r in self.session.execute(sql_abono, params_abono):
                resultados.append({
                    "tipo_documento": "ABONO_CXC",
                    "id_registro": r.IdAbono,
                    "codigo": f"ABONO-{r.IdAbono}",
                    "titulo": f"Recibo de Cobranza #{r.IdAbono}",
                    "descripcion": f"Cliente: {r.cliente or 'Cliente Venta'}",
                    "monto": Decimal(str(r.MontoAbonado or 0)),
                    "fecha": str(r.FechaAbono) if r.FechaAbono else None,
                    "estado": str(r.EstadoAprobacion or "PENDIENTE"),
                    "solicitante_o_cliente": r.cliente,
                    "sucursal": r.sucursal or "Logística",
                    "ruta_acceso": f"/contador/aprobacion-qr?id={r.IdAbono}",
                    "detalles": {"id_abono": r.IdAbono}
                })

        # 4. Buscar en Pedidos Distribuidores Mayoristas
        if es_num:
            sql_dist = text("""
                SELECT 
                    pd.id,
                    pd.monto_total,
                    pd.estado,
                    pd.fecha_pedido,
                    de.nombre_comercial as distribuidor
                FROM public.pedidos_distribuidores pd
                LEFT JOIN public.distribuidores_externos de ON pd.distribuidor_id = de.id
                WHERE pd.id = :codigo_num
                LIMIT 3;
            """)
            for r in self.session.execute(sql_dist, {"codigo_num": codigo_num}):
                resultados.append({
                    "tipo_documento": "PEDIDO_DISTRIBUIDOR",
                    "id_registro": r.id,
                    "codigo": f"PED-DIST-{r.id}",
                    "titulo": f"Pedido Mayorista #{r.id}",
                    "descripcion": f"Distribuidor: {r.distribuidor or 'Mayorista'}",
                    "monto": Decimal(str(r.monto_total or 0)),
                    "fecha": str(r.fecha_pedido) if r.fecha_pedido else None,
                    "estado": str(r.estado or "PENDIENTE"),
                    "solicitante_o_cliente": r.distribuidor,
                    "sucursal": "Planta Distribución",
                    "ruta_acceso": f"/supervisor/distribuidores?id={r.id}",
                    "detalles": {"id_pedido": r.id}
                })

        return resultados

    # =========================================================================
    # 2. KPIS EJECUTIVOS GLOBALES
    # =========================================================================
    def ObtenerKPIsEjecutivos(self, id_sucursal: int | None = None, force_refresh: bool = False) -> Dict[str, Any]:
        cache_key = f"gerencia:kpis_ejecutivos:{id_sucursal or 'todas'}"
        if not force_refresh:
            cached_val = memory_cache.get(cache_key)
            if cached_val is not None:
                self.last_cache_hit = True
                return cached_val

        self.last_cache_hit = False
        hoy_str = fecha_actual_bolivia().isoformat()

        suc_nv_filter = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_cxc_filter = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_vales_filter = 'AND c."IdSucursal" = :id_s' if id_sucursal is not None else ""
        params_base = {"id_s": id_sucursal} if id_sucursal is not None else {}

        # A. Ventas del día (usando comparación directa de fecha con índice)
        sql_ventas = text(f"""
            SELECT 
                COALESCE(SUM(COALESCE("ImporteNeto", "TotalVentaBruto", 0)), 0) as monto,
                COUNT(*) as cantidad
            FROM public."NotaVenta"
            WHERE COALESCE("FechaVenta", "FechaRegistro")::date = CURRENT_DATE
              AND COALESCE("EstadoCobranza", '') != 'ANULADA'
              {suc_nv_filter};
        """)
        row_ventas = self.session.execute(sql_ventas, params_base).fetchone()
        ventas_hoy_monto = Decimal(str(row_ventas.monto or 0))
        ventas_hoy_cantidad = int(row_ventas.cantidad or 0)

        # Si no hubo ventas hoy, obtener la última fecha con ventas usando índice DESC rápido
        if ventas_hoy_cantidad == 0:
            sql_ult_fecha = text(f"""
                SELECT COALESCE("FechaVenta", "FechaRegistro")::date as ult_fecha
                FROM public."NotaVenta"
                WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                  {suc_nv_filter}
                ORDER BY COALESCE("FechaVenta", "FechaRegistro") DESC
                LIMIT 1;
            """)
            ult_row = self.session.execute(sql_ult_fecha, params_base).fetchone()
            if ult_row and ult_row.ult_fecha:
                sql_ventas_ult = text(f"""
                    SELECT 
                        COALESCE(SUM(COALESCE("ImporteNeto", "TotalVentaBruto", 0)), 0) as monto,
                        COUNT(*) as cantidad
                    FROM public."NotaVenta"
                    WHERE COALESCE("FechaVenta", "FechaRegistro")::date = :ult_fecha
                      AND COALESCE("EstadoCobranza", '') != 'ANULADA'
                      {suc_nv_filter};
                """)
                params_ult = {"ult_fecha": ult_row.ult_fecha}
                if id_sucursal is not None:
                    params_ult["id_s"] = id_sucursal
                row_ult = self.session.execute(sql_ventas_ult, params_ult).fetchone()
                if row_ult and row_ult.cantidad:
                    ventas_hoy_monto = Decimal(str(row_ult.monto or 0))
                    ventas_hoy_cantidad = int(row_ult.cantidad or 0)

        # B. Cuentas por Cobrar y Mora (usa idx_cxc_saldo_pendiente)
        sql_cxc = text(f"""
            SELECT 
                COALESCE(SUM("SaldoPendiente"), 0) as total_saldo,
                COALESCE(SUM(CASE WHEN "FechaVencimiento" < CURRENT_DATE THEN "SaldoPendiente" ELSE 0 END), 0) as en_mora
            FROM public."CuentaCobrar"
            WHERE "SaldoPendiente" > 0
              {suc_cxc_filter};
        """)
        row_cxc = self.session.execute(sql_cxc, params_base).fetchone()
        cxc_total = Decimal(str(row_cxc.total_saldo or 0))
        cxc_mora = Decimal(str(row_cxc.en_mora or 0))

        # C. Vales de Caja Chica Pendientes de Gerencia (usa idx_solcajachica_aprob_estado)
        sql_vales = text(f"""
            SELECT 
                COUNT(*) as cantidad,
                COALESCE(SUM(COALESCE(sc."MontoGastoReal", sc."MontoSolicitado")), 0) as monto
            FROM public."SolicitudCajaChica" sc
            LEFT JOIN public."Caja" c ON sc."IdCaja" = c."IdCaja"
            WHERE sc."AprobacionGerencia" = 'PENDIENTE'
              AND sc."Estado" IN ('RENDIDO', 'Rendido', 'Rendida')
              {suc_vales_filter};
        """)
        row_vales = self.session.execute(sql_vales, params_base).fetchone()
        vales_cant = int(row_vales.cantidad or 0)
        vales_monto = Decimal(str(row_vales.monto or 0))

        # D. Saldos en los 3 Bancos Referenciales
        sql_bancos = text("""
            SELECT 
                "IdCuentaBancaria" as id_cuenta,
                "NombreBanco" as nombre_banco,
                "Sigla" as sigla,
                "NumeroCuenta" as numero_cuenta,
                COALESCE("Proposito", 'OPERACIONES_GENERALES') as proposito,
                COALESCE("Moneda", 'BOB') as moneda,
                COALESCE("SaldoActual", 0) as saldo_actual,
                COALESCE("SaldoConciliado", "SaldoActual", 0) as saldo_conciliado,
                (COALESCE("SaldoActual", 0) - COALESCE("SaldoConciliado", "SaldoActual", 0)) as diferencia,
                "FechaUltimaConciliacion" as fecha_ultima_conciliacion
            FROM public."CuentaBancariaEmpresa"
            WHERE "Activa" = true
            ORDER BY "IdCuentaBancaria" ASC;
        """)
        rows_bancos = self.session.execute(sql_bancos).fetchall()
        bancos_list = []
        saldos_total = Decimal("0.00")
        for b in rows_bancos:
            s_actual = Decimal(str(b.saldo_actual or 0))
            s_conciliado = Decimal(str(b.saldo_conciliado or 0))
            saldos_total += s_conciliado
            bancos_list.append({
                "id_cuenta": b.id_cuenta,
                "nombre_banco": b.nombre_banco,
                "sigla": b.sigla,
                "numero_cuenta": b.numero_cuenta,
                "proposito": b.proposito,
                "moneda": getattr(b, "moneda", "BOB") or "BOB",
                "saldo_actual": s_actual,
                "saldo_conciliado": s_conciliado,
                "diferencia": s_actual - s_conciliado,
                "fecha_ultima_conciliacion": str(b.fecha_ultima_conciliacion) if b.fecha_ultima_conciliacion else None
            })

        # E. Alertas Gerenciales destacadas (sin round-trips extras a la BD)
        alertas = []
        if vales_cant > 0:
            alertas.append({
                "tipo": "CAJA_CHICA_PENDIENTE",
                "mensaje": f"Hay {vales_cant} vales de caja chica rendidos esperando tu firma y aprobación (Total: Bs. {vales_monto:.2f})",
                "codigo_referencia": "CAJA_CHICA",
                "fecha": hoy_str,
                "severidad": "WARNING"
            })
        if cxc_mora > 0:
            alertas.append({
                "tipo": "COBRANZA_ALERTA",
                "mensaje": f"Cartera vencida en mora: Bs. {cxc_mora:.2f} requiere seguimiento con supervisión",
                "codigo_referencia": "MORA_CXC",
                "fecha": hoy_str,
                "severidad": "DANGER"
            })

        resultado = {
            "fecha_consulta": hoy_str,
            "ventas_hoy_monto": ventas_hoy_monto,
            "ventas_hoy_cantidad": ventas_hoy_cantidad,
            "cuentas_cobrar_saldo_total": cxc_total,
            "cuentas_cobrar_en_mora": cxc_mora,
            "vales_caja_chica_pendientes_cantidad": vales_cant,
            "vales_caja_chica_pendientes_monto": vales_monto,
            "saldos_bancarios_total": saldos_total,
            "bancos": bancos_list,
            "alertas": alertas
        }

        memory_cache.set(cache_key, resultado, ttl=45)
        return resultado

    # =========================================================================
    # 2B. DASHBOARD EJECUTIVO CONSOLIDADO (1 PETICIÓN)
    # =========================================================================
    @staticmethod
    def _calc_variacion_pct(actual: Decimal, anterior: Decimal) -> float:
        if anterior > 0:
            return round(float(((actual - anterior) / anterior) * 100), 2)
        return 100.0 if actual > 0 else 0.0

    def _bloque_ventas_ejecutivo(self, id_sucursal: int | None, hoy: date, dias: int) -> Dict[str, Any]:
        ayer = hoy - timedelta(days=1)
        inicio_mes = hoy.replace(day=1)
        fin_mes_ant = inicio_mes - timedelta(days=1)
        inicio_mes_ant = fin_mes_ant.replace(day=1)
        fecha_desde = hoy - timedelta(days=dias - 1)

        suc_filter = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
        params: Dict[str, Any] = {
            "hoy": hoy,
            "ayer": ayer,
            "inicio_mes": inicio_mes,
            "inicio_mes_ant": inicio_mes_ant,
            "fin_mes_ant": fin_mes_ant,
            "fecha_desde": fecha_desde,
        }
        if id_sucursal is not None:
            params["id_s"] = id_sucursal

        hoy_monto = Decimal("0.00")
        hoy_cant = 0
        ayer_monto = Decimal("0.00")
        mes_actual_monto = Decimal("0.00")
        mes_actual_cant = 0
        mes_ant_monto = Decimal("0.00")
        mapa_serie: Dict[str, Dict[str, Any]] = {}

        try:
            sql_agg = text(f"""
                SELECT
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :hoy THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS hoy_monto,
                    COUNT(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :hoy THEN 1 END) AS hoy_cantidad,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :ayer THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS ayer_monto,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS mes_actual_monto,
                    COUNT(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy THEN 1 END) AS mes_actual_cantidad,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes_ant AND COALESCE("FechaVenta", "FechaRegistro")::date <= :fin_mes_ant THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS mes_anterior_monto
                FROM public."NotaVenta"
                WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                  AND COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes_ant
                  {suc_filter};
            """)
            row = self.session.execute(sql_agg, params).fetchone()
            if row:
                hoy_monto = Decimal(str(row.hoy_monto or 0))
                hoy_cant = int(row.hoy_cantidad or 0)
                ayer_monto = Decimal(str(row.ayer_monto or 0))
                mes_actual_monto = Decimal(str(row.mes_actual_monto or 0))
                mes_actual_cant = int(row.mes_actual_cantidad or 0)
                mes_ant_monto = Decimal(str(row.mes_anterior_monto or 0))

            sql_serie = text(f"""
                SELECT
                    COALESCE("FechaVenta", "FechaRegistro")::date AS fecha,
                    COALESCE(SUM(COALESCE("ImporteNeto", "TotalVentaBruto", 0)), 0) AS monto,
                    COUNT(*) AS cantidad
                FROM public."NotaVenta"
                WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                  AND COALESCE("FechaVenta", "FechaRegistro")::date >= :fecha_desde
                  AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy
                  {suc_filter}
                GROUP BY 1
                ORDER BY 1 ASC;
            """)
            for r in self.session.execute(sql_serie, params).fetchall():
                f_str = r.fecha.isoformat() if hasattr(r.fecha, "isoformat") else str(r.fecha)
                mapa_serie[f_str] = {
                    "monto": Decimal(str(r.monto or 0)),
                    "cantidad": int(r.cantidad or 0),
                }
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en ventas: {exc}")
            self._safe_rollback()

        serie_diaria = []
        for offset in range(dias):
            dia = fecha_desde + timedelta(days=offset)
            d_str = dia.isoformat()
            item = mapa_serie.get(d_str)
            serie_diaria.append({
                "fecha": d_str,
                "monto": item["monto"] if item else Decimal("0.00"),
                "cantidad": item["cantidad"] if item else 0,
            })

        ticket_prom = (
            (mes_actual_monto / mes_actual_cant).quantize(Decimal("0.01"))
            if mes_actual_cant > 0
            else Decimal("0.00")
        )

        return {
            "hoy_monto": hoy_monto,
            "hoy_cantidad": hoy_cant,
            "ayer_monto": ayer_monto,
            "variacion_dia_pct": self._calc_variacion_pct(hoy_monto, ayer_monto),
            "mes_actual_monto": mes_actual_monto,
            "mes_actual_cantidad": mes_actual_cant,
            "mes_anterior_monto": mes_ant_monto,
            "variacion_mes_pct": self._calc_variacion_pct(mes_actual_monto, mes_ant_monto),
            "ticket_promedio": ticket_prom,
            "serie_diaria": serie_diaria,
        }

    def _bloque_finanzas_ejecutivo(self, id_sucursal: int | None, hoy: date, dias: int) -> Dict[str, Any]:
        fecha_desde = hoy - timedelta(days=dias - 1)
        params_suc = {"id_s": id_sucursal} if id_sucursal is not None else {}

        bancos_list: List[Dict[str, Any]] = []
        total_bancos_bob = Decimal("0.00")
        total_bancos_usd = Decimal("0.00")
        try:
            sql_bancos = text("""
                SELECT
                    "IdCuentaBancaria" AS id_cuenta,
                    "NombreBanco" AS nombre_banco,
                    "Sigla" AS sigla,
                    "NumeroCuenta" AS numero_cuenta,
                    COALESCE("Proposito", 'OPERACIONES_GENERALES') AS proposito,
                    COALESCE("Moneda", 'BOB') AS moneda,
                    COALESCE("SaldoActual", 0) AS saldo_actual,
                    COALESCE("SaldoConciliado", "SaldoActual", 0) AS saldo_conciliado,
                    (COALESCE("SaldoActual", 0) - COALESCE("SaldoConciliado", "SaldoActual", 0)) AS diferencia,
                    "FechaUltimaConciliacion" AS fecha_ultima_conciliacion
                FROM public."CuentaBancariaEmpresa"
                WHERE "Activa" = true
                ORDER BY "IdCuentaBancaria" ASC;
            """)
            for b in self.session.execute(sql_bancos).fetchall():
                s_actual = Decimal(str(b.saldo_actual or 0))
                s_conc = Decimal(str(b.saldo_conciliado or 0))
                moneda = (getattr(b, "moneda", "BOB") or "BOB").upper()
                if moneda == "USD":
                    total_bancos_usd += s_actual
                else:
                    total_bancos_bob += s_actual
                bancos_list.append({
                    "id_cuenta": b.id_cuenta,
                    "nombre_banco": b.nombre_banco,
                    "sigla": b.sigla,
                    "numero_cuenta": b.numero_cuenta,
                    "proposito": b.proposito,
                    "moneda": moneda,
                    "saldo_actual": s_actual,
                    "saldo_conciliado": s_conc,
                    "diferencia": s_actual - s_conc,
                    "fecha_ultima_conciliacion": str(b.fecha_ultima_conciliacion) if b.fecha_ultima_conciliacion else None,
                })
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en bancos: {exc}")
            self._safe_rollback()

        saldo_caja_fisica = Decimal("0.00")
        caja_abierta = False
        try:
            suc_caja = 'AND c."IdSucursal" = :id_s' if id_sucursal is not None else ""
            sql_caja = text(f"""
                SELECT
                    ac."SaldoInicial",
                    COALESCE((
                        SELECT SUM(m."Monto")
                        FROM public."MovimientoCaja" m
                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                          AND cat."TipoMovimiento" = 'Ingreso'
                          AND NOT COALESCE(m."Anulado", false)
                    ), 0) AS ingresos,
                    COALESCE((
                        SELECT SUM(m."Monto")
                        FROM public."MovimientoCaja" m
                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                          AND cat."TipoMovimiento" = 'Egreso'
                          AND NOT COALESCE(m."Anulado", false)
                    ), 0) AS egresos
                FROM public."AperturaCierreCaja" ac
                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                WHERE ac."FechaCierre" IS NULL
                  {suc_caja}
                ORDER BY ac."FechaApertura" DESC;
            """)
            cajas_rows = self.session.execute(sql_caja, params_suc).fetchall()
            if cajas_rows:
                caja_abierta = True
                for cr in cajas_rows:
                    saldo_caja_fisica += (
                        Decimal(str(cr.SaldoInicial or 0))
                        + Decimal(str(cr.ingresos or 0))
                        - Decimal(str(cr.egresos or 0))
                    )
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en caja física: {exc}")
            self._safe_rollback()

        cxc_total = Decimal("0.00")
        cxc_mora = Decimal("0.00")
        cxc_clientes = 0
        try:
            suc_cxc = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
            sql_cxc = text(f"""
                SELECT
                    COALESCE(SUM("SaldoPendiente"), 0) AS total_saldo,
                    COALESCE(SUM(CASE WHEN "FechaVencimiento" < :hoy THEN "SaldoPendiente" ELSE 0 END), 0) AS en_mora,
                    COUNT(DISTINCT "IdCliente") AS clientes_deuda
                FROM public."CuentaCobrar"
                WHERE "SaldoPendiente" > 0
                  {suc_cxc};
            """)
            params_cxc = {"hoy": hoy, **params_suc}
            row_cxc = self.session.execute(sql_cxc, params_cxc).fetchone()
            if row_cxc:
                cxc_total = Decimal(str(row_cxc.total_saldo or 0))
                cxc_mora = Decimal(str(row_cxc.en_mora or 0))
                cxc_clientes = int(row_cxc.clientes_deuda or 0)
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en CxC: {exc}")
            self._safe_rollback()

        cxp_total = Decimal("0.00")
        cxp_vencida = Decimal("0.00")
        try:
            sql_cxp = text("""
                SELECT
                    COALESCE(SUM("SaldoPendiente"), 0) AS saldo_total,
                    COALESCE(SUM(CASE WHEN "FechaRecepcion" < :fecha_limite THEN "SaldoPendiente" ELSE 0 END), 0) AS vencida
                FROM public."CuentaPagarProveedor"
                WHERE "SaldoPendiente" > 0;
            """)
            row_cxp = self.session.execute(sql_cxp, {"fecha_limite": hoy - timedelta(days=30)}).fetchone()
            if row_cxp:
                cxp_total = Decimal(str(row_cxp.saldo_total or 0))
                cxp_vencida = Decimal(str(row_cxp.vencida or 0))
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en CxP: {exc}")
            self._safe_rollback()

        vales_cant = 0
        vales_monto = Decimal("0.00")
        try:
            suc_vales = 'AND c."IdSucursal" = :id_s' if id_sucursal is not None else ""
            sql_vales = text(f"""
                SELECT
                    COUNT(*) AS cantidad,
                    COALESCE(SUM(COALESCE(sc."MontoGastoReal", sc."MontoSolicitado")), 0) AS monto
                FROM public."SolicitudCajaChica" sc
                LEFT JOIN public."Caja" c ON sc."IdCaja" = c."IdCaja"
                WHERE sc."AprobacionGerencia" = 'PENDIENTE'
                  AND sc."Estado" IN ('RENDIDO', 'Rendido', 'Rendida')
                  {suc_vales};
            """)
            row_vales = self.session.execute(sql_vales, params_suc).fetchone()
            if row_vales:
                vales_cant = int(row_vales.cantidad or 0)
                vales_monto = Decimal(str(row_vales.monto or 0))
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en caja chica: {exc}")
            self._safe_rollback()

        flujo_ing = Decimal("0.00")
        flujo_egr = Decimal("0.00")
        try:
            suc_mov = 'AND m."IdSucursal" = :id_s AND COALESCE(m."es_corporativo", false) = false' if id_sucursal is not None else ""
            sql_flujo = text(f"""
                SELECT
                    COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Ingreso' THEN m."Monto" ELSE 0 END), 0) AS ingresos,
                    COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Egreso' THEN m."Monto" ELSE 0 END), 0) AS egresos
                FROM public."MovimientoCaja" m
                JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                WHERE NOT COALESCE(m."Anulado", false)
                  AND m."FechaMovimiento"::date >= :fecha_desde
                  AND m."FechaMovimiento"::date <= :hoy
                  {suc_mov};
            """)
            row_flujo = self.session.execute(sql_flujo, {"fecha_desde": fecha_desde, "hoy": hoy, **params_suc}).fetchone()
            if row_flujo:
                flujo_ing = Decimal(str(row_flujo.ingresos or 0))
                flujo_egr = Decimal(str(row_flujo.egresos or 0))
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en flujo período: {exc}")
            self._safe_rollback()

        cxc_morosidad_pct = round(float((cxc_mora / cxc_total) * 100), 2) if cxc_total > 0 else 0.0

        return {
            "bancos": bancos_list,
            "finanzas": {
                "liquidez_total_bob": total_bancos_bob + saldo_caja_fisica,
                "total_bancos_bob": total_bancos_bob,
                "total_bancos_usd": total_bancos_usd,
                "saldo_caja_fisica": saldo_caja_fisica,
                "caja_abierta": caja_abierta,
                "cxc_saldo_total": cxc_total,
                "cxc_en_mora": cxc_mora,
                "cxc_morosidad_pct": cxc_morosidad_pct,
                "cxc_clientes_deuda": cxc_clientes,
                "cxp_saldo_total": cxp_total,
                "cxp_vencida": cxp_vencida,
                "caja_chica_pendientes_cantidad": vales_cant,
                "caja_chica_pendientes_monto": vales_monto,
                "flujo_periodo": {
                    "ingresos": flujo_ing,
                    "egresos": flujo_egr,
                    "neto": flujo_ing - flujo_egr,
                },
            },
        }

    def _bloque_logistica_ejecutivo(self, id_sucursal: int | None, hoy: date) -> Dict[str, Any]:
        suc_filter = 'AND r."IdSucursal" = :id_s' if id_sucursal is not None else ""
        params: Dict[str, Any] = {"hoy": hoy}
        if id_sucursal is not None:
            params["id_s"] = id_sucursal

        asignaciones_hoy = 0
        rutas_en_curso = 0
        rutas_finalizadas = 0
        paradas_programadas = 0
        paradas_completadas = 0
        cobrado_hoy_ruta = Decimal("0.00")
        solicitudes_carga = 0

        try:
            sql_rutas = text(f"""
                SELECT
                    COUNT(*) AS asignaciones_hoy,
                    COUNT(CASE WHEN UPPER(COALESCE(ar."estado_operativo", ar."Estado", '')) IN ('EN_RUTA', 'EN_CURSO', 'CARGADO', 'ACTIVA', 'DESPACHADA') THEN 1 END) AS rutas_en_curso,
                    COUNT(CASE WHEN UPPER(COALESCE(ar."estado_operativo", ar."Estado", '')) IN ('COMPLETADA', 'FINALIZADA', 'LIQUIDADA', 'CERRADA') THEN 1 END) AS rutas_finalizadas
                FROM public."AsignacionRuta" ar
                JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE ar."FechaAsignacion" = :hoy
                  {suc_filter};
            """)
            row_r = self.session.execute(sql_rutas, params).fetchone()
            if row_r:
                asignaciones_hoy = int(row_r.asignaciones_hoy or 0)
                rutas_en_curso = int(row_r.rutas_en_curso or 0)
                rutas_finalizadas = int(row_r.rutas_finalizadas or 0)

            sql_paradas = text(f"""
                SELECT
                    COALESCE(SUM(GREATEST(
                        COALESCE((SELECT COUNT(*) FROM public."RutaPuntoVenta" rpv WHERE rpv."IdRutaDistribucion" = ar."IdRutaDistribucion"), 0),
                        COALESCE((SELECT COUNT(DISTINCT p."IdPuntoVenta") FROM public."Pedido" p WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"), 0)
                    )), 0) AS paradas_programadas,
                    COALESCE(SUM(COALESCE((
                        SELECT COUNT(DISTINCT p."IdPuntoVenta")
                        FROM public."Pedido" p
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                          AND p."IdEstadoPedido" = 3
                    ), 0)), 0) AS paradas_completadas,
                    COALESCE(SUM(COALESCE((
                        SELECT SUM(pp."Monto")
                        FROM public."PagoPedido" pp
                        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                    ), 0)), 0) AS cobrado_hoy_ruta
                FROM public."AsignacionRuta" ar
                JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE ar."FechaAsignacion" = :hoy
                  {suc_filter};
            """)
            row_p = self.session.execute(sql_paradas, params).fetchone()
            if row_p:
                paradas_programadas = int(row_p.paradas_programadas or 0)
                paradas_completadas = int(row_p.paradas_completadas or 0)
                cobrado_hoy_ruta = Decimal(str(row_p.cobrado_hoy_ruta or 0))
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en logística: {exc}")
            self._safe_rollback()

        try:
            params_sc = {"id_s": id_sucursal} if id_sucursal is not None else {}
            sql_sc = text(f"""
                SELECT COUNT(*) AS cant
                FROM public."solicitud_carga_camion" s
                LEFT JOIN public."AsignacionRuta" ar ON s."id_asignacion_ruta" = ar."IdAsignacionRuta"
                LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE UPPER(COALESCE(s."estado", '')) = 'PENDIENTE'
                  {suc_filter};
            """)
            row_sc = self.session.execute(sql_sc, params_sc).fetchone()
            if row_sc:
                solicitudes_carga = int(row_sc.cant or 0)
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en solicitudes carga: {exc}")
            self._safe_rollback()

        efectividad_pct = (
            round((paradas_completadas / paradas_programadas) * 100, 2)
            if paradas_programadas > 0
            else 0.0
        )

        return {
            "asignaciones_hoy": asignaciones_hoy,
            "rutas_en_curso": rutas_en_curso,
            "rutas_finalizadas": rutas_finalizadas,
            "paradas_programadas": paradas_programadas,
            "paradas_completadas": paradas_completadas,
            "efectividad_pct": efectividad_pct,
            "cobrado_hoy_ruta": cobrado_hoy_ruta,
            "solicitudes_carga_pendientes": solicitudes_carga,
        }

    def _bloque_rrhh_ejecutivo(self, id_sucursal: int | None, hoy: date) -> Dict[str, Any]:
        empleados_activos = 0
        asistencias_hoy = 0
        masa_salarial = Decimal("0.00")
        try:
            if id_sucursal is not None:
                sql = text("""
                    SELECT
                        (SELECT COUNT(*) FROM public."DatosLaboralesEmpleado" d JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE d."Activo" = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS empleados_activos,
                        (SELECT COUNT(*) FROM public."AsistenciaDiaria" a JOIN public."DatosLaboralesEmpleado" d ON a."IdUsuario" = d."IdUsuario" JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE a."Fecha" = :hoy AND a."HoraEntrada" IS NOT NULL AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS asistencias_hoy,
                        (SELECT COALESCE(SUM(d."SueldoBasico"), 0) FROM public."DatosLaboralesEmpleado" d JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE d."Activo" = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS masa_salarial_mensual;
                """)
                row = self.session.execute(sql, {"id_s": id_sucursal, "hoy": hoy}).fetchone()
            else:
                sql = text("""
                    SELECT
                        (SELECT COUNT(*) FROM public."DatosLaboralesEmpleado" WHERE "Activo" = true) AS empleados_activos,
                        (SELECT COUNT(*) FROM public."AsistenciaDiaria" WHERE "Fecha" = :hoy AND "HoraEntrada" IS NOT NULL) AS asistencias_hoy,
                        (SELECT COALESCE(SUM("SueldoBasico"), 0) FROM public."DatosLaboralesEmpleado" WHERE "Activo" = true) AS masa_salarial_mensual;
                """)
                row = self.session.execute(sql, {"hoy": hoy}).fetchone()
            if row:
                empleados_activos = int(row.empleados_activos or 0)
                asistencias_hoy = int(row.asistencias_hoy or 0)
                masa_salarial = Decimal(str(row.masa_salarial_mensual or 0))
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en RRHH: {exc}")
            self._safe_rollback()

        return {
            "empleados_activos": empleados_activos,
            "asistencias_hoy": asistencias_hoy,
            "masa_salarial_mensual": masa_salarial,
        }

    def _bloque_comparativo_sucursales(self, hoy: date) -> List[Dict[str, Any]]:
        inicio_mes = hoy.replace(day=1)
        comparativo: List[Dict[str, Any]] = []
        try:
            sucursales = self.session.execute(text("""
                SELECT id, nombre
                FROM public.sucursales
                WHERE COALESCE(activa, true) = true
                ORDER BY id ASC;
            """)).fetchall()

            ventas_map: Dict[int, Decimal] = {}
            for r in self.session.execute(text("""
                SELECT "IdSucursal" AS sid, COALESCE(SUM(COALESCE("ImporteNeto", "TotalVentaBruto", 0)), 0) AS total
                FROM public."NotaVenta"
                WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                  AND COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes
                  AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy
                  AND "IdSucursal" IS NOT NULL
                GROUP BY "IdSucursal";
            """), {"inicio_mes": inicio_mes, "hoy": hoy}).fetchall():
                ventas_map[int(r.sid)] = Decimal(str(r.total or 0))

            cxc_map: Dict[int, Decimal] = {}
            for r in self.session.execute(text("""
                SELECT "IdSucursal" AS sid, COALESCE(SUM("SaldoPendiente"), 0) AS total
                FROM public."CuentaCobrar"
                WHERE "SaldoPendiente" > 0 AND "IdSucursal" IS NOT NULL
                GROUP BY "IdSucursal";
            """)).fetchall():
                cxc_map[int(r.sid)] = Decimal(str(r.total or 0))

            rutas_map: Dict[int, int] = {}
            for r in self.session.execute(text("""
                SELECT r."IdSucursal" AS sid, COUNT(*) AS cant
                FROM public."AsignacionRuta" ar
                JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE ar."FechaAsignacion" = :hoy AND r."IdSucursal" IS NOT NULL
                GROUP BY r."IdSucursal";
            """), {"hoy": hoy}).fetchall():
                rutas_map[int(r.sid)] = int(r.cant or 0)

            caja_map: Dict[int, Decimal] = {}
            for r in self.session.execute(text("""
                SELECT
                    c."IdSucursal" AS sid,
                    ac."SaldoInicial",
                    COALESCE((
                        SELECT SUM(m."Monto")
                        FROM public."MovimientoCaja" m
                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                          AND cat."TipoMovimiento" = 'Ingreso'
                          AND NOT COALESCE(m."Anulado", false)
                    ), 0) AS ingresos,
                    COALESCE((
                        SELECT SUM(m."Monto")
                        FROM public."MovimientoCaja" m
                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                          AND cat."TipoMovimiento" = 'Egreso'
                          AND NOT COALESCE(m."Anulado", false)
                    ), 0) AS egresos
                FROM public."AperturaCierreCaja" ac
                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                WHERE ac."FechaCierre" IS NULL AND c."IdSucursal" IS NOT NULL;
            """)).fetchall():
                sid_c = int(r.sid)
                saldo = (
                    Decimal(str(r.SaldoInicial or 0))
                    + Decimal(str(r.ingresos or 0))
                    - Decimal(str(r.egresos or 0))
                )
                caja_map[sid_c] = caja_map.get(sid_c, Decimal("0.00")) + saldo

            for s in sucursales:
                sid_s = int(s.id)
                comparativo.append({
                    "id_sucursal": sid_s,
                    "nombre": s.nombre,
                    "ventas_mes": ventas_map.get(sid_s, Decimal("0.00")),
                    "cartera_cxc": cxc_map.get(sid_s, Decimal("0.00")),
                    "rutas_hoy": rutas_map.get(sid_s, 0),
                    "caja_actual": caja_map.get(sid_s, Decimal("0.00")),
                })
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback en comparativo sucursales: {exc}")
            self._safe_rollback()

        return comparativo

    def _ejecutar_dashboard_consolidado_pg(
        self,
        id_sucursal: int | None,
        hoy: date,
        dias: int
    ) -> Optional[Dict[str, Any]]:
        """
        Ruta rápida PostgreSQL: consolida las métricas escalares y listas del
        dashboard ejecutivo en solo 2 round-trips CTE (en lugar de 19 consultas
        secuenciales) para minimizar latencia contra Supabase remoto.
        Retorna None si el entorno (ej. mock en tests o tabla opcional ausente)
        requiere caer al modo modular bloque por bloque.
        """
        ayer = hoy - timedelta(days=1)
        inicio_mes = hoy.replace(day=1)
        fin_mes_ant = inicio_mes - timedelta(days=1)
        inicio_mes_ant = fin_mes_ant.replace(day=1)
        fecha_desde = hoy - timedelta(days=dias - 1)
        fecha_limite_cxp = hoy - timedelta(days=30)

        suc_nv = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_caja = 'AND c."IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_cxc = 'AND "IdSucursal" = :id_s' if id_sucursal is not None else ""
        suc_mov = 'AND m."IdSucursal" = :id_s AND COALESCE(m."es_corporativo", false) = false' if id_sucursal is not None else ""
        suc_ruta = 'AND r."IdSucursal" = :id_s' if id_sucursal is not None else ""

        params: Dict[str, Any] = {
            "hoy": hoy,
            "ayer": ayer,
            "inicio_mes": inicio_mes,
            "inicio_mes_ant": inicio_mes_ant,
            "fin_mes_ant": fin_mes_ant,
            "fecha_desde": fecha_desde,
            "fecha_limite_cxp": fecha_limite_cxp,
        }
        if id_sucursal is not None:
            params["id_s"] = id_sucursal

        rrhh_cte = (
            """
                rrhh_cte AS (
                    SELECT
                        (SELECT COUNT(*) FROM public."DatosLaboralesEmpleado" d JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE d."Activo" = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS empleados_activos,
                        (SELECT COUNT(*) FROM public."AsistenciaDiaria" a JOIN public."DatosLaboralesEmpleado" d ON a."IdUsuario" = d."IdUsuario" JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE a."Fecha" = :hoy AND a."HoraEntrada" IS NOT NULL AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS asistencias_hoy,
                        (SELECT COALESCE(SUM(d."SueldoBasico"), 0) FROM public."DatosLaboralesEmpleado" d JOIN public."Usuario" u ON d."IdUsuario" = u."IdUsuario" WHERE d."Activo" = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) AS masa_salarial_mensual
                )
            """
            if id_sucursal is not None
            else """
                rrhh_cte AS (
                    SELECT
                        (SELECT COUNT(*) FROM public."DatosLaboralesEmpleado" WHERE "Activo" = true) AS empleados_activos,
                        (SELECT COUNT(*) FROM public."AsistenciaDiaria" WHERE "Fecha" = :hoy AND "HoraEntrada" IS NOT NULL) AS asistencias_hoy,
                        (SELECT COALESCE(SUM("SueldoBasico"), 0) FROM public."DatosLaboralesEmpleado" WHERE "Activo" = true) AS masa_salarial_mensual
                )
            """
        )

        sql_escalares = text(f"""
            WITH
            ventas_cte AS (
                SELECT
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :hoy THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS hoy_monto,
                    COUNT(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :hoy THEN 1 END) AS hoy_cant,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date = :ayer THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS ayer_monto,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS mes_actual_monto,
                    COUNT(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy THEN 1 END) AS mes_actual_cant,
                    COALESCE(SUM(CASE WHEN COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes_ant AND COALESCE("FechaVenta", "FechaRegistro")::date <= :fin_mes_ant THEN COALESCE("ImporteNeto", "TotalVentaBruto", 0) ELSE 0 END), 0) AS mes_ant_monto
                FROM public."NotaVenta"
                WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                  AND COALESCE("FechaVenta", "FechaRegistro")::date >= :inicio_mes_ant
                  AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy
                  {suc_nv}
            ),
            caja_cte AS (
                SELECT
                    COUNT(*) > 0 AS caja_abierta,
                    COALESCE(SUM(
                        COALESCE(ac."SaldoInicial", 0)
                        + COALESCE((
                            SELECT SUM(m."Monto")
                            FROM public."MovimientoCaja" m
                            JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                            WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                              AND cat."TipoMovimiento" = 'Ingreso'
                              AND NOT COALESCE(m."Anulado", false)
                        ), 0)
                        - COALESCE((
                            SELECT SUM(m."Monto")
                            FROM public."MovimientoCaja" m
                            JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                            WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                              AND cat."TipoMovimiento" = 'Egreso'
                              AND NOT COALESCE(m."Anulado", false)
                        ), 0)
                    ), 0) AS saldo_caja_fisica
                FROM public."AperturaCierreCaja" ac
                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                WHERE ac."FechaCierre" IS NULL
                  {suc_caja}
            ),
            cxc_cte AS (
                SELECT
                    COALESCE(SUM("SaldoPendiente"), 0) AS total_saldo,
                    COALESCE(SUM(CASE WHEN "FechaVencimiento" < :hoy THEN "SaldoPendiente" ELSE 0 END), 0) AS en_mora,
                    COUNT(DISTINCT "IdCliente") AS clientes_deuda
                FROM public."CuentaCobrar"
                WHERE "SaldoPendiente" > 0
                  {suc_cxc}
            ),
            cxp_cte AS (
                SELECT
                    COALESCE(SUM("SaldoPendiente"), 0) AS saldo_total,
                    COALESCE(SUM(CASE WHEN "FechaRecepcion" < :fecha_limite_cxp THEN "SaldoPendiente" ELSE 0 END), 0) AS vencida
                FROM public."CuentaPagarProveedor"
                WHERE "SaldoPendiente" > 0
            ),
            vales_cte AS (
                SELECT
                    COUNT(*) AS cantidad,
                    COALESCE(SUM(COALESCE(sc."MontoGastoReal", sc."MontoSolicitado")), 0) AS monto
                FROM public."SolicitudCajaChica" sc
                LEFT JOIN public."Caja" c ON sc."IdCaja" = c."IdCaja"
                WHERE sc."AprobacionGerencia" = 'PENDIENTE'
                  AND sc."Estado" IN ('RENDIDO', 'Rendido', 'Rendida')
                  {suc_caja}
            ),
            flujo_cte AS (
                SELECT
                    COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Ingreso' THEN m."Monto" ELSE 0 END), 0) AS ingresos,
                    COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Egreso' THEN m."Monto" ELSE 0 END), 0) AS egresos
                FROM public."MovimientoCaja" m
                JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                WHERE NOT COALESCE(m."Anulado", false)
                  AND m."FechaMovimiento"::date >= :fecha_desde
                  AND m."FechaMovimiento"::date <= :hoy
                  {suc_mov}
            ),
            logistica_cte AS (
                SELECT
                    COUNT(*) AS asignaciones_hoy,
                    COUNT(CASE WHEN UPPER(COALESCE(ar."estado_operativo", ar."Estado", '')) IN ('EN_RUTA', 'EN_CURSO', 'CARGADO', 'ACTIVA', 'DESPACHADA') THEN 1 END) AS rutas_en_curso,
                    COUNT(CASE WHEN UPPER(COALESCE(ar."estado_operativo", ar."Estado", '')) IN ('COMPLETADA', 'FINALIZADA', 'LIQUIDADA', 'CERRADA') THEN 1 END) AS rutas_finalizadas,
                    COALESCE(SUM(GREATEST(
                        COALESCE((SELECT COUNT(*) FROM public."RutaPuntoVenta" rpv WHERE rpv."IdRutaDistribucion" = ar."IdRutaDistribucion"), 0),
                        COALESCE((SELECT COUNT(DISTINCT p."IdPuntoVenta") FROM public."Pedido" p WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"), 0)
                    )), 0) AS paradas_programadas,
                    COALESCE(SUM(COALESCE((
                        SELECT COUNT(DISTINCT p."IdPuntoVenta")
                        FROM public."Pedido" p
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                          AND p."IdEstadoPedido" = 3
                    ), 0)), 0) AS paradas_completadas,
                    COALESCE(SUM(COALESCE((
                        SELECT SUM(pp."Monto")
                        FROM public."PagoPedido" pp
                        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                    ), 0)), 0) AS cobrado_hoy_ruta
                FROM public."AsignacionRuta" ar
                JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE ar."FechaAsignacion" = :hoy
                  {suc_ruta}
            ),
            sc_cte AS (
                SELECT COUNT(*) AS cant
                FROM public."solicitud_carga_camion" s
                LEFT JOIN public."AsignacionRuta" ar ON s."id_asignacion_ruta" = ar."IdAsignacionRuta"
                LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
                WHERE UPPER(COALESCE(s."estado", '')) = 'PENDIENTE'
                  {suc_ruta}
            ),
            pd_cte AS (
                SELECT COUNT(*) AS cant
                FROM public.pedidos_distribuidores
                WHERE UPPER(COALESCE(estado, '')) = 'PENDIENTE'
            ),
            {rrhh_cte}
            SELECT
                v.hoy_monto, v.hoy_cant, v.ayer_monto, v.mes_actual_monto, v.mes_actual_cant, v.mes_ant_monto,
                cj.caja_abierta, cj.saldo_caja_fisica,
                cxc.total_saldo AS cxc_total, cxc.en_mora AS cxc_mora, cxc.clientes_deuda AS cxc_clientes,
                cxp.saldo_total AS cxp_total, cxp.vencida AS cxp_vencida,
                vl.cantidad AS vales_cant, vl.monto AS vales_monto,
                fl.ingresos AS flujo_ing, fl.egresos AS flujo_egr,
                lg.asignaciones_hoy, lg.rutas_en_curso, lg.rutas_finalizadas,
                lg.paradas_programadas, lg.paradas_completadas, lg.cobrado_hoy_ruta,
                sc.cant AS solicitudes_carga,
                pd.cant AS pedidos_distribuidores,
                rh.empleados_activos, rh.asistencias_hoy, rh.masa_salarial_mensual
            FROM ventas_cte v, caja_cte cj, cxc_cte cxc, cxp_cte cxp, vales_cte vl,
                 flujo_cte fl, logistica_cte lg, sc_cte sc, pd_cte pd, rrhh_cte rh;
        """)

        sql_listas = text(f"""
            SELECT json_build_object(
                'bancos', COALESCE((
                    SELECT json_agg(row_to_json(t)) FROM (
                        SELECT
                            "IdCuentaBancaria" AS id_cuenta,
                            "NombreBanco" AS nombre_banco,
                            "Sigla" AS sigla,
                            "NumeroCuenta" AS numero_cuenta,
                            COALESCE("Proposito", 'OPERACIONES_GENERALES') AS proposito,
                            COALESCE("Moneda", 'BOB') AS moneda,
                            COALESCE("SaldoActual", 0) AS saldo_actual,
                            COALESCE("SaldoConciliado", "SaldoActual", 0) AS saldo_conciliado,
                            (COALESCE("SaldoActual", 0) - COALESCE("SaldoConciliado", "SaldoActual", 0)) AS diferencia,
                            "FechaUltimaConciliacion"::text AS fecha_ultima_conciliacion
                        FROM public."CuentaBancariaEmpresa"
                        WHERE "Activa" = true
                        ORDER BY "IdCuentaBancaria" ASC
                    ) t
                ), '[]'::json),
                'serie_diaria', COALESCE((
                    SELECT json_agg(row_to_json(t)) FROM (
                        SELECT
                            COALESCE("FechaVenta", "FechaRegistro")::date::text AS fecha,
                            COALESCE(SUM(COALESCE("ImporteNeto", "TotalVentaBruto", 0)), 0) AS monto,
                            COUNT(*) AS cantidad
                        FROM public."NotaVenta"
                        WHERE COALESCE("EstadoCobranza", '') != 'ANULADA'
                          AND COALESCE("FechaVenta", "FechaRegistro")::date >= :fecha_desde
                          AND COALESCE("FechaVenta", "FechaRegistro")::date <= :hoy
                          {suc_nv}
                        GROUP BY 1
                        ORDER BY 1 ASC
                    ) t
                ), '[]'::json),
                'comparativo_sucursales', COALESCE((
                    SELECT json_agg(row_to_json(t)) FROM (
                        SELECT
                            s.id AS id_sucursal,
                            s.nombre AS nombre,
                            COALESCE((
                                SELECT SUM(COALESCE(nv."ImporteNeto", nv."TotalVentaBruto", 0))
                                FROM public."NotaVenta" nv
                                WHERE nv."IdSucursal" = s.id
                                  AND COALESCE(nv."EstadoCobranza", '') != 'ANULADA'
                                  AND COALESCE(nv."FechaVenta", nv."FechaRegistro")::date >= :inicio_mes
                                  AND COALESCE(nv."FechaVenta", nv."FechaRegistro")::date <= :hoy
                            ), 0) AS ventas_mes,
                            COALESCE((
                                SELECT SUM(cc."SaldoPendiente")
                                FROM public."CuentaCobrar" cc
                                WHERE cc."IdSucursal" = s.id AND cc."SaldoPendiente" > 0
                            ), 0) AS cartera_cxc,
                            COALESCE((
                                SELECT COUNT(*)
                                FROM public."AsignacionRuta" ar
                                JOIN public."RutaDistribucion" rd ON ar."IdRutaDistribucion" = rd."IdRutaDistribucion"
                                WHERE rd."IdSucursal" = s.id AND ar."FechaAsignacion" = :hoy
                            ), 0) AS rutas_hoy,
                            COALESCE((
                                SELECT SUM(
                                    COALESCE(ac."SaldoInicial", 0)
                                    + COALESCE((
                                        SELECT SUM(m."Monto")
                                        FROM public."MovimientoCaja" m
                                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                                          AND cat."TipoMovimiento" = 'Ingreso'
                                          AND NOT COALESCE(m."Anulado", false)
                                    ), 0)
                                    - COALESCE((
                                        SELECT SUM(m."Monto")
                                        FROM public."MovimientoCaja" m
                                        JOIN public."CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
                                        WHERE m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
                                          AND cat."TipoMovimiento" = 'Egreso'
                                          AND NOT COALESCE(m."Anulado", false)
                                    ), 0)
                                )
                                FROM public."AperturaCierreCaja" ac
                                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                                WHERE c."IdSucursal" = s.id AND ac."FechaCierre" IS NULL
                            ), 0) AS caja_actual
                        FROM public.sucursales s
                        WHERE COALESCE(s.activa, true) = true
                        ORDER BY s.id ASC
                    ) t
                ), '[]'::json),
                'firmas_recientes', COALESCE((
                    SELECT json_agg(row_to_json(t)) FROM (
                        SELECT
                            f."IdFirma" AS id_firma,
                            f."TipoDocumento" AS tipo_documento,
                            f."IdRegistroDocumento" AS id_registro_documento,
                            f."CodigoReferencia" AS codigo_referencia,
                            f."UrlFotoFirmaSello" AS url_foto_firma_sello,
                            f."Observaciones" AS observaciones,
                            f."FechaFirma"::text AS fecha_firma,
                            TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) AS nombre_usuario,
                            f."IdUsuario" AS id_usuario
                        FROM public."FirmaDigitalDocumento" f
                        JOIN public."Usuario" u ON f."IdUsuario" = u."IdUsuario"
                        ORDER BY f."FechaFirma" DESC
                        LIMIT 10
                    ) t
                ), '[]'::json)
            ) AS payload;
        """)

        try:
            row = self.session.execute(sql_escalares, params).fetchone()
            row_listas = self.session.execute(sql_listas, params).fetchone()
            if not row or not row_listas:
                return None
            payload = getattr(row_listas, "payload", None)
            if not isinstance(payload, dict):
                return None

            hoy_monto = Decimal(str(row.hoy_monto or 0))
            hoy_cant = int(row.hoy_cant or 0)
            ayer_monto = Decimal(str(row.ayer_monto or 0))
            mes_actual_monto = Decimal(str(row.mes_actual_monto or 0))
            mes_actual_cant = int(row.mes_actual_cant or 0)
            mes_ant_monto = Decimal(str(row.mes_ant_monto or 0))
            ticket_prom = (
                (mes_actual_monto / mes_actual_cant).quantize(Decimal("0.01"))
                if mes_actual_cant > 0
                else Decimal("0.00")
            )

            mapa_serie = {}
            for s_item in payload.get("serie_diaria") or []:
                mapa_serie[str(s_item["fecha"])] = {
                    "monto": Decimal(str(s_item.get("monto") or 0)),
                    "cantidad": int(s_item.get("cantidad") or 0),
                }
            serie_diaria = []
            for offset in range(dias):
                d_str = (fecha_desde + timedelta(days=offset)).isoformat()
                it = mapa_serie.get(d_str)
                serie_diaria.append({
                    "fecha": d_str,
                    "monto": it["monto"] if it else Decimal("0.00"),
                    "cantidad": it["cantidad"] if it else 0,
                })

            bancos_list: List[Dict[str, Any]] = []
            total_bancos_bob = Decimal("0.00")
            total_bancos_usd = Decimal("0.00")
            for b in payload.get("bancos") or []:
                s_actual = Decimal(str(b.get("saldo_actual") or 0))
                s_conc = Decimal(str(b.get("saldo_conciliado") or 0))
                moneda = (b.get("moneda") or "BOB").upper()
                if moneda == "USD":
                    total_bancos_usd += s_actual
                else:
                    total_bancos_bob += s_actual
                bancos_list.append({
                    "id_cuenta": int(b["id_cuenta"]),
                    "nombre_banco": b["nombre_banco"],
                    "sigla": b["sigla"],
                    "numero_cuenta": b["numero_cuenta"],
                    "proposito": b["proposito"],
                    "moneda": moneda,
                    "saldo_actual": s_actual,
                    "saldo_conciliado": s_conc,
                    "diferencia": s_actual - s_conc,
                    "fecha_ultima_conciliacion": b.get("fecha_ultima_conciliacion"),
                })

            saldo_caja_fisica = Decimal(str(row.saldo_caja_fisica or 0))
            cxc_total = Decimal(str(row.cxc_total or 0))
            cxc_mora = Decimal(str(row.cxc_mora or 0))
            cxc_morosidad_pct = round(float((cxc_mora / cxc_total) * 100), 2) if cxc_total > 0 else 0.0
            flujo_ing = Decimal(str(row.flujo_ing or 0))
            flujo_egr = Decimal(str(row.flujo_egr or 0))
            paradas_prog = int(row.paradas_programadas or 0)
            paradas_comp = int(row.paradas_completadas or 0)
            efectividad_pct = round((paradas_comp / paradas_prog) * 100, 2) if paradas_prog > 0 else 0.0

            comparativo_sucursales = [
                {
                    "id_sucursal": int(s["id_sucursal"]),
                    "nombre": s["nombre"],
                    "ventas_mes": Decimal(str(s.get("ventas_mes") or 0)),
                    "cartera_cxc": Decimal(str(s.get("cartera_cxc") or 0)),
                    "rutas_hoy": int(s.get("rutas_hoy") or 0),
                    "caja_actual": Decimal(str(s.get("caja_actual") or 0)),
                }
                for s in (payload.get("comparativo_sucursales") or [])
            ]

            firmas_recientes = []
            for f in payload.get("firmas_recientes") or []:
                nombre_u = (f.get("nombre_usuario") or "").strip()
                firmas_recientes.append({
                    "id_firma": int(f["id_firma"]),
                    "tipo_documento": f["tipo_documento"],
                    "id_registro_documento": int(f["id_registro_documento"]),
                    "codigo_referencia": f.get("codigo_referencia"),
                    "url_foto_firma_sello": f.get("url_foto_firma_sello"),
                    "observaciones": f.get("observaciones"),
                    "fecha_firma": str(f["fecha_firma"]),
                    "firmado_por": nombre_u if nombre_u else f"Gerencia General (Usuario #{f.get('id_usuario')})",
                })

            return {
                "ventas": {
                    "hoy_monto": hoy_monto,
                    "hoy_cantidad": hoy_cant,
                    "ayer_monto": ayer_monto,
                    "variacion_dia_pct": self._calc_variacion_pct(hoy_monto, ayer_monto),
                    "mes_actual_monto": mes_actual_monto,
                    "mes_actual_cantidad": mes_actual_cant,
                    "mes_anterior_monto": mes_ant_monto,
                    "variacion_mes_pct": self._calc_variacion_pct(mes_actual_monto, mes_ant_monto),
                    "ticket_promedio": ticket_prom,
                    "serie_diaria": serie_diaria,
                },
                "finanzas": {
                    "liquidez_total_bob": total_bancos_bob + saldo_caja_fisica,
                    "total_bancos_bob": total_bancos_bob,
                    "total_bancos_usd": total_bancos_usd,
                    "saldo_caja_fisica": saldo_caja_fisica,
                    "caja_abierta": bool(row.caja_abierta),
                    "cxc_saldo_total": cxc_total,
                    "cxc_en_mora": cxc_mora,
                    "cxc_morosidad_pct": cxc_morosidad_pct,
                    "cxc_clientes_deuda": int(row.cxc_clientes or 0),
                    "cxp_saldo_total": Decimal(str(row.cxp_total or 0)),
                    "cxp_vencida": Decimal(str(row.cxp_vencida or 0)),
                    "caja_chica_pendientes_cantidad": int(row.vales_cant or 0),
                    "caja_chica_pendientes_monto": Decimal(str(row.vales_monto or 0)),
                    "flujo_periodo": {
                        "ingresos": flujo_ing,
                        "egresos": flujo_egr,
                        "neto": flujo_ing - flujo_egr,
                    },
                },
                "bancos": bancos_list,
                "logistica": {
                    "asignaciones_hoy": int(row.asignaciones_hoy or 0),
                    "rutas_en_curso": int(row.rutas_en_curso or 0),
                    "rutas_finalizadas": int(row.rutas_finalizadas or 0),
                    "paradas_programadas": paradas_prog,
                    "paradas_completadas": paradas_comp,
                    "efectividad_pct": efectividad_pct,
                    "cobrado_hoy_ruta": Decimal(str(row.cobrado_hoy_ruta or 0)),
                    "solicitudes_carga_pendientes": int(row.solicitudes_carga or 0),
                },
                "rrhh": {
                    "empleados_activos": int(row.empleados_activos or 0),
                    "asistencias_hoy": int(row.asistencias_hoy or 0),
                    "masa_salarial_mensual": Decimal(str(row.masa_salarial_mensual or 0)),
                },
                "comparativo_sucursales": comparativo_sucursales,
                "pedidos_distribuidores": int(row.pedidos_distribuidores or 0),
                "firmas_recientes": firmas_recientes,
            }
        except Exception as exc:
            logger.warning(f"Dashboard ejecutivo - fallback a modo modular: {exc}")
            self._safe_rollback()
            return None

    def ObtenerDashboardEjecutivo(
        self,
        id_sucursal: int | None = None,
        dias: int = 7,
        force_refresh: bool = False
    ) -> Dict[str, Any]:
        cache_key = f"gerencia:dashboard_ejecutivo:{id_sucursal or 'todas'}:{dias}"
        if not force_refresh:
            cached_val = memory_cache.get(cache_key)
            if cached_val is not None:
                self.last_cache_hit = True
                resultado_hit = dict(cached_val)
                meta_prev = dict(cached_val.get("meta_cache") or {})
                meta_prev["hit"] = True
                meta_prev.setdefault("ttl_segundos", 60)
                meta_prev.setdefault("generado_en", ahora_bolivia().isoformat())
                resultado_hit["meta_cache"] = meta_prev
                return resultado_hit

        self.last_cache_hit = False
        hoy = fecha_actual_bolivia()
        hoy_str = hoy.isoformat()
        ahora_iso = ahora_bolivia().isoformat()

        consolidado = self._ejecutar_dashboard_consolidado_pg(id_sucursal, hoy, dias)
        if consolidado is not None:
            ventas = consolidado["ventas"]
            finanzas = consolidado["finanzas"]
            bancos_list = consolidado["bancos"]
            logistica = consolidado["logistica"]
            rrhh = consolidado["rrhh"]
            comparativo_sucursales = consolidado["comparativo_sucursales"]
            pedidos_distribuidores = consolidado["pedidos_distribuidores"]
            firmas_recientes = consolidado["firmas_recientes"]
        else:
            ventas = self._bloque_ventas_ejecutivo(id_sucursal, hoy, dias)
            fin_data = self._bloque_finanzas_ejecutivo(id_sucursal, hoy, dias)
            finanzas = fin_data["finanzas"]
            bancos_list = fin_data["bancos"]
            logistica = self._bloque_logistica_ejecutivo(id_sucursal, hoy)
            rrhh = self._bloque_rrhh_ejecutivo(id_sucursal, hoy)
            comparativo_sucursales = self._bloque_comparativo_sucursales(hoy)

            pedidos_distribuidores = 0
            try:
                row_pd = self.session.execute(text("""
                    SELECT COUNT(*) AS cant
                    FROM public.pedidos_distribuidores
                    WHERE UPPER(COALESCE(estado, '')) = 'PENDIENTE';
                """)).fetchone()
                if row_pd:
                    pedidos_distribuidores = int(row_pd.cant or 0)
            except Exception as exc:
                logger.warning(f"Dashboard ejecutivo - fallback en pedidos distribuidores: {exc}")
                self._safe_rollback()

            firmas_recientes = []
            try:
                for f in self.ListarFirmasHistorial(limit=10):
                    nombre_u = (f.get("NombreUsuario") or "").strip()
                    firmado_por = nombre_u if nombre_u else f"Gerencia General (Usuario #{f.get('IdUsuario')})"
                    firmas_recientes.append({
                        "id_firma": f["IdFirma"],
                        "tipo_documento": f["TipoDocumento"],
                        "id_registro_documento": f["IdRegistroDocumento"],
                        "codigo_referencia": f.get("CodigoReferencia"),
                        "url_foto_firma_sello": f.get("UrlFotoFirmaSello"),
                        "observaciones": f.get("Observaciones"),
                        "fecha_firma": str(f["FechaFirma"]),
                        "firmado_por": firmado_por,
                    })
            except Exception as exc:
                logger.warning(f"Dashboard ejecutivo - fallback en firmas recientes: {exc}")
                self._safe_rollback()

        vales_cant = int(finanzas["caja_chica_pendientes_cantidad"])
        vales_monto = finanzas["caja_chica_pendientes_monto"]
        sol_carga = int(logistica["solicitudes_carga_pendientes"])

        pendientes = {
            "vales_caja_chica": vales_cant,
            "pedidos_distribuidores": pedidos_distribuidores,
            "documentos_por_firmar": vales_cant + pedidos_distribuidores,
            "solicitudes_carga": sol_carga,
        }

        alertas = []
        if vales_cant > 0:
            alertas.append({
                "tipo": "CAJA_CHICA_PENDIENTE",
                "mensaje": f"Hay {vales_cant} vales de caja chica rendidos esperando firma y aprobación (Total: Bs. {vales_monto:.2f})",
                "codigo_referencia": "CAJA_CHICA",
                "fecha": hoy_str,
                "severidad": "WARNING",
            })
        cxc_mora = finanzas["cxc_en_mora"]
        if cxc_mora > 0:
            alertas.append({
                "tipo": "COBRANZA_ALERTA",
                "mensaje": f"Cartera vencida en mora: Bs. {cxc_mora:.2f} requiere seguimiento con supervisión",
                "codigo_referencia": "MORA_CXC",
                "fecha": hoy_str,
                "severidad": "DANGER",
            })
        if pedidos_distribuidores > 0:
            alertas.append({
                "tipo": "PEDIDO_DISTRIBUIDOR_PENDIENTE",
                "mensaje": f"Hay {pedidos_distribuidores} pedidos de distribuidores mayoristas pendientes de aprobación",
                "codigo_referencia": "PEDIDOS_DISTRIBUIDORES",
                "fecha": hoy_str,
                "severidad": "WARNING",
            })
        if sol_carga > 0:
            alertas.append({
                "tipo": "SOLICITUD_CARGA_PENDIENTE",
                "mensaje": f"Existen {sol_carga} solicitudes de carga en ruta pendientes de revisión",
                "codigo_referencia": "SOLICITUDES_CARGA",
                "fecha": hoy_str,
                "severidad": "INFO",
            })

        resultado = {
            "fecha_consulta": hoy_str,
            "dias_periodo": dias,
            "id_sucursal": id_sucursal,
            "ventas": ventas,
            "finanzas": finanzas,
            "logistica": logistica,
            "rrhh": rrhh,
            "pendientes": pendientes,
            "comparativo_sucursales": comparativo_sucursales,
            "bancos": bancos_list,
            "alertas": alertas,
            "firmas_recientes": firmas_recientes,
            "meta_cache": {
                "hit": False,
                "ttl_segundos": 60,
                "generado_en": ahora_iso,
            },
        }

        memory_cache.set(cache_key, resultado, ttl=60)
        return resultado

    # =========================================================================
    # 3. REGISTRO DE FIRMA Y SELLO DIGITAL DE GERENCIA
    # =========================================================================
    def RegistrarFirmaDigital(self, id_usuario: int, datos: dict) -> dict:
        sql = text("""
            INSERT INTO public."FirmaDigitalDocumento" (
                "IdUsuario", "TipoDocumento", "IdRegistroDocumento", 
                "CodigoReferencia", "UrlFotoFirmaSello", "Observaciones"
            ) VALUES (
                :id_usuario, :tipo_doc, :id_reg, :cod_ref, :url_foto, :obs
            ) RETURNING *;
        """)
        res = self.session.execute(sql, {
            "id_usuario": id_usuario,
            "tipo_doc": datos["tipo_documento"],
            "id_reg": datos["id_registro_documento"],
            "cod_ref": datos.get("codigo_referencia"),
            "url_foto": datos.get("url_foto_firma_sello"),
            "obs": datos.get("observaciones")
        }).fetchone()
        self.session.commit()
        return dict(res._mapping)

    def ListarFirmasHistorial(self, limit: int = 20) -> List[Dict[str, Any]]:
        sql = text("""
            SELECT f.*, 
                   CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", '')) as "NombreUsuario"
            FROM public."FirmaDigitalDocumento" f
            JOIN public."Usuario" u ON f."IdUsuario" = u."IdUsuario"
            ORDER BY f."FechaFirma" DESC
            LIMIT :lim;
        """)
        rows = self.session.execute(sql, {"lim": limit}).fetchall()
        return [dict(r._mapping) for r in rows]

    # =========================================================================
    # 4. CONCILIACIÓN DE BANCOS REFERENCIALES (MSC, UNIÓN, BNB)
    # =========================================================================
    def ConciliarCuentaBancaria(self, id_cuenta: int, saldo_conciliado: Decimal, id_usuario: int, obs: Optional[str] = None) -> dict:
        # Obtener saldo anterior
        cta = self.session.execute(
            text('SELECT "SaldoActual", "SaldoConciliado" FROM public."CuentaBancariaEmpresa" WHERE "IdCuentaBancaria" = :id'),
            {"id": id_cuenta}
        ).fetchone()
        saldo_ant = Decimal(str(cta.SaldoConciliado or cta.SaldoActual or 0)) if cta else Decimal("0.00")
        dif = Decimal(str(saldo_conciliado)) - saldo_ant

        # Actualizar cuenta
        sql_update = text("""
            UPDATE public."CuentaBancariaEmpresa"
            SET "SaldoConciliado" = :saldo,
                "FechaUltimaConciliacion" = CURRENT_TIMESTAMP,
                "ObservacionesConciliacion" = :obs
            WHERE "IdCuentaBancaria" = :id
            RETURNING *;
        """)
        res_cta = self.session.execute(sql_update, {
            "saldo": saldo_conciliado,
            "obs": obs,
            "id": id_cuenta
        }).fetchone()

        # Registrar historial
        sql_hist = text("""
            INSERT INTO public."ConciliacionBancariaHistorial" (
                "IdCuentaBancaria", "SaldoAnterior", "SaldoNuevo", 
                "Diferencia", "IdUsuario", "Observacion"
            ) VALUES (
                :id_cuenta, :saldo_ant, :saldo_nuevo, :dif, :id_usuario, :obs
            );
        """)
        self.session.execute(sql_hist, {
            "id_cuenta": id_cuenta,
            "saldo_ant": saldo_ant,
            "saldo_nuevo": saldo_conciliado,
            "dif": dif,
            "id_usuario": id_usuario,
            "obs": obs
        })
        self.session.commit()
        return dict(res_cta._mapping)
