from sqlalchemy.orm import Session
from app.Repository.DbCaller import DbCaller

class TesoreriaRepository:
    def __init__(self, db: Session):
        self.caller = DbCaller(db)

    # --- Cuentas Bancarias ---
    def ListarCuentasBancarias(self) -> list[dict]:
        sql = """
            SELECT "IdCuentaBancaria", "NombreBanco", "Sigla", "NumeroCuenta", 
                   "TipoCuenta", "Moneda", "SaldoActual", "Activa", "FechaCreacion"
            FROM "CuentaBancariaEmpresa"
            ORDER BY "IdCuentaBancaria" ASC;
        """
        return self.caller.LlamarFuncion(sql, commit=False)

    def ObtenerCuentaBancariaPorId(self, id_cuenta: int) -> dict | None:
        sql = """
            SELECT "IdCuentaBancaria", "NombreBanco", "Sigla", "NumeroCuenta", 
                   "TipoCuenta", "Moneda", "SaldoActual", "Activa", "FechaCreacion"
            FROM "CuentaBancariaEmpresa"
            WHERE "IdCuentaBancaria" = :id_cuenta;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_cuenta": id_cuenta}, commit=False)

    def ObtenerCuentaBancariaPorSigla(self, sigla: str) -> dict | None:
        sql = """
            SELECT "IdCuentaBancaria", "NombreBanco", "Sigla", "NumeroCuenta", 
                   "TipoCuenta", "Moneda", "SaldoActual", "Activa", "FechaCreacion"
            FROM "CuentaBancariaEmpresa"
            WHERE "Sigla" = :sigla;
        """
        return self.caller.LlamarUnRegistro(sql, {"sigla": sigla}, commit=False)

    def CrearCuentaBancaria(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "CuentaBancariaEmpresa" (
                "NombreBanco", "Sigla", "NumeroCuenta", "TipoCuenta", "Moneda", "SaldoActual", "Activa"
            ) VALUES (
                :NombreBanco, :Sigla, :NumeroCuenta, :TipoCuenta, :Moneda, :SaldoActual, :Activa
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, datos)

    def ActualizarSaldoCuentaBancaria(self, id_cuenta: int, delta: float) -> dict | None:
        sql = """
            UPDATE "CuentaBancariaEmpresa"
            SET "SaldoActual" = "SaldoActual" + :delta
            WHERE "IdCuentaBancaria" = :id_cuenta
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_cuenta": id_cuenta, "delta": delta})


    # --- Apertura y Cierre de Caja ---
    def ObtenerCajaAbierta(self, id_caja: int = 1) -> dict | None:
        sql = """
            SELECT ac.*, c."NombreCaja", e."NombreEstado",
                   u1."PrimerNombre" || ' ' || u1."ApellidoPaterno" as "NombreUsuarioApertura"
            FROM "AperturaCierreCaja" ac
            JOIN "Caja" c ON ac."IdCaja" = c."IdCaja"
            JOIN "EstadoAperturaCaja" e ON ac."IdEstadoAperturaCaja" = e."IdEstadoAperturaCaja"
            JOIN "Usuario" u1 ON ac."IdUsuarioApertura" = u1."IdUsuario"
            WHERE ac."IdCaja" = :id_caja AND ac."FechaCierre" IS NULL
            ORDER BY ac."FechaApertura" DESC
            LIMIT 1;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_caja": id_caja}, commit=False)

    def AbrirCaja(self, id_caja: int, id_usuario: int, saldo_inicial: float, observacion: str | None = None) -> dict:
        sql = """
            INSERT INTO "AperturaCierreCaja" (
                "IdCaja", "IdUsuarioApertura", "IdEstadoAperturaCaja", "SaldoInicial", "Observacion"
            ) VALUES (
                :id_caja, :id_usuario, 1, :saldo_inicial, :observacion
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {
            "id_caja": id_caja,
            "id_usuario": id_usuario,
            "saldo_inicial": saldo_inicial,
            "observacion": observacion
        })

    def CerrarCaja(self, id_apertura: int, id_usuario_cierre: int, saldo_real: float,
                   saldo_teorico: float, diferencia: float, numero_arqueo: str | None = None,
                   hora_inicio = None, hora_termino = None, observacion: str | None = None) -> dict:
        id_estado = 2 if diferencia == 0 else 3 # 2=Cerrada, 3=Cerrada con Diferencia
        sql = """
            UPDATE "AperturaCierreCaja"
            SET "IdUsuarioCierre" = :id_usuario,
                "IdEstadoAperturaCaja" = :id_estado,
                "FechaCierre" = now(),
                "SaldoTeorico" = :saldo_teorico,
                "SaldoReal" = :saldo_real,
                "Diferencia" = :diferencia,
                "NumeroArqueo" = :numero_arqueo,
                "HoraInicio" = :hora_inicio,
                "HoraTermino" = :hora_termino,
                "Observacion" = :observacion
            WHERE "IdAperturaCierreCaja" = :id_apertura
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {
            "id_apertura": id_apertura,
            "id_usuario": id_usuario_cierre,
            "id_estado": id_estado,
            "saldo_teorico": saldo_teorico,
            "saldo_real": saldo_real,
            "diferencia": diferencia,
            "numero_arqueo": numero_arqueo,
            "hora_inicio": hora_inicio,
            "hora_termino": hora_termino,
            "observacion": observacion
        })

    def RegistrarDesgloseCortes(self, id_apertura: int, cortes: list[dict]):
        for corte in cortes:
            sql = """
                INSERT INTO "ArqueoCajaDetalle" (
                    "IdAperturaCierreCaja", "TipoEfectivo", "Corte", "Cantidad"
                ) VALUES (
                    :id_apertura, :TipoEfectivo, :Corte, :Cantidad
                );
            """
            self.caller.LlamarFuncion(sql, {
                "id_apertura": id_apertura,
                "TipoEfectivo": corte["TipoEfectivo"],
                "Corte": corte["Corte"],
                "Cantidad": corte["Cantidad"]
            })

    def ObtenerDesgloseCortes(self, id_apertura: int) -> list[dict]:
        sql = """
            SELECT "IdArqueoCajaDetalle", "IdAperturaCierreCaja", "TipoEfectivo", "Corte", "Cantidad", "Subtotal"
            FROM "ArqueoCajaDetalle"
            WHERE "IdAperturaCierreCaja" = :id_apertura
            ORDER BY "Corte" DESC;
        """
        return self.caller.LlamarFuncion(sql, {"id_apertura": id_apertura}, commit=False)


    # --- Categorías de Movimiento de Caja ---
    def ListarCategoriasMovimiento(self, tipo: str | None = None) -> list[dict]:
        where_sql = "WHERE \"TipoMovimiento\" = :tipo" if tipo else ""
        sql = f"""
            SELECT "IdCategoriaMovimientoCaja", "NombreCategoria", "TipoMovimiento", "Descripcion"
            FROM "CategoriaMovimientoCaja"
            {where_sql}
            ORDER BY "TipoMovimiento" DESC, "NombreCategoria" ASC;
        """
        params = {"tipo": tipo} if tipo else {}
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerCategoriaPorId(self, id_categoria: int) -> dict | None:
        sql = """
            SELECT "IdCategoriaMovimientoCaja", "NombreCategoria", "TipoMovimiento", "Descripcion"
            FROM "CategoriaMovimientoCaja"
            WHERE "IdCategoriaMovimientoCaja" = :id_categoria
            LIMIT 1;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_categoria": id_categoria}, commit=False)


    # --- Movimientos de Caja (Libro Diario de Caja) ---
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
        where_clauses = []
        params = {}

        if es_corporativo is True:
            where_clauses.append('m."es_corporativo" = true')
        elif id_sucursal is not None:
            where_clauses.append('m."IdSucursal" = :id_sucursal AND COALESCE(m."es_corporativo", false) = false')
            params["id_sucursal"] = id_sucursal
        elif es_corporativo is False:
            where_clauses.append('COALESCE(m."es_corporativo", false) = false')

        if id_apertura is not None:
            where_clauses.append('m."IdAperturaCierreCaja" = :id_apertura')
            params["id_apertura"] = id_apertura
        if fecha_inicio:
            where_clauses.append('m."FechaMovimiento" >= :fecha_inicio')
            params["fecha_inicio"] = fecha_inicio
        if fecha_fin:
            where_clauses.append('m."FechaMovimiento" < (CAST(:fecha_fin AS DATE) + INTERVAL \'1 day\')')
            params["fecha_fin"] = fecha_fin
        if tipo and str(tipo).upper() != "TODOS":
            where_clauses.append('cat."TipoMovimiento" ILIKE :tipo')
            params["tipo"] = tipo
        if id_cuenta_bancaria is not None:
            where_clauses.append('m."IdCuentaBancaria" = :id_cuenta_bancaria')
            params["id_cuenta_bancaria"] = id_cuenta_bancaria
        if id_cliente is not None:
            where_clauses.append('m.id_cliente = :id_cliente')
            params["id_cliente"] = id_cliente
        if id_chofer is not None:
            where_clauses.append('m.id_chofer = :id_chofer')
            params["id_chofer"] = id_chofer
        if id_usuario is not None:
            where_clauses.append('(m."IdUsuario" = :id_usuario OR m.aprobado_por_id = :id_usuario OR m.id_chofer = :id_usuario)')
            params["id_usuario"] = id_usuario
        if metodo_pago and str(metodo_pago).strip() and str(metodo_pago).upper() != "TODOS":
            mp_low = str(metodo_pago).strip().lower()
            if "qr" in mp_low or "transfer" in mp_low:
                where_clauses.append('(m."MetodoPago" ILIKE \'%qr%\' OR m."MetodoPago" ILIKE \'%transfer%\')')
            else:
                where_clauses.append('m."MetodoPago" ILIKE :metodo_pago')
                params["metodo_pago"] = f"%{metodo_pago.strip()}%"
        if origen_modulo and str(origen_modulo).strip() and str(origen_modulo).upper() != "TODOS":
            where_clauses.append('UPPER(COALESCE(m.origen_modulo, \'\')) = UPPER(:origen_modulo)')
            params["origen_modulo"] = origen_modulo.strip()
        if busqueda and busqueda.strip():
            where_clauses.append("""
                (m."Descripcion" ILIKE :busqueda OR 
                 m."Respaldo" ILIKE :busqueda OR 
                 m."Solicitante" ILIKE :busqueda OR 
                 m."NumeroReferencia" ILIKE :busqueda OR 
                 m."NotaCodigo" ILIKE :busqueda OR 
                 ('MOV-' || CAST(m."IdMovimientoCaja" AS TEXT)) ILIKE :busqueda OR
                 cat."NombreCategoria" ILIKE :busqueda OR
                 COALESCE(cli."RazonSocial", '') ILIKE :busqueda OR
                 COALESCE(cli."NombreComercial", '') ILIKE :busqueda OR
                 COALESCE(ch."PrimerNombre" || ' ' || ch."ApellidoPaterno", '') ILIKE :busqueda OR
                 COALESCE(u."PrimerNombre" || ' ' || u."ApellidoPaterno", '') ILIKE :busqueda OR
                 COALESCE(m.aprobado_por_nombre, '') ILIKE :busqueda OR
                 COALESCE(m.origen_modulo, '') ILIKE :busqueda)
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
                m."IdMovimientoCaja",
                m."IdAperturaCierreCaja",
                m."IdCategoriaMovimientoCaja",
                cat."NombreCategoria",
                cat."TipoMovimiento",
                m."IdUsuario",
                TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as "NombreUsuario",
                m."Monto",
                m."MetodoPago",
                m."NumeroReferencia",
                m."FechaMovimiento",
                m."NotaCodigo",
                m."Solicitante",
                m."Respaldo",
                m."IdCuentaBancaria",
                b."NombreBanco",
                m."Descripcion",
                m."Anulado",
                m."IdSucursal",
                suc.nombre as "NombreSucursal",
                m."es_corporativo",
                m.origen_modulo,
                m.origen_id,
                m.id_cliente,
                COALESCE(NULLIF(TRIM(cli."NombreComercial"), ''), cli."RazonSocial") as "NombreCliente",
                m.id_chofer,
                NULLIF(TRIM(CONCAT(COALESCE(ch."PrimerNombre", ''), ' ', COALESCE(ch."ApellidoPaterno", ''))), '') as "NombreChofer",
                m.aprobado_por_id,
                COALESCE(
                    NULLIF(TRIM(m.aprobado_por_nombre), ''),
                    NULLIF(TRIM(CONCAT(COALESCE(uap."PrimerNombre", ''), ' ', COALESCE(uap."ApellidoPaterno", ''))), '')
                ) as aprobado_por_nombre,
                m.id_comprobante_archivo,
                comp."UrlArchivo" as "UrlComprobante",
                m.detalle_json,
                COUNT(*) OVER() as total_count
            FROM "MovimientoCaja" m
            JOIN "CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            LEFT JOIN "AperturaCierreCaja" ac ON m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
            LEFT JOIN "Caja" c ON ac."IdCaja" = c."IdCaja"
            LEFT JOIN "Usuario" u ON m."IdUsuario" = u."IdUsuario"
            LEFT JOIN "Usuario" ch ON m.id_chofer = ch."IdUsuario"
            LEFT JOIN "Usuario" uap ON m.aprobado_por_id = uap."IdUsuario"
            LEFT JOIN "Cliente" cli ON m.id_cliente = cli."IdCliente"
            LEFT JOIN "CuentaBancariaEmpresa" b ON m."IdCuentaBancaria" = b."IdCuentaBancaria"
            LEFT JOIN "ComprobanteArchivo" comp ON m.id_comprobante_archivo = comp."IdComprobante"
            LEFT JOIN public.sucursales suc ON m."IdSucursal" = suc.id
            {where_sql}
            ORDER BY m."FechaMovimiento" DESC, m."IdMovimientoCaja" DESC
            {limit_sql};
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerMovimientoCajaDetalle(self, id_movimiento: int) -> dict | None:
        sql = """
            SELECT 
                m.*,
                cat."NombreCategoria",
                cat."TipoMovimiento",
                TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as "NombreUsuario",
                COALESCE(NULLIF(TRIM(cli."NombreComercial"), ''), cli."RazonSocial") as "NombreCliente",
                cli."NitCi" as "NitCliente",
                cli."Telefono" as "TelefonoCliente",
                NULLIF(TRIM(CONCAT(COALESCE(ch."PrimerNombre", ''), ' ', COALESCE(ch."ApellidoPaterno", ''))), '') as "NombreChofer",
                COALESCE(
                    NULLIF(TRIM(m.aprobado_por_nombre), ''),
                    NULLIF(TRIM(CONCAT(COALESCE(uap."PrimerNombre", ''), ' ', COALESCE(uap."ApellidoPaterno", ''))), '')
                ) as aprobado_por_nombre,
                b."NombreBanco",
                b."NumeroCuenta",
                comp."UrlArchivo" as "UrlComprobante",
                suc.nombre as "NombreSucursal",
                c."NombreCaja"
            FROM "MovimientoCaja" m
            JOIN "CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            LEFT JOIN "AperturaCierreCaja" ac ON m."IdAperturaCierreCaja" = ac."IdAperturaCierreCaja"
            LEFT JOIN "Caja" c ON ac."IdCaja" = c."IdCaja"
            LEFT JOIN "Usuario" u ON m."IdUsuario" = u."IdUsuario"
            LEFT JOIN "Usuario" ch ON m.id_chofer = ch."IdUsuario"
            LEFT JOIN "Usuario" uap ON m.aprobado_por_id = uap."IdUsuario"
            LEFT JOIN "Cliente" cli ON m.id_cliente = cli."IdCliente"
            LEFT JOIN "CuentaBancariaEmpresa" b ON m."IdCuentaBancaria" = b."IdCuentaBancaria"
            LEFT JOIN "ComprobanteArchivo" comp ON m.id_comprobante_archivo = comp."IdComprobante"
            LEFT JOIN public.sucursales suc ON m."IdSucursal" = suc.id
            WHERE m."IdMovimientoCaja" = :id_mov;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_mov": id_movimiento}, commit=False)

    def CrearMovimientoCaja(self, datos: dict, id_usuario: int | None = None) -> dict:
        sql = """
            INSERT INTO "MovimientoCaja" (
                "IdAperturaCierreCaja", "IdCategoriaMovimientoCaja", "IdUsuario",
                "Monto", "MetodoPago", "NumeroReferencia", "NotaCodigo",
                "Solicitante", "Respaldo", "IdCuentaBancaria", "Descripcion",
                "IdSucursal", "es_corporativo"
            ) VALUES (
                :IdAperturaCierreCaja, :IdCategoriaMovimientoCaja, :IdUsuario,
                :Monto, :MetodoPago, :NumeroReferencia, :NotaCodigo,
                :Solicitante, :Respaldo, :IdCuentaBancaria, :Descripcion,
                :IdSucursal, :es_corporativo
            )
            RETURNING *;
        """
        payload = dict(datos)
        payload["IdUsuario"] = id_usuario
        payload.setdefault("IdSucursal", None)
        payload.setdefault("es_corporativo", False)
        return self.caller.LlamarUnRegistro(sql, payload)

    def ObtenerTotalesCaja(self, id_apertura: int) -> dict:
        sql = """
            SELECT 
                COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Ingreso' AND NOT m."Anulado" THEN m."Monto" ELSE 0 END), 0) as "TotalIngresos",
                COALESCE(SUM(CASE WHEN cat."TipoMovimiento" = 'Egreso' AND NOT m."Anulado" THEN m."Monto" ELSE 0 END), 0) as "TotalEgresos"
            FROM "MovimientoCaja" m
            JOIN "CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE m."IdAperturaCierreCaja" = :id_apertura;
        """
        res = self.caller.LlamarUnRegistro(sql, {"id_apertura": id_apertura}, commit=False)
        return res or {"TotalIngresos": 0.0, "TotalEgresos": 0.0}

    def ObtenerResumenAperturaSQL(self, id_apertura: int) -> dict:
        sql = """
            SELECT
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Ingreso' AND NOT m."Anulado"
                ), 0) AS "TotalIngresos",
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Egreso' AND NOT m."Anulado"
                ), 0) AS "TotalEgresos",
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Ingreso'
                      AND (LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%repart%'
                           OR LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%cobran%')
                ), 0) AS "IngresosPorRepartidores",
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Ingreso'
                      AND (LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%extra%'
                           OR LOWER(COALESCE(cat."NombreCategoria", '')) LIKE '%recicla%')
                ), 0) AS "IngresosExtraordinarios",
                COALESCE(SUM(m."Monto") FILTER (
                    WHERE cat."TipoMovimiento" = 'Egreso'
                ), 0) AS "EgresosOperativos",
                COUNT(m."IdMovimientoCaja") AS "CantidadTransacciones"
            FROM "MovimientoCaja" m
            JOIN "CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE m."IdAperturaCierreCaja" = :id_apertura;
        """
        res = self.caller.LlamarUnRegistro(sql, {"id_apertura": id_apertura}, commit=False)
        return res or {
            "TotalIngresos": 0.0,
            "TotalEgresos": 0.0,
            "IngresosPorRepartidores": 0.0,
            "IngresosExtraordinarios": 0.0,
            "EgresosOperativos": 0.0,
            "CantidadTransacciones": 0,
        }


    def ObtenerMovimientoCajaPorId(self, id_movimiento: int) -> dict | None:
        sql = """
            SELECT m.*, cat."TipoMovimiento", cat."NombreCategoria"
            FROM "MovimientoCaja" m
            JOIN "CategoriaMovimientoCaja" cat ON m."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE m."IdMovimientoCaja" = :id_mov;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_mov": id_movimiento}, commit=False)

    def AnularMovimientoCaja(self, id_movimiento: int, id_usuario: int | None, motivo: str = "") -> dict | None:
        sql = """
            UPDATE "MovimientoCaja"
            SET "Anulado" = true,
                "Descripcion" = COALESCE("Descripcion", '') || ' [ANULADO: ' || :motivo || ']'
            WHERE "IdMovimientoCaja" = :id_mov
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {
            "id_mov": id_movimiento,
            "motivo": motivo or "Anulación solicitada por administración"
        })

    def RegistrarAuditLog(self, id_usuario: int | None, accion: str, tabla: str, id_registro: str, detalle: str):
        try:
            sql = """
                INSERT INTO "AuditLog" (
                    "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora"
                ) VALUES (
                    :id_u, :acc, :tabla, :id_reg, :det, now()
                );
            """
            self.caller.LlamarFuncion(sql, {
                "id_u": id_usuario,
                "acc": accion,
                "tabla": tabla,
                "id_reg": id_registro,
                "det": detalle
            })
        except Exception as e:
            print(f"Error al registrar log de auditoría: {e}")

    # --- Solicitudes de Caja Chica ---
    def ListarSolicitudesCajaChica(self, estado: str | None = None, fecha_inicio = None,
                                   fecha_fin = None, id_sucursal: int | None = None,
                                   busqueda: str | None = None, limit: int | None = None,
                                   offset: int | None = None,
                                   id_usuario_solicitante: int | None = None) -> list[dict]:
        where_clauses = []
        params = {}
        if estado and str(estado).upper() != "TODOS":
            where_clauses.append('s."Estado" ILIKE :estado')
            params["estado"] = f"%{estado}%"
        if fecha_inicio:
            where_clauses.append('s."FechaSolicitud" >= :fecha_inicio')
            params["fecha_inicio"] = fecha_inicio
        if fecha_fin:
            where_clauses.append('s."FechaSolicitud" <= :fecha_fin')
            params["fecha_fin"] = fecha_fin
        if id_sucursal:
            where_clauses.append('COALESCE(s."IdSucursal", 1) = :id_s')
            params["id_s"] = id_sucursal
        if id_usuario_solicitante is not None:
            where_clauses.append('s.id_usuario_solicitante = :id_usr_sol')
            params["id_usr_sol"] = id_usuario_solicitante
        if busqueda and busqueda.strip():
            where_clauses.append("""
                (s."CodigoSolicitud" ILIKE :busqueda OR 
                 s."NombreSolicitante" ILIKE :busqueda OR 
                 s."CargoSolicitante" ILIKE :busqueda OR 
                 s."DestinoJustificacion" ILIKE :busqueda OR
                 COALESCE(us."PrimerNombre" || ' ' || us."ApellidoPaterno", '') ILIKE :busqueda)
            """)
            params["busqueda"] = f"%{busqueda.strip()}%"

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        limit_sql = ""
        if limit is not None:
            limit_sql = "LIMIT :limit OFFSET :offset"
            params["limit"] = limit
            params["offset"] = offset or 0

        sql = f"""
            SELECT s.*, c."NombreCaja", cat."NombreCategoria",
                   comp."UrlArchivo" as "UrlComprobante",
                   COALESCE(s."AprobacionGerencia", 'APROBADO') as "AprobacionGerencia",
                   s."MontoEntregado", s."MontoGastoReal", s."MontoReintegro",
                   s.id_usuario_solicitante,
                   NULLIF(TRIM(CONCAT(COALESCE(us."PrimerNombre", ''), ' ', COALESCE(us."ApellidoPaterno", ''))), '') as "NombreEmpleadoSolicitante",
                   COUNT(*) OVER() as total_count
            FROM "SolicitudCajaChica" s
            LEFT JOIN "Caja" c ON s."IdCaja" = c."IdCaja"
            LEFT JOIN "CategoriaMovimientoCaja" cat ON s."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            LEFT JOIN "ComprobanteArchivo" comp ON s."IdComprobanteArchivo" = comp."IdComprobante"
            LEFT JOIN "Usuario" us ON s.id_usuario_solicitante = us."IdUsuario"
            {where_sql}
            ORDER BY s."FechaSolicitud" DESC, s."IdSolicitudCajaChica" DESC
            {limit_sql};
        """
        solicitudes = self.caller.LlamarFuncion(sql, params, commit=False)
        if not solicitudes:
            return []

        ids = [s["IdSolicitudCajaChica"] for s in solicitudes if s.get("IdSolicitudCajaChica")]
        detalles_por_solicitud = {}
        if ids:
            sql_detalles = """
                SELECT * FROM "DetalleGastoCajaChica"
                WHERE "solicitud_id" = ANY(:ids)
                ORDER BY "id" ASC;
            """
            detalles = self.caller.LlamarFuncion(sql_detalles, {"ids": ids}, commit=False)
            for d in detalles:
                sid = d.get("solicitud_id")
                if sid not in detalles_por_solicitud:
                    detalles_por_solicitud[sid] = []
                detalles_por_solicitud[sid].append(d)

        for s in solicitudes:
            s["DetallesGasto"] = detalles_por_solicitud.get(s.get("IdSolicitudCajaChica"), [])

        return solicitudes

    def ObtenerSolicitudCajaChicaPorId(self, id_solicitud: int) -> dict | None:
        sql = """
            SELECT s.*, c."NombreCaja", cat."NombreCategoria",
                   comp."UrlArchivo" as "UrlComprobante",
                   COALESCE(s."AprobacionGerencia", 'APROBADO') as "AprobacionGerencia",
                   s."MontoEntregado", s."MontoGastoReal", s."MontoReintegro",
                   s.id_usuario_solicitante,
                   NULLIF(TRIM(CONCAT(COALESCE(us."PrimerNombre", ''), ' ', COALESCE(us."ApellidoPaterno", ''))), '') as "NombreEmpleadoSolicitante"
            FROM "SolicitudCajaChica" s
            LEFT JOIN "Caja" c ON s."IdCaja" = c."IdCaja"
            LEFT JOIN "CategoriaMovimientoCaja" cat ON s."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            LEFT JOIN "ComprobanteArchivo" comp ON s."IdComprobanteArchivo" = comp."IdComprobante"
            LEFT JOIN "Usuario" us ON s.id_usuario_solicitante = us."IdUsuario"
            WHERE s."IdSolicitudCajaChica" = :id_solicitud;
        """
        sol = self.caller.LlamarUnRegistro(sql, {"id_solicitud": id_solicitud}, commit=False)
        if sol:
            sol["DetallesGasto"] = self.ListarDetallesGastoCajaChica(id_solicitud)
        return sol

    def GenerarCodigoSolicitud(self, fecha_solicitud) -> str:
        # Generar formato SC + YYMM + Correlativo de 2 dígitos, ej: SC260801
        anio_mes = fecha_solicitud.strftime("%y%m")
        prefijo = f"SC{anio_mes}"
        sql = """
            SELECT "CodigoSolicitud" 
            FROM "SolicitudCajaChica"
            WHERE "CodigoSolicitud" LIKE :patron
            ORDER BY "CodigoSolicitud" DESC
            LIMIT 1;
        """
        ultimo = self.caller.LlamarUnRegistro(sql, {"patron": f"{prefijo}%"}, commit=False)
        if ultimo and ultimo.get("CodigoSolicitud"):
            try:
                num = int(ultimo["CodigoSolicitud"][-2:]) + 1
                return f"{prefijo}{num:02d}"
            except Exception:
                pass
        return f"{prefijo}01"

    def CrearSolicitudCajaChica(self, datos: dict) -> dict:
        payload = dict(datos)
        payload.setdefault("IdSucursal", 1)
        payload.setdefault("AprobacionGerencia", "APROBADO")
        payload.setdefault("Estado", "ENTREGADO")
        payload.setdefault("MontoEntregado", payload.get("MontoSolicitado"))
        payload.setdefault("id_usuario_solicitante", None)
        payload.setdefault("IdCategoriaMovimientoCaja", None)
        payload.setdefault("RespaldoDoc", None)
        payload.setdefault("NombreEntregadoPor", None)
        payload.setdefault("NombreAprobadoPor", "ADMINISTRACION")
        payload.setdefault("CargoSolicitante", "Personal")

        sql = """
            INSERT INTO "SolicitudCajaChica" (
                "CodigoSolicitud", "IdCaja", "IdSucursal", "FechaSolicitud", "NombreSolicitante",
                "CargoSolicitante", "MontoSolicitado", "MontoEntregado", "DestinoJustificacion",
                "NombreEntregadoPor", "NombreAprobadoPor", "Estado",
                "AprobacionGerencia", "IdCategoriaMovimientoCaja", "RespaldoDoc",
                id_usuario_solicitante
            ) VALUES (
                :CodigoSolicitud, :IdCaja, :IdSucursal, :FechaSolicitud, :NombreSolicitante,
                :CargoSolicitante, :MontoSolicitado, :MontoEntregado, :DestinoJustificacion,
                :NombreEntregadoPor, :NombreAprobadoPor, :Estado,
                :AprobacionGerencia, :IdCategoriaMovimientoCaja, :RespaldoDoc,
                :id_usuario_solicitante
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, payload)

    def InsertarDetalleGastoCajaChica(self, solicitud_id: int, concepto: str, nro_factura: str | None, proveedor: str | None, monto: float) -> dict:
        sql = """
            INSERT INTO "DetalleGastoCajaChica" (
                "solicitud_id", "concepto", "nro_factura", "proveedor", "monto", "created_at"
            ) VALUES (
                :solicitud_id, :concepto, :nro_factura, :proveedor, :monto, NOW()
            ) RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, {
            "solicitud_id": solicitud_id,
            "concepto": concepto,
            "nro_factura": nro_factura,
            "proveedor": proveedor,
            "monto": monto
        })

    def ListarDetallesGastoCajaChica(self, solicitud_id: int) -> list[dict]:
        sql = """
            SELECT * FROM "DetalleGastoCajaChica"
            WHERE "solicitud_id" = :solicitud_id
            ORDER BY "id" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"solicitud_id": solicitud_id}, commit=False)

    def ListarPendientesAprobacionGerencia(self, id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where_sucursal = ""
        if id_sucursal:
            where_sucursal = 'AND COALESCE(s."IdSucursal", 1) = :id_s'
            params["id_s"] = id_sucursal

        sql = f"""
            SELECT s.*, c."NombreCaja", comp."UrlArchivo" as "UrlComprobante",
                   COALESCE(s."AprobacionGerencia", 'PENDIENTE') as "AprobacionGerencia"
            FROM "SolicitudCajaChica" s
            JOIN "Caja" c ON s."IdCaja" = c."IdCaja"
            LEFT JOIN "ComprobanteArchivo" comp ON s."IdComprobanteArchivo" = comp."IdComprobante"
            WHERE s."Estado" = 'RENDIDO' AND COALESCE(s."AprobacionGerencia", 'PENDIENTE') = 'PENDIENTE'
            {where_sucursal}
            ORDER BY s."FechaSolicitud" DESC;
        """
        solicitudes = self.caller.LlamarFuncion(sql, params, commit=False)
        if not solicitudes:
            return []

        ids = [s["IdSolicitudCajaChica"] for s in solicitudes if s.get("IdSolicitudCajaChica")]
        detalles_por_solicitud = {}
        if ids:
            sql_detalles = """
                SELECT * FROM "DetalleGastoCajaChica"
                WHERE "solicitud_id" = ANY(:ids)
                ORDER BY "id" ASC;
            """
            detalles = self.caller.LlamarFuncion(sql_detalles, {"ids": ids}, commit=False)
            for d in detalles:
                sid = d.get("solicitud_id")
                if sid not in detalles_por_solicitud:
                    detalles_por_solicitud[sid] = []
                detalles_por_solicitud[sid].append(d)

        for s in solicitudes:
            s["DetallesGasto"] = detalles_por_solicitud.get(s.get("IdSolicitudCajaChica"), [])

        return solicitudes

    def ActualizarSolicitudCajaChica(self, id_solicitud: int, datos: dict) -> dict | None:
        set_clauses = [f'"{k}" = :{k}' for k in datos.keys()]
        sql = f"""
            UPDATE "SolicitudCajaChica"
            SET {", ".join(set_clauses)}
            WHERE "IdSolicitudCajaChica" = :id_solicitud
            RETURNING *;
        """
        params = dict(datos)
        params["id_solicitud"] = id_solicitud
        return self.caller.LlamarUnRegistro(sql, params)
