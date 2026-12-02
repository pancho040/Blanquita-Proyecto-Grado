"""optimizacion_rutas_contabilidad_indices_triggers

Revision ID: g5b6c7d8e9f0
Revises: f10a1b2c3d4e
Create Date: 2026-12-02 20:35:00.000000

Optimización de consultas e integridad atómica en Postgres/Supabase estrictamente
para módulos de Rutas/Logística y Contabilidad/Tesorería.
CERO tablas de Planta/Producción (Zona Protegida).
"""
from typing import Sequence, Union
from alembic import op


# revision identifiers, used by Alembic.
revision: str = "g5b6c7d8e9f0"
down_revision: Union[str, Sequence[str], None] = "f10a1b2c3d4e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # =========================================================================
    # 1. ÍNDICES COMPUESTOS (Rutas/Logística y Contabilidad/Tesorería)
    # =========================================================================
    op.execute("""
    -- Logística / Rutas / Pedidos
    CREATE INDEX IF NOT EXISTS idx_pedido_asignacion_estado_pv
        ON public."Pedido" ("IdAsignacionRuta", "IdEstadoPedido", "IdPuntoVenta")
        WHERE "IdAsignacionRuta" IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_pedido_revision_web_fecha
        ON public."Pedido" ("estado_revision_web", "FechaPedido" DESC);

    CREATE INDEX IF NOT EXISTS idx_asignruta_fecha_estado_operativo
        ON public."AsignacionRuta" ("FechaAsignacion" DESC, "estado_operativo", "IdRutaDistribucion");

    CREATE INDEX IF NOT EXISTS idx_rutadistribucion_sucursal_activa_dia
        ON public."RutaDistribucion" ("IdSucursal", "Activa", "dia_semana");

    CREATE INDEX IF NOT EXISTS idx_inv_chofer_sucursal_remanente
        ON public.inventario_chofer (chofer_id, sucursal_id)
        WHERE cantidad_remanente > 0;

    -- Contabilidad / Ventas / CxC / Tesorería / CxP
    CREATE INDEX IF NOT EXISTS idx_notaventa_sucursal_fecha_saldo
        ON public."NotaVenta" ("IdSucursal", "FechaVenta" DESC, "SaldoPendiente");

    CREATE INDEX IF NOT EXISTS idx_notaventa_chofer_fecha
        ON public."NotaVenta" ("IdChofer", "FechaVenta" DESC)
        WHERE "IdChofer" IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_cxc_sucursal_saldo_vencimiento
        ON public."CuentaCobrar" ("IdSucursal", "FechaVencimiento", "IdEstadoCuentaCobrar")
        WHERE "SaldoPendiente" > 0;

    CREATE INDEX IF NOT EXISTS idx_abono_cxc_cuenta_estado
        ON public."AbonoCuentaCobrar" ("IdCuentaCobrar", "EstadoAprobacion", "FechaAbono" ASC);

    CREATE INDEX IF NOT EXISTS idx_movcaja_apertura_anulado_cat
        ON public."MovimientoCaja" ("IdAperturaCierreCaja", "Anulado", "IdCategoriaMovimientoCaja")
        WHERE "IdAperturaCierreCaja" IS NOT NULL;

    CREATE INDEX IF NOT EXISTS idx_movcaja_sucursal_corp_fecha
        ON public."MovimientoCaja" ("IdSucursal", "es_corporativo", "FechaMovimiento" DESC);

    CREATE INDEX IF NOT EXISTS idx_cxp_sucursal_estado_fecha
        ON public."CuentaPagarProveedor" ("IdSucursal", "Estado", "FechaRecepcion" DESC);

    CREATE INDEX IF NOT EXISTS idx_pagocxp_cuenta_fecha
        ON public."PagoCuentaPagar" ("IdCuentaPagar", "FechaPago" DESC);
    """)

    # =========================================================================
    # 2. FUNCIONES RPC DE AGREGACIÓN EN POSTGRES
    # =========================================================================
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_resumen_caja_apertura(p_id_apertura INT)
    RETURNS TABLE (
        total_ingresos NUMERIC(14,2),
        total_egresos NUMERIC(14,2),
        saldo_neto NUMERIC(14,2),
        ingresos_repartidores NUMERIC(14,2),
        ingresos_extraordinarios NUMERIC(14,2),
        egresos_operativos NUMERIC(14,2),
        cantidad_transacciones BIGINT
    )
    LANGUAGE sql
    STABLE
    AS $$
        SELECT
            COALESCE(SUM(m."Monto") FILTER (
                WHERE cat."TipoMovimiento" = 'Ingreso' AND NOT COALESCE(m."Anulado", FALSE)
            ), 0)::NUMERIC(14,2) AS total_ingresos,
            COALESCE(SUM(m."Monto") FILTER (
                WHERE cat."TipoMovimiento" = 'Egreso' AND NOT COALESCE(m."Anulado", FALSE)
            ), 0)::NUMERIC(14,2) AS total_egresos,
            (
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Ingreso' AND NOT COALESCE(m."Anulado", FALSE)
                ), 0)
                - COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Egreso' AND NOT COALESCE(m."Anulado", FALSE)
                ), 0)
            )::NUMERIC(14,2) AS saldo_neto,
            COALESCE(SUM(m."Monto") FILTER (
                WHERE cat."TipoMovimiento" = 'Ingreso'
                  AND NOT COALESCE(m."Anulado", FALSE)
                  AND (
                      LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%repart%'
                      OR LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%cobran%'
                  )
            ), 0)::NUMERIC(14,2) AS ingresos_repartidores,
            COALESCE(SUM(m."Monto") FILTER (
                WHERE cat."TipoMovimiento" = 'Ingreso'
                  AND NOT COALESCE(m."Anulado", FALSE)
                  AND (
                      LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%extra%'
                      OR LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%recicla%'
                  )
            ), 0)::NUMERIC(14,2) AS ingresos_extraordinarios,
            COALESCE(SUM(m."Monto") FILTER (
                WHERE cat."TipoMovimiento" = 'Egreso' AND NOT COALESCE(m."Anulado", FALSE)
            ), 0)::NUMERIC(14,2) AS egresos_operativos,
            COUNT(*) FILTER (
                WHERE NOT COALESCE(m."Anulado", FALSE)
            )::BIGINT AS cantidad_transacciones
        FROM public."MovimientoCaja" m
        JOIN public."CategoriaMovimientoCaja" cat
          ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
        WHERE m."IdAperturaCierreCaja" = p_id_apertura;
    $$;
    """)

    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_resumen_cartera_cxc(p_sucursal_id INT DEFAULT NULL)
    RETURNS TABLE (
        total_cuentas BIGINT,
        total_pendiente NUMERIC(14,2),
        total_vencido NUMERIC(14,2),
        cuentas_vencidas BIGINT
    )
    LANGUAGE sql
    STABLE
    AS $$
        SELECT
            COUNT(*)::BIGINT AS total_cuentas,
            COALESCE(SUM(cxc."SaldoPendiente"), 0)::NUMERIC(14,2) AS total_pendiente,
            COALESCE(SUM(cxc."SaldoPendiente") FILTER (
                WHERE cxc."FechaVencimiento" IS NOT NULL
                  AND CURRENT_DATE > cxc."FechaVencimiento"
            ), 0)::NUMERIC(14,2) AS total_vencido,
            COUNT(*) FILTER (
                WHERE cxc."FechaVencimiento" IS NOT NULL
                  AND CURRENT_DATE > cxc."FechaVencimiento"
            )::BIGINT AS cuentas_vencidas
        FROM public."CuentaCobrar" cxc
        WHERE cxc."SaldoPendiente" > 0
          AND cxc."IdEstadoCuentaCobrar" <> 5
          AND (p_sucursal_id IS NULL OR cxc."IdSucursal" = p_sucursal_id);
    $$;
    """)

    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_resumen_asignacion_ruta(p_asignacion_id INT)
    RETURNS TABLE (
        total_paradas INTEGER,
        paradas_entregadas INTEGER,
        total_recaudado NUMERIC(14,2)
    )
    LANGUAGE sql
    STABLE
    AS $$
        SELECT
            CASE
                WHEN ar."IdAsignacionRuta" IS NULL THEN 0
                ELSE GREATEST(
                    COALESCE((
                        SELECT COUNT(*)
                        FROM public."RutaPuntoVenta" rpv
                        WHERE rpv."IdRutaDistribucion" = ar."IdRutaDistribucion"
                    ), 0),
                    COALESCE((
                        SELECT COUNT(DISTINCT p."IdPuntoVenta")
                        FROM public."Pedido" p
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                    ), 0)
                )
            END::INTEGER AS total_paradas,
            CASE
                WHEN ar."IdAsignacionRuta" IS NULL THEN 0
                ELSE COALESCE((
                    SELECT COUNT(DISTINCT p."IdPuntoVenta")
                    FROM public."Pedido" p
                    WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                      AND p."IdEstadoPedido" = 3
                ), 0)
            END::INTEGER AS paradas_entregadas,
            CASE
                WHEN ar."IdAsignacionRuta" IS NULL THEN 0
                ELSE COALESCE((
                    SELECT SUM(pp."Monto")
                    FROM public."PagoPedido" pp
                    JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
                    WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                ), 0)
            END::NUMERIC(14,2) AS total_recaudado
        FROM (SELECT 1) AS _base
        LEFT JOIN public."AsignacionRuta" ar
          ON ar."IdAsignacionRuta" = p_asignacion_id;
    $$;
    """)

    # =========================================================================
    # 3. TRIGGERS ATÓMICOS DE SINCRONIZACIÓN Y SALDOS
    # =========================================================================

    # 3.1 TrackingChofer: sincronizar ParadasCompletadas y MontoCobradoTotal
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_sync_progreso_tracking_asignacion(p_asignacion_id BIGINT)
    RETURNS VOID
    LANGUAGE plpgsql
    AS $$
    DECLARE
        v_paradas_completadas INTEGER;
        v_monto_cobrado NUMERIC(12,2);
    BEGIN
        IF p_asignacion_id IS NULL THEN
            RETURN;
        END IF;

        SELECT COALESCE(COUNT(DISTINCT p."IdPuntoVenta"), 0)::INTEGER
        INTO v_paradas_completadas
        FROM public."Pedido" p
        WHERE p."IdAsignacionRuta" = p_asignacion_id
          AND p."IdEstadoPedido" = 3;

        SELECT COALESCE(SUM(pp."Monto"), 0)::NUMERIC(12,2)
        INTO v_monto_cobrado
        FROM public."PagoPedido" pp
        JOIN public."Pedido" p ON pp."IdPedido" = p."IdPedido"
        WHERE p."IdAsignacionRuta" = p_asignacion_id;

        UPDATE public."TrackingChofer"
        SET "ParadasCompletadas" = v_paradas_completadas,
            "MontoCobradoTotal" = v_monto_cobrado
        WHERE "IdAsignacionRuta" = p_asignacion_id
          AND (
              "ParadasCompletadas" IS DISTINCT FROM v_paradas_completadas
              OR "MontoCobradoTotal" IS DISTINCT FROM v_monto_cobrado
          );
    END;
    $$;

    CREATE OR REPLACE FUNCTION public.fn_trg_sync_progreso_tracking_pedido()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
        IF TG_OP = 'DELETE' THEN
            PERFORM public.fn_sync_progreso_tracking_asignacion(OLD."IdAsignacionRuta");
            RETURN OLD;
        END IF;

        IF TG_OP = 'UPDATE' AND OLD."IdAsignacionRuta" IS DISTINCT FROM NEW."IdAsignacionRuta" THEN
            PERFORM public.fn_sync_progreso_tracking_asignacion(OLD."IdAsignacionRuta");
        END IF;

        PERFORM public.fn_sync_progreso_tracking_asignacion(NEW."IdAsignacionRuta");
        RETURN NEW;
    END;
    $$;

    DROP TRIGGER IF EXISTS trg_sync_progreso_tracking_pedido ON public."Pedido";
    CREATE TRIGGER trg_sync_progreso_tracking_pedido
    AFTER INSERT OR UPDATE OR DELETE ON public."Pedido"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_sync_progreso_tracking_pedido();

    CREATE OR REPLACE FUNCTION public.fn_trg_sync_progreso_tracking_pago_pedido()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    DECLARE
        v_asignacion_id BIGINT;
        v_old_asignacion_id BIGINT;
    BEGIN
        IF TG_OP = 'DELETE' THEN
            SELECT p."IdAsignacionRuta" INTO v_old_asignacion_id
            FROM public."Pedido" p
            WHERE p."IdPedido" = OLD."IdPedido";

            PERFORM public.fn_sync_progreso_tracking_asignacion(v_old_asignacion_id);
            RETURN OLD;
        END IF;

        IF TG_OP = 'UPDATE' AND OLD."IdPedido" IS DISTINCT FROM NEW."IdPedido" THEN
            SELECT p."IdAsignacionRuta" INTO v_old_asignacion_id
            FROM public."Pedido" p
            WHERE p."IdPedido" = OLD."IdPedido";

            PERFORM public.fn_sync_progreso_tracking_asignacion(v_old_asignacion_id);
        END IF;

        SELECT p."IdAsignacionRuta" INTO v_asignacion_id
        FROM public."Pedido" p
        WHERE p."IdPedido" = NEW."IdPedido";

        PERFORM public.fn_sync_progreso_tracking_asignacion(v_asignacion_id);
        RETURN NEW;
    END;
    $$;

    DROP TRIGGER IF EXISTS trg_sync_progreso_tracking_pago_pedido ON public."PagoPedido";
    CREATE TRIGGER trg_sync_progreso_tracking_pago_pedido
    AFTER INSERT OR UPDATE OR DELETE ON public."PagoPedido"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_sync_progreso_tracking_pago_pedido();
    """)

    # 3.2 CuentaPagarProveedor: recalcular TotalPagado, SaldoPendiente y Estado
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_recalcular_cuenta_pagar(p_id_cxp BIGINT)
    RETURNS VOID
    LANGUAGE plpgsql
    AS $$
    DECLARE
        v_total_pagado NUMERIC(12,2);
        v_tiene_compensacion BOOLEAN;
        v_ultima_fecha DATE;
        v_ultimo_banco TEXT;
    BEGIN
        IF p_id_cxp IS NULL THEN
            RETURN;
        END IF;

        SELECT
            COALESCE(SUM("MontoPagado"), 0)::NUMERIC(12,2),
            COALESCE(BOOL_OR("EsCompensacion"), FALSE),
            MAX("FechaPago")
        INTO v_total_pagado, v_tiene_compensacion, v_ultima_fecha
        FROM public."PagoCuentaPagar"
        WHERE "IdCuentaPagar" = p_id_cxp;

        SELECT "BancoSigla"
        INTO v_ultimo_banco
        FROM public."PagoCuentaPagar"
        WHERE "IdCuentaPagar" = p_id_cxp
          AND "BancoSigla" IS NOT NULL
        ORDER BY "FechaPago" DESC, "IdPagoCuentaPagar" DESC
        LIMIT 1;

        UPDATE public."CuentaPagarProveedor"
        SET "TotalPagado" = v_total_pagado,
            "SaldoPendiente" = GREATEST("PrecioFacturado" - v_total_pagado, 0),
            "Estado" = CASE
                WHEN "Estado" = 'ANULADO' THEN 'ANULADO'
                WHEN GREATEST("PrecioFacturado" - v_total_pagado, 0) = 0 THEN
                    CASE WHEN v_tiene_compensacion THEN 'COMPENSADO' ELSE 'PAGADO' END
                WHEN v_total_pagado > 0 THEN 'PARCIAL'
                ELSE 'PENDIENTE'
            END,
            "FechaPago" = COALESCE(v_ultima_fecha, "FechaPago"),
            "BancoPago" = COALESCE(v_ultimo_banco, "BancoPago")
        WHERE "IdCuentaPagar" = p_id_cxp;
    END;
    $$;

    CREATE OR REPLACE FUNCTION public.fn_trg_recalcular_saldo_cxp()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
        IF TG_OP = 'DELETE' THEN
            PERFORM public.fn_recalcular_cuenta_pagar(OLD."IdCuentaPagar");
            RETURN OLD;
        END IF;

        IF TG_OP = 'UPDATE' AND OLD."IdCuentaPagar" IS DISTINCT FROM NEW."IdCuentaPagar" THEN
            PERFORM public.fn_recalcular_cuenta_pagar(OLD."IdCuentaPagar");
        END IF;

        PERFORM public.fn_recalcular_cuenta_pagar(NEW."IdCuentaPagar");
        RETURN NEW;
    END;
    $$;

    DROP TRIGGER IF EXISTS trg_recalcular_saldo_cxp ON public."PagoCuentaPagar";
    CREATE TRIGGER trg_recalcular_saldo_cxp
    AFTER INSERT OR UPDATE OR DELETE ON public."PagoCuentaPagar"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_recalcular_saldo_cxp();
    """)

    # 3.3 CuentaCobrar: recalcular SaldoPendiente e IdEstadoCuentaCobrar desde abonos aprobados
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_recalcular_cuenta_cobrar(p_id_cxc BIGINT)
    RETURNS VOID
    LANGUAGE plpgsql
    AS $$
    DECLARE
        v_total_abonado NUMERIC(12,2);
    BEGIN
        IF p_id_cxc IS NULL THEN
            RETURN;
        END IF;

        SELECT COALESCE(SUM("MontoAbonado"), 0)::NUMERIC(12,2)
        INTO v_total_abonado
        FROM public."AbonoCuentaCobrar"
        WHERE "IdCuentaCobrar" = p_id_cxc
          AND "EstadoAprobacion" = 'APROBADO';

        UPDATE public."CuentaCobrar"
        SET "SaldoPendiente" = GREATEST("MontoTotal" - v_total_abonado, 0),
            "IdEstadoCuentaCobrar" = CASE
                WHEN "IdEstadoCuentaCobrar" = 5 THEN 5
                WHEN GREATEST("MontoTotal" - v_total_abonado, 0) = 0 THEN 3
                WHEN "IdEstadoCuentaCobrar" = 3 THEN
                    CASE
                        WHEN "FechaVencimiento" IS NOT NULL AND CURRENT_DATE > "FechaVencimiento" THEN 2
                        ELSE 1
                    END
                ELSE "IdEstadoCuentaCobrar"
            END
        WHERE "IdCuentaCobrar" = p_id_cxc;
    END;
    $$;

    CREATE OR REPLACE FUNCTION public.fn_trg_recalcular_saldo_cxc()
    RETURNS TRIGGER
    LANGUAGE plpgsql
    AS $$
    BEGIN
        IF TG_OP = 'INSERT' THEN
            IF NEW."EstadoAprobacion" = 'APROBADO' THEN
                PERFORM public.fn_recalcular_cuenta_cobrar(NEW."IdCuentaCobrar");
            END IF;
            RETURN NEW;
        END IF;

        IF TG_OP = 'DELETE' THEN
            IF OLD."EstadoAprobacion" = 'APROBADO' THEN
                PERFORM public.fn_recalcular_cuenta_cobrar(OLD."IdCuentaCobrar");
            END IF;
            RETURN OLD;
        END IF;

        -- UPDATE
        IF OLD."EstadoAprobacion" IS DISTINCT FROM 'APROBADO'
           AND NEW."EstadoAprobacion" IS DISTINCT FROM 'APROBADO' THEN
            RETURN NEW;
        END IF;

        IF OLD."IdCuentaCobrar" IS DISTINCT FROM NEW."IdCuentaCobrar" THEN
            PERFORM public.fn_recalcular_cuenta_cobrar(OLD."IdCuentaCobrar");
        END IF;

        PERFORM public.fn_recalcular_cuenta_cobrar(NEW."IdCuentaCobrar");
        RETURN NEW;
    END;
    $$;

    DROP TRIGGER IF EXISTS trg_recalcular_saldo_cxc ON public."AbonoCuentaCobrar";
    CREATE TRIGGER trg_recalcular_saldo_cxc
    AFTER INSERT OR UPDATE OR DELETE ON public."AbonoCuentaCobrar"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_recalcular_saldo_cxc();
    """)


def downgrade() -> None:
    # 1. Eliminar triggers y funciones de triggers
    op.execute("""
    DROP TRIGGER IF EXISTS trg_recalcular_saldo_cxc ON public."AbonoCuentaCobrar";
    DROP FUNCTION IF EXISTS public.fn_trg_recalcular_saldo_cxc();
    DROP FUNCTION IF EXISTS public.fn_recalcular_cuenta_cobrar(BIGINT);

    DROP TRIGGER IF EXISTS trg_recalcular_saldo_cxp ON public."PagoCuentaPagar";
    DROP FUNCTION IF EXISTS public.fn_trg_recalcular_saldo_cxp();
    DROP FUNCTION IF EXISTS public.fn_recalcular_cuenta_pagar(BIGINT);

    DROP TRIGGER IF EXISTS trg_sync_progreso_tracking_pago_pedido ON public."PagoPedido";
    DROP FUNCTION IF EXISTS public.fn_trg_sync_progreso_tracking_pago_pedido();
    DROP TRIGGER IF EXISTS trg_sync_progreso_tracking_pedido ON public."Pedido";
    DROP FUNCTION IF EXISTS public.fn_trg_sync_progreso_tracking_pedido();
    DROP FUNCTION IF EXISTS public.fn_sync_progreso_tracking_asignacion(BIGINT);
    """)

    # 2. Eliminar funciones RPC
    op.execute("""
    DROP FUNCTION IF EXISTS public.fn_resumen_asignacion_ruta(INT);
    DROP FUNCTION IF EXISTS public.fn_resumen_cartera_cxc(INT);
    DROP FUNCTION IF EXISTS public.fn_resumen_caja_apertura(INT);
    """)

    # 3. Eliminar índices compuestos
    op.execute("""
    DROP INDEX IF EXISTS public.idx_pagocxp_cuenta_fecha;
    DROP INDEX IF EXISTS public.idx_cxp_sucursal_estado_fecha;
    DROP INDEX IF EXISTS public.idx_movcaja_sucursal_corp_fecha;
    DROP INDEX IF EXISTS public.idx_movcaja_apertura_anulado_cat;
    DROP INDEX IF EXISTS public.idx_abono_cxc_cuenta_estado;
    DROP INDEX IF EXISTS public.idx_cxc_sucursal_saldo_vencimiento;
    DROP INDEX IF EXISTS public.idx_notaventa_chofer_fecha;
    DROP INDEX IF EXISTS public.idx_notaventa_sucursal_fecha_saldo;
    DROP INDEX IF EXISTS public.idx_inv_chofer_sucursal_remanente;
    DROP INDEX IF EXISTS public.idx_rutadistribucion_sucursal_activa_dia;
    DROP INDEX IF EXISTS public.idx_asignruta_fecha_estado_operativo;
    DROP INDEX IF EXISTS public.idx_pedido_revision_web_fecha;
    DROP INDEX IF EXISTS public.idx_pedido_asignacion_estado_pv;
    """)
