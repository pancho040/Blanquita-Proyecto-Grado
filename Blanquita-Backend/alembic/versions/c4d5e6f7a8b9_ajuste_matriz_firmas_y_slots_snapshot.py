"""ajuste_matriz_firmas_y_slots_snapshot

Revision ID: c4d5e6f7a8b9
Revises: b3c4d5e6f7a8
Create Date: 2026-11-21 23:45:00.000000

Ajuste de Matriz de Firmas (Fase 4 A):
- No existe rol RRHH: PLANILLA y REPORTE_RRHH se asignan a G1 CONTADOR (rol 4) y G2 GERENTE (rol 3).
- CIERRE_RUTA: G1 CHOFER (6, REAUTH_PIN), G2 SUPERVISOR_LOGISTICA ([5, 3], AAL2), G3 CONTADOR (4, AAL2).
- Eliminación de slot ADMIN_RRHH y neutralización de RequiereAdmin.
- Adición de columna SlotsSnapshot en ReporteFirmable (C3) para congelar la matriz al momento de generación.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c4d5e6f7a8b9'
down_revision: Union[str, None] = 'b3c4d5e6f7a8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Columna SlotsSnapshot en ReporteFirmable
    op.execute("""
    ALTER TABLE public."ReporteFirmable"
        ADD COLUMN IF NOT EXISTS "SlotsSnapshot" JSONB NOT NULL DEFAULT '[]'::jsonb;
    """)

    # 2. Tipos de reporte en ReporteTipo
    op.execute("""
    INSERT INTO public."ReporteTipo" ("TipoReporte", "Modulo", "Descripcion", "LayoutTipo")
    VALUES
        ('PLANILLA', 'RRHH', 'Planilla mensual de sueldos y aportes de ley', 'HOJA_FIRMAS'),
        ('REPORTE_RRHH', 'RRHH', 'Reportes y métricas de personal y asistencia', 'HOJA_FIRMAS'),
        ('CIERRE_RUTA', 'Logistica', 'Acta de rendición, arqueo y cierre de ruta de distribución', 'HOJA_FIRMAS')
    ON CONFLICT ("TipoReporte") DO UPDATE SET
        "Modulo" = EXCLUDED."Modulo",
        "Descripcion" = EXCLUDED."Descripcion",
        "LayoutTipo" = EXCLUDED."LayoutTipo";
    """)

    # 3. Limpieza de slots obsoletos y actualización de firmantes
    op.execute("""
    DELETE FROM public."ReporteTipoFirmante" WHERE "ClaveSlot" = 'ADMIN_RRHH';
    DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" IN ('PLANILLA', 'REPORTE_RRHH', 'CIERRE_RUTA', 'FLUJO_CAJA');

    INSERT INTO public."ReporteTipoFirmante" (
        "TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion",
        "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden"
    ) VALUES
        -- FLUJO_CAJA
        ('FLUJO_CAJA', 'CONTABILIDAD', 'Contador Responsable', 'USUARIO', 'AAL2', 1, ARRAY[4], FALSE, TRUE, 1),
        ('FLUJO_CAJA', 'GERENCIA_GENERAL', 'Gerente General', 'USUARIO', 'AAL2', 2, ARRAY[3], FALSE, TRUE, 2),

        -- PLANILLA
        ('PLANILLA', 'CONTABILIDAD', 'Contador Elabora', 'USUARIO', 'AAL2', 1, ARRAY[4], FALSE, TRUE, 1),
        ('PLANILLA', 'GERENCIA_GENERAL', 'Gerente Aprueba', 'USUARIO', 'AAL2', 2, ARRAY[3], FALSE, TRUE, 2),

        -- REPORTE_RRHH
        ('REPORTE_RRHH', 'CONTABILIDAD', 'Contador Elabora', 'USUARIO', 'AAL2', 1, ARRAY[4], FALSE, TRUE, 1),
        ('REPORTE_RRHH', 'GERENCIA_GENERAL', 'Gerente Aprueba', 'USUARIO', 'AAL2', 2, ARRAY[3], FALSE, TRUE, 2),

        -- CIERRE_RUTA
        ('CIERRE_RUTA', 'CHOFER', 'Chofer Repartidor', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], FALSE, TRUE, 1),
        ('CIERRE_RUTA', 'SUPERVISOR_LOGISTICA', 'Supervisor de Logística', 'USUARIO', 'AAL2', 2, ARRAY[5, 3], FALSE, TRUE, 2),
        ('CIERRE_RUTA', 'CONTABILIDAD', 'Contador Liquidador', 'USUARIO', 'AAL2', 3, ARRAY[4], FALSE, TRUE, 3);
    """)


def downgrade() -> None:
    # 1. Eliminar firmantes de tipos agregados
    op.execute("""
    DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" IN ('PLANILLA', 'REPORTE_RRHH', 'CIERRE_RUTA');
    DELETE FROM public."ReporteTipo" WHERE "TipoReporte" IN ('PLANILLA', 'REPORTE_RRHH', 'CIERRE_RUTA');

    -- Revertir FLUJO_CAJA a estado de b3c4d5e6f7a8
    UPDATE public."ReporteTipoFirmante"
    SET "IdRolesPermitidos" = ARRAY[2]
    WHERE "TipoReporte" = 'FLUJO_CAJA' AND "ClaveSlot" = 'CONTABILIDAD';

    UPDATE public."ReporteTipoFirmante"
    SET "IdRolesPermitidos" = ARRAY[1], "RequiereAdmin" = TRUE
    WHERE "TipoReporte" = 'FLUJO_CAJA' AND "ClaveSlot" = 'GERENCIA_GENERAL';
    """)

    # 2. Eliminar columna SlotsSnapshot
    op.execute("""
    ALTER TABLE public."ReporteFirmable"
        DROP COLUMN IF EXISTS "SlotsSnapshot";
    """)
