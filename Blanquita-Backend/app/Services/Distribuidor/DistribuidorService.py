from typing import Optional, List, Dict, Any
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status

from app.Repository.Distribuidor.DistribuidorRepository import DistribuidorRepository
from app.Services.Planta.PlantaDataReader import PlantaDataReader
from app.Services.Common.NotificationService import NotificationService
from app.Services.Usuario.AuditService import AuditService
from app.Models.Distribuidor.DistribuidorModel import (
    AjustePedidoKevinRequest, SubirBoletaPagoRequest
)


class DistribuidorService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = DistribuidorRepository(db)
        self.planta_reader = PlantaDataReader(db)
        self.notif_service = NotificationService(db)
        self.audit_service = AuditService(db)

    def ListarDistribuidores(self, activo: Optional[bool] = None) -> List[Dict]:
        return self.repo.ListarDistribuidores(activo)

    def ObtenerDistribuidorPorId(self, distribuidor_id: int) -> Dict:
        dist = self.repo.ObtenerDistribuidorPorId(distribuidor_id)
        if not dist:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribuidor no encontrado")
        return dist

    def ConsultarStockDisponibleMayorista(self) -> List[Dict]:
        """Consulta el stock físico real en planta disponible para pedidos de distribuidores."""
        return self.planta_reader.get_catalogo_productos()

    def CrearPedidoDistribuidor(self, dto: Any, id_usuario: int) -> Dict:
        dist = self.repo.ObtenerDistribuidorPorId(dto.distribuidor_id)
        if not dist:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribuidor no encontrado")

        if not dto.detalles:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El pedido debe incluir al menos un producto")

        tipo_pago = str(getattr(dto, "tipo_pago", None) or "CONTADO").strip().upper()
        if tipo_pago not in ("CONTADO", "CUOTAS"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tipo de pago inválido. Use CONTADO o CUOTAS.",
            )
        numero_cuotas = int(getattr(dto, "numero_cuotas", None) or 1)
        if tipo_pago == "CONTADO":
            numero_cuotas = 1
        elif numero_cuotas < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El número de cuotas debe ser mayor o igual a 1.",
            )

        # 1. Validación estricta de existencias reales en planta Sucre (id_planta=1)
        detalles_procesados = []
        monto_total = Decimal("0.00")

        presentacion_ids = list({d.presentacion_id for d in dto.detalles})
        precios_rows = self.db.execute(
            text("""
                SELECT DISTINCT ON ("IdPresentacion")
                    "IdPresentacion",
                    COALESCE(precio_salida, precio_venta, "PrecioUnitario") AS precio_vigente
                FROM public."PrecioProducto"
                WHERE "IdPresentacion" = ANY(:pids)
                  AND ("IdSucursal" = 1 OR "IdSucursal" IS NULL)
                  AND "Activo" = TRUE
                ORDER BY "IdPresentacion", ("IdSucursal" = 1) DESC, "VigenteDesde" DESC, "IdPrecioProducto" DESC;
            """),
            {"pids": presentacion_ids},
        ).fetchall()
        mapa_precios = {int(r[0]): Decimal(str(r[1])) for r in precios_rows if r[1] is not None}

        for d in dto.detalles:
            stock_disponible = self.planta_reader.get_stock_disponible(1, d.presentacion_id)
            if d.cantidad_solicitada > stock_disponible:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Stock insuficiente en planta para presentación #{d.presentacion_id}: solicitados {d.cantidad_solicitada}, disponibles {stock_disponible}."
                )

            precio_u = mapa_precios.get(d.presentacion_id, Decimal("22.50"))
            subtotal = (Decimal(str(d.cantidad_solicitada)) * precio_u).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            monto_total += subtotal

            detalles_procesados.append({
                "presentacion_id": d.presentacion_id,
                "cantidad": d.cantidad_solicitada,
                "precio_u": float(precio_u),
                "subtotal": float(subtotal)
            })

        # 2. Generar código único de pedido (ej: PED-DIST-1734000000)
        codigo_pedido = f"PED-DIST-{int(datetime.now().timestamp())}"
        pedido = self.repo.CrearPedido(
            codigo_pedido=codigo_pedido,
            distribuidor_id=dto.distribuidor_id,
            monto_total=float(monto_total),
            obs_distribuidor=dto.observacion_distribuidor,
            tipo_pago=tipo_pago,
            numero_cuotas=numero_cuotas,
        )
        pedido_id = pedido["id"]

        for dp in detalles_procesados:
            self.repo.CrearDetallePedido(
                pedido_id=pedido_id,
                presentacion_id=dp["presentacion_id"],
                cantidad=dp["cantidad"],
                precio_u=dp["precio_u"],
                subtotal=dp["subtotal"]
            )

        # 3. Notificar a Contabilidad/Supervisión
        self.notif_service.CrearNotificacion(
            id_usuario_destino=1,
            titulo="Nuevo Pedido de Distribuidor",
            mensaje=f"{dist['nombre_comercial']} ({dist['ciudad']}) envió el pedido {codigo_pedido} ({tipo_pago}) por Bs. {float(monto_total):.2f}.",
            tipo="INFO"
        )

        nombre_usr = self.repo.ObtenerNombreUsuarioPorId(id_usuario)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usr,
            rol="Distribuidor/Logística",
            modulo_tabla="pedidos_distribuidores",
            accion="CREAR_PEDIDO_DISTRIBUIDOR",
            id_registro=str(pedido_id),
            detalle=f"Pedido {codigo_pedido} creado para {dist['nombre_comercial']} ({tipo_pago}, {numero_cuotas} cuotas) por Bs. {float(monto_total):.2f}",
            datos_nuevos={
                "codigo_pedido": codigo_pedido,
                "distribuidor_id": dto.distribuidor_id,
                "monto_total": float(monto_total),
                "tipo_pago": tipo_pago,
                "numero_cuotas": numero_cuotas,
            },
        )

        self.db.commit()
        return self.ObtenerPedidoDetalle(pedido_id)

    def ObtenerPedidoDetalle(self, pedido_id: int) -> Dict:
        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        pedido["detalles"] = self.repo.ListarDetallesPedido(pedido_id)
        pedido["pagos"] = self.repo.ListarPagosPedido(pedido_id)
        return pedido

    def ListarPedidos(
        self,
        distribuidor_id: Optional[int] = None,
        estado: Optional[str] = None,
        tipo_pago: Optional[str] = None,
        fecha_desde: Optional[date] = None,
        fecha_hasta: Optional[date] = None,
        busqueda: Optional[str] = None,
    ) -> List[Dict]:
        pedidos = self.repo.ListarPedidos(
            distribuidor_id=distribuidor_id,
            estado=estado,
            tipo_pago=tipo_pago,
            fecha_desde=fecha_desde,
            fecha_hasta=fecha_hasta,
            busqueda=busqueda,
        )
        if not pedidos:
            return []

        # Consulta batch única: elimina por completo el problema N+1
        pedido_ids = [p["id"] for p in pedidos]
        detalles_map = self.repo.ListarDetallesPedidosBatch(pedido_ids)
        pagos_map = self.repo.ListarPagosPedidosBatch(pedido_ids)

        for p in pedidos:
            pid = p["id"]
            p["detalles"] = detalles_map.get(pid, [])
            p["pagos"] = pagos_map.get(pid, [])
        return pedidos

    def ListarPagosPedido(self, pedido_id: int) -> List[Dict]:
        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")
        return self.repo.ListarPagosPedido(pedido_id)

    def RegistrarPagoPedido(self, pedido_id: int, dto: Any, id_usuario: int) -> Dict:
        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")

        monto = Decimal(str(dto.monto)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if monto <= Decimal("0.00"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El monto del pago debe ser mayor a 0.",
            )

        monto_total = Decimal(str(pedido.get("monto_total") or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        monto_pagado_ant = Decimal(str(pedido.get("monto_pagado") or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        saldo_ant = Decimal(str(pedido.get("saldo_pendiente") if pedido.get("saldo_pendiente") is not None else max(monto_total - monto_pagado_ant, Decimal("0.00")))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        if saldo_ant <= Decimal("0.00"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este pedido ya se encuentra totalmente pagado.",
            )
        if monto > saldo_ant + Decimal("0.01"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El monto ingresado (Bs. {float(monto):.2f}) excede el saldo pendiente (Bs. {float(saldo_ant):.2f}).",
            )

        nuevo_pagado = (monto_pagado_ant + monto).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        nuevo_saldo = max(monto_total - nuevo_pagado, Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        metodo_pago = (getattr(dto, "metodo_pago", None) or "QR / Transferencia").strip()
        numero_referencia = getattr(dto, "numero_referencia", None)
        id_comprobante = getattr(dto, "id_comprobante_archivo", None)
        observacion = getattr(dto, "observacion", None)

        nombre_usuario = self.repo.ObtenerNombreUsuarioPorId(id_usuario)
        es_cuota = str(pedido.get("tipo_pago") or "CONTADO").upper() == "CUOTAS"
        descripcion_caja = (
            f"Pago {'cuota ' if es_cuota else ''}distribuidor {pedido['codigo_pedido']} - "
            f"{pedido.get('nombre_distribuidor') or 'Distribuidor'} ({pedido.get('ciudad') or 'Bolivia'})"
        )
        if observacion:
            descripcion_caja = f"{descripcion_caja} | {observacion}"

        # 1. Registrar pago en pagos_distribuidores (primero sin id_movimiento_caja o después de crear movimiento)
        id_mov_caja = self.repo.InsertarMovimientoCajaDistribuidor(
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            monto=float(monto),
            metodo_pago=metodo_pago,
            descripcion=descripcion_caja,
            origen_id=pedido_id,
            numero_referencia=numero_referencia,
            id_comprobante_archivo=id_comprobante,
            nota_codigo=pedido.get("codigo_pedido"),
            solicitante=pedido.get("nombre_distribuidor"),
            es_cuota=es_cuota,
            detalle_json={
                "pedido_id": pedido_id,
                "codigo_pedido": pedido.get("codigo_pedido"),
                "distribuidor_id": pedido.get("distribuidor_id"),
                "nombre_distribuidor": pedido.get("nombre_distribuidor"),
                "ciudad": pedido.get("ciudad"),
                "tipo_pago": pedido.get("tipo_pago") or "CONTADO",
                "numero_cuotas": pedido.get("numero_cuotas") or 1,
                "monto_pago": float(monto),
                "saldo_anterior": float(saldo_ant),
                "saldo_nuevo": float(nuevo_saldo),
                "observacion": observacion,
            },
        )

        pago = self.repo.RegistrarPagoPedido(
            pedido_id=pedido_id,
            monto=float(monto),
            metodo_pago=metodo_pago,
            numero_referencia=numero_referencia,
            id_comprobante_archivo=id_comprobante,
            id_movimiento_caja=id_mov_caja,
            registrado_por_id=id_usuario,
            registrado_por_nombre=nombre_usuario,
            observacion=observacion,
        )

        self.repo.ActualizarSaldosPagoPedido(
            pedido_id=pedido_id,
            nuevo_monto_pagado=float(nuevo_pagado),
            nuevo_saldo=float(nuevo_saldo),
        )

        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            rol="Contabilidad/Supervisor",
            modulo_tabla="pagos_distribuidores",
            accion="REGISTRAR_PAGO_DISTRIBUIDOR",
            id_registro=str(pago["id"]),
            detalle=(
                f"Pago de Bs. {float(monto):.2f} registrado en pedido {pedido['codigo_pedido']} "
                f"({metodo_pago}). MovimientoCaja #{id_mov_caja}. Saldo pendiente: Bs. {float(nuevo_saldo):.2f}"
            ),
            datos_anteriores={
                "monto_pagado": float(monto_pagado_ant),
                "saldo_pendiente": float(saldo_ant),
            },
            datos_nuevos={
                "pago_id": pago["id"],
                "monto": float(monto),
                "metodo_pago": metodo_pago,
                "id_movimiento_caja": id_mov_caja,
                "monto_pagado": float(nuevo_pagado),
                "saldo_pendiente": float(nuevo_saldo),
            },
        )

        self.db.commit()
        return {
            "pago": pago,
            "pedido": self.ObtenerPedidoDetalle(pedido_id),
            "id_movimiento_caja": id_mov_caja,
        }

    def AjustarPedidoKevin(self, pedido_id: int, dto: AjustePedidoKevinRequest, id_kevin: int) -> Dict:
        """Supervisión revisa existencias y ajusta cantidades pactadas con el distribuidor."""
        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")

        detalles_actuales = {d["id"]: d for d in self.repo.ListarDetallesPedido(pedido_id)}
        nuevo_total = Decimal("0.00")

        # Aplicar ajustes
        ajustes_dict = {a.detalle_id: Decimal(str(a.cantidad_aprobada)) for a in dto.detalles_ajuste}

        for det_id, det in detalles_actuales.items():
            cant_aprobada = ajustes_dict.get(det_id, Decimal(str(det["cantidad_aprobada"] or det["cantidad_solicitada"])))
            precio_u = Decimal(str(det["precio_unitario"]))
            subtotal = cant_aprobada * precio_u
            nuevo_total += subtotal

            self.repo.AjustarCantidadDetalle(det_id, float(cant_aprobada), float(subtotal))

        obs = dto.observacion_kevin or "Proforma revisada y ajustada por Supervisión"
        self.repo.ActualizarEstadoPedido(
            pedido_id=pedido_id,
            nuevo_estado="PROFORMA_AJUSTADA",
            nuevo_monto=float(nuevo_total),
            observacion_kevin=obs
        )

        # Notificar al distribuidor si tiene usuario asignado
        dist = self.repo.ObtenerDistribuidorPorId(pedido["distribuidor_id"])
        if dist and dist.get("id_usuario"):
            self.notif_service.CrearNotificacion(
                id_usuario_destino=dist["id_usuario"],
                titulo="Proforma Ajustada",
                mensaje=f"Tu pedido {pedido['codigo_pedido']} fue ajustado a Bs. {float(nuevo_total):.2f}. Ya puedes cargar tu comprobante de pago.",
                tipo="INFO"
            )

        nombre_usr = self.repo.ObtenerNombreUsuarioPorId(id_kevin)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_kevin,
            usuario_nombre=nombre_usr,
            rol="Supervisor/Contabilidad",
            modulo_tabla="pedidos_distribuidores",
            accion="AJUSTE_PEDIDO_DISTRIBUIDOR",
            id_registro=str(pedido_id),
            detalle=f"Proforma {pedido['codigo_pedido']} ajustada de Bs. {float(pedido['monto_total']):.2f} a Bs. {float(nuevo_total):.2f}",
            datos_anteriores={"monto_total": float(pedido["monto_total"]), "estado": pedido["estado"]},
            datos_nuevos={"monto_total": float(nuevo_total), "estado": "PROFORMA_AJUSTADA"},
        )

        self.db.commit()
        return self.ObtenerPedidoDetalle(pedido_id)

    def AdjuntarBoletaPagoDistribuidor(
        self,
        pedido_id: int,
        dto: SubirBoletaPagoRequest,
        id_usuario: int,
        id_rol: Optional[int] = None,
        es_admin: bool = False,
    ) -> Dict:
        """El distribuidor sube el comprobante de pago o transferencia bancaria."""
        from app.Constants.Roles import ROL_DISTRIBUIDOR

        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")

        if not es_admin and id_rol == ROL_DISTRIBUIDOR:
            dist = self.repo.ObtenerDistribuidorPorUsuarioId(id_usuario)
            if not dist or int(pedido.get("distribuidor_id") or 0) != int(dist.get("id") or -1):
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")

        self.repo.ActualizarEstadoPedido(
            pedido_id=pedido_id,
            nuevo_estado="COMPROBANTE_SUBIDO",
            id_comprobante=dto.id_comprobante_archivo
        )

        # Notificar a Contabilidad que la boleta está lista para validación bancaria
        self.notif_service.CrearNotificacion(
            id_usuario_destino=1,
            titulo="Comprobante de Pago Subido",
            mensaje=f"El distribuidor adjuntó el comprobante de pago para el pedido {pedido['codigo_pedido']}. Pendiente de confirmación.",
            tipo="ALERTA"
        )

        self.db.commit()
        return self.ObtenerPedidoDetalle(pedido_id)

    def AprobarDespachoKevin(self, pedido_id: int, id_kevin: int, observacion: Optional[str] = None) -> Dict:
        """Supervisión/Contabilidad valida el pago y autoriza el despacho mayorista."""
        pedido = self.repo.ObtenerPedidoPorId(pedido_id)
        if not pedido:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pedido no encontrado")

        self.repo.ActualizarEstadoPedido(
            pedido_id=pedido_id,
            nuevo_estado="APROBADO_DESPACHO",
            observacion_kevin=observacion or "Pago verificado. Despacho autorizado."
        )

        dist = self.repo.ObtenerDistribuidorPorId(pedido["distribuidor_id"])
        if dist and dist.get("id_usuario"):
            self.notif_service.CrearNotificacion(
                id_usuario_destino=dist["id_usuario"],
                titulo="Despacho Autorizado",
                mensaje=f"Tu pedido {pedido['codigo_pedido']} fue aprobado para despacho hacia {dist['ciudad']}.",
                tipo="INFO"
            )

        nombre_usr = self.repo.ObtenerNombreUsuarioPorId(id_kevin)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_kevin,
            usuario_nombre=nombre_usr,
            rol="Supervisor/Contabilidad",
            modulo_tabla="pedidos_distribuidores",
            accion="APROBACION_DESPACHO_DISTRIBUIDOR",
            id_registro=str(pedido_id),
            detalle=f"Despacho autorizado para {pedido['codigo_pedido']} ({dist.get('nombre_comercial') if dist else ''})",
            datos_anteriores={"estado": pedido["estado"]},
            datos_nuevos={
                "estado": "APROBADO_DESPACHO",
                "distribuidor": dist.get("nombre_comercial") if dist else None,
                "ciudad": dist.get("ciudad") if dist else None,
            },
        )

        self.db.commit()
        return self.ObtenerPedidoDetalle(pedido_id)
