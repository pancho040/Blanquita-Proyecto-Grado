from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status
from app.Repository.Contabilidad.CuentasPagarRepository import CuentasPagarRepository
from app.Repository.Contabilidad.TesoreriaRepository import TesoreriaRepository
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Services.Usuario.AuditService import AuditService
from app.Models.Contabilidad.CuentasPagarModel import (
    CuentaPagarCrear, PagoCuentaPagarCrear, DevolucionProveedorCrear
)

class CuentasPagarService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = CuentasPagarRepository(db)
        self.tesoreria_repo = TesoreriaRepository(db)
        self.audit_service = AuditService(db)

    # --- Proveedores ---
    def ListarProveedores(self) -> list[dict]:
        return self.repo.ListarProveedores()

    # --- Cuentas por Pagar ---
    def ListarCuentasPagar(
        self,
        id_proveedor: int | None = None,
        estado: str | None = None,
        fecha_inicio = None,
        fecha_fin = None,
        id_usuario: int | None = None,
        id_sucursal: int | None = None,
        busqueda: str | None = None,
    ) -> list[dict]:
        return self.repo.ListarCuentasPagar(
            id_proveedor=id_proveedor,
            estado=estado,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            id_usuario=id_usuario,
            id_sucursal=id_sucursal,
            busqueda=busqueda,
        )

    def ObtenerCuentaPagarDetalle(self, id_cxp: int) -> dict:
        cxp = self.repo.ObtenerCuentaPagarPorId(id_cxp)
        if not cxp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por pagar no encontrada")
        cxp["DetallesInsumos"] = self.repo.ListarDetallesInsumos(id_cxp)
        cxp["Pagos"] = self.repo.ListarPagosPorCuenta(id_cxp)
        return cxp

    def CrearCuentaPagar(self, dto: CuentaPagarCrear, id_usuario: int | None = None) -> dict:
        datos_cxp = dto.model_dump(exclude={"DetallesInsumos"})
        cxp = self.repo.CrearCuentaPagar(datos_cxp, id_usuario)
        id_cxp = cxp["IdCuentaPagar"]

        if dto.DetallesInsumos:
            self.repo.CrearDetalleInsumos(id_cxp, [d.model_dump() for d in dto.DetallesInsumos])

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RegistrarAsientoCompraCxP(id_cxp, id_usuario or 1)
        self.db.commit()

        return self.ObtenerCuentaPagarDetalle(id_cxp)

    def RegistrarPagoProveedor(
        self,
        dto: PagoCuentaPagarCrear,
        id_usuario: int | None = None,
        metodo_pago: str | None = None,
        tipo_pago: str | None = None,
        id_sucursal: int | None = None,
        usuario_nombre: str | None = None,
        id_comprobante_archivo: int | None = None,
    ) -> dict:
        cxp = self.repo.ObtenerCuentaPagarPorId(dto.IdCuentaPagar)
        if not cxp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por pagar no encontrada")

        saldo_pendiente = round(float(cxp.get("SaldoPendiente") or 0.0), 2)
        if saldo_pendiente <= 0.01 and not dto.EsCompensacion:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Esta cuenta ya se encuentra totalmente saldada.")

        datos_pago = dto.model_dump()
        # Si el tipo_pago es CONTADO / TOTAL, cancelar el saldo completo de una sola vez
        tipo_pago_up = str(tipo_pago or "").strip().upper()
        if tipo_pago_up in ("CONTADO", "TOTAL", "LIQUIDACION") and saldo_pendiente > 0:
            datos_pago["MontoPagado"] = saldo_pendiente
        else:
            monto_req = round(float(datos_pago.get("MontoPagado") or 0.0), 2)
            if not dto.EsCompensacion and monto_req > saldo_pendiente + 0.05:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"El monto a pagar (Bs. {monto_req:.2f}) excede el saldo pendiente de la factura (Bs. {saldo_pendiente:.2f})."
                )

        monto_pagado = round(float(datos_pago["MontoPagado"]), 2)
        metodo_norm = TesoreriaService.normalizar_metodo_pago(
            metodo_pago or ("QR / Transferencia" if dto.IdCuentaBancaria or dto.BancoSigla else "Efectivo")
        )
        modalidad_txt = "Contado (pago total)" if monto_pagado >= (saldo_pendiente - 0.01) else "Cuota parcial"

        pago = self.repo.RegistrarPagoProveedor(datos_pago, id_usuario, commit=False)
        id_pago = pago["IdPagoCuentaPagar"]

        # Si el pago salió de una cuenta bancaria y no es compensación interna, debitar del banco
        if dto.IdCuentaBancaria and not dto.EsCompensacion:
            self.tesoreria_repo.ActualizarSaldoCuentaBancaria(dto.IdCuentaBancaria, -monto_pagado)

        # Impacto automático en MovimientoCaja como Egreso trazable (salvo compensación interna)
        id_mov_caja = None
        if not dto.EsCompensacion and monto_pagado > 0:
            suc_ef = id_sucursal or cxp.get("IdSucursal") or 1
            mov = TesoreriaService.registrar_movimiento_trazable(
                self.db,
                tipo="Egreso",
                monto=monto_pagado,
                id_sucursal=suc_ef,
                id_usuario=id_usuario,
                descripcion=f"Pago CxP #{cxp['IdCuentaPagar']} ({modalidad_txt}) - {cxp.get('NombreProveedor') or 'Proveedor'} {cxp.get('NumeroFactura') or ''}".strip(),
                metodo_pago=metodo_norm,
                origen_modulo="CXP_PAGO",
                origen_id=id_pago,
                aprobado_por_id=id_usuario,
                aprobado_por_nombre=usuario_nombre,
                id_comprobante_archivo=id_comprobante_archivo,
                id_cuenta_bancaria=dto.IdCuentaBancaria,
                numero_referencia=dto.NumeroTransaccion,
                solicitante=cxp.get("NombreProveedor"),
                nota_codigo=cxp.get("NumeroFactura") or cxp.get("NumeroNota"),
                detalle_json={
                    "id_cuenta_pagar": cxp["IdCuentaPagar"],
                    "id_pago_cxp": id_pago,
                    "proveedor": cxp.get("NombreProveedor"),
                    "numero_factura": cxp.get("NumeroFactura"),
                    "concepto": cxp.get("ConceptoMaterial"),
                    "modalidad": modalidad_txt,
                    "metodo_pago": metodo_norm,
                    "monto_pagado": monto_pagado,
                    "saldo_anterior": saldo_pendiente,
                    "saldo_restante": round(max(saldo_pendiente - monto_pagado, 0.0), 2),
                },
                commit=False,
            )
            if mov and mov.get("IdMovimientoCaja"):
                id_mov_caja = mov["IdMovimientoCaja"]
                self.db.execute(
                    text('UPDATE public."PagoCuentaPagar" SET "IdMovimientoCaja" = :id_m WHERE "IdPagoCuentaPagar" = :id_p;'),
                    {"id_m": id_mov_caja, "id_p": id_pago},
                )
                pago["IdMovimientoCaja"] = id_mov_caja

        if id_usuario:
            self.audit_service.RegistrarAccion(
                id_usuario=id_usuario,
                accion="PAGO_CXP_PROVEEDOR",
                tabla="PagoCuentaPagar",
                id_registro=str(id_pago),
                detalles={
                    "id_cuenta_pagar": cxp["IdCuentaPagar"],
                    "proveedor": cxp.get("NombreProveedor"),
                    "monto_pagado": monto_pagado,
                    "modalidad": modalidad_txt,
                    "metodo_pago": metodo_norm,
                    "es_compensacion": bool(dto.EsCompensacion),
                    "id_movimiento_caja": id_mov_caja,
                },
            )

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.db).RegistrarAsientoPagoCxP(id_pago, id_usuario or 1)

        self.db.commit()
        pago["MetodoPago"] = "Compensación" if dto.EsCompensacion else metodo_norm
        pago["ModalidadPago"] = modalidad_txt
        return pago

    # --- Devoluciones ---
    def RegistrarDevolucion(self, dto: DevolucionProveedorCrear) -> dict:
        return self.repo.RegistrarDevolucion(dto.model_dump())

    def ListarDevoluciones(self, id_proveedor: int | None = None) -> list[dict]:
        return self.repo.ListarDevoluciones(id_proveedor)
