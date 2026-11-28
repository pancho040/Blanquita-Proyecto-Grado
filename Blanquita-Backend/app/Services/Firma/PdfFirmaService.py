"""Servicio de Firma Criptográfica y Visual de Documentos PDF con pyHanko.

Cumple con:
1. Preparación de campos vacíos AcroForm (preparar_campos) con nombres deterministas "Firma_{clave}".
2. Firma incremental pura en memoria (append-only sin alterar revisiones previas).
3. Apariencia visual dual:
   - Tipo USUARIO: estampa la imagen de firma escalada proporcionalmente + metadatos del firmante.
   - Tipo EXTERNO: estampa la imagen de firma manuscrita capturada en dispositivo + texto conforme estandarizado.
4. Ajuste tipográfico dinámico usando fuente TTF embebida para prevenir desbordes.
5. Firma criptográfica PAdES (ETSI.CAdES.detached) conforme a la Ley N° 164 de Bolivia.
6. Integración con Timestamp RFC 3161 (TSA) con política FAIL-CLOSED estricta: si TSA está configurada y falla, NO se firma.
7. Verificación completa de integridad, validez de certificados, cobertura y marcas de tiempo.
"""
import io
import os
import hashlib
import logging
import threading
import concurrent.futures
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Tuple, Optional
from contextlib import contextmanager

from fastapi import HTTPException, status

from PIL import Image, ImageDraw, ImageFont, ImageOps

from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.images import PdfImage
from pyhanko.sign import fields, signers, validation, timestamps
from pyhanko.stamp import StaticStampStyle
from pyhanko_certvalidator import ValidationContext

from app.Constants.Branding import BRAND_PRIMARY_DARK, SLATE_200, SLATE_700, hex_to_rgba
from app.Reportes.LayoutFirmas import SlotFirma
from app.Services.Firma.CertificadoService import CertificadoService, CertificadoException
from functools import lru_cache

logger = logging.getLogger(__name__)

# Semáforo de concurrencia de firma digital por proceso (1 firma simultánea en CPU 1-vCPU con cola de 20s)
SEMAFORO_FIRMA = threading.Semaphore(int(os.getenv("PDF_SIGN_SEMAPHORE", "1")))
TIMEOUT_COLA_FIRMA_SEGUNDOS = 20.0


@contextmanager
def adquirir_semaforo_firma():
    """Adquiere el semáforo de firma con un timeout máximo de cola de 20 segundos.
    
    Si se agota el tiempo de espera en cola, lanza HTTP 503 con Retry-After y código claro.
    """
    adquirido = SEMAFORO_FIRMA.acquire(blocking=True, timeout=TIMEOUT_COLA_FIRMA_SEGUNDOS)
    if not adquirido:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "codigo": "FIRMA_EN_COLA_AGOTADA",
                "mensaje": "El servidor se encuentra procesando otra firma digital. Por favor reintente en unos segundos."
            },
            headers={"Retry-After": "5"}
        )
    try:
        yield
    finally:
        SEMAFORO_FIRMA.release()

# Ruta a la fuente TTF embebida en el proyecto
RUTA_FUENTE_EMBEBIDA = Path(__file__).resolve().parent.parent.parent / "assets" / "fonts" / "DejaVuSans.ttf"

# Zona horaria oficial de Bolivia: UTC-4
TZ_BOLIVIA = timezone(timedelta(hours=-4), name="America/La_Paz")


@lru_cache(maxsize=64)
def obtener_fuente_cacheada(tamano: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Carga y cachea en memoria la fuente TTF por proceso para evitar lecturas de disco repetitivas."""
    if RUTA_FUENTE_EMBEBIDA.exists():
        try:
            return ImageFont.truetype(str(RUTA_FUENTE_EMBEBIDA), size=tamano)
        except Exception:
            pass
    return ImageFont.load_default()


def precalentar_fuentes():
    """Precalienta la caché LRU de fuentes para todos los tamaños típicos (4 a 32)."""
    for tam in range(4, 33):
        obtener_fuente_cacheada(tam)


# Precalentamiento al importar el módulo
precalentar_fuentes()


class PdfFirmaException(Exception):
    """Excepción base para errores del servicio de firma PDF."""
    pass


class CampoNoEncontradoError(PdfFirmaException):
    """El campo de firma especificado no existe en el documento."""
    pass


class CampoYaFirmadoError(PdfFirmaException):
    """El campo de firma ya contiene una firma previa."""
    pass


class FirmaCriptograficaError(PdfFirmaException):
    """Fallo en el proceso de firmado criptográfico."""
    pass


class TsaError(PdfFirmaException):
    """Fallo al obtener marca de tiempo RFC 3161 (TSA). Política fail-closed."""
    pass


class PdfFirmaService:
    """Orquestador de estampado y firma digital de reportes PDF."""

    @classmethod
    def preparar_campos(cls, pdf_bytes: bytes, slots: List[SlotFirma]) -> bytes:
        """Precrea los campos AcroForm vacíos ('Firma_{clave}') en las coordenadas indicadas por los slots.

        Operación puramente en memoria que devuelve un nuevo PDF listo para recibir firmas incrementales.
        """
        if not slots:
            return pdf_bytes

        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        total_paginas = int(reader.root["/Pages"]["/Count"])

        writer = IncrementalPdfFileWriter(io.BytesIO(pdf_bytes))

        # Obtener nombres de campos de firma existentes para no duplicar
        campos_existentes = set()
        for sig in reader.embedded_signatures:
            campos_existentes.add(sig.field_name)

        for slot in slots:
            if slot.nombre_campo in campos_existentes:
                continue

            if slot.pagina > total_paginas:
                raise PdfFirmaException(
                    f"El slot '{slot.clave}' solicita la página {slot.pagina}, "
                    f"pero el PDF solo tiene {total_paginas} páginas."
                )

            # En pyHanko, on_page es 0-indexed
            field_spec = fields.SigFieldSpec(
                sig_field_name=slot.nombre_campo,
                on_page=slot.pagina - 1,
                box=slot.to_pyhanko_box(),
                combine_annotation=True,
            )
            fields.append_signature_field(writer, field_spec)

        output_buffer = io.BytesIO()
        writer.write(output_buffer)
        return output_buffer.getvalue()

    @classmethod
    def generar_apariencia_visual(
        cls,
        slot: SlotFirma,
        imagen_firma_bytes: Optional[bytes],
        datos_firmante: Dict[str, Any],
        scale: float = 2.0
    ) -> Image.Image:
        """Genera una imagen rasterizada de alta resolución con la firma gráfica y metadatos formateados.

        Ajusta dinámicamente el tamaño de la tipografía para garantizar que el texto no desborde el slot.
        """
        w_px = max(100, int(slot.ancho * scale))
        h_px = max(40, int(slot.alto * scale))

        # Canvas RGBA transparente con fondo sutil blanco
        canvas_img = Image.new("RGBA", (w_px, h_px), (255, 255, 255, 255))
        draw = ImageDraw.Draw(canvas_img)

        # Usar fuente TTF cacheada
        obtener_fuente = obtener_fuente_cacheada

        # Extraer metadatos
        tipo_firmante = str(datos_firmante.get("tipo_firmante", "")).upper()
        nombre = str(datos_firmante.get("nombre", "Firmante Autorizado")).strip()
        ci = str(datos_firmante.get("ci", "")).strip()
        rol = str(datos_firmante.get("rol", "")).strip()
        etiqueta = str(datos_firmante.get("etiqueta") or rol or slot.etiqueta or "Firmante").strip()
        cod_verif = str(datos_firmante.get("codigo_verificacion", "")).strip()

        fecha_firma = datos_firmante.get("fecha_hora")
        if isinstance(fecha_firma, datetime):
            dt_bolivia = fecha_firma.astimezone(TZ_BOLIVIA)
        else:
            dt_bolivia = datetime.now(TZ_BOLIVIA)
        fecha_str = dt_bolivia.strftime("%Y-%m-%d %H:%M:%S UTC-4")

        color_titulo = hex_to_rgba(BRAND_PRIMARY_DARK)  # Variante AA de #1C96C5 (#157A9E)
        color_texto = hex_to_rgba(SLATE_700)            # Slate-700 #334155
        color_borde = hex_to_rgba(SLATE_200)            # Slate-200 #E2E8F0

        # Dibujar marco sutil perimetral
        draw.rectangle([(1, 1), (w_px - 2, h_px - 2)], outline=color_borde, width=int(1 * scale))

        if tipo_firmante == "EXTERNO":
            # ==================================================================
            # CASO B: FIRMANTE EXTERNO (Rúbrica/Imagen + Leyenda Conforme)
            # ==================================================================
            titulo_seccion = "CONFORMIDAD DE RECEPCIÓN"
            lineas = [
                f"Conforme: {nombre}",
                f"CI {ci} – {etiqueta}" if (ci and etiqueta) else (f"CI {ci}" if ci else etiqueta),
                f"{fecha_str}",
                "Firma manuscrita capturada en dispositivo autorizado",
                f"Cód. {cod_verif}" if cod_verif else ""
            ]
            lineas = [l for l in lineas if l]

            ancho_img_col = int(w_px * 0.38)
            x_texto_ini = ancho_img_col + int(10 * scale)
            ancho_disp_texto = w_px - x_texto_ini - int(8 * scale)

            # Cargar y redimensionar imagen de rúbrica manteniendo aspect ratio
            if imagen_firma_bytes:
                try:
                    raw_sig = Image.open(io.BytesIO(imagen_firma_bytes)).convert("RGBA")
                    pad_img = int(6 * scale)
                    box_w = ancho_img_col - (2 * pad_img)
                    box_h = h_px - (2 * pad_img)
                    if box_w > 10 and box_h > 10:
                        sig_resized = ImageOps.contain(raw_sig, (box_w, box_h), method=Image.Resampling.LANCZOS)
                        offset_x = pad_img + (box_w - sig_resized.width) // 2
                        offset_y = pad_img + (box_h - sig_resized.height) // 2
                        canvas_img.paste(sig_resized, (offset_x, offset_y), sig_resized)
                except Exception as e:
                    logger.warning(f"Error procesando firma manuscrita externa para {slot.clave}: {e}")

            # Línea divisoria vertical
            x_linea = ancho_img_col + int(4 * scale)
            draw.line([(x_linea, int(6 * scale)), (x_linea, h_px - int(6 * scale))], fill=color_borde, width=1)

            # Ajuste dinámico de texto
            font_size_titulo = max(8, int(8.0 * scale))
            font_size_cuerpo = max(6, int(6.5 * scale))

            for intento in range(4):
                f_tit = obtener_fuente(font_size_titulo)
                f_txt = obtener_fuente(font_size_cuerpo)
                max_w = max(draw.textbbox((0, 0), l, font=f_txt)[2] for l in lineas)
                total_h = draw.textbbox((0, 0), titulo_seccion, font=f_tit)[3] + (len(lineas) * (font_size_cuerpo + 2))
                if max_w <= ancho_disp_texto and total_h <= (h_px - int(8 * scale)):
                    break
                font_size_titulo = max(7, font_size_titulo - 1)
                font_size_cuerpo = max(5, font_size_cuerpo - 1)

            f_tit = obtener_fuente(font_size_titulo)
            f_txt = obtener_fuente(font_size_cuerpo)

            y_cursor = int(6 * scale)
            draw.text((x_texto_ini, y_cursor), titulo_seccion, font=f_tit, fill=color_titulo)
            y_cursor += int(font_size_titulo * 1.25)

            for l in lineas:
                draw.text((x_texto_ini, y_cursor), l, font=f_txt, fill=color_texto)
                y_cursor += int(font_size_cuerpo * 1.2)

        elif imagen_firma_bytes:
            # ==================================================================
            # CASO A: TIPO USUARIO (Imagen de firma + metadatos corporativos)
            # ==================================================================
            lineas = [
                f"Firmado por: {nombre}",
                f"CI: {ci}" if ci else "",
                f"Cargo: {rol}" if rol else "",
                f"Fecha: {fecha_str}",
                f"Cód: {cod_verif}" if cod_verif else ""
            ]
            lineas = [l for l in lineas if l]

            ancho_img_col = int(w_px * 0.40)
            x_texto_ini = ancho_img_col + int(10 * scale)
            ancho_disp_texto = w_px - x_texto_ini - int(8 * scale)

            try:
                raw_sig = Image.open(io.BytesIO(imagen_firma_bytes)).convert("RGBA")
                pad_img = int(6 * scale)
                box_w = ancho_img_col - (2 * pad_img)
                box_h = h_px - (2 * pad_img)
                if box_w > 10 and box_h > 10:
                    sig_resized = ImageOps.contain(raw_sig, (box_w, box_h), method=Image.Resampling.LANCZOS)
                    offset_x = pad_img + (box_w - sig_resized.width) // 2
                    offset_y = pad_img + (box_h - sig_resized.height) // 2
                    canvas_img.paste(sig_resized, (offset_x, offset_y), sig_resized)
            except Exception as e:
                logger.warning(f"Error procesando imagen de firma para {slot.clave}: {e}")

            x_linea = ancho_img_col + int(4 * scale)
            draw.line([(x_linea, int(6 * scale)), (x_linea, h_px - int(6 * scale))], fill=color_borde, width=1)

            font_size_titulo = max(8, int(8.5 * scale))
            font_size_cuerpo = max(7, int(7.0 * scale))

            for intento in range(4):
                f_tit = obtener_fuente(font_size_titulo)
                f_txt = obtener_fuente(font_size_cuerpo)
                max_w = max(draw.textbbox((0, 0), l, font=f_txt)[2] for l in lineas)
                total_h = draw.textbbox((0, 0), "FIRMADO DIGITALMENTE", font=f_tit)[3] + (len(lineas) * (font_size_cuerpo + 2))
                if max_w <= ancho_disp_texto and total_h <= (h_px - int(8 * scale)):
                    break
                font_size_titulo = max(7, font_size_titulo - 1)
                font_size_cuerpo = max(6, font_size_cuerpo - 1)

            f_tit = obtener_fuente(font_size_titulo)
            f_txt = obtener_fuente(font_size_cuerpo)

            y_cursor = int(8 * scale)
            draw.text((x_texto_ini, y_cursor), "FIRMADO DIGITALMENTE", font=f_tit, fill=color_titulo)
            y_cursor += int(font_size_titulo * 1.3)

            for l in lineas:
                draw.text((x_texto_ini, y_cursor), l, font=f_txt, fill=color_texto)
                y_cursor += int(font_size_cuerpo * 1.25)
        else:
            # ==================================================================
            # CASO C: SELLO TIPOGRÁFICO (Sin imagen, firma corporativa institucional)
            # ==================================================================
            lineas = [
                f"Firmado por: {nombre}",
                f"CI: {ci}" if ci else "",
                f"Cargo: {rol}" if rol else "",
                f"Fecha: {fecha_str}",
                f"Cód: {cod_verif}" if cod_verif else ""
            ]
            lineas = [l for l in lineas if l]

            x_ini = int(12 * scale)
            ancho_disp = w_px - (2 * x_ini)

            font_size_titulo = max(9, int(9.5 * scale))
            font_size_cuerpo = max(7, int(7.5 * scale))

            for intento in range(4):
                f_tit = obtener_fuente(font_size_titulo)
                f_txt = obtener_fuente(font_size_cuerpo)
                max_w = max(draw.textbbox((0, 0), l, font=f_txt)[2] for l in lineas)
                total_h = draw.textbbox((0, 0), "FIRMADO DIGITALMENTE", font=f_tit)[3] + (len(lineas) * (font_size_cuerpo + 3))
                if max_w <= ancho_disp and total_h <= (h_px - int(10 * scale)):
                    break
                font_size_titulo = max(7, font_size_titulo - 1)
                font_size_cuerpo = max(6, font_size_cuerpo - 1)

            f_tit = obtener_fuente(font_size_titulo)
            f_txt = obtener_fuente(font_size_cuerpo)

            y_cursor = int(8 * scale)
            draw.text((x_ini, y_cursor), "FIRMADO DIGITALMENTE", font=f_tit, fill=color_titulo)
            y_cursor += int(font_size_titulo * 1.4)

            for l in lineas:
                draw.text((x_ini, y_cursor), l, font=f_txt, fill=color_texto)
                y_cursor += int(font_size_cuerpo * 1.3)

        return canvas_img

    @classmethod
    def firmar_incremental(
        cls,
        pdf_bytes: bytes,
        slot: SlotFirma,
        imagen_firma_bytes: Optional[bytes],
        datos_firmante: Dict[str, Any],
        certificado_service: Optional[CertificadoService] = None,
        tsa_url: Optional[str] = None,
        tsa_timeout: Optional[int] = None,
    ) -> Tuple[bytes, Dict[str, Any]]:
        """Aplica una firma incremental sobre el slot especificado.

        Preserva de manera estricta todas las firmas y bytes previos del documento (append-only).
        Retorna (nuevo_pdf_bytes, metadatos_resultado).

        POLÍTICA TSA (RFC 3161):
        - Si tsa_url está configurada y no vacía: requiere marca de tiempo. Si la TSA falla o expira el timeout,
          lanza TsaError y cancela la firma (política fail-closed, nunca fallback silencioso).
        - Si tsa_url es None o vacía: realiza cero llamadas de red y firma con tsa_usado=False.
        """
        cert_service = certificado_service or CertificadoService.get_instance()

        timeout_segundos = (
            tsa_timeout if tsa_timeout is not None
            else int(os.getenv("TSA_TIMEOUT_SEGUNDOS", "10"))
        )

        # 1. Validar estado previo del documento
        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        firmas_actuales = {s.field_name: s for s in reader.embedded_signatures}

        if slot.nombre_campo in firmas_actuales:
            raise CampoYaFirmadoError(
                f"El slot '{slot.clave}' ({slot.nombre_campo}) ya contiene una firma válida previa."
            )

        # 2. Generar apariencia visual rasterizada
        pil_stamp = cls.generar_apariencia_visual(
            slot=slot,
            imagen_firma_bytes=imagen_firma_bytes,
            datos_firmante=datos_firmante
        )

        pdf_stamp_img = PdfImage(pil_stamp)
        stamp_style = StaticStampStyle(background=pdf_stamp_img, border_width=0)

        # 3. Preparar SimpleSigner en memoria a partir del certificado
        signer = cert_service.crear_pyhanko_signer()

        # 4. Configurar metadatos PAdES de la firma
        meta = signers.PdfSignatureMetadata(
            field_name=slot.nombre_campo,
            subfilter=fields.SigSeedSubFilter.PADES,
            location=str(datos_firmante.get("ubicacion", "Bolivia")),
            reason=str(datos_firmante.get("motivo", "Aprobación de reporte")),
            name=str(datos_firmante.get("nombre", cert_service.cn)),
            md_algorithm="sha256"
        )

        # 5. Configurar timestamper si TSA_URL está presente (FAIL-CLOSED)
        timestamper = None
        tsa_usado = False
        if tsa_url and tsa_url.strip():
            try:
                timestamper = timestamps.HTTPTimeStamper(
                    url=tsa_url.strip(),
                    timeout=timeout_segundos
                )
            except Exception as e:
                logger.error(f"Error inicializando cliente TSA ({tsa_url}): {e}")
                raise TsaError(f"No se pudo inicializar cliente TSA para '{tsa_url}': {e}") from e

        # 6. Ejecutar firma incremental
        def _ejecutar_firma(con_tsa: bool) -> bytes:
            t_obj = timestamper if con_tsa else None
            pdf_signer = signers.PdfSigner(
                signature_meta=meta,
                signer=signer,
                timestamper=t_obj,
                stamp_style=stamp_style
            )
            w_sign = IncrementalPdfFileWriter(io.BytesIO(pdf_bytes))
            buf_salida = io.BytesIO()
            pdf_signer.sign_pdf(w_sign, existing_fields_only=True, output=buf_salida)
            return buf_salida.getvalue()

        nuevo_pdf_bytes: bytes
        with adquirir_semaforo_firma():
            if timestamper:
                try:
                    nuevo_pdf_bytes = _ejecutar_firma(con_tsa=True)
                    tsa_usado = True
                except Exception as e:
                    logger.error(
                        f"Fallo al estampar tiempo RFC 3161 con TSA ({tsa_url}): {e}. "
                        "Política fail-closed: NO se firma el documento."
                    )
                    raise TsaError(f"Error al estampar tiempo con TSA ({tsa_url}): {e}") from e
            else:
                # Cero llamadas de red si TSA_URL no está configurada
                nuevo_pdf_bytes = _ejecutar_firma(con_tsa=False)
                tsa_usado = False

        # 7. Calcular huella SHA-256 del nuevo PDF firmado
        sha256_post = hashlib.sha256(nuevo_pdf_bytes).hexdigest().lower()

        resultado_meta = {
            "slot_clave": slot.clave,
            "nombre_campo": slot.nombre_campo,
            "tsa_usado": tsa_usado,
            "sha256": sha256_post,
            "huella_certificado": cert_service.huella_sha256,
            "firmado_en": datetime.now(timezone.utc).isoformat(),
        }

        return nuevo_pdf_bytes, resultado_meta

    @classmethod
    def verificar_pdf(
        cls,
        pdf_bytes: bytes,
        trust_certs: Optional[List[Any]] = None
    ) -> List[Dict[str, Any]]:
        """Inspecciona criptográficamente todas las firmas presentes en el documento PDF.

        Retorna un informe estructurado por cada firma encontrada con su estado de integridad,
        cobertura, soporte PAdES y sello de tiempo.
        """
        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        total_firmas = len(reader.embedded_signatures)
        reportes_firmas: List[Dict[str, Any]] = []

        for idx, sig in enumerate(reader.embedded_signatures):
            # Trust roots para validación local o certificados homologados
            roots = list(trust_certs or [])
            if not roots:
                roots = [sig.signer_cert]

            vc = ValidationContext(trust_roots=roots, allow_fetching=False)

            try:
                with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
                    status = executor.submit(
                        validation.validate_pdf_signature,
                        sig,
                        signer_validation_context=vc
                    ).result()
                intacto = bool(status.intact)
                valido = bool(status.valid or (status.intact and status.trusted))
                cobertura = status.coverage.name if status.coverage else "DESCONOCIDA"
                docmdp_ok = bool(status.docmdp_ok)
                tiene_tsa = status.timestamp_validity is not None
            except Exception as e:
                intacto = False
                valido = False
                cobertura = "ERROR_VALIDACION"
                docmdp_ok = False
                tiene_tsa = False
                logger.error(f"Error al validar firma {sig.field_name}: {e}")

            # SubFilter PAdES
            subfilter_raw = str(sig.sig_object.get("/SubFilter", ""))
            es_pades = "/ETSI.CAdES.detached" in subfilter_raw

            # Firmante CN
            subject_str = sig.signer_cert.subject.human_friendly if sig.signer_cert else "Desconocido"

            # Modificaciones posteriores: si cobertura es ENTIRE_FILE es la última firma sin cambios.
            # Si cobertura es ENTIRE_REVISION, está intacta dentro de su revisión histórica.
            # Si cobertura no es ninguna de esas, hubo modificaciones no permitidas.
            modificaciones_posteriores = (cobertura not in ("ENTIRE_FILE", "ENTIRE_REVISION"))

            reportes_firmas.append({
                "indice": idx + 1,
                "nombre_campo": sig.field_name,
                "firmante_cn": subject_str,
                "intacto": intacto,
                "valido": valido,
                "cobertura": cobertura,
                "es_pades": es_pades,
                "tiene_tsa": tiene_tsa,
                "docmdp_ok": docmdp_ok,
                "modificaciones_posteriores": modificaciones_posteriores,
                "subfilter": subfilter_raw,
            })

        return reportes_firmas
