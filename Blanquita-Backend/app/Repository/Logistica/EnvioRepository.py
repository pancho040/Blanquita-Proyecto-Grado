from datetime import date
from typing import List, Dict, Any, Optional
from decimal import Decimal
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Repository.DbCaller import DbCaller


class EnvioRepository:
    def __init__(self, db: Session):
        self.db = db
        self.caller = DbCaller(db)

    def obtener_nombre_usuario(self, id_usuario: int | None) -> Optional[str]:
        if not id_usuario:
            return None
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

    def obtener_precio_salida_vigente(self, presentacion_id: int, id_sucursal: int = 1) -> Decimal:
        row = self.caller.LlamarUnRegistro(
            """
                SELECT COALESCE(precio_salida, "PrecioUnitario", 0) AS precio_salida
                FROM public."PrecioProducto"
                WHERE "IdPresentacion" = :pid
                  AND ("IdSucursal" = :sid OR "IdSucursal" IS NULL)
                  AND "Activo" = TRUE
                ORDER BY ("IdSucursal" = :sid) DESC, "VigenteDesde" DESC, "IdPrecioProducto" DESC
                LIMIT 1;
            """,
            {"pid": presentacion_id, "sid": id_sucursal},
            commit=False,
        )
        if row and row.get("precio_salida") is not None:
            return Decimal(str(row["precio_salida"]))
        return Decimal("0")

    def listar_envios(
        self,
        estado: Optional[str] = None,
        id_sucursal: Optional[int] = None,
        busqueda: Optional[str] = None,
        fecha_desde: Optional[date] = None,
        fecha_hasta: Optional[date] = None,
        id_usuario: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        where_clauses = []
        params: Dict[str, Any] = {}

        if estado and estado.strip().upper() not in ("", "TODOS", "ALL"):
            where_clauses.append("e.estado = :estado")
            params["estado"] = estado.strip().upper()

        if id_sucursal is not None:
            where_clauses.append(
                "((e.origen_tipo = 'SUCURSAL' AND e.origen_id = :id_sucursal) "
                "OR (e.destino_tipo = 'SUCURSAL' AND e.destino_id = :id_sucursal))"
            )
            params["id_sucursal"] = id_sucursal

        if busqueda and busqueda.strip():
            where_clauses.append(
                """(
                    e.numero_guia ILIKE :busqueda
                    OR COALESCE(e.chofer_nombre, '') ILIKE :busqueda
                    OR COALESCE(e.camion_placa, '') ILIKE :busqueda
                    OR COALESCE(e.receptor_esperado_nombre, '') ILIKE :busqueda
                    OR COALESCE(e.aprobado_por_nombre, '') ILIKE :busqueda
                    OR COALESCE(s_orig.nombre, '') ILIKE :busqueda
                    OR COALESCE(s_dest.nombre, '') ILIKE :busqueda
                    OR COALESCE(pl.nombre, '') ILIKE :busqueda
                )"""
            )
            params["busqueda"] = f"%{busqueda.strip()}%"

        if fecha_desde is not None:
            where_clauses.append("COALESCE(e.fecha_despacho, e.created_at)::date >= :fecha_desde")
            params["fecha_desde"] = fecha_desde

        if fecha_hasta is not None:
            where_clauses.append("COALESCE(e.fecha_despacho, e.created_at)::date <= :fecha_hasta")
            params["fecha_hasta"] = fecha_hasta

        if id_usuario is not None:
            where_clauses.append(
                "(e.usuario_despacho_id = :id_usuario "
                "OR e.usuario_recepcion_id = :id_usuario "
                "OR e.receptor_esperado_id = :id_usuario "
                "OR e.aprobado_por_id = :id_usuario)"
            )
            params["id_usuario"] = id_usuario

        filtro = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        sql = f"""
            SELECT 
                e.id,
                e.numero_guia,
                e.origen_tipo,
                e.origen_id,
                CASE 
                    WHEN e.origen_tipo = 'PLANTA' THEN pl.nombre
                    ELSE s_orig.nombre 
                END as origen_nombre,
                e.destino_tipo,
                e.destino_id,
                CASE 
                    WHEN e.destino_tipo = 'PLANTA' THEN pl_dest.nombre
                    ELSE s_dest.nombre 
                END as destino_nombre,
                e.estado,
                e.descuento_planta_aplicado,
                e.chofer_nombre,
                e.camion_placa,
                e.usuario_despacho_id,
                NULLIF(TRIM(CONCAT(COALESCE(ud."PrimerNombre", ''), ' ', COALESCE(ud."ApellidoPaterno", ''))), '') as usuario_despacho_nombre,
                e.usuario_recepcion_id,
                NULLIF(TRIM(CONCAT(COALESCE(ur."PrimerNombre", ''), ' ', COALESCE(ur."ApellidoPaterno", ''))), '') as usuario_recepcion_nombre,
                e.fecha_despacho,
                e.fecha_recepcion,
                e.created_at,
                e.observaciones,
                COALESCE(e.precio_salida_total, 0) as precio_salida_total,
                e.receptor_esperado_id,
                COALESCE(
                    e.receptor_esperado_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(ure."PrimerNombre", ''), ' ', COALESCE(ure."ApellidoPaterno", ''))), '')
                ) as receptor_esperado_nombre,
                e.aprobado_por_id,
                COALESCE(
                    e.aprobado_por_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(ua."PrimerNombre", ''), ' ', COALESCE(ua."ApellidoPaterno", ''))), '')
                ) as aprobado_por_nombre
            FROM public.envios_inventario e
            LEFT JOIN public.plantas pl ON e.origen_tipo = 'PLANTA' AND e.origen_id = pl.id
            LEFT JOIN public.sucursales s_orig ON e.origen_tipo = 'SUCURSAL' AND e.origen_id = s_orig.id
            LEFT JOIN public.plantas pl_dest ON e.destino_tipo = 'PLANTA' AND e.destino_id = pl_dest.id
            LEFT JOIN public.sucursales s_dest ON e.destino_tipo = 'SUCURSAL' AND e.destino_id = s_dest.id
            LEFT JOIN public."Usuario" ud ON e.usuario_despacho_id = ud."IdUsuario"
            LEFT JOIN public."Usuario" ur ON e.usuario_recepcion_id = ur."IdUsuario"
            LEFT JOIN public."Usuario" ure ON e.receptor_esperado_id = ure."IdUsuario"
            LEFT JOIN public."Usuario" ua ON e.aprobado_por_id = ua."IdUsuario"
            {filtro}
            ORDER BY e.created_at DESC;
        """
        envios = self.caller.LlamarFuncion(sql, params, commit=False)

        if not envios:
            return []

        envio_ids = [envio["id"] for envio in envios]
        detalles_map = self.listar_detalles_envios_batch(envio_ids)
        mermas_map = self.listar_mermas_envios_batch(envio_ids)

        for envio in envios:
            envio_id = envio["id"]
            envio["detalles"] = detalles_map.get(envio_id, [])
            envio["mermas"] = mermas_map.get(envio_id, [])

        return envios

    def listar_detalles_envios_batch(self, envio_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        if not envio_ids:
            return {}
        sql = """
            SELECT 
                d.id,
                d.envio_id,
                d.presentacion_id,
                p."CodigoPresentacion" as codigo_presentacion,
                prod."NombreProducto" as nombre_producto,
                p."TipoContenedor" as tipo_contenedor,
                d.cantidad_enviada,
                d.cantidad_recibida,
                COALESCE(d.precio_salida_unitario, 0) as precio_salida_unitario
            FROM public.detalles_envio_inventario d
            JOIN public."PresentacionProducto" p ON d.presentacion_id = p."IdPresentacion"
            JOIN public."Producto" prod ON p."IdProducto" = prod."IdProducto"
            WHERE d.envio_id = ANY(:envio_ids)
            ORDER BY d.id ASC;
        """
        filas = self.caller.LlamarFuncion(sql, {"envio_ids": envio_ids}, commit=False)
        resultado: Dict[int, List[Dict[str, Any]]] = {eid: [] for eid in envio_ids}
        for f in filas:
            eid = f["envio_id"]
            if eid in resultado:
                resultado[eid].append(f)
        return resultado

    def listar_mermas_envios_batch(self, envio_ids: List[int]) -> Dict[int, List[Dict[str, Any]]]:
        if not envio_ids:
            return {}
        sql = """
            SELECT 
                m.id,
                m.envio_id,
                m.presentacion_id,
                p."CodigoPresentacion" as codigo_presentacion,
                m.cantidad_merma,
                m.motivo,
                m.fecha_registro
            FROM public.mermas_envio m
            JOIN public."PresentacionProducto" p ON m.presentacion_id = p."IdPresentacion"
            WHERE m.envio_id = ANY(:envio_ids)
            ORDER BY m.id ASC;
        """
        filas = self.caller.LlamarFuncion(sql, {"envio_ids": envio_ids}, commit=False)
        resultado: Dict[int, List[Dict[str, Any]]] = {eid: [] for eid in envio_ids}
        for f in filas:
            eid = f["envio_id"]
            if eid in resultado:
                resultado[eid].append(f)
        return resultado

    def obtener_envio(self, envio_id: int) -> Optional[Dict[str, Any]]:
        sql = """
            SELECT 
                e.id,
                e.numero_guia,
                e.origen_tipo,
                e.origen_id,
                CASE 
                    WHEN e.origen_tipo = 'PLANTA' THEN pl.nombre
                    ELSE s_orig.nombre 
                END as origen_nombre,
                e.destino_tipo,
                e.destino_id,
                CASE 
                    WHEN e.destino_tipo = 'PLANTA' THEN pl_dest.nombre
                    ELSE s_dest.nombre 
                END as destino_nombre,
                e.estado,
                e.descuento_planta_aplicado,
                e.chofer_nombre,
                e.camion_placa,
                e.usuario_despacho_id,
                NULLIF(TRIM(CONCAT(COALESCE(ud."PrimerNombre", ''), ' ', COALESCE(ud."ApellidoPaterno", ''))), '') as usuario_despacho_nombre,
                e.usuario_recepcion_id,
                NULLIF(TRIM(CONCAT(COALESCE(ur."PrimerNombre", ''), ' ', COALESCE(ur."ApellidoPaterno", ''))), '') as usuario_recepcion_nombre,
                e.fecha_despacho,
                e.fecha_recepcion,
                e.created_at,
                e.observaciones,
                COALESCE(e.precio_salida_total, 0) as precio_salida_total,
                e.receptor_esperado_id,
                COALESCE(
                    e.receptor_esperado_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(ure."PrimerNombre", ''), ' ', COALESCE(ure."ApellidoPaterno", ''))), '')
                ) as receptor_esperado_nombre,
                e.aprobado_por_id,
                COALESCE(
                    e.aprobado_por_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(ua."PrimerNombre", ''), ' ', COALESCE(ua."ApellidoPaterno", ''))), '')
                ) as aprobado_por_nombre
            FROM public.envios_inventario e
            LEFT JOIN public.plantas pl ON e.origen_tipo = 'PLANTA' AND e.origen_id = pl.id
            LEFT JOIN public.sucursales s_orig ON e.origen_tipo = 'SUCURSAL' AND e.origen_id = s_orig.id
            LEFT JOIN public.plantas pl_dest ON e.destino_tipo = 'PLANTA' AND e.destino_id = pl_dest.id
            LEFT JOIN public.sucursales s_dest ON e.destino_tipo = 'SUCURSAL' AND e.destino_id = s_dest.id
            LEFT JOIN public."Usuario" ud ON e.usuario_despacho_id = ud."IdUsuario"
            LEFT JOIN public."Usuario" ur ON e.usuario_recepcion_id = ur."IdUsuario"
            LEFT JOIN public."Usuario" ure ON e.receptor_esperado_id = ure."IdUsuario"
            LEFT JOIN public."Usuario" ua ON e.aprobado_por_id = ua."IdUsuario"
            WHERE e.id = :id;
        """
        envio = self.caller.LlamarUnRegistro(sql, {"id": envio_id}, commit=False)
        if envio:
            envio["detalles"] = self.listar_detalles_envio(envio_id)
            envio["mermas"] = self.listar_mermas_envio(envio_id)
        return envio

    def listar_detalles_envio(self, envio_id: int) -> List[Dict[str, Any]]:
        sql = """
            SELECT 
                d.id,
                d.presentacion_id,
                p."CodigoPresentacion" as codigo_presentacion,
                prod."NombreProducto" as nombre_producto,
                p."TipoContenedor" as tipo_contenedor,
                d.cantidad_enviada,
                d.cantidad_recibida,
                COALESCE(d.precio_salida_unitario, 0) as precio_salida_unitario
            FROM public.detalles_envio_inventario d
            JOIN public."PresentacionProducto" p ON d.presentacion_id = p."IdPresentacion"
            JOIN public."Producto" prod ON p."IdProducto" = prod."IdProducto"
            WHERE d.envio_id = :envio_id
            ORDER BY d.id ASC;
        """
        return self.caller.LlamarFuncion(sql, {"envio_id": envio_id}, commit=False)

    def listar_mermas_envio(self, envio_id: int) -> List[Dict[str, Any]]:
        sql = """
            SELECT 
                m.id,
                m.presentacion_id,
                p."CodigoPresentacion" as codigo_presentacion,
                m.cantidad_merma,
                m.motivo,
                m.fecha_registro
            FROM public.mermas_envio m
            JOIN public."PresentacionProducto" p ON m.presentacion_id = p."IdPresentacion"
            WHERE m.envio_id = :envio_id
            ORDER BY m.id ASC;
        """
        return self.caller.LlamarFuncion(sql, {"envio_id": envio_id}, commit=False)
