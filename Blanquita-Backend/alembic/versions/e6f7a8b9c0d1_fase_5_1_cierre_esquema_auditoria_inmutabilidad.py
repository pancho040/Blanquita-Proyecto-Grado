"""fase 5.1 cierre esquema auditoria inmutabilidad

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-11-22 03:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'e6f7a8b9c0d1'
down_revision = 'd5e6f7a8b9c0'
branch_labels = None
depends_on = None


def upgrade():
    # 1. FirmaReporteAuditoria: CHECK de tipo usuario / negativa
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_tipo_usuario;

        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_tipo_usuario
        CHECK (
            (("TipoEvento")::text = 'NEGATIVA' AND "IdUsuario" IS NULL) OR
            (("TipoEvento")::text = 'FIRMA' AND ("TipoFirmante")::text = 'USUARIO' AND "IdUsuario" IS NOT NULL) OR
            (("TipoEvento")::text = 'FIRMA' AND ("TipoFirmante")::text = 'EXTERNO' AND "IdUsuario" IS NULL)
        );
    """)

    # 2. FirmaReporteAuditoria: TextoConsentimiento nullable
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "TextoConsentimiento" DROP NOT NULL;

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_evidencia_condicional;
    """)

    # 3. Quitar DEFAULTS de FirmaReporteAuditoria y agregar CHECK / trigger de version hash v3
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "BaseAutorizacion" DROP DEFAULT;

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "VersionFormatoHash" DROP DEFAULT;

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "TipoEvento" DROP DEFAULT;

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_version_hash;

        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_version_hash
        CHECK ("VersionFormatoHash" IN (1, 2, 3));

        CREATE OR REPLACE FUNCTION fn_trg_exigir_version_hash_v3()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW."VersionFormatoHash" IS NULL THEN
                NEW."VersionFormatoHash" := 3;
            ELSIF NEW."VersionFormatoHash" != 3 THEN
                RAISE EXCEPTION 'Solo se permite VersionFormatoHash=3 en nuevos registros de auditoria';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_exigir_version_hash_v3 ON public."FirmaReporteAuditoria";
        CREATE TRIGGER trg_exigir_version_hash_v3
        BEFORE INSERT ON public."FirmaReporteAuditoria"
        FOR EACH ROW
        EXECUTE FUNCTION fn_trg_exigir_version_hash_v3();
    """)

    # 4. ReporteFirmable.Sha256Contenido: recalcular, NOT NULL y trigger inmutabilidad; PlantillaVersion sin default
    op.execute("""
        UPDATE public."ReporteFirmable" rf
        SET "Sha256Contenido" = (
            SELECT rv."Sha256"
            FROM public."ReporteFirmableVersion" rv
            WHERE rv."IdReporteFirmable" = rf.id AND rv."Version" = 1
        )
        WHERE rf."Sha256Contenido" IS NULL;

        ALTER TABLE public."ReporteFirmable"
        ALTER COLUMN "Sha256Contenido" SET NOT NULL;

        ALTER TABLE public."ReporteFirmable"
        ALTER COLUMN "PlantillaVersion" DROP DEFAULT;

        CREATE OR REPLACE FUNCTION fn_trg_bloquear_modificacion_sha_contenido()
        RETURNS TRIGGER AS $$
        BEGIN
            IF OLD."Sha256Contenido" IS DISTINCT FROM NEW."Sha256Contenido" THEN
                RAISE EXCEPTION 'Sha256Contenido es inmutable y no puede ser modificado';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_bloquear_modificacion_sha_contenido ON public."ReporteFirmable";
        CREATE TRIGGER trg_bloquear_modificacion_sha_contenido
        BEFORE UPDATE ON public."ReporteFirmable"
        FOR EACH ROW
        EXECUTE FUNCTION fn_trg_bloquear_modificacion_sha_contenido();
    """)

    # 5. PIN: eliminar CASCADE en FirmaPinChofer y ReporteTipoFirmante, migrar y eliminar PinFirmaUsuario
    op.execute("""
        -- FirmaPinChofer FK RESTRICT
        ALTER TABLE public."FirmaPinChofer"
        DROP CONSTRAINT IF EXISTS "FirmaPinChofer_IdUsuario_fkey";

        ALTER TABLE public."FirmaPinChofer"
        ADD CONSTRAINT "FirmaPinChofer_IdUsuario_fkey"
        FOREIGN KEY ("IdUsuario") REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT;

        -- ReporteTipoFirmante FK RESTRICT
        ALTER TABLE public."ReporteTipoFirmante"
        DROP CONSTRAINT IF EXISTS "ReporteTipoFirmante_TipoReporte_fkey";

        ALTER TABLE public."ReporteTipoFirmante"
        ADD CONSTRAINT "ReporteTipoFirmante_TipoReporte_fkey"
        FOREIGN KEY ("TipoReporte") REFERENCES public."ReporteTipo"("TipoReporte") ON DELETE RESTRICT;

        -- Migrar datos de PinFirmaUsuario si existe y eliminar tabla huérfana
        DO $$
        BEGIN
            IF EXISTS (SELECT FROM information_schema.tables WHERE table_schema='public' AND table_name='PinFirmaUsuario') THEN
                INSERT INTO public."FirmaPinChofer" ("IdUsuario", "PinHash", "IntentosFallidos", "BloqueadoHasta", "FechaActualizacion")
                SELECT p."IdUsuario", p."PinHash", p."IntentosFallidos", p."BloqueadoHasta", p."FechaCambio"
                FROM public."PinFirmaUsuario" p
                ON CONFLICT ("IdUsuario") DO NOTHING;

                DROP TABLE public."PinFirmaUsuario";
            END IF;
        END $$;
    """)

    # 6. ReporteTipo.Activo: desactivar tipos sin generador
    op.execute("""
        UPDATE public."ReporteTipo"
        SET "Activo" = FALSE
        WHERE "TipoReporte" IN ('SOLICITUD_DESPACHO', 'ARQUEO_CAJA', 'CONCILIACION_BANCARIA');
    """)


def downgrade():
    # 6. Revertir Activo
    op.execute("""
        UPDATE public."ReporteTipo"
        SET "Activo" = TRUE
        WHERE "TipoReporte" = 'SOLICITUD_DESPACHO';
    """)

    # 5. Revertir PIN y FKs
    op.execute("""
        -- Recrear PinFirmaUsuario
        CREATE TABLE IF NOT EXISTS public."PinFirmaUsuario" (
            "IdUsuario" INTEGER PRIMARY KEY REFERENCES public."Usuario"("IdUsuario") ON DELETE CASCADE,
            "PinHash" VARCHAR NOT NULL,
            "FechaCambio" TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc', now())),
            "IntentosFallidos" INTEGER NOT NULL DEFAULT 0,
            "BloqueadoHasta" TIMESTAMPTZ
        );

        INSERT INTO public."PinFirmaUsuario" ("IdUsuario", "PinHash", "FechaCambio", "IntentosFallidos", "BloqueadoHasta")
        SELECT f."IdUsuario", f."PinHash", f."FechaActualizacion", f."IntentosFallidos", f."BloqueadoHasta"
        FROM public."FirmaPinChofer" f
        ON CONFLICT ("IdUsuario") DO NOTHING;

        -- Revertir FKs a CASCADE
        ALTER TABLE public."FirmaPinChofer"
        DROP CONSTRAINT IF EXISTS "FirmaPinChofer_IdUsuario_fkey";

        ALTER TABLE public."FirmaPinChofer"
        ADD CONSTRAINT "FirmaPinChofer_IdUsuario_fkey"
        FOREIGN KEY ("IdUsuario") REFERENCES public."Usuario"("IdUsuario") ON DELETE CASCADE;

        ALTER TABLE public."ReporteTipoFirmante"
        DROP CONSTRAINT IF EXISTS "ReporteTipoFirmante_TipoReporte_fkey";

        ALTER TABLE public."ReporteTipoFirmante"
        ADD CONSTRAINT "ReporteTipoFirmante_TipoReporte_fkey"
        FOREIGN KEY ("TipoReporte") REFERENCES public."ReporteTipo"("TipoReporte") ON DELETE CASCADE;
    """)

    # 4. Revertir ReporteFirmable.Sha256Contenido y PlantillaVersion
    op.execute("""
        DROP TRIGGER IF EXISTS trg_bloquear_modificacion_sha_contenido ON public."ReporteFirmable";
        DROP FUNCTION IF EXISTS fn_trg_bloquear_modificacion_sha_contenido();

        ALTER TABLE public."ReporteFirmable"
        ALTER COLUMN "Sha256Contenido" DROP NOT NULL;

        ALTER TABLE public."ReporteFirmable"
        ALTER COLUMN "PlantillaVersion" SET DEFAULT '1.0.0';
    """)

    # 3. Revertir defaults y triggers de hash
    op.execute("""
        DROP TRIGGER IF EXISTS trg_exigir_version_hash_v3 ON public."FirmaReporteAuditoria";
        DROP FUNCTION IF EXISTS fn_trg_exigir_version_hash_v3();

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_version_hash;

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "BaseAutorizacion" SET DEFAULT 'ROL:DEFAULT';

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "VersionFormatoHash" SET DEFAULT 2;

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "TipoEvento" SET DEFAULT 'FIRMA';
    """)

    # 2. Revertir evidencia condicional
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_evidencia_condicional;

        ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "TextoConsentimiento" SET NOT NULL;
    """)

    # 1. Revertir tipo usuario
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_tipo_usuario;

        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_tipo_usuario
        CHECK (
            (("TipoFirmante")::text = 'USUARIO' AND "IdUsuario" IS NOT NULL) OR
            (("TipoFirmante")::text = 'EXTERNO' AND "IdUsuario" IS NULL)
        );
    """)
