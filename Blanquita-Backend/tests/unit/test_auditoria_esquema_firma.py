"""
Test de pytest para auditar el contrato estricto de esquema de firma digital (Fase 8.1).
Invoca app/cli/auditar_esquema_firma.py y verifica código de retorno 0.
"""

import sys
import os
import subprocess
import pytest


def test_auditoria_esquema_firma_cli():
    cli_path = os.path.join(os.path.dirname(__file__), "..", "..", "app", "cli", "auditar_esquema_firma.py")
    res = subprocess.run([sys.executable, cli_path], capture_output=True, text=True)
    print(res.stdout)
    assert res.returncode == 0, f"La auditoría de esquema falló con código {res.returncode}:\n{res.stdout}\n{res.stderr}"
    assert "0 REGLAS CON FALLA" in res.stdout
    assert "53 REGLAS OK" in res.stdout
