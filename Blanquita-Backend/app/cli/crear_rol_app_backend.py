"""
Script Idempotente para Creación y Configuración del Rol de Base de Datos sin Privilegios de Dueño (app_backend)
Sistema ERP Papelera Blanquita - Fase 8 / Producción Interna

Privilegios de app_backend:
- LOGIN, NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE
- USAGE sobre esquema public
- EXECUTE sobre funciones de public
- USAGE, SELECT sobre secuencias de public
- SELECT, INSERT, UPDATE, DELETE sobre tablas operativas (sin TRUNCATE)
- Evidencia (FirmaReporteAuditoria, ReporteFirmableVersion, AuditLog, StepUpIntento): SOLO SELECT e INSERT
- Sin DELETE en ReporteFirmable, FirmaUsuario, PermisoFirmaUsuario
- Política RLS 'app_backend_all' TO app_backend en cada tabla con RLS habilitado
- ALTER DEFAULT PRIVILEGES para tablas, secuencias y funciones futuras
"""

import os
import sys
import secrets
import string
import psycopg2
from psycopg2 import sql
from dotenv import load_dotenv

# Cargar variables de entorno
load_dotenv()

def obtener_password():
    pwd = os.getenv("APP_BACKEND_DB_PASSWORD")
    if not pwd:
        # Generar contraseña segura de 32 caracteres (alfanumérico sin caracteres conflictivos de URI)
        alphabet = string.ascii_letters + string.digits + "_-"
        pwd = "".join(secrets.choice(alphabet) for _ in range(32))
        # Guardar en .env de forma segura sin imprimirla a stdout
        env_path = os.path.join(os.path.dirname(__file__), "..", "..", ".env")
        if os.path.exists(env_path):
            with open(env_path, "a", encoding="utf-8") as f:
                f.write(f"\nAPP_BACKEND_DB_PASSWORD={pwd}\n")
            print("APP_BACKEND_DB_PASSWORD generada y guardada en .env.")
        else:
            print("AVISO: No se encontró .env, la contraseña generada solo existirá en memoria.")
    return pwd

def main():
    admin_db_url = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")
    if not admin_db_url:
        print("ERROR: DATABASE_URL o DATABASE_URL_ADMIN no está definida.", file=sys.stderr)
        sys.exit(1)

    password = obtener_password()

    print("Conectando a PostgreSQL con rol administrador...")
    conn = psycopg2.connect(admin_db_url)
    conn.autocommit = True
    cur = conn.cursor()

    try:
        # 1. Crear o actualizar rol app_backend
        cur.execute("SELECT 1 FROM pg_roles WHERE rolname = 'app_backend';")
        exists = cur.fetchone()
        if not exists:
            print("Creando rol app_backend...")
            cur.execute(
                sql.SQL("CREATE ROLE app_backend WITH LOGIN PASSWORD %s NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;"),
                [password]
            )
        else:
            print("Actualizando rol app_backend...")
            cur.execute(
                sql.SQL("ALTER ROLE app_backend WITH LOGIN PASSWORD %s NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;"),
                [password]
            )

        # 2. Privilegios de esquema y secuencias
        print("Otorgando USAGE sobre public, secuencias y funciones...")
        cur.execute("GRANT USAGE ON SCHEMA public TO app_backend;")
        cur.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_backend;")
        cur.execute("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO app_backend;")

        # 3. Permisos en tablas operativas
        print("Otorgando SELECT, INSERT, UPDATE, DELETE sobre tablas públicas...")
        cur.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_backend;")

        # 4. Restringir tablas de evidencia (SOLO SELECT e INSERT)
        tablas_evidencia = ["FirmaReporteAuditoria", "ReporteFirmableVersion", "AuditLog", "StepUpIntento"]
        print("Asegurando tablas de evidencia solo con SELECT e INSERT...")
        for t in tablas_evidencia:
            cur.execute(sql.SQL('REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.{} FROM app_backend;').format(sql.Identifier(t)))
            cur.execute(sql.SQL('GRANT SELECT, INSERT ON TABLE public.{} TO app_backend;').format(sql.Identifier(t)))

        # 5. Sin DELETE en tablas de firma/permisos congelados
        tablas_sin_delete = ["ReporteFirmable", "FirmaUsuario", "PermisoFirmaUsuario"]
        print("Revocando DELETE en tablas sin borrado...")
        for t in tablas_sin_delete:
            cur.execute(sql.SQL('REVOKE DELETE, TRUNCATE ON TABLE public.{} FROM app_backend;').format(sql.Identifier(t)))

        # 6. Políticas RLS app_backend_all
        print("Configurando políticas RLS 'app_backend_all' para tablas con RLS...")
        cur.execute("""
            SELECT c.relname
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true
            ORDER BY c.relname;
        """)
        tablas_rls = [row[0] for row in cur.fetchall()]
        for t in tablas_rls:
            cur.execute(sql.SQL('DROP POLICY IF EXISTS app_backend_all ON public.{};').format(sql.Identifier(t)))
            cur.execute(sql.SQL(
                'CREATE POLICY app_backend_all ON public.{} TO app_backend USING (true) WITH CHECK (true);'
            ).format(sql.Identifier(t)))
        print(f"Políticas RLS configuradas en {len(tablas_rls)} tablas.")

        # 7. Default privileges para tablas futuras
        print("Configurando ALTER DEFAULT PRIVILEGES...")
        cur.execute("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_backend;")
        cur.execute("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_backend;")
        cur.execute("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app_backend;")

        print("Configuración de rol app_backend completada exitosamente.")

    finally:
        cur.close()
        conn.close()

if __name__ == "__main__":
    main()
