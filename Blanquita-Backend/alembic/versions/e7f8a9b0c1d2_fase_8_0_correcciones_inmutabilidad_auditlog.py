"""fase 8.0 correcciones defaults coherencia inmutabilidad y auditlog append-only

Revision ID: e7f8a9b0c1d2
Revises: a3b4c5d6e7f8
Create Date: 2026-11-22 23:30:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'e7f8a9b0c1d2'
down_revision = 'a3b4c5d6e7f8'
branch_labels = None
depends_on = None


def upgrade():
    # -------------------------------------------------------------------------
    # A1. Defaults peligrosos y coherencia de evidencia
    # -------------------------------------------------------------------------
    op.execute("""
        -- Eliminar DEFAULTs peligrosos
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "MetodoAuth" DROP DEFAULT;
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "Aal" DROP DEFAULT;
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "NivelAutenticacion" DROP DEFAULT;
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "TipoFirmante" DROP DEFAULT;

        ALTER TABLE public."ReporteFirmable" ALTER COLUMN "IdSucursal" DROP DEFAULT;

        ALTER TABLE public."FirmaTicket" ALTER COLUMN "TipoTicket" DROP DEFAULT;
        ALTER TABLE public."FirmaTicket" ALTER COLUMN "ClaveSlot" SET NOT NULL;

        -- Eliminar índice duplicado de TokenHash en FirmaTicket (manteniendo el UNIQUE)
        DROP INDEX IF EXISTS public.ix_firma_ticket_token_hash;

        -- CHECK de coherencia de autenticación en FirmaReporteAuditoria
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_firma_auditoria_coherencia_auth CHECK (
            ("TipoEvento" = 'NEGATIVA')
            OR
            (
                ("NivelAutenticacion" = 'AAL2' AND "Aal" = 'aal2' AND "MetodoAuth" ILIKE '%totp%')
                OR
                ("NivelAutenticacion" = 'REAUTH_PIN' AND "Aal" <> 'aal2' AND "MetodoAuth" ILIKE '%pin%')
                OR
                ("NivelAutenticacion" = 'CAPTURA_EXTERNA' AND ("MetodoAuth" ILIKE '%captura_externa%' OR "MetodoAuth" = 'TICKET_EXTERNO'))
            )
        );

        -- CHECK en ReporteTipoFirmante: TipoFirmante='EXTERNO' <=> NivelAutenticacion='CAPTURA_EXTERNA'
        ALTER TABLE public."ReporteTipoFirmante"
        ADD CONSTRAINT chk_reporte_tipo_firmante_externo_captura CHECK (
            ("TipoFirmante" = 'EXTERNO') = ("NivelAutenticacion" = 'CAPTURA_EXTERNA')
        );

        -- CHECK en FirmaTicket: coherencia de campos según TipoTicket
        ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT chk_firma_ticket_coherencia CHECK (
            ("TipoTicket" = 'EXTERNO' AND "IdUsuarioEmisor" IS NOT NULL AND "IdDispositivo" IS NOT NULL) OR
            ("TipoTicket" IN ('USUARIO', 'STEP_UP') AND "IdUsuario" IS NOT NULL)
        );
    """)

    # -------------------------------------------------------------------------
    # A2. Evidencia obligatoria y validación SHA-256
    # -------------------------------------------------------------------------
    op.execute("""
        -- FIRMA EXTERNO => IdUsuarioOperador, IdDispositivo y Sha256Imagen NOT NULL
        -- NEGATIVA => IdUsuarioOperador e IdDispositivo NOT NULL
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_evidencia_externo_negativa CHECK (
            ("TipoEvento" = 'FIRMA' AND "TipoFirmante" = 'EXTERNO' AND "IdUsuarioOperador" IS NOT NULL AND "IdDispositivo" IS NOT NULL AND "Sha256Imagen" IS NOT NULL)
            OR
            ("TipoEvento" = 'NEGATIVA' AND "IdUsuarioOperador" IS NOT NULL AND "IdDispositivo" IS NOT NULL)
            OR
            ("TipoEvento" = 'FIRMA' AND "TipoFirmante" = 'USUARIO')
        );

        -- Sha256Contenido NOT NULL en registros v3
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_sha256_contenido_v3 CHECK (
            ("VersionFormatoHash" < 3) OR ("Sha256Contenido" IS NOT NULL)
        );

        -- CHECK de formato SHA-256 (64 hex lowercase) en FirmaReporteAuditoria
        ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT chk_formato_sha256_auditoria CHECK (
            ("Sha256Antes" ~ '^[0-9a-f]{64}$')
            AND ("Sha256Despues" ~ '^[0-9a-f]{64}$')
            AND ("Sha256Contenido" IS NULL OR "Sha256Contenido" ~ '^[0-9a-f]{64}$')
            AND ("Sha256Imagen" IS NULL OR "Sha256Imagen" ~ '^[0-9a-f]{64}$')
        );

        -- CHECK de formato SHA-256 en ReporteFirmable
        ALTER TABLE public."ReporteFirmable"
        ADD CONSTRAINT chk_formato_sha256_reporte_firmable CHECK (
            ("Sha256Actual" ~ '^[0-9a-f]{64}$')
            AND ("Sha256Contenido" IS NULL OR "Sha256Contenido" ~ '^[0-9a-f]{64}$')
        );

        -- CHECK de formato SHA-256 en ReporteFirmableVersion
        ALTER TABLE public."ReporteFirmableVersion"
        ADD CONSTRAINT chk_formato_sha256_version CHECK (
            "Sha256" ~ '^[0-9a-f]{64}$'
        );
    """)

    # -------------------------------------------------------------------------
    # A3. Inmutabilidad de lo "congelado" y Auditoría Append-Only
    # -------------------------------------------------------------------------
    op.execute("""
        -- 1. ReporteFirmableVersion: Version=1 <=> IdFirmaAuditoria IS NULL
        ALTER TABLE public."ReporteFirmableVersion"
        ADD CONSTRAINT chk_reporte_firmable_version_v1_auditoria CHECK (
            ("Version" = 1) = ("IdFirmaAuditoria" IS NULL)
        );

        -- 2. PermisoFirmaUsuario: CHECKs
        ALTER TABLE public."PermisoFirmaUsuario"
        ADD CONSTRAINT chk_permiso_usuario_no_auto_otorgado CHECK (
            "IdUsuario" <> "OtorgadoPor"
        ),
        ADD CONSTRAINT chk_permiso_revocado_ambos_o_ninguno CHECK (
            ("RevocadoPor" IS NULL AND "FechaRevocado" IS NULL) OR
            ("RevocadoPor" IS NOT NULL AND "FechaRevocado" IS NOT NULL)
        ),
        ADD CONSTRAINT chk_permiso_accion_slot_coherencia CHECK (
            ("Accion" NOT IN ('CREAR', 'VER')) OR ("ClaveSlot" IS NULL)
        );

        -- 3. Trigger de Inmutabilidad en PermisoFirmaUsuario (prohíbe DELETE y UPDATE salvo revocar)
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

        DROP TRIGGER IF EXISTS trg_permiso_firma_usuario_inmutable ON public."PermisoFirmaUsuario";
        CREATE TRIGGER trg_permiso_firma_usuario_inmutable
        BEFORE UPDATE OR DELETE ON public."PermisoFirmaUsuario"
        FOR EACH ROW
        EXECUTE FUNCTION fn_permiso_firma_usuario_inmutabilidad();

        -- 4. Trigger de Inmutabilidad en ReporteFirmable
        CREATE OR REPLACE FUNCTION fn_reporte_firmable_inmutabilidad()
        RETURNS TRIGGER AS $$
        BEGIN
            -- Congelar columnas inmutables
            IF NEW."TipoReporte" <> OLD."TipoReporte" OR
               NEW."ParametrosJson" IS DISTINCT FROM OLD."ParametrosJson" OR
               NEW."SlotsSnapshot" IS DISTINCT FROM OLD."SlotsSnapshot" OR
               NEW."IdSucursal" <> OLD."IdSucursal" OR
               NEW."IdUsuarioCreador" <> OLD."IdUsuarioCreador" OR
               NEW."CodigoVerificacion" <> OLD."CodigoVerificacion" OR
               NEW."TipoEntidadOrigen" IS DISTINCT FROM OLD."TipoEntidadOrigen" OR
               NEW."IdEntidadOrigen" IS DISTINCT FROM OLD."IdEntidadOrigen" OR
               NEW."Sha256Contenido" IS DISTINCT FROM OLD."Sha256Contenido" OR
               NEW."PlantillaVersion" <> OLD."PlantillaVersion" OR
               NEW."FechaCreacion" <> OLD."FechaCreacion" THEN
                RAISE EXCEPTION 'Intento de modificar columnas inmutables en ReporteFirmable (TipoReporte, ParametrosJson, SlotsSnapshot, IdSucursal, IdUsuarioCreador, CodigoVerificacion, TipoEntidadOrigen, IdEntidadOrigen, Sha256Contenido, PlantillaVersion, FechaCreacion).';
            END IF;

            -- Monotonía de VersionActual
            IF NEW."VersionActual" < OLD."VersionActual" THEN
                RAISE EXCEPTION 'VersionActual no puede retroceder (% < %).', NEW."VersionActual", OLD."VersionActual";
            END IF;

            -- Transiciones válidas de Estado
            IF OLD."Estado" = 'ANULADO' AND NEW."Estado" <> 'ANULADO' THEN
                RAISE EXCEPTION 'El documento se encuentra en estado ANULADO y es terminal.';
            END IF;
            IF OLD."Estado" = 'FIRMADO' AND NEW."Estado" NOT IN ('FIRMADO', 'ANULADO') THEN
                RAISE EXCEPTION 'Un documento FIRMADO solo puede transicionar a ANULADO.';
            END IF;
            IF OLD."Estado" IN ('PENDIENTE_FIRMA', 'PARCIAL') AND NEW."Estado" NOT IN ('PENDIENTE_FIRMA', 'PARCIAL', 'FIRMADO', 'ANULADO') THEN
                RAISE EXCEPTION 'Transición de estado no permitida desde % hacia %.', OLD."Estado", NEW."Estado";
            END IF;

            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_reporte_firmable_inmutabilidad ON public."ReporteFirmable";
        CREATE TRIGGER trg_reporte_firmable_inmutabilidad
        BEFORE UPDATE ON public."ReporteFirmable"
        FOR EACH ROW
        EXECUTE FUNCTION fn_reporte_firmable_inmutabilidad();

        -- 5. Constraint Trigger DEFERRABLE: VersionActual / Sha256Actual deben coincidir con ReporteFirmableVersion
        CREATE OR REPLACE FUNCTION fn_check_reporte_firmable_version_match()
        RETURNS TRIGGER AS $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM public."ReporteFirmableVersion" rfv
                WHERE rfv."IdReporteFirmable" = NEW.id
                  AND rfv."Version" = NEW."VersionActual"
                  AND rfv."Sha256" = NEW."Sha256Actual"
            ) THEN
                RAISE EXCEPTION 'Inconsistencia: VersionActual (%) y Sha256Actual (%) no coinciden con ninguna versión registrada en ReporteFirmableVersion para el reporte %',
                    NEW."VersionActual", NEW."Sha256Actual", NEW.id;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_reporte_firmable_version_deferrable ON public."ReporteFirmable";
        CREATE CONSTRAINT TRIGGER trg_reporte_firmable_version_deferrable
        AFTER INSERT OR UPDATE OF "VersionActual", "Sha256Actual"
        ON public."ReporteFirmable"
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW
        EXECUTE FUNCTION fn_check_reporte_firmable_version_match();

        -- 6. Trigger de Auditoría en ReporteTipo y ReporteTipoFirmante hacia AuditLog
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
                v_id_reg := COALESCE(NEW."id"::TEXT, NEW."TipoReporte"::TEXT, 'NEW');
                v_datos_nuev := to_jsonb(NEW);
                v_detalle := 'Inserción de registro en matriz de firmas ' || v_tabla;
            ELSIF TG_OP = 'UPDATE' THEN
                v_accion := 'MODIFICAR_CONFIG_MATRIZ';
                v_id_reg := COALESCE(NEW."id"::TEXT, NEW."TipoReporte"::TEXT, OLD."id"::TEXT, 'UPDATE');
                v_datos_ant := to_jsonb(OLD);
                v_datos_nuev := to_jsonb(NEW);
                v_detalle := 'Modificación de registro en matriz de firmas ' || v_tabla;
            ELSIF TG_OP = 'DELETE' THEN
                v_accion := 'ELIMINAR_CONFIG_MATRIZ';
                v_id_reg := COALESCE(OLD."id"::TEXT, OLD."TipoReporte"::TEXT, 'DELETE');
                v_datos_ant := to_jsonb(OLD);
                v_detalle := 'Eliminación de registro en matriz de firmas ' || v_tabla;
            END IF;

            INSERT INTO public."AuditLog" (
                "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado",
                "DatosAnteriores", "DatosNuevos", "FechaHora", "Detalle"
            ) VALUES (
                v_uid, v_accion, v_tabla, v_id_reg,
                v_datos_ant, v_datos_nuev, timezone('utc', now()), v_detalle
            );

            IF TG_OP = 'DELETE' THEN
                RETURN OLD;
            ELSE
                RETURN NEW;
            END IF;
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_audit_reporte_tipo ON public."ReporteTipo";
        CREATE TRIGGER trg_audit_reporte_tipo
        AFTER INSERT OR UPDATE OR DELETE ON public."ReporteTipo"
        FOR EACH ROW EXECUTE FUNCTION fn_audit_matriz_firmas();

        DROP TRIGGER IF EXISTS trg_audit_reporte_tipo_firmante ON public."ReporteTipoFirmante";
        CREATE TRIGGER trg_audit_reporte_tipo_firmante
        AFTER INSERT OR UPDATE OR DELETE ON public."ReporteTipoFirmante"
        FOR EACH ROW EXECUTE FUNCTION fn_audit_matriz_firmas();

        -- 7. AuditLog: Append-only enforcement (bloquea UPDATE, DELETE y TRUNCATE)
        CREATE OR REPLACE FUNCTION fn_audit_log_append_only()
        RETURNS TRIGGER AS $$
        BEGIN
            RAISE EXCEPTION 'AuditLog es estrictamente append-only. Operaciones UPDATE, DELETE y TRUNCATE están prohibidas.';
        END;
        $$ LANGUAGE plpgsql;

        DROP TRIGGER IF EXISTS trg_audit_log_bloquear_modificacion ON public."AuditLog";
        CREATE TRIGGER trg_audit_log_bloquear_modificacion
        BEFORE UPDATE OR DELETE ON public."AuditLog"
        FOR EACH ROW EXECUTE FUNCTION fn_audit_log_append_only();

        DROP TRIGGER IF EXISTS trg_audit_log_bloquear_truncate ON public."AuditLog";
        CREATE TRIGGER trg_audit_log_bloquear_truncate
        BEFORE TRUNCATE ON public."AuditLog"
        FOR EACH STATEMENT EXECUTE FUNCTION fn_audit_log_append_only();

        -- 8. Seguridad de funciones (cero privilegios para anon y authenticated)
        REVOKE EXECUTE ON FUNCTION fn_permiso_firma_usuario_inmutabilidad() FROM PUBLIC, anon, authenticated;
        REVOKE EXECUTE ON FUNCTION fn_reporte_firmable_inmutabilidad() FROM PUBLIC, anon, authenticated;
        REVOKE EXECUTE ON FUNCTION fn_check_reporte_firmable_version_match() FROM PUBLIC, anon, authenticated;
        REVOKE EXECUTE ON FUNCTION fn_audit_matriz_firmas() FROM PUBLIC, anon, authenticated;
        REVOKE EXECUTE ON FUNCTION fn_audit_log_append_only() FROM PUBLIC, anon, authenticated;
    """)


def downgrade():
    op.execute("""
        -- Revertir triggers y funciones de AuditLog y Matriz
        DROP TRIGGER IF EXISTS trg_audit_log_bloquear_truncate ON public."AuditLog";
        DROP TRIGGER IF EXISTS trg_audit_log_bloquear_modificacion ON public."AuditLog";
        DROP FUNCTION IF EXISTS fn_audit_log_append_only();

        DROP TRIGGER IF EXISTS trg_audit_reporte_tipo_firmante ON public."ReporteTipoFirmante";
        DROP TRIGGER IF EXISTS trg_audit_reporte_tipo ON public."ReporteTipo";
        DROP FUNCTION IF EXISTS fn_audit_matriz_firmas();

        -- Revertir triggers de ReporteFirmable y PermisoFirmaUsuario
        DROP TRIGGER IF EXISTS trg_reporte_firmable_version_deferrable ON public."ReporteFirmable";
        DROP FUNCTION IF EXISTS fn_check_reporte_firmable_version_match();

        DROP TRIGGER IF EXISTS trg_reporte_firmable_inmutabilidad ON public."ReporteFirmable";
        DROP FUNCTION IF EXISTS fn_reporte_firmable_inmutabilidad();

        DROP TRIGGER IF EXISTS trg_permiso_firma_usuario_inmutable ON public."PermisoFirmaUsuario";
        DROP FUNCTION IF EXISTS fn_permiso_firma_usuario_inmutabilidad();

        -- Revertir CHECKs en PermisoFirmaUsuario y ReporteFirmableVersion
        ALTER TABLE public."PermisoFirmaUsuario"
        DROP CONSTRAINT IF EXISTS chk_permiso_accion_slot_coherencia,
        DROP CONSTRAINT IF EXISTS chk_permiso_revocado_ambos_o_ninguno,
        DROP CONSTRAINT IF EXISTS chk_permiso_usuario_no_auto_otorgado;

        ALTER TABLE public."ReporteFirmableVersion"
        DROP CONSTRAINT IF EXISTS chk_formato_sha256_version,
        DROP CONSTRAINT IF EXISTS chk_reporte_firmable_version_v1_auditoria;

        -- Revertir CHECKs de formato SHA-256
        ALTER TABLE public."ReporteFirmable"
        DROP CONSTRAINT IF EXISTS chk_formato_sha256_reporte_firmable;

        ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS chk_formato_sha256_auditoria,
        DROP CONSTRAINT IF EXISTS chk_sha256_contenido_v3,
        DROP CONSTRAINT IF EXISTS chk_evidencia_externo_negativa,
        DROP CONSTRAINT IF EXISTS chk_firma_auditoria_coherencia_auth;

        ALTER TABLE public."ReporteTipoFirmante"
        DROP CONSTRAINT IF EXISTS chk_reporte_tipo_firmante_externo_captura;

        ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS chk_firma_ticket_coherencia;

        -- Restaurar índice y nulabilidad en FirmaTicket
        CREATE INDEX IF NOT EXISTS ix_firma_ticket_token_hash ON public."FirmaTicket" ("TokenHash");
        ALTER TABLE public."FirmaTicket" ALTER COLUMN "ClaveSlot" DROP NOT NULL;

        -- Restaurar DEFAULTs
        ALTER TABLE public."FirmaTicket" ALTER COLUMN "TipoTicket" SET DEFAULT 'USUARIO';
        ALTER TABLE public."ReporteFirmable" ALTER COLUMN "IdSucursal" SET DEFAULT 1;

        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "MetodoAuth" SET DEFAULT 'password+totp';
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "Aal" SET DEFAULT 'aal2';
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "NivelAutenticacion" SET DEFAULT 'AAL2';
        ALTER TABLE public."FirmaReporteAuditoria" ALTER COLUMN "TipoFirmante" SET DEFAULT 'USUARIO';
    """)
