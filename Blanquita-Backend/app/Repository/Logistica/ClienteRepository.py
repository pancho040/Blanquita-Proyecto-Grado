import json
from typing import Any, Optional
from sqlalchemy.orm import Session
from app.Repository.DbCaller import DbCaller


class ClienteRepository:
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

    def ListarClientes(
        self,
        busqueda: str = "",
        id_estado: int | None = None,
        limit: int | None = None,
        offset: int | None = None,
        id_sucursal: int | None = None,
        solo_pendientes_aprobacion: bool | None = None,
    ) -> list[dict]:
        params: dict[str, Any] = {}
        where_clauses = []

        if id_sucursal is not None:
            where_clauses.append('c."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        if busqueda:
            where_clauses.append('(c."RazonSocial" ILIKE :busqueda OR c."NitCi" ILIKE :busqueda OR c."NombreComercial" ILIKE :busqueda)')
            params["busqueda"] = f"%{busqueda}%"

        if id_estado is not None:
            where_clauses.append('c."IdEstadoCliente" = :id_estado')
            params["id_estado"] = id_estado

        if solo_pendientes_aprobacion:
            where_clauses.append("UPPER(COALESCE(c.estado_aprobacion_web, 'APROBADO')) = 'PENDIENTE'")

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        limit_sql = ""
        if limit is not None:
            limit_sql = "LIMIT :limit OFFSET :offset"
            params["limit"] = limit
            params["offset"] = offset or 0

        sql = f"""
            SELECT 
                c."IdCliente",
                c."IdEstadoCliente",
                ec."NombreEstado",
                c."RazonSocial",
                c."NombreComercial",
                c."NitCi",
                c."Telefono",
                c."CorreoElectronico",
                c."Direccion",
                c."Latitud",
                c."Longitud",
                COALESCE(c."LimiteCreditoBs", 0) as "LimiteCreditoBs",
                COALESCE(c."DiasCredito", 0) as "DiasCredito",
                COALESCE(c."BloqueadoPorMora", FALSE) as "BloqueadoPorMora",
                c."FechaRegistro",
                c."Observacion",
                c."IdSucursal",
                COALESCE(c.estado_aprobacion_web, 'APROBADO') as estado_aprobacion_web,
                c.id_zona_detectada,
                c.rutas_sugeridas_json,
                z."NombreZona" as "NombreZonaDetectada",
                COUNT(pv."IdPuntoVenta") as "TotalPuntosVenta"
            FROM "Cliente" c
            JOIN "EstadoCliente" ec ON c."IdEstadoCliente" = ec."IdEstadoCliente"
            LEFT JOIN "ZonaDistribucion" z ON c.id_zona_detectada = z."IdZonaDistribucion"
            LEFT JOIN "PuntoVenta" pv ON c."IdCliente" = pv."IdCliente" AND pv."Activo" = TRUE
            {where_sql}
            GROUP BY c."IdCliente", ec."NombreEstado", c."IdSucursal", z."NombreZona"
            ORDER BY
                CASE WHEN UPPER(COALESCE(c.estado_aprobacion_web, 'APROBADO')) = 'PENDIENTE' THEN 0 ELSE 1 END ASC,
                c."RazonSocial" ASC,
                c."IdCliente" ASC
            {limit_sql};
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ListarClientesSimple(self) -> list[dict]:
        sql = """
            SELECT 
                c."IdCliente",
                c."RazonSocial",
                c."NombreComercial",
                c."NitCi",
                COALESCE(c."CiudadDestino", 'Sucre') as "Ciudad"
            FROM "Cliente" c
            WHERE COALESCE(c."IdEstadoCliente", 1) = 1
            ORDER BY c."RazonSocial" ASC;
        """
        return self.caller.LlamarFuncion(sql, commit=False)

    def ObtenerClientePorId(self, id_cliente: int) -> dict | None:
        sql = """
            SELECT 
                c."IdCliente",
                c."IdEstadoCliente",
                ec."NombreEstado",
                c."RazonSocial",
                c."NombreComercial",
                c."NitCi",
                c."Telefono",
                c."CorreoElectronico",
                c."Direccion",
                c."Latitud",
                c."Longitud",
                COALESCE(c."LimiteCreditoBs", 0) as "LimiteCreditoBs",
                COALESCE(c."DiasCredito", 0) as "DiasCredito",
                COALESCE(c."BloqueadoPorMora", FALSE) as "BloqueadoPorMora",
                c."FechaRegistro",
                c."Observacion",
                c."IdSucursal",
                COALESCE(c.estado_aprobacion_web, 'APROBADO') as estado_aprobacion_web,
                c.id_zona_detectada,
                c.rutas_sugeridas_json,
                z."NombreZona" as "NombreZonaDetectada"
            FROM "Cliente" c
            JOIN "EstadoCliente" ec ON c."IdEstadoCliente" = ec."IdEstadoCliente"
            LEFT JOIN "ZonaDistribucion" z ON c.id_zona_detectada = z."IdZonaDistribucion"
            WHERE c."IdCliente" = :id_cliente;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_cliente": id_cliente}, commit=False)

    def ObtenerClientePorNit(self, nit_ci: str) -> dict | None:
        if not nit_ci or not str(nit_ci).strip():
            return None
        sql = 'SELECT "IdCliente", "RazonSocial", "NitCi" FROM "Cliente" WHERE "NitCi" = :nit_ci LIMIT 1;'
        return self.caller.LlamarUnRegistro(sql, {"nit_ci": nit_ci.strip()}, commit=False)

    def CrearCliente(self, datos: dict, id_usuario_registro: int) -> dict:
        rutas_json = datos.get("rutas_sugeridas_json")
        if rutas_json is not None and not isinstance(rutas_json, str):
            rutas_json = json.dumps(rutas_json, default=str)

        sql = """
            INSERT INTO "Cliente" (
                "IdEstadoCliente", "RazonSocial", "NombreComercial", "NitCi", 
                "Telefono", "CorreoElectronico", "Direccion", "Latitud", "Longitud", 
                "LimiteCreditoBs", "DiasCredito", "IdUsuarioRegistro", "Observacion", "IdSucursal",
                estado_aprobacion_web, id_zona_detectada, rutas_sugeridas_json
            ) VALUES (
                :IdEstadoCliente, :RazonSocial, :NombreComercial, :NitCi,
                :Telefono, :CorreoElectronico, :Direccion, :Latitud, :Longitud,
                :LimiteCreditoBs, :DiasCredito, :IdUsuarioRegistro, :Observacion, :IdSucursal,
                :estado_aprobacion_web, :id_zona_detectada, CAST(:rutas_sugeridas_json AS jsonb)
            ) RETURNING "IdCliente";
        """
        params = {
            "IdEstadoCliente": datos.get("IdEstadoCliente", 1),
            "RazonSocial": datos["RazonSocial"],
            "NombreComercial": datos.get("NombreComercial"),
            "NitCi": datos.get("NitCi"),
            "Telefono": datos.get("Telefono"),
            "CorreoElectronico": datos.get("CorreoElectronico"),
            "Direccion": datos.get("Direccion"),
            "Latitud": datos.get("Latitud"),
            "Longitud": datos.get("Longitud"),
            "LimiteCreditoBs": datos.get("LimiteCreditoBs") if datos.get("LimiteCreditoBs") is not None else 0,
            "DiasCredito": datos.get("DiasCredito") if datos.get("DiasCredito") is not None else 0,
            "IdUsuarioRegistro": id_usuario_registro,
            "Observacion": datos.get("Observacion"),
            "IdSucursal": datos.get("IdSucursal"),
            "estado_aprobacion_web": (datos.get("estado_aprobacion_web") or "APROBADO").upper(),
            "id_zona_detectada": datos.get("id_zona_detectada"),
            "rutas_sugeridas_json": rutas_json,
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ActualizarCliente(self, id_cliente: int, datos: dict) -> dict | None:
        columnas_permitidas = {
            "RazonSocial": '"RazonSocial"',
            "NombreComercial": '"NombreComercial"',
            "NitCi": '"NitCi"',
            "Telefono": '"Telefono"',
            "CorreoElectronico": '"CorreoElectronico"',
            "Direccion": '"Direccion"',
            "Latitud": '"Latitud"',
            "Longitud": '"Longitud"',
            "LimiteCreditoBs": '"LimiteCreditoBs"',
            "DiasCredito": '"DiasCredito"',
            "BloqueadoPorMora": '"BloqueadoPorMora"',
            "IdEstadoCliente": '"IdEstadoCliente"',
            "Observacion": '"Observacion"',
            "IdSucursal": '"IdSucursal"',
            "estado_aprobacion_web": "estado_aprobacion_web",
            "id_zona_detectada": "id_zona_detectada",
            "id_ruta_sugerida": "id_ruta_sugerida",
        }
        campos = []
        params: dict[str, Any] = {"id_cliente": id_cliente}

        for k, v in datos.items():
            if k == "rutas_sugeridas_json":
                if v is not None:
                    campos.append("rutas_sugeridas_json = CAST(:rutas_sugeridas_json AS jsonb)")
                    params["rutas_sugeridas_json"] = v if isinstance(v, str) else json.dumps(v, default=str)
                continue
            if k in columnas_permitidas and v is not None:
                val = str(v).upper() if k == "estado_aprobacion_web" else v
                campos.append(f"{columnas_permitidas[k]} = :{k}")
                params[k] = val

        if not campos:
            return self.ObtenerClientePorId(id_cliente)

        sql = f"""
            UPDATE "Cliente"
            SET {", ".join(campos)}
            WHERE "IdCliente" = :id_cliente
            RETURNING "IdCliente";
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def ListarPuntosVentaPorCliente(self, id_cliente: int) -> list[dict]:
        sql = """
            SELECT 
                "IdPuntoVenta", "IdCliente", "NombrePuntoVenta", 
                "Direccion", "Latitud", "Longitud", "Referencia", "Activo"
            FROM "PuntoVenta"
            WHERE "IdCliente" = :id_cliente
            ORDER BY "IdPuntoVenta" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"id_cliente": id_cliente}, commit=False)

    def CrearPuntoVenta(self, id_cliente: int, datos: dict) -> dict:
        sql = """
            INSERT INTO "PuntoVenta" (
                "IdCliente", "NombrePuntoVenta", "Direccion", 
                "Latitud", "Longitud", "Referencia", "Activo"
            ) VALUES (
                :IdCliente, :NombrePuntoVenta, :Direccion,
                :Latitud, :Longitud, :Referencia, :Activo
            ) RETURNING "IdPuntoVenta";
        """
        params = {
            "IdCliente": id_cliente,
            "NombrePuntoVenta": datos["NombrePuntoVenta"],
            "Direccion": datos["Direccion"],
            "Latitud": datos.get("Latitud"),
            "Longitud": datos.get("Longitud"),
            "Referencia": datos.get("Referencia"),
            "Activo": datos.get("Activo", True)
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ListarTodosPuntosVentaActivos(self, id_sucursal: int | None = None) -> list[dict]:
        where_clauses = ['pv."Activo" = TRUE', 'c."IdEstadoCliente" = 1']
        params = {}
        if id_sucursal is not None:
            where_clauses.append('c."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        where_sql = " AND ".join(where_clauses)
        sql = f"""
            SELECT 
                pv."IdPuntoVenta",
                pv."IdCliente",
                c."IdSucursal",
                c."RazonSocial" as "NombreCliente",
                pv."NombrePuntoVenta",
                pv."Direccion",
                pv."Latitud",
                pv."Longitud",
                pv."Referencia"
            FROM "PuntoVenta" pv
            JOIN "Cliente" c ON pv."IdCliente" = c."IdCliente"
            WHERE {where_sql}
            ORDER BY c."RazonSocial", pv."NombrePuntoVenta";
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    # -------------------------------------------------------------------------
    # ZONAS Y RUTAS SUGERIDAS / APROBACIÓN WEB
    # -------------------------------------------------------------------------
    def ListarZonasActivas(self, id_sucursal: Optional[int] = None) -> list[dict]:
        where_clauses = ['z."Activa" = TRUE']
        params: dict[str, Any] = {}
        if id_sucursal is not None:
            where_clauses.append('z."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        sql = f"""
            SELECT
                z."IdZonaDistribucion",
                z."NombreZona",
                z."Ciudad",
                z."Descripcion",
                z."IdSucursal",
                z.poligono_geojson,
                z.centro_lat,
                z.centro_lng,
                COALESCE(z.radio_metros, 1600) AS radio_metros
            FROM public."ZonaDistribucion" z
            WHERE {" AND ".join(where_clauses)}
            ORDER BY z."IdZonaDistribucion" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ListarRutasActivasPorZonaOSucursal(
        self,
        id_zona: Optional[int] = None,
        id_sucursal: Optional[int] = None,
    ) -> list[dict]:
        where_clauses = ['r."Activa" = TRUE']
        params: dict[str, Any] = {}
        if id_zona is not None:
            where_clauses.append('r."IdZonaDistribucion" = :id_zona')
            params["id_zona"] = id_zona
        if id_sucursal is not None:
            where_clauses.append('r."IdSucursal" = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        sql = f"""
            SELECT
                r."IdRutaDistribucion",
                r."IdZonaDistribucion",
                z."NombreZona",
                r."IdSucursal",
                r."NombreRuta",
                COALESCE(r.dia_semana, r."DiaSemana") AS "DiaSemana",
                COALESCE(r.dia_semana, r."DiaSemana") AS dia_semana,
                r."Descripcion",
                r.id_chofer_por_defecto,
                NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), '') AS "NombreChoferPorDefecto",
                COUNT(rpv."IdPuntoVenta") AS "TotalPuntosVenta"
            FROM public."RutaDistribucion" r
            JOIN public."ZonaDistribucion" z ON r."IdZonaDistribucion" = z."IdZonaDistribucion"
            LEFT JOIN public."Usuario" u ON r.id_chofer_por_defecto = u."IdUsuario"
            LEFT JOIN public."RutaPuntoVenta" rpv ON r."IdRutaDistribucion" = rpv."IdRutaDistribucion"
            WHERE {" AND ".join(where_clauses)}
            GROUP BY r."IdRutaDistribucion", z."NombreZona", u."PrimerNombre", u."ApellidoPaterno"
            ORDER BY COALESCE(r.dia_semana, r."DiaSemana") ASC NULLS LAST, r."NombreRuta" ASC;
        """
        return self.caller.LlamarFuncion(sql, params, commit=False)

    def ObtenerRutaPorId(self, id_ruta: int) -> dict | None:
        sql = """
            SELECT
                r."IdRutaDistribucion",
                r."IdZonaDistribucion",
                r."NombreRuta",
                r."IdSucursal",
                COALESCE(r.dia_semana, r."DiaSemana") AS dia_semana,
                r."Activa"
            FROM public."RutaDistribucion" r
            WHERE r."IdRutaDistribucion" = :id_ruta
            LIMIT 1;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_ruta": id_ruta}, commit=False)

    def AgregarPuntoVentaARuta(self, id_ruta: int, id_punto_venta: int) -> dict:
        existente = self.caller.LlamarUnRegistro(
            """
                SELECT "IdRutaPuntoVenta", "IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita"
                FROM public."RutaPuntoVenta"
                WHERE "IdRutaDistribucion" = :id_ruta AND "IdPuntoVenta" = :id_pv
                LIMIT 1;
            """,
            {"id_ruta": id_ruta, "id_pv": id_punto_venta},
            commit=False,
        )
        if existente:
            return existente

        max_row = self.caller.LlamarUnRegistro(
            """
                SELECT COALESCE(MAX("OrdenVisita"), 0) AS max_orden
                FROM public."RutaPuntoVenta"
                WHERE "IdRutaDistribucion" = :id_ruta;
            """,
            {"id_ruta": id_ruta},
            commit=False,
        )
        siguiente_orden = int((max_row or {}).get("max_orden") or 0) + 1

        return self.caller.LlamarUnRegistro(
            """
                INSERT INTO public."RutaPuntoVenta" (
                    "IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita", frecuencia_visita, dias_visita
                ) VALUES (
                    :id_ruta, :id_pv, :orden, 'SEMANAL', 'TODOS'
                )
                RETURNING "IdRutaPuntoVenta", "IdRutaDistribucion", "IdPuntoVenta", "OrdenVisita";
            """,
            {"id_ruta": id_ruta, "id_pv": id_punto_venta, "orden": siguiente_orden},
            commit=False,
        )
