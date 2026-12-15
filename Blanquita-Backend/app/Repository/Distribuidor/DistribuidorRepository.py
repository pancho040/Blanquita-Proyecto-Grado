import json
from datetime import date
from typing import Optional, List, Dict, Any
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Repository.DbCaller import DbCaller


class DistribuidorRepository:
    def __init__(self, db: Session):
        self.db = db
        self.caller = DbCaller(db)

    def ObtenerNombreUsuarioPorId(self, id_usuario: int) -> str:
        row = self.caller.LlamarUnRegistro(
            """
                SELECT NULLIF(TRIM(CONCAT(COALESCE("PrimerNombre", ''), ' ', COALESCE("ApellidoPaterno", ''))), '') AS nombre
                FROM public."Usuario"
                WHERE "IdUsuario" = :uid
                LIMIT 1;
            """,
            {"uid": id_usuario},
            commit=False,
        )
        return (row.get("nombre") if row else None) or f"Usuario #{id_usuario}"

    def ListarDistribuidores(self, activo: Optional[bool] = None) -> List[Dict]:
        where = 'WHERE d."activo" = :activo' if activo is not None else ''
        params = {"activo": activo} if activo is not None else {}
        sql = f"""
            SELECT d.*, TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))) as "NombreUsuario"
            FROM "distribuidores_externos" d
            LEFT JOIN "Usuario" u ON d."id_usuario" = u."IdUsuario"
            {where}
            ORDER BY d."ciudad" ASC, d."nombre_comercial" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerDistribuidorPorId(self, distribuidor_id: int) -> Optional[Dict]:
        sql = 'SELECT * FROM "distribuidores_externos" WHERE "id" = :id;'
        return self.caller.LlamarUnRegistro(sql, {"id": distribuidor_id}, commit=False)

    def ObtenerDistribuidorPorUsuarioId(self, usuario_id: int) -> Optional[Dict]:
        sql = 'SELECT * FROM "distribuidores_externos" WHERE "id_usuario" = :uid;'
        return self.caller.LlamarUnRegistro(sql, {"uid": usuario_id}, commit=False)

    def CrearPedido(
        self,
        codigo_pedido: str,
        distribuidor_id: int,
        monto_total: float,
        obs_distribuidor: Optional[str] = None,
        tipo_pago: str = "CONTADO",
        numero_cuotas: int = 1,
    ) -> Dict:
        tipo_norm = (tipo_pago or "CONTADO").strip().upper()
        if tipo_norm not in ("CONTADO", "CUOTAS"):
            tipo_norm = "CONTADO"
        cuotas_norm = 1 if tipo_norm == "CONTADO" else max(1, int(numero_cuotas or 1))

        sql = """
            INSERT INTO "pedidos_distribuidores" (
                "codigo_pedido", "distribuidor_id", "monto_total", "observacion_distribuidor",
                "estado", tipo_pago, numero_cuotas, monto_pagado, saldo_pendiente
            ) VALUES (
                :cod, :dist_id, :monto, :obs,
                'PENDIENTE_REVISION', :tipo_pago, :numero_cuotas, 0, :monto
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(
            sql,
            {
                "cod": codigo_pedido,
                "dist_id": distribuidor_id,
                "monto": monto_total,
                "obs": obs_distribuidor,
                "tipo_pago": tipo_norm,
                "numero_cuotas": cuotas_norm,
            },
            commit=False,
        )

    def CrearDetallePedido(self, pedido_id: int, presentacion_id: int, cantidad: float, precio_u: float, subtotal: float) -> Dict:
        sql = """
            INSERT INTO "detalles_pedido_distribuidor" (
                "pedido_id", "presentacion_id", "cantidad_solicitada", "cantidad_aprobada", "precio_unitario", "subtotal"
            ) VALUES (
                :pid, :pres_id, :cant, :cant, :precio, :subtotal
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(
            sql,
            {
                "pid": pedido_id,
                "pres_id": presentacion_id,
                "cant": cantidad,
                "precio": precio_u,
                "subtotal": subtotal,
            },
            commit=False,
        )

    def ListarPedidos(
        self,
        distribuidor_id: Optional[int] = None,
        estado: Optional[str] = None,
        tipo_pago: Optional[str] = None,
        fecha_desde: Optional[date] = None,
        fecha_hasta: Optional[date] = None,
        busqueda: Optional[str] = None,
    ) -> List[Dict]:
        where_clauses = []
        params: Dict[str, Any] = {}

        if distribuidor_id is not None:
            where_clauses.append('p."distribuidor_id" = :dist_id')
            params["dist_id"] = distribuidor_id
        if estado and estado.strip().upper() not in ("", "TODOS", "ALL"):
            where_clauses.append('p."estado" = :estado')
            params["estado"] = estado.strip().upper()
        if tipo_pago and tipo_pago.strip().upper() not in ("", "TODOS", "ALL"):
            where_clauses.append("UPPER(COALESCE(p.tipo_pago, 'CONTADO')) = :tipo_pago")
            params["tipo_pago"] = tipo_pago.strip().upper()
        if fecha_desde is not None:
            where_clauses.append('COALESCE(p."fecha_pedido", p."created_at")::date >= :fecha_desde')
            params["fecha_desde"] = fecha_desde
        if fecha_hasta is not None:
            where_clauses.append('COALESCE(p."fecha_pedido", p."created_at")::date <= :fecha_hasta')
            params["fecha_hasta"] = fecha_hasta
        if busqueda and busqueda.strip():
            where_clauses.append(
                """(
                    p."codigo_pedido" ILIKE :busqueda
                    OR d."nombre_comercial" ILIKE :busqueda
                    OR COALESCE(d."ciudad", '') ILIKE :busqueda
                    OR COALESCE(p."observacion_distribuidor", '') ILIKE :busqueda
                    OR COALESCE(p."observacion_kevin", '') ILIKE :busqueda
                )"""
            )
            params["busqueda"] = f"%{busqueda.strip()}%"

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""
        sql = f"""
            SELECT 
                p.*,
                COALESCE(p.tipo_pago, 'CONTADO') as tipo_pago,
                COALESCE(p.numero_cuotas, 1) as numero_cuotas,
                COALESCE(p.monto_pagado, 0) as monto_pagado,
                COALESCE(p.saldo_pendiente, GREATEST(COALESCE(p."monto_total", 0) - COALESCE(p.monto_pagado, 0), 0)) as saldo_pendiente,
                d."nombre_comercial" as "nombre_distribuidor",
                d."ciudad",
                ca."UrlArchivo" as "url_comprobante"
            FROM "pedidos_distribuidores" p
            JOIN "distribuidores_externos" d ON p."distribuidor_id" = d."id"
            LEFT JOIN "ComprobanteArchivo" ca ON p."id_comprobante_archivo" = ca."IdComprobante"
            {where_sql}
            ORDER BY p."fecha_pedido" DESC, p."id" DESC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerPedidoPorId(self, pedido_id: int) -> Optional[Dict]:
        sql = """
            SELECT 
                p.*,
                COALESCE(p.tipo_pago, 'CONTADO') as tipo_pago,
                COALESCE(p.numero_cuotas, 1) as numero_cuotas,
                COALESCE(p.monto_pagado, 0) as monto_pagado,
                COALESCE(p.saldo_pendiente, GREATEST(COALESCE(p."monto_total", 0) - COALESCE(p.monto_pagado, 0), 0)) as saldo_pendiente,
                d."nombre_comercial" as "nombre_distribuidor",
                d."ciudad",
                ca."UrlArchivo" as "url_comprobante"
            FROM "pedidos_distribuidores" p
            JOIN "distribuidores_externos" d ON p."distribuidor_id" = d."id"
            LEFT JOIN "ComprobanteArchivo" ca ON p."id_comprobante_archivo" = ca."IdComprobante"
            WHERE p."id" = :id;
        """
        return self.caller.LlamarUnRegistro(sql, {"id": pedido_id}, commit=False)

    def ListarDetallesPedido(self, pedido_id: int) -> List[Dict]:
        sql = """
            SELECT 
                dp.*,
                COALESCE(p."NombreProducto" || ' (' || pp."CodigoPresentacion" || ')', pp."TipoContenedor", 'Producto') as "nombre_producto"
            FROM "detalles_pedido_distribuidor" dp
            LEFT JOIN "PresentacionProducto" pp ON dp."presentacion_id" = pp."IdPresentacion"
            LEFT JOIN "Producto" p ON pp."IdProducto" = p."IdProducto"
            WHERE dp."pedido_id" = :pid
            ORDER BY dp."id" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"pid": pedido_id}, commit=False)

    def ListarDetallesPedidosBatch(self, pedido_ids: List[int]) -> Dict[int, List[Dict]]:
        if not pedido_ids:
            return {}
        sql = """
            SELECT 
                dp.*,
                COALESCE(p."NombreProducto" || ' (' || pp."CodigoPresentacion" || ')', pp."TipoContenedor", 'Producto') as "nombre_producto"
            FROM "detalles_pedido_distribuidor" dp
            LEFT JOIN "PresentacionProducto" pp ON dp."presentacion_id" = pp."IdPresentacion"
            LEFT JOIN "Producto" p ON pp."IdProducto" = p."IdProducto"
            WHERE dp."pedido_id" = ANY(:pids)
            ORDER BY dp."pedido_id" ASC, dp."id" ASC;
        """
        filas = self.caller.LlamarFuncion(sql, {"pids": pedido_ids}, commit=False)
        mapa: Dict[int, List[Dict]] = {pid: [] for pid in pedido_ids}
        for f in filas:
            pid = f["pedido_id"]
            if pid in mapa:
                mapa[pid].append(f)
        return mapa

    def ListarPagosPedido(self, pedido_id: int) -> List[Dict]:
        sql = """
            SELECT
                pg.id,
                pg.pedido_id,
                pg.monto,
                pg.metodo_pago,
                pg.numero_referencia,
                pg.id_comprobante_archivo,
                ca."UrlArchivo" as url_comprobante,
                pg.id_movimiento_caja,
                pg.registrado_por_id,
                COALESCE(
                    pg.registrado_por_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), '')
                ) as registrado_por_nombre,
                pg.fecha_pago,
                pg.observacion
            FROM public.pagos_distribuidores pg
            LEFT JOIN public."ComprobanteArchivo" ca ON pg.id_comprobante_archivo = ca."IdComprobante"
            LEFT JOIN public."Usuario" u ON pg.registrado_por_id = u."IdUsuario"
            WHERE pg.pedido_id = :pid
            ORDER BY pg.fecha_pago DESC, pg.id DESC;
        """
        return self.caller.LlamarFuncion(sql, {"pid": pedido_id}, commit=False)

    def ListarPagosPedidosBatch(self, pedido_ids: List[int]) -> Dict[int, List[Dict]]:
        if not pedido_ids:
            return {}
        sql = """
            SELECT
                pg.id,
                pg.pedido_id,
                pg.monto,
                pg.metodo_pago,
                pg.numero_referencia,
                pg.id_comprobante_archivo,
                ca."UrlArchivo" as url_comprobante,
                pg.id_movimiento_caja,
                pg.registrado_por_id,
                COALESCE(
                    pg.registrado_por_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), '')
                ) as registrado_por_nombre,
                pg.fecha_pago,
                pg.observacion
            FROM public.pagos_distribuidores pg
            LEFT JOIN public."ComprobanteArchivo" ca ON pg.id_comprobante_archivo = ca."IdComprobante"
            LEFT JOIN public."Usuario" u ON pg.registrado_por_id = u."IdUsuario"
            WHERE pg.pedido_id = ANY(:pids)
            ORDER BY pg.fecha_pago DESC, pg.id DESC;
        """
        filas = self.caller.LlamarFuncion(sql, {"pids": pedido_ids}, commit=False)
        mapa: Dict[int, List[Dict]] = {pid: [] for pid in pedido_ids}
        for f in filas:
            pid = f["pedido_id"]
            if pid in mapa:
                mapa[pid].append(f)
        return mapa

    def ObtenerAperturaCajaAbiertaSucursal(self, id_sucursal: int = 1) -> Optional[int]:
        row = self.caller.LlamarUnRegistro(
            """
                SELECT ac."IdAperturaCierreCaja"
                FROM public."AperturaCierreCaja" ac
                JOIN public."Caja" c ON ac."IdCaja" = c."IdCaja"
                WHERE ac."IdEstadoAperturaCaja" = 1
                  AND COALESCE(c."IdSucursal", 1) = :sid
                ORDER BY ac."IdAperturaCierreCaja" DESC
                LIMIT 1;
            """,
            {"sid": id_sucursal},
            commit=False,
        )
        return int(row["IdAperturaCierreCaja"]) if row and row.get("IdAperturaCierreCaja") else None

    def ObtenerCategoriaIngresoCaja(self, es_cuota: bool = False) -> int:
        preferida = 2 if es_cuota else 1
        row = self.caller.LlamarUnRegistro(
            """
                SELECT "IdCategoriaMovimientoCaja"
                FROM public."CategoriaMovimientoCaja"
                WHERE "IdCategoriaMovimientoCaja" = :pref
                  AND LOWER(COALESCE("TipoMovimiento", '')) = 'ingreso'
                LIMIT 1;
            """,
            {"pref": preferida},
            commit=False,
        )
        if row and row.get("IdCategoriaMovimientoCaja"):
            return int(row["IdCategoriaMovimientoCaja"])
        fallback = self.caller.LlamarUnRegistro(
            """
                SELECT "IdCategoriaMovimientoCaja"
                FROM public."CategoriaMovimientoCaja"
                WHERE LOWER(COALESCE("TipoMovimiento", '')) = 'ingreso'
                ORDER BY "IdCategoriaMovimientoCaja" ASC
                LIMIT 1;
            """,
            {},
            commit=False,
        )
        return int(fallback["IdCategoriaMovimientoCaja"]) if fallback else 1

    def InsertarMovimientoCajaDistribuidor(
        self,
        id_usuario: int,
        usuario_nombre: str,
        monto: float,
        metodo_pago: str,
        descripcion: str,
        origen_id: int,
        numero_referencia: Optional[str] = None,
        id_comprobante_archivo: Optional[int] = None,
        nota_codigo: Optional[str] = None,
        solicitante: Optional[str] = None,
        es_cuota: bool = False,
        detalle_json: Optional[Dict[str, Any]] = None,
    ) -> int:
        id_apertura = self.ObtenerAperturaCajaAbiertaSucursal(1)
        id_categoria = self.ObtenerCategoriaIngresoCaja(es_cuota=es_cuota)
        sql = """
            INSERT INTO public."MovimientoCaja" (
                "IdAperturaCierreCaja",
                "IdCategoriaMovimientoCaja",
                "IdUsuario",
                "Monto",
                "MetodoPago",
                "NumeroReferencia",
                "FechaMovimiento",
                "Descripcion",
                "Anulado",
                "NotaCodigo",
                "Solicitante",
                "IdSucursal",
                "es_corporativo",
                origen_modulo,
                origen_id,
                aprobado_por_id,
                aprobado_por_nombre,
                id_comprobante_archivo,
                detalle_json
            ) VALUES (
                :id_apertura,
                :id_categoria,
                :id_usuario,
                :monto,
                :metodo_pago,
                :numero_referencia,
                NOW(),
                :descripcion,
                FALSE,
                :nota_codigo,
                :solicitante,
                1,
                TRUE,
                'DISTRIBUIDOR',
                :origen_id,
                :aprobado_por_id,
                :aprobado_por_nombre,
                :id_comprobante_archivo,
                CAST(:detalle_json AS jsonb)
            )
            RETURNING "IdMovimientoCaja";
        """
        row = self.caller.LlamarUnRegistro(
            sql,
            {
                "id_apertura": id_apertura,
                "id_categoria": id_categoria,
                "id_usuario": id_usuario,
                "monto": monto,
                "metodo_pago": metodo_pago,
                "numero_referencia": numero_referencia,
                "descripcion": descripcion,
                "nota_codigo": nota_codigo,
                "solicitante": solicitante,
                "origen_id": origen_id,
                "aprobado_por_id": id_usuario,
                "aprobado_por_nombre": usuario_nombre,
                "id_comprobante_archivo": id_comprobante_archivo,
                "detalle_json": json.dumps(detalle_json or {}, default=str),
            },
            commit=False,
        )
        return int(row["IdMovimientoCaja"])

    def RegistrarPagoPedido(
        self,
        pedido_id: int,
        monto: float,
        metodo_pago: str,
        numero_referencia: Optional[str],
        id_comprobante_archivo: Optional[int],
        id_movimiento_caja: Optional[int],
        registrado_por_id: int,
        registrado_por_nombre: str,
        observacion: Optional[str] = None,
    ) -> Dict:
        sql = """
            INSERT INTO public.pagos_distribuidores (
                pedido_id, monto, metodo_pago, numero_referencia,
                id_comprobante_archivo, id_movimiento_caja,
                registrado_por_id, registrado_por_nombre, fecha_pago, observacion
            ) VALUES (
                :pedido_id, :monto, :metodo_pago, :numero_referencia,
                :id_comprobante_archivo, :id_movimiento_caja,
                :registrado_por_id, :registrado_por_nombre, NOW(), :observacion
            )
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(
            sql,
            {
                "pedido_id": pedido_id,
                "monto": monto,
                "metodo_pago": metodo_pago,
                "numero_referencia": numero_referencia,
                "id_comprobante_archivo": id_comprobante_archivo,
                "id_movimiento_caja": id_movimiento_caja,
                "registrado_por_id": registrado_por_id,
                "registrado_por_nombre": registrado_por_nombre,
                "observacion": observacion,
            },
            commit=False,
        )

    def ActualizarSaldosPagoPedido(self, pedido_id: int, nuevo_monto_pagado: float, nuevo_saldo: float) -> Optional[Dict]:
        sql = """
            UPDATE public.pedidos_distribuidores
            SET monto_pagado = :pagado,
                saldo_pendiente = :saldo
            WHERE id = :id
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(
            sql,
            {"id": pedido_id, "pagado": nuevo_monto_pagado, "saldo": nuevo_saldo},
            commit=False,
        )

    def AjustarCantidadDetalle(self, detalle_id: int, cantidad_aprobada: float, nuevo_subtotal: float) -> Optional[Dict]:
        sql = """
            UPDATE "detalles_pedido_distribuidor"
            SET "cantidad_aprobada" = :cant, "subtotal" = :subtotal
            WHERE "id" = :id
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(
            sql,
            {
                "id": detalle_id,
                "cant": cantidad_aprobada,
                "subtotal": nuevo_subtotal,
            },
            commit=False,
        )

    def ActualizarEstadoPedido(
        self,
        pedido_id: int,
        nuevo_estado: str,
        nuevo_monto: Optional[float] = None,
        observacion_kevin: Optional[str] = None,
        id_comprobante: Optional[int] = None,
    ) -> Optional[Dict]:
        set_clauses = ['"estado" = :estado']
        params: Dict[str, Any] = {"id": pedido_id, "estado": nuevo_estado}

        if nuevo_monto is not None:
            set_clauses.append('"monto_total" = :monto')
            set_clauses.append('saldo_pendiente = GREATEST(:monto - COALESCE(monto_pagado, 0), 0)')
            params["monto"] = nuevo_monto
        if observacion_kevin is not None:
            set_clauses.append('"observacion_kevin" = :obs')
            params["obs"] = observacion_kevin
        if id_comprobante is not None:
            set_clauses.append('"id_comprobante_archivo" = :comp_id')
            params["comp_id"] = id_comprobante
        if nuevo_estado == 'APROBADO_DESPACHO':
            set_clauses.append('"fecha_aprobacion" = now()')

        sql = f"""
            UPDATE "pedidos_distribuidores"
            SET {", ".join(set_clauses)}
            WHERE "id" = :id
            RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, params, commit=False)
