"""fase 8.1 contrato esquema estricto de firma digital

Revision ID: f8a9b0c1d2e3
Revises: e7f8a9b0c1d2
Create Date: 2026-11-23 02:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'f8a9b0c1d2e3'
down_revision = 'e7f8a9b0c1d2'
branch_labels = None
depends_on = None


def upgrade():
    # -------------------------------------------------------------------------
    # 1. FirmaReporteAuditoria: CHECK de biyección TipoFirmante=EXTERNO <=> CAPTURA_EXTERNA
    # -------------------------------------------------------------------------
    op.execute("""
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_externo_captura CHECK (
            ("TipoFirmante" = 'EXTERNO') = ("NivelAutenticacion" = 'CAPTURA_EXTERNA')
        );
    """)

    # -------------------------------------------------------------------------
    # 2. FirmaTicket: Depurar STEP_UP a USUARIO y CHECK de coherencia estricto
    # -------------------------------------------------------------------------
    op.execute("""
        -- Normalizar tickets históricos o en vuelo
        UPDATE public."FirmaTicket"
        SET "TipoTicket" = 'USUARIO'
        WHERE "TipoTicket" = 'STEP_UP';

        -- Eliminar constraint anterior si existe
        ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS chk_firma_ticket_coherencia;

        ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS "FirmaTicket_TipoTicket_check";

        -- Restringir TipoTicket exclusivamente a USUARIO o EXTERNO
        ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT "FirmaTicket_TipoTicket_check" CHECK (
            "TipoTicket" IN ('USUARIO', 'EXTERNO')
        );

        -- CHECK de coherencia estricta de emisor y dispositivo
        ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT chk_firma_ticket_coherencia CHECK (
            (
                "TipoTicket" = 'EXTERNO'
                AND "IdUsuarioEmisor" IS NOT NULL
                AND "IdDispositivo" IS NOT NULL
                AND "IdUsuario" IS NULL
            )
            OR
            (
                "TipoTicket" = 'USUARIO'
                AND "IdUsuario" IS NOT NULL
                AND "IdUsuarioEmisor" IS NULL
            )
        );
    """)

    # -------------------------------------------------------------------------
    # 3. PermisoFirmaUsuario: Motivo >= 10 caracteres e inmutabilidad reforzada
    # -------------------------------------------------------------------------
    op.execute("""
        ALTER TABLE public."PermisoFirmaUsuario"
        ADD CONSTRAINT chk_permiso_motivo_min_length CHECK (
            length(trim("Motivo")) >= 10
        );

        CREATE OR REPLACE FUNCTION fn_permiso_firma_usuario_inmutabilidad()
        RETURNS TRIGGER AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'Prohibido eliminar registros de PermisoFirmaUsuario (auditoría obligatoria). Debe revocar el permiso.';
            ELSIF TG_OP = 'UPDATE' THEN
                IF OLD."RevocadoPor" IS NOT NULL THEN
                    RAISE EXCEPTION 'Un permiso ya revocado no puede ser modificado.';
                END IF;
                IF NEW."IdUsuario" <> OLD."IdUsuario" OR
                   NEW."TipoReporte" <> OLD."TipoReporte" OR
                   NEW."Accion" <> OLD."Accion" OR
                   NEW."Efecto" <> OLD."Efecto" OR
                   NEW."ClaveSlot" IS DISTINCT FROM OLD."ClaveSlot" OR
                   NEW."OtorgadoPor" <> OLD."OtorgadoPor" OR
                   NEW."FechaOtorgado" <> OLD."FechaOtorgado" OR
                   NEW."Motivo" <> OLD."Motivo" THEN
                    RAISE EXCEPTION 'En PermisoFirmaUsuario solo se permite revocar (actualizar RevocadoPor y FechaRevocado). Las demás columnas son inmutables.';
                END IF;
                IF NEW."RevocadoPor" IS NULL OR NEW."FechaRevocado" IS NULL THEN
                    RAISE EXCEPTION 'La única actualización válida es establecer RevocadoPor y FechaRevocado.';
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """)


def downgrade():
    # -------------------------------------------------------------------------
    # Reversión limpia y funcional de Fase 8.1
    # -------------------------------------------------------------------------
    op.execute("""
        -- Revertir PermisoFirmaUsuario
        ALTER TABLE public."PermisoFirmaUsuario"
        DROP CONSTRAINT IF EXISTS chk_permiso_motivo_min_length;

        CREATE OR REPLACE FUNCTION fn_permiso_firma_usuario_inmutabilidad()
        RETURNS TRIGGER AS $$
        BEGIN
            IF TG_OP = 'DELETE' THEN
                RAISE EXCEPTION 'Prohibido eliminar registros de PermisoFirmaUsuario (auditoría obligatoria). Debe revocar el permiso.';
            ELSIF TG_OP = 'UPDATE' THEN
                IF OLD."RevocadoPor" IS NOT NULL THEN
                    RAISE EXCEPTION 'Un permiso ya revocado no puede ser modificado.';
                END IF;
                IF NEW."IdUsuario" <> OLD."IdUsuario" OR
                   NEW."TipoReporte" <> OLD."TipoReporte" OR
                   NEW."Accion" <> OLD."Accion" OR
                   NEW."ClaveSlot" IS DISTINCT FROM OLD."ClaveSlot" OR
                   NEW."OtorgadoPor" <> OLD."OtorgadoPor" OR
                   NEW."FechaOtorgado" <> OLD."FechaOtorgado" THEN
                    RAISE EXCEPTION 'En PermisoFirmaUsuario solo se permite revocar (actualizar RevocadoPor y FechaRevocado).';
                END IF;
                IF NEW."RevocadoPor" IS NULL OR NEW."FechaRevocado" IS NULL THEN
                    RAISE EXCEPTION 'La única actualización válida es establecer RevocadoPor y FechaRevocado.';
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        -- Revertir FirmaTicket
        ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS chk_firma_ticket_coherencia;

        ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS "FirmaTicket_TipoTicket_check";

        ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT "FirmaTicket_TipoTicket_check" CHECK (
            ("TipoTicket")::text = ANY (ARRAY['USUARIO'::character varying, 'EXTERNO'::character varying]::text[])
        );

        ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT chk_firma_ticket_coherencia CHECK (
            (
                ("TipoTicket")::text = 'EXTERNO'::text
                AND "IdUsuarioEmisor" IS NOT NULL
                AND "IdDispositivo" IS NOT NULL
            )
            OR
            (
                ("TipoTicket")::text = ANY (ARRAY['USUARIO'::character varying, 'STEP_UP'::character varying]::text[])
                AND "IdUsuario" IS NOT NULL
            )
        );

        -- Revertir FirmaReporteAuditoria
        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_externo_captura;
    """)
