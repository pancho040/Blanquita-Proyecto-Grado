"""corregir columnas trigger solicitud carga

Revision ID: f1a2b3c4d5e6
Revises: e4f5a6b7c8d9
Create Date: 2026-11-21 02:55:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'f1a2b3c4d5e6'
down_revision = 'e4f5a6b7c8d9'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_trg_evento_logistica_solicitud_carga()
    RETURNS TRIGGER AS $$
    DECLARE
        v_sucursal_id INTEGER;
        v_tipo TEXT;
        v_evento_id BIGINT;
    BEGIN
        SELECT r."IdSucursal" INTO v_sucursal_id
        FROM public."AsignacionRuta" a
        JOIN public."RutaDistribucion" r ON r."IdRutaDistribucion" = a."IdRutaDistribucion"
        WHERE a."IdAsignacionRuta" = NEW.id_asignacion_ruta;

        IF TG_OP = 'INSERT' THEN
            v_tipo := 'SOLICITUD_CARGA_CREADA';
        ELSIF TG_OP = 'UPDATE' THEN
            IF UPPER(NEW.estado) = 'APROBADA' AND UPPER(OLD.estado) <> 'APROBADA' THEN
                v_tipo := 'CARGA_APROBADA';
            ELSIF UPPER(NEW.estado) = 'RECHAZADA' AND UPPER(OLD.estado) <> 'RECHAZADA' THEN
                v_tipo := 'CARGA_RECHAZADA';
            ELSE
                RETURN NEW;
            END IF;
        ELSE
            RETURN NEW;
        END IF;

        INSERT INTO public.evento_logistica (
            sucursal_id, usuario_id, asignacion_id, tipo, payload
        ) VALUES (
            COALESCE(v_sucursal_id, 1),
            NEW.id_chofer,
            NEW.id_asignacion_ruta,
            v_tipo,
            jsonb_build_object(
                'id_solicitud', NEW.id_solicitud,
                'id_asignacion', NEW.id_asignacion_ruta,
                'id_chofer', NEW.id_chofer,
                'estado', NEW.estado,
                'observacion_chofer', NEW.observacion_chofer,
                'observacion_admin', NEW.observacion_admin
            )
        ) RETURNING id INTO v_evento_id;

        PERFORM pg_notify('logistica_eventos', v_evento_id::text);
        PERFORM pg_notify('evento_logistica', v_evento_id::text);
        RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;

    DROP TRIGGER IF EXISTS trg_evento_logistica_solicitud_carga ON public.solicitud_carga_camion;
    CREATE TRIGGER trg_evento_logistica_solicitud_carga
    AFTER INSERT OR UPDATE ON public.solicitud_carga_camion
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_trg_evento_logistica_solicitud_carga();
    """)


def downgrade():
    # Downgrade no destructivo: preserva la función funcional para no romper ejecuciones
    pass
