"""Servicio generador de Reporte Oficial de Flujo de Caja para Firma Digital.

Reutiliza la consulta SQL de reporte_flujo_caja (ReportesRouter) y produce
un documento PDF corporativo con ReportLab que incluye la hoja anexa de firmas
con QR de verificación y distribución determinista de slots.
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

from app.Reportes.reporte import Reporte
from app.Reportes.LayoutFirmas import SlotFirma, layout_hoja_firmas
from app.Auth.AlcanceSucursal import AlcanceUsuario

logger = logging.getLogger(__name__)

RUTA_DEV_CERTS = Path(__file__).resolve().parent.parent.parent.parent / "dev_certs"


class FlujoCajaParametros(BaseModel):
    """Parámetros de filtrado para el Reporte de Flujo de Caja."""
    fecha_inicio: Optional[date] = Field(None, description="Fecha inicial del periodo (inclusive)")
    fecha_fin: Optional[date] = Field(None, description="Fecha final del periodo (inclusive)")
    tipo: Optional[str] = Field("TODOS", description="Tipo de movimiento: Ingreso, Egreso o TODOS")
    id_categoria: Optional[int] = Field(None, description="ID de categoría de movimiento de caja")
    id_cuenta_bancaria: Optional[int] = Field(None, description="ID de cuenta bancaria corporativa")
    metodo_pago: Optional[str] = Field("TODOS", description="Método de pago: Efectivo, Transferencia, QR, Cheque o TODOS")
    busqueda: Optional[str] = Field(None, description="Término de búsqueda en glosa, solicitante o referencia")


class FlujoCajaReporteService:
    """Generador del PDF oficial de Flujo de Caja con hoja de firmas digital."""

    @classmethod
    def generar_pdf(
        cls,
        db: Session,
        parametros: Dict[str, Any],
        alcance: AlcanceUsuario,
        codigo_verificacion: str,
        slots: List[SlotFirma],
    ) -> Tuple[bytes, List[SlotFirma]]:
        """Genera el PDF en memoria con ReportLab, consulta SQL optimizada y hoja de firmas."""
        filtros_modelo = FlujoCajaParametros(**parametros)

        where = ["1=1", 'COALESCE(mc."Anulado", false) = false']
        params = {}

        if alcance.sucursal_efectiva:
            where.append('mc."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = alcance.sucursal_efectiva

        if filtros_modelo.fecha_inicio:
            where.append('mc."FechaMovimiento"::date >= :f_ini')
            params["f_ini"] = filtros_modelo.fecha_inicio
        if filtros_modelo.fecha_fin:
            where.append('mc."FechaMovimiento"::date <= :f_fin')
            params["f_fin"] = filtros_modelo.fecha_fin
        if filtros_modelo.tipo and filtros_modelo.tipo != "TODOS":
            where.append('cat."TipoMovimiento" = :tipo')
            params["tipo"] = filtros_modelo.tipo
        if filtros_modelo.id_categoria:
            where.append('mc."IdCategoriaMovimientoCaja" = :id_cat')
            params["id_cat"] = filtros_modelo.id_categoria
        if filtros_modelo.id_cuenta_bancaria:
            where.append('mc."IdCuentaBancaria" = :id_banco')
            params["id_banco"] = filtros_modelo.id_cuenta_bancaria
        if filtros_modelo.metodo_pago and filtros_modelo.metodo_pago != "TODOS":
            where.append('mc."MetodoPago" ILIKE :metodo')
            params["metodo"] = f"%{filtros_modelo.metodo_pago}%"
        if filtros_modelo.busqueda and filtros_modelo.busqueda.strip():
            where.append('(mc."Descripcion" ILIKE :q OR mc."Solicitante" ILIKE :q OR mc."NumeroReferencia" ILIKE :q OR cat."NombreCategoria" ILIKE :q)')
            params["q"] = f"%{filtros_modelo.busqueda.strip()}%"

        where_sql = " AND ".join(where)

        sql = f"""
            SELECT 
                mc."IdMovimientoCaja" as "id",
                mc."FechaMovimiento" as "fecha_hora",
                cat."TipoMovimiento" as "tipo",
                mc."Monto" as "monto",
                COALESCE(cat."NombreCategoria", 'General') as "categoria",
                COALESCE(mc."Descripcion", '-') as "glosa",
                COALESCE(mc."Solicitante", 'Empresa') as "beneficiario",
                COALESCE(mc."NumeroReferencia", 'S/N') as "referencia",
                COALESCE(mc."MetodoPago", 'Efectivo') as "metodo_pago",
                b."NombreBanco" as "banco"
            FROM "MovimientoCaja" mc
            LEFT JOIN "AperturaCierreCaja" acc ON mc."IdAperturaCierreCaja" = acc."IdAperturaCierreCaja"
            LEFT JOIN "Caja" c_caja ON acc."IdCaja" = c_caja."IdCaja"
            LEFT JOIN "CategoriaMovimientoCaja" cat ON mc."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            LEFT JOIN "CuentaBancariaEmpresa" b ON mc."IdCuentaBancaria" = b."IdCuentaBancaria"
            WHERE {where_sql}
            ORDER BY mc."FechaMovimiento" DESC, mc."IdMovimientoCaja" DESC;
        """
        rows = db.execute(text(sql), params).mappings().fetchall()
        items = [dict(r) for r in rows]

        total_ingresos = sum(Decimal(str(i["monto"] or 0)) for i in items if i["tipo"] == "Ingreso")
        total_egresos = sum(Decimal(str(i["monto"] or 0)) for i in items if i["tipo"] == "Egreso")
        saldo_neto = total_ingresos - total_egresos

        # Construcción del Reporte
        dict_filtros = {}
        if filtros_modelo.fecha_inicio:
            dict_filtros["Desde"] = str(filtros_modelo.fecha_inicio)
        if filtros_modelo.fecha_fin:
            dict_filtros["Hasta"] = str(filtros_modelo.fecha_fin)
        if filtros_modelo.tipo and filtros_modelo.tipo != "TODOS":
            dict_filtros["Tipo"] = filtros_modelo.tipo
        if alcance.sucursal_efectiva:
            dict_filtros["Sucursal"] = f"Sede #{alcance.sucursal_efectiva}"
        else:
            dict_filtros["Sucursal"] = "Consolidado Nacional"

        rep = Reporte(
            titulo="Reporte Oficial de Flujo de Caja y Tesorería",
            subtitulo="Papelera Blanquita - Balance Oficial con Firma Digital",
            filtros=dict_filtros,
            generado_en=datetime.now()
        )

        rep.titulo_seccion("1. Balance Resumen del Periodo")
        columnas_resumen = [
            ("Concepto", "concepto"),
            ("Monto (Bs)", "monto")
        ]
        filas_resumen = [
            {"concepto": "Total Ingresos Operativos y Cobranzas", "monto": total_ingresos},
            {"concepto": "Total Egresos y Pagos Operativos", "monto": total_egresos},
            {"concepto": "Saldo Neto de Caja", "monto": saldo_neto}
        ]
        rep.tabla(columnas_resumen, filas_resumen)
        rep.salto(0.4 * 28.3465)  # 0.4 cm

        rep.titulo_seccion("2. Detalle de Movimientos Registrados")
        columnas_detalle = [
            ("Fecha", "fecha_hora"),
            ("Tipo", "tipo"),
            ("Categoría", "categoria"),
            ("Beneficiario / Solicitante", "beneficiario"),
            ("Glosa / Detalle", "glosa"),
            ("Método", "metodo_pago"),
            ("Monto (Bs)", "monto")
        ]

        # Si no hay filas, agregamos fila vacía para visualización limpia
        if not items:
            filas_detalle = [{
                "fecha_hora": "-",
                "tipo": "-",
                "categoria": "-",
                "beneficiario": "Sin movimientos registrados para el filtro",
                "glosa": "-",
                "metodo_pago": "-",
                "monto": Decimal("0.00")
            }]
        else:
            filas_detalle = items

        rep.tabla(columnas_detalle, filas_detalle)

        # Adjuntar Hoja de Firmas con QR
        rep.con_firmas(
            layout_tipo="HOJA_FIRMAS",
            slots=slots,
            codigo_verificacion=codigo_verificacion
        )

        pdf_bytes = rep.a_pdf()

        # Determinar el número total de páginas compiladas
        reader = PdfFileReader(io.BytesIO(pdf_bytes))
        total_paginas = int(reader.root["/Pages"]["/Count"])

        # Calibrar los slots para que apunten a la última página (la hoja de firmas)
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

        # Guardar muestra en dev_certs si la carpeta existe
        try:
            if RUTA_DEV_CERTS.exists():
                muestra_path = RUTA_DEV_CERTS / "muestra_flujo_caja.pdf"
                muestra_path.write_bytes(pdf_bytes)
                logger.info(f"Muestra de PDF guardada en {muestra_path}")
        except Exception as e:
            logger.warning(f"No se pudo guardar la muestra de PDF en dev_certs: {e}")

        return pdf_bytes, slots_calibrados
