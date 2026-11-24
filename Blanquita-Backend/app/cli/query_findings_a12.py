import psycopg2
import os
from dotenv import load_dotenv

load_dotenv()
conn = psycopg2.connect(os.getenv("DATABASE_URL"))
cur = conn.cursor()

print("=== 1. ROLES Y CONTEO DE USUARIOS ACTIVOS ===")
cur.execute("""
    SELECT r."IdRol", r."NombreRol", COUNT(u."IdUsuario") as activos
    FROM public."Rol" r
    LEFT JOIN public."Usuario" u ON u."IdRol" = r."IdRol" AND u."IdEstadoUsuario" = 1
    GROUP BY r."IdRol", r."NombreRol"
    ORDER BY r."IdRol";
""")
for r in cur.fetchall():
    print(f"Rol {r[0]}: {r[1]} -> {r[2]} usuarios activos (Estado 1)")

print("\n=== 2. ISADMIN EN USUARIO ===")
cur.execute("""
    SELECT "IdUsuario", "PrimerNombre", "ApellidoPaterno", "IdRol", "IsAdmin", "IdEstadoUsuario"
    FROM public."Usuario"
    WHERE "IsAdmin" = true;
""")
for u in cur.fetchall():
    print(f"Usuario {u[0]}: {u[1]} {u[2]} (Rol {u[3]}), IsAdmin={u[4]}, IdEstadoUsuario={u[5]}")

print("\n=== 3. TABLAS DE SOLICITUD DE DESPACHO / CARGA ===")
cur.execute("""
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND (tablename ILIKE '%solicitud%' OR tablename ILIKE '%despacho%' OR tablename ILIKE '%envio%')
    ORDER BY tablename;
""")
for t in cur.fetchall():
    print(t[0])

print("\n=== 4. SISTEMA DE PERMISOS PREVIO ===")
cur.execute("""
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename ILIKE '%permiso%'
    ORDER BY tablename;
""")
for t in cur.fetchall():
    print(t[0])

conn.close()
