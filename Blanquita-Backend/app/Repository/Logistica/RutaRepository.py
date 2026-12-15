from datetime import date
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from app.Repository.DbCaller import DbCaller
from app.utils.fechas import fecha_actual_bolivia, normalizar_fecha_bolivia

class RutaRepository:
    def __init__(self, db: Session):
        self.caller = DbCaller(db)

    # -------------------------------------------------------------
    # ZONAS
    # -------------------------------------------------------------
    def ListarZonas(self, id_sucursal: int | None = None) -> list[dict]:
        where = ""
        params = {}
        if id_sucursal is not None:
            where = 'WHERE z."IdSucursal" = :id_sucursal'
            params["id_sucursal"] = id_sucursal

        sql = f"""
            SELECT 
                z."IdZonaDistribucion",
                z."NombreZona",
                z."Ciudad",
                z."Descripcion",
                z."Activa",
                z."IdSucursal",
                z.poligono_geojson,
                z.centro_lat,
                z.centro_lng,
                COALESCE(z.radio_metros, 1600) as radio_metros,
                COUNT(r."IdRutaDistribucion") as "TotalRutas"
            FROM "ZonaDistribucion" z
            LEFT JOIN "RutaDistribucion" r ON z."IdZonaDistribucion" = r."IdZonaDistribucion" AND r."Activa" = TRUE
            {where}
            GROUP BY z."IdZonaDistribucion"
            ORDER BY z."NombreZona" ASC;
        """
        rows = self.caller.LlamarFuncion(sql, params, commit=False)
        for r in rows:
            if r.get("centro_lat") is not None:
                r["centro_lat"] = float(r["centro_lat"])
            if r.get("centro_lng") is not None:
                r["centro_lng"] = float(r["centro_lng"])
            if r.get("radio_metros") is not None:
                r["radio_metros"] = int(r["radio_metros"])
        return rows

    def ObtenerZonaPorId(self, id_zona: int) -> dict | None:
        sql = """
            SELECT 
                z."IdZonaDistribucion",
                z."NombreZona",
                z."Ciudad",
                z."Descripcion",
                z."Activa",
                z."IdSucursal",
                z.poligono_geojson,
                z.centro_lat,
                z.centro_lng,
                COALESCE(z.radio_metros, 1600) as radio_metros,
                (SELECT COUNT(*) FROM "RutaDistribucion" r WHERE r."IdZonaDistribucion" = z."IdZonaDistribucion" AND r."Activa" = TRUE) as "TotalRutas"
            FROM "ZonaDistribucion" z
            WHERE z."IdZonaDistribucion" = :id_zona;
        """
        row = self.caller.LlamarUnRegistro(sql, {"id_zona": id_zona}, commit=False)
        if row:
            if row.get("centro_lat") is not None:
                row["centro_lat"] = float(row["centro_lat"])
            if row.get("centro_lng") is not None:
                row["centro_lng"] = float(row["centro_lng"])
            if row.get("radio_metros") is not None:
                row["radio_metros"] = int(row["radio_metros"])
        return row

    def CrearZona(self, datos: dict) -> dict:
        import json
        payload = dict(datos)
        payload.setdefault("IdSucursal", 1)
        payload.setdefault("Activa", True)
        payload.setdefault("Descripcion", None)
        payload.setdefault("centro_lat", None)
        payload.setdefault("centro_lng", None)
        payload.setdefault("radio_metros", 1600)
        pol = payload.get("poligono_geojson")
        if pol is not None and not isinstance(pol, str):
            pol = json.dumps(pol)
        payload["poligono_geojson"] = pol

        sql = """
            INSERT INTO "ZonaDistribucion" (
                "NombreZona", "Ciudad", "Descripcion", "Activa", "IdSucursal",
                poligono_geojson, centro_lat, centro_lng, radio_metros
            )
            VALUES (
                :NombreZona, :Ciudad, :Descripcion, :Activa, :IdSucursal,
                CAST(:poligono_geojson AS JSONB), :centro_lat, :centro_lng, :radio_metros
            )
            RETURNING "IdZonaDistribucion", "NombreZona", "Ciudad", "Descripcion", "Activa", "IdSucursal",
                      poligono_geojson, centro_lat, centro_lng, radio_metros;
        """
        return self.caller.LlamarUnRegistro(sql, payload)

    def ActualizarZona(self, id_zona: int, datos: dict) -> dict | None:
        import json
        campos = []
        params = {"id_zona": id_zona}

        mapeo = {
            "NombreZona": '"NombreZona"',
            "Ciudad": '"Ciudad"',
            "Descripcion": '"Descripcion"',
            "Activa": '"Activa"',
            "IdSucursal": '"IdSucursal"',
            "centro_lat": "centro_lat",
            "centro_lng": "centro_lng",
            "radio_metros": "radio_metros",
        }
        for key, col in mapeo.items():
            if key in datos and datos[key] is not None:
                campos.append(f"{col} = :{key}")
                params[key] = datos[key]

        if "poligono_geojson" in datos:
            pol = datos["poligono_geojson"]
            if pol is not None and not isinstance(pol, str):
                pol = json.dumps(pol)
            campos.append("poligono_geojson = CAST(:poligono_geojson AS JSONB)")
            params["poligono_geojson"] = pol

        if not campos:
            return self.ObtenerZonaPorId(id_zona)

        sql = f"""
            UPDATE "ZonaDistribucion"
            SET {", ".join(campos)}
            WHERE "IdZonaDistribucion" = :id_zona
            RETURNING "IdZonaDistribucion";
        """
        res = self.caller.LlamarUnRegistro(sql, params)
        if not res:
            return None
        return self.ObtenerZonaPorId(id_zona)

    # -------------------------------------------------------------
    # RUTAS
    # -------------------------------------------------------------
    def ListarRutas(self, id_zona: int | None = None, id_sucursal: int | None = None, incluir_paradas: bool = True) -> list[dict]:
        params = {}
        condiciones = []
        if id_zona is not None:
            condiciones.append('r."IdZonaDistribucion" = :id_zona')
            params["id_zona"] = id_zona
        if id_sucursal is not None:
            condiciones.append('r."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        where_sql = f"WHERE {' AND '.join(condiciones)}" if condiciones else ""

        if incluir_paradas:
            puntos_select = """
                COALESCE(
                    json_agg(
                        json_build_object(
                            'IdRutaPuntoVenta', rpv."IdRutaPuntoVenta",
                            'IdPuntoVenta', pv."IdPuntoVenta",
                            'OrdenVisita', rpv."OrdenVisita",
                            'NombrePuntoVenta', pv."NombrePuntoVenta",
                            'NombreCliente', c."RazonSocial",
                            'Direccion', pv."Direccion",
                            'Latitud', pv."Latitud",
                            'Longitud', pv."Longitud"
                        ) ORDER BY rpv."OrdenVisita" ASC
                    ) FILTER (WHERE rpv."IdPuntoVenta" IS NOT NULL),
                    '[]'::json
                ) as "PuntosVenta"
            """
            joins_paradas = """
            LEFT JOIN "PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
            LEFT JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
            """
        else:
            puntos_select = "'[]'::json as \"PuntosVenta\""
            joins_paradas = ""

        sql = f"""
            SELECT 
                r."IdRutaDistribucion",
                r."IdZonaDistribucion",
                r."IdSucursal",
                z."NombreZona",
                r."NombreRuta",
                r."DiaSemana",
                COALESCE(r."dia_semana", r."DiaSemana") as "dia_semana",
                r."Descripcion",
                r."Activa",
                COALESCE(r."es_asignacion_automatica", false) as "es_asignacion_automatica",
                r."id_chofer_por_defecto",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreChoferPorDefecto",
                COUNT(rpv."IdPuntoVenta") as "TotalPuntosVenta",
                {puntos_select}
            FROM "RutaDistribucion" r
            JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            LEFT JOIN "Usuario" u ON r."id_chofer_por_defecto" = u."IdUsuario"
            LEFT JOIN "RutaPuntoVenta" rpv ON r."IdRutaDistribucion" = rpv."IdRutaDistribucion"
            {joins_paradas}
            {where_sql}
            GROUP BY r."IdRutaDistribucion", z."NombreZona", u."PrimerNombre", u."ApellidoPaterno"
            ORDER BY r."NombreRuta" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerRutaPorId(self, id_ruta: int) -> dict | None:
        sql = """
            SELECT 
                r."IdRutaDistribucion",
                r."IdZonaDistribucion",
                r."IdSucursal",
                z."NombreZona",
                r."NombreRuta",
                r."DiaSemana",
                COALESCE(r."dia_semana", r."DiaSemana") as "dia_semana",
                r."Descripcion",
                r."Activa",
                COALESCE(r."es_asignacion_automatica", false) as "es_asignacion_automatica",
                r."id_chofer_por_defecto",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreChoferPorDefecto"
            FROM "RutaDistribucion" r
            JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            LEFT JOIN "Usuario" u ON r."id_chofer_por_defecto" = u."IdUsuario"
            WHERE r."IdRutaDistribucion" = :id_ruta;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_ruta": id_ruta}, commit=False)

    def CrearRuta(self, datos: dict) -> dict:
        payload = dict(datos)
        dia_sem = payload.get("dia_semana") if payload.get("dia_semana") is not None else payload.get("DiaSemana")
        es_auto = payload.get("es_asignacion_automatica") if payload.get("es_asignacion_automatica") is not None else payload.get("EsAsignacionAutomatica", False)
        chofer_def = payload.get("id_chofer_por_defecto") if payload.get("id_chofer_por_defecto") is not None else payload.get("IdChoferPorDefecto")

        sql = """
            INSERT INTO "RutaDistribucion" (
                "IdZonaDistribucion", "NombreRuta", "DiaSemana", "dia_semana",
                "Descripcion", "Activa", "IdSucursal",
                "es_asignacion_automatica", "id_chofer_por_defecto"
            ) VALUES (
                :IdZonaDistribucion, :NombreRuta, :DiaSemana, :dia_semana,
                :Descripcion, :Activa, :IdSucursal,
                :es_asignacion_automatica, :id_chofer_por_defecto
            ) RETURNING "IdRutaDistribucion";
        """
        params = {
            "IdZonaDistribucion": payload["IdZonaDistribucion"],
            "NombreRuta": payload["NombreRuta"],
            "DiaSemana": dia_sem,
            "dia_semana": dia_sem,
            "Descripcion": payload.get("Descripcion"),
            "Activa": payload.get("Activa", True),
            "IdSucursal": payload.get("IdSucursal", 1),
            "es_asignacion_automatica": bool(es_auto),
            "id_chofer_por_defecto": chofer_def
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ActualizarRuta(self, id_ruta: int, datos: dict) -> dict | None:
        campos = []
        params = {"id_ruta": id_ruta}
        payload = dict(datos)
        
        # Mapear claves comunes
        if "dia_semana" in payload or "DiaSemana" in payload:
            val = payload.get("dia_semana") if payload.get("dia_semana") is not None else payload.get("DiaSemana")
            campos.append('"DiaSemana" = :dia_sem')
            campos.append('"dia_semana" = :dia_sem')
            params["dia_sem"] = val
            payload.pop("dia_semana", None)
            payload.pop("DiaSemana", None)

        if "es_asignacion_automatica" in payload or "EsAsignacionAutomatica" in payload:
            val = payload.get("es_asignacion_automatica") if payload.get("es_asignacion_automatica") is not None else payload.get("EsAsignacionAutomatica")
            campos.append('"es_asignacion_automatica" = :es_auto')
            params["es_auto"] = val
            payload.pop("es_asignacion_automatica", None)
            payload.pop("EsAsignacionAutomatica", None)

        if "id_chofer_por_defecto" in payload or "IdChoferPorDefecto" in payload:
            val = payload.get("id_chofer_por_defecto") if payload.get("id_chofer_por_defecto") is not None else payload.get("IdChoferPorDefecto")
            campos.append('"id_chofer_por_defecto" = :chofer_def')
            params["chofer_def"] = val
            payload.pop("id_chofer_por_defecto", None)
            payload.pop("IdChoferPorDefecto", None)

        for k, v in payload.items():
            if v is not None:
                campos.append(f'"{k}" = :{k}')
                params[k] = v

        if not campos:
            return self.ObtenerRutaPorId(id_ruta)

        sql = f"""
            UPDATE "RutaDistribucion"
            SET {", ".join(campos)}
            WHERE "IdRutaDistribucion" = :id_ruta
            RETURNING "IdRutaDistribucion";
        """
        return self.caller.LlamarUnRegistro(sql, params)

    # -------------------------------------------------------------
    # PUNTOS DE VENTA POR RUTA (ITINERARIO)
    # -------------------------------------------------------------
    def ListarPuntosVentaRuta(self, id_ruta: int) -> list[dict]:
        sql = """
            SELECT 
                rpv."IdRutaPuntoVenta",
                rpv."IdRutaDistribucion",
                rpv."IdPuntoVenta",
                rpv."OrdenVisita",
                COALESCE(rpv."frecuencia_visita", 'SEMANAL') as "frecuencia_visita",
                COALESCE(rpv."dias_visita", 'TODOS') as "dias_visita",
                rpv."items_programados_json" as "items_programados_json",
                pv."NombrePuntoVenta",
                c."IdCliente",
                c."RazonSocial" as "NombreCliente",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud",
                COALESCE(cxc_agg.saldo_pendiente_cxc, 0)::float as "saldo_pendiente_cxc",
                COALESCE(cxc_agg.cantidad_cuentas_cxc, 0)::int as "cantidad_cuentas_cxc",
                COALESCE(cxc_agg.max_dias_mora, 0)::int as "max_dias_mora",
                (
                    COALESCE(cxc_agg.max_dias_mora, 0) > 30
                    OR (COALESCE(c."BloqueadoPorMora", false) AND COALESCE(cxc_agg.saldo_pendiente_cxc, 0) > 0.01)
                ) as "bloqueado_mora",
                COALESCE(cxc_agg.detalle_deudas_cxc, '[]'::json) as "detalle_deudas_cxc",
                (
                    COALESCE(ped_hoy.id_estado_pedido, 0) IN (3, 4)
                    OR COALESCE(ab_hoy.total_abonado_hoy, 0) > 0.01
                ) as "esEjecutada",
                CASE
                    WHEN COALESCE(ped_hoy.id_estado_pedido, 0) = 3 THEN 'ENTREGADO'
                    WHEN COALESCE(ped_hoy.id_estado_pedido, 0) = 4 THEN 'NO_ENTREGADO'
                    WHEN COALESCE(ab_hoy.total_abonado_hoy, 0) > 0.01 THEN 'COBRADO'
                    ELSE 'PENDIENTE'
                END as "estado_visita_hoy",
                COALESCE(ped_hoy.fecha_entrega, ab_hoy.ultima_fecha_abono) as "fecha_visita_hoy",
                COALESCE(ab_hoy.total_abonado_hoy, ped_hoy.monto_pedido, 0)::float as "monto_cobrado_hoy"
            FROM "RutaPuntoVenta" rpv
            JOIN "PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
            JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
            LEFT JOIN (
                SELECT DISTINCT ON (p."IdPuntoVenta")
                    p."IdPuntoVenta",
                    p."IdEstadoPedido" as id_estado_pedido,
                    p."FechaEntrega" as fecha_entrega,
                    COALESCE(p."MontoTotal", 0)::float as monto_pedido
                FROM public."Pedido" p
                JOIN public."AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                WHERE ar."IdRutaDistribucion" = :id_ruta
                  AND ar."FechaAsignacion" = :hoy
                  AND UPPER(COALESCE(ar."Estado", '')) NOT IN ('CANCELADA', 'CANCELADO')
                ORDER BY p."IdPuntoVenta", (CASE WHEN p."IdEstadoPedido" IN (3, 4) THEN 0 ELSE 1 END), p."IdPedido" DESC
            ) ped_hoy ON pv."IdPuntoVenta" = ped_hoy."IdPuntoVenta"
            LEFT JOIN (
                SELECT
                    cxc."IdCliente",
                    SUM(a."MontoAbonado")::float as total_abonado_hoy,
                    MAX(a."FechaAbono") as ultima_fecha_abono
                FROM public."AbonoCuentaCobrar" a
                JOIN public."CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
                WHERE DATE(a."FechaAbono") = :hoy
                  AND COALESCE(a."EstadoAprobacion", 'PENDIENTE_APROBACION') IN ('PENDIENTE_APROBACION', 'APROBADO')
                GROUP BY cxc."IdCliente"
            ) ab_hoy ON c."IdCliente" = ab_hoy."IdCliente"
            LEFT JOIN (
                SELECT
                    cxc."IdCliente",
                    SUM(cxc."SaldoPendiente")::float as saldo_pendiente_cxc,
                    COUNT(*)::int as cantidad_cuentas_cxc,
                    MAX(CASE
                        WHEN cxc."FechaVencimiento" IS NOT NULL AND CURRENT_DATE > cxc."FechaVencimiento"
                        THEN (CURRENT_DATE - cxc."FechaVencimiento")
                        ELSE COALESCE(cxc."DiasMora", 0)
                    END)::int as max_dias_mora,
                    json_agg(
                        json_build_object(
                            'id_cuenta_cobrar', cxc."IdCuentaCobrar",
                            'numero_nota', cxc."NumeroNotaVenta",
                            'saldo_pendiente', COALESCE(cxc."SaldoPendiente", 0)::float,
                            'fecha_vencimiento', TO_CHAR(cxc."FechaVencimiento", 'YYYY-MM-DD'),
                            'dias_mora', CASE
                                WHEN cxc."FechaVencimiento" IS NOT NULL AND CURRENT_DATE > cxc."FechaVencimiento"
                                THEN (CURRENT_DATE - cxc."FechaVencimiento")
                                ELSE COALESCE(cxc."DiasMora", 0)
                            END
                        ) ORDER BY cxc."FechaVencimiento" ASC NULLS LAST, cxc."IdCuentaCobrar" ASC
                    ) as detalle_deudas_cxc
                FROM public."CuentaCobrar" cxc
                WHERE COALESCE(cxc."SaldoPendiente", 0) > 0.01
                  AND cxc."IdEstadoCuentaCobrar" NOT IN (3, 5)
                GROUP BY cxc."IdCliente"
            ) cxc_agg ON c."IdCliente" = cxc_agg."IdCliente"
            WHERE rpv."IdRutaDistribucion" = :id_ruta
            ORDER BY rpv."OrdenVisita" ASC;
        """
        from app.utils.fechas import fecha_actual_bolivia
        return self.caller.LlamarFuncion(sql, {"id_ruta": id_ruta, "hoy": fecha_actual_bolivia()}, commit=False)

    def GuardarPuntosVentaRuta(self, id_ruta: int, puntos: list[dict]) -> None:
        import json
        # Eliminar asignaciones previas de la ruta
        self.caller.LlamarFuncion(
            'DELETE FROM "RutaPuntoVenta" WHERE "IdRutaDistribucion" = :id_ruta;',
            {"id_ruta": id_ruta}
        )
        # Insertar nuevas
        for p in puntos:
            frec = p.get("frecuencia_visita") or p.get("FrecuenciaVisita") or "SEMANAL"
            dias = p.get("dias_visita") or p.get("DiasVisita") or "TODOS"
            if isinstance(dias, list):
                dias = json.dumps(dias)
            items_prog = p.get("items_programados_json") or p.get("ItemsProgramadosJson") or p.get("items_programados") or []
            if not isinstance(items_prog, str):
                items_prog = json.dumps(items_prog)
            self.caller.LlamarFuncion(
                """
                INSERT INTO "RutaPuntoVenta" (
                    "IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita",
                    "frecuencia_visita", "dias_visita", "items_programados_json"
                )
                VALUES (:id_ruta, :id_pv, :orden, :frec, :dias, :items::jsonb)
                ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta") 
                DO UPDATE SET 
                    "OrdenVisita" = EXCLUDED."OrdenVisita",
                    "frecuencia_visita" = EXCLUDED."frecuencia_visita",
                    "dias_visita" = EXCLUDED."dias_visita",
                    "items_programados_json" = EXCLUDED."items_programados_json";
                """,
                {
                    "id_ruta": id_ruta,
                    "id_pv": p["IdPuntoVenta"],
                    "orden": p["OrdenVisita"],
                    "frec": frec,
                    "dias": str(dias),
                    "items": str(items_prog)
                }
            )

    # -------------------------------------------------------------
    # ASIGNACIONES DIARIAS A REPARTIDORES
    # -------------------------------------------------------------
    def ListarAsignaciones(self, fecha: date | None = None, id_repartidor: int | None = None, id_sucursal: int | None = None, id_ruta: int | None = None) -> list[dict]:
        params = {}
        where_clauses = []
        if fecha:
            where_clauses.append('ar."FechaAsignacion" = :fecha')
            params["fecha"] = fecha
        if id_repartidor:
            where_clauses.append('ar."IdUsuarioRepartidor" = :id_repartidor')
            params["id_repartidor"] = id_repartidor
        if id_sucursal:
            where_clauses.append('r."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        if id_ruta:
            where_clauses.append('ar."IdRutaDistribucion" = :id_ruta')
            params["id_ruta"] = id_ruta

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        sql = f"""
            SELECT 
                ar."IdAsignacionRuta",
                ar."IdRutaDistribucion",
                r."NombreRuta",
                z."NombreZona",
                ar."IdUsuarioRepartidor",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreRepartidor",
                ar."FechaAsignacion",
                ar."Estado",
                COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA') as "estado_operativo",
                COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA') as "EstadoOperativo",
                ar."KilometrajeInicial",
                ar."KilometrajeFinal",
                ar."Observacion",
                ar."observacion_cierre_admin",
                ar."cerrado_por_id"
            FROM "AsignacionRuta" ar
            JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            JOIN "Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
            {where_sql}
            ORDER BY 
                CASE 
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) IN ('APROBADA_EN_RUTA', 'EN_RUTA') THEN 1
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) = 'CARGA_SOLICITADA' THEN 2
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) IN ('OBSERVADA', 'RECHAZADA', 'CARGA_OBSERVADA', 'CARGA_RECHAZADA') THEN 3
                    WHEN UPPER(COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA')) = 'PENDIENTE_CARGA' THEN 4
                    ELSE 5
                END ASC,
                ar."FechaAsignacion" DESC,
                ar."IdAsignacionRuta" DESC,
                r."NombreRuta" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def CrearAsignacion(self, datos: dict, id_usuario_asigna: int) -> dict:
        estado_op = datos.get("estado_operativo") or datos.get("EstadoOperativo") or "PENDIENTE_CARGA"
        sql = """
            INSERT INTO "AsignacionRuta" (
                "IdRutaDistribucion", "IdUsuarioRepartidor", "FechaAsignacion",
                "IdUsuarioAsigna", "KilometrajeInicial", "Observacion", "estado_operativo"
            ) VALUES (
                :IdRutaDistribucion, :IdUsuarioRepartidor, :FechaAsignacion,
                :IdUsuarioAsigna, :KilometrajeInicial, :Observacion, :estado_operativo
            ) RETURNING "IdAsignacionRuta", "estado_operativo";
        """
        params = {
            "IdRutaDistribucion": datos["IdRutaDistribucion"],
            "IdUsuarioRepartidor": datos["IdUsuarioRepartidor"],
            "FechaAsignacion": datos["FechaAsignacion"],
            "IdUsuarioAsigna": id_usuario_asigna,
            "KilometrajeInicial": datos.get("KilometrajeInicial"),
            "Observacion": datos.get("Observacion"),
            "estado_operativo": estado_op
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ActualizarAsignacion(self, id_asignacion: int, datos: dict) -> dict:
        campos = []
        params = {"id_asignacion": id_asignacion}
        if "Estado" in datos and datos["Estado"] is not None:
            campos.append('"Estado" = :Estado')
            params["Estado"] = datos["Estado"]
        if "EstadoOperativo" in datos and datos["EstadoOperativo"] is not None:
            campos.append('"estado_operativo" = :EstadoOperativo')
            params["EstadoOperativo"] = datos["EstadoOperativo"]
        elif "estado_operativo" in datos and datos["estado_operativo"] is not None:
            campos.append('"estado_operativo" = :estado_operativo')
            params["estado_operativo"] = datos["estado_operativo"]
        if "KilometrajeFinal" in datos and datos["KilometrajeFinal"] is not None:
            campos.append('"KilometrajeFinal" = :KilometrajeFinal')
            params["KilometrajeFinal"] = datos["KilometrajeFinal"]
        if "Observacion" in datos and datos["Observacion"] is not None:
            campos.append('"Observacion" = :Observacion')
            params["Observacion"] = datos["Observacion"]
        if "observacion_cierre_admin" in datos and datos["observacion_cierre_admin"] is not None:
            campos.append('"observacion_cierre_admin" = :obs_cierre')
            params["obs_cierre"] = datos["observacion_cierre_admin"]
        elif "ObservacionCierreAdmin" in datos and datos["ObservacionCierreAdmin"] is not None:
            campos.append('"observacion_cierre_admin" = :obs_cierre')
            params["obs_cierre"] = datos["ObservacionCierreAdmin"]
        if "cerrado_por_id" in datos and datos["cerrado_por_id"] is not None:
            campos.append('"cerrado_por_id" = :cerrado_por')
            params["cerrado_por"] = datos["cerrado_por_id"]
        elif "CerradoPorId" in datos and datos["CerradoPorId"] is not None:
            campos.append('"cerrado_por_id" = :cerrado_por')
            params["cerrado_por"] = datos["CerradoPorId"]

        if not campos:
            return {"IdAsignacionRuta": id_asignacion}
        sql = f"""
            UPDATE "AsignacionRuta"
            SET {', '.join(campos)}
            WHERE "IdAsignacionRuta" = :id_asignacion
            RETURNING "IdAsignacionRuta", "Estado", "estado_operativo", "KilometrajeFinal", "Observacion", "observacion_cierre_admin", "cerrado_por_id";
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def ListarRepartidoresActivos(self, id_sucursal: int | None = None) -> list[dict]:
        where_suc = 'AND u."IdSucursal" = :id_s' if id_sucursal is not None else ""
        params = {"id_s": id_sucursal} if id_sucursal is not None else {}
        sql = f"""
            SELECT 
                u."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."PrimerNombre",
                u."SegundoNombre",
                u."ApellidoPaterno",
                u."ApellidoMaterno",
                u."Celular",
                u."Ci",
                u."IdEstadoUsuario",
                u."IdSucursal",
                CASE WHEN u."IdEstadoUsuario" = 1 THEN 'Activo' ELSE 'Inactivo' END as "Estado",
                (SELECT COUNT(*) FROM "AsignacionRuta" ar WHERE ar."IdUsuarioRepartidor" = u."IdUsuario") as "TotalAsignaciones"
            FROM "Usuario" u
            WHERE u."IdRol" = 6
              {where_suc}
            ORDER BY u."IdEstadoUsuario" ASC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def CrearRepartidor(self, datos: dict, clave_hash: str) -> dict:
        sql = """
            INSERT INTO "Usuario" (
                "Ci", "PrimerNombre", "SegundoNombre", "ApellidoPaterno", "ApellidoMaterno",
                "Celular", "IdRol", "IdEstadoUsuario", "Clave", "IsAdmin"
            ) VALUES (
                :Ci, :PrimerNombre, :SegundoNombre, :ApellidoPaterno, :ApellidoMaterno,
                :Celular, 6, 1, :Clave, false
            ) RETURNING "IdUsuario", "Ci", "PrimerNombre", "ApellidoPaterno", "Celular";
        """
        params = {
            "Ci": datos["Ci"],
            "PrimerNombre": datos["PrimerNombre"],
            "SegundoNombre": datos.get("SegundoNombre"),
            "ApellidoPaterno": datos["ApellidoPaterno"],
            "ApellidoMaterno": datos.get("ApellidoMaterno"),
            "Celular": datos.get("Celular"),
            "Clave": clave_hash
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def CambiarEstadoRepartidor(self, id_usuario: int, id_estado: int) -> dict:
        sql = """
            UPDATE "Usuario"
            SET "IdEstadoUsuario" = :id_estado
            WHERE "IdUsuario" = :id_usuario AND "IdRol" = 6
            RETURNING "IdUsuario", "IdEstadoUsuario";
        """
        return self.caller.LlamarUnRegistro(sql, {"id_usuario": id_usuario, "id_estado": id_estado})

    # -------------------------------------------------------------
    # Telemetría y rastreo GPS en vivo
    # -------------------------------------------------------------
    def RegistrarTelemetriaPing(self, datos: dict) -> dict:
        id_asig = datos.get("IdAsignacionRuta")
        if not id_asig:
            hoy_bolivia = fecha_actual_bolivia()
            sql_asig = """
                SELECT "IdAsignacionRuta" 
                FROM "AsignacionRuta" 
                WHERE "IdUsuarioRepartidor" = :id_rep 
                  AND ("FechaAsignacion" = :fecha_hoy OR "Estado" = 'En Ruta')
                ORDER BY "FechaAsignacion" DESC, "IdAsignacionRuta" DESC 
                LIMIT 1;
            """
            asig_row = self.caller.LlamarUnRegistro(sql_asig, {"id_rep": datos["IdUsuarioRepartidor"], "fecha_hoy": hoy_bolivia}, commit=False)
            if asig_row and asig_row.get("IdAsignacionRuta"):
                id_asig = asig_row["IdAsignacionRuta"]

        sql = """
            INSERT INTO "TrackingChofer" (
                "IdUsuarioRepartidor", "IdAsignacionRuta", "Latitud", "Longitud",
                "Velocidad", "Bateria", "EstadoMovimiento", "DireccionAproximada",
                "ParadaActual", "TotalParadas", "ParadasCompletadas", "MontoCobradoTotal",
                "UltimaActualizacion"
            ) VALUES (
                :IdUsuarioRepartidor, :IdAsignacionRuta, :Latitud, :Longitud,
                :Velocidad, :Bateria, :EstadoMovimiento, :DireccionAproximada,
                COALESCE(:ParadaActual, 1), 
                COALESCE(:TotalParadas, (
                    SELECT COUNT(*) FROM "RutaPuntoVenta" rpv 
                    JOIN "AsignacionRuta" ar ON ar."IdRutaDistribucion" = rpv."IdRutaDistribucion" 
                    WHERE ar."IdAsignacionRuta" = :IdAsignacionRuta
                ), 0),
                COALESCE(:ParadasCompletadas, 0), 
                COALESCE(:MontoCobradoTotal, 0.0), 
                NOW()
            )
            ON CONFLICT ("IdUsuarioRepartidor") DO UPDATE SET
                "IdAsignacionRuta" = COALESCE(EXCLUDED."IdAsignacionRuta", "TrackingChofer"."IdAsignacionRuta"),
                "Latitud" = EXCLUDED."Latitud",
                "Longitud" = EXCLUDED."Longitud",
                "Velocidad" = EXCLUDED."Velocidad",
                "Bateria" = EXCLUDED."Bateria",
                "EstadoMovimiento" = EXCLUDED."EstadoMovimiento",
                "DireccionAproximada" = COALESCE(EXCLUDED."DireccionAproximada", "TrackingChofer"."DireccionAproximada"),
                "ParadaActual" = COALESCE(EXCLUDED."ParadaActual", "TrackingChofer"."ParadaActual"),
                "TotalParadas" = CASE 
                    WHEN EXCLUDED."TotalParadas" > 0 THEN EXCLUDED."TotalParadas" 
                    ELSE "TrackingChofer"."TotalParadas" 
                END,
                "ParadasCompletadas" = COALESCE(EXCLUDED."ParadasCompletadas", "TrackingChofer"."ParadasCompletadas"),
                "MontoCobradoTotal" = COALESCE(EXCLUDED."MontoCobradoTotal", "TrackingChofer"."MontoCobradoTotal"),
                "UltimaActualizacion" = NOW()
            RETURNING *;
        """
        params = {
            "IdUsuarioRepartidor": datos["IdUsuarioRepartidor"],
            "IdAsignacionRuta": id_asig,
            "Latitud": datos["Latitud"],
            "Longitud": datos["Longitud"],
            "Velocidad": datos.get("Velocidad", 0.0),
            "Bateria": datos.get("Bateria", 100),
            "EstadoMovimiento": datos.get("EstadoMovimiento", "En Ruta"),
            "DireccionAproximada": datos.get("DireccionAproximada"),
            "ParadaActual": datos.get("ParadaActual"),
            "TotalParadas": datos.get("TotalParadas"),
            "ParadasCompletadas": datos.get("ParadasCompletadas"),
            "MontoCobradoTotal": datos.get("MontoCobradoTotal")
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ObtenerChoferesEnVivo(self, sucursal_id: int | None = None, fecha: date | None = None) -> list[dict]:
        fecha_evaluar = normalizar_fecha_bolivia(fecha)
        filtro_sucursal = ""
        params = {"fecha_evaluar": fecha_evaluar}
        if sucursal_id is not None:
            filtro_sucursal = 'AND u."IdSucursal" = :sucursal_id'
            params["sucursal_id"] = sucursal_id

        sql = f"""
            SELECT 
                COALESCE(t."IdTracking", 0) as "IdTracking",
                u."IdUsuario" as "IdUsuarioRepartidor",
                u."IdSucursal" as "IdSucursal",
                u."IdSucursal" as "id_sucursal",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreRepartidor",
                u."Celular",
                ar."IdAsignacionRuta" as "IdAsignacionRuta",
                COALESCE(r."NombreRuta", 'Sin Ruta Asignada') as "NombreRuta",
                COALESCE(z."NombreZona", CASE WHEN u."IdSucursal" = 2 THEN 'Potosí' ELSE 'Sucre' END) as "NombreZona",
                COALESCE(ar."Estado", 'Sin Asignación') as "EstadoAsignacion",
                COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA') as "estado_operativo",
                t."Latitud" as "Latitud",
                t."Longitud" as "Longitud",
                COALESCE(t."Velocidad", 0.0) as "Velocidad",
                t."Bateria" as "Bateria",
                CASE
                    WHEN t."UltimaActualizacion" IS NULL 
                      OR DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') != :fecha_evaluar 
                      OR EXTRACT(EPOCH FROM (NOW() - t."UltimaActualizacion")) > 600
                    THEN 'Sin Señal'
                    ELSE COALESCE(t."EstadoMovimiento", 'En Ruta')
                END as "EstadoMovimiento",
                CASE
                    WHEN t."UltimaActualizacion" IS NOT NULL 
                     AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_evaluar 
                    THEN COALESCE(t."DireccionAproximada", 'Ubicación reportada hoy')
                    ELSE 'Sin ubicación hoy'
                END as "DireccionAproximada",
                COALESCE(t."ParadaActual", 1) as "ParadaActual",
                CASE 
                    WHEN ar."IdAsignacionRuta" IS NULL THEN 0
                    ELSE GREATEST(
                        COALESCE((
                            SELECT COUNT(*) FROM "RutaPuntoVenta" rpv 
                            WHERE rpv."IdRutaDistribucion" = r."IdRutaDistribucion"
                        ), 0),
                        COALESCE((
                            SELECT COUNT(DISTINCT p."IdPuntoVenta") 
                            FROM "Pedido" p 
                            WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                        ), 0)
                    )
                END as "TotalParadas",
                CASE 
                    WHEN ar."IdAsignacionRuta" IS NULL THEN 0
                    ELSE COALESCE((
                        SELECT COUNT(DISTINCT pv_ok) FROM (
                            SELECT p."IdPuntoVenta" AS pv_ok
                            FROM "Pedido" p
                            WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                              AND p."IdEstadoPedido" = 3
                            UNION
                            SELECT rpv."IdPuntoVenta" AS pv_ok
                            FROM "RutaPuntoVenta" rpv
                            JOIN "PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
                            JOIN "CuentaCobrar" cxc ON cxc."IdCliente" = pv."IdCliente"
                            JOIN "AbonoCuentaCobrar" a ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar"
                            WHERE rpv."IdRutaDistribucion" = ar."IdRutaDistribucion"
                              AND DATE(a."FechaAbono") = :fecha_evaluar
                              AND COALESCE(a."EstadoAprobacion", 'PENDIENTE_APROBACION') IN ('PENDIENTE_APROBACION', 'APROBADO')
                        ) completadas
                    ), 0)
                END as "ParadasCompletadas",
                CASE 
                    WHEN ar."IdAsignacionRuta" IS NULL THEN 0.0
                    ELSE COALESCE((
                        SELECT SUM(pp."Monto")
                        FROM "PagoPedido" pp
                        JOIN "Pedido" p ON pp."IdPedido" = p."IdPedido"
                        WHERE p."IdAsignacionRuta" = ar."IdAsignacionRuta"
                    ), 0.0)
                END as "MontoCobradoTotal",
                CASE
                    WHEN t."UltimaActualizacion" IS NOT NULL 
                     AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_evaluar
                    THEN t."UltimaActualizacion"
                    ELSE NULL
                END as "UltimaActualizacion",
                CASE 
                    WHEN t."UltimaActualizacion" IS NOT NULL 
                     AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_evaluar
                    THEN ROUND(EXTRACT(EPOCH FROM (NOW() - t."UltimaActualizacion")))::INTEGER 
                    ELSE NULL 
                END as "SegundosDesdeUltimoReporte"
            FROM "Usuario" u
            LEFT JOIN "TrackingChofer" t ON t."IdUsuarioRepartidor" = u."IdUsuario"
            LEFT JOIN LATERAL (
                SELECT *
                FROM "AsignacionRuta" ar_sub
                WHERE ar_sub."IdUsuarioRepartidor" = u."IdUsuario"
                  AND ar_sub."FechaAsignacion" = :fecha_evaluar
                  AND UPPER(COALESCE(ar_sub."Estado", '')) NOT IN ('CANCELADA', 'CANCELADO')
                ORDER BY
                    (CASE WHEN UPPER(COALESCE(ar_sub."Estado", '')) IN ('EN RUTA', 'EN PROCESO', 'APROBADA') THEN 0 ELSE 1 END),
                    ar_sub."IdAsignacionRuta" DESC
                LIMIT 1
            ) ar ON true
            LEFT JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            WHERE u."IdRol" = 6 AND u."IdEstadoUsuario" = 1 {filtro_sucursal}
            ORDER BY 
                (ar."IdAsignacionRuta" IS NOT NULL) DESC,
                (t."UltimaActualizacion" IS NOT NULL AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = :fecha_evaluar) DESC,
                t."UltimaActualizacion" DESC NULLS LAST, 
                u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerTrackingPorAsignacion(self, id_asignacion: int) -> dict:
        sql_asig = """
            SELECT 
                ar."IdAsignacionRuta",
                ar."FechaAsignacion",
                ar."Estado" as "EstadoAsignacion",
                COALESCE(ar."estado_operativo", 'PENDIENTE_CARGA') as "estado_operativo",
                ar."KilometrajeInicial",
                ar."KilometrajeFinal",
                ar."Observacion",
                r."IdRutaDistribucion",
                r."NombreRuta",
                '#1C96C5' as "ColorHex",
                COALESCE(z."NombreZona", CASE WHEN u."IdSucursal" = 2 THEN 'Potosí' ELSE 'Sucre' END) as "NombreZona",
                u."IdUsuario" as "IdUsuarioRepartidor",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreRepartidor",
                u."Celular" as "CelularRepartidor",
                u."IdSucursal" as "IdSucursal",
                t."Latitud" as "LatitudChofer",
                t."Longitud" as "LongitudChofer",
                COALESCE(t."Velocidad", 0) as "Velocidad",
                COALESCE(t."Bateria", 100) as "Bateria",
                CASE
                    WHEN t."UltimaActualizacion" IS NULL 
                      OR DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') != ar."FechaAsignacion"
                      OR EXTRACT(EPOCH FROM (NOW() - t."UltimaActualizacion")) > 600
                    THEN 'Sin Señal'
                    ELSE COALESCE(t."EstadoMovimiento", 'En Ruta')
                END as "EstadoMovimiento",
                CASE
                    WHEN t."UltimaActualizacion" IS NOT NULL 
                     AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = ar."FechaAsignacion"
                    THEN t."UltimaActualizacion"
                    ELSE NULL
                END as "UltimaActualizacion",
                CASE 
                    WHEN t."UltimaActualizacion" IS NOT NULL 
                     AND DATE(t."UltimaActualizacion" AT TIME ZONE 'America/La_Paz') = ar."FechaAsignacion"
                    THEN ROUND(EXTRACT(EPOCH FROM (NOW() - t."UltimaActualizacion")))::INTEGER 
                    ELSE NULL 
                END as "SegundosDesdeUltimoReporte"
            FROM "AsignacionRuta" ar
            JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            JOIN "Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
            LEFT JOIN "TrackingChofer" t ON t."IdUsuarioRepartidor" = u."IdUsuario"
            WHERE ar."IdAsignacionRuta" = :id_asignacion;
        """
        asig = self.caller.LlamarUnRegistro(sql_asig, {"id_asignacion": id_asignacion}, commit=False)
        if not asig:
            return None

        sql_paradas = """
            SELECT 
                rpv."OrdenVisita",
                pv."IdPuntoVenta",
                pv."NombrePuntoVenta",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud",
                pv."Referencia",
                c."IdCliente",
                COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                c."Telefono" as "TelefonoCliente",
                p."IdPedido",
                p."NumeroPedido",
                p."MontoTotal" as "MontoPedido",
                p."IdEstadoPedido",
                COALESCE(p."estado_visita", '') as "estado_visita",
                COALESCE(p."tipo_incidencia", '') as "tipo_incidencia",
                COALESCE(rpv."frecuencia_visita", 'SEMANAL') as "frecuencia_visita",
                COALESCE(rpv."dias_visita", 'TODOS') as "dias_visita",
                rpv."items_programados_json" as "items_programados_json",
                CASE 
                    WHEN p."IdEstadoPedido" = 3 THEN 'Entregado'
                    WHEN p."IdEstadoPedido" = 2 THEN 'En Camino'
                    WHEN p."IdEstadoPedido" = 4 THEN 'Cancelado'
                    WHEN p."IdPedido" IS NOT NULL THEN 'Pendiente'
                    ELSE 'Visita Comercial'
                END as "EstadoEntrega",
                p."LatitudEntrega",
                p."LongitudEntrega",
                p."FechaEntrega",
                COALESCE((
                    SELECT SUM(pp."Monto") 
                    FROM "PagoPedido" pp 
                    WHERE pp."IdPedido" = p."IdPedido"
                ), 0) as "MontoCobrado",
                false as "EsParadaExtra"
            FROM "RutaPuntoVenta" rpv
            JOIN "PuntoVenta" pv ON rpv."IdPuntoVenta" = pv."IdPuntoVenta"
            JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
            LEFT JOIN "Pedido" p ON p."IdPuntoVenta" = pv."IdPuntoVenta" AND p."IdAsignacionRuta" = :id_asignacion
            WHERE rpv."IdRutaDistribucion" = :id_ruta
            ORDER BY rpv."OrdenVisita" ASC;
        """
        paradas = self.caller.LlamarFuncion(sql_paradas, {
            "id_ruta": asig["IdRutaDistribucion"],
            "id_asignacion": id_asignacion
        }, commit=False) or []

        # Buscar pedidos extras de esta asignación entregados o creados fuera de la plantilla oficial de RutaPuntoVenta
        pv_ids_existentes = {p["IdPuntoVenta"] for p in paradas if p.get("IdPuntoVenta")}
        sql_paradas_extra = """
            SELECT 
                pv."IdPuntoVenta",
                pv."NombrePuntoVenta",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud",
                pv."Referencia",
                c."IdCliente",
                COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                c."Telefono" as "TelefonoCliente",
                p."IdPedido",
                p."NumeroPedido",
                p."MontoTotal" as "MontoPedido",
                p."IdEstadoPedido",
                COALESCE(p."estado_visita", '') as "estado_visita",
                COALESCE(p."tipo_incidencia", '') as "tipo_incidencia",
                'EXTRA' as "frecuencia_visita",
                'HOY' as "dias_visita",
                '[]' as "items_programados_json",
                CASE 
                    WHEN p."IdEstadoPedido" = 3 THEN 'Entregado'
                    WHEN p."IdEstadoPedido" = 2 THEN 'En Camino'
                    WHEN p."IdEstadoPedido" = 4 THEN 'Cancelado'
                    WHEN p."IdPedido" IS NOT NULL THEN 'Pendiente'
                    ELSE 'Visita Comercial'
                END as "EstadoEntrega",
                p."LatitudEntrega",
                p."LongitudEntrega",
                p."FechaEntrega",
                COALESCE((
                    SELECT SUM(pp."Monto") 
                    FROM "PagoPedido" pp 
                    WHERE pp."IdPedido" = p."IdPedido"
                ), 0) as "MontoCobrado",
                true as "EsParadaExtra"
            FROM "Pedido" p
            JOIN "PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
            JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
            WHERE p."IdAsignacionRuta" = :id_asignacion
            ORDER BY p."IdPedido" ASC;
        """
        pedidos_asig = self.caller.LlamarFuncion(sql_paradas_extra, {"id_asignacion": id_asignacion}, commit=False) or []
        orden_actual = len(paradas)
        for ped in pedidos_asig:
            if ped["IdPuntoVenta"] not in pv_ids_existentes:
                orden_actual += 1
                ped["OrdenVisita"] = orden_actual
                paradas.append(ped)
                pv_ids_existentes.add(ped["IdPuntoVenta"])

        # Fallback 1: Si no hay paradas en RutaPuntoVenta ni pedidos, buscar pedidos vinculados
        if not paradas:
            sql_pedidos = """
                SELECT 
                    ROW_NUMBER() OVER (ORDER BY p."IdPedido" ASC) as "OrdenVisita",
                    pv."IdPuntoVenta",
                    pv."NombrePuntoVenta",
                    pv."Direccion",
                    pv."Latitud",
                    pv."Longitud",
                    pv."Referencia",
                    c."IdCliente",
                    COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                    c."Telefono" as "TelefonoCliente",
                    p."IdPedido",
                    p."NumeroPedido",
                    p."MontoTotal" as "MontoPedido",
                    p."IdEstadoPedido",
                    CASE 
                        WHEN p."IdEstadoPedido" = 3 THEN 'Entregado'
                        WHEN p."IdEstadoPedido" = 2 THEN 'En Camino'
                        WHEN p."IdEstadoPedido" = 4 THEN 'Cancelado'
                        WHEN p."IdPedido" IS NOT NULL THEN 'Pendiente'
                        ELSE 'Visita Comercial'
                    END as "EstadoEntrega",
                    p."LatitudEntrega",
                    p."LongitudEntrega",
                    p."FechaEntrega",
                    COALESCE((
                        SELECT SUM(pp."Monto") 
                        FROM "PagoPedido" pp 
                        WHERE pp."IdPedido" = p."IdPedido"
                    ), 0) as "MontoCobrado",
                    false as "EsParadaExtra"
                FROM "Pedido" p
                JOIN "PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
                JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
                WHERE p."IdAsignacionRuta" = :id_asignacion
                ORDER BY p."IdPedido" ASC;
            """
            paradas = self.caller.LlamarFuncion(sql_pedidos, {"id_asignacion": id_asignacion}, commit=False) or []

        # Fallback 2: Si aún no hay paradas, cargar puntos de venta activos de la zona/sucursal
        if not paradas:
            sql_puntos_zona = """
                SELECT 
                    ROW_NUMBER() OVER (ORDER BY pv."IdPuntoVenta" ASC) as "OrdenVisita",
                    pv."IdPuntoVenta",
                    pv."NombrePuntoVenta",
                    pv."Direccion",
                    pv."Latitud",
                    pv."Longitud",
                    pv."Referencia",
                    c."IdCliente",
                    COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                    c."Telefono" as "TelefonoCliente",
                    NULL::integer as "IdPedido",
                    NULL::varchar as "NumeroPedido",
                    0.0 as "MontoPedido",
                    NULL::integer as "IdEstadoPedido",
                    'Visita Comercial' as "EstadoEntrega",
                    NULL::numeric as "LatitudEntrega",
                    NULL::numeric as "LongitudEntrega",
                    NULL::timestamp as "FechaEntrega",
                    0.0 as "MontoCobrado"
                FROM "PuntoVenta" pv
                JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
                JOIN "RutaDistribucion" r ON r."IdRutaDistribucion" = :id_ruta
                WHERE (c."IdSucursal" = r."IdSucursal" OR pv."IdZona" = r."IdZonaDistribucion")
                  AND pv."Activo" = true
                ORDER BY pv."IdPuntoVenta" ASC
                LIMIT 10;
            """
            paradas = self.caller.LlamarFuncion(sql_puntos_zona, {"id_ruta": asig["IdRutaDistribucion"]}, commit=False)

        # Nota: IdPedido ya viene resuelto y validado contra pv."IdPuntoVenta" mediante LEFT JOIN / JOIN en las consultas principales.
        asig["Paradas"] = paradas
        asig["TotalParadas"] = len(paradas)
        asig["ParadasEntregadas"] = sum(1 for p in paradas if p.get("EstadoEntrega") == "Entregado")
        asig["TotalRecaudado"] = sum(float(p.get("MontoCobrado") or 0) for p in paradas)
        return asig

    # -------------------------------------------------------------
    # Operaciones en campo y cierre de ruta
    # -------------------------------------------------------------
    def RegistrarEntregaParada(self, datos: dict) -> dict:
        id_ped = datos.get("IdPedido") or datos.get("id_pedido") or datos.get("idPedido")
        lat = datos.get("LatitudEntrega") if datos.get("LatitudEntrega") is not None else datos.get("latitud")
        lng = datos.get("LongitudEntrega") if datos.get("LongitudEntrega") is not None else datos.get("longitud")
        obs = datos.get("Observacion") if datos.get("Observacion") is not None else datos.get("observacion")
        params = {
            "IdPedido": id_ped,
            "LatitudEntrega": lat,
            "LongitudEntrega": lng,
            "Observacion": obs
        }
        sql = """
            UPDATE "Pedido"
            SET "IdEstadoPedido" = 3,
                "FechaEntrega" = NOW(),
                "LatitudEntrega" = :LatitudEntrega,
                "LongitudEntrega" = :LongitudEntrega,
                "Observacion" = COALESCE(:Observacion, "Observacion")
            WHERE "IdPedido" = :IdPedido
            RETURNING "IdPedido", "NumeroPedido", "IdEstadoPedido", "FechaEntrega", "LatitudEntrega", "LongitudEntrega";
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def RegistrarCobroParada(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "PagoPedido" (
                "IdPedido", "IdMetodoPago", "Monto", "FechaPago",
                "NumeroReferencia", "LatitudCobro", "LongitudCobro", "Observacion"
            ) VALUES (
                :IdPedido, :IdMetodoPago, :Monto, NOW(),
                :NumeroReferencia, :LatitudCobro, :LongitudCobro, :Observacion
            ) RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, datos)

    def ObtenerLiquidacionRuta(self, id_asignacion: int) -> dict:
        sql_gen = """
            SELECT 
                ar."IdAsignacionRuta",
                ar."FechaAsignacion",
                ar."Estado",
                ar."KilometrajeInicial",
                ar."KilometrajeFinal",
                COALESCE(ar."KilometrajeFinal" - ar."KilometrajeInicial", 0) as "KmRecorridos",
                ar."Observacion",
                r."NombreRuta",
                z."NombreZona",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreRepartidor",
                u."IdUsuario" as "IdUsuarioRepartidor",
                u."Celular"
            FROM "AsignacionRuta" ar
            JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            JOIN "ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            JOIN "Usuario" u ON ar."IdUsuarioRepartidor" = u."IdUsuario"
            WHERE ar."IdAsignacionRuta" = :id_asignacion;
        """
        general = self.caller.LlamarUnRegistro(sql_gen, {"id_asignacion": id_asignacion}, commit=False)
        if not general:
            return None

        sql_pedidos = """
            SELECT 
                p."IdPedido",
                p."NumeroPedido",
                COALESCE(c."NombreComercial", c."RazonSocial") as "NombreCliente",
                pv."NombrePuntoVenta",
                p."MontoTotal",
                p."IdEstadoPedido",
                p."FechaEntrega",
                p."LatitudEntrega",
                p."LongitudEntrega",
                COALESCE(SUM(pp."Monto"), 0) as "TotalCobrado",
                COALESCE(SUM(CASE WHEN pp."IdMetodoPago" = 1 THEN pp."Monto" ELSE 0 END), 0) as "CobradoEfectivo",
                COALESCE(SUM(CASE WHEN pp."IdMetodoPago" != 1 THEN pp."Monto" ELSE 0 END), 0) as "CobradoTransferenciaQr"
            FROM "Pedido" p
            JOIN "Cliente" c ON p."IdCliente" = c."IdCliente"
            JOIN "PuntoVenta" pv ON p."IdPuntoVenta" = pv."IdPuntoVenta"
            LEFT JOIN "PagoPedido" pp ON p."IdPedido" = pp."IdPedido"
            WHERE p."IdAsignacionRuta" = :id_asignacion
            GROUP BY p."IdPedido", c."NombreComercial", c."RazonSocial", pv."NombrePuntoVenta";
        """
        pedidos = self.caller.LlamarFuncion(sql_pedidos, {"id_asignacion": id_asignacion}, commit=False)

        total_pedidos = len(pedidos)
        total_esperado = sum(float(p.get("MontoTotal") or 0) for p in pedidos)
        total_cobrado_efectivo = sum(float(p.get("CobradoEfectivo") or 0) for p in pedidos)
        total_cobrado_transf = sum(float(p.get("CobradoTransferenciaQr") or 0) for p in pedidos)
        total_cobrado = total_cobrado_efectivo + total_cobrado_transf
        saldo_pendiente = total_esperado - total_cobrado

        # Consultar stock actual a bordo del camión
        sql_stock = """
            SELECT 
                ic.id as "IdInventarioChofer",
                ic.presentacion_id as "IdPresentacion",
                COALESCE(pp."CodigoPresentacion", pp."TipoContenedor") as "NombrePresentacion",
                p."NombreProducto",
                COALESCE(ic.cantidad_cargada, 0) as "CantidadCargada",
                COALESCE(ic.cantidad_vendida, 0) as "CantidadEntregada",
                COALESCE(ic.cantidad_remanente, 0) as "CantidadRemanente",
                0 as "CantidadMerma",
                COALESCE(ic.precio_vigente_carga, 0) as "PrecioUnitario"
            FROM public.inventario_chofer ic
            JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
            JOIN public."Producto" p ON pp."IdProducto" = p."IdProducto"
            WHERE ic.chofer_id = :id_chofer
              AND (:id_sucursal IS NULL OR ic.sucursal_id = :id_sucursal)
            ORDER BY p."NombreProducto", pp."CodigoPresentacion";
        """
        stock_camion = self.caller.LlamarFuncion(sql_stock, {
            "id_chofer": general.get("IdUsuarioRepartidor"),
            "id_sucursal": general.get("IdSucursal")
        }, commit=False)

        sql_rend = """
            SELECT * FROM "RendicionRuta" 
            WHERE "IdAsignacionRuta" = :id_asignacion 
            LIMIT 1;
        """
        rendicion = self.caller.LlamarUnRegistro(sql_rend, {"id_asignacion": id_asignacion}, commit=False)

        return {
            "Asignacion": general,
            "TotalPedidos": total_pedidos,
            "TotalEsperado": total_esperado,
            "TotalCobradoEfectivo": total_cobrado_efectivo,
            "TotalCobradoTransferenciaQr": total_cobrado_transf,
            "TotalCobrado": total_cobrado,
            "SaldoPendiente": max(0.0, saldo_pendiente),
            "RendicionRegistrada": rendicion,
            "DetallePedidos": pedidos,
            "StockCamion": stock_camion
        }

    def CerrarYLiquidarRuta(self, id_asignacion: int, datos: dict, id_usuario_aprueba: int) -> dict:
        # 1. Validar existencia e idempotencia
        sql_check = """
            SELECT ar."IdAsignacionRuta", ar."Estado", ar."estado_operativo", r."IdSucursal",
                   ar."IdUsuarioRepartidor", rend."IdRendicionRuta"
            FROM "AsignacionRuta" ar
            JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            LEFT JOIN "RendicionRuta" rend ON ar."IdAsignacionRuta" = rend."IdAsignacionRuta"
            WHERE ar."IdAsignacionRuta" = :id_asignacion;
        """
        asig = self.caller.LlamarUnRegistro(sql_check, {"id_asignacion": id_asignacion}, commit=False)
        if not asig:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Asignación {id_asignacion} no encontrada.")

        if asig.get("IdRendicionRuta") or asig.get("Estado") in ('Finalizada', 'Completada') or asig.get("estado_operativo") in ('COMPLETADA', 'FINALIZADA'):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"La asignación {id_asignacion} ya ha sido liquidada y cerrada previamente."
            )

        id_sucursal = asig.get("IdSucursal")
        id_repartidor = datos.get("IdUsuarioRepartidor") or asig.get("IdUsuarioRepartidor")

        # 2. Resolver IdAperturaCierreCaja activa o reciente para la sucursal
        sql_caja = """
            SELECT acc."IdAperturaCierreCaja" 
            FROM "AperturaCierreCaja" acc
            JOIN "Caja" c ON acc."IdCaja" = c."IdCaja"
            WHERE c."IdSucursal" = :id_sucursal
            ORDER BY acc."IdAperturaCierreCaja" DESC 
            LIMIT 1;
        """
        row_caja = self.caller.LlamarUnRegistro(sql_caja, {"id_sucursal": id_sucursal}, commit=False)
        id_apertura_caja = row_caja.get("IdAperturaCierreCaja") if row_caja else 1

        # 3. Transacción atómica: Actualizar AsignacionRuta a Finalizada / COMPLETADA
        sql_update_asig = """
            UPDATE "AsignacionRuta"
            SET "Estado" = 'Finalizada',
                "estado_operativo" = 'COMPLETADA',
                "KilometrajeFinal" = COALESCE(:km_final, "KilometrajeFinal"),
                "Observacion" = COALESCE(:obs, "Observacion"),
                "cerrado_por_id" = :id_usuario_aprueba
            WHERE "IdAsignacionRuta" = :id_asignacion
            RETURNING *;
        """
        self.caller.LlamarUnRegistro(sql_update_asig, {
            "id_asignacion": id_asignacion,
            "km_final": datos.get("KilometrajeFinal"),
            "obs": datos.get("Observacion") or datos.get("ObservacionLiquidacion"),
            "id_usuario_aprueba": id_usuario_aprueba
        })

        # 4. Insertar registro oficial de Rendición en RendicionRuta
        diferencia = float(datos.get("Diferencia") or 0.0)
        conciliada = bool(datos.get("Conciliada", abs(diferencia) < 0.01))
        estado_conciliacion = "CONCILIADO" if conciliada and abs(diferencia) < 0.01 else "CON_DIFERENCIA"
        monto_faltante = abs(diferencia) if diferencia < 0 else 0.0

        sql_rend = """
            INSERT INTO "RendicionRuta" (
                "IdUsuarioRepartidor", "IdAperturaCierreCaja", "IdAsignacionRuta", "FechaRendicion",
                "MontoTotalCobradoRuta", "MontoEfectivoEntregado", "MontoTransferenciaReportada",
                "MontoQrReportado", "Conciliada", "IdUsuarioAprueba", "Observacion",
                "MontoFaltante", "CantidadMerma", "ObservacionesCierre", "EstadoConciliacion",
                "IdSucursal", "SobrantePermaneceEnCamion", "ValorSobranteRevalorizado"
            ) VALUES (
                :IdUsuarioRepartidor, :IdAperturaCierreCaja, :IdAsignacionRuta, NOW() AT TIME ZONE 'America/La_Paz',
                :MontoTotalCobradoRuta, :MontoEfectivoEntregado, :MontoTransferenciaReportada,
                :MontoQrReportado, :Conciliada, :IdUsuarioAprueba, :Observacion,
                :MontoFaltante, :CantidadMerma, :ObservacionesCierre, :EstadoConciliacion,
                :IdSucursal, :SobrantePermaneceEnCamion, :ValorSobranteRevalorizado
            ) RETURNING *;
        """
        params_rend = {
            "IdUsuarioRepartidor": id_repartidor,
            "IdAperturaCierreCaja": id_apertura_caja,
            "IdAsignacionRuta": id_asignacion,
            "MontoTotalCobradoRuta": float(datos.get("MontoTotalCobradoRuta") or 0.0),
            "MontoEfectivoEntregado": float(datos.get("MontoEfectivoEntregado") or 0.0),
            "MontoTransferenciaReportada": float(datos.get("MontoTransferenciaReportada") or 0.0),
            "MontoQrReportado": float(datos.get("MontoQrReportado") or 0.0),
            "Conciliada": conciliada,
            "IdUsuarioAprueba": id_usuario_aprueba,
            "Observacion": datos.get("ObservacionLiquidacion") or datos.get("Observacion"),
            "MontoFaltante": monto_faltante,
            "CantidadMerma": float(datos.get("CantidadMerma") or 0.0),
            "ObservacionesCierre": datos.get("ObservacionLiquidacion") or datos.get("Observacion"),
            "EstadoConciliacion": estado_conciliacion,
            "IdSucursal": id_sucursal,
            "SobrantePermaneceEnCamion": datos.get("SobrantePermaneceEnCamion", True),
            "ValorSobranteRevalorizado": float(datos.get("ValorSobranteRevalorizado") or 0.0)
        }
        res_rendicion = self.caller.LlamarUnRegistro(sql_rend, params_rend, commit=True)
        return res_rendicion

    # -------------------------------------------------------------
    # GENERADOR DIARIO Y REORDENAMIENTO 1..N (SUB-AGENTE A)
    # -------------------------------------------------------------
    def EjecutarGeneradorRutasDiarias(self, fecha: date | None = None) -> dict:
        """Invoca la función PostgreSQL fn_generar_rutas_diarias(p_fecha)."""
        fecha_evaluar = normalizar_fecha_bolivia(fecha)
        sql = 'SELECT public.fn_generar_rutas_diarias(:fecha) as resultado;'
        res = self.caller.LlamarUnRegistro(sql, {"fecha": fecha_evaluar}, commit=True)
        return res.get("resultado") if res and isinstance(res.get("resultado"), dict) else (res or {})

    def VerificarParadaOperadaHoy(self, id_punto_venta: int, id_ruta: int, fecha: date | None = None) -> bool:
        """
        Regla inquebrantable:
        Verifica si para este punto de venta hoy ya existe una entrega (Pedido entregado/en camino)
        o cobro (PagoPedido) en esta ruta o globalmente en la jornada en fecha local de Bolivia.
        """
        fecha_evaluar = normalizar_fecha_bolivia(fecha)

        sql = """
            SELECT COUNT(*) as total
            FROM "Pedido" p
            LEFT JOIN "AsignacionRuta" ar ON p."IdAsignacionRuta" = ar."IdAsignacionRuta"
            LEFT JOIN "PagoPedido" pp ON pp."IdPedido" = p."IdPedido"
            WHERE p."IdPuntoVenta" = :id_pv
              AND (
                  (ar."IdRutaDistribucion" = :id_ruta AND ar."FechaAsignacion" = :fecha)
                  OR ((p."FechaEntrega" AT TIME ZONE 'America/La_Paz')::date = :fecha)
                  OR ((pp."FechaPago" AT TIME ZONE 'America/La_Paz')::date = :fecha)
              )
              AND (
                  p."IdEstadoPedido" IN (2, 3) -- 2=En Camino, 3=Entregado
                  OR p."FechaEntrega" IS NOT NULL
                  OR (pp."IdPagoPedido" IS NOT NULL AND pp."Monto" > 0)
              );
        """
        res = self.caller.LlamarUnRegistro(sql, {"id_pv": id_punto_venta, "id_ruta": id_ruta, "fecha": fecha_evaluar}, commit=False)
        return bool(res and res.get("total", 0) > 0)

    def RecalcularOrdenParadasRuta(self, id_ruta: int) -> list[dict]:
        """
        Reordena compactamente las paradas de una ruta para asegurar una secuencia estricta 1..N sin huecos.
        Si se quita la #4, las paradas #5 y #6 pasan a ser #4 y #5 automáticamente.
        """
        sql_get = """
            SELECT "IdRutaPuntoVenta", "IdPuntoVenta", "OrdenVisita"
            FROM "RutaPuntoVenta"
            WHERE "IdRutaDistribucion" = :id_ruta
            ORDER BY "OrdenVisita" ASC, "IdRutaPuntoVenta" ASC;
        """
        paradas = self.caller.LlamarFuncion(sql_get, {"id_ruta": id_ruta}, commit=False)
        if not paradas:
            return []

        # Actualizar orden 1..N sin huecos
        for idx, p in enumerate(paradas, start=1):
            if p.get("OrdenVisita") != idx:
                self.caller.LlamarFuncion(
                    """
                    UPDATE "RutaPuntoVenta"
                    SET "OrdenVisita" = :nuevo_orden
                    WHERE "IdRutaPuntoVenta" = :id_rpv;
                    """,
                    {"nuevo_orden": idx, "id_rpv": p["IdRutaPuntoVenta"]},
                    commit=True
                )
                p["OrdenVisita"] = idx
        return paradas

    def InsertarParadaEnOrden(self, id_ruta: int, id_punto_venta: int, posicion: int | None = None) -> list[dict]:
        """
        Inserta una parada manual en Web o por ENTREGA_INMEDIATA del chofer en calle.
        Si se agrega en orden P (ej. después de la #2 -> posición 3),
        desplaza las paradas con orden >= 3 en +1 y asigna orden = 3 a la nueva parada.
        Luego ejecuta recalcular orden 1..N compacto.
        """
        sql_max = 'SELECT COALESCE(MAX("OrdenVisita"), 0) as max_o FROM "RutaPuntoVenta" WHERE "IdRutaDistribucion" = :id_ruta;'
        max_res = self.caller.LlamarUnRegistro(sql_max, {"id_ruta": id_ruta}, commit=False)
        max_o = int(max_res.get("max_o", 0)) if max_res else 0

        if posicion is None or posicion > (max_o + 1):
            posicion = max_o + 1
        elif posicion < 1:
            posicion = 1

        # 1. Desplazar paradas existentes con OrdenVisita >= posicion en +1
        sql_shift = """
            UPDATE "RutaPuntoVenta"
            SET "OrdenVisita" = "OrdenVisita" + 1
            WHERE "IdRutaDistribucion" = :id_ruta AND "OrdenVisita" >= :posicion;
        """
        self.caller.LlamarFuncion(sql_shift, {"id_ruta": id_ruta, "posicion": posicion}, commit=True)

        # 2. Insertar o actualizar la parada en la posicion solicitada
        sql_ins = """
            INSERT INTO "RutaPuntoVenta" ("IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita")
            VALUES (:id_ruta, :id_pv, :posicion)
            ON CONFLICT ("IdRutaDistribucion", "IdPuntoVenta")
            DO UPDATE SET "OrdenVisita" = EXCLUDED."OrdenVisita";
        """
        self.caller.LlamarFuncion(sql_ins, {"id_ruta": id_ruta, "id_pv": id_punto_venta, "posicion": posicion}, commit=True)

        # 3. Compactar para asegurar 1..N sin huecos
        return self.RecalcularOrdenParadasRuta(id_ruta)

    def QuitarParadaRuta(self, id_ruta: int, id_punto_venta: int, fecha: date | None = None) -> list[dict]:
        """
        Quita una parada de una ruta y recalcula el orden 1..N.
        Regla inquebrantable: Si ya tiene entrega o cobro realizado hoy, lanza error y prohíbe eliminarla.
        """
        if self.VerificarParadaOperadaHoy(id_punto_venta, id_ruta, fecha):
            raise ValueError(
                "Regla inquebrantable: La parada ya tiene entrega o cobro realizado hoy; está prohibido eliminarla o quitarla de la ruta hoy."
            )

        self.caller.LlamarFuncion(
            'DELETE FROM "RutaPuntoVenta" WHERE "IdRutaDistribucion" = :id_ruta AND "IdPuntoVenta" = :id_pv;',
            {"id_ruta": id_ruta, "id_pv": id_punto_venta},
            commit=True
        )
        return self.RecalcularOrdenParadasRuta(id_ruta)

    def MoverClienteDeRuta(self, id_punto_venta: int, id_ruta_origen: int, id_ruta_destino: int,
                           posicion_destino: int | None = None, fecha: date | None = None) -> dict:
        """
        Mueve un cliente PENDIENTE a otra ruta del mismo día o a la ruta de otro día de la semana.
        Regla inquebrantable: Si ya tiene entrega o cobro hoy en origen, lanza error y prohíbe moverla.
        Recalcula el orden 1..N tanto en la ruta origen como en la ruta destino.
        """
        if self.VerificarParadaOperadaHoy(id_punto_venta, id_ruta_origen, fecha):
            raise ValueError(
                "Regla inquebrantable: La parada ya tiene entrega o cobro realizado hoy; está prohibido moverla o cambiarla de ruta o día hoy."
            )

        # Quitar de origen
        self.caller.LlamarFuncion(
            'DELETE FROM "RutaPuntoVenta" WHERE "IdRutaDistribucion" = :id_o AND "IdPuntoVenta" = :id_pv;',
            {"id_o": id_ruta_origen, "id_pv": id_punto_venta},
            commit=True
        )
        paradas_origen = self.RecalcularOrdenParadasRuta(id_ruta_origen)

        # Insertar en destino
        paradas_destino = self.InsertarParadaEnOrden(id_ruta_destino, id_punto_venta, posicion_destino)

        return {
            "id_ruta_origen": id_ruta_origen,
            "paradas_origen": paradas_origen,
            "id_ruta_destino": id_ruta_destino,
            "paradas_destino": paradas_destino
        }

    # -------------------------------------------------------------
    # SOLICITUDES DE CARGA DE CAMIÓN
    # -------------------------------------------------------------
    def CrearSolicitudCarga(self, datos: dict) -> dict:
        id_asig = datos.get("IdAsignacionRuta") or datos.get("id_asignacion")
        id_chofer = datos.get("IdChofer") or datos.get("id_chofer")
        obs_chofer = datos.get("ObservacionChofer") or datos.get("observacion")
        items = datos.get("Items") or datos.get("items") or []

        sql_sol = """
            INSERT INTO public."solicitud_carga_camion" (
                "id_asignacion_ruta", "id_chofer", "estado", "observacion_chofer"
            ) VALUES (
                :id_asig, :id_chofer, 'PENDIENTE', :obs_chofer
            ) RETURNING *;
        """
        sol = self.caller.LlamarUnRegistro(sql_sol, {
            "id_asig": id_asig,
            "id_chofer": id_chofer,
            "obs_chofer": obs_chofer
        })
        id_sol = sol["id_solicitud"]

        detalles_insertados = []
        for it in items:
            if hasattr(it, "model_dump"):
                it = it.model_dump()
            elif hasattr(it, "__dict__"):
                it = it.__dict__
            p_id = it.get("IdPresentacion") or it.get("presentacion_id")
            s_rem = float(it.get("StockRemanente") if it.get("StockRemanente") is not None else (it.get("stock_remanente") or 0.0))
            s_sol = float(it.get("StockAdicionalSolicitado") if it.get("StockAdicionalSolicitado") is not None else (it.get("stock_adicional_solicitado") or 0.0))
            it_obs = it.get("Observacion") or it.get("observacion")

            sql_det = """
                INSERT INTO public."detalle_solicitud_carga_camion" (
                    "id_solicitud", "id_presentacion", "stock_remanente",
                    "stock_adicional_solicitado", "stock_adicional_aprobado", "observacion"
                ) VALUES (
                    :id_sol, :p_id, :s_rem, :s_sol, :s_sol, :it_obs
                ) RETURNING *;
            """
            d = self.caller.LlamarUnRegistro(sql_det, {
                "id_sol": id_sol,
                "p_id": p_id,
                "s_rem": s_rem,
                "s_sol": s_sol,
                "it_obs": it_obs
            })
            detalles_insertados.append(d)

        # Actualizar estado_operativo en AsignacionRuta
        self.caller.LlamarFuncion(
            'UPDATE public."AsignacionRuta" SET "estado_operativo" = \'CARGA_SOLICITADA\' WHERE "IdAsignacionRuta" = :id_asig;',
            {"id_asig": id_asig},
            commit=True
        )

        sol["Detalles"] = detalles_insertados
        return sol

    def ListarSolicitudesCarga(self, id_asignacion: int | None = None, estado: str | None = None) -> list[dict]:
        params = {}
        conds = []
        if id_asignacion is not None:
            conds.append('s."id_asignacion_ruta" = :id_asig')
            params["id_asig"] = id_asignacion
        if estado:
            conds.append('s."estado" = :estado')
            params["estado"] = estado

        where_sql = f"WHERE {' AND '.join(conds)}" if conds else ""

        sql = f"""
            SELECT 
                s."id_solicitud",
                s."id_asignacion_ruta",
                s."id_chofer",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "nombre_chofer",
                s."estado",
                s."observacion_chofer",
                s."observacion_admin",
                s."id_admin_revision",
                s."fecha_solicitud",
                s."fecha_revision",
                s."created_at",
                COALESCE(
                    json_agg(
                        json_build_object(
                            'id_detalle', d."id_detalle",
                            'id_presentacion', d."id_presentacion",
                            'stock_remanente', d."stock_remanente",
                            'stock_adicional_solicitado', d."stock_adicional_solicitado",
                            'stock_adicional_aprobado', d."stock_adicional_aprobado",
                            'observacion', d."observacion"
                        )
                    ) FILTER (WHERE d."id_detalle" IS NOT NULL),
                    '[]'::json
                ) as "detalles"
            FROM public."solicitud_carga_camion" s
            JOIN public."Usuario" u ON s."id_chofer" = u."IdUsuario"
            LEFT JOIN public."detalle_solicitud_carga_camion" d ON s."id_solicitud" = d."id_solicitud"
            {where_sql}
            GROUP BY s."id_solicitud", u."PrimerNombre", u."ApellidoPaterno"
            ORDER BY s."fecha_solicitud" DESC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerSolicitudCargaPorId(self, id_solicitud: int) -> dict | None:
        sql = """
            SELECT 
                s."id_solicitud",
                s."id_asignacion_ruta",
                s."id_chofer",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "nombre_chofer",
                r."IdSucursal" as "id_sucursal",
                r."NombreRuta" as "nombre_ruta",
                s."estado",
                s."observacion_chofer",
                s."observacion_admin",
                s."id_admin_revision",
                s."fecha_solicitud",
                s."fecha_revision",
                s."created_at"
            FROM public."solicitud_carga_camion" s
            JOIN public."Usuario" u ON s."id_chofer" = u."IdUsuario"
            LEFT JOIN public."AsignacionRuta" ar ON s."id_asignacion_ruta" = ar."IdAsignacionRuta"
            LEFT JOIN public."RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion"
            WHERE s."id_solicitud" = :id_sol;
        """
        sol = self.caller.LlamarUnRegistro(sql, {"id_sol": id_solicitud}, commit=False)
        if not sol:
            return None

        # Stock remanente real del chofer desde inventario_chofer
        sql_rem = """
            SELECT 
                ic.presentacion_id as id_presentacion,
                ic.presentacion_id as "IdPresentacion",
                pp."CodigoPresentacion" as codigo_presentacion,
                pp."CodigoPresentacion" as "CodigoPresentacion",
                prod."NombreProducto" as nombre_producto,
                prod."NombreProducto" as "NombreProducto",
                COALESCE(pp."TipoContenedor", 'Paquete') as tipo_contenedor,
                COALESCE(pp."TipoContenedor", 'Paquete') as "TipoContenedor",
                COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0)) as cantidad,
                COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0)) as stock_remanente,
                COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0)) as cantidad_remanente,
                ic.cantidad_cargada,
                ic.cantidad_vendida,
                ic.precio_vigente_carga
            FROM public.inventario_chofer ic
            JOIN public."PresentacionProducto" pp ON ic.presentacion_id = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE ic.chofer_id = :id_chofer
              AND COALESCE(ic.cantidad_remanente, GREATEST(ic.cantidad_cargada - ic.cantidad_vendida, 0)) > 0
            ORDER BY prod."NombreProducto" ASC, pp."CodigoPresentacion" ASC;
        """
        stock_rem = self.caller.LlamarFuncion(sql_rem, {"id_chofer": sol["id_chofer"]}, commit=False)
        sol["stock_remanente"] = stock_rem

        sql_det = """
            SELECT 
                d."id_detalle",
                d."id_solicitud",
                d."id_presentacion",
                pp."CodigoPresentacion",
                prod."NombreProducto",
                pp."TipoContenedor",
                COALESCE(d."stock_remanente", 0) as "stock_remanente",
                COALESCE(d."stock_adicional_solicitado", 0) as "stock_adicional_solicitado",
                COALESCE(d."stock_adicional_aprobado", 0) as "stock_adicional_aprobado",
                d."observacion"
            FROM public."detalle_solicitud_carga_camion" d
            JOIN public."PresentacionProducto" pp ON d."id_presentacion" = pp."IdPresentacion"
            JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
            WHERE d."id_solicitud" = :id_sol
            ORDER BY prod."NombreProducto" ASC;
        """
        detalles = self.caller.LlamarFuncion(sql_det, {"id_sol": id_solicitud}, commit=False)
        if not detalles:
            sql_sug = """
                SELECT 
                    NULL::integer as id_detalle,
                    pp."IdPresentacion" as id_presentacion,
                    pp."IdPresentacion" as "IdPresentacion",
                    pp."CodigoPresentacion" as "CodigoPresentacion",
                    pp."CodigoPresentacion" as codigo_presentacion,
                    prod."NombreProducto" as "NombreProducto",
                    prod."NombreProducto" as nombre_producto,
                    COALESCE(pp."TipoContenedor", 'Paquete') as "TipoContenedor",
                    COALESCE(pp."TipoContenedor", 'Paquete') as tipo_contenedor,
                    0.0 as stock_remanente,
                    0.0 as stock_adicional_solicitado,
                    0.0 as stock_adicional_aprobado,
                    'Sugerido para ruta' as observacion
                FROM public."PresentacionProducto" pp
                JOIN public."Producto" prod ON pp."IdProducto" = prod."IdProducto"
                WHERE pp."Activo" = true
                ORDER BY prod."NombreProducto" ASC, pp."CodigoPresentacion" ASC
                LIMIT 15;
            """
            detalles = self.caller.LlamarFuncion(sql_sug, {}, commit=False)

        sol["detalles"] = detalles
        sol["items"] = detalles
        sol["items_solicitados"] = detalles
        return sol

    def RevisarSolicitudCarga(self, id_solicitud: int, estado: str, id_admin: int,
                              obs_admin: str | None = None, items_aprobados: list[dict] | None = None) -> dict:
        estado_normalizado = estado.upper().strip()
        if estado_normalizado in ('APROBADO', 'APROBADA'):
            estado_db = 'APROBADA'
            nuevo_estado_op = 'APROBADA_EN_RUTA'
        elif estado_normalizado in ('OBSERVADO', 'OBSERVADA', 'CARGA_OBSERVADA'):
            estado_db = 'OBSERVADA'
            nuevo_estado_op = 'CARGA_OBSERVADA'
        elif estado_normalizado in ('RECHAZADO', 'RECHAZADA', 'CARGA_RECHAZADA'):
            estado_db = 'RECHAZADA'
            nuevo_estado_op = 'CARGA_RECHAZADA'
        elif estado_normalizado == 'PENDIENTE':
            estado_db = 'PENDIENTE'
            nuevo_estado_op = 'CARGA_SOLICITADA'
        else:
            raise ValueError("Estado de revisión no válido. Debe ser 'APROBADA', 'OBSERVADA' o 'RECHAZADA'.")

        sql_up = """
            UPDATE public."solicitud_carga_camion"
            SET "estado" = :estado,
                "id_admin_revision" = :id_admin,
                "observacion_admin" = :obs_admin,
                "fecha_revision" = now()
            WHERE "id_solicitud" = :id_sol
            RETURNING *;
        """
        sol = self.caller.LlamarUnRegistro(sql_up, {
            "estado": estado_db,
            "id_admin": id_admin,
            "obs_admin": obs_admin,
            "id_sol": id_solicitud
        })
        if not sol:
            return None

        id_asig = sol["id_asignacion_ruta"]

        # Si se especificaron cantidades aprobadas por item
        if items_aprobados:
            for it in items_aprobados:
                d_id = it.get("id_detalle")
                cant_aprobada = it.get("stock_adicional_aprobado") or it.get("cantidad_aprobada")
                if d_id and cant_aprobada is not None:
                    self.caller.LlamarFuncion(
                        'UPDATE public."detalle_solicitud_carga_camion" SET "stock_adicional_aprobado" = :cant WHERE "id_detalle" = :d_id;',
                        {"cant": float(cant_aprobada), "d_id": d_id},
                        commit=True
                    )

        self.caller.LlamarFuncion(
            'UPDATE public."AsignacionRuta" SET "estado_operativo" = :nuevo_estado, "Estado" = :estado_gen WHERE "IdAsignacionRuta" = :id_asig;',
            {
                "nuevo_estado": nuevo_estado_op,
                "estado_gen": "En Ruta" if nuevo_estado_op == "APROBADA_EN_RUTA" else "Asignada",
                "id_asig": id_asig
            },
            commit=True
        )

        return self.ObtenerSolicitudCargaPorId(id_solicitud)

    # -------------------------------------------------------------
    # AUDITORÍA / REVISIÓN WEB DE ENTREGAS Y COBROS
    # -------------------------------------------------------------
    def RevisarEntregaWeb(self, id_pedido: int, estado_revision: str, revisado_por_id: int, observacion: str | None = None) -> dict:
        estado_norm = estado_revision.upper().strip()
        if estado_norm not in ('PENDIENTE', 'APROBADO', 'OBSERVADO', 'RECHAZADO'):
            raise ValueError("Estado de revisión web inválido.")

        sql = """
            UPDATE public."Pedido"
            SET "estado_revision_web" = :est,
                "observacion_revision" = :obs,
                "revisado_por_id" = :rev_id,
                "fecha_revision" = now()
            WHERE "IdPedido" = :id_p
            RETURNING "IdPedido", "NumeroPedido", "estado_revision_web", "observacion_revision", "revisado_por_id", "fecha_revision";
        """
        return self.caller.LlamarUnRegistro(sql, {
            "est": estado_norm,
            "obs": observacion,
            "rev_id": revisado_por_id,
            "id_p": id_pedido
        })

    def RevisarPagoWeb(self, id_pago_pedido: int, estado_revision: str, revisado_por_id: int, observacion: str | None = None) -> dict:
        estado_norm = estado_revision.upper().strip()
        if estado_norm not in ('PENDIENTE', 'APROBADO', 'OBSERVADO', 'RECHAZADO'):
            raise ValueError("Estado de revisión web inválido.")

        sql = """
            UPDATE public."PagoPedido"
            SET "estado_revision_web" = :est,
                "observacion_revision" = :obs,
                "revisado_por_id" = :rev_id,
                "fecha_revision" = now()
            WHERE "IdPagoPedido" = :id_pago
            RETURNING "IdPagoPedido", "IdPedido", "Monto", "estado_revision_web", "observacion_revision", "revisado_por_id", "fecha_revision";
        """
        return self.caller.LlamarUnRegistro(sql, {
            "est": estado_norm,
            "obs": observacion,
            "rev_id": revisado_por_id,
            "id_pago": id_pago_pedido
        })
