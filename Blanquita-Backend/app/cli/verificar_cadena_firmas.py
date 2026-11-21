"""Utilidad CLI y módulo para cálculo y verificación de la cadena de hashes de firmas de reportes.

SERIALIZACIÓN CANÓNICA:
Para garantizar que el HashRegistro sea reproducible e inmune a discrepancias de formato,
se serializa como una cadena delimitada por el caracter '|' en codificación UTF-8:
    IdReporteFirmable|OrdenFirma|IdUsuario|Sha256Antes|Sha256Despues|FirmadoEn_ISO_UTC|Ip|Aal|VersionConsentimiento|TextoConsentimiento|HuellaCertificado|TsaUsado|HashPrevio

Reglas:
- Timestamps: ISO-8601 en UTC con precisión de segundos (YYYY-MM-DDTHH:MM:SSZ).
- Booleans: 'true' o 'false' en minúsculas.
- Valores nulos (HashPrevio en orden 1): cadena vacía "".
- Algoritmo criptográfico: SHA-256 en hexadecimal en minúsculas (64 caracteres).

Uso CLI:
    python app/cli/verificar_cadena_firmas.py <id_reporte_uuid>
"""
import sys
import hashlib
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any


def calcular_hash_registro(
    id_reporte: str,
    orden_firma: int,
    id_usuario: int,
    sha256_antes: str,
    sha256_despues: str,
    firmado_en: datetime,
    ip: str,
    aal: str,
    version_consentimiento: str,
    texto_consentimiento: str,
    huella_certificado: str,
    tsa_usado: bool,
    hash_previo: Optional[str]
) -> str:
    """Calcula el hash SHA-256 canónico de un registro de firma."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)

    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")
    tsa_str = "true" if tsa_usado else "false"
    hash_previo_str = hash_previo or ""
    # Normalizar IP removiendo máscara CIDR (/32 o /128) si viene del tipo inet de Postgres
    ip_canonico = str(ip).split("/")[0].strip()

    componentes = [
        str(id_reporte).lower().strip(),
        str(orden_firma),
        str(id_usuario),
        str(sha256_antes).lower().strip(),
        str(sha256_despues).lower().strip(),
        fecha_iso,
        ip_canonico,
        str(aal).strip(),
        str(version_consentimiento).strip(),
        str(texto_consentimiento).strip(),
        str(huella_certificado).lower().strip(),
        tsa_str,
        hash_previo_str.lower().strip()
    ]

    payload_canonico = "|".join(componentes)
    return hashlib.sha256(payload_canonico.encode("utf-8")).hexdigest()


def verificar_cadena_reporte(db_session, id_reporte: str) -> Dict[str, Any]:
    """Verifica la integridad criptográfica de la cadena de firmas de un reporte."""
    from sqlalchemy import text

    sql = text("""
        SELECT
            id, "IdReporteFirmable", "OrdenFirma", "IdUsuario",
            "Sha256Antes", "Sha256Despues", "FirmadoEn",
            host("Ip") as "Ip", "Aal", "VersionConsentimiento",
            "TextoConsentimiento", "HuellaCertificado", "TsaUsado",
            "HashPrevio", "HashRegistro"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id_rep
        ORDER BY "OrdenFirma" ASC;
    """)

    filas = db_session.execute(sql, {"id_rep": id_reporte}).mappings().fetchall()

    if not filas:
        return {
            "valido": False,
            "mensaje": f"No se encontraron firmas para el reporte {id_reporte}",
            "total_firmas": 0
        }

    hash_esperado_previo = None

    for i, fila in enumerate(filas):
        orden = fila["OrdenFirma"]
        # 1. Verificar enlace con el hash anterior
        if orden == 1:
            if fila["HashPrevio"] is not None:
                return {
                    "valido": False,
                    "mensaje": f"Firma slot 1 debe tener HashPrevio NULL, pero tiene {fila['HashPrevio']}",
                    "slot_invalido": orden
                }
        else:
            if fila["HashPrevio"] != hash_esperado_previo:
                return {
                    "valido": False,
                    "mensaje": f"Rotura de cadena en slot {orden}: HashPrevio ({fila['HashPrevio']}) != HashRegistro anterior ({hash_esperado_previo})",
                    "slot_invalido": orden
                }

        # 2. Recalcular el hash del registro
        hash_recalculado = calcular_hash_registro(
            id_reporte=str(fila["IdReporteFirmable"]),
            orden_firma=fila["OrdenFirma"],
            id_usuario=fila["IdUsuario"],
            sha256_antes=fila["Sha256Antes"],
            sha256_despues=fila["Sha256Despues"],
            firmado_en=fila["FirmadoEn"],
            ip=fila["Ip"],
            aal=fila["Aal"],
            version_consentimiento=fila["VersionConsentimiento"],
            texto_consentimiento=fila["TextoConsentimiento"],
            huella_certificado=fila["HuellaCertificado"],
            tsa_usado=fila["TsaUsado"],
            hash_previo=fila["HashPrevio"]
        )

        if hash_recalculado != fila["HashRegistro"]:
            return {
                "valido": False,
                "mensaje": f"Hash de registro adulterado en slot {orden}: calculado {hash_recalculado} != guardado {fila['HashRegistro']}",
                "slot_invalido": orden
            }

        hash_esperado_previo = fila["HashRegistro"]

    return {
        "valido": True,
        "mensaje": f"Cadena de firmas íntegra y verificada ({len(filas)} firma(s)).",
        "total_firmas": len(filas),
        "ultimo_hash": hash_esperado_previo
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Uso: python app/cli/verificar_cadena_firmas.py <id_reporte_uuid>")
        sys.exit(1)

    import os
    from dotenv import load_dotenv
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    load_dotenv()
    engine = create_engine(os.getenv("DATABASE_URL"))
    Session = sessionmaker(bind=engine)
    session = Session()

    reporte_id = sys.argv[1]
    resultado = verificar_cadena_reporte(session, reporte_id)
    session.close()

    if resultado["valido"]:
        print(f"✓ {resultado['mensaje']}")
        sys.exit(0)
    else:
        print(f"✗ ERROR DE INTEGRIDAD: {resultado['mensaje']}")
        sys.exit(1)
