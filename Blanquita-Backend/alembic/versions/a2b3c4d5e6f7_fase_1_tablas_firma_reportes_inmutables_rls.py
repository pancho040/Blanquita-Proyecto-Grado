"""fase 1 tablas firma reportes inmutables rls

Revision ID: a2b3c4d5e6f7
Revises: f1a2b3c4d5e6
Create Date: 2026-11-21 03:00:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision = 'a2b3c4d5e6f7'
down_revision = 'f1a2b3c4d5e6'
branch_labels = None
depends_on = None


def upgrade():
    # 1. Tabla FirmaUsuario
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."FirmaUsuario" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "IdUsuario" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "StoragePath" VARCHAR(500) NOT NULL,
        "Sha256" VARCHAR(64) NOT NULL,
        "Ancho" INTEGER NOT NULL,
        "Alto" INTEGER NOT NULL,
        "Origen" VARCHAR(20) NOT NULL CHECK ("Origen" IN ('canvas', 'imagen')),
        "Version" INTEGER NOT NULL DEFAULT 1,
        "Activa" BOOLEAN NOT NULL DEFAULT TRUE,
        "FechaCreacion" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_firma_usuario_activa
        ON public."FirmaUsuario" ("IdUsuario")
        WHERE "Activa" = TRUE;
    """)

    # 2. Tabla ReporteFirmable
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."ReporteFirmable" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "TipoReporte" VARCHAR(100) NOT NULL,
        "ParametrosJson" JSONB NOT NULL DEFAULT '{}'::jsonb,
        "IdSucursal" INTEGER NOT NULL DEFAULT 1 REFERENCES public.sucursales(id) ON DELETE RESTRICT,
        "IdUsuarioCreador" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "Estado" VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE_FIRMA'
            CHECK ("Estado" IN ('PENDIENTE_FIRMA', 'PARCIAL', 'FIRMADO', 'ANULADO')),
        "VersionActual" INTEGER NOT NULL DEFAULT 1,
        "Sha256Actual" VARCHAR(64) NOT NULL,
        "CodigoVerificacion" VARCHAR(32) NOT NULL UNIQUE,
        "FechaCreacion" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "FechaCompletado" TIMESTAMPTZ NULL
    );
    """)

    # 3. Tabla ReporteTipoFirmante y seed inicial
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."ReporteTipoFirmante" (
        "TipoReporte" VARCHAR(100) NOT NULL,
        "Orden" INTEGER NOT NULL,
        "Etiqueta" VARCHAR(100) NOT NULL,
        "IdRolesPermitidos" INTEGER[] NOT NULL,
        "Obligatorio" BOOLEAN NOT NULL DEFAULT TRUE,
        PRIMARY KEY ("TipoReporte", "Orden")
    );

    -- Seed piloto para reporte de Bobina Papel (editable en base de datos)
    INSERT INTO public."ReporteTipoFirmante" ("TipoReporte", "Orden", "Etiqueta", "IdRolesPermitidos", "Obligatorio")
    VALUES
        ('INVENTARIO_BOBINA_PAPEL', 1, 'Elaborado por', ARRAY[1, 2], TRUE),
        ('INVENTARIO_BOBINA_PAPEL', 2, 'Revisado por', ARRAY[4], TRUE),
        ('INVENTARIO_BOBINA_PAPEL', 3, 'Aprobado por', ARRAY[3], TRUE)
    ON CONFLICT ("TipoReporte", "Orden") DO NOTHING;
    """)

    # 4. Tabla FirmaReporteAuditoria (Solo-Inserción con Encadenamiento de Hashes por Reporte)
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."FirmaReporteAuditoria" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "IdReporteFirmable" UUID NOT NULL REFERENCES public."ReporteFirmable"(id) ON DELETE RESTRICT,
        "OrdenFirma" INTEGER NOT NULL,
        "IdUsuario" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "IdFirmaUsuario" UUID NOT NULL REFERENCES public."FirmaUsuario"(id) ON DELETE RESTRICT,
        "NombreFirmante" VARCHAR(200) NOT NULL,
        "CiFirmante" VARCHAR(50) NOT NULL,
        "IdRolAlFirmar" INTEGER NOT NULL,
        "EtiquetaSlot" VARCHAR(100) NOT NULL,
        "Sha256Antes" VARCHAR(64) NOT NULL,
        "Sha256Despues" VARCHAR(64) NOT NULL,
        "FirmadoEn" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "Ip" INET NOT NULL,
        "UserAgent" VARCHAR(500) NOT NULL,
        "MetodoAuth" VARCHAR(50) NOT NULL DEFAULT 'password+totp',
        "Aal" VARCHAR(20) NOT NULL DEFAULT 'aal2',
        "TextoConsentimiento" TEXT NOT NULL,
        "VersionConsentimiento" VARCHAR(20) NOT NULL,
        "HuellaCertificado" VARCHAR(64) NOT NULL,
        "TsaUsado" BOOLEAN NOT NULL DEFAULT FALSE,
        "HashPrevio" VARCHAR(64) NULL,
        "HashRegistro" VARCHAR(64) NOT NULL,
        CONSTRAINT uq_firma_auditoria_reporte_orden UNIQUE ("IdReporteFirmable", "OrdenFirma"),
        CONSTRAINT uq_firma_auditoria_reporte_usuario UNIQUE ("IdReporteFirmable", "IdUsuario")
    );
    """)

    # 5. Tabla ReporteFirmableVersion (Histórico Inmutable sin sobrescritura)
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."ReporteFirmableVersion" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "IdReporteFirmable" UUID NOT NULL REFERENCES public."ReporteFirmable"(id) ON DELETE RESTRICT,
        "Version" INTEGER NOT NULL,
        "StoragePath" VARCHAR(500) NOT NULL,
        "Sha256" VARCHAR(64) NOT NULL,
        "FechaCreacion" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "IdFirmaAuditoria" UUID NULL REFERENCES public."FirmaReporteAuditoria"(id) ON DELETE RESTRICT,
        CONSTRAINT uq_reporte_version UNIQUE ("IdReporteFirmable", "Version")
    );
    """)

    # 6. Tabla FirmaTicket (Tickets de uso único para Step-Up)
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."FirmaTicket" (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        "IdUsuario" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "IdReporteFirmable" UUID NOT NULL REFERENCES public."ReporteFirmable"(id) ON DELETE RESTRICT,
        "Sha256Esperado" VARCHAR(64) NOT NULL,
        "TokenHash" VARCHAR(64) NOT NULL UNIQUE,
        "Expira" TIMESTAMPTZ NOT NULL,
        "Usado" BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE INDEX IF NOT EXISTS ix_firma_ticket_token_hash ON public."FirmaTicket"("TokenHash");
    """)

    # 7. Tabla StepUpIntento (Auditoría de re-autenticación y rate limit de MFA)
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."StepUpIntento" (
        id BIGSERIAL PRIMARY KEY,
        "IdUsuario" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "Fecha" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "Exito" BOOLEAN NOT NULL,
        "Ip" INET NOT NULL
    );

    CREATE INDEX IF NOT EXISTS ix_stepup_intento_usuario_fecha
        ON public."StepUpIntento"("IdUsuario", "Fecha");
    """)

    # 8. Triggers de Inmutabilidad Estricta (Bloqueo de UPDATE, DELETE y TRUNCATE)
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_bloquear_modificacion_inmutable()
    RETURNS TRIGGER AS $$
    BEGIN
        RAISE EXCEPTION 'Operación % prohibida en tabla inmutable %. Los registros son estrictamente append-only y están protegidos contra alteración histórica.', TG_OP, TG_TABLE_NAME;
    END;
    $$ LANGUAGE plpgsql;

    -- Triggers en FirmaReporteAuditoria
    DROP TRIGGER IF EXISTS trg_bloquear_modificacion_firma_auditoria ON public."FirmaReporteAuditoria";
    CREATE TRIGGER trg_bloquear_modificacion_firma_auditoria
    BEFORE UPDATE OR DELETE ON public."FirmaReporteAuditoria"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();

    DROP TRIGGER IF EXISTS trg_bloquear_truncate_firma_auditoria ON public."FirmaReporteAuditoria";
    CREATE TRIGGER trg_bloquear_truncate_firma_auditoria
    BEFORE TRUNCATE ON public."FirmaReporteAuditoria"
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();

    -- Triggers en ReporteFirmableVersion
    DROP TRIGGER IF EXISTS trg_bloquear_modificacion_reporte_version ON public."ReporteFirmableVersion";
    CREATE TRIGGER trg_bloquear_modificacion_reporte_version
    BEFORE UPDATE OR DELETE ON public."ReporteFirmableVersion"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();

    DROP TRIGGER IF EXISTS trg_bloquear_truncate_reporte_version ON public."ReporteFirmableVersion";
    CREATE TRIGGER trg_bloquear_truncate_reporte_version
    BEFORE TRUNCATE ON public."ReporteFirmableVersion"
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.fn_bloquear_modificacion_inmutable();
    """)

    # 9. Trigger de Verificación de Integridad de Cadena de Hashes
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_trg_validar_hash_previo_firma()
    RETURNS TRIGGER AS $$
    DECLARE
        v_ultimo_hash VARCHAR(64);
    BEGIN
        SELECT "HashRegistro" INTO v_ultimo_hash
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = NEW."IdReporteFirmable"
        ORDER BY "OrdenFirma" DESC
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

    DROP TRIGGER IF EXISTS trg_validar_hash_previo_firma ON public."FirmaReporteAuditoria";
    CREATE TRIGGER trg_validar_hash_previo_firma
    BEFORE INSERT ON public."FirmaReporteAuditoria"
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_validar_hash_previo_firma();
    """)

    # 10. Seguridad Supabase: ENABLE + FORCE RLS y REVOKE ALL de anon y authenticated
    op.execute("""
    -- Revocar ejecución de funciones del esquema public heredadas por PUBLIC
    REVOKE ALL ON FUNCTION public.fn_bloquear_modificacion_inmutable() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.fn_trg_validar_hash_previo_firma() FROM PUBLIC;

    DO $$
    DECLARE
        tbl TEXT;
        tablas TEXT[] := ARRAY[
            'FirmaUsuario',
            'ReporteFirmable',
            'ReporteFirmableVersion',
            'ReporteTipoFirmante',
            'FirmaReporteAuditoria',
            'FirmaTicket',
            'StepUpIntento'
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
    # 1. Eliminar Triggers y Funciones
    op.execute("""
    DROP TRIGGER IF EXISTS trg_validar_hash_previo_firma ON public."FirmaReporteAuditoria";
    DROP FUNCTION IF EXISTS public.fn_trg_validar_hash_previo_firma();

    DROP TRIGGER IF EXISTS trg_bloquear_modificacion_reporte_version ON public."ReporteFirmableVersion";
    DROP TRIGGER IF EXISTS trg_bloquear_truncate_reporte_version ON public."ReporteFirmableVersion";
    DROP TRIGGER IF EXISTS trg_bloquear_modificacion_firma_auditoria ON public."FirmaReporteAuditoria";
    DROP TRIGGER IF EXISTS trg_bloquear_truncate_firma_auditoria ON public."FirmaReporteAuditoria";
    DROP FUNCTION IF EXISTS public.fn_bloquear_modificacion_inmutable();
    """)

    # 2. Eliminar Tablas en orden inverso de dependencias
    op.execute("""
    DROP TABLE IF EXISTS public."StepUpIntento" CASCADE;
    DROP TABLE IF EXISTS public."FirmaTicket" CASCADE;
    DROP TABLE IF EXISTS public."ReporteFirmableVersion" CASCADE;
    DROP TABLE IF EXISTS public."FirmaReporteAuditoria" CASCADE;
    DROP TABLE IF EXISTS public."ReporteTipoFirmante" CASCADE;
    DROP TABLE IF EXISTS public."ReporteFirmable" CASCADE;
    DROP TABLE IF EXISTS public."FirmaUsuario" CASCADE;
    """)
