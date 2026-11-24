import os
import sys
import psycopg2
from urllib.parse import urlparse, quote_plus
from dotenv import load_dotenv

load_dotenv()

admin_url = os.getenv("DATABASE_URL")
p = urlparse(admin_url)
pwd = os.getenv("APP_BACKEND_DB_PASSWORD")

# Formato Supabase pooler: app_backend.<project_ref>
project_ref = p.username.split(".")[1] if "." in p.username else "pyvimfqomqjdvopzsmts"
user_pooler = f"app_backend.{project_ref}"
app_db_url_pooler = f"{p.scheme}://{user_pooler}:{quote_plus(pwd)}@{p.hostname}:{p.port}{p.path}"

print(f"Probando conexión con {user_pooler} vía pooler ({p.hostname}:{p.port})...")
try:
    conn = psycopg2.connect(app_db_url_pooler)
    cur = conn.cursor()
    cur.execute("SELECT current_user, session_user;")
    print("Conectado vía pooler:", cur.fetchall())
    cur.execute('SELECT COUNT(*) FROM "Usuario";')
    print('Conteo de Usuario:', cur.fetchone()[0])
    cur.close()
    conn.close()
except Exception as e:
    print("Error pooler:", e)

# Probar también directo si host directo está disponible (db.<ref>.supabase.co:5432)
direct_host = f"db.{project_ref}.supabase.co"
app_db_url_direct = f"postgresql://app_backend:{quote_plus(pwd)}@{direct_host}:5432/postgres"
print(f"\nProbando conexión directa con app_backend ({direct_host}:5432)...")
try:
    conn = psycopg2.connect(app_db_url_direct)
    cur = conn.cursor()
    cur.execute("SELECT current_user, session_user;")
    print("Conectado vía directo:", cur.fetchall())
    cur.close()
    conn.close()
except Exception as e:
    print("Error directo:", e)
