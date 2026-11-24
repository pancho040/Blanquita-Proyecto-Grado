import os
import re

pattern = re.compile(r'(UPDATE\s+"?(?:NotaVenta|DetalleNotaVenta)"?|DELETE\s+FROM\s+"?(?:NotaVenta|DetalleNotaVenta)"?|NotaVenta.*\.update|DetalleNotaVenta.*\.update)', re.IGNORECASE)

print("=== BUSCANDO TODAS LAS RUTAS/SERVICIOS QUE MODIFICAN O ANULAN NotaVenta O DetalleNotaVenta ===")
matches = []
for root, _, files in os.walk("app"):
    for f in files:
        if f.endswith(".py"):
            p = os.path.join(root, f)
            with open(p, "r", encoding="utf-8", errors="ignore") as fh:
                for idx, line in enumerate(fh, 1):
                    if pattern.search(line):
                        matches.append((p, idx, line.strip()))

for p, idx, line in matches:
    print(f"{p}:{idx} -> {line}")
