-- ============================================================================
-- Vistas SQL e Indices de Rendimiento y Analitica Gerencial - Papelera Blanquita
-- Alcance: Contabilidad/Tesoreria, Ventas/Cartera, Logistica, RRHH, Gerencia.
-- ZONA PROTEGIDA: CERO DDL/DML sobre tablas de Produccion o Inventario de Planta.
-- Idempotente y no destructivo (CREATE OR REPLACE VIEW / CREATE INDEX IF NOT EXISTS).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. INDICES COMPUESTOS (aceleran filtros por fecha, sucursal y saldo)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_notaventa_fecha_sucursal
    ON public."NotaVenta" ("FechaVenta", "IdSucursal");

CREATE INDEX IF NOT EXISTS idx_notaventa_cliente_estado
    ON public."NotaVenta" ("IdCliente", "EstadoCobranza");

CREATE INDEX IF NOT EXISTS idx_detallenotaventa_nota
    ON public."DetalleNotaVenta" ("IdNotaVenta");

CREATE INDEX IF NOT EXISTS idx_cuentacobrar_sucursal_saldo
    ON public."CuentaCobrar" ("IdSucursal", "SaldoPendiente")
    WHERE "SaldoPendiente" > 0;

CREATE INDEX IF NOT EXISTS idx_cuentapagar_sucursal_saldo
    ON public."CuentaPagarProveedor" ("IdSucursal", "SaldoPendiente")
    WHERE "SaldoPendiente" > 0;

CREATE INDEX IF NOT EXISTS idx_movimientocaja_fecha_sucursal_activo
    ON public."MovimientoCaja" ("FechaMovimiento", "IdSucursal")
    WHERE COALESCE("Anulado", false) = false;

CREATE INDEX IF NOT EXISTS idx_asignacionruta_fecha_estado
    ON public."AsignacionRuta" ("FechaAsignacion", "Estado");

CREATE INDEX IF NOT EXISTS idx_rendicionruta_fecha_sucursal
    ON public."RendicionRuta" ("FechaRendicion", "IdSucursal");

CREATE INDEX IF NOT EXISTS idx_asistenciadiaria_fecha_usuario
    ON public."AsistenciaDiaria" ("Fecha", "IdUsuario");

CREATE INDEX IF NOT EXISTS idx_auditlog_fechahora_desc
    ON public."AuditLog" ("FechaHora" DESC);

-- ----------------------------------------------------------------------------
-- 2. VISTA: VENTAS DIARIAS POR SUCURSAL (dinamica sobre tabla sucursales)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_ventas_diarias_sucursal AS
SELECT
    nv."FechaVenta"::date AS fecha,
    COALESCE(nv."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(nv."IdSucursal", 1)) AS sucursal_nombre,
    COALESCE(s.ciudad, 'Sin ciudad') AS ciudad,
    COUNT(*) AS cantidad_notas,
    COALESCE(SUM(nv."TotalVentaBruto"), 0)::numeric(14,2) AS venta_bruta,
    COALESCE(SUM(nv."DescuentoBonificacion"), 0)::numeric(14,2) AS descuentos,
    COALESCE(SUM(nv."ImporteNeto"), 0)::numeric(14,2) AS venta_neta,
    COALESCE(SUM(nv."TotalCancelado"), 0)::numeric(14,2) AS cobrado,
    COALESCE(SUM(nv."SaldoPendiente"), 0)::numeric(14,2) AS saldo_pendiente,
    COALESCE(SUM(nv."MontoEfectivo"), 0)::numeric(14,2) AS monto_efectivo,
    COALESCE(SUM(nv."MontoQR"), 0)::numeric(14,2) AS monto_qr,
    COALESCE(SUM(nv."MontoCredito"), 0)::numeric(14,2) AS monto_credito
FROM public."NotaVenta" nv
LEFT JOIN public.sucursales s ON s.id = COALESCE(nv."IdSucursal", 1)
WHERE COALESCE(nv."EstadoCobranza", '') NOT IN ('ANULADA', 'Anulada')
GROUP BY nv."FechaVenta"::date, COALESCE(nv."IdSucursal", 1), s.nombre, s.ciudad;

-- ----------------------------------------------------------------------------
-- 3. VISTA: VENTAS POR PRODUCTO (para ranking comercial y Pareto 80/20)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_top_productos_ventas AS
SELECT
    nv."FechaVenta"::date AS fecha,
    COALESCE(nv."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(nv."IdSucursal", 1)) AS sucursal_nombre,
    COALESCE(NULLIF(TRIM(d."NombreProducto"), ''), 'Producto #' || COALESCE(d."IdPresentacion"::text, '0')) AS producto,
    COUNT(DISTINCT nv."IdNotaVenta") AS notas_con_producto,
    COALESCE(SUM(d."Cantidad"), 0)::numeric(14,2) AS cantidad_vendida,
    COALESCE(SUM(d."Subtotal"), 0)::numeric(14,2) AS monto_total
FROM public."DetalleNotaVenta" d
INNER JOIN public."NotaVenta" nv ON nv."IdNotaVenta" = d."IdNotaVenta"
LEFT JOIN public.sucursales s ON s.id = COALESCE(nv."IdSucursal", 1)
WHERE COALESCE(nv."EstadoCobranza", '') NOT IN ('ANULADA', 'Anulada')
  AND COALESCE(d."EsBonificacionBandeo", false) = false
GROUP BY nv."FechaVenta"::date, COALESCE(nv."IdSucursal", 1), s.nombre,
         COALESCE(NULLIF(TRIM(d."NombreProducto"), ''), 'Producto #' || COALESCE(d."IdPresentacion"::text, '0'));

-- ----------------------------------------------------------------------------
-- 4. VISTA: CARTERA POR COBRAR CON ANTIGUEDAD (AGING 0-15 / 16-30 / 31-60 / >60)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_cartera_aging_sucursal AS
SELECT
    cc."IdCuentaCobrar" AS id_cuenta_cobrar,
    COALESCE(cc."IdSucursal", c."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(cc."IdSucursal", c."IdSucursal", 1)) AS sucursal_nombre,
    cc."IdCliente" AS id_cliente,
    COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), NULLIF(TRIM(c."RazonSocial"), ''), 'Cliente #' || cc."IdCliente") AS cliente_nombre,
    cc."NumeroNotaVenta" AS numero_nota,
    cc."FechaEmision"::date AS fecha_emision,
    cc."FechaVencimiento"::date AS fecha_vencimiento,
    COALESCE(cc."MontoTotal", 0)::numeric(14,2) AS monto_total,
    COALESCE(cc."SaldoPendiente", 0)::numeric(14,2) AS saldo_pendiente,
    GREATEST(
        COALESCE(cc."DiasMora", 0),
        CASE
            WHEN cc."FechaEmision" IS NOT NULL THEN (CURRENT_DATE - cc."FechaEmision"::date)
            ELSE 0
        END
    ) AS dias_antiguedad,
    CASE
        WHEN GREATEST(COALESCE(cc."DiasMora", 0), COALESCE(CURRENT_DATE - cc."FechaEmision"::date, 0)) <= 15 THEN '0-15 dias'
        WHEN GREATEST(COALESCE(cc."DiasMora", 0), COALESCE(CURRENT_DATE - cc."FechaEmision"::date, 0)) <= 30 THEN '16-30 dias'
        WHEN GREATEST(COALESCE(cc."DiasMora", 0), COALESCE(CURRENT_DATE - cc."FechaEmision"::date, 0)) <= 60 THEN '31-60 dias'
        ELSE 'Mas de 60 dias'
    END AS tramo_aging,
    (GREATEST(COALESCE(cc."DiasMora", 0), COALESCE(CURRENT_DATE - cc."FechaEmision"::date, 0)) > 15) AS en_mora
FROM public."CuentaCobrar" cc
LEFT JOIN public."Cliente" c ON c."IdCliente" = cc."IdCliente"
LEFT JOIN public.sucursales s ON s.id = COALESCE(cc."IdSucursal", c."IdSucursal", 1)
WHERE COALESCE(cc."SaldoPendiente", 0) > 0;

-- ----------------------------------------------------------------------------
-- 5. VISTA: FLUJO DE CAJA DIARIO POR CATEGORIA, METODO Y SUCURSAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_flujo_caja_categorias AS
SELECT
    mc."FechaMovimiento"::date AS fecha,
    COALESCE(mc."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(mc."IdSucursal", 1)) AS sucursal_nombre,
    COALESCE(cat."TipoMovimiento", 'Otro') AS tipo_movimiento,
    COALESCE(cat."NombreCategoria", 'General') AS categoria,
    COALESCE(mc."MetodoPago", 'Efectivo') AS metodo_pago,
    COUNT(*) AS cantidad_movimientos,
    COALESCE(SUM(mc."Monto"), 0)::numeric(14,2) AS monto_total
FROM public."MovimientoCaja" mc
LEFT JOIN public."CategoriaMovimientoCaja" cat
    ON cat."IdCategoriaMovimientoCaja" = mc."IdCategoriaMovimientoCaja"
LEFT JOIN public.sucursales s ON s.id = COALESCE(mc."IdSucursal", 1)
WHERE COALESCE(mc."Anulado", false) = false
GROUP BY mc."FechaMovimiento"::date, COALESCE(mc."IdSucursal", 1), s.nombre,
         COALESCE(cat."TipoMovimiento", 'Otro'), COALESCE(cat."NombreCategoria", 'General'),
         COALESCE(mc."MetodoPago", 'Efectivo');

-- ----------------------------------------------------------------------------
-- 6. VISTA: RENDIMIENTO LOGISTICO DIARIO (RUTAS Y RENDICIONES)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_logistica_rendimiento_diario AS
SELECT
    ar."FechaAsignacion"::date AS fecha,
    COALESCE(rd."IdSucursal", rr."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(rd."IdSucursal", rr."IdSucursal", 1)) AS sucursal_nombre,
    ar."IdAsignacionRuta" AS id_asignacion,
    COALESCE(rd."NombreRuta", 'Ruta #' || ar."IdRutaDistribucion") AS nombre_ruta,
    ar."IdUsuarioRepartidor" AS id_repartidor,
    TRIM(COALESCE(u."PrimerNombre", '') || ' ' || COALESCE(u."ApellidoPaterno", '')) AS repartidor_nombre,
    COALESCE(ar."Estado", 'PENDIENTE') AS estado_ruta,
    COALESCE(rr."MontoTotalCobradoRuta", 0)::numeric(14,2) AS cobrado_ruta,
    COALESCE(rr."MontoEfectivoEntregado", 0)::numeric(14,2) AS efectivo_entregado,
    COALESCE(rr."MontoQrReportado", 0)::numeric(14,2) AS qr_reportado,
    COALESCE(rr."MontoFaltante", 0)::numeric(14,2) AS monto_faltante,
    COALESCE(rr."Conciliada", false) AS conciliada
FROM public."AsignacionRuta" ar
LEFT JOIN public."RutaDistribucion" rd ON rd."IdRutaDistribucion" = ar."IdRutaDistribucion"
LEFT JOIN public."RendicionRuta" rr ON rr."IdAsignacionRuta" = ar."IdAsignacionRuta"
LEFT JOIN public."Usuario" u ON u."IdUsuario" = ar."IdUsuarioRepartidor"
LEFT JOIN public.sucursales s ON s.id = COALESCE(rd."IdSucursal", rr."IdSucursal", 1);

-- ----------------------------------------------------------------------------
-- 7. VISTA: RESUMEN DE PLANILLAS DE RRHH POR PERIODO Y SUCURSAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_rrhh_planillas_resumen AS
SELECT
    pl."IdPlanilla" AS id_planilla,
    COALESCE(pl."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(pl."IdSucursal", 1)) AS sucursal_nombre,
    pn."Anio" AS anio,
    pn."Mes" AS mes,
    COALESCE(pl."TipoPlanilla", 'General') AS tipo_planilla,
    COALESCE(pl."Aprobada", false) AS aprobada,
    COALESCE(pl."TotalSueldoBruto", 0)::numeric(14,2) AS total_bruto,
    COALESCE(pl."TotalHorasExtras", 0)::numeric(14,2) AS total_horas_extra,
    COALESCE(pl."TotalDeducciones", 0)::numeric(14,2) AS total_deducciones,
    COALESCE(pl."TotalLiquido", 0)::numeric(14,2) AS total_liquido,
    (SELECT COUNT(*) FROM public."DetallePlanilla" dp WHERE dp."IdPlanilla" = pl."IdPlanilla") AS total_empleados
FROM public."Planilla" pl
LEFT JOIN public."PeriodoNomina" pn ON pn."IdPeriodoNomina" = pl."IdPeriodoNomina"
LEFT JOIN public.sucursales s ON s.id = COALESCE(pl."IdSucursal", 1);

-- ----------------------------------------------------------------------------
-- 8. VISTA: ASISTENCIA DIARIA AGREGADA POR FECHA Y SUCURSAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_rrhh_asistencia_diaria AS
SELECT
    a."Fecha"::date AS fecha,
    COALESCE(u."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(u."IdSucursal", 1)) AS sucursal_nombre,
    COUNT(*) AS registros,
    COUNT(*) FILTER (WHERE COALESCE(a."EsFalta", false) = true) AS faltas,
    COUNT(*) FILTER (WHERE COALESCE(a."EsFalta", false) = true AND COALESCE(a."FaltaJustificada", false) = true) AS faltas_justificadas,
    COUNT(*) FILTER (WHERE COALESCE(a."MinutosAtraso", 0) > 0) AS atrasos,
    COALESCE(SUM(COALESCE(a."MinutosAtraso", 0)), 0) AS minutos_atraso_total,
    COALESCE(SUM(COALESCE(a."HorasExtraTrabajadas", 0)), 0)::numeric(10,2) AS horas_extra_total
FROM public."AsistenciaDiaria" a
LEFT JOIN public."Usuario" u ON u."IdUsuario" = a."IdUsuario"
LEFT JOIN public.sucursales s ON s.id = COALESCE(u."IdSucursal", 1)
GROUP BY a."Fecha"::date, COALESCE(u."IdSucursal", 1), s.nombre;

-- ----------------------------------------------------------------------------
-- 9. VISTA: CUENTAS POR PAGAR A PROVEEDORES POR SUCURSAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_cxp_proveedores_resumen AS
SELECT
    cp."IdCuentaPagar" AS id_cuenta_pagar,
    COALESCE(cp."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(cp."IdSucursal", 1)) AS sucursal_nombre,
    cp."IdProveedor" AS id_proveedor,
    COALESCE(p."NombreProveedor", 'Proveedor #' || cp."IdProveedor") AS proveedor_nombre,
    cp."FechaRecepcion"::date AS fecha_recepcion,
    COALESCE(cp."ConceptoMaterial", 'Sin concepto') AS concepto,
    COALESCE(cp."PrecioFacturado", 0)::numeric(14,2) AS monto_facturado,
    COALESCE(cp."TotalPagado", 0)::numeric(14,2) AS total_pagado,
    COALESCE(cp."SaldoPendiente", 0)::numeric(14,2) AS saldo_pendiente,
    COALESCE(cp."Estado", 'PENDIENTE') AS estado,
    (COALESCE(cp."SaldoPendiente", 0) > 0 AND cp."FechaRecepcion" IS NOT NULL AND cp."FechaRecepcion"::date < CURRENT_DATE - INTERVAL '30 days') AS vencida_30d
FROM public."CuentaPagarProveedor" cp
LEFT JOIN public."Proveedor" p ON p."IdProveedor" = cp."IdProveedor"
LEFT JOIN public.sucursales s ON s.id = COALESCE(cp."IdSucursal", 1);

-- ----------------------------------------------------------------------------
-- 10. PERMISOS DE LECTURA PARA EL ROL DE APLICACION (app_backend)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT SELECT ON
            public.vw_ventas_diarias_sucursal,
            public.vw_top_productos_ventas,
            public.vw_cartera_aging_sucursal,
            public.vw_flujo_caja_categorias,
            public.vw_logistica_rendimiento_diario,
            public.vw_rrhh_planillas_resumen,
            public.vw_rrhh_asistencia_diaria,
            public.vw_cxp_proveedores_resumen
        TO app_backend;
    END IF;
END $$;
