import io
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


EMPRESA_RAZON = "SHEMA ASOCIADOS S.R.L. — PAPELERA BLANQUITA"
EMPRESA_NIT = "NIT: 335142029 | Nro. Patronal: 060-210-348"
EMPRESA_DIR = "Zona Lajastambo, Barrio Villa Tunari S/N — Sucre, Bolivia"

COLOR_PRIMARIO = colors.HexColor("#0F2A44")
COLOR_SECUNDARIO = colors.HexColor("#E8EEF5")
COLOR_BORDE = colors.HexColor("#CBD5E1")
COLOR_TOTAL_BG = colors.HexColor("#F1F5F9")


def _fmt_bs(val: Any) -> str:
    try:
        return f"{float(val or 0):,.2f}"
    except Exception:
        return "0.00"


def _fmt_fecha(val: Any) -> str:
    if isinstance(val, (datetime, date)):
        return val.strftime("%d/%m/%Y")
    return str(val or "")


class ContabilidadReportesExportService:
    """Generador oficial de libros contables, comprobantes y estados financieros (PDF + Excel)."""

    # =========================================================
    # EXPORTACIÓN PDF FORMAL (REPORTLAB)
    # =========================================================
    def _build_pdf_doc(self, titulo: str, subtitulo: str, story: List[Any], incluir_firmas: bool = True) -> bytes:
        buf = io.BytesIO()
        doc = SimpleDocTemplate(
            buf,
            pagesize=letter,
            leftMargin=1.4 * cm,
            rightMargin=1.4 * cm,
            topMargin=1.5 * cm,
            bottomMargin=1.8 * cm,
            title=titulo,
        )

        styles = getSampleStyleSheet()
        st_empresa = ParagraphStyle("Emp", parent=styles["Normal"], fontSize=10, leading=12, fontName="Helvetica-Bold", textColor=COLOR_PRIMARIO, alignment=1)
        st_meta = ParagraphStyle("Meta", parent=styles["Normal"], fontSize=7.5, leading=10, textColor=colors.HexColor("#475569"), alignment=1)
        st_tit = ParagraphStyle("Tit", parent=styles["Heading2"], fontSize=12, leading=15, fontName="Helvetica-Bold", textColor=COLOR_PRIMARIO, alignment=1, spaceBefore=6, spaceAfter=2)
        st_sub = ParagraphStyle("Sub", parent=styles["Normal"], fontSize=8.5, leading=11, textColor=colors.HexColor("#334155"), alignment=1, spaceAfter=8)

        cabecera = [
            Paragraph(EMPRESA_RAZON, st_empresa),
            Paragraph(f"{EMPRESA_NIT} | {EMPRESA_DIR}", st_meta),
            Paragraph(titulo.upper(), st_tit),
            Paragraph(subtitulo, st_sub),
        ]

        elementos = cabecera + story
        if incluir_firmas:
            elementos.append(Spacer(1, 22))
            firmas_tbl = Table(
                [
                    ["____________________________________", "____________________________________"],
                    ["Elaborado por: Contador General", "V° B° Gerencia General"],
                    ["Sello / Matrícula Profesional", "Representante Legal"],
                ],
                colWidths=[8.8 * cm, 8.8 * cm],
            )
            firmas_tbl.setStyle(TableStyle([
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("TEXTCOLOR", (0, 2), (-1, 2), colors.HexColor("#64748B")),
            ]))
            elementos.append(firmas_tbl)

        def _footer(canvas, doc_obj):
            canvas.saveState()
            canvas.setFont("Helvetica", 7.5)
            canvas.setFillColor(colors.HexColor("#64748B"))
            canvas.drawString(1.4 * cm, 1.0 * cm, f"Emitido: {datetime.now().strftime('%d/%m/%Y %H:%M')} — Sistema ERP Blanquita")
            canvas.drawRightString(letter[0] - 1.4 * cm, 1.0 * cm, f"Folio N° {doc_obj.page}")
            canvas.restoreState()

        doc.build(elementos, onFirstPage=_footer, onLaterPages=_footer)
        return buf.getvalue()

    def _tabla_pdf_estandar(self, filas: List[List[Any]], col_widths: List[float], align_right_cols: Optional[List[int]] = None, has_total_row: bool = False) -> Table:
        tbl = Table(filas, colWidths=col_widths, repeatRows=1)
        estilos = [
            ("BACKGROUND", (0, 0), (-1, 0), COLOR_PRIMARIO),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 7.8),
            ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
            ("FONTSIZE", (0, 1), (-1, -1), 7.5),
            ("GRID", (0, 0), (-1, -1), 0.35, COLOR_BORDE),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("ROWBACKGROUNDS", (0, 1), (-1, -2 if has_total_row else -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ]
        for col in (align_right_cols or []):
            estilos.append(("ALIGN", (col, 0), (col, -1), "RIGHT"))
        if has_total_row and len(filas) > 1:
            estilos.extend([
                ("BACKGROUND", (0, -1), (-1, -1), COLOR_TOTAL_BG),
                ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                ("LINEABOVE", (0, -1), (-1, -1), 1.0, COLOR_PRIMARIO),
            ])
        tbl.setStyle(TableStyle(estilos))
        return tbl

    def ExportarComprobantePDF(self, asiento: Dict[str, Any]) -> bytes:
        styles = getSampleStyleSheet()
        st_lbl = ParagraphStyle("Lbl", parent=styles["Normal"], fontSize=8, leading=11)
        info_tbl = Table([
            [f"Comprobante N°: {asiento['NumeroComprobante']}", f"Tipo: {asiento['TipoComprobante']}", f"Estado: {asiento['Estado']}"],
            [f"Fecha: {_fmt_fecha(asiento['FechaAsiento'])}", f"Sucursal: {asiento.get('NombreSucursal') or 'Central'}", f"Periodo: {asiento.get('NombrePeriodo') or ''}"],
            [Paragraph(f"<b>Glosa:</b> {asiento['Glosa']}", st_lbl), "", f"Origen: {asiento.get('OrigenModulo', 'MANUAL')}"],
        ], colWidths=[6.6 * cm, 6.0 * cm, 5.6 * cm])
        info_tbl.setStyle(TableStyle([
            ("SPAN", (0, 2), (1, 2)),
            ("BACKGROUND", (0, 0), (-1, -1), COLOR_SECUNDARIO),
            ("BOX", (0, 0), (-1, -1), 0.6, COLOR_PRIMARIO),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ]))

        st_det = ParagraphStyle("Det", parent=styles["Normal"], fontSize=7.3, leading=9.5)
        filas: List[List[Any]] = [["#", "Código", "Cuenta Contable", "Detalle / Glosa Línea", "Debe (Bs.)", "Haber (Bs.)"]]
        for det in asiento.get("Detalles", []):
            filas.append([
                str(det["NroLinea"]),
                det["CodigoCuenta"],
                Paragraph(det["NombreCuenta"], st_det),
                Paragraph(det.get("GlosaLinea") or det.get("ReferenciaDoc") or "", st_det),
                _fmt_bs(det["Debe"]),
                _fmt_bs(det["Haber"]),
            ])
        filas.append(["", "", "", "TOTALES IGUALES (Bs.)", _fmt_bs(asiento["TotalDebe"]), _fmt_bs(asiento["TotalHaber"])])
        det_tbl = self._tabla_pdf_estandar(
            filas,
            [0.8 * cm, 2.2 * cm, 5.4 * cm, 5.0 * cm, 2.4 * cm, 2.4 * cm],
            align_right_cols=[4, 5],
            has_total_row=True,
        )
        return self._build_pdf_doc(
            f"Comprobante de {asiento['TipoComprobante']}",
            f"Expresado en Bolivianos (Bs.) — Registro Contable N° {asiento['NumeroComprobante']}",
            [info_tbl, Spacer(1, 10), det_tbl],
        )

    def ExportarLibroDiarioPDF(self, data: Dict[str, Any], subtitulo: str) -> bytes:
        styles = getSampleStyleSheet()
        st = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=7, leading=9)
        filas: List[List[Any]] = [["Fecha", "Comprobante", "Código", "Cuenta / Glosa", "Debe (Bs.)", "Haber (Bs.)"]]
        for a in data.get("items", []):
            if a.get("Estado") != "CONTABILIZADO":
                continue
            filas.append([
                _fmt_fecha(a["FechaAsiento"]),
                a["NumeroComprobante"],
                a["TipoComprobante"][:3],
                Paragraph(f"<b>{a['Glosa']}</b>", st),
                "", "",
            ])
            for d in a.get("Detalles", []):
                filas.append([
                    "",
                    d.get("ReferenciaDoc") or "",
                    d["CodigoCuenta"],
                    Paragraph(f"{d['NombreCuenta']}" + (f" — <i>{d['GlosaLinea']}</i>" if d.get("GlosaLinea") else ""), st),
                    _fmt_bs(d["Debe"]) if float(d["Debe"] or 0) > 0 else "",
                    _fmt_bs(d["Haber"]) if float(d["Haber"] or 0) > 0 else "",
                ])
        filas.append(["", "", "", "TOTAL LIBRO DIARIO (Bs.)", _fmt_bs(data.get("suma_debe")), _fmt_bs(data.get("suma_haber"))])
        tbl = self._tabla_pdf_estandar(filas, [2.0 * cm, 2.8 * cm, 2.1 * cm, 6.9 * cm, 2.2 * cm, 2.2 * cm], [4, 5], True)
        return self._build_pdf_doc("Libro Diario General", f"{subtitulo} — Expresado en Bolivianos (Bs.)", [tbl])

    def ExportarLibroMayorPDF(self, data: Dict[str, Any], subtitulo: str) -> bytes:
        cta = data["cuenta"]
        styles = getSampleStyleSheet()
        st = ParagraphStyle("CellM", parent=styles["Normal"], fontSize=7.2, leading=9.5)
        filas: List[List[Any]] = [["Fecha", "Comprobante", "Glosa", "Debe (Bs.)", "Haber (Bs.)", "Saldo (Bs.)"]]
        filas.append(["", "SALDO INICIAL", f"Cuenta {cta['Codigo']} — {cta['Nombre']}", "0.00", "0.00", _fmt_bs(data["saldo_inicial"])])
        for m in data.get("movimientos", []):
            filas.append([
                _fmt_fecha(m["FechaAsiento"]),
                m["NumeroComprobante"],
                Paragraph(str(m.get("Glosa") or ""), st),
                _fmt_bs(m["Debe"]),
                _fmt_bs(m["Haber"]),
                _fmt_bs(m["SaldoCorrido"]),
            ])
        filas.append(["", "", "TOTALES Y SALDO FINAL (Bs.)", _fmt_bs(data["total_debe"]), _fmt_bs(data["total_haber"]), _fmt_bs(data["saldo_final"])])
        tbl = self._tabla_pdf_estandar(filas, [2.0 * cm, 2.9 * cm, 6.7 * cm, 2.2 * cm, 2.2 * cm, 2.2 * cm], [3, 4, 5], True)
        return self._build_pdf_doc(
            f"Libro Mayor — {cta['Codigo']} {cta['Nombre']}",
            f"{subtitulo} — Naturaleza {cta['Naturaleza']} — Expresado en Bolivianos (Bs.)",
            [tbl],
        )

    def ExportarSumasYSaldosPDF(self, data: Dict[str, Any], subtitulo: str) -> bytes:
        filas: List[List[Any]] = [["Código", "Cuenta Contable", "Suma Debe", "Suma Haber", "Saldo Deudor", "Saldo Acreedor"]]
        for f in data.get("filas", []):
            filas.append([
                f["Codigo"], f["Nombre"],
                _fmt_bs(f["SumaDebe"]), _fmt_bs(f["SumaHaber"]),
                _fmt_bs(f["SaldoDeudor"]), _fmt_bs(f["SaldoAcreedor"]),
            ])
        t = data["totales"]
        filas.append([
            "", "TOTALES GENERALES (Bs.)",
            _fmt_bs(t["suma_debe"]), _fmt_bs(t["suma_haber"]),
            _fmt_bs(t["saldo_deudor"]), _fmt_bs(t["saldo_acreedor"]),
        ])
        tbl = self._tabla_pdf_estandar(filas, [2.1 * cm, 7.3 * cm, 2.2 * cm, 2.2 * cm, 2.2 * cm, 2.2 * cm], [2, 3, 4, 5], True)
        return self._build_pdf_doc("Balance de Comprobación de Sumas y Saldos", f"{subtitulo} — Expresado en Bolivianos (Bs.)", [tbl])

    def ExportarEstadosFinancierosPDF(self, eeff: Dict[str, Any], tipo: str, subtitulo: str) -> bytes:
        er = eeff["estado_resultados"]
        bg = eeff["balance_general"]
        if tipo == "resultados":
            filas: List[List[Any]] = [["Código", "Rubro / Cuenta", "Importe Parcial (Bs.)", "Total Grupo (Bs.)"]]
            filas.append(["4", "INGRESOS OPERATIVOS", "", _fmt_bs(er["total_ingresos"])])
            for r in er["ingresos"]:
                filas.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
            filas.append(["5.1", "(-) COSTOS DE OPERACIÓN Y COMPRAS", "", _fmt_bs(er["total_costos"])])
            for r in er["costos"]:
                filas.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
            filas.append(["", "UTILIDAD BRUTA", "", _fmt_bs(er["utilidad_bruta"])])
            filas.append(["5.2", "(-) GASTOS OPERATIVOS Y ADMINISTRATIVOS", "", _fmt_bs(er["total_gastos"])])
            for r in er["gastos"]:
                filas.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
            filas.append(["", "RESULTADO DEL EJERCICIO (UTILIDAD / PÉRDIDA NETA)", "", _fmt_bs(er["resultado_ejercicio"])])
            tbl = self._tabla_pdf_estandar(filas, [2.3 * cm, 10.1 * cm, 2.9 * cm, 2.9 * cm], [2, 3], True)
            return self._build_pdf_doc("Estado de Resultados", f"{subtitulo} — Expresado en Bolivianos (Bs.)", [tbl])

        filas_bg: List[List[Any]] = [["Código", "Cuenta Patrimonial", "Saldo (Bs.)", "Total Grupo (Bs.)"]]
        filas_bg.append(["1", "ACTIVO", "", _fmt_bs(bg["total_activo"])])
        for r in bg["activos"]:
            filas_bg.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
        filas_bg.append(["2", "PASIVO", "", _fmt_bs(bg["total_pasivo"])])
        for r in bg["pasivos"]:
            filas_bg.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
        filas_bg.append(["3", "PATRIMONIO NETO", "", _fmt_bs(bg["total_patrimonio"])])
        for r in bg["patrimonio"]:
            filas_bg.append([r["Codigo"], r["Nombre"], _fmt_bs(r["Saldo"]), ""])
        filas_bg.append(["", "TOTAL PASIVO + PATRIMONIO (Bs.)", "", _fmt_bs(bg["total_pasivo_patrimonio"])])
        tbl = self._tabla_pdf_estandar(filas_bg, [2.3 * cm, 10.1 * cm, 2.9 * cm, 2.9 * cm], [2, 3], True)
        return self._build_pdf_doc("Balance General", f"{subtitulo} — Expresado en Bolivianos (Bs.)", [tbl])

    def ExportarRCVPDF(self, data: Dict[str, Any], subtitulo: str) -> bytes:
        filas: List[List[Any]] = [["Fecha", "N° Factura", "NIT / CI", "Razón Social", "Total (Bs.)", "IVA 13%", "Neto 87%"]]
        for r in data.get("filas", []):
            filas.append([
                _fmt_fecha(r["FechaAsiento"]),
                r.get("NumeroFactura") or "-",
                r.get("NitContraparte") or "0",
                str(r.get("RazonSocialContraparte") or "")[:34],
                _fmt_bs(r["ImporteTotal"]),
                _fmt_bs(r["Iva13"]),
                _fmt_bs(r["ImporteNeto"]),
            ])
        t = data["totales"]
        filas.append(["", "", "", f"TOTAL {t['cantidad']} REGISTRO(S)", _fmt_bs(t["importe_total"]), _fmt_bs(t["iva_13"]), _fmt_bs(t["importe_neto"])])
        tbl = self._tabla_pdf_estandar(filas, [2.0 * cm, 2.2 * cm, 2.2 * cm, 5.8 * cm, 2.0 * cm, 2.0 * cm, 2.0 * cm], [4, 5, 6], True)
        return self._build_pdf_doc(f"Registro Auxiliar RCV — {data['tipo']}", f"{subtitulo} — Formato Referencial SIAT", [tbl])

    # =========================================================
    # EXPORTACIÓN EXCEL (OPENPYXL)
    # =========================================================
    def _wb_con_encabezado(self, nombre_hoja: str, titulo: str, subtitulo: str, headers: List[str], rows: List[List[Any]]) -> bytes:
        wb = Workbook()
        ws = wb.active
        ws.title = nombre_hoja[:31]

        fill_hdr = PatternFill(start_color="0F2A44", end_color="0F2A44", fill_type="solid")
        font_title = Font(name="Calibri", size=13, bold=True, color="0F2A44")
        font_sub = Font(name="Calibri", size=10, italic=True, color="475569")
        font_th = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        thin = Side(border_style="thin", color="CBD5E1")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)

        ws.cell(row=1, column=1, value=EMPRESA_RAZON).font = font_title
        ws.cell(row=2, column=1, value=f"{titulo} — {subtitulo}").font = font_sub

        hdr_row = 4
        for col_idx, h in enumerate(headers, start=1):
            c = ws.cell(row=hdr_row, column=col_idx, value=h)
            c.fill = fill_hdr
            c.font = font_th
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.border = border

        for r_idx, row in enumerate(rows, start=hdr_row + 1):
            for c_idx, val in enumerate(row, start=1):
                c = ws.cell(row=r_idx, column=c_idx, value=val)
                c.border = border
                if isinstance(val, (int, float)):
                    c.number_format = "#,##0.00"
                    c.alignment = Alignment(horizontal="right")

        for col_idx in range(1, len(headers) + 1):
            col_letter = get_column_letter(col_idx)
            max_len = max((len(str(ws.cell(row=r, column=col_idx).value or "")) for r in range(hdr_row, len(rows) + hdr_row + 1)), default=12)
            ws.column_dimensions[col_letter].width = min(max(max_len + 4, 14), 52)

        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()

    def ExportarExcel(self, tipo_reporte: str, data: Dict[str, Any], subtitulo: str) -> bytes:
        tr = tipo_reporte.lower()
        if tr == "diario":
            rows = []
            for a in data.get("items", []):
                if a.get("Estado") != "CONTABILIZADO":
                    continue
                for d in a.get("Detalles", []):
                    rows.append([
                        _fmt_fecha(a["FechaAsiento"]), a["NumeroComprobante"], a["TipoComprobante"],
                        a.get("NombreSucursal") or "", d["CodigoCuenta"], d["NombreCuenta"],
                        d.get("GlosaLinea") or a["Glosa"], float(d["Debe"] or 0), float(d["Haber"] or 0),
                    ])
            return self._wb_con_encabezado("Libro Diario", "LIBRO DIARIO GENERAL", subtitulo,
                                           ["Fecha", "Comprobante", "Tipo", "Sucursal", "Código", "Cuenta", "Glosa", "Debe (Bs.)", "Haber (Bs.)"], rows)

        if tr == "mayor":
            rows = [["", "SALDO INICIAL", "", 0.0, 0.0, float(data["saldo_inicial"])]]
            for m in data.get("movimientos", []):
                rows.append([_fmt_fecha(m["FechaAsiento"]), m["NumeroComprobante"], m.get("Glosa") or "",
                             float(m["Debe"]), float(m["Haber"]), float(m["SaldoCorrido"])])
            rows.append(["", "TOTALES Y SALDO FINAL", "", float(data["total_debe"]), float(data["total_haber"]), float(data["saldo_final"])])
            cta = data["cuenta"]
            return self._wb_con_encabezado("Libro Mayor", f"LIBRO MAYOR {cta['Codigo']} - {cta['Nombre']}", subtitulo,
                                           ["Fecha", "Comprobante", "Glosa", "Debe (Bs.)", "Haber (Bs.)", "Saldo (Bs.)"], rows)

        if tr == "sumas-saldos":
            rows = [[f["Codigo"], f["Nombre"], f["TipoCuenta"], float(f["SumaDebe"]), float(f["SumaHaber"]),
                     float(f["SaldoDeudor"]), float(f["SaldoAcreedor"])] for f in data.get("filas", [])]
            t = data["totales"]
            rows.append(["", "TOTALES", "", t["suma_debe"], t["suma_haber"], t["saldo_deudor"], t["saldo_acreedor"]])
            return self._wb_con_encabezado("Sumas y Saldos", "BALANCE DE SUMAS Y SALDOS", subtitulo,
                                           ["Código", "Cuenta", "Tipo", "Suma Debe", "Suma Haber", "Saldo Deudor", "Saldo Acreedor"], rows)

        if tr in ("resultados", "balance-general"):
            er = data["estado_resultados"]
            bg = data["balance_general"]
            if tr == "resultados":
                rows = [[r["Codigo"], r["Nombre"], r["TipoCuenta"], float(r["Saldo"])] for r in er["ingresos"] + er["costos"] + er["gastos"]]
                rows.append(["", "RESULTADO DEL EJERCICIO", "NETO", er["resultado_ejercicio"]])
                return self._wb_con_encabezado("Estado Resultados", "ESTADO DE RESULTADOS", subtitulo, ["Código", "Cuenta", "Clase", "Saldo (Bs.)"], rows)
            rows = [[r["Codigo"], r["Nombre"], r["TipoCuenta"], float(r["Saldo"])] for r in bg["activos"] + bg["pasivos"] + bg["patrimonio"]]
            rows.append(["", "TOTAL ACTIVO", "ACTIVO", bg["total_activo"]])
            rows.append(["", "TOTAL PASIVO + PATRIMONIO", "ECUACIÓN", bg["total_pasivo_patrimonio"]])
            return self._wb_con_encabezado("Balance General", "BALANCE GENERAL", subtitulo, ["Código", "Cuenta", "Clase", "Saldo (Bs.)"], rows)

        if tr == "rcv":
            rows = [[_fmt_fecha(r["FechaAsiento"]), r.get("NumeroFactura") or "-", r.get("NitContraparte") or "0",
                     r.get("RazonSocialContraparte") or "", float(r["ImporteTotal"]), float(r["Iva13"]), float(r["ImporteNeto"])]
                    for r in data.get("filas", [])]
            return self._wb_con_encabezado(f"RCV {data['tipo']}", f"AUXILIAR RCV ({data['tipo']})", subtitulo,
                                           ["Fecha", "N° Factura", "NIT / CI", "Razón Social", "Importe Total", "IVA 13%", "Importe Neto"], rows)

        rows = [[d["NroLinea"], d["CodigoCuenta"], d["NombreCuenta"], d.get("GlosaLinea") or "", float(d["Debe"]), float(d["Haber"])]
                for d in data.get("Detalles", [])]
        return self._wb_con_encabezado("Comprobante", f"COMPROBANTE {data.get('NumeroComprobante')}", subtitulo,
                                       ["#", "Código", "Cuenta", "Glosa Línea", "Debe (Bs.)", "Haber (Bs.)"], rows)
