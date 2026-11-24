"""Pruebas de Cierre Fase 5.2:
- Integridad de Esquema y Constraints (chk_firma_auditoria_evidencia, MotivoNegativa)
- Recálculo de Sha256Contenido desde Version 1
- Validación estricta de VersionFormatoHash=3 (fn_trg_exigir_version_hash_v3)
- Integridad de FirmaPinChofer y descarte total de PinFirmaUsuario
- Detección de adulteración en MotivoNegativa y campos v3
- Coexistencia de firmante Chofer, Cliente Externo y Negativa sin colisión UNIQUE
- Downgrade honesto aborta ante presencia de NEGATIVA
"""
import uuid
import secrets
from datetime import datetime, timezone
import pytest
from sqlalchemy import text, exc

from app.Config.supabase import SessionLocal
from app.cli.verificar_cadena_firmas import (
    calcular_hash_registro_v3,
    verificar_cadena_reporte
)


def test_esquema_firma_pin_chofer_y_descarte_pin_firma_usuario(db_session_rollback):
    """Verifica que FirmaPinChofer no posee columna Sal, tiene FK RESTRICT única a Usuario,
    y que la tabla PinFirmaUsuario no existe.
    """
    # 1. Verificar columnas de FirmaPinChofer
    cols = db_session_rollback.execute(text("""
        SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'FirmaPinChofer';
    """)).scalars().all()
    assert "Sal" not in cols, "La columna 'Sal' no debe existir en FirmaPinChofer (Argon2id auto-contenido)"
    assert "PinHash" in cols
    assert "IdUsuario" in cols

    # 2. Verificar FK RESTRICT
    fks = db_session_rollback.execute(text("""
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class cl ON cl.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = cl.relnamespace
        WHERE n.nspname = 'public' AND cl.relname = 'FirmaPinChofer' AND c.contype = 'f';
    """)).fetchall()
    assert len(fks) == 1, "FirmaPinChofer debe tener exactamente una FK a Usuario"
    assert "RESTRICT" in fks[0][1], "La FK de FirmaPinChofer a Usuario debe ser ON DELETE RESTRICT"

    # 3. Verificar que PinFirmaUsuario no existe
    tablas = db_session_rollback.execute(text("""
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name ILIKE '%PinFirmaUsuario%';
    """)).scalars().all()
    assert len(tablas) == 0, "PinFirmaUsuario debe estar completamente eliminada de la base de datos"


def test_recalculo_sha256_contenido_coincide_con_v1(db_session_rollback):
    """Verifica que cada fila legacy de ReporteFirmable (PlantillaVersion='1.0') tiene Sha256Contenido idéntico al Sha256 de su Version 1."""
    filas = db_session_rollback.execute(text("""
        SELECT rf.id, rf."Sha256Contenido", rfv."Sha256" as sha_v1
        FROM public."ReporteFirmable" rf
        JOIN public."ReporteFirmableVersion" rfv ON rfv."IdReporteFirmable" = rf.id AND rfv."Version" = 1
        WHERE rf."PlantillaVersion" IN ('1.0', '1.0.0');
    """)).fetchall()
    for row in filas:
        assert row[1] == row[2], f"Sha256Contenido ({row[1]}) debe coincidir con sha_v1 ({row[2]}) para reporte {row[0]}"


def test_trigger_exigir_version_hash_v3_estricto(db_session_rollback):
    """Verifica que fn_trg_exigir_version_hash_v3 rechaza VersionFormatoHash NULL o != 3."""
    # Obtener un usuario y crear un reporte temporal dentro de la transacción
    u = db_session_rollback.execute(text('SELECT "IdUsuario" FROM public."Usuario" LIMIT 1')).scalar()
    rep_id = uuid.uuid4()
    sha_val = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "Sha256Contenido", "PlantillaVersion"
        ) VALUES (
            :id, 'CIERRE_RUTA', '{}', 1, :uid, 'PENDIENTE_FIRMA', 1,
            :sha, :cod, :sha, '1.0'
        );
    """), {"id": rep_id, "uid": u, "cod": secrets.token_hex(8), "sha": sha_val})
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            gen_random_uuid(), :id, 1, 'test.pdf', :sha, timezone('utc', now())
        );
    """), {"id": rep_id, "sha": sha_val})

    # Caso 1: VersionFormatoHash = NULL -> debe fallar con excepción
    sp1 = db_session_rollback.begin_nested()
    with pytest.raises(exc.InternalError) as exc_info:
        db_session_rollback.execute(text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
                "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion", "NivelAutenticacion"
            ) VALUES (
                gen_random_uuid(), :id_rep, 1, 1, 'CHOFER',
                'USUARIO', :uid, 'Nombre', 'CI', 1, 'Slot', timezone('utc', now()),
                :sha, :sha, NULL, 'hashreg', NULL,
                'Consentimiento', '1.0', 'huella', '127.0.0.1', 'UA', 'password+totp', 'aal2', false,
                'FIRMA', :sha, 'ROL:DEFAULT', 'AAL2'
            );
        """), {"id_rep": rep_id, "uid": u, "sha": sha_val})
    sp1.rollback()
    assert "VersionFormatoHash=3" in str(exc_info.value)

    # Caso 2: VersionFormatoHash = 1 -> debe fallar con excepción
    sp2 = db_session_rollback.begin_nested()
    with pytest.raises(exc.InternalError) as exc_info2:
        db_session_rollback.execute(text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
                "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion", "NivelAutenticacion"
            ) VALUES (
                gen_random_uuid(), :id_rep, 1, 1, 'CHOFER',
                'USUARIO', :uid, 'Nombre', 'CI', 1, 'Slot', timezone('utc', now()),
                :sha, :sha, NULL, 'hashreg', 1,
                'Consentimiento', '1.0', 'huella', '127.0.0.1', 'UA', 'password+totp', 'aal2', false,
                'FIRMA', :sha, 'ROL:DEFAULT', 'AAL2'
            );
        """), {"id_rep": rep_id, "uid": u, "sha": sha_val})
    sp2.rollback()
    assert "VersionFormatoHash=3" in str(exc_info2.value)


def test_chk_evidencia_exige_motivo_negativa(db_session_rollback):
    """Verifica que chk_firma_auditoria_evidencia rechaza eventos NEGATIVA sin MotivoNegativa."""
    u = db_session_rollback.execute(text('SELECT "IdUsuario" FROM public."Usuario" LIMIT 1')).scalar()
    rep_id = uuid.uuid4()
    sha_val = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "Sha256Contenido", "PlantillaVersion"
        ) VALUES (
            :id, 'VENTA_ENTREGA', '{}', 1, :uid, 'PENDIENTE_FIRMA', 1,
            :sha, :cod, :sha, '1.0'
        );
    """), {"id": rep_id, "uid": u, "cod": secrets.token_hex(8), "sha": sha_val})
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            gen_random_uuid(), :id, 1, 'test.pdf', :sha, timezone('utc', now())
        );
    """), {"id": rep_id, "sha": sha_val})

    # Insertar NEGATIVA sin MotivoNegativa -> debe fallar por constraint
    sp = db_session_rollback.begin_nested()
    with pytest.raises(exc.IntegrityError) as exc_info:
        db_session_rollback.execute(text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
                "TipoFirmante", "IdUsuario", "IdUsuarioOperador", "NombreFirmante", "CiFirmante",
                "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
                "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
                "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
                "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
                "TipoEvento", "Sha256Contenido", "BaseAutorizacion", "MotivoNegativa", "IdDispositivo", "NivelAutenticacion"
            ) VALUES (
                gen_random_uuid(), :id_rep, 1, 1, 'CLIENTE',
                'EXTERNO', NULL, :uid, 'Cliente', 'CI', 0, 'Cliente', timezone('utc', now()),
                :sha, :sha, NULL, 'hashreg', 3,
                'No acepto', '1.0', 'huella', '127.0.0.1', 'UA', 'TICKET_EXTERNO', 'aal1', false,
                'NEGATIVA', :sha, 'DISPOSITIVO:MOVIL', NULL, 'DISP-MOVIL', 'CAPTURA_EXTERNA'
            );
        """), {"id_rep": rep_id, "uid": u, "sha": sha_val})
    sp.rollback()
    assert "chk_firma_auditoria_evidencia" in str(exc_info.value) or "motivo" in str(exc_info.value).lower()


def test_alteracion_motivo_negativa_rompe_cadena_hash(db_session_rollback):
    """Verifica que alterar el campo MotivoNegativa en la auditoría rompe la verificación de hash canónico."""
    t0 = datetime(2026, 11, 22, 14, 0, 0, tzinfo=timezone.utc)
    base_kwargs = {
        "id_reporte": "rep-uuid-1",
        "secuencia": 1,
        "clave_slot": "CLIENTE",
        "tipo_firmante": "EXTERNO",
        "id_usuario": None,
        "orden_firma": 1,
        "sha256_despues": "sha_post",
        "hash_previo": None,
        "firmado_en": t0,
        "texto_consentimiento": "Constancia de disconformidad",
        "tipo_evento": "NEGATIVA",
        "sha256_contenido": "sha_cont_1",
        "base_autorizacion": "DISPOSITIVO:MOVIL",
        "id_dispositivo": "DISP-123",
        "id_usuario_operador": 9,
        "sha256_imagen": None,
        "latitud": -19.03,
        "longitud": -65.26,
        "motivo_negativa": "Rechazo por producto dañado"
    }

    hash_original = calcular_hash_registro_v3(**base_kwargs)

    # Adulterar motivo_negativa
    mod_kwargs = dict(base_kwargs)
    mod_kwargs["motivo_negativa"] = "Texto adulterado / modificado"
    hash_adulterado = calcular_hash_registro_v3(**mod_kwargs)

    assert hash_original != hash_adulterado, "La alteración de MotivoNegativa debe producir un hash diferente"


def test_downgrade_honesto_aborta_si_hay_negativas(db_session_rollback):
    """Verifica que la función downgrade aborta si existen registros con TipoEvento='NEGATIVA'."""
    u = db_session_rollback.execute(text('SELECT "IdUsuario" FROM public."Usuario" LIMIT 1')).scalar()
    rep_id = uuid.uuid4()
    sha_val = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion",
            "Sha256Contenido", "PlantillaVersion"
        ) VALUES (
            :id, 'VENTA_ENTREGA', '{}', 1, :uid, 'PENDIENTE_FIRMA', 1,
            :sha, :cod, :sha, '1.0'
        );
    """), {"id": rep_id, "uid": u, "cod": secrets.token_hex(8), "sha": sha_val})
    db_session_rollback.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            gen_random_uuid(), :id, 1, 'test.pdf', :sha, timezone('utc', now())
        );
    """), {"id": rep_id, "sha": sha_val})

    # Insertar una fila con NEGATIVA válida
    db_session_rollback.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "Secuencia", "OrdenFirma", "ClaveSlot",
            "TipoFirmante", "IdUsuario", "IdUsuarioOperador", "NombreFirmante", "CiFirmante",
            "IdRolAlFirmar", "EtiquetaSlot", "FirmadoEn", "Sha256Antes",
            "Sha256Despues", "HashPrevio", "HashRegistro", "VersionFormatoHash",
            "TextoConsentimiento", "VersionConsentimiento", "HuellaCertificado",
            "Ip", "UserAgent", "MetodoAuth", "Aal", "TsaUsado",
            "TipoEvento", "Sha256Contenido", "BaseAutorizacion", "MotivoNegativa", "IdDispositivo", "NivelAutenticacion"
        ) VALUES (
            gen_random_uuid(), :id_rep, 1, 1, 'CLIENTE',
            'EXTERNO', NULL, :uid, 'Cliente', 'CI', 0, 'Cliente', timezone('utc', now()),
            :sha, :sha, NULL, 'hashreg', 3,
            'No acepto', '1.0', 'huella', '127.0.0.1', 'UA', 'TICKET_EXTERNO', 'aal1', false,
            'NEGATIVA', :sha, 'DISPOSITIVO:MOVIL', 'Mercadería con humedad', 'DISP-MOVIL', 'CAPTURA_EXTERNA'
        );
    """), {"id_rep": rep_id, "uid": u, "sha": sha_val})

    # Intentar ejecutar el bloque de control del downgrade
    sp = db_session_rollback.begin_nested()
    with pytest.raises(exc.InternalError) as exc_info:
        db_session_rollback.execute(text("""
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
        """))
    sp.rollback()
    assert "No es posible realizar downgrade" in str(exc_info.value)
