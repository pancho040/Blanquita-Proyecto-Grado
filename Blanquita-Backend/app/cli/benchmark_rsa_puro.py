"""Micro-benchmark de firma RSA 3072 puro fuera de pyHanko (500 muestras)."""
import time
import os
import sys
import statistics
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives import hashes

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))
from app.Services.Firma.CertificadoService import CertificadoService

# Obtener clave RSA del CertificadoService real
try:
    cert_svc = CertificadoService.obtener_instancia()
    priv_key = cert_svc._private_key
except Exception:
    # Si no estuviese cargado, generar RSA 3072 para microbenchmark
    priv_key = rsa.generate_private_key(public_exponent=65537, key_size=3072)

datos_hash = os.urandom(32)  # Digest SHA-256 típico
pad = padding.PKCS1v15()
hash_algo = hashes.SHA256()

# Precalentamiento
for _ in range(20):
    priv_key.sign(datos_hash, pad, hash_algo)

muestras_ms = []
n_iteraciones = 500

for _ in range(n_iteraciones):
    t0 = time.perf_counter()
    sig = priv_key.sign(datos_hash, pad, hash_algo)
    t1 = time.perf_counter()
    muestras_ms.append((t1 - t0) * 1000.0)

muestras_ms.sort()
def calc_percentile(data, pct):
    k = (len(data) - 1) * (pct / 100.0)
    f = int(k)
    c = min(f + 1, len(data) - 1)
    d = k - f
    return data[f] + (data[c] - data[f]) * d

p50 = calc_percentile(muestras_ms, 50)
p95 = calc_percentile(muestras_ms, 95)
p99 = calc_percentile(muestras_ms, 99)
media = statistics.mean(muestras_ms)
minimo = min(muestras_ms)
maximo = max(muestras_ms)

print(f"=== MICRO-BENCHMARK RSA 3072 (cryptography puro, {n_iteraciones} muestras) ===")
print(f"p50:  {p50:.3f} ms")
print(f"p95:  {p95:.3f} ms")
print(f"p99:  {p99:.3f} ms")
print(f"media: {media:.3f} ms (min: {minimo:.3f} ms, max: {maximo:.3f} ms)")

