"""fase 9.0 habilitar todos los tipos de documento firmable

Revision ID: a9b0c1d2e3f4
Revises: f8a9b0c1d2e3
Create Date: 2026-11-23 04:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'a9b0c1d2e3f4'
down_revision = 'f8a9b0c1d2e3'
branch_labels = None
depends_on = None


def upgrade():
    # -------------------------------------------------------------------------
    # 0. Robustecer función de auditoría fn_audit_matriz_firmas usando to_jsonb
    #    para evitar errores de columna "id" inexistente en ReporteTipo
    # -------------------------------------------------------------------------
    op.execute("""
        CREATE OR REPLACE FUNCTION fn_audit_matriz_firmas()
        RETURNS TRIGGER AS $$
        DECLARE
            v_uid INTEGER := NULL;
            v_accion TEXT;
            v_tabla TEXT := TG_TABLE_NAME;
            v_id_reg TEXT;
            v_datos_ant JSONB := NULL;
            v_datos_nuev JSONB := NULL;
            v_detalle TEXT;
        BEGIN
            BEGIN
                v_uid := NULLIF(current_setting('app.current_user_id', true), '')::INTEGER;
            EXCEPTION WHEN OTHERS THEN
                v_uid := NULL;
            END;

            IF TG_OP = 'INSERT' THEN
                v_accion := 'CREAR_CONFIG_MATRIZ';
                v_datos_nuev := to_jsonb(NEW);
                v_id_reg := COALESCE(v_datos_nuev->>'id', v_datos_nuev->>'TipoReporte', 'NEW');
                v_detalle := 'Inserción de registro en matriz de firmas ' || v_tabla;
            ELSIF TG_OP = 'UPDATE' THEN
                v_accion := 'MODIFICAR_CONFIG_MATRIZ';
                v_datos_ant := to_jsonb(OLD);
                v_datos_nuev := to_jsonb(NEW);
                v_id_reg := COALESCE(v_datos_nuev->>'id', v_datos_nuev->>'TipoReporte', v_datos_ant->>'id', v_datos_ant->>'TipoReporte', 'UPDATE');
                v_detalle := 'Modificación de registro en matriz de firmas ' || v_tabla;
            ELSIF TG_OP = 'DELETE' THEN
                v_accion := 'ELIMINAR_CONFIG_MATRIZ';
                v_datos_ant := to_jsonb(OLD);
                v_id_reg := COALESCE(v_datos_ant->>'id', v_datos_ant->>'TipoReporte', 'DELETE');
                v_detalle := 'Eliminación de registro en matriz de firmas ' || v_tabla;
            END IF;

            BEGIN
                INSERT INTO public."AuditLog" (
                    "IdUsuario", "Accion", "Tabla", "IdRegistro", "DatosAnteriores", "DatosNuevos", "Detalle", "Fecha"
                ) VALUES (
                    v_uid, v_accion, v_tabla, v_id_reg, v_datos_ant, v_datos_nuev, v_detalle, timezone('utc', now())
                );
            EXCEPTION WHEN OTHERS THEN
                -- Resiliencia ante fallos no bloqueantes de auditoría
            END;

            IF TG_OP = 'DELETE' THEN
                RETURN OLD;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql SECURITY DEFINER;
    """)

    # -------------------------------------------------------------------------
    # 1. Registrar y activar nuevos tipos de documento en ReporteTipo
    # -------------------------------------------------------------------------
    op.execute("""
        -- Insertar nuevos tipos requeridos
        INSERT INTO public."ReporteTipo" ("TipoReporte", "Modulo", "Descripcion", "LayoutTipo", "Activo")
        VALUES 
            ('SALIDA_CARGA', 'Logistica', 'Acta de salida y despacho de carga de camión', 'HOJA_FINAL', true),
            ('COBRO', 'Logistica', 'Recibo oficial de cobranza en ruta', 'PIE_CORTO', true),
            ('CAJA_CHICA', 'Contabilidad', 'Rendición y reposición de caja chica operativa', 'HOJA_FINAL', true),
            ('PAGO_TESORERIA', 'Contabilidad', 'Comprobante de pago y egreso de tesorería', 'HOJA_FINAL', true),
            ('CxC', 'Contabilidad', 'Estado consolidado de cuentas por cobrar y cartera', 'HOJA_FINAL', true),
            ('CxP', 'Contabilidad', 'Estado consolidado de cuentas por pagar a proveedores', 'HOJA_FINAL', true)
        ON CONFLICT ("TipoReporte") DO UPDATE
        SET "Modulo" = EXCLUDED."Modulo",
            "Descripcion" = EXCLUDED."Descripcion",
            "LayoutTipo" = EXCLUDED."LayoutTipo",
            "Activo" = true;

        -- Activar tipos existentes que pasan a contar con generador
        UPDATE public."ReporteTipo"
        SET "Activo" = true
        WHERE "TipoReporte" IN ('SOLICITUD_DESPACHO', 'ARQUEO_CAJA', 'CONCILIACION_BANCARIA', 'PLANILLA', 'REPORTE_RRHH', 'CIERRE_RUTA', 'FLUJO_CAJA', 'VENTA_ENTREGA');
    """)

    # -------------------------------------------------------------------------
    # 2. Configurar slots de firma en ReporteTipoFirmante
    # -------------------------------------------------------------------------
    op.execute("""
        -- SALIDA_CARGA: G1 SUPERVISOR_DESPACHO (AAL2, [5, 3]) + G1 CHOFER (REAUTH_PIN, [6])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('SALIDA_CARGA', 'SUPERVISOR_DESPACHO', 'Supervisor de Despacho', 'USUARIO', 'AAL2', 1, ARRAY[5, 3], false, true, 1),
            ('SALIDA_CARGA', 'CHOFER', 'Chofer Receptor de Carga', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- COBRO: G1 CHOFER (REAUTH_PIN, [6]) + G1 CLIENTE (CAPTURA_EXTERNA, []) + G2 CONTABILIDAD (AAL2, [4])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('COBRO', 'CHOFER', 'Chofer Recaudador', 'USUARIO', 'REAUTH_PIN', 1, ARRAY[6], false, true, 1),
            ('COBRO', 'CLIENTE', 'Cliente Pagador', 'EXTERNO', 'CAPTURA_EXTERNA', 1, ARRAY[]::integer[], false, true, 2),
            ('COBRO', 'CONTABILIDAD', 'Contador Liquidador', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 3)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- ARQUEO_CAJA: G1 RESPONSABLE_CAJA (AAL2, [4, 5]) + G2 CONTABILIDAD (AAL2, [4])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('ARQUEO_CAJA', 'RESPONSABLE_CAJA', 'Responsable de Caja', 'USUARIO', 'AAL2', 1, ARRAY[4, 5], false, true, 1),
            ('ARQUEO_CAJA', 'CONTABILIDAD', 'Contador Verificador', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- CONCILIACION_BANCARIA: G1 CONTABILIDAD (AAL2, [4]) + G2 GERENCIA_GENERAL (AAL2, [3])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('CONCILIACION_BANCARIA', 'CONTABILIDAD', 'Contador Elabora', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1),
            ('CONCILIACION_BANCARIA', 'GERENCIA_GENERAL', 'Gerente General Aprueba', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- CAJA_CHICA: G1 RESPONSABLE_CAJA (AAL2, [4, 5]) + G2 CONTABILIDAD (AAL2, [4])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('CAJA_CHICA', 'RESPONSABLE_CAJA', 'Responsable de Caja', 'USUARIO', 'AAL2', 1, ARRAY[4, 5], false, true, 1),
            ('CAJA_CHICA', 'CONTABILIDAD', 'Contador Liquidador', 'USUARIO', 'AAL2', 2, ARRAY[4], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- PAGO_TESORERIA: G1 CONTABILIDAD (AAL2, [4]) + G2 GERENCIA_GENERAL (AAL2, [3])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('PAGO_TESORERIA', 'CONTABILIDAD', 'Contador Emisor', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1),
            ('PAGO_TESORERIA', 'GERENCIA_GENERAL', 'Gerente General Autoriza', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- CxC: G1 CONTABILIDAD (AAL2, [4]) + G2 GERENCIA_GENERAL (AAL2, [3])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('CxC', 'CONTABILIDAD', 'Contador Responsable', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1),
            ('CxC', 'GERENCIA_GENERAL', 'Gerente General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";

        -- CxP: G1 CONTABILIDAD (AAL2, [4]) + G2 GERENCIA_GENERAL (AAL2, [3])
        INSERT INTO public."ReporteTipoFirmante"
            ("TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion", "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden")
        VALUES
            ('CxP', 'CONTABILIDAD', 'Contador Responsable', 'USUARIO', 'AAL2', 1, ARRAY[4], false, true, 1),
            ('CxP', 'GERENCIA_GENERAL', 'Gerente General', 'USUARIO', 'AAL2', 2, ARRAY[3], false, true, 2)
        ON CONFLICT ("TipoReporte", "ClaveSlot") DO UPDATE
        SET "Etiqueta" = EXCLUDED."Etiqueta",
            "TipoFirmante" = EXCLUDED."TipoFirmante",
            "NivelAutenticacion" = EXCLUDED."NivelAutenticacion",
            "GrupoOrden" = EXCLUDED."GrupoOrden",
            "IdRolesPermitidos" = EXCLUDED."IdRolesPermitidos",
            "Obligatorio" = EXCLUDED."Obligatorio",
            "Orden" = EXCLUDED."Orden";
    """)


def downgrade():
    op.execute("""
        -- Eliminar slots insertados
        DELETE FROM public."ReporteTipoFirmante"
        WHERE "TipoReporte" IN ('SALIDA_CARGA', 'COBRO', 'CAJA_CHICA', 'PAGO_TESORERIA', 'ARQUEO_CAJA', 'CONCILIACION_BANCARIA', 'CxC', 'CxP');

        -- Revertir estado activo
        UPDATE public."ReporteTipo"
        SET "Activo" = false
        WHERE "TipoReporte" IN ('SOLICITUD_DESPACHO', 'ARQUEO_CAJA', 'CONCILIACION_BANCARIA');

        -- Eliminar nuevos tipos
        DELETE FROM public."ReporteTipo"
        WHERE "TipoReporte" IN ('SALIDA_CARGA', 'COBRO', 'CAJA_CHICA', 'PAGO_TESORERIA', 'CxC', 'CxP');
    """)
