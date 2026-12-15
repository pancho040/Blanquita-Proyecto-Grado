from sqlalchemy.orm import Session
from app.Repository.DbCaller import DbCaller

class CuentasCobrarRepository:
    def __init__(self, db: Session):
        self.caller = DbCaller(db)

    def ObtenerDiasBloqueoMora(self) -> int:
        try:
            row = self.caller.LlamarUnRegistro(
                'SELECT "Valor" FROM public."ConfiguracionLaboral" WHERE "Parametro" = \'DiasBloqueoMora\' LIMIT 1;',
                commit=False
            )
            if row and row.get("Valor") is not None:
                val = int(float(row["Valor"]))
                if val > 0:
                    return val
        except Exception:
            pass
        return 30

    # --- Notas de Venta ---
    def ListarNotasVenta(self, id_cliente: int | None = None, destino: str | None = None,
                         fecha_inicio = None, fecha_fin = None, busqueda: str = "",
                         estado_pago: str | None = None, limit: int | None = None, offset: int | None = None,
                         id_sucursal: int | None = None, id_chofer: int | None = None) -> list[dict]:
        where_clauses = []
        params = {}

        if id_sucursal is not None:
            where_clauses.append('nv."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        if id_cliente is not None:
            where_clauses.append('nv."IdCliente" = :id_cliente')
            params["id_cliente"] = id_cliente
        if id_chofer is not None:
            where_clauses.append('nv."IdChofer" = :id_chofer')
            params["id_chofer"] = id_chofer
        if destino:
            where_clauses.append('nv."DestinoDepartamento" ILIKE :destino')
            params["destino"] = f"%{destino}%"
        if fecha_inicio:
            where_clauses.append('nv."FechaVenta" >= :fecha_inicio')
            params["fecha_inicio"] = fecha_inicio
        if fecha_fin:
            where_clauses.append('nv."FechaVenta" <= :fecha_fin')
            params["fecha_fin"] = fecha_fin
        if busqueda and str(busqueda).strip():
            where_clauses.append("""
                (nv."NumeroNotaVenta" ILIKE :busqueda OR
                 nv."NumeroNotaEntrega" ILIKE :busqueda OR
                 nv."ClienteNombreLibre" ILIKE :busqueda OR
                 COALESCE(c."RazonSocial", '') ILIKE :busqueda OR
                 COALESCE(c."NombreComercial", '') ILIKE :busqueda OR
                 COALESCE(nv."Chofer", '') ILIKE :busqueda OR
                 COALESCE(u."PrimerNombre" || ' ' || u."ApellidoPaterno", '') ILIKE :busqueda)
            """)
            params["busqueda"] = f"%{str(busqueda).strip()}%"
        if estado_pago and str(estado_pago).strip() and str(estado_pago).upper() != "TODOS":
            est_low = str(estado_pago).strip().lower()
            if est_low in ("anulado", "anulada"):
                where_clauses.append('UPPER(COALESCE(nv."EstadoCobranza", \'\')) IN (\'ANULADO\', \'ANULADA\')')
            elif est_low in ("pagado", "pagada", "liquidado"):
                where_clauses.append('UPPER(COALESCE(nv."EstadoCobranza", \'\')) NOT IN (\'ANULADO\', \'ANULADA\') AND COALESCE(nv."SaldoPendiente", 0) <= 0.01')
            elif est_low == "parcial":
                where_clauses.append(
                    'UPPER(COALESCE(nv."EstadoCobranza", \'\')) NOT IN (\'ANULADO\', \'ANULADA\') '
                    'AND COALESCE(nv."SaldoPendiente", 0) > 0.01 '
                    'AND COALESCE(nv."SaldoPendiente", 0) < COALESCE(NULLIF(nv."ImporteNeto", 0), nv."TotalVentaBruto", 0) - 0.01'
                )
            elif est_low == "pendiente":
                where_clauses.append(
                    'UPPER(COALESCE(nv."EstadoCobranza", \'\')) NOT IN (\'ANULADO\', \'ANULADA\') '
                    'AND COALESCE(nv."SaldoPendiente", 0) > 0.01 '
                    'AND COALESCE(nv."SaldoPendiente", 0) >= COALESCE(NULLIF(nv."ImporteNeto", 0), nv."TotalVentaBruto", 0) - 0.01'
                )

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        limit_sql = ""
        if limit is not None:
            limit_sql = "LIMIT :limit OFFSET :offset"
            params["limit"] = limit
            params["offset"] = offset or 0

        sql = f"""
            SELECT 
                nv."IdNotaVenta",
                nv."NumeroNotaVenta",
                nv."NumeroNotaEntrega",
                nv."FechaVenta",
                nv."IdCliente",
                nv."ClienteNombreLibre",
                nv."DestinoDepartamento",
                nv."IdChofer",
                COALESCE(
                    NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), ''),
                    nv."Chofer"
                ) as "Chofer",
                nv."PlacaCamion",
                nv."CantidadCamiones",
                nv."TotalVentaBruto",
                nv."DescuentoBonificacion",
                nv."Promocion",
                nv."ImporteNeto",
                nv."SaldoAnterior",
                nv."TotalCancelado",
                nv."SaldoPendiente",
                nv."EstadoCobranza",
                nv."MetodoPago",
                nv."MontoEfectivo",
                nv."MontoQR",
                nv."MontoCredito",
                nv."FirmaDigitalUrl",
                nv."FirmaNombre",
                nv."FirmaClienteUrl",
                nv."FirmaClienteNombre",
                nv."FirmaClienteCi",
                nv."IdSucursal",
                COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), c."RazonSocial", nv."ClienteNombreLibre") as "ClienteNombre",
                COUNT(*) OVER() as total_count
            FROM "NotaVenta" nv
            LEFT JOIN "Cliente" c ON nv."IdCliente" = c."IdCliente"
            LEFT JOIN "Usuario" u ON nv."IdChofer" = u."IdUsuario"
            {where_sql}
            ORDER BY nv."FechaVenta" DESC, nv."IdNotaVenta" DESC
            {limit_sql};
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerNotaVentaPorId(self, id_nota: int) -> dict | None:
        sql = """
            SELECT 
                nv.*,
                COALESCE(c."RazonSocial", nv."ClienteNombreLibre") as "ClienteNombre"
            FROM "NotaVenta" nv
            LEFT JOIN "Cliente" c ON nv."IdCliente" = c."IdCliente"
            WHERE nv."IdNotaVenta" = :id_nota;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_nota": id_nota}, commit=False)

    def ObtenerNotaVentaPorNumero(self, numero_nota: str) -> dict | None:
        sql = """
            SELECT * FROM "NotaVenta" WHERE "NumeroNotaVenta" = :numero_nota;
        """
        return self.caller.LlamarUnRegistro(sql, {"numero_nota": numero_nota}, commit=False)

    def CrearNotaVenta(self, datos: dict, id_usuario: int | None = None) -> dict:
        sql = """
            INSERT INTO "NotaVenta" (
                "NumeroNotaVenta", "NumeroNotaEntrega", "FechaVenta", "IdCliente",
                "ClienteNombreLibre", "DestinoDepartamento", "IdChofer", "Chofer", "PlacaCamion",
                "CantidadCamiones", "TotalVentaBruto", "DescuentoBonificacion",
                "Promocion", "ImporteNeto", "SaldoAnterior", "TotalCancelado",
                "SaldoPendiente", "EstadoCobranza", "Observacion", "IdUsuarioRegistro",
                "IdSucursal", "MetodoPago", "MontoEfectivo", "MontoQR", "MontoCredito",
                "FirmaDigitalUrl", "FirmaNombre", "FirmaCi", "FirmaFecha", "ComprobanteQRArchivoId"
            ) VALUES (
                :NumeroNotaVenta, :NumeroNotaEntrega, :FechaVenta, :IdCliente,
                :ClienteNombreLibre, :DestinoDepartamento, :IdChofer, :Chofer, :PlacaCamion,
                :CantidadCamiones, :TotalVentaBruto, :DescuentoBonificacion,
                :Promocion, :ImporteNeto, :SaldoAnterior, :TotalCancelado,
                :SaldoPendiente, :EstadoCobranza, :Observacion, :IdUsuarioRegistro,
                :IdSucursal, :MetodoPago, :MontoEfectivo, :MontoQR, :MontoCredito,
                :FirmaDigitalUrl, :FirmaNombre, :FirmaCi, :FirmaFecha, :ComprobanteQRArchivoId
            )
            RETURNING *;
        """
        payload = dict(datos)
        payload["IdUsuarioRegistro"] = id_usuario
        payload.setdefault("IdChofer", None)
        payload.setdefault("IdSucursal", 1)
        payload.setdefault("MetodoPago", "Efectivo")
        payload.setdefault("MontoEfectivo", 0.0)
        payload.setdefault("MontoQR", 0.0)
        payload.setdefault("MontoCredito", 0.0)
        payload.setdefault("FirmaDigitalUrl", None)
        payload.setdefault("FirmaNombre", None)
        payload.setdefault("FirmaCi", None)
        payload.setdefault("FirmaFecha", None)
        payload.setdefault("ComprobanteQRArchivoId", None)
        return self.caller.LlamarUnRegistro(sql, payload)

    def CrearDetalleNotaVenta(self, id_nota: int, items: list[dict]):
        for item in items:
            sql = """
                INSERT INTO "DetalleNotaVenta" (
                    "IdNotaVenta", "IdPresentacion", "NombreProducto", "Cantidad",
                    "PrecioUnitario", "Subtotal", "EsBonificacionBandeo"
                ) VALUES (
                    :id_nota, :IdPresentacion, :NombreProducto, :Cantidad,
                    :PrecioUnitario, :Subtotal, :EsBonificacionBandeo
                );
            """
            self.caller.LlamarFuncion(sql, {
                "id_nota": id_nota,
                "IdPresentacion": item.get("IdPresentacion"),
                "NombreProducto": item["NombreProducto"],
                "Cantidad": item["Cantidad"],
                "PrecioUnitario": item.get("PrecioUnitario", 0),
                "Subtotal": item.get("Subtotal", 0),
                "EsBonificacionBandeo": bool(item.get("EsBonificacionBandeo", False))
            })

    def AjustarNotaVentaKevin(self, id_nota: int, observacion: str, nuevo_neto: float | None = None,
                              nuevo_cancelado: float | None = None, nuevo_saldo: float | None = None) -> dict | None:
        set_clauses = ['"EditadoPorKevin" = TRUE', '"ObservacionAjuste" = :observacion']
        params = {"id_nota": id_nota, "observacion": observacion}

        if nuevo_neto is not None:
            set_clauses.append('"ImporteNeto" = :nuevo_neto')
            params["nuevo_neto"] = nuevo_neto
        if nuevo_cancelado is not None:
            set_clauses.append('"TotalCancelado" = :nuevo_cancelado')
            params["nuevo_cancelado"] = nuevo_cancelado
        if nuevo_saldo is not None:
            set_clauses.append('"SaldoPendiente" = :nuevo_saldo')
            params["nuevo_saldo"] = nuevo_saldo
            set_clauses.append("""
                "EstadoCobranza" = CASE 
                    WHEN :nuevo_saldo <= 0 THEN 'Liquidado'
                    ELSE 'Crédito Pendiente'
                END
            """)

        sql = f"""
            UPDATE "NotaVenta"
            SET {", ".join(set_clauses)}
            WHERE "IdNotaVenta" = :id_nota
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def ListarDetallesNotaVenta(self, id_nota: int) -> list[dict]:
        sql = """
            SELECT * FROM "DetalleNotaVenta" WHERE "IdNotaVenta" = :id_nota;
        """
        return self.caller.LlamarFuncion(sql, {"id_nota": id_nota}, commit=False)

    def ActualizarSaldoNotaVenta(self, id_nota: int, monto_pagado: float):
        sql = """
            UPDATE "NotaVenta"
            SET "TotalCancelado" = "TotalCancelado" + :monto,
                "SaldoPendiente" = GREATEST("ImporteNeto" - ("TotalCancelado" + :monto), 0),
                "EstadoCobranza" = CASE 
                    WHEN GREATEST("ImporteNeto" - ("TotalCancelado" + :monto), 0) = 0 THEN 'Liquidado'
                    ELSE 'Crédito Parcial'
                END
            WHERE "IdNotaVenta" = :id_nota
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_nota": id_nota, "monto": monto_pagado})


    # --- Cuentas por Cobrar (Ledger de Crédito) ---
    def ListarCuentasCobrar(self, id_cliente: int | None = None, id_estado: int | None = None,
                            solo_con_saldo: bool = True, solo_vencidas: bool = False,
                            busqueda: str | None = None, limit: int | None = None,
                            offset: int | None = None, id_sucursal: int | None = None,
                            id_chofer: int | None = None, fecha_desde = None,
                            fecha_hasta = None) -> list[dict]:
        dias_bloqueo = self.ObtenerDiasBloqueoMora()
        where_clauses = []
        params = {"dias_bloqueo": dias_bloqueo}

        if id_sucursal is not None:
            where_clauses.append('COALESCE(cxc."IdSucursal", cli."IdSucursal", 1) = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        if id_cliente is not None:
            where_clauses.append('cxc."IdCliente" = :id_cliente')
            params["id_cliente"] = id_cliente
        if id_chofer is not None:
            where_clauses.append('(nv."IdChofer" = :id_chofer OR ped."IdUsuarioRepartidor" = :id_chofer OR cxc."IdUsuarioRegistro" = :id_chofer)')
            params["id_chofer"] = id_chofer
        if fecha_desde:
            where_clauses.append('COALESCE(cxc."FechaEmision", cxc."FechaDespacho") >= :fecha_desde')
            params["fecha_desde"] = fecha_desde
        if fecha_hasta:
            where_clauses.append('COALESCE(cxc."FechaEmision", cxc."FechaDespacho") <= :fecha_hasta')
            params["fecha_hasta"] = fecha_hasta
        if id_estado is not None:
            where_clauses.append('cxc."IdEstadoCuentaCobrar" = :id_estado')
            params["id_estado"] = id_estado
        if solo_con_saldo:
            where_clauses.append('cxc."SaldoPendiente" > 0')
        if solo_vencidas:
            where_clauses.append('(cxc."SaldoPendiente" > 0 AND ((cxc."FechaVencimiento" IS NOT NULL AND (CURRENT_DATE - cxc."FechaVencimiento") > :dias_bloqueo) OR COALESCE(cxc."DiasMora", 0) > :dias_bloqueo))')
        if busqueda and busqueda.strip():
            where_clauses.append("""
                (cli."RazonSocial" ILIKE :busqueda OR 
                 COALESCE(cli."NombreComercial", '') ILIKE :busqueda OR
                 cli."CiudadDestino" ILIKE :busqueda OR 
                 cxc."NumeroNotaVenta" ILIKE :busqueda OR 
                 CAST(cxc."IdNotaVenta" AS TEXT) ILIKE :busqueda OR
                 ('NV-' || CAST(cxc."IdNotaVenta" AS TEXT)) ILIKE :busqueda)
            """)
            params["busqueda"] = f"%{busqueda.strip()}%"

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        limit_sql = ""
        if limit is not None:
            limit_sql = "LIMIT :limit OFFSET :offset"
            params["limit"] = limit
            params["offset"] = offset or 0

        sql = f"""
            SELECT 
                cxc.*,
                CASE 
                    WHEN cxc."SaldoPendiente" > 0 AND cxc."FechaVencimiento" IS NOT NULL AND CURRENT_DATE > cxc."FechaVencimiento" 
                    THEN (CURRENT_DATE - cxc."FechaVencimiento")
                    ELSE COALESCE(cxc."DiasMora", 0)
                END as "DiasMora",
                cli."RazonSocial" as "RazonSocialCliente",
                cli."NombreComercial" as "NombreComercialCliente",
                cli."CiudadDestino",
                cli."LimiteCreditoBs",
                COALESCE(cli."BloqueadoPorMora", false) as "ClienteBloqueadoPorMora",
                ec."NombreEstado",
                COALESCE(nv."IdChofer", ped."IdUsuarioRepartidor") as "IdChofer",
                NULLIF(TRIM(CONCAT(COALESCE(uch."PrimerNombre", ''), ' ', COALESCE(uch."ApellidoPaterno", ''))), '') as "NombreChofer",
                :dias_bloqueo as "DiasBloqueoMora",
                COUNT(*) OVER() as total_count
            FROM "CuentaCobrar" cxc
            JOIN "Cliente" cli ON cxc."IdCliente" = cli."IdCliente"
            JOIN "EstadoCuentaCobrar" ec ON cxc."IdEstadoCuentaCobrar" = ec."IdEstadoCuentaCobrar"
            LEFT JOIN "NotaVenta" nv ON cxc."IdNotaVenta" = nv."IdNotaVenta"
            LEFT JOIN "Pedido" ped ON cxc."IdPedido" = ped."IdPedido"
            LEFT JOIN "Usuario" uch ON COALESCE(nv."IdChofer", ped."IdUsuarioRepartidor") = uch."IdUsuario"
            {where_sql}
            ORDER BY cxc."FechaDespacho" DESC, cxc."IdCuentaCobrar" DESC
            {limit_sql};
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerCuentaCobrarPorId(self, id_cxc: int) -> dict | None:
        sql = """
            SELECT 
                cxc.*,
                cli."RazonSocial" as "RazonSocialCliente",
                cli."CiudadDestino",
                ec."NombreEstado"
            FROM "CuentaCobrar" cxc
            JOIN "Cliente" cli ON cxc."IdCliente" = cli."IdCliente"
            JOIN "EstadoCuentaCobrar" ec ON cxc."IdEstadoCuentaCobrar" = ec."IdEstadoCuentaCobrar"
            WHERE cxc."IdCuentaCobrar" = :id_cxc;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_cxc": id_cxc}, commit=False)

    def CrearCuentaCobrar(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "CuentaCobrar" (
                "IdCliente", "IdPedido", "IdNotaVenta", "NumeroNotaVenta",
                "NumeroNotaEntrega", "FechaDespacho", "DiasMora", "IdEstadoCuentaCobrar",
                "MontoTotal", "SaldoPendiente", "FechaEmision", "FechaVencimiento",
                "IdUsuarioRegistro", "Observacion"
            ) VALUES (
                :IdCliente, :IdPedido, :IdNotaVenta, :NumeroNotaVenta,
                :NumeroNotaEntrega, :FechaDespacho, :DiasMora, :IdEstadoCuentaCobrar,
                :MontoTotal, :SaldoPendiente, :FechaEmision, :FechaVencimiento,
                :IdUsuarioRegistro, :Observacion
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, datos)

    def ActualizarSaldoCuentaCobrar(self, id_cxc: int, monto_abono: float) -> dict | None:
        # Recálculo idempotente desde abonos aprobados (compatible con trg_recalcular_saldo_cxc sin doble resta)
        sql = """
            UPDATE "CuentaCobrar" c
            SET "SaldoPendiente" = GREATEST(c."MontoTotal" - sub.total_abonado, 0),
                "IdEstadoCuentaCobrar" = CASE
                    WHEN c."IdEstadoCuentaCobrar" = 5 THEN 5
                    WHEN GREATEST(c."MontoTotal" - sub.total_abonado, 0) = 0 THEN 3 -- 3 = Pagada
                    WHEN sub.total_abonado > 0 THEN 2 -- 2 = Parcial
                    ELSE c."IdEstadoCuentaCobrar"
                END
            FROM (
                SELECT COALESCE(SUM("MontoAbonado"), 0) AS total_abonado
                FROM "AbonoCuentaCobrar"
                WHERE "IdCuentaCobrar" = :id_cxc
                  AND COALESCE("EstadoAprobacion", 'APROBADO') = 'APROBADO'
            ) sub
            WHERE c."IdCuentaCobrar" = :id_cxc
            RETURNING c.*;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_cxc": id_cxc})


    # --- Abonos a Cuenta por Cobrar ---
    def RegistrarAbono(self, datos: dict, id_usuario: int | None = None) -> dict:
        sql = """
            INSERT INTO "AbonoCuentaCobrar" (
                "IdCuentaCobrar", "IdNotaVenta", "IdCuentaBancaria", "IdMovimientoCaja",
                "IdMetodoPago", "MontoAbonado", "FechaAbono", "BancoSigla",
                "Depositante", "Moneda", "MontoDolares", "TipoCambio",
                "NumeroReferencia", "Observacion", "IdUsuario"
            ) VALUES (
                :IdCuentaCobrar, :IdNotaVenta, :IdCuentaBancaria, :IdMovimientoCaja,
                :IdMetodoPago, :MontoAbonado, :FechaAbono, :BancoSigla,
                :Depositante, :Moneda, :MontoDolares, :TipoCambio,
                :NumeroReferencia, :Observacion, :IdUsuario
            )
            RETURNING *;
        """
        payload = dict(datos)
        payload["IdUsuario"] = id_usuario
        return self.caller.LlamarUnRegistro(sql, payload)

    def ListarAbonosPorCuenta(self, id_cxc: int) -> list[dict]:
        sql = """
            SELECT a.*, b."NombreBanco", mp."NombreMetodoPago", nv."NumeroNotaVenta"
            FROM "AbonoCuentaCobrar" a
            LEFT JOIN "CuentaBancariaEmpresa" b ON a."IdCuentaBancaria" = b."IdCuentaBancaria"
            LEFT JOIN "MetodoPago" mp ON a."IdMetodoPago" = mp."IdMetodoPago"
            LEFT JOIN "NotaVenta" nv ON a."IdNotaVenta" = nv."IdNotaVenta"
            WHERE a."IdCuentaCobrar" = :id_cxc
            ORDER BY a."FechaAbono" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"id_cxc": id_cxc}, commit=False)


    # --- Resumen de Cartera General (Hoja CXC) ---
    def ObtenerResumenCartera(self, id_sucursal: int | None = None) -> list[dict]:
        where = ""
        params = {}
        if id_sucursal is not None:
            where = 'WHERE c."IdSucursal" = :id_s'
            params["id_s"] = id_sucursal

        sql = f"""
            SELECT 
                c."IdCliente",
                c."RazonSocial" as "Distribuidor",
                COALESCE(c."CiudadDestino", 'Sucre') as "Departamento",
                COALESCE(SUM(cxc."MontoTotal"), 0) as "MontoDespachoTotal",
                COALESCE(SUM(cxc."MontoTotal" - cxc."SaldoPendiente"), 0) as "TotalDepositos",
                COALESCE(SUM(cxc."SaldoPendiente"), 0) as "SaldoPorCobrar",
                COALESCE(MAX(CASE 
                    WHEN cxc."SaldoPendiente" > 0 AND cxc."FechaVencimiento" IS NOT NULL AND CURRENT_DATE > cxc."FechaVencimiento" 
                    THEN (CURRENT_DATE - cxc."FechaVencimiento")
                    ELSE COALESCE(cxc."DiasMora", 0)
                END), 0) as "DiasMoraPromedio",
                c."Observacion"
            FROM "Cliente" c
            LEFT JOIN "CuentaCobrar" cxc ON c."IdCliente" = cxc."IdCliente"
            {where}
            GROUP BY c."IdCliente", c."RazonSocial", c."CiudadDestino", c."Observacion"
            HAVING COALESCE(SUM(cxc."MontoTotal"), 0) > 0 OR c."LimiteCreditoBs" > 0
            ORDER BY "SaldoPorCobrar" DESC, "MontoDespachoTotal" DESC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    # Verificación de mora y límite de crédito
    def VerificarEstadoCreditoCliente(self, id_cliente: int, nuevo_monto: float = 0.0) -> dict:
        dias_bloqueo = self.ObtenerDiasBloqueoMora()
        sql_cli = '''
            SELECT "IdCliente", "RazonSocial", "NombreComercial", "LimiteCreditoBs", "DiasCredito",
                   COALESCE("BloqueadoPorMora", false) as "BloqueadoPorMora"
            FROM "Cliente"
            WHERE "IdCliente" = :id_cliente;
        '''
        cli = self.caller.LlamarUnRegistro(sql_cli, {"id_cliente": id_cliente}, commit=False)
        if not cli:
            return {
                "Bloqueado": False,
                "Motivo": None,
                "MaxDiasMora": 0,
                "SaldoDeuda": 0.0,
                "LimiteCredito": 0.0,
                "DiasBloqueoMora": dias_bloqueo,
            }

        limite = float(cli.get("LimiteCreditoBs") or 0.0)
        dias_credito = int(cli.get("DiasCredito") or 15)
        bloqueado_flag = bool(cli.get("BloqueadoPorMora"))

        sql_mora = '''
            SELECT 
                COALESCE(SUM("SaldoPendiente"), 0) as "SaldoTotalDeuda",
                COALESCE(MAX(CASE 
                    WHEN "SaldoPendiente" > 0 AND "FechaVencimiento" IS NOT NULL AND CURRENT_DATE > "FechaVencimiento"
                    THEN (CURRENT_DATE - "FechaVencimiento")
                    ELSE COALESCE("DiasMora", 0)
                END), 0) as "MaxDiasMora"
            FROM "CuentaCobrar"
            WHERE "IdCliente" = :id_cliente
              AND "SaldoPendiente" > 0.01
              AND "IdEstadoCuentaCobrar" NOT IN (3, 5);
        '''
        res_mora = self.caller.LlamarUnRegistro(sql_mora, {"id_cliente": id_cliente}, commit=False)
        saldo_deuda = float(res_mora.get("SaldoTotalDeuda", 0.0)) if res_mora else 0.0
        max_mora = int(res_mora.get("MaxDiasMora", 0)) if res_mora else 0

        # Bloqueo automático si el cliente registra cuentas vencidas con más de DiasBloqueoMora (default 30 días) o está marcado BloqueadoPorMora
        if max_mora > dias_bloqueo or (bloqueado_flag and saldo_deuda > 0.01):
            motivo = (
                f"Cliente bloqueado por mora: registra cuentas pendientes con {max_mora} días de vencimiento (límite máximo: {dias_bloqueo} días)."
                if max_mora > dias_bloqueo
                else f"Cliente bloqueado por mora vigente (saldo pendiente: Bs. {saldo_deuda:.2f}). Regularice su deuda antes de registrar nuevas ventas."
            )
            return {
                "Bloqueado": True,
                "Motivo": motivo,
                "MaxDiasMora": max_mora,
                "SaldoDeuda": saldo_deuda,
                "LimiteCredito": limite,
                "DiasCredito": dias_credito,
                "DiasBloqueoMora": dias_bloqueo,
            }

        return {
            "Bloqueado": False,
            "Motivo": None,
            "MaxDiasMora": max_mora,
            "SaldoDeuda": saldo_deuda,
            "LimiteCredito": limite,
            "DiasCredito": dias_credito,
            "DiasBloqueoMora": dias_bloqueo,
        }

    # =========================================================================
    # CIERRE DE TURNO Y RENDICIÓN DE CHOFERES (Subagente A - Módulo 3)
    # =========================================================================
    def RegistrarRendicionRuta(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "RendicionRuta" (
                "IdUsuarioRepartidor", "IdAperturaCierreCaja", "IdAsignacionRuta",
                "MontoTotalCobradoRuta", "MontoEfectivoEntregado",
                "MontoTransferenciaReportada", "MontoQrReportado",
                "MontoFaltante", "CantidadMerma", "ObservacionesCierre",
                "EstadoConciliacion", "IdSucursal", "FechaRendicion",
                "SobrantePermaneceEnCamion", "ValorSobranteRevalorizado"
            ) VALUES (
                :IdUsuarioRepartidor, :IdAperturaCierreCaja, :IdAsignacionRuta,
                :MontoTotalCobradoRuta, :MontoEfectivoEntregado,
                :MontoTransferenciaReportada, :MontoQrReportado,
                :MontoFaltante, :CantidadMerma, :ObservacionesCierre,
                :EstadoConciliacion, :IdSucursal, now(),
                :SobrantePermaneceEnCamion, :ValorSobranteRevalorizado
            )
            RETURNING *;
        """
        payload = dict(datos)
        payload.setdefault("IdAperturaCierreCaja", 1)
        payload.setdefault("MontoTotalCobradoRuta", 0.0)
        payload.setdefault("MontoEfectivoEntregado", 0.0)
        payload.setdefault("MontoTransferenciaReportada", 0.0)
        payload.setdefault("MontoQrReportado", 0.0)
        payload.setdefault("MontoFaltante", 0.0)
        payload.setdefault("CantidadMerma", 0.0)
        payload.setdefault("ObservacionesCierre", None)
        payload.setdefault("EstadoConciliacion", "PENDIENTE")
        payload.setdefault("IdSucursal", 1)
        payload.setdefault("SobrantePermaneceEnCamion", True)
        payload.setdefault("ValorSobranteRevalorizado", 0.0)
        return self.caller.LlamarUnRegistro(sql, payload)

    def ObtenerConfigBandeoProducto(self, id_presentacion: int) -> dict | None:
        sql = """
            SELECT pc.* 
            FROM "ProductoConfigComercial" pc
            JOIN "PresentacionProducto" pp ON pc."IdProducto" = pp."IdProducto"
            WHERE pp."IdPresentacion" = :id_presentacion AND pc."EsBandeo" = TRUE;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_presentacion": id_presentacion}, commit=False)

    # =========================================================================
    # GESTIÓN Y APROBACIÓN DE ABONOS QR Y MORA (Subagente B - Módulo 4)
    # =========================================================================
    def RegistrarAbonoChofer(self, datos: dict, id_usuario: int | None = None) -> dict:
        sql = """
            INSERT INTO "AbonoCuentaCobrar" (
                "IdCuentaCobrar", "IdNotaVenta", "IdMetodoPago", "MetodoPago",
                "MontoAbonado", "FechaAbono", "BancoSigla", "Depositante",
                "NumeroReferencia", "IdComprobanteArchivo", "Observacion",
                "IdUsuario", "EstadoAprobacion"
            ) VALUES (
                :IdCuentaCobrar, :IdNotaVenta, :IdMetodoPago, :MetodoPago,
                :MontoAbonado, :FechaAbono, :BancoSigla, :Depositante,
                :NumeroReferencia, :IdComprobanteArchivo, :Observacion,
                :IdUsuario, 'PENDIENTE_APROBACION'
            )
            RETURNING *;
        """
        payload = dict(datos)
        payload["IdUsuario"] = id_usuario
        payload.setdefault("IdNotaVenta", None)
        payload.setdefault("IdMetodoPago", 2 if payload.get("MetodoPago") == "QR" else 1)
        payload.setdefault("MetodoPago", "Efectivo")
        payload.setdefault("BancoSigla", None)
        payload.setdefault("Depositante", None)
        payload.setdefault("NumeroReferencia", None)
        payload.setdefault("IdComprobanteArchivo", None)
        payload.setdefault("Observacion", None)
        payload.setdefault("FechaAbono", "now()")
        return self.caller.LlamarUnRegistro(sql, payload)

    def ListarAbonosPendientes(
        self,
        id_sucursal: int | None = None,
        id_cliente: int | None = None,
        id_chofer: int | None = None,
        metodo_pago: str | None = None,
    ) -> list[dict]:
        where_clauses = ['a."EstadoAprobacion" = \'PENDIENTE_APROBACION\'']
        params = {}
        if id_sucursal:
            where_clauses.append('COALESCE(cxc."IdSucursal", c."IdSucursal", 1) = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        if id_cliente is not None:
            where_clauses.append('cxc."IdCliente" = :id_cliente')
            params["id_cliente"] = id_cliente
        if id_chofer is not None:
            where_clauses.append('a."IdUsuario" = :id_chofer')
            params["id_chofer"] = id_chofer
        if metodo_pago and str(metodo_pago).strip() and str(metodo_pago).upper() != "TODOS":
            mp_low = str(metodo_pago).strip().lower()
            if "qr" in mp_low or "transfer" in mp_low:
                where_clauses.append('(UPPER(COALESCE(a."MetodoPago", \'\')) LIKE \'%QR%\' OR UPPER(COALESCE(a."MetodoPago", \'\')) LIKE \'%TRANSFER%\')')
            else:
                where_clauses.append('a."MetodoPago" ILIKE :metodo_pago')
                params["metodo_pago"] = f"%{metodo_pago.strip()}%"

        where_sql = "WHERE " + " AND ".join(where_clauses)
        sql = f"""
            SELECT 
                a.*,
                cxc."IdCliente" as id_cliente,
                a."IdUsuario" as id_chofer,
                COALESCE(cxc."IdSucursal", c."IdSucursal", 1) as "IdSucursal",
                cxc."NumeroNotaVenta",
                cxc."SaldoPendiente",
                COALESCE(NULLIF(TRIM(c."NombreComercial"), ''), c."RazonSocial") as "ClienteNombre",
                ca."UrlArchivo" as "UrlComprobante",
                ca."FechaSubida" as "FechaSubidaComprobante",
                TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as "ChoferNombre",
                CASE
                    WHEN UPPER(COALESCE(a."MetodoPago", '')) LIKE '%QR%'
                      OR UPPER(COALESCE(a."MetodoPago", '')) LIKE '%TRANSFER%'
                    THEN 'QR / Transferencia'
                    ELSE COALESCE(NULLIF(TRIM(a."MetodoPago"), ''), 'Efectivo')
                END as metodo_pago_normalizado
            FROM "AbonoCuentaCobrar" a
            JOIN "CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
            JOIN "Cliente" c ON cxc."IdCliente" = c."IdCliente"
            LEFT JOIN "ComprobanteArchivo" ca ON a."IdComprobanteArchivo" = ca."IdComprobante"
            LEFT JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario"
            {where_sql}
            ORDER BY
                CASE WHEN UPPER(COALESCE(a."MetodoPago", '')) LIKE '%QR%' OR UPPER(COALESCE(a."MetodoPago", '')) LIKE '%TRANSFER%' OR a."IdComprobanteArchivo" IS NOT NULL THEN 0 ELSE 1 END,
                a."FechaAbono" DESC,
                a."IdAbonoCuentaCobrar" DESC;
        """
        rows = self.caller.LlamarFuncion(sql, params, commit=False)
        for r in rows:
            cid = r.get("IdComprobanteArchivo")
            r["comprobante_url"] = f"/api/cxc/comprobantes/{cid}/imagen" if cid else r.get("UrlComprobante")
        return rows

    def ListarPlanPagos(self, id_cxc: int) -> list[dict]:
        sql = """
            SELECT
                "IdPlanPago",
                "IdCuentaCobrar",
                "NumeroCuota",
                "MontoSugerido",
                "FechaProgramada",
                COALESCE("Pagada", false) as "Pagada",
                COALESCE("MontoPagado", 0) as "MontoPagado",
                "FechaPago",
                "IdAbonoCuentaCobrar"
            FROM public."PlanPago"
            WHERE "IdCuentaCobrar" = :id_cxc
            ORDER BY "NumeroCuota" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"id_cxc": id_cxc}, commit=False)

    def ResolverAbono(self, id_abono: int, aprobado: bool, id_usuario_kevin: int, observacion: str = "") -> dict | None:
        estado_nuevo = "APROBADO" if aprobado else "RECHAZADO"
        sql = """
            UPDATE "AbonoCuentaCobrar"
            SET "EstadoAprobacion" = :estado,
                "AprobadoPor" = :id_kevin,
                "FechaAprobacion" = now(),
                "Observacion" = CASE 
                    WHEN :obs != '' THEN COALESCE("Observacion", '') || ' | ' || :obs
                    ELSE "Observacion"
                END
            WHERE "IdAbonoCuentaCobrar" = :id_abono
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {
            "id_abono": id_abono,
            "estado": estado_nuevo,
            "id_kevin": id_usuario_kevin,
            "obs": observacion
        })
