"""fase 3 matriz firmas tickets pin rls

Revision ID: b3c4d5e6f7a8
Revises: a2b3c4d5e6f7
Create Date: 2026-11-21 05:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'b3c4d5e6f7a8'
down_revision = 'a2b3c4d5e6f7'
branch_labels = None
depends_on = None


def upgrade():
    # =========================================================================
    # 1. Tabla ReporteTipo
    # =========================================================================
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."ReporteTipo" (
        "TipoReporte" VARCHAR(100) PRIMARY KEY,
        "Modulo" VARCHAR(50) NOT NULL,
        "Descripcion" TEXT,
        "LayoutTipo" VARCHAR(30) NOT NULL DEFAULT 'HOJA_FIRMAS',
        "Activo" BOOLEAN NOT NULL DEFAULT TRUE,
        "CreadoEn" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
    );

    -- Seed de tipos de reportes de negocio
    INSERT INTO public."ReporteTipo" ("TipoReporte", "Modulo", "Descripcion", "LayoutTipo")
    VALUES
        ('FLUJO_CAJA', 'Contabilidad', 'Reporte consolidado de flujo de caja y tesorería', 'PIE_PAGINA'),
        ('VENTA_ENTREGA', 'Logistica', 'Acta de entrega de mercadería y cobranza en ruta', 'PIE_PAGINA'),
        ('PLANILLA_SUELDOS', 'RRHH', 'Planilla mensual de sueldos y aportes de ley', 'HOJA_FIRMAS'),
        ('INVENTARIO_BOBINA_PAPEL', 'Planta', 'Reporte histórico de stock de bobinas de papel', 'HOJA_FIRMAS')
    ON CONFLICT ("TipoReporte") DO NOTHING;
    """)

    # =========================================================================
    # 2. Recrear ReporteTipoFirmante con ClaveSlot, Niveles y Roles
    # =========================================================================
    op.execute("""
    DROP TABLE IF EXISTS public."ReporteTipoFirmante" CASCADE;

    CREATE TABLE public."ReporteTipoFirmante" (
        "TipoReporte" VARCHAR(100) NOT NULL REFERENCES public."ReporteTipo"("TipoReporte") ON DELETE CASCADE,
        "ClaveSlot" VARCHAR(32) NOT NULL,
        "Etiqueta" VARCHAR(100) NOT NULL,
        "TipoFirmante" VARCHAR(20) NOT NULL DEFAULT 'USUARIO'
            CHECK ("TipoFirmante" IN ('USUARIO', 'EXTERNO')),
        "NivelAutenticacion" VARCHAR(20) NOT NULL DEFAULT 'AAL2'
            CHECK ("NivelAutenticacion" IN ('AAL2', 'REAUTH_PIN', 'CAPTURA_EXTERNA')),
        "GrupoOrden" INTEGER NOT NULL DEFAULT 1,
        "IdRolesPermitidos" INTEGER[] NOT NULL DEFAULT '{}',
        "RequiereAdmin" BOOLEAN NOT NULL DEFAULT FALSE,
        "Obligatorio" BOOLEAN NOT NULL DEFAULT TRUE,
        "Orden" INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY ("TipoReporte", "ClaveSlot")
    );

    -- Seed de matriz de firmantes de C0
    INSERT INTO public."ReporteTipoFirmante" (
        "TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion",
        "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden"
    )
    VALUES
        -- Piloto 1: FLUJO_CAJA (Contador -> Gerente)
        ('FLUJO_CAJA', 'CONTABILIDAD', 'Contador Responsable', 'USUARIO', 'AAL2', 1, ARRAY[2], FALSE, TRUE, 1),
        ('FLUJO_CAJA', 'GERENCIA_GENERAL', 'Gerente General', 'USUARIO', 'AAL2', 2, ARRAY[1], TRUE, TRUE, 2),

        -- Piloto 2: VENTA_ENTREGA (Chofer -> Cliente Receptor)
        ('VENTA_ENTREGA', 'CHOFER', 'Chofer Repartidor', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], FALSE, TRUE, 1),
        ('VENTA_ENTREGA', 'CLIENTE', 'Receptor Mercadería', 'EXTERNO', 'CAPTURA_EXTERNA', 1, ARRAY[]::integer[], FALSE, TRUE, 2),

        -- Reporte RRHH: PLANILLA_SUELDOS
        ('PLANILLA_SUELDOS', 'OPERADOR_RRHH', 'Encargado RRHH', 'USUARIO', 'AAL2', 1, ARRAY[1, 2, 3], FALSE, TRUE, 1),
        ('PLANILLA_SUELDOS', 'GERENCIA_GENERAL', 'Gerente General', 'USUARIO', 'AAL2', 2, ARRAY[1], TRUE, TRUE, 2),

        -- Planta Informativo
        ('INVENTARIO_BOBINA_PAPEL', 'ELABORADO_POR', 'Elaborado por', 'USUARIO', 'AAL2', 1, ARRAY[1, 2], FALSE, TRUE, 1),
        ('INVENTARIO_BOBINA_PAPEL', 'REVISADO_POR', 'Revisado por', 'USUARIO', 'AAL2', 2, ARRAY[4], FALSE, TRUE, 2),
        ('INVENTARIO_BOBINA_PAPEL', 'APROBADO_POR', 'Aprobado por', 'USUARIO', 'AAL2', 3, ARRAY[3], TRUE, TRUE, 3)
    ON CONFLICT ("TipoReporte", "ClaveSlot") DO NOTHING;
    """)

    # =========================================================================
    # 3. Modificaciones en FirmaReporteAuditoria
    # =========================================================================
    op.execute("""
    -- Hacer IdUsuario anulable para admitir firmantes externos
    ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "IdUsuario" DROP NOT NULL;

    -- Agregar nuevas columnas operativas
    ALTER TABLE public."FirmaReporteAuditoria"
        ADD COLUMN IF NOT EXISTS "ClaveSlot" VARCHAR(32) NOT NULL DEFAULT 'GERENCIA',
        ADD COLUMN IF NOT EXISTS "TipoFirmante" VARCHAR(20) NOT NULL DEFAULT 'USUARIO'
            CHECK ("TipoFirmante" IN ('USUARIO', 'EXTERNO')),
        ADD COLUMN IF NOT EXISTS "NivelAutenticacion" VARCHAR(20) NOT NULL DEFAULT 'AAL2'
            CHECK ("NivelAutenticacion" IN ('AAL2', 'REAUTH_PIN', 'CAPTURA_EXTERNA')),
        ADD COLUMN IF NOT EXISTS "Secuencia" INTEGER NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "IdDispositivo" VARCHAR(100) NULL,
        ADD COLUMN IF NOT EXISTS "IdUsuarioOperador" INTEGER NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        ADD COLUMN IF NOT EXISTS "Sha256Imagen" VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS "Latitud" NUMERIC(10, 7) NULL,
        ADD COLUMN IF NOT EXISTS "Longitud" NUMERIC(10, 7) NULL,
        ADD COLUMN IF NOT EXISTS "VersionFormatoHash" INTEGER NOT NULL DEFAULT 2;

    -- Check constraint condicional para identidad de firmante
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_tipo_usuario;
    ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_tipo_usuario
        CHECK (
            ("TipoFirmante" = 'USUARIO' AND "IdUsuario" IS NOT NULL) OR
            ("TipoFirmante" = 'EXTERNO' AND "IdUsuario" IS NULL)
        );

    -- Actualizar restricciones UNIQUE
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS uq_firma_auditoria_reporte_orden;
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS uq_firma_auditoria_reporte_usuario;

    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS uq_firma_auditoria_reporte_slot;
    ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT uq_firma_auditoria_reporte_slot UNIQUE ("IdReporteFirmable", "ClaveSlot");

    CREATE UNIQUE INDEX IF NOT EXISTS uq_firma_auditoria_reporte_usuario_not_null
        ON public."FirmaReporteAuditoria" ("IdReporteFirmable", "IdUsuario")
        WHERE "IdUsuario" IS NOT NULL;
    """)

    # =========================================================================
    # 4. Actualizar trigger fn_trg_validar_hash_previo_firma con soporte Secuencia
    # =========================================================================
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_trg_validar_hash_previo_firma()
    RETURNS TRIGGER AS $$
    DECLARE
        v_ultimo_hash VARCHAR(64);
    BEGIN
        SELECT "HashRegistro" INTO v_ultimo_hash
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = NEW."IdReporteFirmable"
        ORDER BY "Secuencia" DESC, "OrdenFirma" DESC
        LIMIT 1;

        IF v_ultimo_hash IS NULL THEN
            IF NEW."HashPrevio" IS NOT NULL THEN
                RAISE EXCEPTION 'Discrepancia en cadena de hashes: El primer registro de firma debe tener HashPrevio NULL.';
            END IF;
        ELSE
            IF NEW."HashPrevio" IS DISTINCT FROM v_ultimo_hash THEN
                RAISE EXCEPTION 'Discrepancia en cadena de hashes: HashPrevio (%) no coincide con el último HashRegistro (%) del reporte %.',
                    NEW."HashPrevio", v_ultimo_hash, NEW."IdReporteFirmable";
            END IF;
        END IF;

        RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    """)

    # =========================================================================
    # 5. Modificaciones en FirmaTicket
    # =========================================================================
    op.execute("""
    ALTER TABLE public."FirmaTicket"
        ALTER COLUMN "IdUsuario" DROP NOT NULL,
        ADD COLUMN IF NOT EXISTS "ClaveSlot" VARCHAR(32) NULL,
        ADD COLUMN IF NOT EXISTS "TipoTicket" VARCHAR(20) NOT NULL DEFAULT 'STEP_UP'
            CHECK ("TipoTicket" IN ('STEP_UP', 'EXTERNO')),
        ADD COLUMN IF NOT EXISTS "IdUsuarioEmisor" INTEGER NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        ADD COLUMN IF NOT EXISTS "IdDispositivo" VARCHAR(100) NULL;
    """)

    # =========================================================================
    # 6. Tabla PinFirmaUsuario (Argon2id para repartidores móviles)
    # =========================================================================
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."PinFirmaUsuario" (
        "IdUsuario" INTEGER PRIMARY KEY REFERENCES public."Usuario"("IdUsuario") ON DELETE CASCADE,
        "PinHash" VARCHAR(255) NOT NULL,
        "FechaCambio" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "IntentosFallidos" INTEGER NOT NULL DEFAULT 0,
        "BloqueadoHasta" TIMESTAMPTZ NULL
    );
    """)

    # =========================================================================
    # 7. Modificaciones en StepUpIntento
    # =========================================================================
    op.execute("""
    ALTER TABLE public."StepUpIntento"
        ADD COLUMN IF NOT EXISTS "Metodo" VARCHAR(10) NOT NULL DEFAULT 'TOTP'
            CHECK ("Metodo" IN ('TOTP', 'PIN'));
    """)

    # =========================================================================
    # 8. RLS Cerrado y Revocaciones
    # =========================================================================
    op.execute("""
    DO $$
    DECLARE
        tbl TEXT;
        tablas TEXT[] := ARRAY[
            'ReporteTipo',
            'ReporteTipoFirmante',
            'PinFirmaUsuario'
        ];
    BEGIN
        FOREACH tbl IN ARRAY tablas LOOP
            EXECUTE FORMAT('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
            EXECUTE FORMAT('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);

            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                EXECUTE FORMAT('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
            END IF;
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                EXECUTE FORMAT('REVOKE ALL ON TABLE public.%I FROM authenticated;', tbl);
            END IF;
        END LOOP;
    END $$;
    """)


def downgrade():
    # 1. Revertir RLS y eliminar tablas nuevas
    op.execute("""
    DROP TABLE IF EXISTS public."PinFirmaUsuario" CASCADE;
    """)

    # 2. Revertir columnas de StepUpIntento
    op.execute("""
    ALTER TABLE public."StepUpIntento" DROP COLUMN IF EXISTS "Metodo";
    """)

    # 3. Revertir columnas de FirmaTicket
    op.execute("""
    ALTER TABLE public."FirmaTicket"
        DROP COLUMN IF EXISTS "ClaveSlot",
        DROP COLUMN IF EXISTS "TipoTicket",
        DROP COLUMN IF EXISTS "IdUsuarioEmisor",
        DROP COLUMN IF EXISTS "IdDispositivo";

    DELETE FROM public."FirmaTicket" WHERE "IdUsuario" IS NULL;
    ALTER TABLE public."FirmaTicket" ALTER COLUMN "IdUsuario" SET NOT NULL;
    """)

    # 4. Revertir modificaciones en FirmaReporteAuditoria
    op.execute("""
    DROP INDEX IF EXISTS public.uq_firma_auditoria_reporte_usuario_not_null;

    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS uq_firma_auditoria_reporte_slot,
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_tipo_usuario;

    ALTER TABLE public."FirmaReporteAuditoria"
        DROP COLUMN IF EXISTS "ClaveSlot",
        DROP COLUMN IF EXISTS "TipoFirmante",
        DROP COLUMN IF EXISTS "NivelAutenticacion",
        DROP COLUMN IF EXISTS "Secuencia",
        DROP COLUMN IF EXISTS "IdDispositivo",
        DROP COLUMN IF EXISTS "IdUsuarioOperador",
        DROP COLUMN IF EXISTS "Sha256Imagen",
        DROP COLUMN IF EXISTS "Latitud",
        DROP COLUMN IF EXISTS "Longitud",
        DROP COLUMN IF EXISTS "VersionFormatoHash";

    ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT uq_firma_auditoria_reporte_orden UNIQUE ("IdReporteFirmable", "OrdenFirma"),
        ADD CONSTRAINT uq_firma_auditoria_reporte_usuario UNIQUE ("IdReporteFirmable", "IdUsuario");

    ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "IdUsuario" SET NOT NULL;
    """)

    # 5. Revertir ReporteTipoFirmante y ReporteTipo
    op.execute("""
    DROP TABLE IF EXISTS public."ReporteTipoFirmante" CASCADE;
    DROP TABLE IF EXISTS public."ReporteTipo" CASCADE;

    -- Restaurar ReporteTipoFirmante original de Fase 1
    CREATE TABLE IF NOT EXISTS public."ReporteTipoFirmante" (
        "TipoReporte" VARCHAR(100) NOT NULL,
        "Orden" INTEGER NOT NULL,
        "Etiqueta" VARCHAR(100) NOT NULL,
        "IdRolesPermitidos" INTEGER[] NOT NULL,
        "Obligatorio" BOOLEAN NOT NULL DEFAULT TRUE,
        PRIMARY KEY ("TipoReporte", "Orden")
    );

    INSERT INTO public."ReporteTipoFirmante" ("TipoReporte", "Orden", "Etiqueta", "IdRolesPermitidos", "Obligatorio")
    VALUES
        ('INVENTARIO_BOBINA_PAPEL', 1, 'Elaborado por', ARRAY[1, 2], TRUE),
        ('INVENTARIO_BOBINA_PAPEL', 2, 'Revisado por', ARRAY[4], TRUE),
        ('INVENTARIO_BOBINA_PAPEL', 3, 'Aprobado por', ARRAY[3], TRUE)
    ON CONFLICT ("TipoReporte", "Orden") DO NOTHING;

    DO $$
    BEGIN
        ALTER TABLE public."ReporteTipoFirmante" ENABLE ROW LEVEL SECURITY;
        ALTER TABLE public."ReporteTipoFirmante" FORCE ROW LEVEL SECURITY;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON TABLE public."ReporteTipoFirmante" FROM anon;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            REVOKE ALL ON TABLE public."ReporteTipoFirmante" FROM authenticated;
        END IF;
    END $$;
    """)
