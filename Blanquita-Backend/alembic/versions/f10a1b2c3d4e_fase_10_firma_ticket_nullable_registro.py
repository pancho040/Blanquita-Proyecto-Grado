"""Fase 10: Hacer IdReporteFirmable y Sha256Esperado nullable en FirmaTicket para tickets de usuario (REGISTRO_FIRMA)

Revision ID: f10a1b2c3d4e
Revises: b0c1d2e3f4a5
Create Date: 2026-11-24 22:15:00.000000
"""
from alembic import op


# revision identifiers, used by Alembic.
revision = 'f10a1b2c3d4e'
down_revision = 'b0c1d2e3f4a5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE public."FirmaTicket"
            ALTER COLUMN "IdReporteFirmable" DROP NOT NULL,
            ALTER COLUMN "Sha256Esperado" DROP NOT NULL;

        ALTER TABLE public."FirmaTicket"
            ADD CONSTRAINT "chk_firma_ticket_reporte_requerido"
            CHECK (
                ("TipoTicket"::text = 'USUARIO'::text)
                OR ("IdReporteFirmable" IS NOT NULL AND "Sha256Esperado" IS NOT NULL)
            );
    """)


def downgrade() -> None:
    op.execute("""
        ALTER TABLE public."FirmaTicket"
            DROP CONSTRAINT IF EXISTS "chk_firma_ticket_reporte_requerido";

        DELETE FROM public."FirmaTicket"
        WHERE "IdReporteFirmable" IS NULL OR "Sha256Esperado" IS NULL;

        ALTER TABLE public."FirmaTicket"
            ALTER COLUMN "IdReporteFirmable" SET NOT NULL,
            ALTER COLUMN "Sha256Esperado" SET NOT NULL;
    """)
