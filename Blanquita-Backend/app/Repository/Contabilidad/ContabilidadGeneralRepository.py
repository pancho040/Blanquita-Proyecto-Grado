from datetime import date
from decimal import Decimal
from typing import Any, Dict, List, Optional
from sqlalchemy import text
from sqlalchemy.orm import Session


PREFIJOS_COMPROBANTE = {
    "INGRESO": "ING",
    "EGRESO": "EGR",
    "TRASPASO": "TRS",
    "APERTURA": "APE",
    "AJUSTE": "AJU",
    "CIERRE": "CIE",
    "REVERSION": "REV",
}


class ContabilidadGeneralRepository:
    def __init__(self, db: Session):
        self.db = db

    def _rows(self, sql: str, params: Optional[dict] = None) -> List[Dict[str, Any]]:
        res = self.db.execute(text(sql), params or {})
        return [dict(r) for r in res.mappings().fetchall()]

    def _one(self, sql: str, params: Optional[dict] = None) -> Optional[Dict[str, Any]]:
        res = self.db.execute(text(sql), params or {})
        row = res.mappings().fetchone()
        return dict(row) if row else None

    # =========================================================
    # GESTIONES Y PERIODOS CONTABLES
    # =========================================================
    def ListarGestiones(self) -> List[Dict[str, Any]]:
        gestiones = self._rows("""
            SELECT g.*,
                   (SELECT COUNT(*) FROM public."AsientoContable" a
                    WHERE a."IdGestion" = g."IdGestion" AND a."Estado" = 'CONTABILIZADO') AS "TotalAsientos"
            FROM public."GestionContable" g
            ORDER BY g."EsPorDefecto" DESC, g."FechaInicio" DESC;
        """)
        if not gestiones:
            return []
        periodos = self._rows("""
            SELECT p.*,
                   (SELECT COUNT(*) FROM public."AsientoContable" a
                    WHERE a."IdPeriodo" = p."IdPeriodo" AND a."Estado" = 'CONTABILIZADO') AS "CantidadAsientos"
            FROM public."PeriodoContable" p
            ORDER BY p."Anio" ASC, p."Mes" ASC;
        """)
        por_gestion: Dict[int, List[Dict[str, Any]]] = {}
        for per in periodos:
            por_gestion.setdefault(per["IdGestion"], []).append(per)
        for g in gestiones:
            g["Periodos"] = por_gestion.get(g["IdGestion"], [])
        return gestiones

    def ObtenerGestionPorId(self, id_gestion: int) -> Optional[Dict[str, Any]]:
        return self._one(
            'SELECT * FROM public."GestionContable" WHERE "IdGestion" = :id;',
            {"id": id_gestion},
        )

    def ObtenerGestionPorDefecto(self) -> Optional[Dict[str, Any]]:
        return self._one("""
            SELECT * FROM public."GestionContable"
            ORDER BY "EsPorDefecto" DESC, "IdGestion" DESC
            LIMIT 1;
        """)

    def ResolverGestionYPeriodoPorFecha(self, fecha: date) -> Optional[Dict[str, Any]]:
        row = self._one("""
            SELECT p."IdPeriodo", p."IdGestion", p."Anio", p."Mes", p."Estado" AS "EstadoPeriodo",
                   g."Estado" AS "EstadoGestion", g."Nombre" AS "NombreGestion"
            FROM public."PeriodoContable" p
            JOIN public."GestionContable" g ON g."IdGestion" = p."IdGestion"
            WHERE :fecha BETWEEN p."FechaInicio" AND p."FechaFin"
            ORDER BY g."EsPorDefecto" DESC, p."IdGestion" DESC
            LIMIT 1;
        """, {"fecha": fecha})
        return row

    def VerificarSolapamientoGestion(self, f_ini: date, f_fin: date) -> Optional[Dict[str, Any]]:
        return self._one("""
            SELECT "IdGestion", "Nombre", "FechaInicio", "FechaFin"
            FROM public."GestionContable"
            WHERE NOT (:f_fin < "FechaInicio" OR :f_ini > "FechaFin")
            LIMIT 1;
        """, {"f_ini": f_ini, "f_fin": f_fin})

    def CrearGestion(
        self,
        nombre: str,
        fecha_inicio: date,
        fecha_fin: date,
        tipo_ejercicio: str,
        es_por_defecto: bool,
        id_usuario: int,
    ) -> Dict[str, Any]:
        if es_por_defecto:
            self.db.execute(text('UPDATE public."GestionContable" SET "EsPorDefecto" = FALSE WHERE "EsPorDefecto" = TRUE;'))
        row = self._one("""
            INSERT INTO public."GestionContable" (
                "Nombre", "FechaInicio", "FechaFin", "TipoEjercicio", "EsPorDefecto", "Estado", "IdUsuarioCreacion"
            ) VALUES (
                :nom, :fi, :ff, :tipo, :def, 'ABIERTA', :uid
            )
            RETURNING *;
        """, {
            "nom": nombre,
            "fi": fecha_inicio,
            "ff": fecha_fin,
            "tipo": tipo_ejercicio,
            "def": es_por_defecto,
            "uid": id_usuario,
        })
        return row

    def CrearPeriodo(
        self, id_gestion: int, anio: int, mes: int, nombre: str, fecha_inicio: date, fecha_fin: date
    ) -> Dict[str, Any]:
        return self._one("""
            INSERT INTO public."PeriodoContable" (
                "IdGestion", "Anio", "Mes", "Nombre", "FechaInicio", "FechaFin", "Estado"
            ) VALUES (:id_g, :anio, :mes, :nom, :fi, :ff, 'ABIERTO')
            ON CONFLICT ("IdGestion", "Anio", "Mes") DO UPDATE SET "Nombre" = EXCLUDED."Nombre"
            RETURNING *;
        """, {
            "id_g": id_gestion,
            "anio": anio,
            "mes": mes,
            "nom": nombre,
            "fi": fecha_inicio,
            "ff": fecha_fin,
        })

    def ActivarGestionPorDefecto(self, id_gestion: int) -> Dict[str, Any]:
        self.db.execute(text('UPDATE public."GestionContable" SET "EsPorDefecto" = FALSE WHERE "EsPorDefecto" = TRUE;'))
        return self._one("""
            UPDATE public."GestionContable"
            SET "EsPorDefecto" = TRUE
            WHERE "IdGestion" = :id
            RETURNING *;
        """, {"id": id_gestion})

    def CambiarEstadoPeriodo(self, id_periodo: int, nuevo_estado: str, id_usuario: int) -> Optional[Dict[str, Any]]:
        if nuevo_estado == "CERRADO":
            return self._one("""
                UPDATE public."PeriodoContable"
                SET "Estado" = 'CERRADO', "IdUsuarioCierre" = :uid, "FechaCierre" = NOW()
                WHERE "IdPeriodo" = :id
                RETURNING *;
            """, {"id": id_periodo, "uid": id_usuario})
        return self._one("""
            UPDATE public."PeriodoContable"
            SET "Estado" = 'ABIERTO', "IdUsuarioCierre" = NULL, "FechaCierre" = NULL
            WHERE "IdPeriodo" = :id
            RETURNING *;
        """, {"id": id_periodo})

    # =========================================================
    # PLAN DE CUENTAS Y CONFIGURACIÓN
    # =========================================================
    def ListarPlanCuentas(self, solo_activas: bool = False, solo_movimiento: bool = False) -> List[Dict[str, Any]]:
        conds = ["1=1"]
        if solo_activas:
            conds.append('"Activa" = TRUE')
        if solo_movimiento:
            conds.append('"PermiteMovimiento" = TRUE')
        return self._rows(f"""
            SELECT c.*,
                   p."Codigo" AS "CodigoPadre",
                   p."Nombre" AS "NombrePadre",
                   EXISTS(SELECT 1 FROM public."DetalleAsientoContable" d WHERE d."IdCuentaContable" = c."IdCuentaContable") AS "TieneMovimientos"
            FROM public."PlanCuentas" c
            LEFT JOIN public."PlanCuentas" p ON p."IdCuentaContable" = c."IdCuentaPadre"
            WHERE {" AND ".join(conds).replace('"Activa"', 'c."Activa"').replace('"PermiteMovimiento"', 'c."PermiteMovimiento"')}
            ORDER BY c."Codigo" ASC;
        """)

    def ObtenerCuentaPorId(self, id_cuenta: int) -> Optional[Dict[str, Any]]:
        return self._one(
            'SELECT * FROM public."PlanCuentas" WHERE "IdCuentaContable" = :id;',
            {"id": id_cuenta},
        )

    def ObtenerCuentaPorCodigo(self, codigo: str) -> Optional[Dict[str, Any]]:
        return self._one(
            'SELECT * FROM public."PlanCuentas" WHERE "Codigo" = :cod;',
            {"cod": codigo},
        )

    def CrearCuenta(self, datos: Dict[str, Any]) -> Dict[str, Any]:
        return self._one("""
            INSERT INTO public."PlanCuentas" (
                "Codigo", "Nombre", "TipoCuenta", "Naturaleza", "Nivel",
                "IdCuentaPadre", "PermiteMovimiento", "EsSistema", "Activa"
            ) VALUES (
                :Codigo, :Nombre, :TipoCuenta, :Naturaleza, :Nivel,
                :IdCuentaPadre, :PermiteMovimiento, FALSE, :Activa
            )
            RETURNING *;
        """, datos)

    def ActualizarCuenta(self, id_cuenta: int, datos: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        sets = []
        params: Dict[str, Any] = {"id": id_cuenta}
        for col in ("Nombre", "PermiteMovimiento", "Activa"):
            if col in datos and datos[col] is not None:
                sets.append(f'"{col}" = :{col}')
                params[col] = datos[col]
        if not sets:
            return self.ObtenerCuentaPorId(id_cuenta)
        return self._one(
            f'UPDATE public."PlanCuentas" SET {", ".join(sets)} WHERE "IdCuentaContable" = :id RETURNING *;',
            params,
        )

    def ListarConfiguracionCuentas(self) -> List[Dict[str, Any]]:
        return self._rows("""
            SELECT cfg.*, pc."Codigo" AS "CodigoCuenta", pc."Nombre" AS "NombreCuenta", pc."TipoCuenta"
            FROM public."ConfiguracionCuentasContables" cfg
            JOIN public."PlanCuentas" pc ON pc."IdCuentaContable" = cfg."IdCuentaContable"
            ORDER BY cfg."ClaveEvento" ASC;
        """)

    def ObtenerMapaConfiguracionCuentas(self) -> Dict[str, int]:
        rows = self._rows('SELECT "ClaveEvento", "IdCuentaContable" FROM public."ConfiguracionCuentasContables";')
        return {r["ClaveEvento"]: int(r["IdCuentaContable"]) for r in rows}

    def ActualizarConfiguracionCuenta(self, clave: str, id_cuenta: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._one("""
            UPDATE public."ConfiguracionCuentasContables"
            SET "IdCuentaContable" = :id_c, "IdUsuarioModificacion" = :uid, "FechaModificacion" = NOW()
            WHERE "ClaveEvento" = :clave
            RETURNING *;
        """, {"clave": clave, "id_c": id_cuenta, "uid": id_usuario})

    # =========================================================
    # ASIENTOS CONTABLES Y LIBRO DIARIO
    # =========================================================
    def BuscarAsientoIdempotente(self, modulo: str, tabla: str, origen_id: int) -> Optional[Dict[str, Any]]:
        return self._one("""
            SELECT * FROM public."AsientoContable"
            WHERE "OrigenModulo" = :m AND "OrigenTabla" = :t AND "OrigenId" = :oid AND "Estado" <> 'ANULADO'
            LIMIT 1;
        """, {"m": modulo, "t": tabla, "oid": origen_id})

    def GenerarNumeroComprobante(self, tipo: str, id_sucursal: int, id_gestion: int, anio: int, mes: int) -> str:
        pref = PREFIJOS_COMPROBANTE.get(tipo, "ASI")
        patron = f"{pref}-{anio:04d}{mes:02d}-%"
        row = self._one("""
            SELECT COALESCE(MAX(
                NULLIF(regexp_replace("NumeroComprobante", '.*-', ''), '')::INTEGER
            ), 0) AS max_corr
            FROM public."AsientoContable"
            WHERE "IdSucursal" = :suc AND "IdGestion" = :ges AND "NumeroComprobante" LIKE :pat;
        """, {"suc": id_sucursal, "ges": id_gestion, "pat": patron})
        siguiente = int((row or {}).get("max_corr") or 0) + 1
        return f"{pref}-{anio:04d}{mes:02d}-{siguiente:04d}"

    def InsertarAsientoCompleto(self, cabecera: Dict[str, Any], lineas: List[Dict[str, Any]], contabilizar: bool = True) -> Dict[str, Any]:
        # 1. Insertar cabecera en estado BORRADOR para permitir insertar líneas bajo trigger estricto
        cab_row = self._one("""
            INSERT INTO public."AsientoContable" (
                "IdGestion", "IdPeriodo", "IdSucursal", "NumeroComprobante", "TipoComprobante",
                "FechaAsiento", "Glosa", "TotalDebe", "TotalHaber", "Estado",
                "OrigenModulo", "OrigenTabla", "OrigenId", "ConFactura", "NumeroFactura",
                "NitContraparte", "RazonSocialContraparte", "IdAsientoReversion",
                "IdUsuarioRegistro", "IdUsuarioAprobacion"
            ) VALUES (
                :IdGestion, :IdPeriodo, :IdSucursal, :NumeroComprobante, :TipoComprobante,
                :FechaAsiento, :Glosa, 0.00, 0.00, 'BORRADOR',
                :OrigenModulo, :OrigenTabla, :OrigenId, :ConFactura, :NumeroFactura,
                :NitContraparte, :RazonSocialContraparte, :IdAsientoReversion,
                :IdUsuarioRegistro, :IdUsuarioAprobacion
            )
            RETURNING *;
        """, cabecera)

        id_asiento = cab_row["IdAsiento"]
        for idx, l in enumerate(lineas, start=1):
            self.db.execute(text("""
                INSERT INTO public."DetalleAsientoContable" (
                    "IdAsiento", "NroLinea", "IdCuentaContable", "GlosaLinea",
                    "Debe", "Haber", "TipoTercero", "IdTercero", "ReferenciaDoc"
                ) VALUES (
                    :id_a, :nro, :id_c, :glosa, :debe, :haber, :tt, :idt, :ref
                );
            """), {
                "id_a": id_asiento,
                "nro": idx,
                "id_c": l["IdCuentaContable"],
                "glosa": l.get("GlosaLinea"),
                "debe": Decimal(str(l.get("Debe", 0))),
                "haber": Decimal(str(l.get("Haber", 0))),
                "tt": l.get("TipoTercero") or "NINGUNO",
                "idt": l.get("IdTercero"),
                "ref": l.get("ReferenciaDoc"),
            })

        if contabilizar:
            cab_row = self._one("""
                UPDATE public."AsientoContable"
                SET "Estado" = 'CONTABILIZADO'
                WHERE "IdAsiento" = :id_a
                RETURNING *;
            """, {"id_a": id_asiento})

        cab_row["Detalles"] = self.ObtenerDetallesAsiento(id_asiento)
        return cab_row

    def ContabilizarBorrador(self, id_asiento: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._one("""
            UPDATE public."AsientoContable"
            SET "Estado" = 'CONTABILIZADO', "IdUsuarioAprobacion" = :uid
            WHERE "IdAsiento" = :id_a AND "Estado" = 'BORRADOR'
            RETURNING *;
        """, {"id_a": id_asiento, "uid": id_usuario})

    def MarcarAsientoAnulado(self, id_asiento: int, id_reversion: int, motivo: str) -> Optional[Dict[str, Any]]:
        return self._one("""
            UPDATE public."AsientoContable"
            SET "Estado" = 'ANULADO',
                "IdAsientoReversion" = :id_rev,
                "MotivoAnulacion" = :motivo
            WHERE "IdAsiento" = :id_a
            RETURNING *;
        """, {"id_a": id_asiento, "id_rev": id_reversion, "motivo": motivo})

    def ObtenerAsientoPorId(self, id_asiento: int) -> Optional[Dict[str, Any]]:
        cab = self._one("""
            SELECT a.*, s."nombre" AS "NombreSucursal", p."Nombre" AS "NombrePeriodo", g."Nombre" AS "NombreGestion",
                   CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") AS "UsuarioRegistroNombre"
            FROM public."AsientoContable" a
            LEFT JOIN public."sucursales" s ON s."id" = a."IdSucursal"
            LEFT JOIN public."PeriodoContable" p ON p."IdPeriodo" = a."IdPeriodo"
            LEFT JOIN public."GestionContable" g ON g."IdGestion" = a."IdGestion"
            LEFT JOIN public."Usuario" u ON u."IdUsuario" = a."IdUsuarioRegistro"
            WHERE a."IdAsiento" = :id;
        """, {"id": id_asiento})
        if not cab:
            return None
        cab["Detalles"] = self.ObtenerDetallesAsiento(id_asiento)
        return cab

    def ObtenerDetallesAsiento(self, id_asiento: int) -> List[Dict[str, Any]]:
        return self._rows("""
            SELECT d.*, pc."Codigo" AS "CodigoCuenta", pc."Nombre" AS "NombreCuenta", pc."TipoCuenta"
            FROM public."DetalleAsientoContable" d
            JOIN public."PlanCuentas" pc ON pc."IdCuentaContable" = d."IdCuentaContable"
            WHERE d."IdAsiento" = :id
            ORDER BY d."NroLinea" ASC;
        """, {"id": id_asiento})

    def ListarAsientos(
        self,
        id_gestion: Optional[int] = None,
        id_periodo: Optional[int] = None,
        id_sucursal: Optional[int] = None,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        tipo_comprobante: Optional[str] = None,
        estado: Optional[str] = None,
        origen_modulo: Optional[str] = None,
        busqueda: Optional[str] = None,
        limit: int = 25,
        offset: int = 0,
    ) -> Dict[str, Any]:
        conds = ["1=1"]
        params: Dict[str, Any] = {"limit": limit, "offset": offset}
        if id_gestion:
            conds.append('a."IdGestion" = :id_g')
            params["id_g"] = id_gestion
        if id_periodo:
            conds.append('a."IdPeriodo" = :id_p')
            params["id_p"] = id_periodo
        if id_sucursal is not None:
            conds.append('a."IdSucursal" = :id_suc')
            params["id_suc"] = id_sucursal
        if fecha_inicio:
            conds.append('a."FechaAsiento" >= :fi')
            params["fi"] = fecha_inicio
        if fecha_fin:
            conds.append('a."FechaAsiento" <= :ff')
            params["ff"] = fecha_fin
        if tipo_comprobante and tipo_comprobante != "TODOS":
            conds.append('a."TipoComprobante" = :tc')
            params["tc"] = tipo_comprobante
        if estado and estado != "TODOS":
            conds.append('a."Estado" = :est')
            params["est"] = estado
        if origen_modulo and origen_modulo != "TODOS":
            if origen_modulo == "AUTOMATICO":
                conds.append('a."OrigenModulo" <> \'MANUAL\'')
            else:
                conds.append('a."OrigenModulo" = :om')
                params["om"] = origen_modulo
        if busqueda and busqueda.strip():
            conds.append('(a."NumeroComprobante" ILIKE :q OR a."Glosa" ILIKE :q OR COALESCE(a."NumeroFactura",\'\') ILIKE :q)')
            params["q"] = f"%{busqueda.strip()}%"

        where_sql = " AND ".join(conds)
        tot_row = self._one(f"""
            SELECT COUNT(*) AS total,
                   COALESCE(SUM(CASE WHEN a."Estado" = 'CONTABILIZADO' THEN a."TotalDebe" ELSE 0 END), 0) AS suma_debe,
                   COALESCE(SUM(CASE WHEN a."Estado" = 'CONTABILIZADO' THEN a."TotalHaber" ELSE 0 END), 0) AS suma_haber
            FROM public."AsientoContable" a
            WHERE {where_sql};
        """, params)

        items = self._rows(f"""
            SELECT a.*, s."nombre" AS "NombreSucursal", p."Nombre" AS "NombrePeriodo",
                   CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") AS "UsuarioRegistroNombre"
            FROM public."AsientoContable" a
            LEFT JOIN public."sucursales" s ON s."id" = a."IdSucursal"
            LEFT JOIN public."PeriodoContable" p ON p."IdPeriodo" = a."IdPeriodo"
            LEFT JOIN public."Usuario" u ON u."IdUsuario" = a."IdUsuarioRegistro"
            WHERE {where_sql}
            ORDER BY a."FechaAsiento" DESC, a."IdAsiento" DESC
            LIMIT :limit OFFSET :offset;
        """, params)

        if items:
            ids = [int(x["IdAsiento"]) for x in items]
            detalles = self._rows("""
                SELECT d.*, pc."Codigo" AS "CodigoCuenta", pc."Nombre" AS "NombreCuenta"
                FROM public."DetalleAsientoContable" d
                JOIN public."PlanCuentas" pc ON pc."IdCuentaContable" = d."IdCuentaContable"
                WHERE d."IdAsiento" = ANY(:ids)
                ORDER BY d."IdAsiento" ASC, d."NroLinea" ASC;
            """, {"ids": ids})
            det_map: Dict[int, List[Dict[str, Any]]] = {}
            for d in detalles:
                det_map.setdefault(int(d["IdAsiento"]), []).append(d)
            for it in items:
                it["Detalles"] = det_map.get(int(it["IdAsiento"]), [])

        return {
            "items": items,
            "total": int((tot_row or {}).get("total") or 0),
            "suma_debe": float((tot_row or {}).get("suma_debe") or 0),
            "suma_haber": float((tot_row or {}).get("suma_haber") or 0),
        }

    # =========================================================
    # CONSULTAS DE LIBROS Y ESTADOS FINANCIEROS (VISTAS)
    # =========================================================
    def ConsultarLibroMayor(
        self,
        id_cuenta: int,
        id_gestion: Optional[int] = None,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Dict[str, Any]:
        cuenta = self.ObtenerCuentaPorId(id_cuenta)
        if not cuenta:
            return {"cuenta": None, "saldo_inicial": 0.0, "movimientos": [], "total_debe": 0.0, "total_haber": 0.0, "saldo_final": 0.0}

        nat = cuenta["Naturaleza"]
        conds = ['d."IdCuentaContable" = :idc', 'a."Estado" = \'CONTABILIZADO\'']
        params: Dict[str, Any] = {"idc": id_cuenta}
        if id_gestion:
            conds.append('a."IdGestion" = :idg')
            params["idg"] = id_gestion
        if id_sucursal is not None:
            conds.append('a."IdSucursal" = :idsuc')
            params["idsuc"] = id_sucursal

        saldo_inicial = 0.0
        if fecha_inicio:
            pre_conds = conds + ['a."FechaAsiento" < :fi']
            params_pre = {**params, "fi": fecha_inicio}
            pre = self._one(f"""
                SELECT COALESCE(SUM(
                    CASE WHEN :nat = 'DEUDORA' THEN d."Debe" - d."Haber" ELSE d."Haber" - d."Debe" END
                ), 0) AS si
                FROM public."DetalleAsientoContable" d
                JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
                WHERE {" AND ".join(pre_conds)};
            """, {**params_pre, "nat": nat})
            saldo_inicial = float((pre or {}).get("si") or 0.0)
            conds.append('a."FechaAsiento" >= :fi')
            params["fi"] = fecha_inicio

        if fecha_fin:
            conds.append('a."FechaAsiento" <= :ff')
            params["ff"] = fecha_fin

        movs = self._rows(f"""
            SELECT m."IdDetalleAsiento", m."IdAsiento", m."FechaAsiento", m."NumeroComprobante",
                   m."TipoComprobante", m."IdSucursal", m."NombreSucursal",
                   COALESCE(m."GlosaLinea", m."GlosaAsiento") AS "Glosa",
                   m."GlosaAsiento", m."ReferenciaDoc", m."Debe", m."Haber"
            FROM public."vw_libro_mayor" m
            WHERE m."IdCuentaContable" = :idc
              {"AND m.\"IdGestion\" = :idg" if id_gestion else ""}
              {"AND m.\"IdSucursal\" = :idsuc" if id_sucursal is not None else ""}
              {"AND m.\"FechaAsiento\" >= :fi" if fecha_inicio else ""}
              {"AND m.\"FechaAsiento\" <= :ff" if fecha_fin else ""}
            ORDER BY m."FechaAsiento" ASC, m."IdAsiento" ASC, m."NroLinea" ASC;
        """, params)

        acum = saldo_inicial
        tot_d = 0.0
        tot_h = 0.0
        for row in movs:
            d = float(row["Debe"] or 0)
            h = float(row["Haber"] or 0)
            tot_d += d
            tot_h += h
            acum += (d - h) if nat == "DEUDORA" else (h - d)
            row["Debe"] = round(d, 2)
            row["Haber"] = round(h, 2)
            row["SaldoCorrido"] = round(acum, 2)

        return {
            "cuenta": cuenta,
            "saldo_inicial": round(saldo_inicial, 2),
            "movimientos": movs,
            "total_debe": round(tot_d, 2),
            "total_haber": round(tot_h, 2),
            "saldo_final": round(acum, 2),
        }

    def ConsultarSumasYSaldos(
        self,
        id_gestion: Optional[int] = None,
        id_periodo: Optional[int] = None,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        if not fecha_inicio and not fecha_fin:
            conds = ["1=1"]
            params: Dict[str, Any] = {}
            if id_gestion:
                conds.append('"IdGestion" = :idg')
                params["idg"] = id_gestion
            if id_periodo:
                conds.append('"IdPeriodo" = :idp')
                params["idp"] = id_periodo
            if id_sucursal is not None:
                conds.append('"IdSucursal" = :idsuc')
                params["idsuc"] = id_sucursal
            return self._rows(f"""
                SELECT "IdCuentaContable", "Codigo", "Nombre", "TipoCuenta", "Naturaleza", "Nivel",
                       SUM("SumaDebe") AS "SumaDebe",
                       SUM("SumaHaber") AS "SumaHaber",
                       GREATEST(SUM("SumaDebe") - SUM("SumaHaber"), 0) AS "SaldoDeudor",
                       GREATEST(SUM("SumaHaber") - SUM("SumaDebe"), 0) AS "SaldoAcreedor"
                FROM public."vw_sumas_y_saldos"
                WHERE {" AND ".join(conds)}
                GROUP BY "IdCuentaContable", "Codigo", "Nombre", "TipoCuenta", "Naturaleza", "Nivel"
                ORDER BY "Codigo" ASC;
            """, params)

        conds = ['a."Estado" = \'CONTABILIZADO\'']
        params = {}
        if id_gestion:
            conds.append('a."IdGestion" = :idg')
            params["idg"] = id_gestion
        if id_periodo:
            conds.append('a."IdPeriodo" = :idp')
            params["idp"] = id_periodo
        if id_sucursal is not None:
            conds.append('a."IdSucursal" = :idsuc')
            params["idsuc"] = id_sucursal
        if fecha_inicio:
            conds.append('a."FechaAsiento" >= :fi')
            params["fi"] = fecha_inicio
        if fecha_fin:
            conds.append('a."FechaAsiento" <= :ff')
            params["ff"] = fecha_fin
        return self._rows(f"""
            SELECT pc."IdCuentaContable", pc."Codigo", pc."Nombre", pc."TipoCuenta", pc."Naturaleza", pc."Nivel",
                   COALESCE(SUM(d."Debe"), 0) AS "SumaDebe",
                   COALESCE(SUM(d."Haber"), 0) AS "SumaHaber",
                   GREATEST(COALESCE(SUM(d."Debe"), 0) - COALESCE(SUM(d."Haber"), 0), 0) AS "SaldoDeudor",
                   GREATEST(COALESCE(SUM(d."Haber"), 0) - COALESCE(SUM(d."Debe"), 0), 0) AS "SaldoAcreedor"
            FROM public."DetalleAsientoContable" d
            JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
            JOIN public."PlanCuentas" pc ON pc."IdCuentaContable" = d."IdCuentaContable"
            WHERE {" AND ".join(conds)}
            GROUP BY pc."IdCuentaContable", pc."Codigo", pc."Nombre", pc."TipoCuenta", pc."Naturaleza", pc."Nivel"
            ORDER BY pc."Codigo" ASC;
        """, params)

    def ConsultarSaldosPorClase(
        self,
        id_gestion: Optional[int] = None,
        id_periodo: Optional[int] = None,
        fecha_corte: Optional[date] = None,
        id_sucursal: Optional[int] = None,
        solo_rango_inicio: Optional[date] = None,
    ) -> List[Dict[str, Any]]:
        if not fecha_corte and not solo_rango_inicio:
            conds = ["1=1"]
            params: Dict[str, Any] = {}
            if id_gestion:
                conds.append('"IdGestion" = :idg')
                params["idg"] = id_gestion
            if id_periodo:
                conds.append('"IdPeriodo" = :idp')
                params["idp"] = id_periodo
            if id_sucursal is not None:
                conds.append('"IdSucursal" = :idsuc')
                params["idsuc"] = id_sucursal
            return self._rows(f"""
                SELECT "IdCuentaContable", "Codigo", "Nombre", "TipoCuenta", "Naturaleza",
                       "CodigoPadre", "NombrePadre",
                       SUM("SumaDebe") AS "SumaDebe", SUM("SumaHaber") AS "SumaHaber",
                       SUM("SaldoNeto") AS "SaldoNeto"
                FROM public."vw_estados_financieros"
                WHERE {" AND ".join(conds)}
                GROUP BY "IdCuentaContable", "Codigo", "Nombre", "TipoCuenta", "Naturaleza", "CodigoPadre", "NombrePadre"
                ORDER BY "Codigo" ASC;
            """, params)

        conds = ['a."Estado" = \'CONTABILIZADO\'']
        params = {}
        if id_gestion:
            conds.append('a."IdGestion" = :idg')
            params["idg"] = id_gestion
        if id_periodo:
            conds.append('a."IdPeriodo" = :idp')
            params["idp"] = id_periodo
        if id_sucursal is not None:
            conds.append('a."IdSucursal" = :idsuc')
            params["idsuc"] = id_sucursal
        if solo_rango_inicio:
            conds.append('a."FechaAsiento" >= :fi')
            params["fi"] = solo_rango_inicio
        if fecha_corte:
            conds.append('a."FechaAsiento" <= :fc')
            params["fc"] = fecha_corte
        return self._rows(f"""
            SELECT p."IdCuentaContable", p."Codigo", p."Nombre", p."TipoCuenta", p."Naturaleza",
                   padre."Codigo" AS "CodigoPadre", padre."Nombre" AS "NombrePadre",
                   COALESCE(SUM(d."Debe"), 0) AS "SumaDebe",
                   COALESCE(SUM(d."Haber"), 0) AS "SumaHaber",
                   COALESCE(SUM(
                       CASE WHEN p."Naturaleza" = 'DEUDORA' THEN d."Debe" - d."Haber" ELSE d."Haber" - d."Debe" END
                   ), 0) AS "SaldoNeto"
            FROM public."DetalleAsientoContable" d
            JOIN public."AsientoContable" a ON a."IdAsiento" = d."IdAsiento"
            JOIN public."PlanCuentas" p ON p."IdCuentaContable" = d."IdCuentaContable"
            LEFT JOIN public."PlanCuentas" padre ON padre."IdCuentaContable" = p."IdCuentaPadre"
            WHERE {" AND ".join(conds)}
            GROUP BY p."IdCuentaContable", p."Codigo", p."Nombre", p."TipoCuenta", p."Naturaleza", padre."Codigo", padre."Nombre"
            ORDER BY p."Codigo" ASC;
        """, params)

    def ConsultarAuxiliarRCV(
        self,
        tipo: str = "VENTAS",
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        conds = ['a."Estado" = \'CONTABILIZADO\'', 'a."ConFactura" = TRUE']
        params: Dict[str, Any] = {}
        if tipo.upper() == "VENTAS":
            conds.append('a."TipoComprobante" IN (\'INGRESO\', \'TRASPASO\')')
            conds.append('a."OrigenModulo" IN (\'VENTA\', \'MANUAL\')')
        else:
            conds.append('a."OrigenModulo" IN (\'CXP_COMPRA\', \'CAJA_CHICA\', \'MANUAL\')')
            conds.append('a."TipoComprobante" IN (\'EGRESO\', \'TRASPASO\')')
        if id_sucursal is not None:
            conds.append('a."IdSucursal" = :idsuc')
            params["idsuc"] = id_sucursal
        if fecha_inicio:
            conds.append('a."FechaAsiento" >= :fi')
            params["fi"] = fecha_inicio
        if fecha_fin:
            conds.append('a."FechaAsiento" <= :ff')
            params["ff"] = fecha_fin

        return self._rows(f"""
            SELECT a."IdAsiento", a."FechaAsiento", a."NumeroComprobante", a."NumeroFactura",
                   COALESCE(a."NitContraparte", '0') AS "NitContraparte",
                   COALESCE(a."RazonSocialContraparte", 'SIN NOMBRE') AS "RazonSocialContraparte",
                   a."TotalDebe" AS "ImporteTotal",
                   ROUND(a."TotalDebe" * 0.13, 2) AS "Iva13",
                   ROUND(a."TotalDebe" * 0.87, 2) AS "ImporteNeto",
                   s."nombre" AS "NombreSucursal",
                   a."Glosa"
            FROM public."AsientoContable" a
            LEFT JOIN public."sucursales" s ON s."id" = a."IdSucursal"
            WHERE {" AND ".join(conds)}
            ORDER BY a."FechaAsiento" ASC, a."IdAsiento" ASC;
        """, params)

    def RegistrarAudit(self, id_usuario: int, accion: str, tabla: str, reg_id: str, detalle: str) -> None:
        try:
            self.db.execute(text("""
                INSERT INTO public."AuditLog" ("IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora")
                VALUES (:uid, :acc, :tbl, :rid, :det, NOW());
            """), {"uid": id_usuario, "acc": accion, "tbl": tabla, "rid": str(reg_id), "det": detalle})
        except Exception:
            pass
