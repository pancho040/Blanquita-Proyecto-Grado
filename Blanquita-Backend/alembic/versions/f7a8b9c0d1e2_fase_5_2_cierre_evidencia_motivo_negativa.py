"""fase 5.2 cierre evidencia motivo negativa y hash v3

Revision ID: f7a8b9c0d1e2
Revises: e6f7a8b9c0d1
Create Date: 2026-11-22 20:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'f7a8b9c0d1e2'
down_revision = 'e6f7a8b9c0d1'
branch_labels = None
depends_on = None


def upgrade():
    # 1. Agregar columna MotivoNegativa si no existe
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD COLUMN IF NOT EXISTS "MotivoNegativa" text NULL;
    """)

    # 2. Agregar CHECK de evidencia (NOT VALID, luego VALIDATE)
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_evidencia;

        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_evidencia
        CHECK (
            (
                ("TipoEvento")::text = 'FIRMA' AND
                "HuellaCertificado" IS NOT NULL AND
                "Ip" IS NOT NULL AND
                "UserAgent" IS NOT NULL AND
                "TextoConsentimiento" IS NOT NULL AND
                "VersionConsentimiento" IS NOT NULL AND
                (
                    (("TipoFirmante")::text = 'USUARIO' AND "IdFirmaUsuario" IS NOT NULL) OR
                    (("TipoFirmante")::text = 'EXTERNO' AND "IdFirmaUsuario" IS NULL)
                )
            )
            OR
            (
                ("TipoEvento")::text = 'NEGATIVA' AND
                "HuellaCertificado" IS NOT NULL AND
                "Ip" IS NOT NULL AND
                "MotivoNegativa" IS NOT NULL
            )
        ) NOT VALID;

        ALTER TABLE public."FirmaReporteAuditoria"
        VALIDATE CONSTRAINT chk_firma_auditoria_evidencia;
    """)

    # 3. Reemplazar función fn_trg_exigir_version_hash_v3 con validación estricta
    op.execute("""
        CREATE OR REPLACE FUNCTION fn_trg_exigir_version_hash_v3()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW."VersionFormatoHash" IS NULL OR NEW."VersionFormatoHash" != 3 THEN
                RAISE EXCEPTION 'Se exige explícitamente VersionFormatoHash=3 en registros de auditoría de firma. Valor recibido: %', NEW."VersionFormatoHash";
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """)

    # 4. Recalcular ReporteFirmable.Sha256Contenido desde ReporteFirmableVersion (Version=1)
    #    desactivando temporalmente el trigger de inmutabilidad
    op.execute("""
        ALTER TABLE public."ReporteFirmable" DISABLE TRIGGER trg_bloquear_modificacion_sha_contenido;

        UPDATE public."ReporteFirmable" rf
        SET "Sha256Contenido" = rfv."Sha256"
        FROM public."ReporteFirmableVersion" rfv
        WHERE rfv."IdReporteFirmable" = rf.id AND rfv."Version" = 1;

        ALTER TABLE public."ReporteFirmable" ENABLE TRIGGER trg_bloquear_modificacion_sha_contenido;
    """)


def downgrade():
    # Downgrade honesto: Si existen eventos de NEGATIVA en BD, abortar con error explícito
    op.execute("""
        DO $$
        DECLARE
            v_count integer;
        BEGIN
            SELECT count(*) INTO v_count
            FROM public."FirmaReporteAuditoria"
            WHERE "TipoEvento" = 'NEGATIVA';

            IF v_count > 0 THEN
                RAISE EXCEPTION 'No es posible realizar downgrade de la migración 5.2: existen % registro(s) con TipoEvento = NEGATIVA que perderían evidencia crítica', v_count;
            END IF;
        END $$;

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_evidencia;

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP COLUMN IF EXISTS "MotivoNegativa";

        CREATE OR REPLACE FUNCTION fn_trg_exigir_version_hash_v3()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NEW."VersionFormatoHash" IS NULL THEN
                NEW."VersionFormatoHash" := 3;
            END IF;
            IF NEW."VersionFormatoHash" != 3 THEN
                RAISE EXCEPTION 'Solo se permite VersionFormatoHash=3 para nuevos registros de auditoría de firma. Recibido: %', NEW."VersionFormatoHash";
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """)
