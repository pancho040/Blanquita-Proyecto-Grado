"""Utilidad CLI de conciliación de sólo lectura entre Supabase Storage y Base de Datos PostgreSQL.

ORDEN EXACTO DE COMPENSACIÓN STORAGE / BASE DE DATOS:
1. PREPARACIÓN EN MEMORIA: Todo el procesamiento (AcroForm, estampado visual y firma criptográfica pyHanko)
   se ejecuta estrictamente en buffers de memoria (io.BytesIO), sin tocar el disco del servidor.
2. SUBIDA PREVENTIVA A STORAGE: El nuevo binario firmado se sube a Supabase Storage (bucket privado)
   bajo una ruta inmutable con versión explícita (ej. reportes/{Tipo}/{id}_v{N}.pdf) ANTES de hacer el commit
   o insert en la base de datos relacional.
3. INSERCIÓN ATÓMICA EN BD: Se ejecuta la transacción en PostgreSQL que inserta el eslabón en FirmaReporteAuditoria
   y la nueva fila en ReporteFirmableVersion, actualizando ReporteFirmable.
4. COMPENSACIÓN EN CASO DE ERROR:
   - Si la subida a Storage falla (paso 2): la operación aborta con HTTP 500, no se toca la BD, no se consume el
     ticket y no queda ningún objeto huérfano.
   - Si la inserción en BD falla (paso 3, ej. por violación de constraints de auditoría, UNIQUE, caída de red):
     el bloque de excepción invoca inmediatamente StorageReportesService.eliminar_archivo() para borrar el PDF
     recién subido en Storage, impidiendo la acumulación de archivos huérfanos sin respaldo transaccional.
   - Si por fallo catastrófico de red no se puede ejecutar el borrado compensatorio, este script CLI de solo lectura
     detecta la discrepancia e informa al equipo de seguridad y auditoría.

Uso:
    python app/cli/reconciliar_storage_firmas.py
"""
import os
import sys
import hashlib
from typing import Dict, List, Any

# Agregar raíz de backend al sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../..")))

from app.Config.supabase import engine
from sqlalchemy import text
from app.Services.Firma.StorageReportesService import StorageReportesService


def conciliar_firmas():
    print("=" * 70)
    print("CONCILIACIÓN STORAGE / BD (SOLO LECTURA) - PAPELERA BLANQUITA ERP")
    print("=" * 70)

    inconsistencias = []
    total_revisados = 0

    with engine.connect() as conn:
        # 1. Auditar ReporteFirmableVersion vs Storage
        versiones = conn.execute(text("""
            SELECT rv.id, rv."IdReporteFirmable", rv."Version", rv."StoragePath", rv."Sha256"
            FROM public."ReporteFirmableVersion" rv
            ORDER BY rv."FechaCreacion" ASC;
        """)).mappings().fetchall()

        print(f"\n[1] Verificando {len(versiones)} versiones de reportes firmados...")
        for v in versiones:
            total_revisados += 1
            ruta = v["StoragePath"]
            pdf_bytes = StorageReportesService.descargar_pdf(ruta)
            if not pdf_bytes:
                inconsistencias.append({
                    "tipo": "ARCHIVO_FALTANTE_EN_STORAGE",
                    "tabla": "ReporteFirmableVersion",
                    "id": str(v["id"]),
                    "ruta": ruta,
                    "sha256_bd": v["Sha256"]
                })
                print(f"  ✗ FALTANTE en Storage: {ruta} (BD ID: {v['id']})")
                continue

            calc_sha = hashlib.sha256(pdf_bytes).hexdigest()
            if calc_sha.lower() != str(v["Sha256"]).lower():
                inconsistencias.append({
                    "tipo": "HASH_DISCREPANTE",
                    "tabla": "ReporteFirmableVersion",
                    "id": str(v["id"]),
                    "ruta": ruta,
                    "sha256_bd": v["Sha256"],
                    "sha256_real": calc_sha
                })
                print(f"  ✗ DISCREPANCIA SHA-256 en {ruta}: BD {v['Sha256']} != Real {calc_sha}")
            else:
                print(f"  ✓ Conforme: {ruta} ({calc_sha[:16]}...)")

        # 2. Auditar FirmaUsuario vs Storage
        firmas_u = conn.execute(text("""
            SELECT fu.id, fu."IdUsuario", fu."StoragePath", fu."Sha256"
            FROM public."FirmaUsuario" fu
            WHERE fu."Activa" = true;
        """)).mappings().fetchall()

        print(f"\n[2] Verificando {len(firmas_u)} firmas manuscritas activas de usuarios...")
        for f in firmas_u:
            total_revisados += 1
            ruta = f["StoragePath"]
            img_bytes = StorageReportesService.descargar_firma_usuario(ruta)
            if not img_bytes:
                inconsistencias.append({
                    "tipo": "FIRMA_FALTANTE_EN_STORAGE",
                    "tabla": "FirmaUsuario",
                    "id": str(f["id"]),
                    "ruta": ruta,
                    "sha256_bd": f["Sha256"]
                })
                print(f"  ✗ FALTANTE en Storage: {ruta} (FirmaUsuario ID: {f['id']})")
                continue

            calc_sha = hashlib.sha256(img_bytes).hexdigest()
            if calc_sha.lower() != str(f["Sha256"]).lower():
                inconsistencias.append({
                    "tipo": "HASH_DISCREPANTE_FIRMA",
                    "tabla": "FirmaUsuario",
                    "id": str(f["id"]),
                    "ruta": ruta,
                    "sha256_bd": f["Sha256"],
                    "sha256_real": calc_sha
                })
                print(f"  ✗ DISCREPANCIA SHA-256 en firma {ruta}: BD {f['Sha256']} != Real {calc_sha}")
            else:
                print(f"  ✓ Conforme firma: {ruta}")

        # 3. Auditar Storage -> BD (detección de objetos huérfanos en Storage)
        print("\n[3] Verificando objetos huérfanos en Storage (Storage -> BD)...")
        rutas_bd_reportes = {v["StoragePath"].lstrip("/") for v in versiones if v.get("StoragePath")}
        archivos_storage_reportes = StorageReportesService.listar_archivos("reportes-firmados")
        print(f"  Total objetos en bucket 'reportes-firmados': {len(archivos_storage_reportes)}")
        for r in archivos_storage_reportes:
            # Ignorar carpetas virtuales o placeholders
            if not r.endswith(".pdf") or r.endswith(".emptyFolderPlaceholder"):
                continue
            if r.lstrip("/") not in rutas_bd_reportes:
                inconsistencias.append({
                    "tipo": "OBJETO_HUERFANO_EN_STORAGE",
                    "bucket": "reportes-firmados",
                    "ruta": r
                })
                print(f"  ✗ HUÉRFANO en Storage: reportes-firmados/{r} (No referenciado en BD)")

    print("\n" + "=" * 70)
    print("RESUMEN DE CONCILIACIÓN:")
    print(f"Total registros auditados: {total_revisados}")
    print(f"Total inconsistencias detectadas: {len(inconsistencias)}")
    if not inconsistencias:
        print("✓ Estado 100% íntegro: Ninguna discrepancia entre Supabase Storage y PostgreSQL.")
    else:
        print("✗ Se detectaron discrepancias que requieren revisión forense.")
    print("=" * 70)
    return inconsistencias


def demostrar_objeto_huerfano():
    """Demuestra con un objeto huérfano inducido que el conciliador detecta la inconsistencia."""
    print("\n" + "=" * 70)
    print("DEMOSTRACIÓN DE DETECCIÓN DE OBJETO HUÉRFANO EN STORAGE")
    print("=" * 70)
    ruta_huerfana = "reportes/test_huerfano_inducido_probeta.pdf"
    contenido_prueba = b"%PDF-1.4 Objeto huerfano inducido para validacion de auditoria"

    print(f"1. Subiendo objeto huérfano inducido: {ruta_huerfana}")
    subido = StorageReportesService.subir_pdf(ruta_huerfana, contenido_prueba)
    if not subido:
        print("  Error: No se pudo subir el objeto de prueba.")
        return False

    try:
        print("2. Ejecutando conciliación con objeto huérfano presente...")
        inconsistencias = conciliar_firmas()
        detectado = any(
            inc.get("tipo") == "OBJETO_HUERFANO_EN_STORAGE" and inc.get("ruta") == ruta_huerfana
            for inc in inconsistencias
        )
        if detectado:
            print(f"\n✓ ÉXITO: El conciliador detectó correctamente el objeto huérfano '{ruta_huerfana}'.")
        else:
            print(f"\n✗ FALLO: El conciliador no detectó el objeto huérfano '{ruta_huerfana}'.")
    finally:
        print(f"\n3. Limpiando objeto huérfano de prueba: {ruta_huerfana}")
        StorageReportesService.eliminar_pdf(ruta_huerfana)
        print("✓ Limpieza completada.")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Conciliador Storage / BD de Firmas")
    parser.add_argument("--demo-huerfano", action="store_true", help="Ejecuta la prueba de detección con objeto huérfano inducido")
    args = parser.parse_args()

    if args.demo_huerfano:
        demostrar_objeto_huerfano()
    else:
        conciliar_firmas()
