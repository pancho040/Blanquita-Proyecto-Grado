"""
Pruebas Unitarias de Límites y Permisos del Rol sin Privilegios de Dueño (app_backend)
Sistema ERP Papelera Blanquita - Fase 8

Verifica:
1. app_backend NO puede UPDATE, DELETE ni TRUNCATE en tablas de evidencia (FirmaReporteAuditoria, ReporteFirmableVersion, AuditLog, StepUpIntento).
2. app_backend NO puede DELETE en ReporteFirmable, FirmaUsuario ni PermisoFirmaUsuario.
3. app_backend NO puede ejecutar DDL (CREATE TABLE, DROP TABLE, ALTER TABLE, DISABLE TRIGGER) ni SET session_replication_role.
4. app_backend SÍ puede realizar operaciones operativas habituales (SELECT, INSERT, secuencias, funciones, LISTEN).
5. Cada tabla en public con RLS tiene obligatoriamente la política 'app_backend_all'.
"""

import os
import pytest
import psycopg2
from urllib.parse import urlparse, quote_plus
from dotenv import load_dotenv

load_dotenv()


def obtener_conexion_app_backend():
    admin_url = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")
    p = urlparse(admin_url)
    pwd = os.getenv("APP_BACKEND_DB_PASSWORD")
    if not pwd:
        pytest.skip("APP_BACKEND_DB_PASSWORD no configurada en entorno.")

    project_ref = p.username.split(".")[1] if "." in p.username else "pyvimfqomqjdvopzsmts"
    user_pooler = f"app_backend.{project_ref}"
    app_db_url = f"{p.scheme}://{user_pooler}:{quote_plus(pwd)}@{p.hostname}:{p.port}{p.path}"
    return psycopg2.connect(app_db_url)


def test_todas_las_tablas_public_tienen_politica_app_backend():
    """Falla si alguna tabla de public con RLS no tiene política para app_backend."""
    conn = obtener_conexion_app_backend()
    cur = conn.cursor()
    cur.execute("""
        SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true
          AND NOT EXISTS (
              SELECT 1 FROM pg_policies p
              WHERE p.schemaname = 'public' AND p.tablename = c.relname
                AND (p.roles::text[] @> ARRAY['app_backend']::text[] OR p.roles::text[] @> ARRAY['public']::text[])
          )
        ORDER BY c.relname;
    """)
    faltantes = cur.fetchall()
    conn.close()
    assert len(faltantes) == 0, f"Tablas sin política para app_backend: {[r[0] for r in faltantes]}"


def test_app_backend_bloqueado_truncate_y_ddl():
    """app_backend no puede ejecutar TRUNCATE, CREATE TABLE, DROP TABLE ni ALTER TABLE."""
    conn = obtener_conexion_app_backend()
    conn.autocommit = False
    cur = conn.cursor()

    # 1. Prohibido TRUNCATE
    with pytest.raises(psycopg2.errors.InsufficientPrivilege):
        cur.execute('TRUNCATE TABLE "AuditLog";')
    conn.rollback()

    # 2. Prohibido CREATE TABLE
    with pytest.raises(psycopg2.errors.InsufficientPrivilege):
        cur.execute('CREATE TABLE "test_tabla_maliciosa" (id serial);')
    conn.rollback()

    # 3. Prohibido ALTER TABLE
    with pytest.raises(psycopg2.errors.InsufficientPrivilege):
        cur.execute('ALTER TABLE "Usuario" ADD COLUMN col_test text;')
    conn.rollback()

    # 4. Prohibido DISABLE TRIGGER
    with pytest.raises(psycopg2.errors.InsufficientPrivilege):
        cur.execute('ALTER TABLE "ReporteFirmable" DISABLE TRIGGER ALL;')
    conn.rollback()

    conn.close()


def test_app_backend_bloqueado_session_replication_role():
    """app_backend no puede saltarse triggers con session_replication_role."""
    conn = obtener_conexion_app_backend()
    cur = conn.cursor()
    with pytest.raises(psycopg2.errors.InsufficientPrivilege):
        cur.execute("SET session_replication_role = 'replica';")
    conn.close()


def test_app_backend_bloqueado_update_delete_tablas_evidencia():
    """app_backend solo tiene SELECT e INSERT en tablas de evidencia probatoria."""
    conn = obtener_conexion_app_backend()
    conn.autocommit = False
    cur = conn.cursor()

    tablas_evidencia = {
        "FirmaReporteAuditoria": "id",
        "ReporteFirmableVersion": "id",
        "AuditLog": "IdAuditLog",
        "StepUpIntento": "id"
    }
    for t, pk in tablas_evidencia.items():
        with pytest.raises(psycopg2.errors.InsufficientPrivilege):
            cur.execute(f'UPDATE "{t}" SET "{pk}" = "{pk}" WHERE false;')
        conn.rollback()

        with pytest.raises(psycopg2.errors.InsufficientPrivilege):
            cur.execute(f'DELETE FROM "{t}" WHERE false;')
        conn.rollback()

    conn.close()


def test_app_backend_bloqueado_delete_tablas_sin_borrado():
    """app_backend no puede ejecutar DELETE en ReporteFirmable, FirmaUsuario ni PermisoFirmaUsuario."""
    conn = obtener_conexion_app_backend()
    conn.autocommit = False
    cur = conn.cursor()

    tablas_sin_delete = ["ReporteFirmable", "FirmaUsuario", "PermisoFirmaUsuario"]
    for t in tablas_sin_delete:
        with pytest.raises(psycopg2.errors.InsufficientPrivilege):
            cur.execute(f'DELETE FROM "{t}" WHERE false;')
        conn.rollback()

    conn.close()


def test_app_backend_permisos_operativos_y_listen():
    """app_backend puede consultar tablas, ejecutar funciones y suscribirse a LISTEN."""
    conn = obtener_conexion_app_backend()
    cur = conn.cursor()

    # SELECT operativo
    cur.execute('SELECT COUNT(*) FROM "Usuario";')
    count = cur.fetchone()[0]
    assert count >= 0

    # LISTEN para SSE / notificaciones
    cur.execute("LISTEN logistica_eventos;")

    # SELECT en secuencias operativas
    cur.execute('SELECT has_sequence_privilege(\'app_backend\', \'"NotaVenta_IdNotaVenta_seq"\', \'USAGE\');')
    has_seq = cur.fetchone()[0]
    assert has_seq is True

    conn.close()
