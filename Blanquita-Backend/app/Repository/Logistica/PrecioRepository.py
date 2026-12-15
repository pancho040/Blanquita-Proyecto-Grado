from datetime import date
from decimal import Decimal
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Repository.DbCaller import DbCaller
from app.Services.Common.NotificationService import NotificationService
from app.Services.Usuario.AuditService import AuditService


class PrecioRepository:
    def __init__(self, db: Session):
        self.db = db
        self.caller = DbCaller(db)

    def _obtener_nombre_usuario(self, id_usuario: int | None, fallback: str | None = None) -> str:
        if fallback and str(fallback).strip():
            return str(fallback).strip()
        if not id_usuario:
            return "Sistema"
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

    def ListarPreciosVigentes(self, id_sucursal: int = 1) -> list[dict]:
        sql = """
            SELECT * FROM (
                SELECT DISTINCT ON (p."IdPresentacion")
                    p."IdPresentacion",
                    prod."NombreProducto",
                    p."TipoContenedor",
                    p."CantidadRollosUnidades",
                    p."CodigoPresentacion",
                    pp."IdPrecioProducto",
                    pp."PrecioUnitario",
                    COALESCE(pp.precio_salida, pp."PrecioUnitario") as precio_salida,
                    COALESCE(pp.precio_venta, pp."PrecioUnitario") as precio_venta,
                    pp."PrecioMayorista",
                    pp."CantidadMinimaMayorista",
                    pp."VigenteDesde",
                    pp.editado_por_id,
                    COALESCE(
                        pp.editado_por_nombre,
                        NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), '')
                    ) as editado_por_nombre,
                    COALESCE(pp."IdSucursal", :id_sucursal) as "IdSucursal",
                    COALESCE(pp."Activo", FALSE) as "Activo"
                FROM "PresentacionProducto" p
                JOIN "Producto" prod ON p."IdProducto" = prod."IdProducto"
                LEFT JOIN "PrecioProducto" pp ON p."IdPresentacion" = pp."IdPresentacion" 
                     AND (pp."IdSucursal" = :id_sucursal OR pp."IdSucursal" IS NULL)
                     AND pp."Activo" = TRUE
                LEFT JOIN public."Usuario" u ON pp.editado_por_id = u."IdUsuario"
                ORDER BY p."IdPresentacion", (pp."IdSucursal" = :id_sucursal) DESC, pp."IdPrecioProducto" DESC
            ) sub
            ORDER BY sub."NombreProducto", sub."TipoContenedor";
        """
        return self.caller.LlamarFuncion(sql, {"id_sucursal": id_sucursal}, commit=False)

    def GuardarPrecio(
        self,
        datos: dict,
        id_usuario: int | None = None,
        nombre_usuario: str | None = None,
    ) -> dict:
        id_presentacion = datos["IdPresentacion"]
        id_sucursal = datos.get("IdSucursal") or 1

        # Resolver precio_venta y mantener PrecioUnitario = precio_venta por retrocompatibilidad
        precio_venta_raw = datos.get("precio_venta")
        if precio_venta_raw is None:
            precio_venta_raw = datos.get("PrecioVenta")
        if precio_venta_raw is None:
            precio_venta_raw = datos.get("PrecioUnitario")
        if precio_venta_raw is None or float(precio_venta_raw) <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe especificar un precio de venta válido mayor a 0.",
            )
        precio_nuevo = float(precio_venta_raw)

        # 1. Obtener precio anterior para la sucursal
        sql_ant = """
            SELECT
                "PrecioUnitario",
                "PrecioMayorista",
                COALESCE(precio_salida, "PrecioUnitario") as precio_salida,
                COALESCE(precio_venta, "PrecioUnitario") as precio_venta
            FROM "PrecioProducto" 
            WHERE "IdPresentacion" = :id_p 
              AND ("IdSucursal" = :sucursal OR "IdSucursal" IS NULL)
              AND "Activo" = TRUE 
            ORDER BY ("IdSucursal" = :sucursal) DESC, "IdPrecioProducto" DESC 
            LIMIT 1;
        """
        precio_ant = self.caller.LlamarUnRegistro(
            sql_ant, {"id_p": id_presentacion, "sucursal": id_sucursal}, commit=False
        )
        precio_ant_val = (
            float(precio_ant["PrecioUnitario"])
            if precio_ant and precio_ant.get("PrecioUnitario") is not None
            else 0.0
        )
        precio_salida_ant = (
            float(precio_ant["precio_salida"])
            if precio_ant and precio_ant.get("precio_salida") is not None
            else precio_ant_val
        )

        precio_salida_raw = datos.get("precio_salida")
        if precio_salida_raw is None:
            precio_salida_raw = datos.get("PrecioSalida")
        precio_salida_val = float(precio_salida_raw) if precio_salida_raw is not None else precio_nuevo

        editado_por_nombre = self._obtener_nombre_usuario(id_usuario, nombre_usuario)
        vigente_desde = datos.get("VigenteDesde") or date.today()

        # 2. Desactivar precio anterior vigente en esa sucursal
        self.caller.LlamarFuncion(
            """
            UPDATE "PrecioProducto" 
            SET "Activo" = FALSE 
            WHERE "IdPresentacion" = :id_presentacion 
              AND ("IdSucursal" = :sucursal OR "IdSucursal" IS NULL);
            """,
            {"id_presentacion": id_presentacion, "sucursal": id_sucursal},
            commit=False,
        )

        # 3. Insertar nuevo precio con precio_salida, precio_venta y trazabilidad de editor
        sql_ins = """
            INSERT INTO "PrecioProducto" (
                "IdPresentacion", "IdSucursal", "PrecioUnitario", "PrecioMayorista",
                "CantidadMinimaMayorista", "VigenteDesde", "Activo",
                precio_salida, precio_venta, editado_por_id, editado_por_nombre
            ) VALUES (
                :IdPresentacion, :IdSucursal, :PrecioUnitario, :PrecioMayorista,
                :CantidadMinimaMayorista, :VigenteDesde, TRUE,
                :precio_salida, :precio_venta, :editado_por_id, :editado_por_nombre
            ) RETURNING
                "IdPrecioProducto",
                "IdPresentacion",
                "IdSucursal",
                "PrecioUnitario",
                precio_salida,
                precio_venta,
                "PrecioMayorista",
                "CantidadMinimaMayorista",
                "VigenteDesde",
                editado_por_id,
                editado_por_nombre,
                "Activo";
        """
        datos_insert = {
            "IdPresentacion": id_presentacion,
            "IdSucursal": id_sucursal,
            "PrecioUnitario": precio_nuevo,
            "PrecioMayorista": datos.get("PrecioMayorista"),
            "CantidadMinimaMayorista": datos.get("CantidadMinimaMayorista") or 10,
            "VigenteDesde": vigente_desde,
            "precio_salida": precio_salida_val,
            "precio_venta": precio_nuevo,
            "editado_por_id": id_usuario,
            "editado_por_nombre": editado_por_nombre,
        }
        res = self.caller.LlamarUnRegistro(sql_ins, datos_insert, commit=False)

        # 4. Trigger de Revalorización Automática de Choferes
        # Si el precio varió y hay inventario remanente en los camiones de esa sucursal
        if precio_ant_val > 0.0 and abs(precio_nuevo - precio_ant_val) > 0.001:
            diferencia_unitaria = Decimal(str(precio_nuevo)) - Decimal(str(precio_ant_val))

            stmt_choferes = text("""
                SELECT id, chofer_id, cantidad_remanente
                FROM public.inventario_chofer
                WHERE sucursal_id = :sucursal 
                  AND presentacion_id = :pid 
                  AND cantidad_remanente > 0;
            """)
            cargas_afectadas = self.db.execute(stmt_choferes, {
                "sucursal": id_sucursal,
                "pid": id_presentacion
            }).fetchall()

            for carga in cargas_afectadas:
                remanente = Decimal(str(carga.cantidad_remanente))
                monto_ajuste = diferencia_unitaria * remanente

                detalle_notif = (
                    f"Ajuste por cambio de precio: presentación #{id_presentacion}. "
                    f"Precio anterior: Bs. {precio_ant_val:.2f} -> Nuevo: Bs. {precio_nuevo:.2f}. "
                    f"Remanente en camión: {remanente}. Monto ajuste: Bs. {monto_ajuste:.2f}."
                )

                # Registrar en RevalorizacionInventarioChofer
                stmt_reval = text("""
                    INSERT INTO public."RevalorizacionInventarioChofer" (
                        "IdChofer", "IdSucursal", "IdPresentacion",
                        "CantidadRemanente", "PrecioAnterior", "PrecioNuevo",
                        "MontoAjuste", "FechaRevalorizacion", "DetalleNotificacion"
                    ) VALUES (
                        :chofer, :sucursal, :pid,
                        :remanente, :ant, :nuevo,
                        :ajuste, NOW(), :detalle
                    );
                """)
                self.db.execute(stmt_reval, {
                    "chofer": carga.chofer_id,
                    "sucursal": id_sucursal,
                    "pid": id_presentacion,
                    "remanente": remanente,
                    "ant": Decimal(str(precio_ant_val)),
                    "nuevo": Decimal(str(precio_nuevo)),
                    "ajuste": monto_ajuste,
                    "detalle": detalle_notif
                })

                # Conservamos inventario_chofer.precio_vigente_carga intacto porque representa el
                # Precio de Salida (precio al momento en que la mercadería salió de fábrica/almacén).
                # La revalorización compara precio_vigente_carga contra el nuevo PrecioProducto activo.

                # Notificación al chofer (campana)
                NotificationService.crear_notificacion(
                    self.db,
                    titulo="Alerta: Revalorización de Inventario en Camión",
                    mensaje=detalle_notif,
                    tipo="REVALORIZACION_PRECIO",
                    id_usuario_destinatario=carga.chofer_id,
                    codigo_referencia=carga.id
                )

        # 5. Notificación general a gerencia y supervisor (Alerta de cambio de precio 24h)
        NotificationService.crear_notificacion(
            self.db,
            titulo="Cambio de Precio Oficial Registrado",
            mensaje=(
                f"{editado_por_nombre} actualizó el precio vigente de la presentación #{id_presentacion} "
                f"en sucursal #{id_sucursal} a Bs. {precio_nuevo:.2f}."
            ),
            tipo="CAMBIO_PRECIO",
            id_usuario_destinatario=None,
            codigo_referencia=res.get("IdPrecioProducto") if res else None
        )

        # 6. Auditoría Forense
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario or 1,
            usuario_nombre=editado_por_nombre,
            rol="Supervisor/Contabilidad",
            modulo_tabla="PrecioProducto",
            accion="ACTUALIZACION_PRECIO",
            id_registro=str(id_presentacion),
            detalle=(
                f"Precio presentación #{id_presentacion} en sucursal #{id_sucursal} "
                f"por {editado_por_nombre}: Salida Bs. {precio_salida_ant:.2f} -> Bs. {precio_salida_val:.2f} | "
                f"Venta Bs. {precio_ant_val:.2f} -> Bs. {precio_nuevo:.2f}"
            ),
            datos_anteriores={
                "PrecioUnitario": precio_ant_val,
                "precio_venta": precio_ant_val,
                "precio_salida": precio_salida_ant,
            },
            datos_nuevos={
                "PrecioUnitario": precio_nuevo,
                "precio_venta": precio_nuevo,
                "precio_salida": precio_salida_val,
                "IdSucursal": id_sucursal,
                "editado_por_id": id_usuario,
                "editado_por_nombre": editado_por_nombre,
            },
        )

        self.db.commit()
        return res

    def ListarHistorialPrecios(self, id_presentacion: int, id_sucursal: int = 1) -> list[dict]:
        sql = """
            SELECT 
                pp."IdPrecioProducto",
                pp."IdPresentacion",
                p."CodigoPresentacion",
                prod."NombreProducto",
                p."TipoContenedor",
                COALESCE(pp."IdSucursal", :id_sucursal) as "IdSucursal",
                pp."PrecioUnitario",
                COALESCE(pp.precio_salida, pp."PrecioUnitario") as precio_salida,
                COALESCE(pp.precio_venta, pp."PrecioUnitario") as precio_venta,
                pp."PrecioMayorista",
                pp."CantidadMinimaMayorista",
                pp."VigenteDesde",
                pp.editado_por_id,
                COALESCE(
                    pp.editado_por_nombre,
                    NULLIF(TRIM(CONCAT(COALESCE(u."PrimerNombre", ''), ' ', COALESCE(u."ApellidoPaterno", ''))), ''),
                    'Sistema'
                ) as editado_por_nombre,
                pp."Activo"
            FROM "PrecioProducto" pp
            JOIN "PresentacionProducto" p ON pp."IdPresentacion" = p."IdPresentacion"
            JOIN "Producto" prod ON p."IdProducto" = prod."IdProducto"
            LEFT JOIN public."Usuario" u ON pp.editado_por_id = u."IdUsuario"
            WHERE pp."IdPresentacion" = :id_p
              AND (pp."IdSucursal" = :id_sucursal OR pp."IdSucursal" IS NULL)
            ORDER BY pp."VigenteDesde" DESC, pp."IdPrecioProducto" DESC;
        """
        return self.caller.LlamarFuncion(sql, {"id_p": id_presentacion, "id_sucursal": id_sucursal}, commit=False)
