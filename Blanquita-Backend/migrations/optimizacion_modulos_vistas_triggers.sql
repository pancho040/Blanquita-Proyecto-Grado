-- ============================================================================
-- Optimizacion Global de Modulos (Indices, Vistas y Triggers) - Papelera Blanquita
-- Alcance: Auth/Usuarios, Alcance Sucursal, Firmas, Notificaciones, Clientes,
--          Contabilidad/Tesoreria, Logistica y RRHH.
-- ZONA PROTEGIDA: CERO DDL/DML sobre tablas de Produccion o Inventario de Planta.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. INDICES OPERATIVOS EN TODOS LOS MODULOS NO PROTEGIDOS
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_usuario_auth_user_id
    ON public."Usuario" ("AuthUserId");

CREATE INDEX IF NOT EXISTS idx_usuario_sucursal_estado
    ON public."Usuario" ("IdSucursal", "IdEstadoUsuario");

CREATE INDEX IF NOT EXISTS idx_usp_usuario
    ON public.usuario_sucursal_permiso (id_usuario);

CREATE INDEX IF NOT EXISTS idx_reportefirmable_estado_sucursal_fecha
    ON public."ReporteFirmable" ("Estado", "IdSucursal", "FechaCreacion" DESC);

CREATE INDEX IF NOT EXISTS idx_firmareporte_doc_evento
    ON public."FirmaReporteAuditoria" ("IdReporteFirmable", "TipoEvento");

CREATE INDEX IF NOT EXISTS idx_permisofirma_usuario_activo
    ON public."PermisoFirmaUsuario" ("IdUsuario", "TipoReporte")
    WHERE "FechaRevocado" IS NULL;

CREATE INDEX IF NOT EXISTS idx_notif_usuario_leido_fecha
    ON public."NotificacionInterna" ("IdUsuarioDestinatario", "Leido", "FechaCreacion" DESC);

CREATE INDEX IF NOT EXISTS idx_cliente_sucursal_estado
    ON public."Cliente" ("IdSucursal", "IdEstadoCliente");

CREATE INDEX IF NOT EXISTS idx_abono_cuentacobrar_fecha
    ON public."AbonoCuentaCobrar" ("IdCuentaCobrar", "FechaAbono" DESC);

CREATE INDEX IF NOT EXISTS idx_detalleplanilla_planilla
    ON public."DetallePlanilla" ("IdPlanilla");

CREATE INDEX IF NOT EXISTS idx_solicitudcajachica_estado_sucursal
    ON public."SolicitudCajaChica" ("Estado", "IdSucursal");

-- ----------------------------------------------------------------------------
-- 2. VISTA: DOCUMENTOS FIRMABLES CON CONTEO PRE-AGREGADO (elimina subqueries)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_documentos_firmables_resumen AS
SELECT
    rf.id,
    rf."TipoReporte",
    rf."Estado",
    rf."IdSucursal",
    rf."IdUsuarioCreador",
    rf."FechaCreacion",
    rf."CodigoVerificacion",
    COALESCE(jsonb_array_length(rf."SlotsSnapshot"), 0) AS "TotalFirmas",
    COALESCE(fa_agg.firmas_completadas, 0) AS "FirmasCompletadas",
    rf."SlotsSnapshot",
    COALESCE(fa_agg.ordenes_firmados, ARRAY[]::integer[]) AS "OrdenesFirmados"
FROM public."ReporteFirmable" rf
LEFT JOIN (
    SELECT
        "IdReporteFirmable",
        COUNT(*)::integer AS firmas_completadas,
        ARRAY_AGG("OrdenFirma") AS ordenes_firmados
    FROM public."FirmaReporteAuditoria"
    WHERE "TipoEvento" IN ('FIRMA', 'NEGATIVA')
    GROUP BY "IdReporteFirmable"
) fa_agg ON fa_agg."IdReporteFirmable" = rf.id;

-- ----------------------------------------------------------------------------
-- 3. VISTA: CLIENTES CON RESUMEN DE CARTERA Y MORA POR SUCURSAL
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_clientes_cartera_resumen AS
SELECT
    c."IdCliente" AS id_cliente,
    COALESCE(c."IdSucursal", 1) AS id_sucursal,
    COALESCE(s.nombre, 'Sucursal #' || COALESCE(c."IdSucursal", 1)) AS sucursal_nombre,
    COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), c."RazonSocial") AS nombre_cliente,
    c."NitCi" AS nit_ci,
    c."Telefono" AS telefono,
    c."IdEstadoCliente" AS id_estado_cliente,
    COALESCE(c."BloqueadoPorMora", false) AS bloqueado_por_mora,
    COALESCE(c."LimiteCreditoBs", 0)::numeric(14,2) AS limite_credito_bs,
    COALESCE(cc_agg.cuentas_pendientes, 0) AS cuentas_pendientes,
    COALESCE(cc_agg.saldo_pendiente_total, 0)::numeric(14,2) AS saldo_pendiente_total,
    COALESCE(cc_agg.saldo_en_mora, 0)::numeric(14,2) AS saldo_en_mora,
    COALESCE(cc_agg.max_dias_mora, 0) AS max_dias_mora
FROM public."Cliente" c
LEFT JOIN public.sucursales s ON s.id = COALESCE(c."IdSucursal", 1)
LEFT JOIN (
    SELECT
        id_cliente,
        COUNT(*)::integer AS cuentas_pendientes,
        SUM(saldo_pendiente) AS saldo_pendiente_total,
        SUM(CASE WHEN en_mora THEN saldo_pendiente ELSE 0 END) AS saldo_en_mora,
        MAX(dias_antiguedad)::integer AS max_dias_mora
    FROM public.vw_cartera_aging_sucursal
    GROUP BY id_cliente
) cc_agg ON cc_agg.id_cliente = c."IdCliente";

-- ----------------------------------------------------------------------------
-- 4. VISTA: USUARIOS CON ALCANCE DE SUCURSALES PRE-CONSOLIDADO
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.vw_usuarios_alcance_permisos AS
SELECT
    u."IdUsuario" AS id_usuario,
    u."IdRol" AS id_rol,
    COALESCE(r."NombreRol", 'Sin rol') AS nombre_rol,
    u."IdEstadoUsuario" AS id_estado_usuario,
    COALESCE(u."IsAdmin", false) AS is_admin,
    u."IdSucursal" AS sucursal_defecto,
    COALESCE(usp_agg.puede_ver_todas, false) AS puede_ver_todas,
    COALESCE(usp_agg.sucursales_permitidas, ARRAY[]::integer[]) AS sucursales_permitidas
FROM public."Usuario" u
LEFT JOIN public."Rol" r ON r."IdRol" = u."IdRol"
LEFT JOIN (
    SELECT
        id_usuario,
        BOOL_OR(COALESCE(puede_ver_todas, false)) AS puede_ver_todas,
        ARRAY_REMOVE(ARRAY_AGG(DISTINCT id_sucursal), NULL) AS sucursales_permitidas
    FROM public.usuario_sucursal_permiso
    GROUP BY id_usuario
) usp_agg ON usp_agg.id_usuario = u."IdUsuario";

-- ----------------------------------------------------------------------------
-- 5. TRIGGERS SEGUROS DE NORMALIZACION DE SUCURSAL (mejora uso de indices)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_normalizar_sucursal_notaventa()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW."IdSucursal" IS NULL THEN
        NEW."IdSucursal" := 1;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notaventa_default_sucursal ON public."NotaVenta";
CREATE TRIGGER trg_notaventa_default_sucursal
    BEFORE INSERT ON public."NotaVenta"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_normalizar_sucursal_notaventa();

CREATE OR REPLACE FUNCTION public.fn_normalizar_sucursal_movimientocaja()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_sucursal integer;
BEGIN
    IF NEW."IdSucursal" IS NULL THEN
        IF NEW."IdAperturaCierreCaja" IS NOT NULL THEN
            SELECT c."IdSucursal" INTO v_sucursal
            FROM public."AperturaCierreCaja" acc
            JOIN public."Caja" c ON c."IdCaja" = acc."IdCaja"
            WHERE acc."IdAperturaCierreCaja" = NEW."IdAperturaCierreCaja"
            LIMIT 1;
        END IF;
        NEW."IdSucursal" := COALESCE(v_sucursal, 1);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_movimientocaja_default_sucursal ON public."MovimientoCaja";
CREATE TRIGGER trg_movimientocaja_default_sucursal
    BEFORE INSERT ON public."MovimientoCaja"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_normalizar_sucursal_movimientocaja();

-- ----------------------------------------------------------------------------
-- 6. PERMISOS DE LECTURA PARA app_backend
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend') THEN
        GRANT SELECT ON
            public.vw_documentos_firmables_resumen,
            public.vw_clientes_cartera_resumen,
            public.vw_usuarios_alcance_permisos
        TO app_backend;
    END IF;
END $$;
