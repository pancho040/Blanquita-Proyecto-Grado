-- ============================================================================
-- Migración: Reforma Integral de Módulos ERP (RR.HH., Logística, Contabilidad, Móvil)
-- Regla Zona Protegida: ZERO DDL/DML sobre tablas de planta/producción.
-- Idempotente: segura para re-ejecución.
-- ============================================================================

-- 1. RR.HH.: Fórmulas editables y dinámicas de planilla
CREATE TABLE IF NOT EXISTS public.formula_planilla (
    id SERIAL PRIMARY KEY,
    codigo VARCHAR(60) UNIQUE NOT NULL,
    nombre VARCHAR(140) NOT NULL,
    tipo_personal VARCHAR(20) NOT NULL DEFAULT 'AMBOS', -- INTERNO | EXTERNO | AMBOS
    categoria VARCHAR(30) NOT NULL DEFAULT 'CALCULO',   -- INGRESO | DESCUENTO | CALCULO | LIQUIDO
    expresion TEXT NOT NULL,
    descripcion TEXT,
    activa BOOLEAN NOT NULL DEFAULT TRUE,
    orden INTEGER NOT NULL DEFAULT 10,
    editado_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    editado_por_nombre TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.formula_planilla (codigo, nombre, tipo_personal, categoria, expresion, descripcion, orden)
VALUES
    ('VALOR_DIA', 'Valor Día Comercial', 'AMBOS', 'CALCULO', 'haber_basico / dias_mes', 'Costo diario base según días del mes comercial', 10),
    ('VALOR_HORA', 'Valor Hora Laboral', 'AMBOS', 'CALCULO', 'haber_basico / (dias_mes * horas_jornada)', 'Costo por hora para horas extra y atrasos', 20),
    ('HABER_GANADO_INT', 'Haber Ganado (Interno)', 'INTERNO', 'INGRESO', '(haber_basico / dias_mes) * dias_trabajados', 'Remuneración proporcional a días trabajados para personal asegurado', 30),
    ('HABER_GANADO_EXT', 'Haber Ganado (Externo)', 'EXTERNO', 'INGRESO', '(haber_basico / dias_mes) * dias_pagados', 'Remuneración proporcional a días pagados para personal externo', 35),
    ('HORAS_EXTRA', 'Cálculo de Horas Extras', 'AMBOS', 'INGRESO', 'horas_extra * valor_hora * (1 + recargo_he_pct / 100)', 'Pago por horas adicionales con factor de recargo configurable', 40),
    ('DESCUENTO_LEY_INT', 'Descuentos de Ley AFP/Gestora (Interno)', 'INTERNO', 'DESCUENTO', 'base_afp * (porcentaje_afp / 100)', 'Aportes laborales obligatorios (Vejez + Riesgo + Comisión + Solidario)', 50),
    ('DESCUENTO_LEY_EXT', 'Descuentos de Ley (Externo)', 'EXTERNO', 'DESCUENTO', '0', 'Personal externo exento de descuento AFP/Gestora', 55),
    ('DESCUENTO_FALTAS_ATRASOS', 'Descuento por Faltas y Atrasos', 'AMBOS', 'DESCUENTO', '(dias_falta * valor_dia) + ((min_atraso / 60) * valor_hora)', 'Deducción por inasistencias injustificadas y minutos de atraso fuera de tolerancia', 60),
    ('LIQUIDO_PAGABLE_INT', 'Líquido Pagable (Interno)', 'INTERNO', 'LIQUIDO', 'haber_ganado + monto_he + bonos - descuento_ley - descuento_faltas - adelantos - multas', 'Importe neto final a pagar al personal interno asegurado', 70),
    ('LIQUIDO_PAGABLE_EXT', 'Líquido Pagable (Externo)', 'EXTERNO', 'LIQUIDO', 'haber_ganado + monto_he + bonos_comisiones - descuento_faltas - adelantos - multas', 'Importe neto final a pagar al personal externo', 75)
ON CONFLICT (codigo) DO NOTHING;

-- 2. Actualizar DiasBloqueoMora a 30 días (estándar comercial todas las sedes)
UPDATE public."ConfiguracionLaboral"
SET "Valor" = 30,
    "Descripcion" = 'Días de mora máximos antes de bloquear crédito y ventas futuras al cliente (30 días)',
    "FechaActualizacion" = NOW()
WHERE "Parametro" = 'DiasBloqueoMora';

INSERT INTO public."ConfiguracionLaboral" ("Parametro", "Valor", "Descripcion")
SELECT 'DiasBloqueoMora', 30, 'Días de mora máximos antes de bloquear crédito y ventas futuras al cliente (30 días)'
WHERE NOT EXISTS (SELECT 1 FROM public."ConfiguracionLaboral" WHERE "Parametro" = 'DiasBloqueoMora');

-- 3. Zonas geográficas con polígonos/áreas y centros por sucursal + Tarija
ALTER TABLE public."ZonaDistribucion"
    ADD COLUMN IF NOT EXISTS poligono_geojson JSONB,
    ADD COLUMN IF NOT EXISTS centro_lat NUMERIC(10,6),
    ADD COLUMN IF NOT EXISTS centro_lng NUMERIC(10,6),
    ADD COLUMN IF NOT EXISTS radio_metros INTEGER DEFAULT 1600;

-- Poblar áreas geográficas aproximadas reales para Sucre y Potosí si están vacías
UPDATE public."ZonaDistribucion"
SET centro_lat = -19.0478, centro_lng = -65.2596, radio_metros = 1400,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.268,-19.041],[-65.251,-19.041],[-65.251,-19.055],[-65.268,-19.055],[-65.268,-19.041]]]}'::jsonb
WHERE "IdZonaDistribucion" = 1 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.0355, centro_lng = -65.2555, radio_metros = 1600,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.265,-19.026],[-65.245,-19.026],[-65.245,-19.041],[-65.265,-19.041],[-65.265,-19.026]]]}'::jsonb
WHERE "IdZonaDistribucion" = 2 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.0555, centro_lng = -65.2685, radio_metros = 1500,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.279,-19.048],[-65.260,-19.048],[-65.260,-19.064],[-65.279,-19.064],[-65.279,-19.048]]]}'::jsonb
WHERE "IdZonaDistribucion" = 3 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.0210, centro_lng = -65.2420, radio_metros = 2200,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.258,-19.010],[-65.228,-19.010],[-65.228,-19.030],[-65.258,-19.030],[-65.258,-19.010]]]}'::jsonb
WHERE "IdZonaDistribucion" = 4 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.5886, centro_lng = -65.7536, radio_metros = 1500,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.764,-19.581],[-65.744,-19.581],[-65.744,-19.596],[-65.764,-19.596],[-65.764,-19.581]]]}'::jsonb
WHERE "IdZonaDistribucion" = 56 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.5785, centro_lng = -65.7510, radio_metros = 1600,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.763,-19.569],[-65.739,-19.569],[-65.739,-19.583],[-65.763,-19.583],[-65.763,-19.569]]]}'::jsonb
WHERE "IdZonaDistribucion" = 57 AND poligono_geojson IS NULL;

UPDATE public."ZonaDistribucion"
SET centro_lat = -19.5655, centro_lng = -65.7615, radio_metros = 1800,
    poligono_geojson = '{"type":"Polygon","coordinates":[[[-65.775,-19.555],[-65.748,-19.555],[-65.748,-19.572],[-65.775,-19.572],[-65.775,-19.555]]]}'::jsonb
WHERE "IdZonaDistribucion" = 58 AND poligono_geojson IS NULL;

-- Zonas base para Sucursal Tarija (IdSucursal = 3)
INSERT INTO public."ZonaDistribucion" ("NombreZona", "Ciudad", "Descripcion", "Activa", "IdSucursal", centro_lat, centro_lng, radio_metros, poligono_geojson)
SELECT 'Zona 1 - Centro Histórico Tarija', 'Tarija', 'Casco central, Mercado Central y comercios principales de Tarija', TRUE, 3, -21.5355, -64.7296, 1600,
       '{"type":"Polygon","coordinates":[[[-64.742,-21.525],[-64.718,-21.525],[-64.718,-21.546],[-64.742,-21.546],[-64.742,-21.525]]]}'::jsonb
WHERE EXISTS (SELECT 1 FROM public.sucursales WHERE id = 3)
  AND NOT EXISTS (SELECT 1 FROM public."ZonaDistribucion" WHERE "IdSucursal" = 3 AND "NombreZona" = 'Zona 1 - Centro Histórico Tarija');

INSERT INTO public."ZonaDistribucion" ("NombreZona", "Ciudad", "Descripcion", "Activa", "IdSucursal", centro_lat, centro_lng, radio_metros, poligono_geojson)
SELECT 'Zona 2 - Mercado Campesino Tarija', 'Tarija', 'Sector mayorista Mercado Campesino y barrios del norte en Tarija', TRUE, 3, -21.5190, -64.7220, 1800,
       '{"type":"Polygon","coordinates":[[[-64.736,-21.508],[-64.708,-21.508],[-64.708,-21.527],[-64.736,-21.527],[-64.736,-21.508]]]}'::jsonb
WHERE EXISTS (SELECT 1 FROM public.sucursales WHERE id = 3)
  AND NOT EXISTS (SELECT 1 FROM public."ZonaDistribucion" WHERE "IdSucursal" = 3 AND "NombreZona" = 'Zona 2 - Mercado Campesino Tarija');

-- Rutas adicionales para que cada día (incl. Sábado = 6) tenga varias rutas en Sucre, Potosí y Tarija
INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT 1, 'Ruta 103 - Sábado Centro y Mercados', 6, 6, 'Reparto sabatino en casco histórico y tiendas de alta rotación', TRUE, 1
WHERE NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 103 - Sábado Centro y Mercados');

INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT 2, 'Ruta 203 - Sábado Campesino Mayoristas', 6, 6, 'Reposición sabatina en Mercado Campesino y abarrotes', TRUE, 1
WHERE NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 203 - Sábado Campesino Mayoristas');

INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT 4, 'Ruta 401 - Lajastambo y Zona Norte', 1, 1, 'Distribución sector Lajastambo y zona industrial', TRUE, 1
WHERE NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 401 - Lajastambo y Zona Norte');

INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT 3, 'Ruta 302 - San Roque y Sur (Jueves)', 4, 4, 'Reparto zona sur y barrios altos', TRUE, 1
WHERE NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 302 - San Roque y Sur (Jueves)');

INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT 56, 'Ruta 204 - Sábado Centro Potosí', 6, 6, 'Reparto sabatino zona central y ferias en Potosí', TRUE, 2
WHERE EXISTS (SELECT 1 FROM public."ZonaDistribucion" WHERE "IdZonaDistribucion" = 56)
  AND NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 204 - Sábado Centro Potosí');

INSERT INTO public."RutaDistribucion" ("IdZonaDistribucion", "NombreRuta", "DiaSemana", dia_semana, "Descripcion", "Activa", "IdSucursal")
SELECT z."IdZonaDistribucion", 'Ruta 301 - Tarija Centro y Mercados', 6, 6, 'Reparto principal en Tarija', TRUE, 3
FROM public."ZonaDistribucion" z
WHERE z."IdSucursal" = 3 AND z."NombreZona" = 'Zona 1 - Centro Histórico Tarija'
  AND NOT EXISTS (SELECT 1 FROM public."RutaDistribucion" WHERE "NombreRuta" = 'Ruta 301 - Tarija Centro y Mercados');

-- 4. Cliente: estado de aprobación web + zona detectada + rutas sugeridas
ALTER TABLE public."Cliente"
    ADD COLUMN IF NOT EXISTS estado_aprobacion_web VARCHAR(30) DEFAULT 'APROBADO',
    ADD COLUMN IF NOT EXISTS id_zona_detectada INTEGER REFERENCES public."ZonaDistribucion"("IdZonaDistribucion"),
    ADD COLUMN IF NOT EXISTS rutas_sugeridas_json JSONB;

-- 5. Precios: Precio de Salida, Precio de Venta y Editado Por (trazabilidad)
ALTER TABLE public."PrecioProducto"
    ADD COLUMN IF NOT EXISTS precio_salida NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS precio_venta NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS editado_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    ADD COLUMN IF NOT EXISTS editado_por_nombre TEXT;

UPDATE public."PrecioProducto"
SET precio_venta = COALESCE(precio_venta, "PrecioUnitario"),
    precio_salida = COALESCE(precio_salida, "PrecioUnitario")
WHERE precio_venta IS NULL OR precio_salida IS NULL;

-- 6. Envíos a Sucursales: precio de salida, receptor esperado y aprobador en sede destino
ALTER TABLE public.envios_inventario
    ADD COLUMN IF NOT EXISTS precio_salida_total NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS receptor_esperado_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    ADD COLUMN IF NOT EXISTS receptor_esperado_nombre TEXT,
    ADD COLUMN IF NOT EXISTS aprobado_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    ADD COLUMN IF NOT EXISTS aprobado_por_nombre TEXT;

ALTER TABLE public.detalles_envio_inventario
    ADD COLUMN IF NOT EXISTS precio_salida_unitario NUMERIC(12,2) DEFAULT 0;

-- 7. Distribuidores externos (otros departamentos sin sucursal): contado o cuotas + pagos trazables
ALTER TABLE public.pedidos_distribuidores
    ADD COLUMN IF NOT EXISTS tipo_pago VARCHAR(20) DEFAULT 'CONTADO',
    ADD COLUMN IF NOT EXISTS monto_pagado NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS saldo_pendiente NUMERIC(14,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS numero_cuotas INTEGER DEFAULT 1;

UPDATE public.pedidos_distribuidores
SET saldo_pendiente = GREATEST(COALESCE(monto_total, 0) - COALESCE(monto_pagado, 0), 0)
WHERE saldo_pendiente IS NULL;

CREATE TABLE IF NOT EXISTS public.pagos_distribuidores (
    id SERIAL PRIMARY KEY,
    pedido_id INTEGER NOT NULL REFERENCES public.pedidos_distribuidores(id) ON DELETE CASCADE,
    monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
    metodo_pago VARCHAR(40) NOT NULL DEFAULT 'QR / Transferencia',
    numero_referencia TEXT,
    id_comprobante_archivo INTEGER,
    id_movimiento_caja BIGINT REFERENCES public."MovimientoCaja"("IdMovimientoCaja"),
    registrado_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    registrado_por_nombre TEXT,
    fecha_pago TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    observacion TEXT
);

-- 8. Caja Chica: vincular empleado solicitante registrado
ALTER TABLE public."SolicitudCajaChica"
    ADD COLUMN IF NOT EXISTS id_usuario_solicitante INTEGER REFERENCES public."Usuario"("IdUsuario");

-- 9. MovimientoCaja: trazabilidad completa de origen, cliente, chofer, aprobador y comprobante
ALTER TABLE public."MovimientoCaja"
    DROP CONSTRAINT IF EXISTS "MovimientoCaja_MetodoPago_check",
    ADD CONSTRAINT "MovimientoCaja_MetodoPago_check"
        CHECK ("MetodoPago" = ANY (ARRAY['Efectivo'::text, 'Transferencia'::text, 'QR'::text, 'QR / Transferencia'::text]));

ALTER TABLE public."MovimientoCaja"
    ADD COLUMN IF NOT EXISTS origen_modulo VARCHAR(40),
    ADD COLUMN IF NOT EXISTS origen_id BIGINT,
    ADD COLUMN IF NOT EXISTS id_cliente INTEGER REFERENCES public."Cliente"("IdCliente"),
    ADD COLUMN IF NOT EXISTS id_chofer INTEGER REFERENCES public."Usuario"("IdUsuario"),
    ADD COLUMN IF NOT EXISTS aprobado_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    ADD COLUMN IF NOT EXISTS aprobado_por_nombre TEXT,
    ADD COLUMN IF NOT EXISTS id_comprobante_archivo INTEGER,
    ADD COLUMN IF NOT EXISTS detalle_json JSONB;

-- 10. Flujo de Reintegro de Stock en 2 pasos (Despacho -> Contabilidad)
CREATE TABLE IF NOT EXISTS public.reintegro_stock_flujo (
    id SERIAL PRIMARY KEY,
    id_asignacion_ruta BIGINT REFERENCES public."AsignacionRuta"("IdAsignacionRuta"),
    id_chofer INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario"),
    id_sucursal INTEGER NOT NULL DEFAULT 1,
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_unidades_reintegradas NUMERIC(12,2) NOT NULL DEFAULT 0,
    valor_total_reintegrado NUMERIC(14,2) NOT NULL DEFAULT 0,
    estado VARCHAR(35) NOT NULL DEFAULT 'PENDIENTE_DESPACHO', -- PENDIENTE_DESPACHO | APROBADO_DESPACHO | APROBADO_CONTABILIDAD | OBSERVADO
    aprobado_despacho_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    aprobado_despacho_nombre TEXT,
    fecha_aprobacion_despacho TIMESTAMPTZ,
    observacion_despacho TEXT,
    aprobado_contabilidad_por_id INTEGER REFERENCES public."Usuario"("IdUsuario"),
    aprobado_contabilidad_nombre TEXT,
    fecha_aprobacion_contabilidad TIMESTAMPTZ,
    observacion_contabilidad TEXT,
    diferencia_detectada BOOLEAN NOT NULL DEFAULT FALSE,
    detalle_diferencias_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Plan de Pagos automático (extensión de PlanPago existente)
ALTER TABLE public."PlanPago"
    ADD COLUMN IF NOT EXISTS "MontoPagado" NUMERIC(12,2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "FechaPago" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "IdAbonoCuentaCobrar" BIGINT REFERENCES public."AbonoCuentaCobrar"("IdAbonoCuentaCobrar");

CREATE OR REPLACE FUNCTION public.fn_generar_plan_pagos(
    p_id_cuenta BIGINT,
    p_saldo NUMERIC,
    p_cuotas INTEGER DEFAULT 1,
    p_plazo_dias INTEGER DEFAULT 15,
    p_fecha_base DATE DEFAULT CURRENT_DATE
)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_cuotas INTEGER := GREATEST(COALESCE(p_cuotas, 1), 1);
    v_plazo INTEGER := GREATEST(COALESCE(p_plazo_dias, 15), 1);
    v_monto_base NUMERIC(12,2);
    v_acumulado NUMERIC(12,2) := 0;
    v_monto_i NUMERIC(12,2);
    v_intervalo INTEGER;
    i INTEGER;
BEGIN
    IF COALESCE(p_saldo, 0) <= 0 THEN
        RETURN 0;
    END IF;

    -- Reemplazar cuotas no pagadas existentes para esta cuenta (idempotente)
    DELETE FROM public."PlanPago"
    WHERE "IdCuentaCobrar" = p_id_cuenta AND COALESCE("Pagada", FALSE) = FALSE;

    v_monto_base := ROUND(p_saldo / v_cuotas, 2);
    v_intervalo := GREATEST(ROUND(v_plazo::numeric / v_cuotas)::integer, 1);

    FOR i IN 1..v_cuotas LOOP
        IF i = v_cuotas THEN
            v_monto_i := ROUND(p_saldo - v_acumulado, 2);
        ELSE
            v_monto_i := v_monto_base;
            v_acumulado := v_acumulado + v_monto_base;
        END IF;

        INSERT INTO public."PlanPago" ("IdCuentaCobrar", "NumeroCuota", "MontoSugerido", "FechaProgramada", "Pagada", "MontoPagado")
        VALUES (p_id_cuenta, i, v_monto_i, p_fecha_base + (v_intervalo * i), FALSE, 0);
    END LOOP;

    RETURN v_cuotas;
END;
$$;

-- Función para sincronizar bloqueo por mora > 30 días en clientes
CREATE OR REPLACE FUNCTION public.fn_sincronizar_bloqueo_mora(p_dias_limite INTEGER DEFAULT 30)
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_afectados INTEGER := 0;
BEGIN
    WITH morosos AS (
        SELECT DISTINCT "IdCliente"
        FROM public."CuentaCobrar"
        WHERE COALESCE("SaldoPendiente", 0) > 0.01
          AND "IdEstadoCuentaCobrar" NOT IN (3, 5)
          AND (
              COALESCE("DiasMora", 0) > p_dias_limite
              OR ("FechaVencimiento" IS NOT NULL AND (CURRENT_DATE - "FechaVencimiento") > p_dias_limite)
          )
    )
    UPDATE public."Cliente" c
    SET "BloqueadoPorMora" = EXISTS (SELECT 1 FROM morosos m WHERE m."IdCliente" = c."IdCliente")
    WHERE COALESCE(c."BloqueadoPorMora", FALSE) IS DISTINCT FROM EXISTS (SELECT 1 FROM morosos m WHERE m."IdCliente" = c."IdCliente");

    GET DIAGNOSTICS v_afectados = ROW_COUNT;
    RETURN v_afectados;
END;
$$;

-- 12. Índices de rendimiento
CREATE INDEX IF NOT EXISTS idx_movimiento_caja_origen ON public."MovimientoCaja"(origen_modulo, origen_id);
CREATE INDEX IF NOT EXISTS idx_movimiento_caja_cliente ON public."MovimientoCaja"(id_cliente);
CREATE INDEX IF NOT EXISTS idx_movimiento_caja_chofer ON public."MovimientoCaja"(id_chofer);
CREATE INDEX IF NOT EXISTS idx_reintegro_stock_estado_suc ON public.reintegro_stock_flujo(estado, id_sucursal);
CREATE INDEX IF NOT EXISTS idx_plan_pago_cuenta ON public."PlanPago"("IdCuentaCobrar", "NumeroCuota");
CREATE INDEX IF NOT EXISTS idx_pedidos_dist_estado ON public.pedidos_distribuidores(estado, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_detalles_ped_dist_pid ON public.detalles_pedido_distribuidor(pedido_id);
CREATE INDEX IF NOT EXISTS idx_pagos_dist_pedido ON public.pagos_distribuidores(pedido_id);
CREATE INDEX IF NOT EXISTS idx_formula_planilla_tipo ON public.formula_planilla(tipo_personal, orden);

-- 13. Permisos para app_backend y cierre RLS/Supabase
ALTER TABLE public.formula_planilla ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_distribuidores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reintegro_stock_flujo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_backend_all ON public.formula_planilla;
CREATE POLICY app_backend_all ON public.formula_planilla FOR ALL TO app_backend USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS app_backend_all ON public.pagos_distribuidores;
CREATE POLICY app_backend_all ON public.pagos_distribuidores FOR ALL TO app_backend USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS app_backend_all ON public.reintegro_stock_flujo;
CREATE POLICY app_backend_all ON public.reintegro_stock_flujo FOR ALL TO app_backend USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public.formula_planilla FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.pagos_distribuidores FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.reintegro_stock_flujo FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.formula_planilla TO app_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pagos_distribuidores TO app_backend;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reintegro_stock_flujo TO app_backend;
GRANT USAGE, SELECT ON SEQUENCE public.formula_planilla_id_seq TO app_backend;
GRANT USAGE, SELECT ON SEQUENCE public.pagos_distribuidores_id_seq TO app_backend;
GRANT USAGE, SELECT ON SEQUENCE public.reintegro_stock_flujo_id_seq TO app_backend;

REVOKE ALL ON FUNCTION public.fn_generar_plan_pagos(BIGINT, NUMERIC, INTEGER, INTEGER, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_sincronizar_bloqueo_mora(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_generar_plan_pagos(BIGINT, NUMERIC, INTEGER, INTEGER, DATE) TO app_backend;
GRANT EXECUTE ON FUNCTION public.fn_sincronizar_bloqueo_mora(INTEGER) TO app_backend;
