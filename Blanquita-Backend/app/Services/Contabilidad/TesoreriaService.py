import json
from datetime import datetime, date
from sqlalchemy.orm import Session
from sqlalchemy import text
from fastapi import HTTPException, status
from app.Repository.Contabilidad.TesoreriaRepository import TesoreriaRepository
from app.Models.Contabilidad.TesoreriaModel import (
    CuentaBancariaCrear, CuentaBancariaActualizar, AperturaCajaCrear,
    CierreCajaCrear, MovimientoCajaCrear, SolicitudCajaChicaCrear,
    SolicitudCajaChicaActualizarEstado, EntregaFondosCajaChicaRequest,
    RendicionGastoCajaChicaRequest, ResolverAprobacionGerenciaRequest
)
from app.Services.Common.NotificationService import NotificationService
from app.Services.Usuario.AuditService import AuditService


def normalizar_metodo_pago(metodo: str | None) -> str:
    """Unifica QR y Transferencia bajo 'QR / Transferencia'."""
    raw = str(metodo or "").strip()
    if not raw:
        return "Efectivo"
    low = raw.lower()
    if "qr" in low or "transfer" in low or "depósito" in low or "deposito" in low or "banc" in low:
        return "QR / Transferencia"
    if "mixt" in low:
        return "Mixto"
    if "efect" in low:
        return "Efectivo"
    if "créd" in low or "cred" in low:
        return "Crédito"
    return raw


class TesoreriaService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = TesoreriaRepository(db)

    @staticmethod
    def normalizar_metodo_pago(metodo: str | None) -> str:
        return normalizar_metodo_pago(metodo)

    @staticmethod
    def registrar_movimiento_trazable(
        db: Session,
        *,
        tipo: str,
        monto: float,
        id_sucursal: int | None,
        id_usuario: int | None,
        descripcion: str,
        metodo_pago: str = "Efectivo",
        origen_modulo: str | None = None,
        origen_id: int | None = None,
        id_cliente: int | None = None,
        id_chofer: int | None = None,
        aprobado_por_id: int | None = None,
        aprobado_por_nombre: str | None = None,
        id_comprobante_archivo: int | None = None,
        id_cuenta_bancaria: int | None = None,
        numero_referencia: str | None = None,
        solicitante: str | None = None,
        detalle_json: dict | list | None = None,
        id_categoria: int | None = None,
        nota_codigo: str | None = None,
        respaldo: str | None = None,
        es_corporativo: bool = False,
        commit: bool = False,
    ) -> dict | None:
        """
        Helper central reutilizable para registrar movimientos contables en public."MovimientoCaja"
        con trazabilidad completa e idempotencia por (origen_modulo, origen_id).
        """
        monto_val = round(float(monto or 0.0), 2)
        if monto_val <= 0:
            return None

        tipo_norm = "Ingreso" if str(tipo or "").strip().lower().startswith("ing") else "Egreso"
        metodo_norm = normalizar_metodo_pago(metodo_pago)
        origen_mod_norm = str(origen_modulo).strip().upper() if origen_modulo else None

        # 1. Idempotencia: evitar doble asiento para el mismo origen no anulado
        if origen_mod_norm and origen_id is not None:
            existente = db.execute(text("""
                SELECT * FROM public."MovimientoCaja"
                WHERE origen_modulo = :om
                  AND origen_id = :oid
                  AND COALESCE("Anulado", false) = false
                ORDER BY "IdMovimientoCaja" DESC
                LIMIT 1;
            """), {"om": origen_mod_norm, "oid": int(origen_id)}).mappings().fetchone()
            if existente:
                return dict(existente)

        # 2. Enlazar a la apertura de caja abierta de la sucursal si existe (nunca falla si está cerrada)
        id_apertura = None
        if id_sucursal is not None and not es_corporativo:
            ap_row = db.execute(text("""
                SELECT ac."IdAperturaCierreCaja"
                FROM public."AperturaCierreCaja" ac
                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                WHERE c."IdSucursal" = :sid
                  AND ac."FechaCierre" IS NULL
                ORDER BY ac."FechaApertura" DESC
                LIMIT 1;
            """), {"sid": int(id_sucursal)}).fetchone()
            if ap_row:
                id_apertura = int(ap_row[0])

        # 3. Resolver categoría contable según tipo y origen_modulo
        id_cat_final = id_categoria
        if not id_cat_final:
            cats = db.execute(text("""
                SELECT "IdCategoriaMovimientoCaja", "NombreCategoria", "TipoMovimiento"
                FROM public."CategoriaMovimientoCaja"
                WHERE LOWER("TipoMovimiento") = LOWER(:tipo)
                ORDER BY "IdCategoriaMovimientoCaja" ASC;
            """), {"tipo": tipo_norm}).mappings().fetchall()

            keywords_map = {
                "RUTA_COBRO": ("repart", "cobran", "venta", "ruta"),
                "RUTA_RENDICION": ("repart", "rendic", "cobran"),
                "CXC_ABONO": ("cobran", "cxc", "abono", "venta"),
                "NOTA_VENTA": ("venta", "cobran", "ingreso"),
                "DISTRIBUIDOR_PAGO": ("distrib", "venta", "cobran"),
                "CAJA_CHICA": ("caja chica", "operativ", "gasto", "egreso"),
                "CXP_PAGO": ("proveed", "compra", "insumo", "pago", "egreso"),
            }
            kws = keywords_map.get(origen_mod_norm or "", ())
            for c in cats:
                nom = str(c.get("NombreCategoria") or "").lower()
                if any(kw in nom for kw in kws):
                    id_cat_final = int(c["IdCategoriaMovimientoCaja"])
                    break
            if not id_cat_final and cats:
                id_cat_final = int(cats[0]["IdCategoriaMovimientoCaja"])
            if not id_cat_final:
                id_cat_final = 1 if tipo_norm == "Ingreso" else 6

        # 4. Resolver nombre del aprobador si no vino explícito
        aprob_id = aprobado_por_id or id_usuario
        aprob_nom = (aprobado_por_nombre or "").strip() or None
        if not aprob_nom and aprob_id:
            u_row = db.execute(text("""
                SELECT TRIM(CONCAT(COALESCE("PrimerNombre", ''), ' ', COALESCE("ApellidoPaterno", '')))
                FROM public."Usuario"
                WHERE "IdUsuario" = :uid
                LIMIT 1;
            """), {"uid": int(aprob_id)}).fetchone()
            if u_row and u_row[0]:
                aprob_nom = str(u_row[0]).strip()

        # 5. Resolver solicitante/beneficiario si no vino explícito
        solicitante_final = (solicitante or "").strip() or None
        if not solicitante_final and id_cliente:
            cli_row = db.execute(text("""
                SELECT COALESCE(NULLIF(TRIM("NombreComercial"), ''), "RazonSocial")
                FROM public."Cliente"
                WHERE "IdCliente" = :cid
                LIMIT 1;
            """), {"cid": int(id_cliente)}).fetchone()
            if cli_row and cli_row[0]:
                solicitante_final = str(cli_row[0]).strip()
        if not solicitante_final and id_chofer:
            ch_row = db.execute(text("""
                SELECT TRIM(CONCAT(COALESCE("PrimerNombre", ''), ' ', COALESCE("ApellidoPaterno", '')))
                FROM public."Usuario"
                WHERE "IdUsuario" = :uid
                LIMIT 1;
            """), {"uid": int(id_chofer)}).fetchone()
            if ch_row and ch_row[0]:
                solicitante_final = str(ch_row[0]).strip()

        detalle_str = json.dumps(detalle_json, default=str, ensure_ascii=False) if detalle_json is not None else None

        sql_ins = text("""
            INSERT INTO public."MovimientoCaja" (
                "IdAperturaCierreCaja", "IdCategoriaMovimientoCaja", "IdUsuario",
                "Monto", "MetodoPago", "NumeroReferencia", "NotaCodigo",
                "Solicitante", "Respaldo", "IdCuentaBancaria", "Descripcion",
                "IdSucursal", "es_corporativo",
                origen_modulo, origen_id, id_cliente, id_chofer,
                aprobado_por_id, aprobado_por_nombre, id_comprobante_archivo, detalle_json
            ) VALUES (
                :id_apertura, :id_categoria, :id_usuario,
                :monto, :metodo_pago, :numero_referencia, :nota_codigo,
                :solicitante, :respaldo, :id_cuenta_bancaria, :descripcion,
                :id_sucursal, :es_corporativo,
                :origen_modulo, :origen_id, :id_cliente, :id_chofer,
                :aprobado_por_id, :aprobado_por_nombre, :id_comprobante_archivo,
                CAST(:detalle_json AS JSONB)
            )
            RETURNING *;
        """)
        row = db.execute(sql_ins, {
            "id_apertura": id_apertura,
            "id_categoria": id_cat_final,
            "id_usuario": id_usuario,
            "monto": monto_val,
            "metodo_pago": metodo_norm,
            "numero_referencia": numero_referencia,
            "nota_codigo": nota_codigo,
            "solicitante": solicitante_final or "General",
            "respaldo": respaldo or numero_referencia,
            "id_cuenta_bancaria": id_cuenta_bancaria,
            "descripcion": descripcion,
            "id_sucursal": None if es_corporativo else (id_sucursal or 1),
            "es_corporativo": bool(es_corporativo),
            "origen_modulo": origen_mod_norm,
            "origen_id": int(origen_id) if origen_id is not None else None,
            "id_cliente": int(id_cliente) if id_cliente is not None else None,
            "id_chofer": int(id_chofer) if id_chofer is not None else None,
            "aprobado_por_id": int(aprob_id) if aprob_id is not None else None,
            "aprobado_por_nombre": aprob_nom,
            "id_comprobante_archivo": int(id_comprobante_archivo) if id_comprobante_archivo is not None else None,
            "detalle_json": detalle_str,
        }).mappings().fetchone()

        if commit:
            db.commit()

        return dict(row) if row else None

    # --- Cuentas Bancarias ---
    def ListarCuentasBancarias(self) -> list[dict]:
        return self.repo.ListarCuentasBancarias()

    def CrearCuentaBancaria(self, dto: CuentaBancariaCrear) -> dict:
        existente = self.repo.ObtenerCuentaBancariaPorSigla(dto.Sigla)
        if existente:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Ya existe una cuenta con la sigla {dto.Sigla}"
            )
        return self.repo.CrearCuentaBancaria(dto.model_dump())


    # --- Apertura y Cierre de Caja ---
    def ObtenerEstadoCajaActual(self, id_caja: int = 1) -> dict:
        caja_abierta = self.repo.ObtenerCajaAbierta(id_caja)
        if not caja_abierta:
            return {"CajaAbierta": False, "Detalle": None}

        id_apertura = caja_abierta["IdAperturaCierreCaja"]
        totales = self.repo.ObtenerTotalesCaja(id_apertura)
        saldo_inicial = float(caja_abierta["SaldoInicial"])
        total_ingresos = float(totales["TotalIngresos"])
        total_egresos = float(totales["TotalEgresos"])
        saldo_teorico = saldo_inicial + total_ingresos - total_egresos

        caja_abierta["TotalIngresos"] = total_ingresos
        caja_abierta["TotalEgresos"] = total_egresos
        caja_abierta["SaldoTeorico"] = saldo_teorico

        return {"CajaAbierta": True, "Detalle": caja_abierta}

    def AbrirCaja(self, dto: AperturaCajaCrear, id_usuario: int) -> dict:
        caja_abierta = self.repo.ObtenerCajaAbierta(dto.IdCaja)
        if caja_abierta:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Ya existe una sesión de caja abierta para esta caja. Debe cerrarla antes de abrir una nueva."
            )
        return self.repo.AbrirCaja(dto.IdCaja, id_usuario, dto.SaldoInicial, dto.Observacion)

    def CerrarCaja(self, dto: CierreCajaCrear, id_usuario: int, id_caja: int = 1) -> dict:
        caja_abierta = self.repo.ObtenerCajaAbierta(id_caja)
        if not caja_abierta:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No existe ninguna sesión de caja abierta para realizar el arqueo y cierre."
            )

        id_apertura = caja_abierta["IdAperturaCierreCaja"]
        totales = self.repo.ObtenerTotalesCaja(id_apertura)
        saldo_inicial = float(caja_abierta["SaldoInicial"])
        total_ingresos = float(totales["TotalIngresos"])
        total_egresos = float(totales["TotalEgresos"])
        saldo_teorico = saldo_inicial + total_ingresos - total_egresos

        diferencia = round(dto.SaldoReal - saldo_teorico, 2)

        # Conciliación de cierre de caja
        # Si existe descuadre entre saldo teórico y físico, requerir autorización expresa o justificación del Contador
        if abs(diferencia) > 0.05 and not getattr(dto, "AutorizadoPorContador", False):
            justificacion = getattr(dto, "JustificativoDiferencia", None) or dto.Observacion
            if not justificacion or len(justificacion.strip()) < 8:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Descuadre detectado de Bs. {diferencia:.2f} (Teórico: Bs. {saldo_teorico:.2f} vs Real: Bs. {dto.SaldoReal:.2f}). Se requiere autorización expresa o justificación formal del Contador para cerrar la caja."
                )

        cierre = self.repo.CerrarCaja(
            id_apertura=id_apertura,
            id_usuario_cierre=id_usuario,
            saldo_real=dto.SaldoReal,
            saldo_teorico=saldo_teorico,
            diferencia=diferencia,
            numero_arqueo=dto.NumeroArqueo,
            hora_inicio=dto.HoraInicio,
            hora_termino=dto.HoraTermino,
            observacion=dto.Observacion
        )

        if dto.DesgloseCortes:
            self.repo.RegistrarDesgloseCortes(id_apertura, [c.model_dump() for c in dto.DesgloseCortes])

        cierre["DesgloseCortes"] = self.repo.ObtenerDesgloseCortes(id_apertura)

        if abs(diferencia) >= 0.01:
            from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
            from datetime import date as _date
            ContabilidadGeneralService(self.repo.caller.db).RegistrarAsientoDiferenciaArqueo(
                id_apertura,
                diferencia,
                int(caja_abierta.get("IdSucursal") or 1),
                _date.today(),
                id_usuario,
            )

        # Registrar en auditoría el cierre de caja formal
        try:
            from sqlalchemy import text
            sql_audit = '''
                INSERT INTO "AuditLog" ("IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora")
                VALUES (:id_u, 'CIERRE_CAJA', 'AperturaCierreCaja', :id_reg, :det, NOW());
            '''
            self.repo.caller.db.execute(text(sql_audit), {
                "id_u": id_usuario,
                "id_reg": str(id_apertura),
                "det": f"Cierre de caja #{id_apertura}. Saldo Teórico: Bs. {saldo_teorico:.2f}, Arqueo Real: Bs. {dto.SaldoReal:.2f}, Diferencia: Bs. {diferencia:.2f}."
            })
            self.repo.caller.db.commit()
        except Exception:
            pass

        return cierre

    def ObtenerResumenGerencial(self, id_apertura: int) -> dict:
        """Genera resumen ejecutivo de liquidez diaria para Gerencia General."""
        resumen = self.repo.ObtenerResumenAperturaSQL(id_apertura)

        tot_ing = float(resumen.get("TotalIngresos", 0.0) or 0.0)
        tot_egr = float(resumen.get("TotalEgresos", 0.0) or 0.0)
        ingresos_reparto = float(resumen.get("IngresosPorRepartidores", 0.0) or 0.0)
        ingresos_extra = float(resumen.get("IngresosExtraordinarios", 0.0) or 0.0)
        egresos_operativos = float(resumen.get("EgresosOperativos", 0.0) or 0.0)
        cantidad_tx = int(resumen.get("CantidadTransacciones", 0) or 0)

        return {
            "IdAperturaCierreCaja": id_apertura,
            "TotalIngresos": tot_ing,
            "TotalEgresos": tot_egr,
            "SaldoNetoJornada": round(tot_ing - tot_egr, 2),
            "IngresosPorRepartidores": ingresos_reparto,
            "IngresosExtraordinarios": ingresos_extra,
            "EgresosOperativos": egresos_operativos,
            "CantidadTransacciones": cantidad_tx,
            "FechaGeneracion": datetime.now().isoformat()
        }


    # --- Categorías y Movimientos de Caja ---
    def ListarCategoriasMovimiento(self, tipo: str | None = None) -> list[dict]:
        return self.repo.ListarCategoriasMovimiento(tipo)

    def ListarMovimientosCaja(self, id_apertura: int | None = None, fecha_inicio = None,
                              fecha_fin = None, tipo: str | None = None,
                              id_cuenta_bancaria: int | None = None, busqueda: str | None = None,
                              limit: int | None = None, offset: int | None = None,
                              id_sucursal: int | None = None,
                              es_corporativo: bool | None = None,
                              id_cliente: int | None = None,
                              id_chofer: int | None = None,
                              id_usuario: int | None = None,
                              metodo_pago: str | None = None,
                              origen_modulo: str | None = None) -> list[dict]:
        return self.repo.ListarMovimientosCaja(
            id_apertura=id_apertura,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            tipo=tipo,
            id_cuenta_bancaria=id_cuenta_bancaria,
            busqueda=busqueda,
            limit=limit,
            offset=offset,
            id_sucursal=id_sucursal,
            es_corporativo=es_corporativo,
            id_cliente=id_cliente,
            id_chofer=id_chofer,
            id_usuario=id_usuario,
            metodo_pago=metodo_pago,
            origen_modulo=origen_modulo,
        )

    def ObtenerMovimientoDetalle(self, id_movimiento: int) -> dict:
        mov = self.repo.ObtenerMovimientoCajaDetalle(id_movimiento)
        if not mov:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Movimiento de caja no encontrado")
        mov["IdMovimiento"] = mov.get("IdMovimientoCaja")
        mov["Tipo"] = mov.get("TipoMovimiento", "Ingreso")
        mov["Monto"] = float(mov.get("Monto") or 0.0)
        mov["MetodoPago"] = normalizar_metodo_pago(mov.get("MetodoPago"))
        mov["Beneficiario"] = mov.get("Solicitante") or mov.get("NombreCliente") or "General"
        mov["Glosa"] = mov.get("Descripcion") or mov.get("Respaldo") or ""
        mov["NumeroComprobante"] = mov.get("NumeroReferencia") or mov.get("NotaCodigo") or f"MOV-{mov.get('IdMovimientoCaja')}"
        comp_id = mov.get("id_comprobante_archivo")
        mov["comprobante_url"] = f"/api/cxc/comprobantes/{comp_id}/imagen" if comp_id else mov.get("UrlComprobante")
        if mov and mov.get("IdMovimientoCaja"):
            from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
            ContabilidadGeneralService(self.repo.caller.db).RegistrarAsientoMovimientoCaja(
                int(mov["IdMovimientoCaja"]), id_usuario or 1
            )
            self.repo.caller.db.commit()

        return mov

    def RegistrarMovimientoCaja(self, dto: MovimientoCajaCrear, id_usuario: int | None = None) -> dict:
        id_apertura = dto.IdAperturaCierreCaja
        id_sucursal = dto.IdSucursal
        es_corp = bool(dto.EsCorporativo)

        # Si viene apertura de caja, derivar sucursal desde la caja
        if id_apertura:
            sql_caja = text('SELECT c."IdSucursal" FROM "AperturaCierreCaja" acc JOIN "Caja" c ON acc."IdCaja" = c."IdCaja" WHERE acc."IdAperturaCierreCaja" = :id_ap')
            row = self.repo.caller.db.execute(sql_caja, {"id_ap": id_apertura}).fetchone()
            if row and row[0]:
                id_sucursal = row[0]
                es_corp = False

        # Validación estricta: debe tener sede u origen, o ser corporativo explícito
        if not id_sucursal and not es_corp:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe especificar la caja (apertura), la sucursal de destino o marcar el movimiento explícitamente como corporativo."
            )

        payload = dto.model_dump()
        payload["IdAperturaCierreCaja"] = id_apertura
        payload["IdSucursal"] = id_sucursal
        payload["es_corporativo"] = es_corp
        mov = self.repo.CrearMovimientoCaja(payload, id_usuario)

        # Si involucra una cuenta bancaria, actualizar saldo bancario
        if dto.IdCuentaBancaria:
            # Buscar categoría puntual por ID para saber si suma o resta
            cat_obj = self.repo.ObtenerCategoriaPorId(dto.IdCategoriaMovimientoCaja)
            if cat_obj:
                delta = dto.Monto if cat_obj["TipoMovimiento"] == "Egreso" else -dto.Monto # depósito a banco suma al banco
                self.repo.ActualizarSaldoCuentaBancaria(dto.IdCuentaBancaria, delta)

        if mov and mov.get("IdMovimientoCaja"):
            from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
            ContabilidadGeneralService(self.repo.caller.db).RegistrarAsientoMovimientoCaja(
                int(mov["IdMovimientoCaja"]), id_usuario or 1
            )
            self.repo.caller.db.commit()

        return mov

    def AnularMovimientoCaja(self, id_movimiento: int, id_usuario: int | None, motivo: str = "") -> dict:
        # Anulación lógica sin borrado físico
        mov = self.repo.ObtenerMovimientoCajaPorId(id_movimiento)
        if not mov:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Movimiento de caja no encontrado")
        if mov.get("Anulado"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El movimiento ya se encuentra anulado")

        anulado = self.repo.AnularMovimientoCaja(id_movimiento, id_usuario, motivo)

        # Revertir saldo bancario si involucró banco
        if mov.get("IdCuentaBancaria"):
            tipo = mov.get("TipoMovimiento")
            monto = float(mov.get("Monto") or 0.0)
            delta = -monto if tipo == "Egreso" else monto
            self.repo.ActualizarSaldoCuentaBancaria(mov["IdCuentaBancaria"], delta)

        # Registrar en historial de auditoría
        self.repo.RegistrarAuditLog(
            id_usuario=id_usuario,
            accion="ANULACION",
            tabla="MovimientoCaja",
            id_registro=str(id_movimiento),
            detalle=f"Anulación de movimiento contable ID {id_movimiento} ({mov.get('TipoMovimiento')}, Bs. {mov.get('Monto')}). Motivo: {motivo or 'Ajuste contable'}"
        )

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.repo.caller.db).RevertirAsientoPorOrigen(
            "CAJA_MOVIMIENTO", "MovimientoCaja", id_movimiento,
            f"Anulación movimiento de caja #{id_movimiento}: {motivo or 'Ajuste contable'}",
            id_usuario or 1,
        )
        self.repo.caller.db.commit()

        return anulado


    # --- Solicitudes de Caja Chica ---
    def ListarSolicitudesCajaChica(self, estado: str | None = None, fecha_inicio = None,
                                   fecha_fin = None, id_sucursal: int | None = None,
                                   busqueda: str | None = None, limit: int | None = None,
                                   offset: int | None = None,
                                   id_usuario_solicitante: int | None = None) -> list[dict]:
        return self.repo.ListarSolicitudesCajaChica(
            estado=estado,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            id_sucursal=id_sucursal,
            busqueda=busqueda,
            limit=limit,
            offset=offset,
            id_usuario_solicitante=id_usuario_solicitante,
        )

    def ObtenerSolicitudCajaChica(self, id_solicitud: int) -> dict:
        sol = self.repo.ObtenerSolicitudCajaChicaPorId(id_solicitud)
        if not sol:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud no encontrada")
        return sol

    def CrearSolicitudCajaChica(self, dto: SolicitudCajaChicaCrear | dict, usuario_autenticado: dict | None = None) -> dict:
        payload = dto.model_dump() if hasattr(dto, "model_dump") else dict(dto)

        id_usr_sol = (
            payload.get("id_usuario_solicitante")
            or payload.get("IdUsuarioSolicitante")
            or payload.get("id_empleado")
        )
        if id_usr_sol is not None:
            try:
                id_usr_sol = int(id_usr_sol)
            except (TypeError, ValueError):
                id_usr_sol = None

        nombre_sol = (payload.get("NombreSolicitante") or payload.get("solicitante") or "").strip()
        cargo_sol = (payload.get("CargoSolicitante") or payload.get("departamento") or "").strip()

        if id_usr_sol:
            u_row = self.repo.caller.db.execute(text("""
                SELECT u."PrimerNombre", u."ApellidoPaterno", COALESCE(r."NombreRol", 'Personal') AS rol_nombre
                FROM public."Usuario" u
                LEFT JOIN public."Rol" r ON u."IdRol" = r."IdRol"
                WHERE u."IdUsuario" = :uid
                LIMIT 1;
            """), {"uid": id_usr_sol}).mappings().fetchone()
            if u_row:
                if not nombre_sol:
                    nombre_sol = f"{u_row.get('PrimerNombre') or ''} {u_row.get('ApellidoPaterno') or ''}".strip()
                if not cargo_sol:
                    cargo_sol = str(u_row.get("rol_nombre") or "Personal")

        if not nombre_sol:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe seleccionar un empleado registrado o indicar el nombre del solicitante."
            )

        fecha_sol = payload.get("FechaSolicitud") or payload.get("fecha_solicitud") or date.today()
        if isinstance(fecha_sol, str):
            fecha_sol = date.fromisoformat(fecha_sol[:10])

        monto_sol = float(payload.get("MontoSolicitado") or payload.get("monto_solicitado") or payload.get("monto") or 0.0)
        if monto_sol <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El monto solicitado debe ser mayor a cero."
            )

        destino_just = (
            payload.get("DestinoJustificacion")
            or payload.get("justificacion")
            or payload.get("concepto")
            or ""
        ).strip()
        if not destino_just:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe indicar el destino o justificación del vale de caja chica."
            )

        id_suc = int(payload.get("IdSucursal") or payload.get("id_sucursal") or 1)
        id_caja = payload.get("IdCaja") or payload.get("id_caja")
        if not id_caja:
            caja_row = self.repo.caller.db.execute(
                text('SELECT "IdCaja" FROM public."Caja" WHERE "IdSucursal" = :sid ORDER BY "IdCaja" ASC LIMIT 1;'),
                {"sid": id_suc},
            ).fetchone()
            id_caja = int(caja_row[0]) if caja_row else 1

        nombre_aprobador = "ADMINISTRACION"
        id_aprobador = None
        if usuario_autenticado:
            id_aprobador = usuario_autenticado.get("IdUsuario")
            nom_u = f"{usuario_autenticado.get('PrimerNombre', '')} {usuario_autenticado.get('ApellidoPaterno', '')}".strip()
            if nom_u:
                nombre_aprobador = nom_u

        codigo = payload.get("CodigoSolicitud") or self.repo.GenerarCodigoSolicitud(fecha_sol)

        # Flujo simplificado: el vale nace directamente ENTREGADO y APROBADO
        datos_insert = {
            "CodigoSolicitud": codigo,
            "IdCaja": int(id_caja),
            "IdSucursal": id_suc,
            "FechaSolicitud": fecha_sol,
            "NombreSolicitante": nombre_sol,
            "CargoSolicitante": cargo_sol or "Personal",
            "MontoSolicitado": round(monto_sol, 2),
            "MontoEntregado": round(monto_sol, 2),
            "DestinoJustificacion": destino_just,
            "NombreEntregadoPor": payload.get("NombreEntregadoPor") or nombre_aprobador,
            "NombreAprobadoPor": nombre_aprobador,
            "Estado": "ENTREGADO",
            "AprobacionGerencia": "APROBADO",
            "IdCategoriaMovimientoCaja": payload.get("IdCategoriaMovimientoCaja") or payload.get("id_categoria"),
            "RespaldoDoc": payload.get("RespaldoDoc") or payload.get("respaldo_doc"),
            "id_usuario_solicitante": id_usr_sol,
        }
        creada = self.repo.CrearSolicitudCajaChica(datos_insert)

        if id_aprobador:
            try:
                AuditService(self.repo.caller.db).RegistrarAccion(
                    id_usuario=id_aprobador,
                    accion="CREAR_VALE_CAJA_CHICA",
                    tabla="SolicitudCajaChica",
                    id_registro=str(creada.get("IdSolicitudCajaChica")),
                    detalles={
                        "codigo": codigo,
                        "solicitante": nombre_sol,
                        "id_usuario_solicitante": id_usr_sol,
                        "monto_entregado": round(monto_sol, 2),
                        "estado": "ENTREGADO",
                    },
                )
                self.repo.caller.db.commit()
            except Exception:
                pass

        return creada

    def EntregarFondosCajaChica(self, id_solicitud: int, dto: EntregaFondosCajaChicaRequest) -> dict:
        sol = self.ObtenerSolicitudCajaChica(id_solicitud)
        if str(sol.get("Estado") or "").upper() not in ["PENDIENTE"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"La solicitud ya se encuentra en estado '{sol['Estado']}' y no puede recibir entrega de fondos inicial"
            )

        updates = {
            "Estado": "ENTREGADO",
            "AprobacionGerencia": "APROBADO",
            "MontoEntregado": float(dto.MontoEntregado),
            "NombreEntregadoPor": dto.NombreEntregadoPor or "Caja Central"
        }
        return self.repo.ActualizarSolicitudCajaChica(id_solicitud, updates)

    def RendirGastoCajaChica(
        self,
        id_solicitud: int,
        dto: RendicionGastoCajaChicaRequest | dict,
        usuario_autenticado: dict | None = None,
    ) -> dict:
        sol = self.ObtenerSolicitudCajaChica(id_solicitud)
        estado_actual = str(sol.get("Estado") or "").strip().upper()
        if estado_actual in ("RENDIDO", "RENDIDA", "RECHAZADO", "RECHAZADA"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"El vale ya se encuentra en estado '{sol['Estado']}' y no puede volver a rendirse."
            )

        raw = dto.model_dump() if hasattr(dto, "model_dump") else dict(dto or {})
        raw_items = raw.get("Items") or raw.get("items") or raw.get("detalles") or []
        id_comprobante = raw.get("IdComprobanteArchivo") or raw.get("id_comprobante_archivo") or raw.get("id_comprobante")
        respaldo_doc = raw.get("RespaldoDoc") or raw.get("respaldo_doc") or raw.get("observacion")
        metodo_pago = raw.get("MetodoPago") or raw.get("metodo_pago") or "Efectivo"

        monto_entregado = float(sol.get("MontoEntregado") or sol.get("MontoSolicitado") or 0.0)

        # 1. Registrar ítems en DetalleGastoCajaChica (si vienen) y calcular gasto real
        monto_items = 0.0
        items_guardados = []
        for it in raw_items:
            it_d = it.model_dump() if hasattr(it, "model_dump") else dict(it)
            concepto = str(it_d.get("Concepto") or it_d.get("concepto") or "").strip()
            monto_it = float(it_d.get("Monto") or it_d.get("monto") or 0.0)
            if not concepto or monto_it <= 0:
                continue
            nro_fac = it_d.get("NroFactura") or it_d.get("nro_factura")
            prov = it_d.get("Proveedor") or it_d.get("proveedor")
            monto_items += monto_it
            self.repo.InsertarDetalleGastoCajaChica(
                solicitud_id=id_solicitud,
                concepto=concepto,
                nro_factura=nro_fac,
                proveedor=prov,
                monto=monto_it
            )
            items_guardados.append({
                "concepto": concepto,
                "nro_factura": nro_fac,
                "proveedor": prov,
                "monto": round(monto_it, 2),
            })

        monto_gasto_param = raw.get("MontoGastoReal") if raw.get("MontoGastoReal") is not None else raw.get("monto_gasto_real")
        if monto_items > 0:
            monto_gasto_real = round(monto_items, 2)
        elif monto_gasto_param is not None:
            monto_gasto_real = round(float(monto_gasto_param), 2)
            # Registrar un detalle resumen si se ingresó gasto real sin ítems desglosados
            if monto_gasto_real > 0:
                self.repo.InsertarDetalleGastoCajaChica(
                    solicitud_id=id_solicitud,
                    concepto=sol.get("DestinoJustificacion") or "Gasto rendido de caja chica",
                    nro_factura=respaldo_doc,
                    proveedor=None,
                    monto=monto_gasto_real
                )
                items_guardados.append({
                    "concepto": sol.get("DestinoJustificacion") or "Gasto rendido de caja chica",
                    "nro_factura": respaldo_doc,
                    "proveedor": None,
                    "monto": monto_gasto_real,
                })
        else:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Debe indicar el gasto real o al menos un ítem de respaldo para rendir el vale."
            )

        if monto_gasto_real < 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El gasto real no puede ser negativo."
            )

        monto_reintegro_param = raw.get("MontoReintegro") if raw.get("MontoReintegro") is not None else raw.get("monto_reintegro")
        if monto_reintegro_param is not None:
            monto_reintegro = round(float(monto_reintegro_param), 2)
        else:
            monto_reintegro = round(monto_entregado - monto_gasto_real, 2)

        id_aprobador = usuario_autenticado.get("IdUsuario") if usuario_autenticado else None
        nombre_aprobador = None
        if usuario_autenticado:
            nombre_aprobador = f"{usuario_autenticado.get('PrimerNombre', '')} {usuario_autenticado.get('ApellidoPaterno', '')}".strip() or None

        respaldo_final = respaldo_doc or (f"Comprobante digital #{id_comprobante}" if id_comprobante else sol.get("RespaldoDoc"))

        # 2. Impactar MovimientoCaja automáticamente con trazabilidad completa
        id_mov_caja = sol.get("IdMovimientoCaja")
        if monto_gasto_real > 0 and not id_mov_caja:
            mov = self.registrar_movimiento_trazable(
                self.repo.caller.db,
                tipo="Egreso",
                monto=monto_gasto_real,
                id_sucursal=sol.get("IdSucursal") or 1,
                id_usuario=id_aprobador,
                descripcion=f"Rendición Vale Caja Chica {sol['CodigoSolicitud']} - {sol['DestinoJustificacion']}",
                metodo_pago=metodo_pago,
                origen_modulo="CAJA_CHICA",
                origen_id=id_solicitud,
                aprobado_por_id=id_aprobador,
                aprobado_por_nombre=nombre_aprobador or sol.get("NombreAprobadoPor"),
                id_comprobante_archivo=int(id_comprobante) if id_comprobante else None,
                solicitante=sol.get("NombreSolicitante"),
                nota_codigo=sol.get("CodigoSolicitud"),
                respaldo=respaldo_final,
                id_categoria=sol.get("IdCategoriaMovimientoCaja"),
                detalle_json={
                    "codigo_solicitud": sol.get("CodigoSolicitud"),
                    "id_usuario_solicitante": sol.get("id_usuario_solicitante"),
                    "solicitante": sol.get("NombreSolicitante"),
                    "cargo": sol.get("CargoSolicitante"),
                    "monto_entregado": round(monto_entregado, 2),
                    "monto_gasto_real": round(monto_gasto_real, 2),
                    "monto_reintegro": round(monto_reintegro, 2),
                    "items": items_guardados,
                },
                commit=False,
            )
            if mov:
                id_mov_caja = mov.get("IdMovimientoCaja")

        updates = {
            "Estado": "RENDIDO",
            "AprobacionGerencia": "APROBADO",
            "MontoEntregado": round(monto_entregado, 2),
            "MontoGastoReal": round(monto_gasto_real, 2),
            "MontoReintegro": round(monto_reintegro, 2),
            "RespaldoDoc": respaldo_final,
        }
        if id_comprobante:
            updates["IdComprobanteArchivo"] = int(id_comprobante)
        if id_mov_caja:
            updates["IdMovimientoCaja"] = int(id_mov_caja)
        if nombre_aprobador:
            updates["NombreAprobadoPor"] = nombre_aprobador

        self.repo.ActualizarSolicitudCajaChica(id_solicitud, updates)

        if id_aprobador:
            try:
                AuditService(self.repo.caller.db).RegistrarAccion(
                    id_usuario=id_aprobador,
                    accion="RENDIR_VALE_CAJA_CHICA",
                    tabla="SolicitudCajaChica",
                    id_registro=str(id_solicitud),
                    detalles={
                        "codigo": sol.get("CodigoSolicitud"),
                        "monto_entregado": round(monto_entregado, 2),
                        "monto_gasto_real": round(monto_gasto_real, 2),
                        "monto_reintegro": round(monto_reintegro, 2),
                        "id_movimiento_caja": id_mov_caja,
                        "id_comprobante_archivo": id_comprobante,
                    },
                )
                self.repo.caller.db.commit()
            except Exception:
                pass

        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.repo.caller.db).RegistrarAsientoRendicionCajaChica(
            id_solicitud, id_aprobador or sol.get("id_usuario_solicitante") or 1
        )
        self.repo.caller.db.commit()

        return self.ObtenerSolicitudCajaChica(id_solicitud)

    def ResolverAprobacionGerencia(self, id_solicitud: int, dto: ResolverAprobacionGerenciaRequest, id_gerente: int) -> dict:
        sol = self.ObtenerSolicitudCajaChica(id_solicitud)
        if sol["Estado"] not in ["RENDIDO", "Rendido", "Rendida"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Gerencia solo puede autorizar o rechazar solicitudes que hayan sido completamente rendidas con sus respaldos"
            )

        nuevo_estado_gerencia = "APROBADO" if dto.Aprobado else "RECHAZADO"
        datos_actualizar = {
            "AprobacionGerencia": nuevo_estado_gerencia,
            "NombreAprobadoPor": f"GERENCIA (Usuario #{id_gerente})"
        }

        # Si se aprueba, generar el egreso real en caja por el MontoGastoReal
        if dto.Aprobado and not sol.get("IdMovimientoCaja"):
            gasto_neto = float(sol.get("MontoGastoReal") or sol.get("MontoSolicitado"))
            mov_datos = {
                "IdCategoriaMovimientoCaja": sol.get("IdCategoriaMovimientoCaja") or 6, # 6 = Egreso Operativo
                "Monto": gasto_neto,
                "MetodoPago": "Efectivo",
                "NotaCodigo": sol["CodigoSolicitud"],
                "Solicitante": sol["NombreSolicitante"],
                "Respaldo": sol.get("RespaldoDoc"),
                "Descripcion": f"Descargo Vale Caja Chica {sol['CodigoSolicitud']} - {sol['DestinoJustificacion']}",
                "IdSucursal": sol.get("IdSucursal") or 1
            }
            mov = self.RegistrarMovimientoCaja(MovimientoCajaCrear(**mov_datos), id_gerente)
            datos_actualizar["IdMovimientoCaja"] = mov["IdMovimientoCaja"]

        res = self.repo.ActualizarSolicitudCajaChica(id_solicitud, datos_actualizar)

        AuditService().RegistrarAuditoria(
            id_usuario=id_gerente,
            accion="RESOLUCION_GERENCIA_CAJA_CHICA",
            tabla="SolicitudCajaChica",
            id_registro=id_solicitud,
            detalle={
                "codigo": sol["CodigoSolicitud"],
                "resolucion": nuevo_estado_gerencia,
                "monto_gasto_real": sol.get("MontoGastoReal"),
                "observaciones": dto.Observaciones
            }
        )
        from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
        ContabilidadGeneralService(self.repo.caller.db).RegistrarAsientoRendicionCajaChica(
            id_solicitud, id_aprobador or sol.get("id_usuario_solicitante") or 1
        )
        self.repo.caller.db.commit()

        return self.ObtenerSolicitudCajaChica(id_solicitud)

    def ValidarImpresionVale(self, id_solicitud: int) -> dict:
        sol = self.ObtenerSolicitudCajaChica(id_solicitud)
        aprobacion = str(sol.get("AprobacionGerencia") or "PENDIENTE").upper()
        if aprobacion != "APROBADO":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="El vale no puede ser impreso ni descargado mientras la aprobación de Gerencia esté pendiente o haya sido rechazada"
            )
        return {
            "PuedeImprimir": True,
            "Vale": sol,
            "Detalles": self.repo.ListarDetallesGastoCajaChica(id_solicitud)
        }

    def ListarPendientesAprobacionGerencia(self, id_sucursal: int | None = None) -> list[dict]:
        return self.repo.ListarPendientesAprobacionGerencia(id_sucursal)

    def ActualizarEstadoSolicitud(self, id_solicitud: int, dto: SolicitudCajaChicaActualizarEstado, id_usuario: int) -> dict:
        sol = self.ObtenerSolicitudCajaChica(id_solicitud)
        datos_actualizar = {
            "Estado": dto.Estado,
            "RespaldoDoc": dto.RespaldoDoc or sol.get("RespaldoDoc")
        }

        # Si se aprueba y se solicita generar egreso de caja chica
        if dto.GenerarMovimientoCaja and dto.Estado in ["Aprobada", "Rendida"] and not sol.get("IdMovimientoCaja"):
            mov_datos = {
                "IdCategoriaMovimientoCaja": sol.get("IdCategoriaMovimientoCaja") or 6, # 6 = Egreso Operativo
                "Monto": float(sol.get("MontoGastoReal") or sol["MontoSolicitado"]),
                "MetodoPago": "Efectivo",
                "NotaCodigo": sol["CodigoSolicitud"],
                "Solicitante": sol["NombreSolicitante"],
                "Respaldo": dto.RespaldoDoc or sol.get("RespaldoDoc"),
                "Descripcion": sol["DestinoJustificacion"]
            }
            mov = self.RegistrarMovimientoCaja(MovimientoCajaCrear(**mov_datos), id_usuario)
            datos_actualizar["IdMovimientoCaja"] = mov["IdMovimientoCaja"]

        return self.repo.ActualizarSolicitudCajaChica(id_solicitud, datos_actualizar)
