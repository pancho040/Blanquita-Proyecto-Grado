"""fase 9.1 matriz firmantes, permiso explicito e indice entidad origen

Revision ID: b0c1d2e3f4a5
Revises: a9b0c1d2e3f4
Create Date: 2026-11-23 09:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'b0c1d2e3f4a5'
down_revision = 'a9b0c1d2e3f4'
branch_labels = None
depends_on = None


def upgrade():
    # -------------------------------------------------------------------------
    # 1. Agregar columna RequierePermisoExplicito en ReporteTipoFirmante
    #    (boolean, NOT NULL, sin default permanente)
    # -------------------------------------------------------------------------
    op.execute("""
        ALTER TABLE public."ReporteTipoFirmante"
        ADD COLUMN "RequierePermisoExplicito" BOOLEAN NOT NULL DEFAULT false;

        ALTER TABLE public."ReporteTipoFirmante"
        ALTER COLUMN "RequierePermisoExplicito" DROP DEFAULT;
    """)

    # -------------------------------------------------------------------------
    # 2. Recrear índice único parcial uq_reporte_firmable_entidad_origen_activa
    #    incluyendo "TipoReporte" para permitir tipos distintos sobre misma entidad
    # -------------------------------------------------------------------------
    op.execute("""
        DROP INDEX IF EXISTS public.uq_reporte_firmable_entidad_origen_activa;

        CREATE UNIQUE INDEX uq_reporte_firmable_entidad_origen_activa
        ON public."ReporteFirmable" ("TipoEntidadOrigen", "IdEntidadOrigen", "TipoReporte")
        WHERE "Estado" <> 'ANULADO';
    """)

    # -------------------------------------------------------------------------
    # 3. Actualizar ReporteTipo: PLANILLA_SUELDOS e INVENTARIO_BOBINA_PAPEL a Activo=false
    # -------------------------------------------------------------------------
    op.execute("""
        UPDATE public."ReporteTipo"
        SET "Activo" = false
        WHERE "TipoReporte" IN ('PLANILLA_SUELDOS', 'INVENTARIO_BOBINA_PAPEL');
    """)

    # -------------------------------------------------------------------------
    # 4. Ajuste de slots en ReporteTipoFirmante según especificación B1
    # -------------------------------------------------------------------------
    op.execute("""
        -- A. Comprobar dependencias antes de cualquier DELETE para proteger integridad
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM public."FirmaReporteAuditoria"
                WHERE "ClaveSlot" IN ('RESPONSABLE_CAJA', 'OPERADOR_RRHH')
            ) THEN
                RAISE EXCEPTION 'No se pueden eliminar slots con firmas registradas en FirmaReporteAuditoria';
            END IF;

            IF EXISTS (
                SELECT 1 FROM public."FirmaReporteAuditoria" fa
                JOIN public."ReporteFirmable" rf ON fa."IdReporteFirmable" = rf.id
                WHERE rf."TipoReporte" = 'SALIDA_CARGA' AND fa."ClaveSlot" = 'SUPERVISOR_DESPACHO'
            ) THEN
                RAISE EXCEPTION 'No se puede eliminar SUPERVISOR_DESPACHO de SALIDA_CARGA con firmas registradas';
            END IF;
        END $$;

        -- Eliminar slots obsoletos sin firmas asociadas
        DELETE FROM public."ReporteTipoFirmante"
        WHERE "ClaveSlot" IN ('RESPONSABLE_CAJA', 'OPERADOR_RRHH');

        -- Eliminar SUPERVISOR_DESPACHO de SALIDA_CARGA (reemplazado por ENCARGADA_PRODUCCION)
        DELETE FROM public."ReporteTipoFirmante"
        WHERE "TipoReporte" = 'SALIDA_CARGA' AND "ClaveSlot" = 'SUPERVISOR_DESPACHO';

        -- C. SALIDA_CARGA: G1 ENCARGADA_PRODUCCION ([2], AAL2) + G1 CHOFER ([6], REAUTH_PIN)
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('SALIDA_CARGA', 'ENCARGADA_PRODUCCION', 'Encargada de Producción', 'USUARIO', 'AAL2', 1, ARRAY[2], false, true, 1, false),
            ('SALIDA_CARGA', 'CHOFER', 'Chofer Receptor de Carga', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 2, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = false;

        -- D. SOLICITUD_DESPACHO: G1 SUPERVISOR_DESPACHO ([5,3], AAL2, RequierePermisoExplicito=true) + G2 CONTABILIDAD ([4], AAL2)
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('SOLICITUD_DESPACHO', 'SUPERVISOR_DESPACHO', 'Supervisor de Despacho', 'USUARIO', 'AAL2', 1, ARRAY[5, 3], false, true, 1, true),
            ('SOLICITUD_DESPACHO', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 2, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = EXCLUDED."RequierePermisoExplicito";

        -- E. CIERRE_RUTA: G1 CHOFER ([6], REAUTH_PIN) + G2 SUPERVISOR_LOGISTICA ([5,3], AAL2, RequierePermisoExplicito=true) + G3 CONTABILIDAD ([4], AAL2)
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('CIERRE_RUTA', 'CHOFER', 'Chofer de Ruta', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 1, false),
            ('CIERRE_RUTA', 'SUPERVISOR_LOGISTICA', 'Supervisor de Logística', 'USUARIO', 'AAL2', 2, ARRAY[5, 3], false, true, 2, true),
            ('CIERRE_RUTA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 3, ARRAY[4], false, true, 3, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = EXCLUDED."RequierePermisoExplicito";

        -- F. VENTA_ENTREGA y COBRO: G1 CHOFER (REAUTH_PIN, [6]) + G1 CLIENTE (EXTERNO) + G2 CONTABILIDAD (AAL2, [4])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('VENTA_ENTREGA', 'CHOFER', 'Chofer de Reparto', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 1, false),
            ('VENTA_ENTREGA', 'CLIENTE', 'Cliente Receptor', 'EXTERNO', 'CAPTURA_EXTERNA', 1, ARRAY[]::integer[], false, true, 2, false),
            ('VENTA_ENTREGA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 3, false),
            ('COBRO', 'CHOFER', 'Chofer Recaudador', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 1, false),
            ('COBRO', 'CLIENTE', 'Cliente Pagador', 'EXTERNO', 'CAPTURA_EXTERNA', 1, ARRAY[]::integer[], false, true, 2, false),
            ('COBRO', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 3, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = false;

        -- G. ARQUEO_CAJA y CAJA_CHICA: G1 CONTABILIDAD ([4], AAL2) + G2 GERENCIA_GENERAL ([3], AAL2)
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('ARQUEO_CAJA', 'CONTABILIDAD', 'Contabilidad General', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('ARQUEO_CAJA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('CAJA_CHICA', 'CONTABILIDAD', 'Contabilidad General', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('CAJA_CHICA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = false;

        -- H. PAGO_TESORERIA, FLUJO_CAJA, CxC, CxP, CONCILIACION_BANCARIA, PLANILLA, REPORTE_RRHH:
        --    G1 CONTABILIDAD ([4], AAL2) + G2 GERENCIA_GENERAL ([3], AAL2)
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden", "RequierePermisoExplicito")
        VALUES
            ('PAGO_TESORERIA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('PAGO_TESORERIA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('FLUJO_CAJA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('FLUJO_CAJA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('CxC', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('CxC', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('CxP', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('CxP', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('CONCILIACION_BANCARIA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('CONCILIACION_BANCARIA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('PLANILLA', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('PLANILLA', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false),
            ('REPORTE_RRHH', 'CONTABILIDAD', 'Contabilidad', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1, false),
            ('REPORTE_RRHH', 'GERENCIA_GENERAL', 'Gerencia General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2, false)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "RequiereAdmin" = EXCLUDED."RequiereAdmin",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden",
            "RequierePermisoExplicito" = false;

        -- I. Asegurar que GERENCIA_GENERAL en cualquier tipo tenga estrictamente roles = [3]
        UPDATE public."ReporteTipoFirmante"
        SET "IdRolesPermitidos" = ARRAY[3]
        WHERE "ClaveSlot" = 'GERENCIA_GENERAL';

        -- J. Asegurar que RequierePermisoExplicito esté configurado exactamente
        UPDATE public."ReporteTipoFirmante"
        SET "RequierePermisoExplicito" = (
            "ClaveSlot" IN ('SUPERVISOR_DESPACHO', 'SUPERVISOR_LOGISTICA')
        );
    """)


def downgrade():
    # -------------------------------------------------------------------------
    # Downgrade: Revertir cambios de la matriz y eliminar columna
    # -------------------------------------------------------------------------
    op.execute("""
        -- 1. Restaurar tipos activos
        UPDATE public."ReporteTipo"
        SET "Activo" = true
        WHERE "TipoReporte" IN ('PLANILLA_SUELDOS', 'INVENTARIO_BOBINA_PAPEL');

        -- 2. Restaurar índice original
        DROP INDEX IF EXISTS public.uq_reporte_firmable_entidad_origen_activa;

        CREATE UNIQUE INDEX uq_reporte_firmable_entidad_origen_activa
        ON public."ReporteFirmable" ("TipoEntidadOrigen", "IdEntidadOrigen")
        WHERE "Estado" <> 'ANULADO';

        -- 3. Eliminar columna RequierePermisoExplicito
        ALTER TABLE public."ReporteTipoFirmante"
        DROP COLUMN IF EXISTS "RequierePermisoExplicito";
    """)
