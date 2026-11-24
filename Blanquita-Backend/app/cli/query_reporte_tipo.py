import os
import sys
import psycopg2
from dotenv import load_dotenv

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
load_dotenv(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))

DB_URL = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")

def main():
    conn = psycopg2.connect(DB_URL)
    cur = conn.cursor()
    cur.execute('SELECT "TipoReporte", "Activo" FROM public."ReporteTipo" ORDER BY 1;')
    rows = cur.fetchall()
    print('SELECT "TipoReporte","Activo" FROM "ReporteTipo" ORDER BY 1;')
    print("TipoReporte | Activo")
    print("-" * 35)
    for r in rows:
        print(f"{r[0]} | {r[1]}")
    cur.close()
    conn.close()

if __name__ == "__main__":
    main()
