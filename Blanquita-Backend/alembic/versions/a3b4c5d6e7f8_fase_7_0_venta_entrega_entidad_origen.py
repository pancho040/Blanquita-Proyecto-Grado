"""fase 7.0 venta entrega entidad origen y slots

Revision ID: a3b4c5d6e7f8
Revises: f7a8b9c0d1e2
Create Date: 2026-11-22 21:00:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a3b4c5d6e7f8'
down_revision = 'f7a8b9c0d1e2'
branch_labels = None
depends_on = None


def upgrade():
    # 1. Agregar columnas TipoEntidadOrigen e IdEntidadOrigen a ReporteFirmable
    # con UNIQUE parcial para que una NotaVenta tenga un solo documento no ANULADO
    op.execute("""
        ALTER TABLE public."ReporteFirmable"
        ADD COLUMN IF NOT EXISTS "TipoEntidadOrigen" character varying(50) NULL,
        ADD COLUMN IF NOT EXISTS "IdEntidadOrigen" bigint NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS uq_reporte_firmable_entidad_origen_activa
        ON public."ReporteFirmable" ("TipoEntidadOrigen", "IdEntidadOrigen")
        WHERE "TipoEntidadOrigen" IS NOT NULL AND "Estado" != 'ANULADO';
    """)

    # 2. Configurar ReporteTipo para VENTA_ENTREGA con LayoutTipo PIE_CORTO y Activo = TRUE
    op.execute("""
        INSERT INTO public."ReporteTipo" ("TipoReporte", "Modulo", "Descripcion", "LayoutTipo", "Activo")
        VALUES (
            'VENTA_ENTREGA',
            'Logistica',
            'Nota de entrega de mercadería y recibo de venta en ruta con firma digital',
            'PIE_CORTO',
            TRUE
        )
        ON CONFLICT ("TipoReporte") DO UPDATE SET
            "Modulo" = EXCLUDED."Modulo",
            "Descripcion" = EXCLUDED."Descripcion",
            "LayoutTipo" = 'PIE_CORTO',
            "Activo" = TRUE;
    """)

    # 3. Configurar slots de firma para VENTA_ENTREGA (G1: CHOFER y CLIENTE, G2: CONTABILIDAD)
    op.execute("""
        DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" = 'VENTA_ENTREGA';

        INSERT INTO public."ReporteTipoFirmante" (
            "TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion",
            "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden"
        ) VALUES
            -- G1: Chofer (Autenticación PIN)
            ('VENTA_ENTREGA', 'CHOFER', 'Chofer Repartidor', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], FALSE, TRUE, 1),
            -- G1: Cliente externo (Captura táctil / negativa en dispositivo del chofer)
            ('VENTA_ENTREGA', 'CLIENTE', 'Receptor Mercadería', 'EXTERNO', 'CAPTURA_EXTERNA', 1, '{}', FALSE, TRUE, 2),
            -- G2: Contador Liquidador (Autenticación AAL2 posterior a entrega)
            ('VENTA_ENTREGA', 'CONTABILIDAD', 'Contabilidad Liquidador', 'USUARIO', 'AAL2', 2, ARRAY[4], FALSE, TRUE, 3);
    """)

    # 4. Asegurar revocación estricta de ejecución de rutinas para anon, authenticated y public
    op.execute("""
        DO $revoke$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC;
            END IF;
        END $revoke$;
    """)


def downgrade():
    op.execute("""
        DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" = 'VENTA_ENTREGA';

        UPDATE public."ReporteTipo"
        SET "Activo" = FALSE
        WHERE "TipoReporte" = 'VENTA_ENTREGA';

        DROP INDEX IF EXISTS uq_reporte_firmable_entidad_origen_activa;
        DROP INDEX IF EXISTS ix_reporte_firmable_entidad_origen;

        ALTER TABLE public."ReporteFirmable"
        DROP COLUMN IF EXISTS "TipoEntidadOrigen",
        DROP COLUMN IF EXISTS "IdEntidadOrigen";
    """)
