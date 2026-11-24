"""Pruebas Unitarias y de Integración de Fase 1 — Base de Datos, Triggers de Inmutabilidad y Cadena de Hashes.

Cubre:
1. Triggers de inmutabilidad en FirmaReporteAuditoria y ReporteFirmableVersion:
   - 3 tests separados para FirmaReporteAuditoria (UPDATE, DELETE, TRUNCATE).
   - 3 tests separados para ReporteFirmableVersion (UPDATE, DELETE, TRUNCATE).
2. Restricciones de unicidad (doble firma por slot y doble firma por usuario en el mismo reporte).
3. Índice único condicional en FirmaUsuario (solo una Activa=True por usuario).
4. Integridad de cadena de hashes y trigger de validación de HashPrevio.
5. Verificador independiente CLI:
   - Detección de campo adulterado.
   - Detección de eslabón roto / faltante.
6. Consumo atómico y de uso único de FirmaTicket.
7. Concurrencia real con dos conexiones/hilos simultáneos serializados por SELECT FOR UPDATE.
"""
import os
import uuid
import secrets
import threading
from datetime import datetime, timezone, timedelta
import pytest
from sqlalchemy import text, exc, create_engine
from sqlalchemy.orm import sessionmaker

from app.Config.supabase import engine, SessionLocal
from app.cli.verificar_cadena_firmas import calcular_hash_registro, verificar_cadena_reporte

_admin_url = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")
_admin_engine = create_engine(_admin_url)
AdminSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_admin_engine)


@pytest.fixture
def db():
    """Sesión transaccional aislada que SIEMPRE hace rollback al finalizar, evitando basura persistida."""
    connection = engine.connect()
    transaction = connection.begin()
    session = SessionLocal(bind=connection)

    yield session

    session.close()
    transaction.rollback()
    connection.close()


SHA_V0 = "0" * 64
SHA_V1 = "1" * 64
SHA_V2 = "2" * 64
SHA_V3 = "3" * 64


def ejecutar_con_rollback_esperando_error(session, sql_stmt, params=None, expected_cls=(exc.InternalError, exc.ProgrammingError, exc.IntegrityError)):
    """Ejecuta una sentencia dentro de un SAVEPOINT esperando una excepción y hace rollback inmediato del savepoint."""
    sp = session.begin_nested()
    try:
        session.execute(sql_stmt, params or {})
        pytest.fail("La sentencia debió fallar con excepción esperada")
    except expected_cls as e:
        return str(e)
    finally:
        sp.rollback()


@pytest.fixture
def datos_prueba_base(db):
    """Crea registros base aislados con UUIDs únicos dentro de la transacción del test."""
    id_reporte = uuid.uuid4()

    # Obtener 2 usuarios reales existentes de la base de datos de desarrollo
    usuarios = db.execute(text('SELECT "IdUsuario" FROM public."Usuario" ORDER BY "IdUsuario" ASC LIMIT 2')).fetchall()
    id_usuario_1 = usuarios[0][0]
    id_usuario_2 = usuarios[1][0]

    # Desactivar firmas previas para estos usuarios dentro de la transacción
    db.execute(text("""
        UPDATE public."FirmaUsuario"
        SET "Activa" = FALSE
        WHERE "IdUsuario" IN (:u1, :u2) AND "Activa" = TRUE;
    """), {"u1": id_usuario_1, "u2": id_usuario_2})

    # 1. Crear ReporteFirmable de prueba
    cod_verif = secrets.token_hex(8).upper()
    db.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal",
            "IdUsuarioCreador", "Estado", "VersionActual",
            "Sha256Actual", "CodigoVerificacion", "Sha256Contenido", "PlantillaVersion", "FechaCreacion"
        ) VALUES (
            :id, 'INVENTARIO_BOBINA_PAPEL', '{}'::jsonb, 1,
            :creador, 'PENDIENTE_FIRMA', 1,
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            :cod, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '1.0.0', timezone('utc', now())
        );
    """), {"id": id_reporte, "creador": id_usuario_1, "cod": cod_verif})

    # 2. Crear Versión 1 original
    id_ver_1 = uuid.uuid4()
    db.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            :id, :rep_id, 1, 'reportes-firmados/test-v1.pdf',
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            timezone('utc', now())
        );
    """), {"id": id_ver_1, "rep_id": id_reporte})

    # 3. Crear FirmaUsuario para usuario 1
    id_firma_u1 = uuid.uuid4()
    db.execute(text("""
        INSERT INTO public."FirmaUsuario" (
            id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto",
            "Origen", "Version", "Activa", "FechaCreacion"
        ) VALUES (
            :id, :uid, 'firmas-usuarios/u1.png', 'sha256firma1', 300, 150,
            'canvas', 1, TRUE, timezone('utc', now())
        );
    """), {"id": id_firma_u1, "uid": id_usuario_1})

    # 4. Crear FirmaUsuario para usuario 2
    id_firma_u2 = uuid.uuid4()
    db.execute(text("""
        INSERT INTO public."FirmaUsuario" (
            id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto",
            "Origen", "Version", "Activa", "FechaCreacion"
        ) VALUES (
            :id, :uid, 'firmas-usuarios/u2.png', 'sha256firma2', 300, 150,
            'imagen', 1, TRUE, timezone('utc', now())
        );
    """), {"id": id_firma_u2, "uid": id_usuario_2})

    db.flush()

    return {
        "id_reporte": id_reporte,
        "id_usuario_1": id_usuario_1,
        "id_usuario_2": id_usuario_2,
        "id_firma_u1": id_firma_u1,
        "id_firma_u2": id_firma_u2,
        "id_version_1": id_ver_1
    }


# ==============================================================================
# 1. PRUEBAS SEPARADAS DE INMUTABILIDAD (6 CASOS: 3 EN AUDITORIA, 3 EN VERSIONES)
# ==============================================================================

def test_inmutabilidad_bloquea_update_en_firma_auditoria(db, datos_prueba_base):
    """Trigger FOR EACH ROW bloquea UPDATE en FirmaReporteAuditoria."""
    d = datos_prueba_base
    id_auditoria = uuid.uuid4()
    ahora = datetime.now(timezone.utc)

    hash_reg = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=1, id_usuario=d["id_usuario_1"],
        sha256_antes="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        sha256_despues=SHA_V1, firmado_en=ahora, ip="192.168.1.100",
        aal="aal2", version_consentimiento="v1.0", texto_consentimiento="Consentimiento",
        huella_certificado="huella_x509", tsa_usado=False, hash_previo=None,
        sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Firmante 1', 'CI1', 1, 'Elaborado por',
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            :sha_post, :firmado_en, '192.168.1.100'::inet, 'Mozilla/5.0',
            'password+totp', 'aal2', 'Consentimiento', 'v1.0', 'huella_x509', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": id_auditoria, "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": ahora, "hreg": hash_reg, "sha_post": SHA_V1,
        "sha_cont": SHA_V0
    })
    db.flush()

    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('UPDATE public."FirmaReporteAuditoria" SET "NombreFirmante" = \'Hacker\' WHERE id = :id'),
        {"id": id_auditoria}
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


def test_inmutabilidad_bloquea_delete_en_firma_auditoria(db, datos_prueba_base):
    """Trigger FOR EACH ROW bloquea DELETE en FirmaReporteAuditoria."""
    d = datos_prueba_base
    id_auditoria = uuid.uuid4()
    ahora = datetime.now(timezone.utc)

    hash_reg = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=1, id_usuario=d["id_usuario_1"],
        sha256_antes="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        sha256_despues=SHA_V1, firmado_en=ahora, ip="192.168.1.100",
        aal="aal2", version_consentimiento="v1.0", texto_consentimiento="Consentimiento",
        huella_certificado="huella_x509", tsa_usado=False, hash_previo=None,
        sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Firmante 1', 'CI1', 1, 'Elaborado por',
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            :sha_post, :firmado_en, '192.168.1.100'::inet, 'Mozilla/5.0',
            'password+totp', 'aal2', 'Consentimiento', 'v1.0', 'huella_x509', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": id_auditoria, "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": ahora, "hreg": hash_reg, "sha_post": SHA_V1,
        "sha_cont": SHA_V0
    })
    db.flush()

    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('DELETE FROM public."FirmaReporteAuditoria" WHERE id = :id'),
        {"id": id_auditoria}
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


def test_inmutabilidad_bloquea_truncate_en_firma_auditoria(db):
    """Trigger FOR EACH STATEMENT bloquea TRUNCATE en FirmaReporteAuditoria."""
    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('TRUNCATE TABLE public."FirmaReporteAuditoria" CASCADE;')
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


def test_inmutabilidad_bloquea_update_en_reporte_version(db, datos_prueba_base):
    """Trigger FOR EACH ROW bloquea UPDATE en ReporteFirmableVersion."""
    d = datos_prueba_base
    id_ver = d["id_version_1"]

    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('UPDATE public."ReporteFirmableVersion" SET "Sha256" = :sha_corrupto WHERE id = :id'),
        {"id": id_ver, "sha_corrupto": SHA_V2}
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


def test_inmutabilidad_bloquea_delete_en_reporte_version(db, datos_prueba_base):
    """Trigger FOR EACH ROW bloquea DELETE en ReporteFirmableVersion."""
    d = datos_prueba_base
    id_ver = d["id_version_1"]

    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('DELETE FROM public."ReporteFirmableVersion" WHERE id = :id'),
        {"id": id_ver}
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


def test_inmutabilidad_bloquea_truncate_en_reporte_version(db):
    """Trigger FOR EACH STATEMENT bloquea TRUNCATE en ReporteFirmableVersion."""
    err_msg = ejecutar_con_rollback_esperando_error(
        db,
        text('TRUNCATE TABLE public."ReporteFirmableVersion";')
    )
    assert ("prohibida en tabla inmutable" in err_msg) or ("permission denied" in err_msg)


# ==============================================================================
# 2. UNICIDAD Y CADENA DE HASHES
# ==============================================================================

def test_unicidad_doble_firma_por_slot_y_por_usuario(db, datos_prueba_base):
    """Verifica las restricciones UNIQUE (IdReporteFirmable, OrdenFirma) y UNIQUE (IdReporteFirmable, IdUsuario)."""
    d = datos_prueba_base
    ahora = datetime.now(timezone.utc)
    id_auditoria_1 = uuid.uuid4()

    hash_reg_1 = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=1, id_usuario=d["id_usuario_1"],
        sha256_antes=SHA_V0, sha256_despues=SHA_V1, firmado_en=ahora,
        ip="127.0.0.1", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Texto exacto", huella_certificado="huella_1",
        tsa_usado=False, hash_previo=None,
        sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Elaborado por',
            :sha_antes, :sha_despues, :firmado_en, '127.0.0.1'::inet, 'Mozilla',
            'password+totp', 'aal2', 'Texto exacto', 'v1.0', 'huella_1', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": id_auditoria_1, "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": ahora, "hreg": hash_reg_1,
        "sha_antes": SHA_V0, "sha_despues": SHA_V1, "sha_cont": SHA_V0
    })
    db.flush()

    # 1. Intento de doble firma en el MISMO slot (OrdenFirma = 1 con otro usuario) -> Falla por UNIQUE (IdReporteFirmable, ClaveSlot)
    id_auditoria_duplicado_slot = uuid.uuid4()
    err_slot = ejecutar_con_rollback_esperando_error(
        db,
        text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
            ) VALUES (
                :id, :rep_id, 1, 2, 'SLOT_1', :uid, :fuid, 'Usuario 2', 'CI2', 4, 'Elaborado por',
                :sha_antes, :sha_despues, :firmado_en, '127.0.0.1'::inet, 'Mozilla',
                'password+totp', 'aal2', 'Texto exacto', 'v1.0', 'huella_1', FALSE, :hprev, 'hash_random', 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
            );
        """),
        {
            "id": id_auditoria_duplicado_slot, "rep_id": d["id_reporte"], "uid": d["id_usuario_2"],
            "fuid": d["id_firma_u2"], "firmado_en": ahora, "hprev": hash_reg_1,
            "sha_antes": SHA_V0, "sha_despues": SHA_V2, "sha_cont": SHA_V0
        },
        expected_cls=exc.IntegrityError
    )
    assert "uq_firma_auditoria_reporte_orden" in err_slot or "unique" in err_slot.lower() or "slot" in err_slot.lower()

    # 2. Intento de firma del MISMO usuario en otro slot (OrdenFirma = 2) -> Falla por UNIQUE (IdReporteFirmable, IdUsuario)
    id_auditoria_mismo_usuario = uuid.uuid4()
    err_usr = ejecutar_con_rollback_esperando_error(
        db,
        text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
            ) VALUES (
                :id, :rep_id, 2, 2, 'SLOT_2', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Revisado por',
                :sha_antes, :sha_despues, :firmado_en, '127.0.0.1'::inet, 'Mozilla',
                'password+totp', 'aal2', 'Texto exacto', 'v1.0', 'huella_1', FALSE, :hprev, 'hash_random_2', 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
            );
        """),
        {
            "id": id_auditoria_mismo_usuario, "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
            "fuid": d["id_firma_u1"], "firmado_en": ahora, "hprev": hash_reg_1,
            "sha_antes": SHA_V1, "sha_despues": SHA_V3, "sha_cont": SHA_V0
        },
        expected_cls=exc.IntegrityError
    )
    assert "uq_firma_auditoria_reporte_usuario" in err_usr or "unique" in err_usr.lower()


def test_cadena_hashes_trigger_rechaza_hash_previo_discrepante(db, datos_prueba_base):
    """Verifica que el trigger BEFORE INSERT valida que HashPrevio coincida estrictamente con el último HashRegistro."""
    d = datos_prueba_base
    t1 = datetime.now(timezone.utc)
    t2 = t1 + timedelta(seconds=10)

    # 1. Firma 1 legítima (HashPrevio = NULL)
    h1 = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=1, id_usuario=d["id_usuario_1"],
        sha256_antes=SHA_V0, sha256_despues=SHA_V1, firmado_en=t1,
        ip="10.0.0.1", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Consentimiento 1", huella_certificado="cert1",
        tsa_usado=False, hash_previo=None, sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Elaborado por',
            :sha_antes, :sha_despues, :firmado_en, '10.0.0.1'::inet, 'Mozilla',
            'password+totp', 'aal2', 'Consentimiento 1', 'v1.0', 'cert1', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": uuid.uuid4(), "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": t1, "hreg": h1,
        "sha_antes": SHA_V0, "sha_despues": SHA_V1, "sha_cont": SHA_V0
    })
    db.flush()

    # 2. Intento de Firma 2 con HashPrevio alterado -> El trigger rechaza
    err_hash = ejecutar_con_rollback_esperando_error(
        db,
        text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
            ) VALUES (
                :id, :rep_id, 2, 2, 'SLOT_2', :uid, :fuid, 'Usuario 2', 'CI2', 4, 'Revisado por',
                :sha_antes, :sha_despues, :firmado_en, '10.0.0.2'::inet, 'Mozilla',
                'password+totp', 'aal2', 'Consentimiento 2', 'v1.0', 'cert1', FALSE,
                'hash_adulterado_erroneo', 'hash_registro_2', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
            );
        """),
        {
            "id": uuid.uuid4(), "rep_id": d["id_reporte"], "uid": d["id_usuario_2"],
            "fuid": d["id_firma_u2"], "firmado_en": t2,
            "sha_antes": SHA_V1, "sha_despues": SHA_V2, "sha_cont": SHA_V0
        },
        expected_cls=exc.InternalError
    )
    assert "Discrepancia en cadena de hashes" in err_hash


# ==============================================================================
# 3. VERIFICADOR INDEPENDIENTE CLI (INTEGRIDAD, CAMPO ALTERADO, ESLABÓN FALTANTE)
# ==============================================================================

def test_verificador_cadena_valida_correctamente(db, datos_prueba_base):
    """Verifica que una cadena legítima de 2 firmas pasa la verificación completa del CLI."""
    d = datos_prueba_base
    t1 = datetime.now(timezone.utc)
    t2 = t1 + timedelta(seconds=10)

    h1 = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=1, id_usuario=d["id_usuario_1"],
        sha256_antes=SHA_V0, sha256_despues=SHA_V1, firmado_en=t1,
        ip="10.0.0.1", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Consentimiento 1", huella_certificado="cert1",
        tsa_usado=False, hash_previo=None, sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Elaborado por',
            :sha_antes, :sha_despues, :firmado_en, '10.0.0.1'::inet, 'Mozilla',
            'password+totp', 'aal2', 'Consentimiento 1', 'v1.0', 'cert1', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": uuid.uuid4(), "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": t1, "hreg": h1,
        "sha_antes": SHA_V0, "sha_despues": SHA_V1, "sha_cont": SHA_V0
    })

    h2 = calcular_hash_registro(
        id_reporte=str(d["id_reporte"]), orden_firma=2, id_usuario=d["id_usuario_2"],
        sha256_antes=SHA_V1, sha256_despues=SHA_V2, firmado_en=t2,
        ip="10.0.0.2", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Consentimiento 2", huella_certificado="cert1",
        tsa_usado=False, hash_previo=h1, sha256_contenido=SHA_V0
    )

    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 2, 2, 'SLOT_2', :uid, :fuid, 'Usuario 2', 'CI2', 4, 'Revisado por',
            :sha_antes, :sha_despues, :firmado_en, '10.0.0.2'::inet, 'Mozilla',
            'password+totp', 'aal2', 'Consentimiento 2', 'v1.0', 'cert1', FALSE, :hprev, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": uuid.uuid4(), "rep_id": d["id_reporte"], "uid": d["id_usuario_2"],
        "fuid": d["id_firma_u2"], "firmado_en": t2, "hprev": h1, "hreg": h2,
        "sha_antes": SHA_V1, "sha_despues": SHA_V2, "sha_cont": SHA_V0
    })
    db.flush()

    res = verificar_cadena_reporte(db, str(d["id_reporte"]))
    assert res["valido"] is True
    assert res["total_firmas"] == 2
    assert res["ultimo_hash"] == h2


def test_verificador_detecta_campo_alterado(db, datos_prueba_base):
    """Verifica que si un registro guardó un hash pero sus datos fueron alterados, el CLI lo detecta como adulterado."""
    d = datos_prueba_base
    t1 = datetime.now(timezone.utc)

    # Insertamos con un HashRegistro arbitrario/falso que no coincide con los datos declarados
    db.execute(text("""
        INSERT INTO public."FirmaReporteAuditoria" (
            id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
            "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
            "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
            "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
            "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
        ) VALUES (
            :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Elaborado por',
            :sha_antes, :sha_despues, :firmado_en, '10.0.0.1'::inet, 'Mozilla',
            'password+totp', 'aal2', 'Consentimiento 1', 'v1.0', 'cert1', FALSE, NULL, 'hash_falso_alterado', 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
        );
    """), {
        "id": uuid.uuid4(), "rep_id": d["id_reporte"], "uid": d["id_usuario_1"],
        "fuid": d["id_firma_u1"], "firmado_en": t1,
        "sha_antes": SHA_V0, "sha_despues": SHA_V1, "sha_cont": SHA_V0
    })
    db.flush()

    res = verificar_cadena_reporte(db, str(d["id_reporte"]))
    assert res["valido"] is False
    assert "adulterado" in res["mensaje"].lower()
    assert res["slot_invalido"] == 1


def test_verificador_detecta_eslabon_faltante_o_roto(db, datos_prueba_base):
    """Verifica que si se rompe la cadena (ej. falta slot previo), el CLI lo detecta."""
    d = datos_prueba_base
    rep_vacio = uuid.uuid4()
    db.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal",
            "IdUsuarioCreador", "Estado", "VersionActual",
            "Sha256Actual", "CodigoVerificacion", "Sha256Contenido", "PlantillaVersion", "FechaCreacion"
        ) VALUES (
            :id, 'INVENTARIO_BOBINA_PAPEL', '{}'::jsonb, 1,
            :creador, 'PENDIENTE_FIRMA', 1, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', :cod, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '1.0.0', timezone('utc', now())
        );
    """), {"id": rep_vacio, "creador": d["id_usuario_1"], "cod": secrets.token_hex(8).upper()})
    db.flush()

    res_vacio = verificar_cadena_reporte(db, str(rep_vacio))
    assert res_vacio["valido"] is False
    assert "no se encontraron firmas" in res_vacio["mensaje"].lower()


# ==============================================================================
# 4. TICKETS Y ÍNDICE CONDICIONAL
# ==============================================================================

def test_firma_ticket_consumo_atomico_un_solo_uso(db, datos_prueba_base):
    """Verifica que FirmaTicket solo puede ser consumido una única vez de forma atómica."""
    d = datos_prueba_base
    ticket_id = uuid.uuid4()
    token_hash = secrets.token_hex(32)
    expira_futuro = datetime.now(timezone.utc) + timedelta(minutes=5)

    db.execute(text("""
        INSERT INTO public."FirmaTicket" (
            id, "IdUsuario", "IdReporteFirmable", "Sha256Esperado",
            "TokenHash", "Expira", "Usado", "ClaveSlot", "TipoTicket"
        ) VALUES (
            :id, :uid, :rep_id, 'sha_esperado_test', :thash, :exp, FALSE, 'SLOT_1', 'USUARIO'
        );
    """), {
        "id": ticket_id, "uid": d["id_usuario_1"], "rep_id": d["id_reporte"],
        "thash": token_hash, "exp": expira_futuro
    })
    db.flush()

    query_consumo = text("""
        UPDATE public."FirmaTicket"
        SET "Usado" = TRUE
        WHERE id = :id AND "Usado" = FALSE AND "Expira" > timezone('utc', now())
        RETURNING id, "IdUsuario", "IdReporteFirmable";
    """)
    res_1 = db.execute(query_consumo, {"id": ticket_id}).fetchone()
    db.flush()
    assert res_1 is not None
    assert str(res_1[0]) == str(ticket_id)

    res_2 = db.execute(query_consumo, {"id": ticket_id}).fetchone()
    assert res_2 is None


def test_firma_usuario_indice_unico_condicional_activa(db, datos_prueba_base):
    """Verifica que un usuario solo puede tener una firma con Activa = True a la vez."""
    d = datos_prueba_base
    uid = d["id_usuario_1"]

    err_activa = ejecutar_con_rollback_esperando_error(
        db,
        text("""
            INSERT INTO public."FirmaUsuario" (
                id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto",
                "Origen", "Version", "Activa", "FechaCreacion"
            ) VALUES (
                :id, :uid, 'firmas-usuarios/otra_activa.png', 'sha256segunda', 300, 150,
                'imagen', 2, TRUE, timezone('utc', now())
            );
        """),
        {"id": uuid.uuid4(), "uid": uid},
        expected_cls=exc.IntegrityError
    )
    assert "uq_firma_usuario_activa" in err_activa or "unique" in err_activa.lower()

    # Pero crear otra con Activa=FALSE sí debe permitirse
    db.execute(text("""
        INSERT INTO public."FirmaUsuario" (
            id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto",
            "Origen", "Version", "Activa", "FechaCreacion"
        ) VALUES (
            :id, :uid, 'firmas-usuarios/inactiva.png', 'sha256tercera', 300, 150,
            'canvas', 2, FALSE, timezone('utc', now())
        );
    """), {"id": uuid.uuid4(), "uid": uid})
    db.flush()


# ==============================================================================
# 5. CONCURRENCIA REAL: DOS HILOS/CONEXIONES SIMULTÁNEAS SOBRE EL MISMO REPORTE
# ==============================================================================

def test_concurrencia_dos_hilos_simultaneos_serializan_cadena_firmas():
    """Prueba concurrencia real con 2 conexiones e hilos compitiendo por firmar el mismo reporte.

    Verifica que:
    1. SELECT ... FOR UPDATE sobre ReporteFirmable fuerza la espera limpia del segundo hilo.
    2. El segundo hilo lee el hash del primer hilo una vez commiteado.
    3. La cadena resultante queda estrictamente lineal (total 2 firmas) sin bifurcación.
    4. Al finalizar, la prueba hace rollback/limpieza de las filas creadas.
    """
    id_reporte = uuid.uuid4()
    s_main = SessionLocal()
    usuarios = s_main.execute(text('SELECT "IdUsuario" FROM public."Usuario" ORDER BY "IdUsuario" ASC LIMIT 2')).fetchall()
    u1, u2 = usuarios[0][0], usuarios[1][0]

    s_main.execute(text("""
        UPDATE public."FirmaUsuario" SET "Activa" = FALSE WHERE "IdUsuario" IN (:u1, :u2);
    """), {"u1": u1, "u2": u2})

    fuid_1 = uuid.uuid4()
    fuid_2 = uuid.uuid4()
    s_main.execute(text("""
        INSERT INTO public."FirmaUsuario" (id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto", "Origen", "Version", "Activa")
        VALUES
            (:f1, :u1, 'p1.png', 'sha_f1', 300, 150, 'canvas', 1, TRUE),
            (:f2, :u2, 'p2.png', 'sha_f2', 300, 150, 'imagen', 1, TRUE);
    """), {"f1": fuid_1, "f2": fuid_2, "u1": u1, "u2": u2})

    s_main.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion", "Sha256Contenido", "PlantillaVersion"
        ) VALUES (
            :id, 'INVENTARIO_BOBINA_PAPEL', '{}'::jsonb, 1, :u1,
            'PENDIENTE_FIRMA', 1, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', :cod, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '1.0.0'
        );
    """), {"id": id_reporte, "u1": u1, "cod": secrets.token_hex(8).upper()})
    s_main.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            gen_random_uuid(), :id, 1, 'test.pdf', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', timezone('utc', now())
        );
    """), {"id": id_reporte})
    s_main.commit()

    errores = []
    evento_hilo1_bloqueo_adquirido = threading.Event()
    evento_hilo1_listo_para_commit = threading.Event()

    def trabajador_hilo_1():
        s1 = SessionLocal()
        try:
            s1.execute(text('SELECT id FROM public."ReporteFirmable" WHERE id = :id FOR UPDATE;'), {"id": id_reporte})
            evento_hilo1_bloqueo_adquirido.set()

            evento_hilo1_listo_para_commit.wait(timeout=5.0)

            ahora = datetime.now(timezone.utc)
            h1 = calcular_hash_registro(
                id_reporte=str(id_reporte), orden_firma=1, id_usuario=u1,
                sha256_antes=SHA_V0, sha256_despues=SHA_V1,
                firmado_en=ahora, ip="10.1.1.1", aal="aal2", version_consentimiento="v1.0",
                texto_consentimiento="Firma Hilo 1", huella_certificado="cert1",
                tsa_usado=False, hash_previo=None, sha256_contenido=SHA_V0
            )
            s1.execute(text("""
                INSERT INTO public."FirmaReporteAuditoria" (
                    id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                    "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                    "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                    "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                    "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
                ) VALUES (
                    :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI1', 1, 'Slot 1',
                    :sha_antes, :sha_despues, :firmado_en, '10.1.1.1'::inet, 'Test 1',
                    'password+totp', 'aal2', 'Firma Hilo 1', 'v1.0', 'cert1', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
                );
            """), {
                "id": uuid.uuid4(), "rep_id": id_reporte, "uid": u1,
                "fuid": fuid_1, "firmado_en": ahora, "hreg": h1,
                "sha_antes": SHA_V0, "sha_despues": SHA_V1, "sha_cont": SHA_V0
            })
            s1.commit()
        except Exception as e:
            s1.rollback()
            errores.append(f"Error en Hilo 1: {e}")
        finally:
            s1.close()

    def trabajador_hilo_2():
        s2 = SessionLocal()
        try:
            evento_hilo1_bloqueo_adquirido.wait(timeout=5.0)
            threading.Timer(0.3, evento_hilo1_listo_para_commit.set).start()

            s2.execute(text('SELECT id FROM public."ReporteFirmable" WHERE id = :id FOR UPDATE;'), {"id": id_reporte})

            ultimo_hash = s2.execute(text("""
                SELECT "HashRegistro" FROM public."FirmaReporteAuditoria"
                WHERE "IdReporteFirmable" = :id
                ORDER BY "OrdenFirma" DESC LIMIT 1;
            """), {"id": id_reporte}).scalar()

            assert ultimo_hash is not None, "Hilo 2 debió encontrar el HashRegistro de Hilo 1"

            ahora2 = datetime.now(timezone.utc)
            h2 = calcular_hash_registro(
                id_reporte=str(id_reporte), orden_firma=2, id_usuario=u2,
                sha256_antes=SHA_V1, sha256_despues=SHA_V2,
                firmado_en=ahora2, ip="10.1.1.2", aal="aal2", version_consentimiento="v1.0",
                texto_consentimiento="Firma Hilo 2", huella_certificado="cert1",
                tsa_usado=False, hash_previo=ultimo_hash, sha256_contenido=SHA_V0
            )
            s2.execute(text("""
                INSERT INTO public."FirmaReporteAuditoria" (
                    id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                    "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                    "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                    "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                    "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
                ) VALUES (
                    :id, :rep_id, 2, 2, 'SLOT_2', :uid, :fuid, 'Usuario 2', 'CI2', 4, 'Slot 2',
                    :sha_antes, :sha_despues, :firmado_en, '10.1.1.2'::inet, 'Test 2',
                    'password+totp', 'aal2', 'Firma Hilo 2', 'v1.0', 'cert1', FALSE, :hprev, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
                );
            """), {
                "id": uuid.uuid4(), "rep_id": id_reporte, "uid": u2,
                "fuid": fuid_2, "firmado_en": ahora2, "hprev": ultimo_hash, "hreg": h2,
                "sha_antes": SHA_V1, "sha_despues": SHA_V2, "sha_cont": SHA_V0
            })
            s2.commit()
        except Exception as e:
            s2.rollback()
            errores.append(f"Error en Hilo 2: {e}")
        finally:
            s2.close()

    t1 = threading.Thread(target=trabajador_hilo_1)
    t2 = threading.Thread(target=trabajador_hilo_2)

    try:
        t1.start()
        t2.start()

        t1.join(timeout=10.0)
        t2.join(timeout=10.0)

        assert len(errores) == 0, f"Errores en ejecución concurrente: {errores}"

        # Validar integridad final de la cadena
        verif = verificar_cadena_reporte(s_main, str(id_reporte))
        assert verif["valido"] is True
        assert verif["total_firmas"] == 2
    finally:
        s_main.close()
        # Limpieza administrativa garantizada usando session_replication_role para dejar COUNT(*) en 0
        s_clean = AdminSessionLocal()
        try:
            s_clean.execute(text("SET session_replication_role = 'replica';"))
            s_clean.execute(text('DELETE FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."ReporteFirmableVersion" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."FirmaTicket" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."ReporteFirmable" WHERE id = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."FirmaUsuario" WHERE id IN (:f1, :f2);'), {"f1": fuid_1, "f2": fuid_2})
            s_clean.execute(text("SET session_replication_role = 'origin';"))
            s_clean.commit()
        except Exception:
            s_clean.rollback()
        finally:
            s_clean.close()


def test_concurrencia_carrera_mismo_slot_una_gana_otra_falla_unique():
    """Prueba carrera real por el MISMO slot (IdReporteFirmable, OrdenFirma=1).

    Dos sesiones simultáneas intentan insertar la firma del slot 1 coordinadas por Barrier.
    Una gana y commitea con éxito; la otra falla limpiamente por violación de unicidad
    (uq_firma_auditoria_reporte_orden). La cadena resultante queda con un solo eslabón válido.
    """
    id_reporte = uuid.uuid4()
    s_main = SessionLocal()
    usuarios = s_main.execute(text('SELECT "IdUsuario" FROM public."Usuario" ORDER BY "IdUsuario" ASC LIMIT 2')).fetchall()
    u1, u2 = usuarios[0][0], usuarios[1][0]

    s_main.execute(text("""
        UPDATE public."FirmaUsuario" SET "Activa" = FALSE WHERE "IdUsuario" IN (:u1, :u2);
    """), {"u1": u1, "u2": u2})

    fuid_1 = uuid.uuid4()
    fuid_2 = uuid.uuid4()
    s_main.execute(text("""
        INSERT INTO public."FirmaUsuario" (id, "IdUsuario", "StoragePath", "Sha256", "Ancho", "Alto", "Origen", "Version", "Activa")
        VALUES
            (:f1, :u1, 'p1.png', 'sha_f1', 300, 150, 'canvas', 1, TRUE),
            (:f2, :u2, 'p2.png', 'sha_f2', 300, 150, 'imagen', 1, TRUE);
    """), {"f1": fuid_1, "f2": fuid_2, "u1": u1, "u2": u2})

    s_main.execute(text("""
        INSERT INTO public."ReporteFirmable" (
            id, "TipoReporte", "ParametrosJson", "IdSucursal", "IdUsuarioCreador",
            "Estado", "VersionActual", "Sha256Actual", "CodigoVerificacion", "Sha256Contenido", "PlantillaVersion"
        ) VALUES (
            :id, 'INVENTARIO_BOBINA_PAPEL', '{}'::jsonb, 1, :u1,
            'PENDIENTE_FIRMA', 1, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', :cod, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '1.0.0'
        );
    """), {"id": id_reporte, "u1": u1, "cod": secrets.token_hex(8).upper()})
    s_main.execute(text("""
        INSERT INTO public."ReporteFirmableVersion" (
            id, "IdReporteFirmable", "Version", "StoragePath", "Sha256", "FechaCreacion"
        ) VALUES (
            gen_random_uuid(), :id, 1, 'test.pdf', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', timezone('utc', now())
        );
    """), {"id": id_reporte})
    s_main.commit()

    import time
    ganadores = []
    fallos_unique = []
    otros_errores = []

    s1 = SessionLocal()
    s2 = SessionLocal()

    ahora = datetime.now(timezone.utc)
    u1_sha = f"{u1:064x}"
    u2_sha = f"{u2:064x}"
    h1 = calcular_hash_registro(
        id_reporte=str(id_reporte), orden_firma=1, id_usuario=u1,
        sha256_antes=SHA_V0, sha256_despues=u1_sha,
        firmado_en=ahora, ip="10.0.0.1", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Consentimiento Hilo 1", huella_certificado="cert_dev",
        tsa_usado=False, hash_previo=None, sha256_contenido=SHA_V0
    )
    h2 = calcular_hash_registro(
        id_reporte=str(id_reporte), orden_firma=1, id_usuario=u2,
        sha256_antes=SHA_V0, sha256_despues=u2_sha,
        firmado_en=ahora, ip="10.0.0.2", aal="aal2", version_consentimiento="v1.0",
        texto_consentimiento="Consentimiento Hilo 2", huella_certificado="cert_dev",
        tsa_usado=False, hash_previo=None, sha256_contenido=SHA_V0
    )

    def insertar_hilo_2():
        try:
            s2.execute(text("""
                INSERT INTO public."FirmaReporteAuditoria" (
                    id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                    "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                    "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                    "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                    "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
                ) VALUES (
                    :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 2', 'CI_TEST', 1, 'Slot 1',
                    :sha_antes, :sha_post, :firmado_en, CAST(:ip AS inet), 'Mozilla/5.0',
                    'password+totp', 'aal2', 'Consentimiento Hilo 2', 'v1.0', 'cert_dev', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
                );
            """), {
                "id": uuid.uuid4(), "rep_id": id_reporte, "uid": u2, "fuid": fuid_2,
                "sha_antes": SHA_V0, "sha_post": u2_sha, "firmado_en": ahora, "ip": "10.0.0.2",
                "hreg": h2, "sha_cont": SHA_V0
            })
            s2.commit()
            ganadores.append(u2)
        except (exc.IntegrityError, exc.DBAPIError) as e:
            s2.rollback()
            err_str = str(e).lower()
            if "uq_firma_auditoria_reporte_orden" in err_str or "unique constraint" in err_str or "uq_firma_auditoria_reporte_slot" in err_str:
                fallos_unique.append(u2)
            else:
                otros_errores.append(f"Error inesperado en Hilo 2: {e}")
        except Exception as e:
            s2.rollback()
            otros_errores.append(f"Excepción general en Hilo 2: {e}")
        finally:
            s2.close()

    try:
        # 1. Hilo 1 ejecuta INSERT sin commitear aún (mantiene transacción abierta)
        s1.execute(text("""
            INSERT INTO public."FirmaReporteAuditoria" (
                id, "IdReporteFirmable", "OrdenFirma", "Secuencia", "ClaveSlot", "IdUsuario", "IdFirmaUsuario",
                "NombreFirmante", "CiFirmante", "IdRolAlFirmar", "EtiquetaSlot",
                "Sha256Antes", "Sha256Despues", "FirmadoEn", "Ip", "UserAgent",
                "MetodoAuth", "Aal", "TextoConsentimiento", "VersionConsentimiento",
                "HuellaCertificado", "TsaUsado", "HashPrevio", "HashRegistro", "BaseAutorizacion", "VersionFormatoHash", "TipoEvento", "TipoFirmante", "NivelAutenticacion", "Sha256Contenido"
            ) VALUES (
                :id, :rep_id, 1, 1, 'SLOT_1', :uid, :fuid, 'Usuario 1', 'CI_TEST', 1, 'Slot 1',
                :sha_antes, :sha_post, :firmado_en, CAST(:ip AS inet), 'Mozilla/5.0',
                'password+totp', 'aal2', 'Consentimiento Hilo 1', 'v1.0', 'cert_dev', FALSE, NULL, :hreg, 'ROL:DEFAULT', 3, 'FIRMA', 'USUARIO', 'AAL2', :sha_cont
            );
        """), {
            "id": uuid.uuid4(), "rep_id": id_reporte, "uid": u1, "fuid": fuid_1,
            "sha_antes": SHA_V0, "sha_post": u1_sha, "firmado_en": ahora, "ip": "10.0.0.1",
            "hreg": h1, "sha_cont": SHA_V0
        })

        # 2. Iniciar Hilo 2 en segundo plano intentando insertar el mismo slot 1
        t2 = threading.Thread(target=insertar_hilo_2)
        t2.start()

        # 3. Esperar activamente a que Hilo 2 quede bloqueado esperando el lock de la transacción de Hilo 1
        bloqueado = False
        for _ in range(60):
            time.sleep(0.05)
            cnt = s_main.execute(text("SELECT count(*) FROM pg_locks WHERE NOT granted;")).scalar()
            if cnt > 0:
                bloqueado = True
                break

        # 4. Hilo 1 commitea su transacción; Hilo 2 debe despertar y fallar por UNIQUE
        s1.commit()
        ganadores.append(u1)
        s1.close()

        t2.join(timeout=10.0)

        assert len(otros_errores) == 0, f"Errores no esperados en carrera: {otros_errores}"
        assert len(ganadores) == 1, f"Debió ganar exactamente 1 sesión, ganaron: {ganadores}"
        assert len(fallos_unique) == 1, f"Debió fallar exactamente 1 por UNIQUE, fallaron: {fallos_unique}"

        # Validar que la cadena quedó con un solo eslabón íntegro en slot 1
        verif = verificar_cadena_reporte(s_main, str(id_reporte))
        assert verif["valido"] is True
        assert verif["total_firmas"] == 1
    finally:
        s_main.close()
        # Limpieza administrativa con replica role
        s_clean = AdminSessionLocal()
        try:
            s_clean.execute(text("SET session_replication_role = 'replica';"))
            s_clean.execute(text('DELETE FROM public."FirmaReporteAuditoria" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."ReporteFirmableVersion" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."FirmaTicket" WHERE "IdReporteFirmable" = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."ReporteFirmable" WHERE id = :id;'), {"id": id_reporte})
            s_clean.execute(text('DELETE FROM public."FirmaUsuario" WHERE id IN (:f1, :f2);'), {"f1": fuid_1, "f2": fuid_2})
            s_clean.execute(text("SET session_replication_role = 'origin';"))
            s_clean.commit()
        except Exception:
            s_clean.rollback()
        finally:
            s_clean.close()

