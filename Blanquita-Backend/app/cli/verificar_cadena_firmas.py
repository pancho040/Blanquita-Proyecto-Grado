"""Utilidad CLI y módulo para cálculo y verificación de la cadena de hashes de firmas de reportes.

SERIALIZACIÓN CANÓNICA:
v1 (Fase 1):
    IdReporteFirmable|OrdenFirma|IdUsuario|Sha256Antes|Sha256Despues|FirmadoEn_ISO_UTC|Ip|Aal|VersionConsentimiento|TextoConsentimiento|HuellaCertificado|TsaUsado|HashPrevio
v2 (Fase 3):
    v2|IdReporteFirmable|Secuencia|ClaveSlot|TipoFirmante|IdUsuario|Aal|Sha256Antes|Sha256Despues|FirmadoEn_ISO_UTC|Ip|VersionConsentimiento|TextoConsentimiento|HuellaCertificado|TsaUsado|HashPrevio
v3 (Fase 5 y 5.1):
    v3:IdReporteFirmable:Secuencia:ClaveSlot:TipoFirmante:IdUsuario:OrdenFirma:Sha256Despues:HashPrevio:FirmadoEn_ISO_UTC:TextoConsentimiento:TipoEvento:Sha256Contenido:BaseAutorizacion

Reglas:
- Timestamps: ISO-8601 en UTC con precisión de segundos (YYYY-MM-DDTHH:MM:SSZ).
- Valores nulos en cadenas: cadena vacía "" o "EXTERNO" para IdUsuario nulo.
- Algoritmo criptográfico: SHA-256 en hexadecimal en minúsculas (64 caracteres).
- Independiente de app/ para cálculo de hashes.

Uso CLI:
    python app/cli/verificar_cadena_firmas.py <id_reporte_uuid>
    python app/cli/verificar_cadena_firmas.py --test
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


def calcular_hash_registro_v3(
    id_reporte: str,
    secuencia: int,
    clave_slot: str,
    tipo_firmante: str,
    id_usuario: Optional[int],
    orden_firma: int,
    sha256_despues: str,
    hash_previo: Optional[str],
    firmado_en: datetime,
    texto_consentimiento: str,
    tipo_evento: str,
    sha256_contenido: Optional[str],
    base_autorizacion: str,
    id_dispositivo: Optional[str] = None,
    id_usuario_operador: Optional[int] = None,
    sha256_imagen: Optional[str] = None,
    latitud: Optional[Any] = None,
    longitud: Optional[Any] = None,
    motivo_negativa: Optional[str] = None
) -> str:
    """Calcula el hash SHA-256 canónico formato v3 (Fase 5, 5.1 y 5.2 con MotivoNegativa y campos extendidos)."""
    if firmado_en.tzinfo is None:
        firmado_en = firmado_en.replace(tzinfo=timezone.utc)
    else:
        firmado_en = firmado_en.astimezone(timezone.utc)
    fecha_iso = firmado_en.strftime("%Y-%m-%dT%H:%M:%SZ")

    usr_str = str(id_usuario) if (id_usuario is not None and str(id_usuario).strip()) else "EXTERNO"
    hash_prev = hash_previo or ""
    sha_cont = sha256_contenido or ""
    disp_str = str(id_dispositivo) if id_dispositivo is not None else ""
    op_str = str(id_usuario_operador) if id_usuario_operador is not None else ""
    img_str = str(sha256_imagen) if sha256_imagen is not None else ""
    lat_str = str(latitud) if latitud is not None else ""
    lon_str = str(longitud) if longitud is not None else ""
    motivo_str = str(motivo_negativa) if motivo_negativa is not None else ""

    payload = (
        f"v3:{id_reporte}:{secuencia}:{clave_slot}:{tipo_firmante}:{usr_str}:{orden_firma}:"
        f"{sha256_despues}:{hash_prev}:{fecha_iso}:{texto_consentimiento}:{tipo_evento}:"
        f"{sha_cont}:{base_autorizacion}:{disp_str}:{op_str}:{img_str}:{lat_str}:{lon_str}:{motivo_str}"
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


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
    version_formato: int = 3,
    secuencia: Optional[int] = None,
    clave_slot: Optional[str] = None,
    tipo_firmante: Optional[str] = None,
    tipo_evento: str = "FIRMA",
    sha256_contenido: Optional[str] = None,
    base_autorizacion: str = "ROL:DEFAULT",
    id_dispositivo: Optional[str] = None,
    id_usuario_operador: Optional[int] = None,
    sha256_imagen: Optional[str] = None,
    latitud: Optional[Any] = None,
    longitud: Optional[Any] = None,
    motivo_negativa: Optional[str] = None
) -> str:
    """Calcula el hash canónico delegando a v1, v2 o v3 según la versión de formato."""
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
    elif version_formato == 2:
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
    else:
        return calcular_hash_registro_v3(
            id_reporte=id_reporte,
            secuencia=secuencia if secuencia is not None else orden_firma,
            clave_slot=clave_slot or f"SLOT_{orden_firma}",
            tipo_firmante=tipo_firmante or ("USUARIO" if id_usuario else "EXTERNO"),
            id_usuario=id_usuario,
            orden_firma=orden_firma,
            sha256_despues=sha256_despues,
            hash_previo=hash_previo,
            firmado_en=firmado_en,
            texto_consentimiento=texto_consentimiento,
            tipo_evento=tipo_evento,
            sha256_contenido=sha256_contenido,
            base_autorizacion=base_autorizacion,
            id_dispositivo=id_dispositivo,
            id_usuario_operador=id_usuario_operador,
            sha256_imagen=sha256_imagen,
            latitud=latitud,
            longitud=longitud,
            motivo_negativa=motivo_negativa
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
            COALESCE("VersionFormatoHash", 3) as "VersionFormatoHash",
            COALESCE("Secuencia", "OrdenFirma") as "Secuencia",
            COALESCE("ClaveSlot", 'SLOT_' || "OrdenFirma"::text) as "ClaveSlot",
            COALESCE("TipoFirmante", 'USUARIO') as "TipoFirmante",
            COALESCE("TipoEvento", 'FIRMA') as "TipoEvento",
            "Sha256Contenido",
            COALESCE("BaseAutorizacion", 'ROL:DEFAULT') as "BaseAutorizacion",
            "IdDispositivo",
            "IdUsuarioOperador",
            "Sha256Imagen",
            "Latitud",
            "Longitud",
            "MotivoNegativa"
        FROM public."FirmaReporteAuditoria"
        WHERE "IdReporteFirmable" = :id_rep
        ORDER BY "Secuencia" ASC, "OrdenFirma" ASC;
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
        secuencia = fila["Secuencia"] if fila.get("Secuencia") is not None else fila["OrdenFirma"]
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
            tipo_firmante=fila["TipoFirmante"],
            tipo_evento=fila.get("TipoEvento", "FIRMA"),
            sha256_contenido=fila.get("Sha256Contenido"),
            base_autorizacion=fila.get("BaseAutorizacion", "ROL:DEFAULT"),
            id_dispositivo=fila.get("IdDispositivo"),
            id_usuario_operador=fila.get("IdUsuarioOperador"),
            sha256_imagen=fila.get("Sha256Imagen"),
            latitud=fila.get("Latitud"),
            longitud=fila.get("Longitud"),
            motivo_negativa=fila.get("MotivoNegativa")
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


def ejecutar_pruebas_unitarias_cadena():
    """Ejecuta pruebas unitarias independientes para v1, v2 y v3 con alteración de cada campo v3."""
    t0 = datetime(2026, 11, 22, 10, 0, 0, tzinfo=timezone.utc)
    t1 = datetime(2026, 11, 22, 10, 5, 0, tzinfo=timezone.utc)

    # 1. Probar v1
    h_v1 = calcular_hash_registro_v1(
        id_reporte="rep-uuid-1", orden_firma=1, id_usuario=10,
        sha256_antes="sha0", sha256_despues="sha1", firmado_en=t0,
        ip="192.168.1.1", aal="aal2", version_consentimiento="1.0",
        texto_consentimiento="Acepto", huella_certificado="cert1",
        tsa_usado=False, hash_previo=None
    )
    assert len(h_v1) == 64, "v1 hash debe ser SHA-256 de 64 caracteres"

    # 2. Probar v2
    h_v2 = calcular_hash_registro_v2(
        id_reporte="rep-uuid-1", secuencia=1, clave_slot="SLOT_1",
        id_usuario=10, tipo_firmante="USUARIO", nivel_autenticacion="AAL2",
        sha256_antes="sha0", sha256_despues="sha1", firmado_en=t0,
        ip="192.168.1.1", version_consentimiento="1.0",
        texto_consentimiento="Acepto", huella_certificado="cert1",
        tsa_usado=False, hash_previo=None
    )
    assert len(h_v2) == 64, "v2 hash debe ser SHA-256 de 64 caracteres"
    assert h_v1 != h_v2, "v1 y v2 deben tener formatos diferentes"

    # 3. Probar v3 legítimo
    campos_base_v3 = {
        "id_reporte": "rep-uuid-v3",
        "secuencia": 1,
        "clave_slot": "CONTABILIDAD",
        "tipo_firmante": "USUARIO",
        "id_usuario": 4,
        "orden_firma": 1,
        "sha256_despues": "sha_post_v3",
        "hash_previo": None,
        "firmado_en": t0,
        "texto_consentimiento": "Doy conformidad formal",
        "tipo_evento": "FIRMA",
        "sha256_contenido": "sha_contenido_struct",
        "base_autorizacion": "ROL:CONTADOR",
        "id_dispositivo": "DISP-TERMINAL-01",
        "id_usuario_operador": None,
        "sha256_imagen": "sha_img_123",
        "latitud": -19.03332,
        "longitud": -65.26274,
        "motivo_negativa": None
    }
    h_v3_base = calcular_hash_registro_v3(**campos_base_v3)
    assert len(h_v3_base) == 64, "v3 hash debe ser SHA-256 de 64 caracteres"

    # 4. Probar alteración de CADA campo en v3 (19 campos incluyendo MotivoNegativa y nuevos campos)
    alteraciones = [
        ("id_reporte", "rep-uuid-alterado"),
        ("secuencia", 2),
        ("clave_slot", "GERENCIA"),
        ("tipo_firmante", "EXTERNO"),
        ("id_usuario", 99),
        ("orden_firma", 2),
        ("sha256_despues", "sha_adulterado"),
        ("hash_previo", "hash_previo_inventado"),
        ("firmado_en", t1),
        ("texto_consentimiento", "Texto modificado"),
        ("tipo_evento", "NEGATIVA"),
        ("sha256_contenido", "sha_contenido_alterado"),
        ("base_autorizacion", "PERMISO:OTORGADO"),
        ("id_dispositivo", "DISP-ALTERADO"),
        ("id_usuario_operador", 9),
        ("sha256_imagen", "sha_imagen_mod"),
        ("latitud", -16.5000),
        ("longitud", -68.1500),
        ("motivo_negativa", "Rechazo de mercadería por rotura")
    ]

    for campo, nuevo_valor in alteraciones:
        campos_mod = dict(campos_base_v3)
        campos_mod[campo] = nuevo_valor
        h_mod = calcular_hash_registro_v3(**campos_mod)
        assert h_mod != h_v3_base, f"Alterar campo {campo} debe romper el hash v3"
        print(f"  ✓ Alteración detectada para campo v3: {campo}")

    print("✓ Todos los tests unitarios de cadena (v1, v2, v3 y 19 campos incluyendo MotivoNegativa) PASARON exitosamente.")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Uso: python app/cli/verificar_cadena_firmas.py <id_reporte_uuid> | --test")
        sys.exit(1)

    if sys.argv[1] == "--test":
        ejecutar_pruebas_unitarias_cadena()
        sys.exit(0)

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
