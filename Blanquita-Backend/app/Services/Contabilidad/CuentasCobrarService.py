from datetime import date, datetime, timedelta
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status

from app.Repository.Contabilidad.CuentasCobrarRepository import CuentasCobrarRepository
from app.Repository.Contabilidad.TesoreriaRepository import TesoreriaRepository
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Repository.Logistica.ClienteRepository import ClienteRepository
from app.Repository.Logistica.InventarioComercialRepository import InventarioComercialRepository
from app.Services.Common.NotificationService import NotificationService
from app.Services.Usuario.AuditService import AuditService
from app.Models.Contabilidad.CuentasCobrarModel import (
    NotaVentaCrear, NotaVentaAjustarKevin, AbonoCuentaCobrarCrear,
    CierreTurnoChoferRequest, CierreTurnoResponse, CierreTurnoItemComparativa,
    PlanillaAbonosMasivosRequest
)

class CuentasCobrarService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = CuentasCobrarRepository(db)
        self.tesoreria_repo = TesoreriaRepository(db)
        self.cliente_repo = ClienteRepository(db)
        self.inventario_repo = InventarioComercialRepository(db)
        self.notif_service = NotificationService(db)
        self.audit_service = AuditService(db)

    # =========================================================================
    # NOTAS DE VENTA Y DESPACHO (Subagente A - Módulo 7)
    # =========================================================================
    def ListarNotasVenta(self, id_cliente: int | None = None, destino: str | None = None,
                         fecha_inicio = None, fecha_fin = None, busqueda: str = "",
                         estado_pago: str | None = None, limit: int | None = None, offset: int | None = None,
                         id_sucursal: int | None = None, id_chofer: int | None = None) -> list[dict]:
        return self.repo.ListarNotasVenta(
            id_cliente=id_cliente,
            destino=destino,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            busqueda=busqueda,
            estado_pago=estado_pago,
            limit=limit,
            offset=offset,
            id_sucursal=id_sucursal,
            id_chofer=id_chofer,
        )

    def ObtenerNotaVentaDetalle(self, id_nota: int) -> dict:
        nota = self.repo.ObtenerNotaVentaPorId(id_nota)
        if not nota:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")
        nota["Detalles"] = self.repo.ListarDetallesNotaVenta(id_nota)
        return nota

    def CrearNotaVenta(self, dto: NotaVentaCrear, id_usuario: int | None = None) -> dict:
        existente = self.repo.ObtenerNotaVentaPorNumero(dto.NumeroNotaVenta)
        if existente:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Ya existe una nota de venta con el número {dto.NumeroNotaVenta}"
            )

        # 1. Recalcular precios desde BD y aplicar Motor de Promociones de Bandeo (Subagente A):
        # Si un producto vendido tiene bandeo activo (ej. Megarrollo), se bonifica servilleta a precio 0.0
        detalles_finales = []
        bonificaciones_a_descontar = []
        total_bruto_recalculado = 0.0
        tiene_detalles_valorizados = False

        for d in dto.Detalles:
            d_dict = d.model_dump()
            if d.IdPresentacion and not d.EsBonificacionBandeo:
                precio_bd = self.db.execute(text("""
                    SELECT pp."PrecioUnitario"
                    FROM public."PrecioProducto" pp
                    WHERE pp."IdPresentacion" = :pid
                      AND (pp."IdSucursal" = :sid OR pp."IdSucursal" IS NULL)
                      AND pp."Activo" = true
                    ORDER BY (pp."IdSucursal" = :sid) DESC, pp."IdPrecioProducto" DESC
                    LIMIT 1;
                """), {"pid": d.IdPresentacion, "sid": dto.IdSucursal}).scalar()
                if precio_bd is not None and float(precio_bd) > 0:
                    pu_srv = float(precio_bd)
                    d_dict["PrecioUnitario"] = pu_srv
                    d_dict["Subtotal"] = round(pu_srv * float(d.Cantidad), 2)
                else:
                    d_dict["Subtotal"] = round(max(float(d.PrecioUnitario or 0.0), 0.0) * float(d.Cantidad), 2)
                total_bruto_recalculado += float(d_dict["Subtotal"])
                tiene_detalles_valorizados = True
            elif not d.EsBonificacionBandeo:
                d_dict["Subtotal"] = round(max(float(d.PrecioUnitario or 0.0), 0.0) * float(d.Cantidad), 2)
                total_bruto_recalculado += float(d_dict["Subtotal"])
                tiene_detalles_valorizados = True
            detalles_finales.append(d_dict)

            if d.IdPresentacion and not d.EsBonificacionBandeo:
                config_bandeo = self.repo.ObtenerConfigBandeoProducto(d.IdPresentacion)
                if config_bandeo and config_bandeo.get("EsBandeo"):
                    # Regla de bandeo: 1 unidad megarrollo = 1 servilleta bonificada
                    cant_regalo = float(d.Cantidad)
                    id_pres_regalo = config_bandeo.get("IdPresentacionBandeo") or d.IdPresentacion
                    nombre_regalo = f"PROMO BANDEO - Servilleta Obsequio (x{int(cant_regalo)})"
                    
                    detalles_finales.append({
                        "IdPresentacion": id_pres_regalo,
                        "NombreProducto": nombre_regalo,
                        "Cantidad": cant_regalo,
                        "PrecioUnitario": 0.0,
                        "Subtotal": 0.0,
                        "EsBonificacionBandeo": True
                    })
                    bonificaciones_a_descontar.append((id_pres_regalo, cant_regalo))

        # 2. Descuento de stock en camión (inventario_chofer) si la nota la emite un chofer
        if dto.IdChofer:
            for d in dto.Detalles:
                if d.IdPresentacion and d.Cantidad > 0:
                    self.inventario_repo.DescontarStockChofer(
                        sucursal_id=dto.IdSucursal,
                        chofer_id=dto.IdChofer,
                        presentacion_id=d.IdPresentacion,
                        cantidad=d.Cantidad
                    )
            for pres_id, cant in bonificaciones_a_descontar:
                self.inventario_repo.DescontarStockChofer(
                    sucursal_id=dto.IdSucursal,
                    chofer_id=dto.IdChofer,
                    presentacion_id=pres_id,
                    cantidad=cant
                )

        # 3. Cálculo server-side de importes y pagos mixtos (Efectivo, QR, Crédito)
        total_venta_bruto_srv = (
            round(total_bruto_recalculado, 2)
            if tiene_detalles_valorizados
            else max(float(dto.TotalVentaBruto or 0.0), 0.0)
        )
        descuento_bonif = max(float(dto.DescuentoBonificacion or 0.0), 0.0)
        promocion = max(float(dto.Promocion or 0.0), 0.0)
        descuento_total = min(descuento_bonif + promocion, total_venta_bruto_srv)
        importe_neto = round(max(total_venta_bruto_srv - descuento_total, 0.0), 2)

        total_pagado = round(max(float(dto.MontoEfectivo or 0.0), 0.0) + max(float(dto.MontoQR or 0.0), 0.0), 2)
        saldo_pendiente = round(max(importe_neto - total_pagado, 0.0), 2)
        es_credito = dto.EsCredito or (saldo_pendiente > 0) or (dto.MontoCredito > 0)

        datos_nota = dto.model_dump(exclude={"Detalles", "EsCredito"})
        datos_nota["TotalVentaBruto"] = total_venta_bruto_srv
        datos_nota["ImporteNeto"] = importe_neto
        datos_nota["TotalCancelado"] = total_pagado
        datos_nota["SaldoPendiente"] = saldo_pendiente
        datos_nota["MetodoPago"] = TesoreriaService.normalizar_metodo_pago(dto.MetodoPago)
        datos_nota["EstadoCobranza"] = "Liquidado" if saldo_pendiente <= 0 else "Crédito Pendiente"

        # Validación de mora > 30 días para cualquier venta futura del cliente (S3)
        cred_check = {}
        if dto.IdCliente:
            cred_check = self.repo.VerificarEstadoCreditoCliente(dto.IdCliente, saldo_pendiente)
            if cred_check.get("Bloqueado"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=cred_check.get("Motivo")
                )

        nota = self.repo.CrearNotaVenta(datos_nota, id_usuario)
        id_nota = nota["IdNotaVenta"]

        # Insertar todos los detalles (incluidas bonificaciones de bandeo)
        if detalles_finales:
            self.repo.CrearDetalleNotaVenta(id_nota, detalles_finales)

        # 4. Si queda saldo a crédito, crear automáticamente la Cuenta por Cobrar
        if es_credito and dto.IdCliente:
            dias_plazo = int(cred_check.get("DiasCredito") or 15)
            f_venc = dto.FechaVenta + timedelta(days=dias_plazo)

            cxc_creada = self.repo.CrearCuentaCobrar({
                "IdCliente": dto.IdCliente,
                "IdPedido": None,
                "IdNotaVenta": id_nota,
                "NumeroNotaVenta": dto.NumeroNotaVenta,
                "NumeroNotaEntrega": dto.NumeroNotaEntrega,
                "FechaDespacho": dto.FechaVenta,
                "DiasMora": 0,
                "IdEstadoCuentaCobrar": 1, # Vigente
                "MontoTotal": importe_neto,
                "SaldoPendiente": saldo_pendiente,
                "FechaEmision": dto.FechaVenta,
                "FechaVencimiento": f_venc,
                "IdUsuarioRegistro": id_usuario,
                "Observacion": dto.Observacion
            })
            if cxc_creada and cxc_creada.get("IdCuentaCobrar"):
                self.db.execute(
                    text('UPDATE public."CuentaCobrar" SET "IdSucursal" = :sid WHERE "IdCuentaCobrar" = :cid;'),
                    {"sid": dto.IdSucursal, "cid": cxc_creada["IdCuentaCobrar"]},
                )

        # 5. Si la Nota de Venta incluye pago directo desde gestión contable (sin chofer en espera), impactar Caja
        if total_pagado > 0 and not dto.IdChofer:
            TesoreriaService.registrar_movimiento_trazable(
                self.db,
                tipo="Ingreso",
                monto=total_pagado,
                id_sucursal=dto.IdSucursal,
                id_usuario=id_usuario,
                descripcion=f"Cobro Nota de Venta {dto.NumeroNotaVenta}",
                metodo_pago=datos_nota["MetodoPago"],
                origen_modulo="NOTA_VENTA",
                origen_id=id_nota,
                id_cliente=dto.IdCliente,
                aprobado_por_id=id_usuario,
                id_comprobante_archivo=dto.ComprobanteQRArchivoId,
                nota_codigo=dto.NumeroNotaVenta,
                solicitante=dto.ClienteNombreLibre,
                detalle_json={
                    "numero_nota_venta": dto.NumeroNotaVenta,
                    "importe_neto": importe_neto,
                    "monto_efectivo": float(dto.MontoEfectivo or 0.0),
                    "monto_qr_transferencia": float(dto.MontoQR or 0.0),
                    "saldo_pendiente": saldo_pendiente,
                },
                commit=False,
            )

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RegistrarAsientoNotaVenta(id_nota, id_usuario or 1)
        self.db.commit()
        return self.ObtenerNotaVentaDetalle(id_nota)

    def ValidarNotaVentaNoBloqueadaPorFirma(self, id_nota: int) -> None:
        """Valida que la Nota de Venta no esté vinculada a un documento firmable activo.

        Cualquier estado de documento digital distinto de 'ANULADO' ('PENDIENTE_FIRMA',
        'PARCIAL', 'FIRMADO') bloquea modificaciones y anulaciones directas de la nota de venta.
        """
        doc_activo = self.db.execute(text("""
            SELECT id, "Estado", "CodigoVerificacion"
            FROM public."ReporteFirmable"
            WHERE "TipoEntidadOrigen" = 'NOTA_VENTA'
              AND "IdEntidadOrigen" = :id_nota
              AND "Estado" <> 'ANULADO'
            LIMIT 1;
        """), {"id_nota": id_nota}).mappings().first()

        if doc_activo:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"La Nota de Venta #{id_nota} cuenta con un documento digital en estado '{doc_activo['Estado']}' (Cód: {doc_activo['CodigoVerificacion']}). No se puede editar ni anular directamente; debe anular primero el documento firmable asociado."
            )

    def AnularNotaVenta(self, id_nota: int, motivo: str, id_usuario: int) -> dict:
        """Anula lógicamente una Nota de Venta si no tiene documento digital activo."""
        nota = self.repo.ObtenerNotaVentaPorId(id_nota)
        if not nota:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")

        self.ValidarNotaVentaNoBloqueadaPorFirma(id_nota)

        self.db.execute(text("""
            UPDATE public."NotaVenta"
            SET "EstadoCobranza" = 'Anulado',
                "ObservacionAjuste" = COALESCE("ObservacionAjuste" || ' | ', '') || 'ANULADA: ' || :motivo
            WHERE "IdNotaVenta" = :id_nota;
        """), {"id_nota": id_nota, "motivo": motivo})

        self.audit_service.RegistrarAccion(
            id_usuario=id_usuario,
            accion="ANULAR_NOTA_VENTA",
            tabla="NotaVenta",
            id_registro=str(id_nota),
            detalles={"motivo": motivo}
        )
        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RevertirAsientoPorOrigen(
            "VENTA", "NotaVenta", id_nota, f"Anulación Nota de Venta #{id_nota}: {motivo}", id_usuario
        )
        self.db.commit()
        return {"id_nota": id_nota, "estado": "Anulado", "mensaje": "Nota de venta anulada exitosamente."}

    def AnularNotasVentaMasivo(self, ids_notas: list[int], motivo: str, id_usuario: int) -> dict:
        """Anula en lote múltiples Notas de Venta verificando que ninguna esté bloqueada por firma."""
        if not ids_notas:
            return {"anuladas": [], "total": 0}

        # Validación en lote (1 sola consulta en lugar de N) preservando el orden y mensaje exacto de error
        bloqueados_rows = self.db.execute(text("""
            SELECT "IdEntidadOrigen", "Estado", "CodigoVerificacion"
            FROM public."ReporteFirmable"
            WHERE "TipoEntidadOrigen" = 'NOTA_VENTA'
              AND "IdEntidadOrigen" = ANY(:ids_notas)
              AND "Estado" <> 'ANULADO';
        """), {"ids_notas": ids_notas}).mappings().fetchall()

        bloqueados_map = {}
        for row in bloqueados_rows:
            id_ent = int(row["IdEntidadOrigen"])
            if id_ent not in bloqueados_map:
                bloqueados_map[id_ent] = row

        for id_n in ids_notas:
            doc_activo = bloqueados_map.get(int(id_n))
            if doc_activo:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"La Nota de Venta #{id_n} cuenta con un documento digital en estado '{doc_activo['Estado']}' (Cód: {doc_activo['CodigoVerificacion']}). No se puede editar ni anular directamente; debe anular primero el documento firmable asociado."
                )

        # Actualización masiva en 1 sola sentencia UPDATE
        self.db.execute(text("""
            UPDATE public."NotaVenta"
            SET "EstadoCobranza" = 'Anulado',
                "ObservacionAjuste" = COALESCE("ObservacionAjuste" || ' | ', '') || 'ANULADA_MASIVO: ' || :motivo
            WHERE "IdNotaVenta" = ANY(:ids_notas);
        """), {"ids_notas": ids_notas, "motivo": motivo})

        for id_n in ids_notas:
            self.audit_service.RegistrarAccion(
                id_usuario=id_usuario,
                accion="ANULAR_NOTA_VENTA_MASIVO",
                tabla="NotaVenta",
                id_registro=str(id_n),
                detalles={"motivo": motivo}
            )

        self.db.commit()
        return {"anuladas": ids_notas, "total": len(ids_notas)}

    def AjustarNotaVentaKevin(self, id_nota: int, dto: NotaVentaAjustarKevin, id_kevin: int) -> dict:
        nota = self.repo.ObtenerNotaVentaPorId(id_nota)
        if not nota:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")

        self.ValidarNotaVentaNoBloqueadaPorFirma(id_nota)

        nota_ajustada = self.repo.AjustarNotaVentaKevin(
            id_nota=id_nota,
            observacion=dto.ObservacionAjuste,
            nuevo_neto=dto.NuevoImporteNeto,
            nuevo_cancelado=dto.NuevoTotalCancelado,
            nuevo_saldo=dto.NuevoSaldoPendiente
        )

        # Notificar al chofer sobre el ajuste realizado por Kevin
        if nota.get("IdChofer"):
            mensaje = f"Tu Nota de Venta {nota.get('NumeroNotaVenta')} fue ajustada por Kevin: {dto.ObservacionAjuste}"
            self.notif_service.CrearNotificacion(
                id_usuario_destino=nota["IdChofer"],
                titulo="Ajuste en Nota de Venta",
                mensaje=mensaje,
                tipo="ADVERTENCIA"
            )

        # Auditoría transaccional
        self.audit_service.RegistrarAccion(
            id_usuario=id_kevin,
            accion="AJUSTE_NOTA_VENTA",
            tabla="NotaVenta",
            id_registro=str(id_nota),
            detalles={"observacion": dto.ObservacionAjuste, "anterior_saldo": str(nota.get("SaldoPendiente"))}
        )

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RegistrarAsientoNotaVenta(id_nota, id_usuario or 1)
        self.db.commit()
        return self.ObtenerNotaVentaDetalle(id_nota)

    # =========================================================================
    # CIERRE DE TURNO Y RENDICIÓN DE CHOFERES (Subagente A - Módulo 3)
    # =========================================================================
    def ProcesarCierreTurnoChofer(self, dto: CierreTurnoChoferRequest, id_usuario: int) -> CierreTurnoResponse:
        hoy = date.today()
        # 1. Obtener notas de venta emitidas por el chofer en el día
        sql_ventas = """
            SELECT 
                dnv."IdPresentacion",
                COALESCE(dnv."NombreProducto", 'Producto') as "NombreProducto",
                SUM(dnv."Cantidad") as "TotalVendido"
            FROM "NotaVenta" nv
            JOIN "DetalleNotaVenta" dnv ON nv."IdNotaVenta" = dnv."IdNotaVenta"
            WHERE nv."IdChofer" = :id_chofer AND nv."FechaVenta" = :fecha
            GROUP BY dnv."IdPresentacion", dnv."NombreProducto";
        """
        ventas_filas = self.db.execute(text(sql_ventas), {"id_chofer": dto.IdUsuarioRepartidor, "fecha": hoy}).mappings().fetchall()
        ventas_dict = {f["IdPresentacion"]: float(f["TotalVendido"]) for f in ventas_filas if f["IdPresentacion"]}

        # 2. Obtener stock cargado actual en camión
        sql_stock_chofer = """
            SELECT "presentacion_id", "cantidad_remanente"
            FROM "inventario_chofer"
            WHERE "chofer_id" = :id_chofer AND "sucursal_id" = :id_sucursal;
        """
        stock_filas = self.db.execute(text(sql_stock_chofer), {
            "id_chofer": dto.IdUsuarioRepartidor,
            "id_sucursal": dto.IdSucursal
        }).mappings().fetchall()
        stock_cargado_dict = {f["presentacion_id"]: float(f["cantidad_remanente"]) for f in stock_filas}

        # 3. Comparativa y cálculo de mermas/faltantes
        todas_presentaciones = set(stock_cargado_dict.keys()).union(dto.StockDevueltoFisico.keys())
        comparativas = []
        total_faltante_bs = 0.0
        total_merma_cant = 0.0

        for pres_id in todas_presentaciones:
            cargado = stock_cargado_dict.get(pres_id, 0.0)
            vendido = ventas_dict.get(pres_id, 0.0)
            devuelto_esperado = cargado # lo que aún tiene el chofer en camión
            devuelto_fisico = float(dto.StockDevueltoFisico.get(pres_id, 0.0))
            
            diferencia = devuelto_fisico - devuelto_esperado
            es_faltante = diferencia < 0

            # Obtener precio para valorizar faltante
            sql_precio = 'SELECT "PrecioUnitario" FROM "PrecioProducto" WHERE "IdPresentacion" = :p AND "IdSucursal" = :s ORDER BY "FechaVigenciaDesde" DESC LIMIT 1;'
            p_res = self.db.execute(text(sql_precio), {"p": pres_id, "s": dto.IdSucursal}).scalar()
            precio_u = float(p_res or 20.0)

            if es_faltante:
                total_faltante_bs += abs(diferencia) * precio_u
            elif diferencia > 0:
                total_merma_cant += diferencia

            comparativas.append(CierreTurnoItemComparativa(
                presentacion_id=pres_id,
                producto_nombre=f"Presentación #{pres_id}",
                cargado=cargado,
                vendido=vendido,
                devuelto_esperado=devuelto_esperado,
                devuelto_fisico=devuelto_fisico,
                diferencia=diferencia,
                es_faltante=es_faltante
            ))

            # Descargar camión y retornar stock físico al inventario de sucursal solo si no permanece en camión
            if not dto.SobrantePermaneceEnCamion:
                if devuelto_fisico > 0:
                    self.inventario_repo.IncrementarStockSucursal(dto.IdSucursal, pres_id, devuelto_fisico)
                    self.inventario_repo.DescontarStockChofer(dto.IdSucursal, dto.IdUsuarioRepartidor, pres_id, devuelto_fisico)
            else:
                # El sobrante se queda en el camión para mañana; solo descargar si el chofer hizo devolución parcial explícita menor al saldo
                if devuelto_fisico > 0 and devuelto_fisico < devuelto_esperado:
                    self.inventario_repo.IncrementarStockSucursal(dto.IdSucursal, pres_id, devuelto_fisico)
                    self.inventario_repo.DescontarStockChofer(dto.IdSucursal, dto.IdUsuarioRepartidor, pres_id, devuelto_fisico)

        # 4. Total de ventas en Bs del chofer en la jornada
        sql_total_ventas = """
            SELECT COALESCE(SUM("TotalCancelado"), 0) as "Cobrado"
            FROM "NotaVenta"
            WHERE "IdChofer" = :id_chofer AND "FechaVenta" = :fecha;
        """
        cobrado_total = float(self.db.execute(text(sql_total_ventas), {"id_chofer": dto.IdUsuarioRepartidor, "fecha": hoy}).scalar() or 0.0)
        diferencia_efectivo = dto.MontoEfectivoEntregado - cobrado_total

        estado_conciliacion = "CONCILIADO" if (total_faltante_bs == 0.0 and abs(diferencia_efectivo) < 0.01) else "CON_DIFERENCIA"

        rendicion = self.repo.RegistrarRendicionRuta({
            "IdUsuarioRepartidor": dto.IdUsuarioRepartidor,
            "IdSucursal": dto.IdSucursal,
            "IdAsignacionRuta": dto.IdAsignacionRuta,
            "MontoTotalCobradoRuta": cobrado_total,
            "MontoEfectivoEntregado": dto.MontoEfectivoEntregado,
            "MontoTransferenciaReportada": dto.MontoTransferenciaReportada,
            "MontoQrReportado": dto.MontoQrReportado,
            "MontoFaltante": total_faltante_bs,
            "CantidadMerma": total_merma_cant,
            "ObservacionesCierre": dto.Observaciones,
            "EstadoConciliacion": estado_conciliacion,
            "SobrantePermaneceEnCamion": dto.SobrantePermaneceEnCamion,
            "ValorSobranteRevalorizado": dto.ValorSobranteRevalorizado or 0.0
        })

        self.db.commit()

        return CierreTurnoResponse(
            IdRendicionRuta=rendicion["IdRendicionRuta"],
            IdUsuarioRepartidor=dto.IdUsuarioRepartidor,
            FechaRendicion=datetime.now(),
            TotalVentasBs=cobrado_total,
            MontoEfectivoEntregado=dto.MontoEfectivoEntregado,
            DiferenciaEfectivo=diferencia_efectivo,
            CantidadTotalMerma=total_merma_cant,
            MontoTotalFaltante=total_faltante_bs,
            EstadoConciliacion=estado_conciliacion,
            ComparativaStock=comparativas,
            ObservacionesCierre=dto.Observaciones
        )

    # =========================================================================
    # CUENTAS POR COBRAR Y COBRANZAS QR (Subagente B - Módulo 4)
    # =========================================================================
    def _aplicar_abono_a_plan_pagos(self, id_cxc: int, monto_abono: float, id_abono: int | None = None) -> None:
        restante = round(float(monto_abono or 0.0), 2)
        if restante <= 0:
            return
        cuotas = self.db.execute(text("""
            SELECT "IdPlanPago", "MontoSugerido", COALESCE("MontoPagado", 0) as "MontoPagado"
            FROM public."PlanPago"
            WHERE "IdCuentaCobrar" = :id_cxc
              AND COALESCE("Pagada", false) = false
            ORDER BY "NumeroCuota" ASC;
        """), {"id_cxc": id_cxc}).mappings().fetchall()

        for cuota in cuotas:
            if restante <= 0.005:
                break
            sugerido = float(cuota["MontoSugerido"] or 0.0)
            pagado_prev = float(cuota["MontoPagado"] or 0.0)
            falta = max(round(sugerido - pagado_prev, 2), 0.0)
            if falta <= 0:
                self.db.execute(text("""
                    UPDATE public."PlanPago"
                    SET "Pagada" = true, "FechaPago" = COALESCE("FechaPago", NOW())
                    WHERE "IdPlanPago" = :id_pp;
                """), {"id_pp": cuota["IdPlanPago"]})
                continue

            aplicar = min(restante, falta)
            nuevo_pagado = round(pagado_prev + aplicar, 2)
            queda_pagada = nuevo_pagado >= (sugerido - 0.01)
            self.db.execute(text("""
                UPDATE public."PlanPago"
                SET "MontoPagado" = :nuevo_pagado,
                    "Pagada" = :pagada,
                    "FechaPago" = NOW(),
                    "IdAbonoCuentaCobrar" = COALESCE(:id_ab, "IdAbonoCuentaCobrar")
                WHERE "IdPlanPago" = :id_pp;
            """), {
                "nuevo_pagado": nuevo_pagado,
                "pagada": queda_pagada,
                "id_ab": id_abono,
                "id_pp": cuota["IdPlanPago"],
            })
            restante = round(restante - aplicar, 2)

    def _sincronizar_bloqueo_mora_safe(self) -> None:
        try:
            dias = self.repo.ObtenerDiasBloqueoMora()
            self.db.execute(text("SELECT public.fn_sincronizar_bloqueo_mora(:dias);"), {"dias": dias})
        except Exception:
            pass

    def ListarCuentasCobrar(self, id_cliente: int | None = None, id_estado: int | None = None,
                            solo_con_saldo: bool = True, solo_vencidas: bool = False,
                            busqueda: str | None = None, limit: int | None = None,
                            offset: int | None = None, id_sucursal: int | None = None,
                            id_chofer: int | None = None, fecha_desde = None,
                            fecha_hasta = None) -> list[dict]:
        return self.repo.ListarCuentasCobrar(
            id_cliente=id_cliente,
            id_estado=id_estado,
            solo_con_saldo=solo_con_saldo,
            solo_vencidas=solo_vencidas,
            busqueda=busqueda,
            limit=limit,
            offset=offset,
            id_sucursal=id_sucursal,
            id_chofer=id_chofer,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
        )

    def ObtenerCuentaCobrarDetalle(self, id_cxc: int) -> dict:
        cxc = self.repo.ObtenerCuentaCobrarPorId(id_cxc)
        if not cxc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
        abonos = self.repo.ListarAbonosPorCuenta(id_cxc)
        for ab in abonos:
            ab["metodo_pago_normalizado"] = TesoreriaService.normalizar_metodo_pago(
                ab.get("MetodoPago") or ab.get("NombreMetodoPago")
            )
            cid = ab.get("IdComprobanteArchivo")
            if cid:
                ab["comprobante_url"] = f"/api/cxc/comprobantes/{cid}/imagen"
        cxc["Abonos"] = abonos
        cxc["PlanPagos"] = self.ObtenerPlanPagos(id_cxc)
        return cxc

    def ObtenerPlanPagos(self, id_cxc: int) -> list[dict]:
        filas = self.repo.ListarPlanPagos(id_cxc)
        res = []
        for f in filas:
            item = dict(f)
            for k, v in list(item.items()):
                if hasattr(v, "isoformat"):
                    item[k] = v.isoformat()
            item["MontoSugerido"] = float(item.get("MontoSugerido") or 0.0)
            item["MontoPagado"] = float(item.get("MontoPagado") or 0.0)
            item["SaldoCuota"] = round(max(item["MontoSugerido"] - item["MontoPagado"], 0.0), 2)
            item["Pagada"] = bool(item.get("Pagada"))
            res.append(item)
        return res

    def GenerarPlanPagos(
        self,
        id_cxc: int,
        cuotas: int = 1,
        plazo_dias: int = 15,
        fecha_base: date | None = None,
        saldo: float | None = None,
    ) -> dict:
        cxc = self.repo.ObtenerCuentaCobrarPorId(id_cxc)
        if not cxc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")

        saldo_calc = round(float(saldo if saldo is not None else cxc.get("SaldoPendiente") or 0.0), 2)
        if saldo_calc <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La cuenta por cobrar no tiene saldo pendiente para generar un plan de pagos."
            )

        cuotas_int = max(int(cuotas or 1), 1)
        plazo_int = max(int(plazo_dias or 15), 1)
        f_base = fecha_base or date.today()

        generadas = self.db.execute(
            text("SELECT public.fn_generar_plan_pagos(:id_cxc, :saldo, :cuotas, :plazo, :fecha_base);"),
            {
                "id_cxc": id_cxc,
                "saldo": saldo_calc,
                "cuotas": cuotas_int,
                "plazo": plazo_int,
                "fecha_base": f_base,
            },
        ).scalar()
        self.db.commit()

        plan = self.ObtenerPlanPagos(id_cxc)
        return {
            "id_cuenta_cobrar": id_cxc,
            "cuotas_generadas": int(generadas or len(plan)),
            "saldo_planificado": saldo_calc,
            "plazo_dias": plazo_int,
            "plan_pagos": plan,
        }

    def CrearCuentaCobrarManual(self, dto: dict, id_usuario: int) -> dict:
        id_cliente = int(dto.get("id_cliente") or dto.get("IdCliente") or 0)
        if not id_cliente:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe especificar un cliente válido.")

        monto_total = round(float(dto.get("monto_total") or dto.get("MontoTotal") or 0.0), 2)
        if monto_total <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El monto total debe ser mayor a cero.")

        saldo_pend = round(float(dto.get("saldo_pendiente") if dto.get("saldo_pendiente") is not None else monto_total), 2)
        fecha_em = dto.get("fecha_emision") or dto.get("FechaEmision") or date.today()
        if isinstance(fecha_em, str):
            fecha_em = date.fromisoformat(fecha_em[:10])
        plazo_dias = int(dto.get("plazo_dias") or dto.get("dias_credito") or 15)
        fecha_venc = dto.get("fecha_vencimiento") or dto.get("FechaVencimiento") or (fecha_em + timedelta(days=plazo_dias))
        if isinstance(fecha_venc, str):
            fecha_venc = date.fromisoformat(fecha_venc[:10])

        id_suc = int(dto.get("IdSucursal") or dto.get("id_sucursal") or 1)
        cxc = self.repo.CrearCuentaCobrar({
            "IdCliente": id_cliente,
            "IdPedido": dto.get("id_pedido") or dto.get("IdPedido"),
            "IdNotaVenta": dto.get("id_nota_venta") or dto.get("IdNotaVenta"),
            "NumeroNotaVenta": dto.get("numero_nota_venta") or dto.get("NumeroNotaVenta") or f"CXC-{int(datetime.now().timestamp())}",
            "NumeroNotaEntrega": dto.get("numero_nota_entrega") or dto.get("NumeroNotaEntrega"),
            "FechaDespacho": fecha_em,
            "DiasMora": 0,
            "IdEstadoCuentaCobrar": 1 if saldo_pend > 0 else 3,
            "MontoTotal": monto_total,
            "SaldoPendiente": saldo_pend,
            "FechaEmision": fecha_em,
            "FechaVencimiento": fecha_venc,
            "IdUsuarioRegistro": id_usuario,
            "Observacion": dto.get("observacion") or dto.get("Observacion"),
        })
        id_cxc = cxc["IdCuentaCobrar"]
        self.db.execute(
            text('UPDATE public."CuentaCobrar" SET "IdSucursal" = :sid WHERE "IdCuentaCobrar" = :cid;'),
            {"sid": id_suc, "cid": id_cxc},
        )
        cuotas = int(dto.get("cuotas") or dto.get("numero_cuotas") or 0)
        if cuotas > 0 and saldo_pend > 0:
            self.db.execute(
                text("SELECT public.fn_generar_plan_pagos(:id_cxc, :saldo, :cuotas, :plazo, :fecha_base);"),
                {"id_cxc": id_cxc, "saldo": saldo_pend, "cuotas": cuotas, "plazo": plazo_dias, "fecha_base": fecha_em},
            )
        self.db.commit()
        return self.ObtenerCuentaCobrarDetalle(id_cxc)

    def RegistrarAbonoChofer(self, dto: AbonoCuentaCobrarCrear, id_usuario: int | None = None) -> dict:
        cxc = self.repo.ObtenerCuentaCobrarPorId(dto.IdCuentaCobrar)
        if not cxc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")

        if float(cxc["SaldoPendiente"]) <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Esta cuenta ya se encuentra totalmente liquidada.")

        metodo_norm = TesoreriaService.normalizar_metodo_pago(dto.MetodoPago)
        # Validación estricta de comprobante para pagos QR / Transferencia
        if metodo_norm == "QR / Transferencia" and not dto.IdComprobanteArchivo:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="El comprobante digital es obligatorio para pagos mediante QR / Transferencia."
            )

        payload_abono = dto.model_dump()
        payload_abono["MetodoPago"] = metodo_norm
        # Todo abono registrado por chofer nace en PENDIENTE_APROBACION y NO descuenta el saldo aún
        abono = self.repo.RegistrarAbonoChofer(payload_abono, id_usuario)

        # Notificar a Contabilidad
        self.notif_service.CrearNotificacion(
            id_usuario_destino=1,
            titulo="Nuevo cobro pendiente de verificación",
            mensaje=f"Se registró un abono de Bs. {dto.MontoAbonado:.2f} ({metodo_norm}) para {cxc.get('RazonSocialCliente')} pendiente de validación.",
            tipo="ALERTA"
        )

        self.db.commit()
        return abono

    def RegistrarAbonoDirecto(
        self,
        dto: AbonoCuentaCobrarCrear | dict,
        id_usuario: int,
        usuario_nombre: str | None = None,
    ) -> dict:
        """
        Registra un abono directo (ya APROBADO) por Contador o Gerente:
        descuenta SaldoPendiente, aplica cuotas en PlanPago, registra el ingreso en MovimientoCaja
        con trazabilidad completa y genera registro de auditoría.
        """
        raw = dto.model_dump() if hasattr(dto, "model_dump") else dict(dto)
        id_cxc = int(raw.get("IdCuentaCobrar") or raw.get("id_cuenta_cobrar") or 0)
        if not id_cxc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe especificar la cuenta por cobrar.")

        cxc = self.repo.ObtenerCuentaCobrarPorId(id_cxc)
        if not cxc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")

        saldo_actual = float(cxc.get("SaldoPendiente") or 0.0)
        if saldo_actual <= 0.01:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Esta cuenta ya se encuentra totalmente liquidada.")

        monto = round(float(raw.get("MontoAbonado") or raw.get("monto_abono") or raw.get("monto") or 0.0), 2)
        if monto <= 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El monto del abono debe ser mayor a cero.")
        if monto > saldo_actual + 0.05:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El monto del abono (Bs. {monto:.2f}) excede el saldo pendiente de la cuenta (Bs. {saldo_actual:.2f})."
            )

        metodo_norm = TesoreriaService.normalizar_metodo_pago(
            raw.get("MetodoPago") or raw.get("metodo_pago") or ("QR / Transferencia" if raw.get("IdCuentaBancaria") or raw.get("id_cuenta_bancaria") else "Efectivo")
        )
        id_cuenta_bancaria = raw.get("IdCuentaBancaria") or raw.get("id_cuenta_bancaria")
        id_comprobante = raw.get("IdComprobanteArchivo") or raw.get("id_comprobante_archivo")
        num_ref = raw.get("NumeroReferencia") or raw.get("numero_referencia") or raw.get("numero_deposito")
        depositante = raw.get("Depositante") or raw.get("depositante") or cxc.get("RazonSocialCliente")
        observacion = raw.get("Observacion") or raw.get("observaciones") or raw.get("observacion") or "Abono directo registrado por Contabilidad"
        fecha_abono = raw.get("FechaAbono") or raw.get("fecha_abono") or datetime.now()
        id_metodo_pago = raw.get("IdMetodoPago") or (2 if metodo_norm == "QR / Transferencia" else 1)

        # 1. Insertar el abono ya aprobado
        sql_ins = text("""
            INSERT INTO public."AbonoCuentaCobrar" (
                "IdCuentaCobrar", "IdNotaVenta", "IdCuentaBancaria", "IdMetodoPago",
                "MetodoPago", "MontoAbonado", "FechaAbono", "BancoSigla",
                "Depositante", "Moneda", "MontoDolares", "TipoCambio",
                "NumeroReferencia", "IdComprobanteArchivo", "Observacion",
                "IdUsuario", "EstadoAprobacion", "AprobadoPor", "FechaAprobacion"
            ) VALUES (
                :id_cxc, :id_nv, :id_banco, :id_mp,
                :metodo_pago, :monto, :fecha_abono, :banco_sigla,
                :depositante, :moneda, :monto_usd, :tc,
                :num_ref, :id_comp, :obs,
                :id_usuario, 'APROBADO', :id_usuario, NOW()
            )
            RETURNING *;
        """)
        abono_row = self.db.execute(sql_ins, {
            "id_cxc": id_cxc,
            "id_nv": cxc.get("IdNotaVenta"),
            "id_banco": id_cuenta_bancaria,
            "id_mp": id_metodo_pago,
            "metodo_pago": metodo_norm,
            "monto": monto,
            "fecha_abono": fecha_abono,
            "banco_sigla": raw.get("BancoSigla") or raw.get("banco_sigla"),
            "depositante": depositante,
            "moneda": raw.get("Moneda") or "BOB",
            "monto_usd": float(raw.get("MontoDolares") or raw.get("monto_dolares") or 0.0),
            "tc": float(raw.get("TipoCambio") or raw.get("tipo_cambio") or 1.0),
            "num_ref": num_ref,
            "id_comp": id_comprobante,
            "obs": observacion,
            "id_usuario": id_usuario,
        }).mappings().fetchone()
        abono = dict(abono_row)
        id_abono = abono["IdAbonoCuentaCobrar"]

        # 2. Actualizar saldos de CxC, NotaVenta y PlanPago
        cxc_act = self.repo.ActualizarSaldoCuentaCobrar(id_cxc, monto)
        if cxc.get("IdNotaVenta"):
            self.repo.ActualizarSaldoNotaVenta(cxc["IdNotaVenta"], monto)
        self._aplicar_abono_a_plan_pagos(id_cxc, monto, id_abono)

        # 3. Impacto automático en MovimientoCaja con trazabilidad completa
        mov = TesoreriaService.registrar_movimiento_trazable(
            self.db,
            tipo="Ingreso",
            monto=monto,
            id_sucursal=cxc.get("IdSucursal") or 1,
            id_usuario=id_usuario,
            descripcion=f"Abono directo CxC #{id_cxc} - {cxc.get('RazonSocialCliente') or 'Cliente'} ({cxc.get('NumeroNotaVenta') or 'S/N'})",
            metodo_pago=metodo_norm,
            origen_modulo="CXC_ABONO",
            origen_id=id_abono,
            id_cliente=cxc.get("IdCliente"),
            aprobado_por_id=id_usuario,
            aprobado_por_nombre=usuario_nombre,
            id_comprobante_archivo=int(id_comprobante) if id_comprobante else None,
            id_cuenta_bancaria=int(id_cuenta_bancaria) if id_cuenta_bancaria else None,
            numero_referencia=num_ref,
            solicitante=depositante,
            nota_codigo=cxc.get("NumeroNotaVenta"),
            detalle_json={
                "id_cuenta_cobrar": id_cxc,
                "id_abono": id_abono,
                "numero_nota_venta": cxc.get("NumeroNotaVenta"),
                "cliente": cxc.get("RazonSocialCliente"),
                "metodo_pago": metodo_norm,
                "tipo_registro": "ABONO_DIRECTO",
                "saldo_anterior": saldo_actual,
                "saldo_nuevo": float((cxc_act or {}).get("SaldoPendiente") or 0.0),
            },
            commit=False,
        )
        if mov and mov.get("IdMovimientoCaja"):
            self.db.execute(
                text('UPDATE public."AbonoCuentaCobrar" SET "IdMovimientoCaja" = :id_m WHERE "IdAbonoCuentaCobrar" = :id_a;'),
                {"id_m": mov["IdMovimientoCaja"], "id_a": id_abono},
            )
            abono["IdMovimientoCaja"] = mov["IdMovimientoCaja"]

        # 4. Si se depositó en cuenta bancaria, incrementar saldo bancario
        if id_cuenta_bancaria:
            self.tesoreria_repo.ActualizarSaldoCuentaBancaria(int(id_cuenta_bancaria), monto)

        # 5. Sincronizar bloqueo por mora y registrar auditoría
        self._sincronizar_bloqueo_mora_safe()
        self.audit_service.RegistrarAccion(
            id_usuario=id_usuario,
            accion="ABONO_CXC_DIRECTO",
            tabla="AbonoCuentaCobrar",
            id_registro=str(id_abono),
            detalles={
                "id_cuenta_cobrar": id_cxc,
                "id_cliente": cxc.get("IdCliente"),
                "monto": monto,
                "metodo_pago": metodo_norm,
                "id_movimiento_caja": abono.get("IdMovimientoCaja"),
            },
        )
        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RegistrarAsientoAbonoCxC(id_abono, id_usuario or 1)
        self.db.commit()
        abono["metodo_pago_normalizado"] = metodo_norm
        abono["SaldoPendienteActual"] = float((cxc_act or {}).get("SaldoPendiente") or 0.0)
        return abono

    # Alias backward-compatible para POST /cxc/abonos
    RegistrarAbono = RegistrarAbonoDirecto

    def ListarAbonosPendientes(
        self,
        id_sucursal: int | None = None,
        id_cliente: int | None = None,
        id_chofer: int | None = None,
        metodo_pago: str | None = None,
    ) -> list[dict]:
        return self.repo.ListarAbonosPendientes(
            id_sucursal=id_sucursal,
            id_cliente=id_cliente,
            id_chofer=id_chofer,
            metodo_pago=metodo_pago,
        )

    def ResolverAbonoKevin(
        self,
        id_abono: int,
        aprobado: bool,
        id_kevin: int,
        observacion: str = "",
        aprobador_nombre: str | None = None,
    ) -> dict:
        sql = 'SELECT * FROM "AbonoCuentaCobrar" WHERE "IdAbonoCuentaCobrar" = :id FOR UPDATE;'
        abono = self.db.execute(text(sql), {"id": id_abono}).mappings().fetchone()
        if not abono:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Abono no encontrado")

        if abono["EstadoAprobacion"] != "PENDIENTE_APROBACION":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"El abono ya fue procesado: {abono['EstadoAprobacion']}")

        cxc = self.repo.ObtenerCuentaCobrarPorId(abono["IdCuentaCobrar"]) or {}
        res = self.repo.ResolverAbono(id_abono, aprobado, id_kevin, observacion)
        id_mov_caja = None

        # Si se aprueba el abono, descontar saldo, aplicar plan de pagos e impactar MovimientoCaja
        if aprobado:
            monto = float(abono["MontoAbonado"])
            self.repo.ActualizarSaldoCuentaCobrar(abono["IdCuentaCobrar"], monto)
            if abono.get("IdNotaVenta"):
                self.repo.ActualizarSaldoNotaVenta(abono["IdNotaVenta"], monto)
            self._aplicar_abono_a_plan_pagos(abono["IdCuentaCobrar"], monto, id_abono)

            metodo_norm = TesoreriaService.normalizar_metodo_pago(abono.get("MetodoPago") or "QR / Transferencia")
            mov = TesoreriaService.registrar_movimiento_trazable(
                self.db,
                tipo="Ingreso",
                monto=monto,
                id_sucursal=cxc.get("IdSucursal") or 1,
                id_usuario=id_kevin,
                descripcion=f"Abono CxC #{abono['IdCuentaCobrar']} aprobado - {cxc.get('RazonSocialCliente') or 'Cliente'} ({cxc.get('NumeroNotaVenta') or 'S/N'})",
                metodo_pago=metodo_norm,
                origen_modulo="CXC_ABONO",
                origen_id=id_abono,
                id_cliente=cxc.get("IdCliente"),
                id_chofer=abono.get("IdUsuario"),
                aprobado_por_id=id_kevin,
                aprobado_por_nombre=aprobador_nombre,
                id_comprobante_archivo=abono.get("IdComprobanteArchivo"),
                id_cuenta_bancaria=abono.get("IdCuentaBancaria"),
                numero_referencia=abono.get("NumeroReferencia"),
                solicitante=cxc.get("RazonSocialCliente"),
                nota_codigo=cxc.get("NumeroNotaVenta"),
                detalle_json={
                    "id_cuenta_cobrar": abono["IdCuentaCobrar"],
                    "id_abono": id_abono,
                    "numero_nota_venta": cxc.get("NumeroNotaVenta"),
                    "cliente": cxc.get("RazonSocialCliente"),
                    "metodo_pago": metodo_norm,
                    "observacion": observacion,
                },
                commit=False,
            )
            if mov and mov.get("IdMovimientoCaja"):
                id_mov_caja = mov["IdMovimientoCaja"]
                self.db.execute(
                    text('UPDATE public."AbonoCuentaCobrar" SET "IdMovimientoCaja" = :id_m WHERE "IdAbonoCuentaCobrar" = :id_a;'),
                    {"id_m": id_mov_caja, "id_a": id_abono},
                )
                if isinstance(res, dict):
                    res["IdMovimientoCaja"] = id_mov_caja

            self._sincronizar_bloqueo_mora_safe()

        # Auditoría formal
        self.audit_service.RegistrarAccion(
            id_usuario=id_kevin,
            accion="RESOLVER_ABONO_CXC",
            tabla="AbonoCuentaCobrar",
            id_registro=str(id_abono),
            detalles={
                "aprobado": aprobado,
                "id_cuenta_cobrar": abono["IdCuentaCobrar"],
                "monto": float(abono["MontoAbonado"]),
                "id_movimiento_caja": id_mov_caja,
                "observacion": observacion,
            },
        )

        # Notificar al chofer que registró el cobro
        if abono.get("IdUsuario"):
            estado_txt = "aprobado" if aprobado else "rechazado"
            motivo_extra = f" Motivo: {observacion}." if (not aprobado and observacion) else ""
            self.notif_service.CrearNotificacion(
                id_usuario_destino=abono["IdUsuario"],
                titulo=f"Cobro {estado_txt.capitalize()}",
                mensaje=f"Su registro de cobro por Bs. {float(abono['MontoAbonado']):.2f} fue {estado_txt} por Contabilidad.{motivo_extra}",
                tipo="OPERACION_REVISADA",
                codigo_referencia=id_abono
            )

        if aprobado:
            from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
            ContabilidadGeneralService(self.db).RegistrarAsientoAbonoCxC(id_abono, id_kevin)

        self.db.commit()
        return res

    def ProcesarAbonosMasivos(
        self,
        dto: PlanillaAbonosMasivosRequest,
        id_kevin: int,
        aprobador_nombre: str | None = None,
    ) -> dict:
        procesados = 0
        total_monto = 0.0
        errores = []

        for f in dto.Abonos:
            try:
                id_cxc = f.IdCuentaCobrar
                if not id_cxc and f.NumeroNotaVenta:
                    cxc_id_row = self.db.execute(
                        text('SELECT "IdCuentaCobrar" FROM "CuentaCobrar" WHERE "NumeroNotaVenta" = :n LIMIT 1;'),
                        {"n": f.NumeroNotaVenta}
                    ).scalar()
                    id_cxc = cxc_id_row

                if not id_cxc:
                    errores.append(f"Nota/Cuenta no identificada: {f.NumeroNotaVenta}")
                    continue

                cxc_info = self.repo.ObtenerCuentaCobrarPorId(id_cxc) or {}
                abono_dict = {
                    "IdCuentaCobrar": id_cxc,
                    "MontoAbonado": f.MontoAbonado,
                    "MetodoPago": "QR / Transferencia",
                    "BancoSigla": f.BancoSigla,
                    "NumeroReferencia": f.NumeroReferencia,
                    "Depositante": f.Depositante
                }
                ab = self.repo.RegistrarAbonoChofer(abono_dict, id_kevin)
                id_ab = ab["IdAbonoCuentaCobrar"]
                self.repo.ResolverAbono(id_ab, True, id_kevin, "Aprobación masiva por planilla")
                self.repo.ActualizarSaldoCuentaCobrar(id_cxc, f.MontoAbonado)
                self._aplicar_abono_a_plan_pagos(id_cxc, f.MontoAbonado, id_ab)

                mov = TesoreriaService.registrar_movimiento_trazable(
                    self.db,
                    tipo="Ingreso",
                    monto=float(f.MontoAbonado),
                    id_sucursal=cxc_info.get("IdSucursal") or 1,
                    id_usuario=id_kevin,
                    descripcion=f"Abono masivo CxC #{id_cxc} - {cxc_info.get('RazonSocialCliente') or f.Depositante or 'Cliente'}",
                    metodo_pago="QR / Transferencia",
                    origen_modulo="CXC_ABONO",
                    origen_id=id_ab,
                    id_cliente=cxc_info.get("IdCliente"),
                    aprobado_por_id=id_kevin,
                    aprobado_por_nombre=aprobador_nombre,
                    numero_referencia=f.NumeroReferencia,
                    solicitante=f.Depositante or cxc_info.get("RazonSocialCliente"),
                    nota_codigo=cxc_info.get("NumeroNotaVenta") or f.NumeroNotaVenta,
                    detalle_json={
                        "id_cuenta_cobrar": id_cxc,
                        "id_abono": id_ab,
                        "origen": "PLANILLA_MASIVA",
                        "banco_sigla": f.BancoSigla,
                    },
                    commit=False,
                )
                if mov and mov.get("IdMovimientoCaja"):
                    self.db.execute(
                        text('UPDATE public."AbonoCuentaCobrar" SET "IdMovimientoCaja" = :id_m WHERE "IdAbonoCuentaCobrar" = :id_a;'),
                        {"id_m": mov["IdMovimientoCaja"], "id_a": id_ab},
                    )

                self.audit_service.RegistrarAccion(
                    id_usuario=id_kevin,
                    accion="ABONO_CXC_MASIVO",
                    tabla="AbonoCuentaCobrar",
                    id_registro=str(id_ab),
                    detalles={
                        "id_cuenta_cobrar": id_cxc,
                        "monto": float(f.MontoAbonado),
                        "referencia": f.NumeroReferencia,
                    },
                )
                procesados += 1
                total_monto += float(f.MontoAbonado)
            except Exception as e:
                errores.append(f"Error procesando abono {f.NumeroNotaVenta}: {str(e)}")

        self._sincronizar_bloqueo_mora_safe()
        self.db.commit()
        return {
            "procesados": procesados,
            "total_monto_bs": round(total_monto, 2),
            "errores": errores
        }

    def ObtenerResumenCartera(self, id_sucursal: int | None = None) -> list[dict]:
        return self.repo.ObtenerResumenCartera(id_sucursal)

    def VerificarEstadoCredito(self, id_cliente: int, nuevo_monto: float = 0.0) -> dict:
        return self.repo.VerificarEstadoCreditoCliente(id_cliente, nuevo_monto)
