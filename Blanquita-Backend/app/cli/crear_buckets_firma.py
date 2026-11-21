"""Comando CLI para crear de forma idempotente los buckets privados de firmas y reportes.

Buckets creados:
- "firmas-usuarios": Privado, almacenamiento permanente de firmas de usuarios (PNG/JPEG).
- "reportes-firmados": Privado, almacenamiento permanente de reportes PDF firmados (sin ciclo de expiración).

Uso:
    python app/cli/crear_buckets_firma.py
"""
import os
import sys
import httpx
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").rstrip("/")
SUPABASE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""

if not SUPABASE_URL or not SUPABASE_KEY:
    print("Error: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son requeridos en el entorno.")
    sys.exit(1)

BUCKETS_A_CREAR = [
    {
        "id": "firmas-usuarios",
        "name": "firmas-usuarios",
        "public": False,
        "file_size_limit": 5242880,  # 5 MB
        "allowed_mime_types": ["image/png", "image/jpeg"]
    },
    {
        "id": "reportes-firmados",
        "name": "reportes-firmados",
        "public": False,
        "file_size_limit": 20971520,  # 20 MB
        "allowed_mime_types": ["application/pdf"]
    }
]


def asegurar_buckets():
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json"
    }

    client = httpx.Client(timeout=15.0)

    # 1. Listar buckets existentes
    url_list = f"{SUPABASE_URL}/storage/v1/bucket"
    try:
        resp = client.get(url_list, headers=headers)
        if resp.status_code != 200:
            print(f"Error consultando buckets existentes: {resp.status_code} - {resp.text}")
            return False
        existentes = {b["id"] for b in resp.json()}
    except Exception as e:
        print(f"Excepción consultando buckets: {e}")
        return False

    # 2. Crear o actualizar los buckets
    for b in BUCKETS_A_CREAR:
        bid = b["id"]
        if bid in existentes:
            # Actualizar configuración idempotentemente (mime_types, file_size_limit, public)
            try:
                r_update = client.put(
                    f"{url_list}/{bid}",
                    headers=headers,
                    json={
                        "public": b["public"],
                        "file_size_limit": b["file_size_limit"],
                        "allowed_mime_types": b["allowed_mime_types"]
                    }
                )
                if r_update.status_code in (200, 204):
                    print(f"✓ Bucket '{bid}' actualizado correctamente con restricciones: {b['allowed_mime_types']}.")
                else:
                    print(f"✓ Bucket '{bid}' ya existe (PUT {r_update.status_code}: {r_update.text}).")
            except Exception as e:
                print(f"✓ Bucket '{bid}' ya existe (error al actualizar PUT: {e}).")
            continue

        try:
            r_create = client.post(url_list, headers=headers, json=b)
            if r_create.status_code in (200, 201):
                print(f"✓ Bucket '{bid}' creado exitosamente (Privado, permanente).")
            elif r_create.status_code == 409 or "already exists" in r_create.text.lower():
                print(f"✓ Bucket '{bid}' ya existía en Storage.")
            else:
                print(f"✗ Error al crear bucket '{bid}': {r_create.status_code} - {r_create.text}")
        except Exception as e:
            print(f"✗ Excepción al crear bucket '{bid}': {e}")

    return True


if __name__ == "__main__":
    exito = asegurar_buckets()
    sys.exit(0 if exito else 1)
