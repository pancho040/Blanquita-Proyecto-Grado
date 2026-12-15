"""
Servicio de pre-validación, detección de duplicados contra BD, generación de plantillas
con datos de prueba y confirmación atómica para importaciones contables de Excel.
"""
import io
from datetime import datetime, date
from typing import Any
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.Repository.Contabilidad.TesoreriaRepository import TesoreriaRepository
from app.Repository.Contabilidad.CuentasCobrarRepository import CuentasCobrarRepository
from app.Repository.Contabilidad.CuentasPagarRepository import CuentasPagarRepository
from app.Repository.Logistica.ClienteRepository import ClienteRepository


TIPOS_VALIDOS = ("flujo-caja", "cuentas-cobrar", "notas-venta", "proveedores")

ESQUEMAS_COLUMNAS = {
    "flujo-caja": [
        {"key": "fecha", "label": "Fecha", "type": "date", "required": True},
        {"key": "nota_codigo", "label": "Código / Nota", "type": "text", "required": False},
        {"key": "solicitante", "label": "Solicitante", "type": "text", "required": False},
        {"key": "descripcion", "label": "Descripción", "type": "text", "required": True},
        {"key": "tipo", "label": "Tipo (INGRESO/EGRESO)", "type": "select", "options": ["INGRESO", "EGRESO"], "required": True},
        {"key": "monto", "label": "Monto (Bs.)", "type": "number", "required": True},
        {"key": "respaldo", "label": "Respaldo / Ref.", "type": "text", "required": False},
    ],
    "cuentas-cobrar": [
        {"key": "cliente", "label": "Cliente", "type": "text", "required": True},
        {"key": "numero_nota", "label": "N° Nota Venta", "type": "text", "required": True},
        {"key": "fecha_despacho", "label": "Fecha Despacho", "type": "date", "required": True},
        {"key": "monto_total", "label": "Monto Total (Bs.)", "type": "number", "required": True},
        {"key": "abono", "label": "Abono Inicial (Bs.)", "type": "number", "required": False},
        {"key": "saldo_pendiente", "label": "Saldo Pendiente (Bs.)", "type": "number", "required": True},
        {"key": "banco", "label": "Banco (BU/BNB)", "type": "text", "required": False},
        {"key": "observacion", "label": "Observación", "type": "text", "required": False},
    ],
    "notas-venta": [
        {"key": "numero_nota", "label": "N° Nota Venta", "type": "text", "required": True},
        {"key": "fecha", "label": "Fecha Venta", "type": "date", "required": True},
        {"key": "cliente", "label": "Cliente", "type": "text", "required": True},
        {"key": "destino", "label": "Destino", "type": "text", "required": False},
        {"key": "chofer", "label": "Chofer", "type": "text", "required": False},
        {"key": "placa", "label": "Placa", "type": "text", "required": False},
        {"key": "total_bruto", "label": "Total Bruto (Bs.)", "type": "number", "required": True},
        {"key": "descuento", "label": "Descuento (Bs.)", "type": "number", "required": False},
        {"key": "importe_neto", "label": "Importe Neto (Bs.)", "type": "number", "required": True},
    ],
    "proveedores": [
        {"key": "proveedor", "label": "Proveedor", "type": "text", "required": True},
        {"key": "fecha_recepcion", "label": "Fecha Recepción", "type": "date", "required": True},
        {"key": "numero_nota", "label": "N° Nota Entrega", "type": "text", "required": False},
        {"key": "numero_factura", "label": "N° Factura", "type": "text", "required": True},
        {"key": "concepto", "label": "Concepto / Material", "type": "text", "required": True},
        {"key": "peso_kg", "label": "Peso (Kg)", "type": "number", "required": False},
        {"key": "total_pagar", "label": "Total Facturado (Bs.)", "type": "number", "required": True},
        {"key": "banco", "label": "Banco (BU/BNB)", "type": "text", "required": False},
    ],
}


def normalizar_tipo_importacion(tipo: str) -> str:
    t = str(tipo or "").strip().lower().replace("_", "-")
    if t in ("cuentas-proveedor", "cuentas-pagar", "cxp"):
        return "proveedores"
    if t in ("cxc",):
        return "cuentas-cobrar"
    if t not in TIPOS_VALIDOS:
        raise ValueError(f"Tipo de importación no soportado: '{tipo}'. Válidos: {', '.join(TIPOS_VALIDOS)}")
    return t


class ExcelStagingService:
    def __init__(self, db: Session):
        self.db = db
        self.tesoreria_repo = TesoreriaRepository(db)
        self.cxc_repo = CuentasCobrarRepository(db)
        self.cxp_repo = CuentasPagarRepository(db)
        self.cliente_repo = ClienteRepository(db)

    @staticmethod
    def _parse_date(val) -> date | None:
        if not val:
            return None
        if isinstance(val, datetime):
            return val.date()
        if isinstance(val, date):
            return val
        s = str(val).strip()
        if not s:
            return None
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d/%m/%y", "%Y/%m/%d", "%d-%m-%Y"):
            try:
                return datetime.strptime(s[:10], fmt).date()
            except ValueError:
                pass
        return None

    @staticmethod
    def _parse_float(val) -> float | None:
        if val is None or str(val).strip() in ("", "-"):
            return 0.0
        s = str(val).strip().replace(",", "")
        if s.startswith("#"):
            return None
        try:
            return round(float(s), 2)
        except ValueError:
            return None

    # =========================================================================
    # 1. GENERADOR DE PLANTILLAS .XLSX CON DATOS DE PRUEBA REALISTAS
    # =========================================================================
    def generar_plantilla_xlsx(self, tipo: str) -> tuple[bytes, str]:
        tipo_norm = normalizar_tipo_importacion(tipo)
        hoy = date.today().isoformat()
        wb = openpyxl.Workbook()
        ws = wb.active

        header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
        header_font = Font(color="FFFFFF", bold=True, size=10)

        if tipo_norm == "flujo-caja":
            ws.title = "Flujo_Caja_Demo"
            headers = ["fecha", "nota_codigo", "solicitante", "descripcion", "tipo", "monto", "respaldo"]
            rows = [
                [hoy, "ING-DEMO-01", "Ventas Planta", "Ingreso por venta directa mostrador Sucre", "INGRESO", 1850.00, "REC-101"],
                [hoy, "SC-DEMO-01", "Marcos Condori", "Compra de combustible diésel camión ruta 101", "EGRESO", 320.50, "FAC-4510"],
                [hoy, "SC-DEMO-02", "Logística Sucre", "Material de embalaje y cinta industrial", "EGRESO", 145.00, "FAC-4511"],
                [hoy, "ING-DEMO-02", "Cobranza Ruta", "Depósito recaudación supermercados centro", "INGRESO", 2400.00, "DEP-8821"],
            ]
            filename = "plantilla_demo_flujo_caja.xlsx"
        elif tipo_norm == "cuentas-cobrar":
            ws.title = "Cuentas_Cobrar_Demo"
            headers = ["cliente", "numero_nota", "fecha_despacho", "monto_total", "abono", "saldo_pendiente", "banco", "observacion"]
            rows = [
                ["Supermercado SAS S.R.L.", "NV-DEMO-2001", hoy, 1600.00, 600.00, 1000.00, "BU", "Crédito 15 días entrega semanal"],
                ["Distribuidora Chuquisaca S.R.L.", "NV-DEMO-2002", hoy, 950.00, 0.00, 950.00, "BNB", "Pendiente de cobro en ruta"],
                ["Farmacia San Agustín Ltda.", "NV-DEMO-2003", hoy, 540.00, 540.00, 0.00, "BU", "Cancelado al contado"],
            ]
            filename = "plantilla_demo_cuentas_cobrar.xlsx"
        elif tipo_norm == "notas-venta":
            ws.title = "Notas_Venta_Demo"
            headers = ["numero_nota", "fecha", "cliente", "destino", "chofer", "placa", "total_bruto", "descuento", "importe_neto"]
            rows = [
                ["NV-CAM-3001", hoy, "Supermercado SAS S.R.L.", "Sucre", "Marcos Condori", "4218-LKP", 1800.00, 50.00, 1750.00],
                ["NV-CAM-3002", hoy, "Mercamax Comercial S.R.L.", "Sucre", "Rodrigo Quispe", "3910-BGT", 1240.00, 0.00, 1240.00],
                ["NV-CAM-3003", hoy, "Comercial La Loma", "Potosí", "Alejandro Vargas", "5102-RTY", 2150.00, 100.00, 2050.00],
            ]
            filename = "plantilla_demo_notas_venta.xlsx"
        else:  # proveedores
            ws.title = "Cuentas_Proveedores_Demo"
            headers = ["proveedor", "fecha_recepcion", "numero_nota", "numero_factura", "concepto", "peso_kg", "total_pagar", "banco"]
            rows = [
                ["MULTIFLEX S.R.L.", hoy, "NE-9001", "FAC-7001", "Bobina papel higiénico jumbo 20g", 850.0, 6800.00, "BU"],
                ["DISPROQUIMICOS", hoy, "NE-9002", "FAC-7002", "Adhesivo industrial y químicos de proceso", 120.0, 1450.00, "BNB"],
                ["COLMAFLEX", hoy, "NE-9003", "FAC-7003", "Bolsas polietileno empaque EcoPack", 200.0, 2300.00, "BU"],
            ]
            filename = "plantilla_demo_cuentas_pagar.xlsx"

        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center")

        for r in rows:
            ws.append(r)

        for col in ws.columns:
            max_len = max(len(str(c.value or "")) for c in col)
            ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 38)

        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue(), filename

    # =========================================================================
    # 2. EXTRAER FILAS CRUDAS DESDE ARCHIVO EXCEL (PLANTILLA O FORMATO LEGADO)
    # =========================================================================
    def extraer_filas_excel(self, tipo: str, file_bytes: bytes) -> list[dict]:
        tipo_norm = normalizar_tipo_importacion(tipo)
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True, read_only=True)
        filas_extraidas: list[dict] = []

        try:
            ws = wb.active
            primeras = list(ws.iter_rows(min_row=1, max_row=2, values_only=True))
            headers_norm = [str(c or "").strip().lower() for c in (primeras[0] if primeras else [])]
            es_formato_plantilla = any(
                h in headers_norm
                for h in ("fecha", "numero_nota", "cliente", "proveedor", "descripcion", "fecha_despacho", "fecha_recepcion")
            )

            if es_formato_plantilla:
                idx_map = {h: i for i, h in enumerate(headers_norm) if h}
                cols = ESQUEMAS_COLUMNAS[tipo_norm]
                for r_num, row in enumerate(ws.iter_rows(min_row=2, values_only=True), start=2):
                    if not row or not any(v is not None and str(v).strip() != "" for v in row):
                        continue
                    datos = {}
                    for col_def in cols:
                        k = col_def["key"]
                        pos = idx_map.get(k)
                        raw_val = row[pos] if pos is not None and pos < len(row) else ""
                        if col_def["type"] == "date":
                            d = self._parse_date(raw_val)
                            datos[k] = d.isoformat() if d else str(raw_val or "").strip()
                        elif col_def["type"] == "number":
                            num = self._parse_float(raw_val)
                            datos[k] = num if num is not None else str(raw_val or "").strip()
                        else:
                            datos[k] = str(raw_val).strip() if raw_val is not None else ""
                    filas_extraidas.append({"fila": r_num, "datos": datos})
            else:
                # Fallback para Excels históricos de archivos_contabilidad
                filas_extraidas = self._extraer_formato_legado(tipo_norm, wb)
        finally:
            wb.close()

        return filas_extraidas

    def _extraer_formato_legado(self, tipo_norm: str, wb) -> list[dict]:
        filas: list[dict] = []
        if tipo_norm == "flujo-caja":
            for sname in wb.sheetnames:
                if "25" in sname or "26" in sname or "flujo" in sname.lower():
                    ws = wb[sname]
                    for r_idx, row in enumerate(ws.iter_rows(values_only=True), 1):
                        if r_idx <= 6 or not row or len(row) < 9:
                            continue
                        d = self._parse_date(row[2])
                        ing = self._parse_float(row[7]) or 0.0
                        gas = self._parse_float(row[8]) or 0.0
                        if not d and ing <= 0 and gas <= 0:
                            continue
                        filas.append({
                            "fila": r_idx,
                            "datos": {
                                "fecha": d.isoformat() if d else str(row[2] or "").strip(),
                                "nota_codigo": str(row[3] or "").strip() if row[3] and str(row[3]).strip() != "-" else "",
                                "solicitante": str(row[4] or "").strip(),
                                "descripcion": str(row[5] or "").strip() or "Movimiento de caja",
                                "tipo": "INGRESO" if ing > 0 else "EGRESO",
                                "monto": ing if ing > 0 else gas,
                                "respaldo": str(row[6] or "").strip(),
                            },
                        })
                        if len(filas) >= 150:
                            break
        elif tipo_norm == "notas-venta":
            ws = wb["VENTAS Y PAGOS X CAMION"] if "VENTAS Y PAGOS X CAMION" in wb.sheetnames else wb.active
            for r_idx, row in enumerate(ws.iter_rows(values_only=True), 1):
                if r_idx < 8 or not row or len(row) < 8 or not row[2]:
                    continue
                d = self._parse_date(row[4])
                bruto = self._parse_float(row[34]) if len(row) > 34 else 0.0
                desc = self._parse_float(row[35]) if len(row) > 35 else 0.0
                neto = self._parse_float(row[38]) if len(row) > 38 else max(0.0, (bruto or 0.0) - (desc or 0.0))
                filas.append({
                    "fila": r_idx,
                    "datos": {
                        "numero_nota": str(row[2]).strip(),
                        "fecha": d.isoformat() if d else "",
                        "cliente": str(row[5] or "").strip(),
                        "destino": str(row[6] or "Sucre").strip(),
                        "chofer": str(row[7] or "").strip() if len(row) > 7 else "",
                        "placa": str(row[8] or "").strip() if len(row) > 8 else "",
                        "total_bruto": bruto or 0.0,
                        "descuento": desc or 0.0,
                        "importe_neto": neto or 0.0,
                    },
                })
                if len(filas) >= 150:
                    break
        elif tipo_norm == "cuentas-cobrar":
            for sname in wb.sheetnames:
                if sname.startswith("RECAU.") or sname in ["CXC", "1", "2", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"]:
                    continue
                ws = wb[sname]
                for r_idx, row in enumerate(ws.iter_rows(values_only=True), 1):
                    if r_idx < 11 or not row or len(row) < 8:
                        continue
                    monto = self._parse_float(row[4]) or 0.0
                    if monto <= 0:
                        continue
                    d = self._parse_date(row[3])
                    filas.append({
                        "fila": r_idx,
                        "datos": {
                            "cliente": sname.strip(),
                            "numero_nota": str(row[1] or "").strip(),
                            "fecha_despacho": d.isoformat() if d else "",
                            "monto_total": monto,
                            "abono": self._parse_float(row[5]) or 0.0,
                            "saldo_pendiente": self._parse_float(row[7]) or 0.0,
                            "banco": str(row[10] or "BU").strip() if len(row) > 10 else "BU",
                            "observacion": str(row[9] or "").strip() if len(row) > 9 else "",
                        },
                    })
                    if len(filas) >= 150:
                        break
        elif tipo_norm == "proveedores":
            for sname in wb.sheetnames:
                if sname in ["Hoja1"]:
                    continue
                ws = wb[sname]
                for r_idx, row in enumerate(ws.iter_rows(values_only=True), 1):
                    if r_idx < 8 or not row or len(row) < 5:
                        continue
                    d = self._parse_date(row[2])
                    if not d:
                        continue
                    total = self._parse_float(row[len(row) - 2]) or 0.0
                    if total <= 0:
                        continue
                    filas.append({
                        "fila": r_idx,
                        "datos": {
                            "proveedor": sname.strip(),
                            "fecha_recepcion": d.isoformat(),
                            "numero_nota": str(row[3] or "").strip(),
                            "numero_factura": str(row[11] or row[9] or "").strip() if len(row) > 11 else "",
                            "concepto": f"Material e Insumos ({sname.strip()})",
                            "peso_kg": 0.0,
                            "total_pagar": total,
                            "banco": "BU",
                        },
                    })
                    if len(filas) >= 150:
                        break
        return filas

    # =========================================================================
    # 3. VALIDACIÓN CONTABLE + DETECCIÓN DE DUPLICADOS (INTRA-ARCHIVO Y BD)
    # =========================================================================
    def validar_filas(self, tipo: str, filas_raw: list[dict]) -> dict:
        tipo_norm = normalizar_tipo_importacion(tipo)
        columnas = ESQUEMAS_COLUMNAS[tipo_norm]

        # Precargar claves existentes en BD para detección de duplicados en O(1)
        duplicados_bd = self._cargar_claves_existentes_bd(tipo_norm)
        vistos_archivo: dict[str, int] = {}

        filas_validadas: list[dict] = []
        validas = 0
        con_errores = 0
        duplicadas = 0

        for idx, item in enumerate(filas_raw, start=1):
            num_fila = int(item.get("fila") or idx + 1)
            datos = dict(item.get("datos") or item)
            errores: list[dict] = []
            duplicado_detalle = None

            # Validar reglas por tipo
            clave_negocio = self._validar_fila_por_tipo(tipo_norm, datos, errores)

            # Verificar duplicado intra-archivo y contra BD solo si la clave está formada
            if clave_negocio:
                if clave_negocio in vistos_archivo:
                    duplicado_detalle = f"Duplicado en el mismo archivo (ya aparece en fila #{vistos_archivo[clave_negocio]})"
                elif clave_negocio in duplicados_bd:
                    duplicado_detalle = duplicados_bd[clave_negocio]
                else:
                    vistos_archivo[clave_negocio] = num_fila

            if errores:
                estado = "ERROR"
                incluir = False
                con_errores += 1
            elif duplicado_detalle:
                estado = "DUPLICADO"
                incluir = False
                duplicadas += 1
            else:
                estado = "VALIDA"
                incluir = True
                validas += 1

            filas_validadas.append({
                "fila": num_fila,
                "datos": datos,
                "estado": estado,
                "incluir": incluir,
                "errores": errores,
                "duplicado_detalle": duplicado_detalle,
            })

        return {
            "tipo": tipo_norm,
            "columnas": columnas,
            "resumen": {
                "total": len(filas_validadas),
                "validas": validas,
                "con_errores": con_errores,
                "duplicadas": duplicadas,
            },
            "filas": filas_validadas,
        }

    def _cargar_claves_existentes_bd(self, tipo_norm: str) -> dict[str, str]:
        claves: dict[str, str] = {}
        try:
            if tipo_norm == "flujo-caja":
                rows = self.db.execute(text("""
                    SELECT "IdMovimientoCaja", "NotaCodigo", "Descripcion", "Monto"::float AS monto
                    FROM public."MovimientoCaja"
                    ORDER BY "IdMovimientoCaja" DESC
                    LIMIT 1000;
                """)).mappings().fetchall()
                for r in rows:
                    if r["NotaCodigo"]:
                        claves[f"nota:{str(r['NotaCodigo']).strip().upper()}"] = (
                            f"Ya existe en MovimientoCaja (#{r['IdMovimientoCaja']}, Bs. {r['monto']:.2f})"
                        )
                    desc_k = str(r["Descripcion"] or "").strip().lower()
                    claves[f"desc:{desc_k}|{round(float(r['monto'] or 0), 2):.2f}"] = (
                        f"Movimiento similar ya registrado (#{r['IdMovimientoCaja']}, Bs. {r['monto']:.2f})"
                    )
            elif tipo_norm == "cuentas-cobrar":
                rows = self.db.execute(text("""
                    SELECT "IdCuentaCobrar", "NumeroNotaVenta", "MontoTotal"::float AS monto, "SaldoPendiente"::float AS saldo
                    FROM public."CuentaCobrar"
                    WHERE "NumeroNotaVenta" IS NOT NULL
                    ORDER BY "IdCuentaCobrar" DESC
                    LIMIT 1000;
                """)).mappings().fetchall()
                for r in rows:
                    nv = str(r["NumeroNotaVenta"]).strip().upper()
                    claves[f"cxc:{nv}"] = (
                        f"Ya existe en Cuentas por Cobrar (#{r['IdCuentaCobrar']}, Total Bs. {r['monto']:.2f}, Saldo Bs. {r['saldo']:.2f})"
                    )
            elif tipo_norm == "notas-venta":
                rows = self.db.execute(text("""
                    SELECT "IdNotaVenta", "NumeroNotaVenta", "ImporteNeto"::float AS neto
                    FROM public."NotaVenta"
                    WHERE "NumeroNotaVenta" IS NOT NULL
                    ORDER BY "IdNotaVenta" DESC
                    LIMIT 1000;
                """)).mappings().fetchall()
                for r in rows:
                    nv = str(r["NumeroNotaVenta"]).strip().upper()
                    claves[f"nv:{nv}"] = (
                        f"Nota de Venta ya registrada en BD (#{r['IdNotaVenta']}, Neto Bs. {r['neto']:.2f})"
                    )
            elif tipo_norm == "proveedores":
                rows = self.db.execute(text("""
                    SELECT cp."IdCuentaPagar", p."NombreProveedor", cp."NumeroFactura", cp."NumeroNota", cp."PrecioFacturado"::float AS total
                    FROM public."CuentaPagar" cp
                    LEFT JOIN public."Proveedor" p ON cp."IdProveedor" = p."IdProveedor"
                    ORDER BY cp."IdCuentaPagar" DESC
                    LIMIT 1000;
                """)).mappings().fetchall()
                for r in rows:
                    prov = str(r["NombreProveedor"] or "").strip().upper()
                    if r["NumeroFactura"]:
                        fac = str(r["NumeroFactura"]).strip().upper()
                        claves[f"cxp_fac:{prov}|{fac}"] = (
                            f"Factura ya registrada en CxP (#{r['IdCuentaPagar']}, Bs. {r['total']:.2f})"
                        )
                    elif r["NumeroNota"]:
                        nt = str(r["NumeroNota"]).strip().upper()
                        claves[f"cxp_nota:{prov}|{nt}"] = (
                            f"Nota de entrega ya registrada en CxP (#{r['IdCuentaPagar']}, Bs. {r['total']:.2f})"
                        )
        except Exception:
            pass
        return claves

    def _validar_fila_por_tipo(self, tipo_norm: str, datos: dict, errores: list[dict]) -> str | None:
        if tipo_norm == "flujo-caja":
            fecha = self._parse_date(datos.get("fecha"))
            if not fecha:
                errores.append({"campo": "fecha", "mensaje": "Fecha inválida (use YYYY-MM-DD)"})
            desc = str(datos.get("descripcion") or "").strip()
            if not desc:
                errores.append({"campo": "descripcion", "mensaje": "Descripción obligatoria"})
            tipo_mov = str(datos.get("tipo") or "").strip().upper()
            if tipo_mov not in ("INGRESO", "EGRESO"):
                errores.append({"campo": "tipo", "mensaje": "Debe ser INGRESO o EGRESO"})
            monto = self._parse_float(datos.get("monto"))
            if monto is None or monto <= 0:
                errores.append({"campo": "monto", "mensaje": "El monto debe ser mayor a 0"})

            nota_cod = str(datos.get("nota_codigo") or "").strip().upper()
            if nota_cod:
                return f"nota:{nota_cod}"
            if desc and monto and monto > 0:
                return f"desc:{desc.lower()}|{monto:.2f}"
            return None

        if tipo_norm == "cuentas-cobrar":
            cli = str(datos.get("cliente") or "").strip()
            if not cli:
                errores.append({"campo": "cliente", "mensaje": "Nombre de cliente obligatorio"})
            nota = str(datos.get("numero_nota") or "").strip()
            if not nota:
                errores.append({"campo": "numero_nota", "mensaje": "N° de Nota de Venta obligatorio"})
            fecha = self._parse_date(datos.get("fecha_despacho"))
            if not fecha:
                errores.append({"campo": "fecha_despacho", "mensaje": "Fecha inválida (use YYYY-MM-DD)"})
            monto_total = self._parse_float(datos.get("monto_total"))
            abono = self._parse_float(datos.get("abono"))
            saldo = self._parse_float(datos.get("saldo_pendiente"))
            if monto_total is None or monto_total <= 0:
                errores.append({"campo": "monto_total", "mensaje": "Monto total debe ser mayor a 0"})
            if abono is None or abono < 0:
                errores.append({"campo": "abono", "mensaje": "Abono no puede ser negativo"})
            if saldo is None or saldo < 0:
                errores.append({"campo": "saldo_pendiente", "mensaje": "Saldo pendiente no puede ser negativo"})
            if monto_total and saldo is not None and saldo > monto_total + 0.01:
                errores.append({"campo": "saldo_pendiente", "mensaje": "El saldo pendiente supera al monto total"})
            return f"cxc:{nota.upper()}" if nota else None

        if tipo_norm == "notas-venta":
            nota = str(datos.get("numero_nota") or "").strip()
            if not nota:
                errores.append({"campo": "numero_nota", "mensaje": "N° Nota Venta obligatorio"})
            fecha = self._parse_date(datos.get("fecha"))
            if not fecha:
                errores.append({"campo": "fecha", "mensaje": "Fecha inválida (use YYYY-MM-DD)"})
            cli = str(datos.get("cliente") or "").strip()
            if not cli:
                errores.append({"campo": "cliente", "mensaje": "Cliente obligatorio"})
            bruto = self._parse_float(datos.get("total_bruto"))
            desc = self._parse_float(datos.get("descuento"))
            neto = self._parse_float(datos.get("importe_neto"))
            if bruto is None or bruto <= 0:
                errores.append({"campo": "total_bruto", "mensaje": "Total bruto debe ser mayor a 0"})
            if desc is None or desc < 0:
                errores.append({"campo": "descuento", "mensaje": "Descuento no puede ser negativo"})
            if neto is None or neto < 0:
                errores.append({"campo": "importe_neto", "mensaje": "Importe neto inválido"})
            elif bruto and desc is not None and abs((bruto - desc) - neto) > 0.05:
                errores.append({"campo": "importe_neto", "mensaje": f"No cuadra: Bruto - Descuento = {(bruto - desc):.2f}"})
            return f"nv:{nota.upper()}" if nota else None

        if tipo_norm == "proveedores":
            prov = str(datos.get("proveedor") or "").strip()
            if not prov:
                errores.append({"campo": "proveedor", "mensaje": "Proveedor obligatorio"})
            fecha = self._parse_date(datos.get("fecha_recepcion"))
            if not fecha:
                errores.append({"campo": "fecha_recepcion", "mensaje": "Fecha inválida (use YYYY-MM-DD)"})
            fac = str(datos.get("numero_factura") or "").strip()
            nt = str(datos.get("numero_nota") or "").strip()
            if not fac and not nt:
                errores.append({"campo": "numero_factura", "mensaje": "Indique N° Factura o N° Nota"})
            concepto = str(datos.get("concepto") or "").strip()
            if not concepto:
                errores.append({"campo": "concepto", "mensaje": "Concepto obligatorio"})
            total = self._parse_float(datos.get("total_pagar"))
            if total is None or total <= 0:
                errores.append({"campo": "total_pagar", "mensaje": "Total facturado debe ser mayor a 0"})
            if prov and fac:
                return f"cxp_fac:{prov.upper()}|{fac.upper()}"
            if prov and nt:
                return f"cxp_nota:{prov.upper()}|{nt.upper()}"
            return None

        return None

    # =========================================================================
    # 4. CONFIRMACIÓN ATÓMICA DE FILAS VALIDADAS Y EDITADAS
    # =========================================================================
    def confirmar_importacion(self, tipo: str, filas_usuario: list[dict]) -> dict:
        tipo_norm = normalizar_tipo_importacion(tipo)
        seleccionadas = [f for f in filas_usuario if f.get("incluir", True)]

        # Re-validar en servidor antes de tocar la BD (prevención contable estricta)
        chequeo = self.validar_filas(tipo_norm, seleccionadas)
        con_error = [f for f in chequeo["filas"] if f["estado"] == "ERROR"]
        if con_error:
            return {
                "ok": False,
                "error_validacion": True,
                "mensaje": f"Existen {len(con_error)} fila(s) con errores. Corrígelas antes de importar.",
                "validacion": chequeo,
            }

        validas = [f for f in chequeo["filas"] if f["estado"] == "VALIDA"]
        omitidas_duplicadas = len([f for f in chequeo["filas"] if f["estado"] == "DUPLICADO"])

        insertadas = 0
        if tipo_norm == "flujo-caja":
            categorias = {
                c["NombreCategoria"].lower(): c["IdCategoriaMovimientoCaja"]
                for c in self.tesoreria_repo.ListarCategoriasMovimiento()
            }
            id_ing = categorias.get("ingreso por venta directa", 1)
            id_egr = categorias.get("otros gastos", 6)
            for f in validas:
                d = f["datos"]
                es_ing = str(d.get("tipo", "")).upper() == "INGRESO"
                self.tesoreria_repo.CrearMovimientoCaja({
                    "IdAperturaCierreCaja": None,
                    "IdCategoriaMovimientoCaja": id_ing if es_ing else id_egr,
                    "Monto": float(d["monto"]),
                    "MetodoPago": "Efectivo",
                    "NumeroReferencia": d.get("respaldo") or None,
                    "NotaCodigo": d.get("nota_codigo") or None,
                    "Solicitante": d.get("solicitante") or None,
                    "Respaldo": d.get("respaldo") or None,
                    "IdCuentaBancaria": None,
                    "Descripcion": d["descripcion"],
                })
                insertadas += 1

        elif tipo_norm == "cuentas-cobrar":
            bancos = {b["Sigla"]: b["IdCuentaBancaria"] for b in self.tesoreria_repo.ListarCuentasBancarias()}
            for f in validas:
                d = f["datos"]
                cli = self.cliente_repo.caller.LlamarUnRegistro(
                    'SELECT "IdCliente" FROM "Cliente" WHERE "RazonSocial" ILIKE :nom LIMIT 1;',
                    {"nom": d["cliente"]},
                )
                if cli:
                    id_cli = cli["IdCliente"]
                else:
                    creado = self.cliente_repo.caller.LlamarUnRegistro(
                        'INSERT INTO "Cliente" ("RazonSocial", "IdEstadoCliente") VALUES (:nom, 1) RETURNING "IdCliente";',
                        {"nom": d["cliente"]},
                    )
                    id_cli = creado["IdCliente"]

                f_desp = self._parse_date(d.get("fecha_despacho")) or date.today()
                saldo = float(d.get("saldo_pendiente") or 0)
                cxc = self.cxc_repo.CrearCuentaCobrar({
                    "IdCliente": id_cli,
                    "IdPedido": None,
                    "IdNotaVenta": None,
                    "NumeroNotaVenta": d["numero_nota"],
                    "NumeroNotaEntrega": None,
                    "FechaDespacho": f_desp,
                    "DiasMora": 0,
                    "IdEstadoCuentaCobrar": 3 if saldo <= 0.01 else 1,
                    "MontoTotal": float(d["monto_total"]),
                    "SaldoPendiente": saldo,
                    "FechaEmision": f_desp,
                    "FechaVencimiento": None,
                    "IdUsuarioRegistro": None,
                    "Observacion": d.get("observacion") or "Importación validada",
                })
                abono = float(d.get("abono") or 0)
                if abono > 0 and cxc:
                    sigla = str(d.get("banco") or "BU").strip().upper()
                    self.cxc_repo.RegistrarAbono({
                        "IdCuentaCobrar": cxc["IdCuentaCobrar"],
                        "IdNotaVenta": None,
                        "IdCuentaBancaria": bancos.get(sigla, bancos.get("BU")),
                        "IdMovimientoCaja": None,
                        "IdMetodoPago": 2,
                        "MontoAbonado": abono,
                        "FechaAbono": datetime.combine(f_desp, datetime.min.time()),
                        "BancoSigla": sigla,
                        "Depositante": d["cliente"],
                        "Moneda": "BOB",
                        "MontoDolares": 0.0,
                        "TipoCambio": 1.0,
                        "NumeroReferencia": d["numero_nota"],
                        "Observacion": d.get("observacion") or "Abono inicial importado",
                    })
                insertadas += 1

        elif tipo_norm == "notas-venta":
            for f in validas:
                d = f["datos"]
                cli = self.cliente_repo.caller.LlamarUnRegistro(
                    'SELECT "IdCliente" FROM "Cliente" WHERE "RazonSocial" ILIKE :nom LIMIT 1;',
                    {"nom": d["cliente"]},
                )
                id_cli = cli["IdCliente"] if cli else None
                f_vta = self._parse_date(d.get("fecha")) or date.today()
                neto = float(d["importe_neto"])
                self.cxc_repo.CrearNotaVenta({
                    "NumeroNotaVenta": d["numero_nota"],
                    "NumeroNotaEntrega": None,
                    "FechaVenta": f_vta,
                    "IdCliente": id_cli,
                    "ClienteNombreLibre": d["cliente"],
                    "DestinoDepartamento": d.get("destino") or "Sucre",
                    "Chofer": d.get("chofer") or None,
                    "PlacaCamion": d.get("placa") or None,
                    "CantidadCamiones": 1.0,
                    "TotalVentaBruto": float(d["total_bruto"]),
                    "DescuentoBonificacion": float(d.get("descuento") or 0),
                    "Promocion": 0.0,
                    "ImporteNeto": neto,
                    "SaldoAnterior": 0.0,
                    "TotalCancelado": neto,
                    "SaldoPendiente": 0.0,
                    "EstadoCobranza": "Pagado al Contado",
                    "Observacion": "Importación validada",
                })
                insertadas += 1

        elif tipo_norm == "proveedores":
            for f in validas:
                d = f["datos"]
                id_prov = self.cxp_repo.AsegurarProveedor(d["proveedor"])
                f_rec = self._parse_date(d.get("fecha_recepcion")) or date.today()
                total = float(d["total_pagar"])
                banco = str(d.get("banco") or "BU").strip().upper()
                self.cxp_repo.CrearCuentaPagar({
                    "IdProveedor": id_prov,
                    "FechaRecepcion": f_rec,
                    "FechaEnvio": None,
                    "NumeroNota": d.get("numero_nota") or None,
                    "NumeroFactura": d.get("numero_factura") or None,
                    "ConceptoMaterial": d["concepto"],
                    "PesoTotalKgr": float(d.get("peso_kg") or 0),
                    "CantidadUnidades": 0.0,
                    "PrecioUnitario": 0.0,
                    "Descuento": 0.0,
                    "PrecioFacturado": total,
                    "TotalPagado": 0.0,
                    "BancoPago": banco,
                    "Observacion": "Importación validada",
                })
                insertadas += 1

        return {
            "ok": True,
            "mensaje": f"Importación completada: {insertadas} registro(s) guardados"
            + (f" ({omitidas_duplicadas} duplicado(s) omitidos)" if omitidas_duplicadas > 0 else "."),
            "detalle": {
                "RegistrosImportados": insertadas,
                "DuplicadosOmitidos": omitidas_duplicadas,
            },
        }
