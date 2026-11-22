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


def calcular_hash_registro_v1(
    id_reporte: str,
    orden_firma: int,
    id_usuario: Optional[int],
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
    """Calcula el hash SHA-256 canónico formato v1 (Fase 1)."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)

    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")
    tsa_str = "true" if tsa_usado else "false"
    hash_previo_str = hash_previo or ""
    ip_canonico = str(ip).split("/")[0].strip()

    componentes = [
        str(id_reporte).lower().strip(),
        str(orden_firma),
        str(id_usuario or ""),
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


def calcular_hash_registro_v2(
    id_reporte: str,
    secuencia: int,
    clave_slot: str,
    id_usuario: Optional[int],
    tipo_firmante: str,
    nivel_autenticacion: str,
    sha256_antes: str,
    sha256_despues: str,
    firmado_en: datetime,
    ip: str,
    version_consentimiento: str,
    texto_consentimiento: str,
    huella_certificado: str,
    tsa_usado: bool,
    hash_previo: Optional[str]
) -> str:
    """Calcula el hash SHA-256 canónico formato v2 (Fase 3: slots, firmantes externos y niveles)."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)

    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")
    tsa_str = "true" if tsa_usado else "false"
    hash_previo_str = hash_previo or ""
    ip_canonico = str(ip).split("/")[0].strip()
    id_usuario_str = str(id_usuario) if id_usuario is not None else "EXTERNO"

    componentes = [
        "v2",
        str(id_reporte).lower().strip(),
        str(secuencia),
        str(clave_slot).upper().strip(),
        str(tipo_firmante).upper().strip(),
        id_usuario_str,
        str(nivel_autenticacion).upper().strip(),
        str(sha256_antes).lower().strip(),
        str(sha256_despues).lower().strip(),
        fecha_iso,
        ip_canonico,
        str(version_consentimiento).strip(),
        str(texto_consentimiento).strip(),
        str(huella_certificado).lower().strip(),
        tsa_str,
        hash_previo_str.lower().strip()
    ]

    payload_canonico = "|".join(componentes)
    return hashlib.sha256(payload_canonico.encode("utf-8")).hexdigest()


def calcular_hash_registro(
    id_reporte: str,
    orden_firma: int,
    id_usuario: Optional[int],
    sha256_antes: str,
    sha256_despues: str,
    firmado_en: datetime,
    ip: str,
    aal: str,
    version_consentimiento: str,
    texto_consentimiento: str,
    huella_certificado: str,
    tsa_usado: bool,
    hash_previo: Optional[str],
    version_formato: int = 2,
    secuencia: Optional[int] = None,
    clave_slot: Optional[str] = None,
    tipo_firmante: Optional[str] = None
) -> str:
    """Calcula el hash canónico delegando a v1 o v2 según la versión de formato."""
    if version_formato == 1:
        return calcular_hash_registro_v1(
            id_reporte=id_reporte,
            orden_firma=orden_firma,
            id_usuario=id_usuario,
            sha256_antes=sha256_antes,
            sha256_despues=sha256_despues,
            firmado_en=firmado_en,
            ip=ip,
            aal=aal,
            version_consentimiento=version_consentimiento,
            texto_consentimiento=texto_consentimiento,
            huella_certificado=huella_certificado,
            tsa_usado=tsa_usado,
            hash_previo=hash_previo
        )
    return calcular_hash_registro_v2(
        id_reporte=id_reporte,
        secuencia=secuencia if secuencia is not None else orden_firma,
        clave_slot=clave_slot or f"SLOT_{orden_firma}",
        id_usuario=id_usuario,
        tipo_firmante=tipo_firmante or ("USUARIO" if id_usuario else "EXTERNO"),
        nivel_autenticacion=aal,
        sha256_antes=sha256_antes,
        sha256_despues=sha256_despues,
        firmado_en=firmado_en,
        ip=ip,
        version_consentimiento=version_consentimiento,
        texto_consentimiento=texto_consentimiento,
        huella_certificado=huella_certificado,
        tsa_usado=tsa_usado,
        hash_previo=hash_previo
    )


def verificar_cadena_reporte(db_session, id_reporte: str) -> Dict[str, Any]:
    """Verifica la integridad criptográfica de la cadena de firmas de un reporte."""
    from sqlalchemy import text

    sql = text("""
        SELECT
            id, "IdReporteFirmable", "OrdenFirma", "IdUsuario",
            "Sha256Antes", "Sha256Despues", "FirmadoEn",
            host("Ip") as "Ip", "Aal", "VersionConsentimiento",
            "TextoConsentimiento", "HuellaCertificado", "TsaUsado",
            "HashPrevio", "HashRegistro",
            COALESCE("VersionFormatoHash", 1) as "VersionFormatoHash",
            COALESCE("Secuencia", "OrdenFirma") as "Secuencia",
            COALESCE("ClaveSlot", 'SLOT_' || "OrdenFirma"::text) as "ClaveSlot",
            COALESCE("TipoFirmante", 'USUARIO') as "TipoFirmante"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id_rep
        ORDER BY "OrdenFirma" ASC, "Secuencia" ASC;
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
        secuencia = fila["OrdenFirma"] if fila.get("OrdenFirma") is not None else fila["Secuencia"]
        # 1. Verificar enlace con el hash anterior
        if i == 0:
            if fila["HashPrevio"] is not None:
                return {
                    "valido": False,
                    "mensaje": f"Firma slot {secuencia} debe tener HashPrevio NULL, pero tiene {fila['HashPrevio']}",
                    "slot_invalido": secuencia
                }
        else:
            if fila["HashPrevio"] != hash_esperado_previo:
                return {
                    "valido": False,
                    "mensaje": f"Rotura de cadena en slot {secuencia}: HashPrevio ({fila['HashPrevio']}) != HashRegistro anterior ({hash_esperado_previo})",
                    "slot_invalido": secuencia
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
            hash_previo=fila["HashPrevio"],
            version_formato=fila["VersionFormatoHash"],
            secuencia=secuencia,
            clave_slot=fila["ClaveSlot"],
            tipo_firmante=fila["TipoFirmante"]
        )

        if hash_recalculado != fila["HashRegistro"]:
            return {
                "valido": False,
                "mensaje": f"Hash de registro adulterado en slot {secuencia}: calculado {hash_recalculado} != guardado {fila['HashRegistro']}",
                "slot_invalido": secuencia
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
