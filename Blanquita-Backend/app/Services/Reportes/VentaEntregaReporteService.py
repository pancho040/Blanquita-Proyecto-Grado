"""Servicio generador de Nota de Entrega y Venta en Ruta (1 Página) para Firma Digital.

Genera un documento PDF corporativo de exactamente 1 página utilizando layout_pie_documento_corto
para la firma en 3 slots secuenciales:
- G1: CHOFER (Firma táctil, autenticación REAUTH_PIN)
- G1: CLIENTE (Firma táctil externa o registro de negativa)
- G2: CONTABILIDAD (Firma en oficina, autenticación AAL2)
"""
import io
import os
import logging
from pathlib import Path
from datetime import date, datetime
from decimal import Decimal
from typing import Optional, List, Dict, Any, Tuple
from pydantic import BaseModel, Field

from sqlalchemy.orm import Session
from sqlalchemy import text
from pyhanko.pdf_utils.reader import PdfFileReader

from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, Table, TableStyle
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet

from app.Reportes.reporte import Reporte
from app.Reportes.LayoutFirmas import SlotFirma, layout_pie_documento_corto
from app.Auth.AlcanceSucursal import AlcanceUsuario
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError
from app.Reportes.Snapshots.GeneradorSnapshot import formatear_fecha_bolivia

logger = logging.getLogger(__name__)

PLANTILLA_VERSION = "1.1.0"
RUTA_DEV_CERTS = Path(__file__).resolve().parent.parent.parent.parent / "dev_certs"


class VentaEntregaParametros(BaseModel):
    """Parámetros para la generación del documento de entrega."""
    id_nota_venta: Optional[int] = Field(None, description="ID de la Nota de Venta")
    id_pedido: Optional[int] = Field(None, description="ID de pedido o alias de nota de venta")
    id_sucursal: Optional[int] = Field(None, description="ID de la sucursal emisora")


class VentaEntregaReporteService:
    """Generador oficial de Nota de Entrega de 1 página con pie de firmas corto."""
    PLANTILLA_VERSION = PLANTILLA_VERSION

    @classmethod
    def generar_snapshot(cls, db: Session, id_nota_venta: int) -> Dict[str, Any]:
        """Extrae y congela el snapshot inmutable de la nota de venta y sus detalles."""
        sql_nota = text("""
            SELECT 
                nv."IdNotaVenta",
                nv."NumeroNotaVenta",
                nv."NumeroNotaEntrega",
                nv."FechaVenta",
                nv."IdCliente",
                COALESCE(c."RazonSocial", c."NombreComercial", nv."ClienteNombreLibre", 'Cliente General') as "ClienteNombre",
                COALESCE(c."NitCi", 'S/N') as "ClienteNIT",
                COALESCE(c."Telefono", 'S/N') as "ClienteTelefono",
                COALESCE(c."Direccion", 'S/N') as "ClienteDireccion",
                nv."IdChofer",
                COALESCE(TRIM(CONCAT_WS(' ', u."PrimerNombre", u."ApellidoPaterno")), nv."Chofer", 'Chofer Repartidor') as "ChoferNombre",
                COALESCE(nv."PlacaCamion", 'S/N') as "PlacaCamion",
                nv."IdSucursal",
                CASE 
                    WHEN nv."IdSucursal" = 1 THEN 'Sucre (Planta)'
                    WHEN nv."IdSucursal" = 2 THEN 'Potosí (Comercial)'
                    ELSE 'Sucursal Central'
                END as "SucursalNombre",
                nv."TotalVentaBruto",
                nv."DescuentoBonificacion",
                nv."Promocion",
                nv."ImporteNeto",
                nv."SaldoAnterior",
                nv."TotalCancelado",
                nv."SaldoPendiente",
                nv."MetodoPago",
                nv."MontoEfectivo",
                nv."MontoQR",
                nv."MontoCredito",
                nv."Observacion"
            FROM public."NotaVenta" nv
            LEFT JOIN public."Cliente" c ON nv."IdCliente" = c."IdCliente"
            LEFT JOIN public."Usuario" u ON nv."IdChofer" = u."IdUsuario"
            WHERE nv."IdNotaVenta" = :id_nota
            LIMIT 1;
        """)
        row = db.execute(sql_nota, {"id_nota": id_nota_venta}).mappings().first()
        if not row:
            raise DatosFaltantesError(f"Nota de Venta #{id_nota_venta} no encontrada en la base de datos.")

        cliente_nombre = str(row["ClienteNombre"] or "").strip()
        if not cliente_nombre or not row["IdCliente"]:
            raise DatosFaltantesError(f"La nota de venta #{id_nota_venta} no tiene un cliente válido registrado con ID en la base de datos.")

        chofer_nombre = str(row["ChoferNombre"] or "").strip()
        if not chofer_nombre or not row["IdChofer"]:
            raise DatosFaltantesError(f"La nota de venta #{id_nota_venta} no tiene chofer repartidor asignado registrado en la base de datos.")

        sql_detalles = text("""
            SELECT 
                "IdDetalleNotaVenta",
                "IdPresentacion",
                "NombreProducto",
                "Cantidad",
                "PrecioUnitario",
                "Subtotal",
                COALESCE("EsBonificacionBandeo", false) as "EsBonificacionBandeo"
            FROM public."DetalleNotaVenta"
            WHERE "IdNotaVenta" = :id_nota
            ORDER BY "IdDetalleNotaVenta" ASC;
        """)
        detalles_rows = db.execute(sql_detalles, {"id_nota": id_nota_venta}).mappings().fetchall()
        if not detalles_rows:
            raise DatosFaltantesError(f"La nota de venta #{id_nota_venta} no tiene ítems registrados en la base de datos.")

        items = []
        for d in detalles_rows:
            pu = float(d["PrecioUnitario"] or 0.0)
            sub = float(d["Subtotal"] or 0.0)
            es_bonif = bool(d["EsBonificacionBandeo"])
            if pu <= 0.0 and not es_bonif:
                raise DatosFaltantesError(f"La nota de venta #{id_nota_venta} tiene ítems con precio unitario cero o no registrado en la base de datos.")
            items.append({
                "id_detalle": int(d["IdDetalleNotaVenta"]),
                "id_presentacion": d["IdPresentacion"],
                "producto": str(d["NombreProducto"]),
                "cantidad": float(d["Cantidad"]),
                "precio_unitario": pu,
                "subtotal": sub,
                "es_bonificacion": es_bonif
            })

        neto = float(row["ImporteNeto"] or 0.0)
        efectivo = float(row["MontoEfectivo"] or 0.0)
        qr = float(row["MontoQR"] or 0.0)
        credito = float(row["MontoCredito"] or 0.0)
        total_pagos = efectivo + qr + credito
        if abs(total_pagos - neto) > 0.05:
            raise DatosFaltantesError(f"Los pagos registrados (Bs. {total_pagos:.2f}) no coinciden con el importe neto (Bs. {neto:.2f}) de la nota de venta #{id_nota_venta}.")

        obs_limpia = (row["Observacion"] or "").replace("[PIDIO_MENOS]", "Ajuste por menor cantidad solicitada").strip()

        snapshot = {
            "plantilla_version": cls.PLANTILLA_VERSION,
            "id_nota_venta": int(row["IdNotaVenta"]),
            "numero_nota_venta": str(row["NumeroNotaVenta"]),
            "numero_nota_entrega": row["NumeroNotaEntrega"],
            "fecha_venta": formatear_fecha_bolivia(row["FechaVenta"]),
            "congelado_en": formatear_fecha_bolivia(datetime.now()),
            "cliente": {
                "id": row["IdCliente"],
                "nombre": row["ClienteNombre"],
                "nit": row["ClienteNIT"],
                "telefono": row["ClienteTelefono"],
                "direccion": row["ClienteDireccion"]
            },
            "chofer": {
                "id": row["IdChofer"],
                "nombre": row["ChoferNombre"],
                "placa": row["PlacaCamion"]
            },
            "sucursal": {
                "id": row["IdSucursal"],
                "nombre": row["SucursalNombre"]
            },
            "montos": {
                "bruto": float(row["TotalVentaBruto"] or 0.0),
                "descuento": float(row["DescuentoBonificacion"] or 0.0),
                "promocion": float(row["Promocion"] or 0.0),
                "importe_neto": float(row["ImporteNeto"] or 0.0),
                "metodo_pago": row["MetodoPago"] or "Efectivo",
                "efectivo": float(row["MontoEfectivo"] or 0.0),
                "qr": float(row["MontoQR"] or 0.0),
                "credito": float(row["MontoCredito"] or 0.0)
            },
            "observacion": obs_limpia,
            "items": items
        }
        return snapshot

    @classmethod
    def generar_pdf(
        cls,
        db: Session,
        parametros: Dict[str, Any],
        alcance: AlcanceUsuario,
        codigo_verificacion: str,
        slots: List[SlotFirma],
    ) -> Tuple[bytes, List[SlotFirma]]:
        """Genera el PDF en memoria de exactamente 1 página con ReportLab y layout PIE_CORTO."""
        id_nota = parametros.get("id_nota_venta") or parametros.get("id_pedido")

        if id_nota:
            snapshot = cls.generar_snapshot(db, int(id_nota))
        else:
            # Snapshot sintético para pruebas unitarias sin BD de ventas
            snapshot = {
                "plantilla_version": cls.PLANTILLA_VERSION,
                "id_nota_venta": 0,
                "numero_nota_venta": "NV-TEST-001",
                "numero_nota_entrega": "NE-TEST-001",
                "fecha_venta": date.today().strftime("%Y-%m-%d"),
                "cliente": {
                    "id": 1,
                    "nombre": "CLIENTE DE PRUEBA S.R.L.",
                    "nit": "1020304050",
                    "telefono": "70012345",
                    "direccion": "Av. Las Palmeras #123"
                },
                "chofer": {
                    "id": 6,
                    "nombre": "Chofer de Entrega",
                    "placa": "3456-ABC"
                },
                "sucursal": {
                    "id": 1,
                    "nombre": "Sucursal Central"
                },
                "montos": {
                    "bruto": 250.0,
                    "descuento": 0.0,
                    "promocion": 0.0,
                    "importe_neto": 250.0,
                    "metodo_pago": "Efectivo"
                },
                "observacion": "Entrega conforme en ruta",
                "items": [
                    {
                        "producto": "PAPEL HIGIÉNICO BLANQUITA 12R",
                        "cantidad": 5.0,
                        "precio_unitario": 50.0,
                        "subtotal": 250.0,
                        "es_bonificacion": False
                    }
                ]
            }

        num_nota = snapshot["numero_nota_venta"]
        fecha_str = snapshot["fecha_venta"]

        rep = Reporte(
            titulo="NOTA DE ENTREGA Y REMISIÓN EN RUTA",
            subtitulo=f"N°: {num_nota} | Sucursal: {snapshot['sucursal']['nombre']}",
            filtros={"Fecha": fecha_str, "Plantilla": f"v{cls.PLANTILLA_VERSION}"},
            layout_tipo="PIE_CORTO"
        )

        # 1. Bloque de Datos Generales (Cliente y Chofer en 2 columnas compactas)
        cliente = snapshot["cliente"]
        chofer = snapshot["chofer"]
        montos = snapshot["montos"]

        estilo_etiqueta = ParagraphStyle(
            "EtiquetaResumen",
            fontName="Helvetica-Bold",
            fontSize=8,
            leading=10,
            textColor=rep.COLOR_PRIMARIO
        )
        estilo_valor = ParagraphStyle(
            "ValorResumen",
            fontName="Helvetica",
            fontSize=8,
            leading=10,
            textColor=colors.black
        )

        datos_generales = [
            [
                Paragraph("<b>CLIENTE:</b>", estilo_etiqueta),
                Paragraph(str(cliente["nombre"]), estilo_valor),
                Paragraph("<b>CHOFER:</b>", estilo_etiqueta),
                Paragraph(str(chofer["nombre"]), estilo_valor),
            ],
            [
                Paragraph("<b>NIT/CI:</b>", estilo_etiqueta),
                Paragraph(str(cliente["nit"]), estilo_valor),
                Paragraph("<b>CAMIÓN/PLACA:</b>", estilo_etiqueta),
                Paragraph(str(chofer["placa"]), estilo_valor),
            ],
            [
                Paragraph("<b>DIRECCIÓN:</b>", estilo_etiqueta),
                Paragraph(str(cliente["direccion"]), estilo_valor),
                Paragraph("<b>FORMA PAGO:</b>", estilo_etiqueta),
                Paragraph(str(montos["metodo_pago"]), estilo_valor),
            ]
        ]

        ancho_util = rep.tamanio_hoja[0] - 2 * rep.MARGEN
        tabla_datos = Table(
            datos_generales,
            colWidths=[1.8 * cm, (ancho_util / 2) - 1.8 * cm, 2.2 * cm, (ancho_util / 2) - 2.2 * cm]
        )
        tabla_datos.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 1.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
            ("LEFTPADDING", (0, 0), (-1, -1), 3),
            ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("BACKGROUND", (0, 0), (-1, -1), rep.COLOR_FILA_ALTERNA),
            ("BOX", (0, 0), (-1, -1), 0.5, rep.COLOR_BORDE),
        ]))
        rep._contenido.append(tabla_datos)
        rep.salto(0.2 * cm)

        # 2. Tabla de Productos Entregados
        rep.titulo_seccion("Detalle de Mercadería Entregada")
        columnas_prod = [
            ("Descripción de Producto", "producto"),
            ("Cant.", "cantidad"),
            ("P. Unit (Bs)", "precio_unitario"),
            ("Subtotal (Bs)", "subtotal")
        ]

        items_tabla = []
        for it in snapshot.get("items", []):
            nombre_p = it["producto"]
            if it.get("es_bonificacion"):
                nombre_p += " (BONIF.)"
            items_tabla.append({
                "producto": nombre_p,
                "cantidad": it["cantidad"],
                "precio_unitario": Decimal(str(it["precio_unitario"])),
                "subtotal": Decimal(str(it["subtotal"]))
            })

        if not items_tabla:
            items_tabla = [{
                "producto": "Sin ítems especificados",
                "cantidad": Decimal("0"),
                "precio_unitario": Decimal("0.00"),
                "subtotal": Decimal("0.00")
            }]

        rep.tabla(columnas_prod, items_tabla)
        rep.salto(0.2 * cm)

        # 3. Fila de Total Neto
        total_neto = Decimal(str(montos.get("importe_neto", 0.0)))
        fila_total = [
            [
                Paragraph("<b>TOTAL NETO A PAGAR / ENTREGADO (Bs):</b>", estilo_etiqueta),
                Paragraph(f"<b>Bs {total_neto:,.2f}</b>", ParagraphStyle(
                    "TotalValor",
                    fontName="Helvetica-Bold",
                    fontSize=10,
                    leading=12,
                    textColor=rep.COLOR_PRIMARIO,
                    alignment=2  # Right
                ))
            ]
        ]
        tabla_total = Table(fila_total, colWidths=[ancho_util - 4.0 * cm, 4.0 * cm])
        tabla_total.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
            ("BACKGROUND", (0, 0), (-1, -1), rep.COLOR_TOTAL),
            ("BOX", (0, 0), (-1, -1), 0.5, rep.COLOR_PRIMARIO),
        ]))
        rep._contenido.append(tabla_total)
        rep.salto(0.25 * cm)

        # 4. Adjuntar QR y verificación compacta (PIE_CORTO)
        rep.con_firmas(
            layout_tipo="PIE_CORTO",
            slots=slots,
            codigo_verificacion=codigo_verificacion
        )

        # Compilar PDF en memoria
        pdf_bytes = rep.a_pdf()

        # 5. Determinar total de páginas para posicionar los campos de firma en la última página
        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        total_paginas = int(reader.root["/Pages"]["/Count"])

        # 6. Calibrar slots para que apunten a la ÚLTIMA página
        slots_calibrados: List[SlotFirma] = []
        for s in slots:
            slot_calibrado = SlotFirma(
                clave=s.clave,
                orden=s.orden,
                etiqueta=s.etiqueta,
                pagina=total_paginas,
                x=s.x,
                y=s.y,
                ancho=s.ancho,
                alto=s.alto,
                obligatorio=s.obligatorio,
                roles_permitidos=s.roles_permitidos
            )
            slots_calibrados.append(slot_calibrado)

        # 7. Guardar muestra en dev_certs si la carpeta existe
        try:
            if RUTA_DEV_CERTS.exists():
                muestra_path = RUTA_DEV_CERTS / "muestra_venta_entrega.pdf"
                muestra_path.write_bytes(pdf_bytes)
                logger.info(f"Muestra de PDF guardada en {muestra_path}")
        except Exception as e:
            logger.warning(f"No se pudo guardar la muestra en dev_certs: {e}")

        return pdf_bytes, slots_calibrados
