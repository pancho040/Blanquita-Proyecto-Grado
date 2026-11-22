"""fase 5 esquema firma permisos hash v3

Revision ID: d5e6f7a8b9c0
Revises: c4d5e6f7a8b9
Create Date: 2026-11-22 01:00:00.000000

Fase 5:
- Corrección y endurecimiento de esquema real de tablas de firma (A1).
- Eliminación de defaults peligrosos en ClaveSlot y Secuencia.
- CHECK de LayoutTipo ('HOJA_FINAL', 'PIE_CORTO') en ReporteTipo.
- Columna Sha256Contenido y PlantillaVersion en ReporteFirmable (B1, B4).
- TipoTicket ('USUARIO', 'EXTERNO') en FirmaTicket.
- Tabla FirmaPinChofer normalizada (sin columna Sal redundante en Argon2id).
- Tabla PermisoFirmaUsuario (B2) con índices y RLS cerrado.
- Formato de hash v3 en FirmaReporteAuditoria (B5) con TipoEvento y BaseAutorizacion.
- Trigger de validación de hashes compatible con v1, v2 y v3.
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd5e6f7a8b9c0'
down_revision: Union[str, None] = 'c4d5e6f7a8b9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # =========================================================================
    # 1. REPORTETIPO: LayoutTipo con CHECK y Default 'HOJA_FINAL'
    # =========================================================================
    op.execute("""
    UPDATE public."ReporteTipo"
    SET "LayoutTipo" = CASE 
        WHEN "LayoutTipo" IN ('PIE_PAGINA', 'PIE_CORTO') THEN 'PIE_CORTO'
        ELSE 'HOJA_FINAL'
    END;

    ALTER TABLE public."ReporteTipo"
        ALTER COLUMN "LayoutTipo" SET DEFAULT 'HOJA_FINAL';

    ALTER TABLE public."ReporteTipo"
        DROP CONSTRAINT IF EXISTS "chk_reporte_tipo_layout_tipo";

    ALTER TABLE public."ReporteTipo"
        ADD CONSTRAINT "chk_reporte_tipo_layout_tipo"
        CHECK ("LayoutTipo" IN ('HOJA_FINAL', 'PIE_CORTO'));

    -- Tipos de logística y contabilidad adicionales (inactivos hasta que exista plantilla)
    INSERT INTO public."ReporteTipo" ("TipoReporte", "Modulo", "Descripcion", "LayoutTipo", "Activo")
    VALUES
        ('SOLICITUD_DESPACHO', 'Logistica', 'Acta y orden de despacho para carga de camión', 'HOJA_FINAL', TRUE),
        ('ARQUEO_CAJA', 'Contabilidad', 'Acta de arqueo sorpresivo o diario de caja chica', 'HOJA_FINAL', FALSE),
        ('CONCILIACION_BANCARIA', 'Contabilidad', 'Acta mensual de conciliación bancaria y tesorería', 'HOJA_FINAL', FALSE)
    ON CONFLICT ("TipoReporte") DO UPDATE SET
        "Modulo" = EXCLUDED."Modulo",
        "Descripcion" = EXCLUDED."Descripcion",
        "LayoutTipo" = EXCLUDED."LayoutTipo";
    """)

    # =========================================================================
    # 2. REPORTETIPOFIRMANTE: Slots para SOLICITUD_DESPACHO
    # =========================================================================
    op.execute("""
    DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" = 'SOLICITUD_DESPACHO';

    INSERT INTO public."ReporteTipoFirmante" (
        "TipoReporte", "ClaveSlot", "Etiqueta", "TipoFirmante", "NivelAutenticacion",
        "GrupoOrden", "IdRolesPermitidos", "RequiereAdmin", "Obligatorio", "Orden"
    ) VALUES
        ('SOLICITUD_DESPACHO', 'SUPERVISOR_DESPACHO', 'Supervisor de Despacho', 'USUARIO', 'AAL2', 1, ARRAY[5, 3], FALSE, TRUE, 1),
        ('SOLICITUD_DESPACHO', 'CONTABILIDAD', 'Contador Validador', 'USUARIO', 'AAL2', 2, ARRAY[4], FALSE, TRUE, 2);
    """)

    # =========================================================================
    # 3. REPORTEFIRMABLE: Sha256Contenido y PlantillaVersion (B1, B4)
    # =========================================================================
    op.execute("""
    ALTER TABLE public."ReporteFirmable"
        ADD COLUMN IF NOT EXISTS "Sha256Contenido" VARCHAR(64) NULL,
        ADD COLUMN IF NOT EXISTS "PlantillaVersion" VARCHAR(20) NOT NULL DEFAULT '1.0.0';

    -- Para registros existentes, Sha256Contenido es el Sha256 de la versión 1 o actual
    UPDATE public."ReporteFirmable"
    SET "Sha256Contenido" = "Sha256Actual"
    WHERE "Sha256Contenido" IS NULL;
    """)

    # =========================================================================
    # 4. FIRMAREPORTEAUDITORIA: Quitar defaults peligrosos y agregar v3
    # =========================================================================
    op.execute("""
    -- Quitar defaults peligrosos en ClaveSlot y Secuencia, y hacer anulables columnas no aplicables a todos los eventos
    ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "ClaveSlot" DROP DEFAULT,
        ALTER COLUMN "Secuencia" DROP DEFAULT,
        ALTER COLUMN "IdFirmaUsuario" DROP NOT NULL,
        ALTER COLUMN "Ip" DROP NOT NULL,
        ALTER COLUMN "UserAgent" DROP NOT NULL,
        ALTER COLUMN "VersionConsentimiento" DROP NOT NULL,
        ALTER COLUMN "HuellaCertificado" DROP NOT NULL;

    -- Campos nuevos para Hash v3 y Negativa de Cliente
    ALTER TABLE public."FirmaReporteAuditoria"
        ADD COLUMN IF NOT EXISTS "TipoEvento" VARCHAR(20) NOT NULL DEFAULT 'FIRMA',
        ADD COLUMN IF NOT EXISTS "BaseAutorizacion" VARCHAR(100) NOT NULL DEFAULT 'ROL:DEFAULT',
        ADD COLUMN IF NOT EXISTS "Sha256Contenido" VARCHAR(64) NULL;

    -- Constraints adicionales
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS "chk_firma_auditoria_tipo_evento";

    ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT "chk_firma_auditoria_tipo_evento"
        CHECK ("TipoEvento" IN ('FIRMA', 'NEGATIVA'));

    -- Unicidad de secuencia por reporte
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS "uq_firma_auditoria_reporte_secuencia";

    ALTER TABLE public."FirmaReporteAuditoria"
        ADD CONSTRAINT "uq_firma_auditoria_reporte_secuencia"
        UNIQUE ("IdReporteFirmable", "Secuencia");
    """)

    # =========================================================================
    # 5. FIRMATICKET: TipoTicket ('USUARIO'|'EXTERNO')
    # =========================================================================
    op.execute("""
    -- Normalizar STEP_UP a USUARIO
    UPDATE public."FirmaTicket"
    SET "TipoTicket" = 'USUARIO'
    WHERE "TipoTicket" = 'STEP_UP';

    ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS "FirmaTicket_TipoTicket_check";

    ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT "FirmaTicket_TipoTicket_check"
        CHECK ("TipoTicket" IN ('USUARIO', 'EXTERNO'));

    ALTER TABLE public."FirmaTicket"
        ALTER COLUMN "TipoTicket" SET DEFAULT 'USUARIO';
    """)

    # =========================================================================
    # 6. FIRMAPINCHOFER: Tabla normalizada (Argon2id auto-salada)
    # =========================================================================
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."FirmaPinChofer" (
        "IdUsuario" INTEGER PRIMARY KEY REFERENCES public."Usuario"("IdUsuario") ON DELETE CASCADE,
        "PinHash" VARCHAR(255) NOT NULL,
        "IntentosFallidos" INTEGER NOT NULL DEFAULT 0,
        "BloqueadoHasta" TIMESTAMPTZ NULL,
        "FechaActualizacion" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
    );

    -- Sincronizar datos si existía PinFirmaUsuario
    INSERT INTO public."FirmaPinChofer" ("IdUsuario", "PinHash", "IntentosFallidos", "BloqueadoHasta", "FechaActualizacion")
    SELECT "IdUsuario", "PinHash", "IntentosFallidos", "BloqueadoHasta", "FechaCambio"
    FROM public."PinFirmaUsuario"
    ON CONFLICT ("IdUsuario") DO UPDATE SET
        "PinHash" = EXCLUDED."PinHash",
        "IntentosFallidos" = EXCLUDED."IntentosFallidos",
        "BloqueadoHasta" = EXCLUDED."BloqueadoHasta",
        "FechaActualizacion" = EXCLUDED."FechaActualizacion";
    """)

    # =========================================================================
    # 7. PERMISOFIRMAUSUARIO: Permisos Granulares de Firma (B2)
    # =========================================================================
    op.execute("""
    CREATE TABLE IF NOT EXISTS public."PermisoFirmaUsuario" (
        "IdPermiso" BIGSERIAL PRIMARY KEY,
        "IdUsuario" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "TipoReporte" VARCHAR(100) NULL REFERENCES public."ReporteTipo"("TipoReporte") ON DELETE RESTRICT,
        "ClaveSlot" VARCHAR(32) NULL,
        "Accion" VARCHAR(20) NOT NULL CHECK ("Accion" IN ('CREAR', 'FIRMAR', 'VER')),
        "Efecto" VARCHAR(20) NOT NULL CHECK ("Efecto" IN ('PERMITIR', 'DENEGAR')),
        "OtorgadoPor" INTEGER NOT NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "FechaOtorgado" TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
        "RevocadoPor" INTEGER NULL REFERENCES public."Usuario"("IdUsuario") ON DELETE RESTRICT,
        "FechaRevocado" TIMESTAMPTZ NULL,
        "Motivo" TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS ix_permiso_firma_usuario_activo
        ON public."PermisoFirmaUsuario" ("IdUsuario", "TipoReporte", "ClaveSlot", "Accion")
        WHERE "FechaRevocado" IS NULL;

    CREATE INDEX IF NOT EXISTS ix_permiso_firma_usuario_evaluacion
        ON public."PermisoFirmaUsuario" ("IdUsuario", "Accion")
        WHERE "FechaRevocado" IS NULL;
    """)

    # =========================================================================
    # 8. TRIGGER DE VALIDACIÓN DE ENCADENAMIENTO DE HASHES (B5)
    # =========================================================================
    op.execute("""
    CREATE OR REPLACE FUNCTION public.fn_trg_validar_hash_previo_firma()
    RETURNS TRIGGER AS $$
    DECLARE
        v_ultimo_hash VARCHAR(64);
    BEGIN
        -- Obtener el hash del eslabón anterior (el de mayor Secuencia previo)
        SELECT "HashRegistro" INTO v_ultimo_hash
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = NEW."IdReporteFirmable"
        ORDER BY "Secuencia" DESC, "OrdenFirma" DESC
        LIMIT 1;

        IF v_ultimo_hash IS NULL THEN
            IF NEW."HashPrevio" IS NOT NULL AND NEW."HashPrevio" <> '' THEN
                RAISE EXCEPTION 'Discrepancia en cadena de hashes: El primer registro de firma debe tener HashPrevio NULL o vacío.';
            END IF;
        ELSE
            IF NEW."HashPrevio" IS DISTINCT FROM v_ultimo_hash THEN
                RAISE EXCEPTION 'Discrepancia en cadena de hashes: HashPrevio (%) no coincide con el último HashRegistro (%) del reporte %.',
                    NEW."HashPrevio", v_ultimo_hash, NEW."IdReporteFirmable";
            END IF;
        END IF;

        RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    """)

    # =========================================================================
    # 9. RLS CERRADO EN TABLAS NUEVAS
    # =========================================================================
    op.execute("""
    ALTER TABLE public."PermisoFirmaUsuario" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public."PermisoFirmaUsuario" FORCE ROW LEVEL SECURITY;

    ALTER TABLE public."FirmaPinChofer" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public."FirmaPinChofer" FORCE ROW LEVEL SECURITY;

    DO $$
    BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            REVOKE ALL ON public."PermisoFirmaUsuario" FROM anon;
            REVOKE ALL ON public."FirmaPinChofer" FROM anon;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            REVOKE ALL ON public."PermisoFirmaUsuario" FROM authenticated;
            REVOKE ALL ON public."FirmaPinChofer" FROM authenticated;
        END IF;
    END $$;
    """)


def downgrade() -> None:
    # 1. RLS y tablas nuevas
    op.execute("""
    DROP TABLE IF EXISTS public."PermisoFirmaUsuario" CASCADE;
    DROP TABLE IF EXISTS public."FirmaPinChofer" CASCADE;
    """)

    # 2. Restaurar FirmaTicket
    op.execute("""
    ALTER TABLE public."FirmaTicket"
        DROP CONSTRAINT IF EXISTS "FirmaTicket_TipoTicket_check";

    UPDATE public."FirmaTicket"
    SET "TipoTicket" = 'STEP_UP'
    WHERE "TipoTicket" = 'USUARIO';

    ALTER TABLE public."FirmaTicket"
        ADD CONSTRAINT "FirmaTicket_TipoTicket_check"
        CHECK ("TipoTicket" IN ('STEP_UP', 'EXTERNO'));

    ALTER TABLE public."FirmaTicket"
        ALTER COLUMN "TipoTicket" SET DEFAULT 'STEP_UP';
    """)

    # 3. Restaurar FirmaReporteAuditoria
    op.execute("""
    ALTER TABLE public."FirmaReporteAuditoria"
        DROP CONSTRAINT IF EXISTS "uq_firma_auditoria_reporte_secuencia",
        DROP CONSTRAINT IF EXISTS "chk_firma_auditoria_tipo_evento",
        DROP COLUMN IF EXISTS "TipoEvento",
        DROP COLUMN IF EXISTS "BaseAutorizacion",
        DROP COLUMN IF EXISTS "Sha256Contenido";

    ALTER TABLE public."FirmaReporteAuditoria"
        ALTER COLUMN "ClaveSlot" SET DEFAULT 'GERENCIA',
        ALTER COLUMN "Secuencia" SET DEFAULT 1;
    """)

    # 4. Restaurar ReporteFirmable
    op.execute("""
    ALTER TABLE public."ReporteFirmable"
        DROP COLUMN IF EXISTS "Sha256Contenido",
        DROP COLUMN IF EXISTS "PlantillaVersion";
    """)

    # 5. Restaurar ReporteTipo y firmantes
    op.execute("""
    DELETE FROM public."ReporteTipoFirmante" WHERE "TipoReporte" = 'SOLICITUD_DESPACHO';
    DELETE FROM public."ReporteTipo" WHERE "TipoReporte" IN ('SOLICITUD_DESPACHO', 'ARQUEO_CAJA', 'CONCILIACION_BANCARIA');

    ALTER TABLE public."ReporteTipo"
        DROP CONSTRAINT IF EXISTS "chk_reporte_tipo_layout_tipo";

    ALTER TABLE public."ReporteTipo"
        ALTER COLUMN "LayoutTipo" SET DEFAULT 'HOJA_FIRMAS';
    """)
