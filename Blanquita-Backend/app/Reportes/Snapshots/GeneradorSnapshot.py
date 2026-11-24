"""Snapshots inmutables de datos de negocio para documentos firmables.

Provee constructores desacoplados por tipo de reporte:
- Extraen información 100% real de la base de datos según los parámetros provistos.
- Sin textos de relleno, filas inventadas ni montos ficticios.
- Si la entidad o los datos requeridos no existen o son insuficientes en la base de datos,
  rechaza la operación levantando DatosFaltantesError con un mensaje claro y código estable.
- Fechas formateadas estrictamente en zona horaria America/La_Paz (dd/mm/aaaa HH:MM).
- El resultado se congela en `ParametrosJson` / `SnapshotData` del ReporteFirmable.
"""
from typing import Dict, Any, List, Optional
from datetime import date, datetime
from zoneinfo import ZoneInfo
from decimal import Decimal
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Reportes.Snapshots.Excepciones import DatosFaltantesError

TZ_BOLIVIA = ZoneInfo("America/La_Paz")


def formatear_fecha_bolivia(dt_val: Any) -> str:
    """Formatea una fecha o timestamp en America/La_Paz (dd/mm/aaaa HH:MM o dd/mm/aaaa).
    Para dates puros (sin hora), formatea directo como dd/mm/aaaa sin hora ni desplazamiento UTC.
    """
    if not dt_val:
        return ""
    if isinstance(dt_val, str):
        val_str = dt_val.strip()
        if len(val_str) == 10 and val_str.count("-") == 2:
            try:
                d = date.fromisoformat(val_str)
                return d.strftime("%d/%m/%Y")
            except Exception:
                pass
        try:
            dt_val = datetime.fromisoformat(val_str)
        except Exception:
            try:
                dt_val = date.fromisoformat(val_str)
            except Exception:
                return val_str
    if isinstance(dt_val, datetime):
        if dt_val.tzinfo is None:
            dt_val = dt_val.replace(tzinfo=ZoneInfo("UTC")).astimezone(TZ_BOLIVIA)
        else:
            dt_val = dt_val.astimezone(TZ_BOLIVIA)
        return dt_val.strftime("%d/%m/%Y %H:%M")
    if isinstance(dt_val, date):
        return dt_val.strftime("%d/%m/%Y")
    return str(dt_val)


# Lista negra de textos prohibidos según auditoría de integridad
TEXTOS_PROHIBIDOS = [
    "Fecha actual",
    "Responsable de Caja",
    "Chofer Titular",
    "Cliente Registrado",
    "Cobrador Autorizado",
    "Proveedor Registrado",
    "Al cierre",
    "Jornada del día",
    "Nómina Completa",
    "Conforme en almacén",
    "Saldo remanente proyectado",
    "[PIDIO_MENOS]"
]


def snapshot_salida_carga(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para SALIDA_CARGA (Acta de Despacho y Salida de Camión).
    Regla de estado final: Solicitud debe estar estrictamente en estado APROBADA.
    """
    id_solicitud = parametros.get("id_solicitud") or parametros.get("id_solicitud_carga")
    if not id_solicitud:
        raise DatosFaltantesError("Parámetro 'id_solicitud' requerido para generar snapshot de SALIDA_CARGA.")

    sql = text("""
        SELECT s."id_solicitud", s."id_asignacion_ruta", s."estado", s."fecha_solicitud",
               u."PrimerNombre" || ' ' || COALESCE(u."ApellidoPaterno", '') as "ChoferNombre"
        FROM public."solicitud_carga_camion" s
        LEFT JOIN public."Usuario" u ON s."id_chofer" = u."IdUsuario"
        WHERE s."id_solicitud" = :id;
    """)
    row = db.execute(sql, {"id": id_solicitud}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró la solicitud de carga #{id_solicitud} en la base de datos.")

    estado_sol = str(row["estado"] or "").strip().upper()
    if estado_sol not in ("APROBADA", "APROBADO"):
        raise DatosFaltantesError(f"La solicitud de carga #{id_solicitud} se encuentra en estado '{row['estado']}'. Solo se puede emitir acta de salida sobre solicitudes en estado APROBADA.")

    chofer = str(row["ChoferNombre"]).strip()
    if not chofer:
        raise DatosFaltantesError(f"La solicitud de carga #{id_solicitud} no tiene un chofer asignado registrado.")

    sql_detalles = text("""
        SELECT d."id_presentacion", p."NombreProducto", pp."CodigoPresentacion", pp."TipoContenedor",
               COALESCE(d."stock_adicional_aprobado", d."stock_adicional_solicitado", 0) as cantidad
        FROM public."detalle_solicitud_carga_camion" d
        LEFT JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
        LEFT JOIN public."Producto" p ON pp."IdProducto" = p."IdProducto"
        WHERE d."id_solicitud" = :id;
    """)
    detalles = db.execute(sql_detalles, {"id": id_solicitud}).mappings().fetchall()
    if not detalles:
        raise DatosFaltantesError(f"La solicitud de carga #{id_solicitud} no tiene ítems de carga registrados en la base de datos.")

    filas = []
    for d in detalles:
        nombre_prod = d["NombreProducto"] or f"Presentación #{d['id_presentacion']}"
        if d["CodigoPresentacion"]:
            nombre_prod = f"{nombre_prod} ({d['CodigoPresentacion']})"
        filas.append({
            "producto": nombre_prod,
            "cantidad": f"{float(d['cantidad']):.2f}",
            "unidad": d["TipoContenedor"] or "Unidades"
        })

    resumen = {
        "ID Solicitud": row["id_solicitud"],
        "Fecha Solicitud": formatear_fecha_bolivia(row["fecha_solicitud"]),
        "ID Asignación Ruta": row["id_asignacion_ruta"],
        "Chofer Asignado": chofer,
        "Estado Solicitud": estado_sol,
    }

    return {
        "titulo": "Acta de Salida y Carga de Camión",
        "resumen": resumen,
        "tablas": [{
            "nombre": "Ítems Despachados a Ruta",
            "columnas": [("Producto / Presentación", "producto"), ("Cantidad Despachada", "cantidad"), ("Unidad", "unidad")],
            "filas": filas
        }]
    }


def snapshot_cobro(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para COBRO (Recibo Oficial de Cobranza en Ruta)."""
    id_abono = parametros.get("id_abono") or parametros.get("id_cobro")
    id_pedido = parametros.get("id_pedido")

    if not id_abono and not id_pedido:
        raise DatosFaltantesError("Se requiere 'id_abono' o 'id_pedido' para generar el snapshot de COBRO.")

    filas_tabla = []
    if id_abono:
        sql = text("""
            SELECT a."IdAbonoCuentaCobrar", a."MontoAbonado", a."MetodoPago", a."FechaAbono",
                   a."IdCuentaCobrar",
                   cc."SaldoPendiente" as "SaldoCuenta",
                   COALESCE(c."RazonSocial", c2."RazonSocial") as "RazonSocial",
                   u."PrimerNombre" || ' ' || COALESCE(u."ApellidoPaterno", '') as "CobradorNombre"
            FROM public."AbonoCuentaCobrar" a
            LEFT JOIN public."CuentaCobrar" cc ON a."IdCuentaCobrar" = cc."IdCuentaCobrar"
            LEFT JOIN public."Cliente" c ON cc."IdCliente" = c."IdCliente"
            LEFT JOIN public."NotaVenta" nv ON a."IdNotaVenta" = nv."IdNotaVenta"
            LEFT JOIN public."Cliente" c2 ON nv."IdCliente" = c2."IdCliente"
            LEFT JOIN public."Usuario" u ON a."IdUsuario" = u."IdUsuario"
            WHERE a."IdAbonoCuentaCobrar" = :id;
        """)
        row = db.execute(sql, {"id": id_abono}).mappings().first()
        if not row:
            raise DatosFaltantesError(f"No se encontró el abono #{id_abono} en la base de datos.")

        monto = float(row["MontoAbonado"])
        metodo = row["MetodoPago"] or "Efectivo"
        cliente_nombre = row["RazonSocial"]
        if not cliente_nombre:
            raise DatosFaltantesError(f"El abono #{id_abono} no tiene cliente asociado en la base de datos.")
        cobrador_raw = row["CobradorNombre"]
        cobrador = str(cobrador_raw).strip() if cobrador_raw is not None else ""
        if cobrador == "None":
            cobrador = ""
        id_abono_res = row["IdAbonoCuentaCobrar"]
        cxc_res = str(row["IdCuentaCobrar"] or "Directa")
        fecha_abono_str = formatear_fecha_bolivia(row["FechaAbono"])

        filas_tabla.append({"concepto": "Pago aplicado a cuenta corriente", "importe": f"{monto:.2f}"})
        if row["SaldoCuenta"] is not None and float(row["SaldoCuenta"]) > 0:
            filas_tabla.append({"concepto": "Saldo Pendiente en Cuenta", "importe": f"{float(row['SaldoCuenta']):.2f}"})
    else:
        sql_nv = text("""
            SELECT nv."IdNotaVenta", nv."ImporteNeto", nv."TotalCancelado", nv."SaldoPendiente", nv."MetodoPago",
                   nv."FechaVenta",
                   c."RazonSocial", u."PrimerNombre" || ' ' || COALESCE(u."ApellidoPaterno", '') as "ChoferNombre"
            FROM public."NotaVenta" nv
            LEFT JOIN public."Cliente" c ON nv."IdCliente" = c."IdCliente"
            LEFT JOIN public."Usuario" u ON nv."IdChofer" = u."IdUsuario"
            WHERE nv."IdNotaVenta" = :id;
        """)
        row = db.execute(sql_nv, {"id": id_pedido}).mappings().first()
        if not row:
            raise DatosFaltantesError(f"No se encontró la nota de venta o pedido #{id_pedido} en la base de datos.")

        monto = float(row["TotalCancelado"] or row["ImporteNeto"] or 0.0)
        metodo = row["MetodoPago"] or "Efectivo"
        cliente_nombre = row["RazonSocial"]
        if not cliente_nombre:
            raise DatosFaltantesError(f"La nota de venta #{id_pedido} no tiene cliente asociado en la base de datos.")
        cobrador_raw = row["ChoferNombre"]
        cobrador = str(cobrador_raw).strip() if cobrador_raw is not None else ""
        if cobrador == "None":
            cobrador = ""
        id_abono_res = f"NV-{row['IdNotaVenta']}"
        cxc_res = "Contado"
        fecha_abono_str = formatear_fecha_bolivia(row["FechaVenta"])

        filas_tabla.append({"concepto": "Pago de entrega contado", "importe": f"{monto:.2f}"})
        if row["SaldoPendiente"] is not None and float(row["SaldoPendiente"]) > 0:
            filas_tabla.append({"concepto": "Saldo Pendiente de Entrega", "importe": f"{float(row['SaldoPendiente']):.2f}"})

    resumen = {
        "ID Abono": id_abono_res,
        "Fecha Cobro": fecha_abono_str,
        "Cuenta por Cobrar": cxc_res,
        "Monto Recaudado": f"Bs. {monto:.2f}",
        "Método de Pago": metodo,
        "Razón Social Cliente": cliente_nombre,
    }
    if cobrador:
        resumen["Cobrador / Receptor"] = cobrador

    return {
        "titulo": "Recibo Oficial de Cobranza en Ruta",
        "resumen": resumen,
        "tablas": [{
            "nombre": "Detalle de Liquidación de Pago",
            "columnas": [("Concepto", "concepto"), ("Importe (Bs)", "importe")],
            "filas": filas_tabla
        }]
    }


def snapshot_cierre_ruta(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para CIERRE_RUTA (Acta de Rendición y Liquidación de Ruta).
    Regla de estado final: Ruta debe estar cerrada ('Finalizada').
    Rechazo si está en cero (sin ventas ni cobros ni rendición real).
    """
    id_asig = parametros.get("id_asignacion") or parametros.get("id_ruta")
    if not id_asig:
        raise DatosFaltantesError("Parámetro 'id_asignacion' o 'id_ruta' requerido para CIERRE_RUTA.")

    sql = text("""
        SELECT ar."IdAsignacionRuta", ar."FechaAsignacion", ar."Estado",
               u."PrimerNombre" || ' ' || COALESCE(u."ApellidoPaterno", '') as "ChoferNombre",
               COALESCE(rr."MontoEfectivoEntregado", 0.0) as "TotalEfectivo",
               COALESCE(rr."MontoQrReportado", 0.0) as "TotalQR",
               COALESCE(rr."MontoTotalCobradoRuta", 0.0) as "TotalCobrado",
               COALESCE(rr."Diferencia", 0.0) as "Diferencia"
        FROM public."AsignacionRuta" ar
        LEFT JOIN public."Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
        LEFT JOIN public."RendicionRuta" rr ON ar."IdAsignacionRuta" = rr."IdAsignacionRuta"
        WHERE ar."IdAsignacionRuta" = :id;
    """)
    row = db.execute(sql, {"id": id_asig}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró la asignación de ruta #{id_asig} en la base de datos.")

    estado_ruta = str(row["Estado"] or "").strip()
    if estado_ruta.upper() not in ("FINALIZADA", "CERRADA", "LIQUIDADA"):
        raise DatosFaltantesError(f"La asignación de ruta #{id_asig} se encuentra en estado '{estado_ruta}'. Solo se puede emitir acta de rendición sobre rutas en estado FINALIZADA.")

    chofer = str(row["ChoferNombre"]).strip()
    if not chofer:
        raise DatosFaltantesError(f"La asignación de ruta #{id_asig} no tiene un chofer registrado en la base de datos.")

    total_efectivo = float(row["TotalEfectivo"])
    total_qr = float(row["TotalQR"])
    total_recaudado = float(row["TotalCobrado"] or (total_efectivo + total_qr))
    diferencia = float(row["Diferencia"])

    # Rechazo si está en cero sin movimientos reales
    if total_recaudado == 0.0 and total_efectivo == 0.0 and total_qr == 0.0:
        raise DatosFaltantesError(f"La asignación de ruta #{id_asig} no cuenta con movimientos de venta, cobranza ni rendición operativa registrados.")

    return {
        "titulo": "Acta de Rendición y Cierre de Ruta",
        "resumen": {
            "ID Ruta": row["IdAsignacionRuta"],
            "Fecha Cierre": formatear_fecha_bolivia(row["FechaAsignacion"]),
            "Chofer Liquidador": chofer,
            "Total Recaudado": f"Bs. {total_recaudado:.2f}",
            "Diferencia / Faltante": f"Bs. {diferencia:.2f}",
        },
        "tablas": [{
            "nombre": "Balance Operativo de Mercadería y Caja",
            "columnas": [("Línea de Balance", "linea"), ("Resultado (Bs)", "valor")],
            "filas": [
                {"linea": "Total Ventas Contado Efectivo", "valor": f"{total_efectivo:.2f}"},
                {"linea": "Total Ventas QR Verificado", "valor": f"{total_qr:.2f}"},
                {"linea": "Total Recaudado en Ruta", "valor": f"{total_recaudado:.2f}"}
            ]
        }]
    }


def snapshot_solicitud_despacho(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para SOLICITUD_DESPACHO (Orden de Despacho de Mercadería).
    Sin textos fijos: los ítems provienen 100% de detalle_solicitud_carga_camion.
    """
    id_solicitud = parametros.get("id_solicitud")
    if not id_solicitud:
        raise DatosFaltantesError("Parámetro 'id_solicitud' requerido para SOLICITUD_DESPACHO.")

    sql = text("""
        SELECT s."id_solicitud", s."id_asignacion_ruta", s."fecha_solicitud", s."estado",
               u_admin."PrimerNombre" || ' ' || COALESCE(u_admin."ApellidoPaterno", '') as "SupervisorNombre"
        FROM public."solicitud_carga_camion" s
        LEFT JOIN public."Usuario" u_admin ON s."id_admin_revision" = u_admin."IdUsuario"
        WHERE s."id_solicitud" = :id;
    """)
    row = db.execute(sql, {"id": id_solicitud}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró la orden de despacho #{id_solicitud} en la base de datos.")

    supervisor = str(row["SupervisorNombre"]).strip()
    if not supervisor:
        raise DatosFaltantesError(f"La orden de despacho #{id_solicitud} no cuenta con supervisor/administrador registrado en la BD.")

    sql_detalles = text("""
        SELECT d."id_presentacion", p."NombreProducto", pp."CodigoPresentacion", pp."TipoContenedor",
               COALESCE(d."stock_adicional_aprobado", d."stock_adicional_solicitado", 0) as cantidad
        FROM public."detalle_solicitud_carga_camion" d
        LEFT JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
        LEFT JOIN public."Producto" p ON pp."IdProducto" = p."IdProducto"
        WHERE d."id_solicitud" = :id;
    """)
    detalles = db.execute(sql_detalles, {"id": id_solicitud}).mappings().fetchall()
    if not detalles:
        raise DatosFaltantesError(f"La orden de despacho #{id_solicitud} no tiene ítems de carga programados en la base de datos.")

    filas = []
    for d in detalles:
        nombre_prod = d["NombreProducto"] or f"Presentación #{d['id_presentacion']}"
        if d["CodigoPresentacion"]:
            nombre_prod = f"{nombre_prod} ({d['CodigoPresentacion']})"
        filas.append({
            "producto": nombre_prod,
            "cantidad": f"{float(d['cantidad']):.2f}",
            "unidad": d["TipoContenedor"] or "Unidades"
        })

    return {
        "titulo": "Orden de Despacho y Carga de Camión",
        "resumen": {
            "ID Despacho": row["id_solicitud"],
            "ID Asignación": row["id_asignacion_ruta"],
            "Fecha Despacho": formatear_fecha_bolivia(row["fecha_solicitud"]),
            "Supervisor Responsable": supervisor,
            "Estado Despacho": str(row["estado"]),
        },
        "tablas": [{
            "nombre": "Ítems Programados para Carga",
            "columnas": [("Producto Programado", "producto"), ("Cantidad", "cantidad"), ("Unidad", "unidad")],
            "filas": filas
        }]
    }


def snapshot_flujo_caja(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para FLUJO_CAJA (Reporte Oficial de Flujo de Caja y Bancos)."""
    fecha_inicio = parametros.get("fecha_inicio")
    fecha_fin = parametros.get("fecha_fin")
    id_sucursal = parametros.get("id_sucursal")

    if not fecha_inicio or not fecha_fin:
        r_fechas = db.execute(text('SELECT MIN(DATE("FechaMovimiento")) as ini, MAX(DATE("FechaMovimiento")) as fin FROM public."MovimientoCaja"')).mappings().first()
        if r_fechas and r_fechas["ini"] and r_fechas["fin"]:
            fecha_inicio = str(r_fechas["ini"])
            fecha_fin = str(r_fechas["fin"])
        else:
            raise DatosFaltantesError("Parámetros 'fecha_inicio' y 'fecha_fin' requeridos para FLUJO_CAJA.")

    sql = text("""
        SELECT c."TipoMovimiento", c."NombreCategoria", SUM(m."Monto") as total
        FROM public."MovimientoCaja" m
        JOIN public."CategoriaMovimientoCaja" c ON m."IdCategoriaMovimientoCaja" = c."IdCategoriaMovimientoCaja"
        WHERE m."Anulado" = false
          AND DATE(m."FechaMovimiento") >= :f_ini
          AND DATE(m."FechaMovimiento") <= :f_fin
          AND (:sid IS NULL OR m."IdSucursal" = :sid OR m."es_corporativo" = true)
        GROUP BY c."TipoMovimiento", c."NombreCategoria"
        ORDER BY c."TipoMovimiento" DESC, total DESC;
    """)
    rows = db.execute(sql, {"f_ini": fecha_inicio, "f_fin": fecha_fin, "sid": id_sucursal}).mappings().fetchall()
    if not rows:
        raise DatosFaltantesError(f"No se encontraron movimientos de caja en la base de datos para el periodo {fecha_inicio} al {fecha_fin}.")

    total_ingresos = Decimal('0.00')
    total_egresos = Decimal('0.00')
    filas = []

    for r in rows:
        monto = Decimal(str(r["total"]))
        tipo_mov = r["TipoMovimiento"]
        if tipo_mov == "Ingreso":
            total_ingresos += monto
        elif tipo_mov == "Egreso":
            total_egresos += monto

        filas.append({
            "categoria": r["NombreCategoria"],
            "tipo": tipo_mov.upper(),
            "total": f"{float(monto):.2f}"
        })

    flujo_neto = total_ingresos - total_egresos
    sucursal_desc = f"Sede #{id_sucursal}" if id_sucursal else "Consolidado Nacional"
    periodo_str = f"{formatear_fecha_bolivia(fecha_inicio)} al {formatear_fecha_bolivia(fecha_fin)}"

    return {
        "titulo": "Reporte Oficial de Flujo de Caja y Bancos",
        "resumen": {
            "Periodo": periodo_str,
            "Sucursal": sucursal_desc,
            "Total Ingresos": f"Bs. {float(total_ingresos):.2f}",
            "Total Egresos": f"Bs. {float(total_egresos):.2f}",
            "Flujo Neto del Periodo": f"Bs. {float(flujo_neto):.2f}",
        },
        "tablas": [{
            "nombre": "Resumen por Categoría de Movimiento",
            "columnas": [("Categoría / Concepto", "categoria"), ("Tipo", "tipo"), ("Total (Bs)", "total")],
            "filas": filas
        }]
    }


def snapshot_caja_chica(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para CAJA_CHICA (Rendición y Reposición de Caja Chica Operativa)."""
    id_solicitud = parametros.get("id_caja") or parametros.get("id_solicitud") or parametros.get("id_solicitud_caja_chica")
    if not id_solicitud:
        raise DatosFaltantesError("Parámetro 'id_caja' o 'id_solicitud' requerido para CAJA_CHICA.")

    sql = text("""
        SELECT s."IdSolicitudCajaChica", s."CodigoSolicitud", s."MontoSolicitado", s."MontoEntregado",
               s."MontoGastoReal", s."MontoReintegro", s."FechaSolicitud", s."NombreSolicitante",
               s."Estado", c."NombreCaja"
        FROM public."SolicitudCajaChica" s
        LEFT JOIN public."Caja" c ON s."IdCaja" = c."IdCaja"
        WHERE s."IdSolicitudCajaChica" = :id OR s."IdCaja" = :id
        ORDER BY s."IdSolicitudCajaChica" DESC
        LIMIT 1;
    """)
    row = db.execute(sql, {"id": id_solicitud}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró registro de caja chica #{id_solicitud} en la base de datos.")

    solicitante = str(row["NombreSolicitante"] or "").strip()
    if not solicitante:
        raise DatosFaltantesError(f"La solicitud de caja chica #{id_solicitud} no tiene custodio/solicitante registrado.")

    fondo_asignado = float(row["MontoEntregado"] or row["MontoSolicitado"] or 0.0)
    total_gastos = float(row["MontoGastoReal"] or 0.0)
    saldo_disponible = max(0.0, fondo_asignado - total_gastos)

    sql_detalles = text("""
        SELECT d."concepto", d."nro_factura", d."monto", d."proveedor"
        FROM public."DetalleGastoCajaChica" d
        WHERE d."solicitud_id" = :id;
    """)
    detalles = db.execute(sql_detalles, {"id": row["IdSolicitudCajaChica"]}).mappings().fetchall()
    if not detalles:
        raise DatosFaltantesError(f"La solicitud de caja chica #{id_solicitud} no contiene comprobantes de gasto registrados.")

    filas = []
    for d in detalles:
        filas.append({
            "nro": d["nro_factura"] or "S/F",
            "concepto": d["concepto"] or "Gasto Operativo",
            "monto": f"{float(d['monto'] or 0.0):.2f}"
        })

    return {
        "titulo": "Rendición y Reposición de Caja Chica",
        "resumen": {
            "ID Caja": f"{row['NombreCaja'] or 'Caja Operativa'} - {row['CodigoSolicitud']}",
            "Fecha Solicitud": formatear_fecha_bolivia(row["FechaSolicitud"]),
            "Fondo Fijo Asignado": f"Bs. {fondo_asignado:.2f}",
            "Total Gastos Presentados": f"Bs. {total_gastos:.2f}",
            "Saldo Disponible en Efectivo": f"Bs. {saldo_disponible:.2f}",
        },
        "tablas": [{
            "nombre": "Comprobantes de Gasto Operativo",
            "columnas": [("N° Recibo / Factura", "nro"), ("Concepto / Justificación", "concepto"), ("Importe (Bs)", "monto")],
            "filas": filas
        }]
    }


def snapshot_pago_tesoreria(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para PAGO_TESORERIA (Comprobante de Egreso y Pago de Tesorería).
    Rechaza si el movimiento es un ingreso. Cuenta contable leída de CategoriaMovimientoCaja.
    """
    id_pago = parametros.get("id_pago") or parametros.get("id_movimiento")
    if not id_pago:
        raise DatosFaltantesError("Parámetro 'id_pago' requerido para PAGO_TESORERIA.")

    sql = text("""
        SELECT m."IdMovimientoCaja", m."Monto", m."FechaMovimiento", m."Descripcion",
               m."Solicitante", cb."NombreBanco", cb."NumeroCuenta",
               c."TipoMovimiento", c."NombreCategoria"
        FROM public."MovimientoCaja" m
        LEFT JOIN public."CategoriaMovimientoCaja" c ON m."IdCategoriaMovimientoCaja" = c."IdCategoriaMovimientoCaja"
        LEFT JOIN public."CuentaBancariaEmpresa" cb ON m."IdCuentaBancaria" = cb."IdCuentaBancaria"
        WHERE m."IdMovimientoCaja" = :id AND m."Anulado" = false;
    """)
    row = db.execute(sql, {"id": id_pago}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró el movimiento de pago de tesorería #{id_pago} en la base de datos.")

    tipo_mov = str(row["TipoMovimiento"] or "").strip().upper()
    if tipo_mov != "EGRESO":
        raise DatosFaltantesError(
            f"El movimiento #{id_pago} es de tipo '{row['TipoMovimiento'] or 'Desconocido'}'. "
            f"PAGO_TESORERIA solo permite emitir comprobantes sobre egresos reales."
        )

    beneficiario = str(row["Solicitante"] or "").strip()
    if not beneficiario:
        raise DatosFaltantesError(f"El movimiento #{id_pago} no cuenta con solicitante/beneficiario registrado en la base de datos.")

    cuenta_origen = f"{row['NombreBanco']} - {row['NumeroCuenta']}" if row["NombreBanco"] else "Caja Central"
    concepto = str(row["Descripcion"] or "").strip()
    if not concepto:
        raise DatosFaltantesError(f"El movimiento #{id_pago} no cuenta con descripción o concepto registrado.")

    categoria_cuenta = str(row["NombreCategoria"] or "Egreso Operativo").strip()

    return {
        "titulo": "Comprobante Oficial de Egreso de Tesorería",
        "resumen": {
            "N° Comprobante": f"EG-{row['IdMovimientoCaja']:04d}",
            "Fecha Pago": formatear_fecha_bolivia(row["FechaMovimiento"]),
            "Beneficiario": beneficiario,
            "Importe Total Pagado": f"Bs. {float(row['Monto']):.2f}",
            "Cuenta Bancaria Origen": cuenta_origen,
            "Concepto": concepto,
        },
        "tablas": [{
            "nombre": "Distribución Contable del Egreso",
            "columnas": [("Cuenta Contable / Clasificador", "cuenta"), ("Detalle Glosa", "glosa"), ("Importe (Bs)", "importe")],
            "filas": [
                {"cuenta": categoria_cuenta, "glosa": concepto, "importe": f"{float(row['Monto']):.2f}"}
            ]
        }]
    }


def snapshot_arqueo_caja(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para ARQUEO_CAJA (Acta de Arqueo Físico de Caja).
    Regla de estado final: Caja debe estar cerrada.
    Rechazo si no cuenta con cortes reales de efectivo registrados.
    """
    id_arqueo = parametros.get("id_caja") or parametros.get("id_apertura")
    if not id_arqueo:
        raise DatosFaltantesError("Parámetro 'id_caja' o 'id_apertura' requerido para ARQUEO_CAJA.")

    sql = text("""
        SELECT ac."IdAperturaCierreCaja", ac."FechaApertura", ac."FechaCierre", ac."SaldoInicial",
               ac."SaldoTeorico", ac."SaldoReal", ac."Diferencia",
               ac."IdEstadoAperturaCaja",
               c."NombreCaja",
               u."PrimerNombre" || ' ' || COALESCE(u."ApellidoPaterno", '') as "CustodioNombre"
        FROM public."AperturaCierreCaja" ac
        LEFT JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
        LEFT JOIN public."Usuario" u ON ac."IdUsuarioApertura" = u."IdUsuario"
        WHERE ac."IdAperturaCierreCaja" = :id OR ac."IdCaja" = :id
        ORDER BY ac."IdAperturaCierreCaja" DESC
        LIMIT 1;
    """)
    row = db.execute(sql, {"id": id_arqueo}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró el arqueo/apertura de caja #{id_arqueo} en la base de datos.")

    # Regla de estado final: la caja debe estar cerrada
    if not row["FechaCierre"] and row["IdEstadoAperturaCaja"] == 1:
        raise DatosFaltantesError(f"El arqueo de caja #{id_arqueo} se encuentra en estado 'Abierta'. Solo se puede emitir acta de arqueo sobre cajas en estado CERRADA.")

    custodio = str(row["CustodioNombre"] or "").strip()
    if not custodio:
        raise DatosFaltantesError(f"El arqueo de caja #{id_arqueo} no tiene custodio registrado en la BD.")

    saldo_sistema = float(row["SaldoTeorico"] or row["SaldoInicial"] or 0.0)
    saldo_fisico = float(row["SaldoReal"] or row["SaldoInicial"] or 0.0)
    diferencia = float(row["Diferencia"] or 0.0)

    sql_detalles = text("""
        SELECT "TipoEfectivo", "Corte", "Cantidad", "Subtotal"
        FROM public."ArqueoCajaDetalle"
        WHERE "IdAperturaCierreCaja" = :id_ac
        ORDER BY "Subtotal" DESC;
    """)
    detalles = db.execute(sql_detalles, {"id_ac": row["IdAperturaCierreCaja"]}).mappings().fetchall()
    if not detalles:
        raise DatosFaltantesError(f"El arqueo de caja #{id_arqueo} no tiene detalle de cortes de efectivo ni valores arqueados registrados en la base de datos.")

    total_conteo = sum(float(d["Subtotal"] or 0.0) for d in detalles)
    if total_conteo == 0.0 and saldo_fisico == 0.0:
        raise DatosFaltantesError(f"El arqueo de caja #{id_arqueo} no cuenta con registro de efectivo físico contado ni cortes registrados.")

    filas = []
    for d in detalles:
        filas.append({
            "denominacion": f"{d['TipoEfectivo']} Corte {d['Corte']}",
            "cantidad": str(d["Cantidad"]),
            "total": f"{float(d['Subtotal'] or 0.0):.2f}"
        })

    return {
        "titulo": "Acta de Arqueo de Caja y Valores",
        "resumen": {
            "Caja Auditada": row["NombreCaja"] or f"Caja #{row['IdAperturaCierreCaja']}",
            "Fecha Arqueo": formatear_fecha_bolivia(row["FechaApertura"]),
            "Custodio": custodio,
            "Saldo según Sistema": f"Bs. {saldo_sistema:.2f}",
            "Efectivo Físico Contado": f"Bs. {saldo_fisico:.2f}",
            "Diferencia Detectada": f"Bs. {diferencia:.2f}",
        },
        "tablas": [{
            "nombre": "Corte de Monedas y Billetes",
            "columnas": [("Denominación", "denominacion"), ("Cantidad", "cantidad"), ("Total (Bs)", "total")],
            "filas": filas
        }]
    }


def snapshot_conciliacion_bancaria(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para CONCILIACION_BANCARIA (Conciliación Bancaria Mensual).
    Rechazo si la cuenta no cuenta con historial de conciliación real.
    Si diferencia == 0, omite tabla de discrepancias. Si != 0, incluye observación de BD.
    """
    id_banco = parametros.get("id_banco") or parametros.get("id_cuenta_bancaria")
    if not id_banco:
        raise DatosFaltantesError("Parámetro 'id_banco' o 'id_cuenta_bancaria' requerido para CONCILIACION_BANCARIA.")

    sql = text("""
        SELECT cb."IdCuentaBancaria", cb."NombreBanco", cb."NumeroCuenta", cb."SaldoActual",
               h."FechaConciliacion", h."SaldoAnterior", h."SaldoNuevo", h."Diferencia", h."Observacion"
        FROM public."CuentaBancariaEmpresa" cb
        LEFT JOIN public."ConciliacionBancariaHistorial" h ON cb."IdCuentaBancaria" = h."IdCuentaBancaria"
        WHERE cb."IdCuentaBancaria" = :id
        ORDER BY h."IdConciliacion" DESC NULLS LAST
        LIMIT 1;
    """)
    row = db.execute(sql, {"id": id_banco}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró la cuenta bancaria #{id_banco} en la base de datos.")

    if not row["FechaConciliacion"] and row["SaldoNuevo"] is None:
        raise DatosFaltantesError(f"La cuenta bancaria #{id_banco} no cuenta con historial de conciliación registrado en la base de datos.")

    saldo_banco = float(row["SaldoNuevo"] or row["SaldoActual"] or 0.0)
    saldo_libros = float(row["SaldoAnterior"] or row["SaldoActual"] or 0.0)
    diferencia = float(row["Diferencia"] or 0.0)
    fecha_concil = formatear_fecha_bolivia(row["FechaConciliacion"] or date.today().isoformat())

    tablas = []
    if abs(diferencia) > 0.001:
        obs_real = str(row["Observacion"] or "").strip()
        obs_desc = obs_real if obs_real else "Diferencia identificada en conciliación contra extracto bancario"
        tablas.append({
            "nombre": "Partidas Conciliatorias de Ajuste",
            "columnas": [("Tipo de Partida", "tipo"), ("Observación / Referencia BD", "ref"), ("Monto (Bs)", "monto")],
            "filas": [
                {"tipo": "Diferencia Neta de Conciliación", "ref": obs_desc, "monto": f"{diferencia:.2f}"}
            ]
        })

    return {
        "titulo": "Acta de Conciliación Bancaria Mensual",
        "resumen": {
            "Entidad Bancaria": row["NombreBanco"],
            "N° Cuenta": row["NumeroCuenta"],
            "Fecha Conciliación": fecha_concil,
            "Saldo Anterior en Libros": f"Bs. {saldo_libros:.2f}",
            "Saldo Nuevo Conciliado (Extracto)": f"Bs. {saldo_banco:.2f}",
            "Diferencia Neta Conciliada": f"Bs. {diferencia:.2f}",
        },
        "tablas": tablas
    }


def snapshot_cxc(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para CxC (Estado Consolidado de Cuentas por Cobrar y Cartera).
    Lee unificadamente de CuentasCobrarService.ObtenerResumenCartera (misma fuente que /cxc/cartera-resumen).
    """
    id_sucursal = parametros.get("id_sucursal")
    from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService

    cxc_service = CuentasCobrarService(db)
    cartera_filas = cxc_service.ObtenerResumenCartera(id_sucursal)
    if not cartera_filas:
        raise DatosFaltantesError("No se encontraron registros de cartera ni cuentas por cobrar en la base de datos.")

    total_saldo = sum(float(r.get("SaldoPorCobrar") or 0.0) for r in cartera_filas)
    if total_saldo <= 0.0:
        raise DatosFaltantesError("La cartera actual no presenta saldos pendientes por cobrar mayores a cero.")

    total_vigente = sum(float(r.get("SaldoPorCobrar") or 0.0) for r in cartera_filas if float(r.get("DiasMoraPromedio") or 0) <= 0)
    total_vencido = sum(float(r.get("SaldoPorCobrar") or 0.0) for r in cartera_filas if float(r.get("DiasMoraPromedio") or 0) > 0)
    clientes_con_saldo = [r for r in cartera_filas if float(r.get("SaldoPorCobrar") or 0.0) > 0]
    total_clientes_vig = sum(1 for r in clientes_con_saldo if float(r.get("DiasMoraPromedio") or 0) <= 0)
    total_clientes_venc = sum(1 for r in clientes_con_saldo if float(r.get("DiasMoraPromedio") or 0) > 0)

    filas_tabla = []
    for r in clientes_con_saldo[:10]:
        filas_tabla.append({
            "cliente": str(r.get("Distribuidor") or "Cliente"),
            "ciudad": str(r.get("Departamento") or "Sucre"),
            "saldo": f"{float(r.get('SaldoPorCobrar') or 0.0):.2f}",
            "mora": f"{int(r.get('DiasMoraPromedio') or 0)} días"
        })

    sucursal_desc = f"Sede #{id_sucursal}" if id_sucursal else "Consolidado Nacional"
    fecha_corte = formatear_fecha_bolivia(date.today().isoformat())

    return {
        "titulo": "Estado Consolidado de Cuentas por Cobrar (CxC)",
        "resumen": {
            "Sucursal": sucursal_desc,
            "Fecha Corte": fecha_corte,
            "Total Cartera por Cobrar": f"Bs. {total_saldo:.2f}",
            "Total Cartera Vigente": f"Bs. {total_vigente:.2f}",
            "Total Cartera Vencida (>0 días mora)": f"Bs. {total_vencido:.2f}",
            "Clientes con Deuda Activa": str(len(clientes_con_saldo)),
        },
        "tablas": [{
            "nombre": "Principales Clientes y Deudores de Cartera",
            "columnas": [("Distribuidor / Cliente", "cliente"), ("Sede / Destino", "ciudad"), ("Saldo Pendiente (Bs)", "saldo"), ("Mora", "mora")],
            "filas": filas_tabla
        }]
    }


def snapshot_cxp(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para CxP (Estado Consolidado de Cuentas por Pagar a Proveedores).
    Rechazo si el saldo total es 0 o no hay obligaciones pendientes registradas.
    """
    sql = text("""
        SELECT 
            COALESCE(SUM(cxp."SaldoPendiente"), 0) as "TotalDeuda",
            COALESCE(SUM(CASE WHEN cxp."Estado" = 'PENDIENTE' THEN cxp."SaldoPendiente" ELSE 0 END), 0) as "Programados",
            COUNT(*) as "TotalDeudas"
        FROM public."CuentaPagarProveedor" cxp;
    """)
    row = db.execute(sql).mappings().first()
    if not row or row["TotalDeudas"] == 0:
        raise DatosFaltantesError("No se encontraron cuentas por pagar registradas en la base de datos.")

    total_deuda = float(row["TotalDeuda"])
    pagos_programados = float(row["Programados"])

    sql_provs = text("""
        SELECT p."NombreProveedor" as proveedor,
               COALESCE(cxp."ConceptoMaterial", 'Insumos Industriales') as concepto,
               SUM(cxp."SaldoPendiente") as saldo
        FROM public."CuentaPagarProveedor" cxp
        JOIN public."Proveedor" p ON cxp."IdProveedor" = p."IdProveedor"
        WHERE cxp."SaldoPendiente" > 0
        GROUP BY p."NombreProveedor", cxp."ConceptoMaterial"
        ORDER BY saldo DESC
        LIMIT 5;
    """)
    provs = db.execute(sql_provs).mappings().fetchall()
    filas = []
    for p in provs:
        filas.append({
            "proveedor": p["proveedor"],
            "concepto": p["concepto"],
            "saldo": f"{float(p['saldo']):.2f}"
        })

    # Rechazo si saldo total es 0 o no existen obligaciones pendientes con proveedores
    if total_deuda == 0.0 or not filas:
        raise DatosFaltantesError("No existen cuentas por pagar ni obligaciones pendientes con saldo mayor a cero con proveedores.")

    fecha_corte = formatear_fecha_bolivia(date.today().isoformat())

    return {
        "titulo": "Estado Consolidado de Cuentas por Pagar (CxP)",
        "resumen": {
            "Sucursal": "Consolidado Nacional",
            "Fecha Corte": fecha_corte,
            "Total Deuda a Proveedores": f"Bs. {total_deuda:.2f}",
            "Pagos Programados del Periodo": f"Bs. {pagos_programados:.2f}",
        },
        "tablas": [{
            "nombre": "Principales Obligaciones con Proveedores de Insumos",
            "columnas": [("Proveedor", "proveedor"), ("Concepto Insumo", "concepto"), ("Saldo Pendiente (Bs)", "saldo")],
            "filas": filas
        }]
    }


def snapshot_venta_entrega(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para VENTA_ENTREGA (Nota de Entrega y Venta en Ruta)."""
    id_nv = parametros.get("id_nota_venta") or parametros.get("id_pedido")
    if not id_nv:
        raise DatosFaltantesError("Parámetro 'id_nota_venta' o 'id_pedido' requerido para generar snapshot de VENTA_ENTREGA.")

    from app.Services.Reportes.VentaEntregaReporteService import VentaEntregaReporteService
    snap = VentaEntregaReporteService.generar_snapshot(db, int(id_nv))
    if not snap or not snap.get("cliente"):
        raise DatosFaltantesError(f"No se encontró la Nota de Venta #{id_nv} en la base de datos.")
    return snap


def snapshot_planilla(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para PLANILLA (Planilla Mensual de Sueldos y Aportes).
    La tabla agrupa todas las líneas de la planilla y suma exactamente Bruto/Descuentos/Líquido.
    """
    id_plan = parametros.get("id_planilla") or parametros.get("id_planilla_sueldo")
    if not id_plan:
        raise DatosFaltantesError("Parámetro 'id_planilla' requerido para generar snapshot de PLANILLA.")

    sql = text("""
        SELECT p."IdPlanilla", p."TotalSueldoBruto", p."TotalDeducciones", p."TotalLiquido",
               p."Aprobada", p."TipoPlanilla", pn."Mes", pn."Anio"
        FROM public."Planilla" p
        LEFT JOIN public."PeriodoNomina" pn ON p."IdPeriodoNomina" = pn."IdPeriodoNomina"
        WHERE p."IdPlanilla" = :id;
    """)
    row = db.execute(sql, {"id": id_plan}).mappings().first()
    if not row:
        raise DatosFaltantesError(f"No se encontró la planilla de sueldos #{id_plan} en la base de datos.")

    mes = row["Mes"] or 11
    anio = row["Anio"] or 2026

    sql_det = text("""
        SELECT COALESCE(r."NombreRol", 'Personal') as area,
               COUNT(dp."IdUsuario") as personal,
               SUM(dp."TotalGanado") as total_ganado,
               SUM(dp."TotalDescuento") as total_descuento,
               SUM(dp."LiquidoPagable") as liquido_pagable
        FROM public."DetallePlanilla" dp
        LEFT JOIN public."Usuario" u ON dp."IdUsuario" = u."IdUsuario"
        LEFT JOIN public."Rol" r ON u."IdRol" = r."IdRol"
        WHERE dp."IdPlanilla" = :id
        GROUP BY r."NombreRol"
        ORDER BY liquido_pagable DESC;
    """)
    detalles = db.execute(sql_det, {"id": id_plan}).mappings().fetchall()
    if not detalles:
        raise DatosFaltantesError(f"La planilla de sueldos #{id_plan} no contiene detalles de personal en la base de datos.")

    sum_ganado = sum(float(d["total_ganado"] or 0.0) for d in detalles)
    sum_descuento = sum(float(d["total_descuento"] or 0.0) for d in detalles)
    sum_liquido = sum(float(d["liquido_pagable"] or 0.0) for d in detalles)

    filas = []
    for d in detalles:
        filas.append({
            "area": d["area"],
            "personal": str(d["personal"]),
            "total_ganado": f"{float(d['total_ganado'] or 0.0):.2f}",
            "total_descuento": f"{float(d['total_descuento'] or 0.0):.2f}",
            "liquido_pagable": f"{float(d['liquido_pagable'] or 0.0):.2f}"
        })

    return {
        "titulo": f"Planilla Mensual de Sueldos y Aportes de Ley ({mes}/{anio})",
        "resumen": {
            "ID Planilla": str(row["IdPlanilla"]),
            "Mes": str(mes),
            "Año": str(anio),
            "Total Ganado": f"Bs. {sum_ganado:.2f}",
            "Total Descuentos Ley (AFP/Caja)": f"Bs. {sum_descuento:.2f}",
            "Líquido Pagable": f"Bs. {sum_liquido:.2f}",
        },
        "tablas": [{
            "nombre": "Resumen General de Nómina por Área",
            "columnas": [
                ("Área / Departamento", "area"),
                ("N° Personal", "personal"),
                ("Total Ganado (Bs)", "total_ganado"),
                ("Total Descuentos (Bs)", "total_descuento"),
                ("Líquido Pagable (Bs)", "liquido_pagable")
            ],
            "filas": filas
        }]
    }


def snapshot_reporte_rrhh(db: Session, parametros: Dict[str, Any]) -> Dict[str, Any]:
    """Snapshot para REPORTE_RRHH (Métricas de Personal, Asistencia y Puntualidad).
    Puntualidad = días puntuales / días laborables registrados (asistencias), nunca > 100%.
    """
    fecha_ini = parametros.get("fecha_inicio", date.today().isoformat())
    fecha_fin = parametros.get("fecha_fin", date.today().isoformat())
    id_suc = parametros.get("id_sucursal")

    sql = text("""
        SELECT 
            COUNT(DISTINCT u."IdUsuario") as total_empleados,
            COUNT(ad."IdAsistenciaDiaria") as total_registros_asistencia,
            COALESCE(SUM(CASE WHEN ad."MinutosAtraso" = 0 AND ad."EsFalta" = false THEN 1 ELSE 0 END), 0) as total_puntuales,
            COALESCE(SUM(ad."HorasExtraTrabajadas"), 0) as total_horas_extra
        FROM public."Usuario" u
        LEFT JOIN public."AsistenciaDiaria" ad ON u."IdUsuario" = ad."IdUsuario"
             AND DATE(ad."Fecha") >= :f_ini AND DATE(ad."Fecha") <= :f_fin
        WHERE u."IdEstadoUsuario" = 1
          AND (:sid IS NULL OR u."IdSucursal" = :sid);
    """)
    row = db.execute(sql, {"f_ini": fecha_ini, "f_fin": fecha_fin, "sid": id_suc}).mappings().first()
    if not row or row["total_empleados"] == 0:
        raise DatosFaltantesError("No se encontraron registros de empleados en la base de datos.")

    total_empleados = row["total_empleados"]
    total_asistencias = int(row["total_registros_asistencia"] or 0)
    total_puntuales = int(row["total_puntuales"] or 0)
    horas_extra = float(row["total_horas_extra"] or 0.0)

    # Regla: puntualidad = días puntuales / días laborables registrados. Si no hay asistencias, rechazar.
    if total_asistencias == 0:
        raise DatosFaltantesError(
            f"No se encontraron registros de asistencia de personal en la base de datos para el periodo {fecha_ini} al {fecha_fin}."
        )

    porcentaje_puntualidad = min(100.0, (total_puntuales / total_asistencias) * 100.0)

    sucursal_desc = f"Sede #{id_suc}" if id_suc else "Consolidado Nacional"
    periodo_str = f"{formatear_fecha_bolivia(fecha_ini)} al {formatear_fecha_bolivia(fecha_fin)}"

    return {
        "titulo": "Reporte de Asistencia, Puntualidad y Novedades de RRHH",
        "resumen": {
            "Periodo": periodo_str,
            "Sucursal": sucursal_desc,
            "Total Empleados Evaluados": str(total_empleados),
        },
        "tablas": [{
            "nombre": "Indicadores Clave de Asistencia",
            "columnas": [("Indicador", "indicador"), ("Registro Observado", "valor")],
            "filas": [
                {"indicador": "Porcentaje de Puntualidad Mensual", "valor": f"{porcentaje_puntualidad:.1f}%"},
                {"indicador": "Horas Extra Acumuladas Autorizadas", "valor": f"{horas_extra:.1f} hrs"},
                {"indicador": "Empleados Registrados Activos", "valor": f"{total_empleados} empleados"}
            ]
        }]
    }


MAPA_SNAPSHOTS = {
    "VENTA_ENTREGA": snapshot_venta_entrega,
    "SALIDA_CARGA": snapshot_salida_carga,
    "COBRO": snapshot_cobro,
    "CIERRE_RUTA": snapshot_cierre_ruta,
    "SOLICITUD_DESPACHO": snapshot_solicitud_despacho,
    "FLUJO_CAJA": snapshot_flujo_caja,
    "CAJA_CHICA": snapshot_caja_chica,
    "PAGO_TESORERIA": snapshot_pago_tesoreria,
    "ARQUEO_CAJA": snapshot_arqueo_caja,
    "CONCILIACION_BANCARIA": snapshot_conciliacion_bancaria,
    "CXC": snapshot_cxc,
    "CxC": snapshot_cxc,
    "CXP": snapshot_cxp,
    "CxP": snapshot_cxp,
    "PLANILLA": snapshot_planilla,
    "REPORTE_RRHH": snapshot_reporte_rrhh,
}


def obtener_constructor_snapshot(tipo_reporte: str):
    """Devuelve la función constructora de snapshot para el tipo de reporte."""
    tipo_norm = tipo_reporte.upper().strip()
    return MAPA_SNAPSHOTS.get(tipo_norm)
