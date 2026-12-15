-- ============================================================================
-- Migración: Módulo de Contabilidad General Interna (Reemplazo de ContaGen)
-- Regla Zona Protegida: ZERO DDL/DML sobre tablas de planta/producción.
-- Idempotente y segura con RLS cerrado para Supabase.
-- ============================================================================

-- 1. Gestiones contables configurables (Industrial Abr-Mar / Comercial Ene-Dic / Personalizado)
CREATE TABLE IF NOT EXISTS public."GestionContable" (
    "IdGestion" SERIAL PRIMARY KEY,
    "Nombre" VARCHAR(120) NOT NULL UNIQUE,
    "FechaInicio" DATE NOT NULL,
    "FechaFin" DATE NOT NULL,
    "TipoEjercicio" VARCHAR(30) NOT NULL DEFAULT 'INDUSTRIAL_ABR_MAR'
        CHECK ("TipoEjercicio" IN ('INDUSTRIAL_ABR_MAR', 'COMERCIAL_ENE_DIC', 'PERSONALIZADO')),
    "EsPorDefecto" BOOLEAN NOT NULL DEFAULT FALSE,
    "Estado" VARCHAR(20) NOT NULL DEFAULT 'ABIERTA'
        CHECK ("Estado" IN ('ABIERTA', 'CERRADA')),
    "IdAsientoCierre" BIGINT NULL,
    "IdUsuarioCreacion" INTEGER REFERENCES public."Usuario"("IdUsuario"),
    "FechaCreacion" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_gestion_fechas CHECK ("FechaFin" > "FechaInicio")
);

-- Solo una gestión marcada por defecto al mismo tiempo
CREATE UNIQUE INDEX IF NOT EXISTS idx_gestion_unica_por_defecto
    ON public."GestionContable" ("EsPorDefecto")
    WHERE "EsPorDefecto" = TRUE;

-- 2. Periodos mensuales dentro de cada gestión
CREATE TABLE IF NOT EXISTS public."PeriodoContable" (
    "IdPeriodo" SERIAL PRIMARY KEY,
    "IdGestion" INTEGER NOT NULL REFERENCES public."GestionContable"("IdGestion") ON DELETE RESTRICT,
    "Anio" INTEGER NOT NULL,
    "Mes" INTEGER NOT NULL CHECK ("Mes" BETWEEN 1 AND 12),
    "Nombre" VARCHAR(60) NOT NULL,
    "FechaInicio" DATE NOT NULL,
    "FechaFin" DATE NOT NULL,
    "Estado" VARCHAR(20) NOT NULL DEFAULT 'ABIERTO'
        CHECK ("Estado" IN ('ABIERTO', 'CERRADO')),
    "IdUsuarioCierre" INTEGER REFERENCES public."Usuario"("IdUsuario"),
    "FechaCierre" TIMESTAMPTZ NULL,
    CONSTRAINT uq_periodo_gestion_mes UNIQUE ("IdGestion", "Anio", "Mes"),
    CONSTRAINT chk_periodo_fechas CHECK ("FechaFin" >= "FechaInicio")
);

-- 3. Plan de Cuentas jerárquico boliviano
CREATE TABLE IF NOT EXISTS public."PlanCuentas" (
    "IdCuentaContable" SERIAL PRIMARY KEY,
    "Codigo" VARCHAR(30) NOT NULL UNIQUE,
    "Nombre" VARCHAR(180) NOT NULL,
    "TipoCuenta" VARCHAR(20) NOT NULL
        CHECK ("TipoCuenta" IN ('ACTIVO', 'PASIVO', 'PATRIMONIO', 'INGRESO', 'COSTO', 'GASTO')),
    "Naturaleza" VARCHAR(15) NOT NULL
        CHECK ("Naturaleza" IN ('DEUDORA', 'ACREEDORA')),
    "Nivel" INTEGER NOT NULL CHECK ("Nivel" BETWEEN 1 AND 6),
    "IdCuentaPadre" INTEGER NULL REFERENCES public."PlanCuentas"("IdCuentaContable") ON DELETE RESTRICT,
    "PermiteMovimiento" BOOLEAN NOT NULL DEFAULT FALSE,
    "EsSistema" BOOLEAN NOT NULL DEFAULT FALSE,
    "Activa" BOOLEAN NOT NULL DEFAULT TRUE,
    "FechaCreacion" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_plan_cuentas_padre ON public."PlanCuentas" ("IdCuentaPadre");
CREATE INDEX IF NOT EXISTS idx_plan_cuentas_tipo ON public."PlanCuentas" ("TipoCuenta", "Nivel");

-- 4. Libro Diario - Cabecera de Asientos Contables
CREATE TABLE IF NOT EXISTS public."AsientoContable" (
    "IdAsiento" BIGSERIAL PRIMARY KEY,
    "IdGestion" INTEGER NOT NULL REFERENCES public."GestionContable"("IdGestion"),
    "IdPeriodo" INTEGER NOT NULL REFERENCES public."PeriodoContable"("IdPeriodo"),
    "IdSucursal" INTEGER NOT NULL DEFAULT 1 REFERENCES public."sucursales"("id"),
    "NumeroComprobante" VARCHAR(40) NOT NULL,
    "TipoComprobante" VARCHAR(20) NOT NULL
        CHECK ("TipoComprobante" IN ('INGRESO', 'EGRESO', 'TRASPASO', 'APERTURA', 'AJUSTE', 'CIERRE', 'REVERSION')),
    "FechaAsiento" DATE NOT NULL,
    "Glosa" TEXT NOT NULL,
    "TotalDebe" NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    "TotalHaber" NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    "Estado" VARCHAR(20) NOT NULL DEFAULT 'BORRADOR'
        CHECK ("Estado" IN ('BORRADOR', 'CONTABILIZADO', 'ANULADO')),
    "OrigenModulo" VARCHAR(30) NOT NULL DEFAULT 'MANUAL',
    "OrigenTabla" VARCHAR(80) NULL,
    "OrigenId" BIGINT NULL,
    "ConFactura" BOOLEAN NOT NULL DEFAULT FALSE,
    "NumeroFactura" VARCHAR(60) NULL,
    "NitContraparte" VARCHAR(40) NULL,
    "RazonSocialContraparte" VARCHAR(200) NULL,
    "IdAsientoReversion" BIGINT NULL REFERENCES public."AsientoContable"("IdAsiento"),
    "MotivoAnulacion" TEXT NULL,
    "IdUsuarioRegistro" INTEGER REFERENCES public."Usuario"("IdUsuario"),
    "IdUsuarioAprobacion" INTEGER REFERENCES public."Usuario"("IdUsuario"),
    "FechaRegistro" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_asiento_comprobante_sede UNIQUE ("NumeroComprobante", "IdSucursal", "IdGestion"),
    CONSTRAINT chk_asiento_cuadre_contabilizado CHECK (
        "Estado" <> 'CONTABILIZADO' OR ("TotalDebe" = "TotalHaber" AND "TotalDebe" > 0)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_asiento_origen_idempotente
    ON public."AsientoContable" ("OrigenModulo", "OrigenTabla", "OrigenId")
    WHERE "OrigenModulo" <> 'MANUAL' AND "Estado" <> 'ANULADO';

CREATE INDEX IF NOT EXISTS idx_asiento_consulta
    ON public."AsientoContable" ("IdGestion", "IdSucursal", "FechaAsiento", "Estado");

-- 5. Libro Diario - Líneas de Detalle (Partida Doble)
CREATE TABLE IF NOT EXISTS public."DetalleAsientoContable" (
    "IdDetalleAsiento" BIGSERIAL PRIMARY KEY,
    "IdAsiento" BIGINT NOT NULL REFERENCES public."AsientoContable"("IdAsiento") ON DELETE CASCADE,
    "NroLinea" INTEGER NOT NULL,
    "IdCuentaContable" INTEGER NOT NULL REFERENCES public."PlanCuentas"("IdCuentaContable"),
    "GlosaLinea" VARCHAR(260) NULL,
    "Debe" NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    "Haber" NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    "TipoTercero" VARCHAR(20) NOT NULL DEFAULT 'NINGUNO'
        CHECK ("TipoTercero" IN ('CLIENTE', 'PROVEEDOR', 'EMPLEADO', 'NINGUNO')),
    "IdTercero" INTEGER NULL,
    "ReferenciaDoc" VARCHAR(80) NULL,
    CONSTRAINT chk_detalle_monto_exclusivo CHECK (
        ("Debe" > 0 AND "Haber" = 0) OR ("Haber" > 0 AND "Debe" = 0)
    ),
    CONSTRAINT uq_detalle_asiento_linea UNIQUE ("IdAsiento", "NroLinea")
);

CREATE INDEX IF NOT EXISTS idx_detalle_cuenta ON public."DetalleAsientoContable" ("IdCuentaContable");
CREATE INDEX IF NOT EXISTS idx_detalle_asiento ON public."DetalleAsientoContable" ("IdAsiento");

-- 6. Configuración de mapeo Evento Operativo -> Cuenta Analítica
CREATE TABLE IF NOT EXISTS public."ConfiguracionCuentasContables" (
    "IdConfigCuenta" SERIAL PRIMARY KEY,
    "ClaveEvento" VARCHAR(60) NOT NULL UNIQUE,
    "IdCuentaContable" INTEGER NOT NULL REFERENCES public."PlanCuentas"("IdCuentaContable"),
    "Descripcion" TEXT NOT NULL,
    "IdUsuarioModificacion" INTEGER REFERENCES public."Usuario"("IdUsuario"),
    "FechaModificacion" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- TRIGGERS DE INTEGRIDAD CONTABLE E INMUTABILIDAD
-- ============================================================================

CREATE OR REPLACE FUNCTION public.fn_validar_asiento_contable()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_estado_periodo VARCHAR(20);
    v_estado_gestion VARCHAR(20);
    v_sum_debe NUMERIC(14,2);
    v_sum_haber NUMERIC(14,2);
    v_cnt INTEGER;
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD."Estado" IN ('CONTABILIZADO', 'ANULADO') THEN
            RAISE EXCEPTION 'Inmutabilidad contable: no se permite eliminar un asiento contabilizado o anulado. Use un contraasiento.';
        END IF;
        RETURN OLD;
    END IF;

    SELECT p."Estado", g."Estado"
    INTO v_estado_periodo, v_estado_gestion
    FROM public."PeriodoContable" p
    JOIN public."GestionContable" g ON g."IdGestion" = p."IdGestion"
    WHERE p."IdPeriodo" = NEW."IdPeriodo" AND p."IdGestion" = NEW."IdGestion";

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El periodo contable o la gestión especificada no existen o no coinciden.';
    END IF;

    IF v_estado_gestion <> 'ABIERTA' AND NEW."TipoComprobante" <> 'CIERRE' THEN
        RAISE EXCEPTION 'La gestión contable se encuentra CERRADA; no se admiten cambios ni asientos nuevos.';
    END IF;

    IF v_estado_periodo <> 'ABIERTO' AND NEW."TipoComprobante" <> 'CIERRE' THEN
        RAISE EXCEPTION 'El periodo contable seleccionado se encuentra CERRADO.';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD."Estado" IN ('CONTABILIZADO', 'ANULADO') THEN
        -- Solo se permite transición CONTABILIZADO -> ANULADO para vincular el contraasiento
        IF OLD."Estado" = 'CONTABILIZADO'
           AND NEW."Estado" = 'ANULADO'
           AND NEW."TotalDebe" = OLD."TotalDebe"
           AND NEW."TotalHaber" = OLD."TotalHaber"
           AND NEW."FechaAsiento" = OLD."FechaAsiento"
           AND NEW."IdPeriodo" = OLD."IdPeriodo"
           AND NEW."IdGestion" = OLD."IdGestion" THEN
            RETURN NEW;
        END IF;
        RAISE EXCEPTION 'Inmutabilidad contable: un asiento % no puede modificarse directamente; genere un contraasiento.', OLD."Estado";
    END IF;

    -- Al pasar a CONTABILIZADO, verificar cuadre exacto contra las líneas reales en DetalleAsientoContable
    IF NEW."Estado" = 'CONTABILIZADO' THEN
        SELECT COUNT(*), COALESCE(SUM("Debe"), 0), COALESCE(SUM("Haber"), 0)
        INTO v_cnt, v_sum_debe, v_sum_haber
        FROM public."DetalleAsientoContable"
        WHERE "IdAsiento" = NEW."IdAsiento";

        IF v_cnt < 2 THEN
            RAISE EXCEPTION 'Todo asiento contabilizado requiere al menos dos líneas de detalle (Debe y Haber).';
        END IF;
        IF v_sum_debe <= 0 OR v_sum_debe <> v_sum_haber THEN
            RAISE EXCEPTION 'Asiento descuadrado: Σ Debe (%) debe ser igual a Σ Haber (%) y mayor a 0.', v_sum_debe, v_sum_haber;
        END IF;
        NEW."TotalDebe" := v_sum_debe;
        NEW."TotalHaber" := v_sum_haber;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_asiento_contable ON public."AsientoContable";
CREATE TRIGGER trg_validar_asiento_contable
BEFORE INSERT OR UPDATE OR DELETE ON public."AsientoContable"
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_asiento_contable();

CREATE OR REPLACE FUNCTION public.fn_validar_detalle_asiento()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_asiento_id BIGINT;
    v_estado_asiento VARCHAR(20);
    v_permite BOOLEAN;
    v_activa BOOLEAN;
BEGIN
    v_asiento_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."IdAsiento" ELSE NEW."IdAsiento" END;

    SELECT "Estado" INTO v_estado_asiento
    FROM public."AsientoContable"
    WHERE "IdAsiento" = v_asiento_id;

    -- Si la cabecera está en BORRADOR o no existe aún, permite operar; si ya está congelada, bloquea
    IF v_estado_asiento IN ('CONTABILIZADO', 'ANULADO') THEN
        IF TG_OP = 'DELETE' THEN
            -- Permitido únicamente si la cabecera completa se está borrando en cascada (no pasa porque trigger padre lo impide)
            RAISE EXCEPTION 'No se pueden eliminar líneas de un asiento ya contabilizado o anulado.';
        END IF;
        RAISE EXCEPTION 'No se pueden alterar líneas de un asiento en estado %.', v_estado_asiento;
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT "PermiteMovimiento", "Activa"
        INTO v_permite, v_activa
        FROM public."PlanCuentas"
        WHERE "IdCuentaContable" = NEW."IdCuentaContable";

        IF NOT FOUND THEN
            RAISE EXCEPTION 'La cuenta contable indicada no existe.';
        END IF;
        IF NOT v_activa THEN
            RAISE EXCEPTION 'La cuenta contable % se encuentra inactiva.', NEW."IdCuentaContable";
        END IF;
        IF NOT v_permite THEN
            RAISE EXCEPTION 'Solo se puede imputar movimientos en cuentas analíticas de detalle (PermiteMovimiento = true).';
        END IF;
    END IF;

    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_validar_detalle_asiento ON public."DetalleAsientoContable";
CREATE TRIGGER trg_validar_detalle_asiento
BEFORE INSERT OR UPDATE OR DELETE ON public."DetalleAsientoContable"
FOR EACH ROW EXECUTE FUNCTION public.fn_validar_detalle_asiento();

-- ============================================================================
-- VISTAS ANALÍTICAS PARA CONSULTAS Y REPORTES RÁPIDOS
-- ============================================================================

CREATE OR REPLACE VIEW public.vw_libro_mayor AS
SELECT
    d."IdDetalleAsiento",
    a."IdAsiento",
    a."IdGestion",
    a."IdPeriodo",
    a."IdSucursal",
    s."nombre" AS "NombreSucursal",
    a."NumeroComprobante",
    a."TipoComprobante",
    a."FechaAsiento",
    a."Glosa" AS "GlosaAsiento",
    d."NroLinea",
    d."GlosaLinea",
    d."ReferenciaDoc",
    d."TipoTercero",
    d."IdTercero",
    p."IdCuentaContable",
    p."Codigo" AS "CodigoCuenta",
    p."Nombre" AS "NombreCuenta",
    p."TipoCuenta",
    p."Naturaleza",
    d."Debe",
    d."Haber",
    SUM(
        CASE WHEN p."Naturaleza" = 'DEUDORA'
             THEN d."Debe" - d."Haber"
             ELSE d."Haber" - d."Debe"
        END
    ) OVER (
        PARTITION BY a."IdGestion", p."IdCuentaContable"
        ORDER BY a."FechaAsiento" ASC, a."IdAsiento" ASC, d."NroLinea" ASC
    ) AS "SaldoAcumuladoGestion"
FROM public."DetalleAsientoContable" d
JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
JOIN public."PlanCuentas" p ON p."IdCuentaContable" = d."IdCuentaContable"
LEFT JOIN public."sucursales" s ON s."id" = a."IdSucursal"
WHERE a."Estado" = 'CONTABILIZADO';

CREATE OR REPLACE VIEW public.vw_sumas_y_saldos AS
SELECT
    a."IdGestion",
    a."IdPeriodo",
    a."IdSucursal",
    p."IdCuentaContable",
    p."Codigo",
    p."Nombre",
    p."TipoCuenta",
    p."Naturaleza",
    p."Nivel",
    COALESCE(SUM(d."Debe"), 0.00) AS "SumaDebe",
    COALESCE(SUM(d."Haber"), 0.00) AS "SumaHaber",
    GREATEST(COALESCE(SUM(d."Debe"), 0.00) - COALESCE(SUM(d."Haber"), 0.00), 0.00) AS "SaldoDeudor",
    GREATEST(COALESCE(SUM(d."Haber"), 0.00) - COALESCE(SUM(d."Debe"), 0.00), 0.00) AS "SaldoAcreedor"
FROM public."DetalleAsientoContable" d
JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
JOIN public."PlanCuentas" p ON p."IdCuentaContable" = d."IdCuentaContable"
WHERE a."Estado" = 'CONTABILIZADO'
GROUP BY
    a."IdGestion", a."IdPeriodo", a."IdSucursal",
    p."IdCuentaContable", p."Codigo", p."Nombre", p."TipoCuenta", p."Naturaleza", p."Nivel";

CREATE OR REPLACE VIEW public.vw_estados_financieros AS
SELECT
    a."IdGestion",
    a."IdPeriodo",
    a."IdSucursal",
    p."IdCuentaContable",
    p."Codigo",
    p."Nombre",
    p."TipoCuenta",
    p."Naturaleza",
    p."Nivel",
    padre."Codigo" AS "CodigoPadre",
    padre."Nombre" AS "NombrePadre",
    COALESCE(SUM(d."Debe"), 0.00) AS "SumaDebe",
    COALESCE(SUM(d."Haber"), 0.00) AS "SumaHaber",
    COALESCE(SUM(
        CASE WHEN p."Naturaleza" = 'DEUDORA'
             THEN d."Debe" - d."Haber"
             ELSE d."Haber" - d."Debe"
        END
    ), 0.00) AS "SaldoNeto"
FROM public."DetalleAsientoContable" d
JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
JOIN public."PlanCuentas" p ON p."IdCuentaContable" = d."IdCuentaContable"
LEFT JOIN public."PlanCuentas" padre ON padre."IdCuentaContable" = p."IdCuentaPadre"
WHERE a."Estado" = 'CONTABILIZADO'
GROUP BY
    a."IdGestion", a."IdPeriodo", a."IdSucursal",
    p."IdCuentaContable", p."Codigo", p."Nombre", p."TipoCuenta", p."Naturaleza", p."Nivel",
    padre."Codigo", padre."Nombre";

-- ============================================================================
-- SEMILLA DE PLAN DE CUENTAS BOLIVIANO (SHEMA ASOCIADOS S.R.L.)
-- ============================================================================

INSERT INTO public."PlanCuentas" ("Codigo", "Nombre", "TipoCuenta", "Naturaleza", "Nivel", "PermiteMovimiento", "EsSistema")
VALUES
    -- NIVEL 1: CLASES PRINCIPALES
    ('1', 'ACTIVO', 'ACTIVO', 'DEUDORA', 1, FALSE, TRUE),
    ('2', 'PASIVO', 'PASIVO', 'ACREEDORA', 1, FALSE, TRUE),
    ('3', 'PATRIMONIO', 'PATRIMONIO', 'ACREEDORA', 1, FALSE, TRUE),
    ('4', 'INGRESOS', 'INGRESO', 'ACREEDORA', 1, FALSE, TRUE),
    ('5', 'COSTOS Y GASTOS', 'GASTO', 'DEUDORA', 1, FALSE, TRUE),

    -- NIVEL 2 y 3: GRUPOS Y SUBGRUPOS DE ACTIVO
    ('1.1', 'Activo Corriente', 'ACTIVO', 'DEUDORA', 2, FALSE, TRUE),
    ('1.1.1', 'Disponible', 'ACTIVO', 'DEUDORA', 3, FALSE, TRUE),
    ('1.1.1.01', 'Caja Moneda Nacional', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.1.02', 'Caja Chica', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.1.03', 'Bancos Moneda Nacional (QR / Transferencias)', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.2', 'Exigible', 'ACTIVO', 'DEUDORA', 3, FALSE, TRUE),
    ('1.1.2.01', 'Cuentas por Cobrar Clientes', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.2.02', 'IVA Crédito Fiscal (13 %)', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.2.03', 'Anticipos al Personal y Cargos por Rendir', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.3', 'Realizable', 'ACTIVO', 'DEUDORA', 3, FALSE, TRUE),
    ('1.1.3.01', 'Inventario Comercial de Producto Terminado', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.1.3.02', 'Inventario de Materias Primas e Insumos', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.2', 'Activo No Corriente', 'ACTIVO', 'DEUDORA', 2, FALSE, TRUE),
    ('1.2.1', 'Bienes de Uso', 'ACTIVO', 'DEUDORA', 3, FALSE, TRUE),
    ('1.2.1.01', 'Maquinaria y Equipo Industrial', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.2.1.02', 'Vehículos de Distribución', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.2.1.03', 'Muebles, Enseres y Equipos de Computación', 'ACTIVO', 'DEUDORA', 4, TRUE, TRUE),
    ('1.2.2', 'Depreciaciones Acumuladas', 'ACTIVO', 'ACREEDORA', 3, FALSE, TRUE),
    ('1.2.2.01', '(-) Depreciación Acumulada Activo Fijo', 'ACTIVO', 'ACREEDORA', 4, TRUE, TRUE),

    -- PASIVO
    ('2.1', 'Pasivo Corriente', 'PASIVO', 'ACREEDORA', 2, FALSE, TRUE),
    ('2.1.1', 'Cuentas por Pagar Comerciales', 'PASIVO', 'ACREEDORA', 3, FALSE, TRUE),
    ('2.1.1.01', 'Cuentas por Pagar Proveedores', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.2', 'Obligaciones Laborales y Sociales', 'PASIVO', 'ACREEDORA', 3, FALSE, TRUE),
    ('2.1.2.01', 'Sueldos y Salarios por Pagar', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.2.02', 'Aportes Laborales Gestora / AFP por Pagar', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.2.03', 'Aportes Patronales y Beneficios por Pagar', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.2.04', 'Retenciones RC-IVA y Faltantes Laborales', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.3', 'Obligaciones Tributarias', 'PASIVO', 'ACREEDORA', 3, FALSE, TRUE),
    ('2.1.3.01', 'IVA Débito Fiscal (13 %)', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.3.02', 'Impuesto a las Transacciones (IT 3 %) por Pagar', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),
    ('2.1.3.03', 'Impuesto sobre las Utilidades (IUE 25 %) por Pagar', 'PASIVO', 'ACREEDORA', 4, TRUE, TRUE),

    -- PATRIMONIO
    ('3.1', 'Capital y Reservas', 'PATRIMONIO', 'ACREEDORA', 2, FALSE, TRUE),
    ('3.1.1', 'Capital Social', 'PATRIMONIO', 'ACREEDORA', 3, FALSE, TRUE),
    ('3.1.1.01', 'Capital Social (Shema Asociados S.R.L.)', 'PATRIMONIO', 'ACREEDORA', 4, TRUE, TRUE),
    ('3.1.2', 'Reservas', 'PATRIMONIO', 'ACREEDORA', 3, FALSE, TRUE),
    ('3.1.2.01', 'Reserva Legal', 'PATRIMONIO', 'ACREEDORA', 4, TRUE, TRUE),
    ('3.2', 'Resultados', 'PATRIMONIO', 'ACREEDORA', 2, FALSE, TRUE),
    ('3.2.1', 'Resultados Acumulados y del Ejercicio', 'PATRIMONIO', 'ACREEDORA', 3, FALSE, TRUE),
    ('3.2.1.01', 'Resultados Acumulados', 'PATRIMONIO', 'ACREEDORA', 4, TRUE, TRUE),
    ('3.2.1.02', 'Resultado de la Gestión', 'PATRIMONIO', 'ACREEDORA', 4, TRUE, TRUE),

    -- INGRESOS
    ('4.1', 'Ingresos Operativos', 'INGRESO', 'ACREEDORA', 2, FALSE, TRUE),
    ('4.1.1', 'Ingresos por Ventas', 'INGRESO', 'ACREEDORA', 3, FALSE, TRUE),
    ('4.1.1.01', 'Ventas de Papel Higiénico y Derivados', 'INGRESO', 'ACREEDORA', 4, TRUE, TRUE),
    ('4.1.1.02', '(-) Descuentos y Bonificaciones sobre Ventas', 'INGRESO', 'DEUDORA', 4, TRUE, TRUE),
    ('4.2', 'Otros Ingresos', 'INGRESO', 'ACREEDORA', 2, FALSE, TRUE),
    ('4.2.1', 'Ingresos Diversos y Ajustes', 'INGRESO', 'ACREEDORA', 3, FALSE, TRUE),
    ('4.2.1.01', 'Otros Ingresos y Sobrantes de Caja', 'INGRESO', 'ACREEDORA', 4, TRUE, TRUE),

    -- COSTOS Y GASTOS
    ('5.1', 'Costos de Operación y Compras', 'COSTO', 'DEUDORA', 2, FALSE, TRUE),
    ('5.1.1', 'Costo de Mercadería e Insumos', 'COSTO', 'DEUDORA', 3, FALSE, TRUE),
    ('5.1.1.01', 'Compras de Bobinas, Materias Primas e Insumos', 'COSTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2', 'Gastos de Operación y Administración', 'GASTO', 'DEUDORA', 2, FALSE, TRUE),
    ('5.2.1', 'Gastos de Personal', 'GASTO', 'DEUDORA', 3, FALSE, TRUE),
    ('5.2.1.01', 'Sueldos, Salarios y Comisiones de Reparto', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.1.02', 'Cargas Sociales y Aportes Patronales', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2', 'Gastos Administrativos y de Distribución', 'GASTO', 'DEUDORA', 3, FALSE, TRUE),
    ('5.2.2.01', 'Combustible y Mantenimiento de Flota', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2.02', 'Servicios Básicos y Alquileres', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2.03', 'Material de Escritorio y Gastos Administrativos', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2.04', 'Impuesto a las Transacciones (IT 3 %)', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2.05', 'Gastos Menores (Caja Chica)', 'GASTO', 'DEUDORA', 4, TRUE, TRUE),
    ('5.2.2.06', 'Faltantes y Ajustes de Caja', 'GASTO', 'DEUDORA', 4, TRUE, TRUE)
ON CONFLICT ("Codigo") DO NOTHING;

-- Enlazar IdCuentaPadre jerárquicamente por prefijo de código
UPDATE public."PlanCuentas" c
SET "IdCuentaPadre" = p."IdCuentaContable"
FROM public."PlanCuentas" p
WHERE c."IdCuentaPadre" IS NULL
  AND c."Nivel" > 1
  AND p."Codigo" = regexp_replace(c."Codigo", '\.[^.]+$', '');

-- Sembrar mapeo por defecto de ConfiguracionCuentasContables
INSERT INTO public."ConfiguracionCuentasContables" ("ClaveEvento", "IdCuentaContable", "Descripcion")
SELECT evt."ClaveEvento", pc."IdCuentaContable", evt."Descripcion"
FROM (VALUES
    ('CAJA_MN', '1.1.1.01', 'Cuenta de efectivo por ventas al contado, cobros e ingresos en caja'),
    ('CAJA_CHICA', '1.1.1.02', 'Fondo fijo y rendiciones de caja chica'),
    ('BANCOS_MN', '1.1.1.03', 'Cuenta bancaria para cobros QR, transferencias y pagos por banco'),
    ('CXC_CLIENTES', '1.1.2.01', 'Cartera exigible por ventas a crédito y abonos de clientes'),
    ('IVA_CREDITO_FISCAL', '1.1.2.02', 'Crédito fiscal IVA (13 %) en compras y gastos con factura'),
    ('ANTICIPOS_PERSONAL', '1.1.2.03', 'Descuentos por anticipos y saldos descontados en planilla'),
    ('INVENTARIO_MERCADERIA', '1.1.3.01', 'Inventario comercial de producto terminado'),
    ('INVENTARIO_MATERIA_PRIMA', '1.1.3.02', 'Inventario de bobinas e insumos'),
    ('CXP_PROVEEDORES', '2.1.1.01', 'Obligaciones comerciales con proveedores'),
    ('SUELDOS_POR_PAGAR', '2.1.2.01', 'Líquido pagable devengado por liquidación de planilla mensual'),
    ('APORTES_GESTORA_PAGAR', '2.1.2.02', 'Aportes laborales Gestora / AFP retenidos en planilla'),
    ('RETENCIONES_LABORALES', '2.1.2.04', 'Retenciones RC-IVA, faltantes y multas descontadas en planilla'),
    ('IVA_DEBITO_FISCAL', '2.1.3.01', 'Débito fiscal IVA (13 %) en ventas facturadas'),
    ('IT_POR_PAGAR', '2.1.3.02', 'Impuesto a las Transacciones por pagar (3 %) en ventas facturadas'),
    ('VENTAS_MERCADERIA', '4.1.1.01', 'Ingreso bruto por venta de papel y productos Blanquita'),
    ('OTROS_INGRESOS_CAJA', '4.2.1.01', 'Otros ingresos operativos y sobrantes detectados en arqueo de caja'),
    ('COMPRAS_MATERIA_PRIMA', '5.1.1.01', 'Compras de bobinas, insumos y materia prima a proveedores'),
    ('SUELDOS_SALARIOS_GASTO', '5.2.1.01', 'Gasto total ganado de sueldos, horas extra, bonos y comisiones'),
    ('COMBUSTIBLE_FLOTA', '5.2.2.01', 'Gastos de combustible, diésel y mantenimiento de camiones'),
    ('SERVICIOS_BASICOS', '5.2.2.02', 'Servicios básicos, alquileres y logística externa'),
    ('GASTOS_ADMIN', '5.2.2.03', 'Material de escritorio, gastos generales y operativos de oficina'),
    ('IT_GASTO', '5.2.2.04', 'Gasto por Impuesto a las Transacciones (3 %)'),
    ('GASTOS_CAJA_CHICA', '5.2.2.05', 'Gastos menores rendidos mediante vales de caja chica'),
    ('FALTANTES_CAJA', '5.2.2.06', 'Diferencias faltantes detectadas en arqueo de cierre de caja')
) AS evt("ClaveEvento", "CodigoCuenta", "Descripcion")
JOIN public."PlanCuentas" pc ON pc."Codigo" = evt."CodigoCuenta"
ON CONFLICT ("ClaveEvento") DO NOTHING;

-- Sembrar Gestión por defecto: Industrial Abril 2026 - Marzo 2027 (D.S. 24051 Art. 39)
INSERT INTO public."GestionContable" ("Nombre", "FechaInicio", "FechaFin", "TipoEjercicio", "EsPorDefecto", "Estado")
VALUES ('Gestión 2026-2027 (Industrial)', '2026-04-01', '2027-03-31', 'INDUSTRIAL_ABR_MAR', TRUE, 'ABIERTA')
ON CONFLICT ("Nombre") DO NOTHING;

-- Sembrar los 12 Periodos Contables mensuales de la Gestión 2026-2027
WITH g AS (
    SELECT "IdGestion" FROM public."GestionContable" WHERE "Nombre" = 'Gestión 2026-2027 (Industrial)' LIMIT 1
), meses(anio, mes, nombre, f_ini, f_fin) AS (
    VALUES
        (2026, 4,  'Abril 2026',      DATE '2026-04-01', DATE '2026-04-30'),
        (2026, 5,  'Mayo 2026',       DATE '2026-05-01', DATE '2026-05-31'),
        (2026, 6,  'Junio 2026',      DATE '2026-06-01', DATE '2026-06-30'),
        (2026, 7,  'Julio 2026',      DATE '2026-07-01', DATE '2026-07-31'),
        (2026, 8,  'Agosto 2026',     DATE '2026-08-01', DATE '2026-08-31'),
        (2026, 9,  'Septiembre 2026', DATE '2026-09-01', DATE '2026-09-30'),
        (2026, 10, 'Octubre 2026',    DATE '2026-10-01', DATE '2026-10-31'),
        (2026, 11, 'Noviembre 2026',  DATE '2026-11-01', DATE '2026-11-30'),
        (2026, 12, 'Diciembre 2026',  DATE '2026-12-01', DATE '2026-12-31'),
        (2027, 1,  'Enero 2027',      DATE '2027-01-01', DATE '2027-01-31'),
        (2027, 2,  'Febrero 2027',    DATE '2027-02-01', DATE '2027-02-28'),
        (2027, 3,  'Marzo 2027',      DATE '2027-03-01', DATE '2027-03-31')
)
INSERT INTO public."PeriodoContable" ("IdGestion", "Anio", "Mes", "Nombre", "FechaInicio", "FechaFin", "Estado")
SELECT g."IdGestion", m.anio, m.mes, m.nombre, m.f_ini, m.f_fin, 'ABIERTO'
FROM g CROSS JOIN meses m
ON CONFLICT ("IdGestion", "Anio", "Mes") DO NOTHING;

-- ============================================================================
-- SEGURIDAD SUPABASE (RLS + PRIVILEGIOS ESTRICTOS PARA app_backend)
-- ============================================================================

DO $$
DECLARE
    t TEXT;
    tablas TEXT[] := ARRAY[
        'GestionContable',
        'PeriodoContable',
        'PlanCuentas',
        'AsientoContable',
        'DetalleAsientoContable',
        'ConfiguracionCuentasContables'
    ];
    seqs TEXT[] := ARRAY[
        'GestionContable_IdGestion_seq',
        'PeriodoContable_IdPeriodo_seq',
        'PlanCuentas_IdCuentaContable_seq',
        'AsientoContable_IdAsiento_seq',
        'DetalleAsientoContable_IdDetalleAsiento_seq',
        'ConfiguracionCuentasContables_IdConfigCuenta_seq'
    ];
    v TEXT;
    vistas TEXT[] := ARRAY[
        'vw_libro_mayor',
        'vw_sumas_y_saldos',
        'vw_estados_financieros'
    ];
BEGIN
    FOREACH t IN ARRAY tablas LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
        EXECUTE format('DROP POLICY IF EXISTS app_backend_all ON public.%I;', t);
        EXECUTE format('CREATE POLICY app_backend_all ON public.%I FOR ALL TO app_backend USING (true) WITH CHECK (true);', t);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated;', t);
        EXECUTE format('GRANT ALL ON TABLE public.%I TO app_backend;', t);
    END LOOP;

    FOREACH t IN ARRAY seqs LOOP
        EXECUTE format('REVOKE ALL ON SEQUENCE public.%I FROM PUBLIC, anon, authenticated;', t);
        EXECUTE format('GRANT ALL ON SEQUENCE public.%I TO app_backend;', t);
    END LOOP;

    FOREACH v IN ARRAY vistas LOOP
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated;', v);
        EXECUTE format('GRANT SELECT ON TABLE public.%I TO app_backend;', v);
    END LOOP;
END $$;

REVOKE ALL ON FUNCTION public.fn_validar_asiento_contable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_validar_detalle_asiento() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_validar_asiento_contable() TO app_backend;
GRANT EXECUTE ON FUNCTION public.fn_validar_detalle_asiento() TO app_backend;
