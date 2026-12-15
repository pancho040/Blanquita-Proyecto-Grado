from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Repository.DbCaller import DbCaller
from datetime import date, datetime
from decimal import Decimal
from app.core.cache import memory_cache

class RRHHRepository:
    def __init__(self, db: Session):
        self.db = db
        self.caller = DbCaller(db)

    # =========================================================================
    # 1. EMPLEADOS & DATOS LABORALES
    # =========================================================================
    def ListarEmpleados(self, busqueda: str = "", area: str = "", activo: bool | None = None, es_asegurado: bool | None = None, id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where_clauses = []

        if busqueda:
            where_clauses.append("""
                (u."PrimerNombre" ILIKE :busqueda OR 
                 u."ApellidoPaterno" ILIKE :busqueda OR 
                 u."Ci" ILIKE :busqueda OR 
                 COALESCE(d."Cargo", '') ILIKE :busqueda)
            """)
            params["busqueda"] = f"%{busqueda}%"

        if area and area != "TODAS":
            where_clauses.append('d."Area" = :area')
            params["area"] = area

        if activo is not None:
            where_clauses.append('COALESCE(d."Activo", true) = :activo')
            params["activo"] = activo

        if es_asegurado is not None:
            where_clauses.append('COALESCE(d."EsAsegurado", true) = :es_asegurado')
            params["es_asegurado"] = es_asegurado

        if id_sucursal is not None:
            where_clauses.append('COALESCE(d."IdSucursal", u."IdSucursal") = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        sql = f"""
            SELECT 
                u."IdUsuario",
                u."Ci",
                u."PrimerNombre",
                u."SegundoNombre",
                u."ApellidoPaterno",
                u."ApellidoMaterno",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."Celular",
                u."IdRol",
                r."NombreRol",
                u."IsAdmin",
                COALESCE(d."Cargo", 'Operador de Planta') as "Cargo",
                COALESCE(d."Area", 'Rebobinado') as "Area",
                COALESCE(d."SueldoBasico", 2500.00) as "SueldoBasico",
                d."FechaIngreso",
                d."FechaRetiro",
                COALESCE(d."PorcentajeComisionDefault", 0.00) as "PorcentajeComisionDefault",
                d."CuentaBancaria",
                d."Banco",
                COALESCE(d."Activo", true) as "Activo",
                COALESCE(d."EsAsegurado", true) as "EsAsegurado",
                COALESCE(d."IdSucursal", u."IdSucursal") as "IdSucursal",
                s."nombre" as "NombreSucursal"
            FROM "Usuario" u
            JOIN "Rol" r ON u."IdRol" = r."IdRol"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            LEFT JOIN "sucursales" s ON COALESCE(d."IdSucursal", u."IdSucursal") = s."id"
            {where_sql}
            ORDER BY COALESCE(d."Activo", true) DESC, d."Area" ASC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params)

    def ListarEmpleadosSimple(self, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where = ['COALESCE(d."Activo", true) = true']
        if id_sucursal is not None:
            where.append('COALESCE(d."IdSucursal", u."IdSucursal") = :id_sucursal')
            params["id_sucursal"] = id_sucursal
        if area and area != "TODAS":
            where.append('(d."Area" = :area OR d."Area" = ''General'')')
            params["area"] = area

        sql = f"""
            SELECT 
                u."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreCompleto",
                u."Ci",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                COALESCE(d."Area", 'General') as "Area",
                COALESCE(d."IdSucursal", u."IdSucursal") as "IdSucursal"
            FROM "Usuario" u
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            WHERE {" AND ".join(where)}
            ORDER BY u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params)

    def ObtenerEmpleadoPorId(self, id_usuario: int) -> dict | None:
        sql = """
            SELECT 
                u."IdUsuario",
                u."Ci",
                u."PrimerNombre",
                u."SegundoNombre",
                u."ApellidoPaterno",
                u."ApellidoMaterno",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."Celular",
                u."IdRol",
                r."NombreRol",
                u."IsAdmin",
                COALESCE(d."Cargo", 'Operador de Planta') as "Cargo",
                COALESCE(d."Area", 'Rebobinado') as "Area",
                COALESCE(d."SueldoBasico", 2500.00) as "SueldoBasico",
                d."FechaIngreso",
                d."FechaRetiro",
                COALESCE(d."PorcentajeComisionDefault", 0.00) as "PorcentajeComisionDefault",
                d."CuentaBancaria",
                d."Banco",
                COALESCE(d."Activo", true) as "Activo",
                COALESCE(d."EsAsegurado", true) as "EsAsegurado",
                COALESCE(d."IdSucursal", u."IdSucursal") as "IdSucursal",
                s."nombre" as "NombreSucursal"
            FROM "Usuario" u
            JOIN "Rol" r ON u."IdRol" = r."IdRol"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            LEFT JOIN "sucursales" s ON COALESCE(d."IdSucursal", u."IdSucursal") = s."id"
            WHERE u."IdUsuario" = :id_usuario;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_usuario": id_usuario})

    def ActualizarEmpleado(self, id_usuario: int, datos_usuario: dict, datos_laborales: dict) -> dict:
        if datos_usuario:
            campos_u = []
            params_u = {"id_usuario": id_usuario}
            for k, v in datos_usuario.items():
                if v is not None:
                    campos_u.append(f'"{k}" = :{k}')
                    params_u[k] = v
            if campos_u:
                sql_u = f"""
                    UPDATE "Usuario"
                    SET {", ".join(campos_u)}
                    WHERE "IdUsuario" = :id_usuario;
                """
                self.caller.LlamarFuncion(sql_u, params_u)

        if datos_laborales:
            campos_d = []
            params_d = {"id_usuario": id_usuario}
            for k, v in datos_laborales.items():
                if v is not None:
                    campos_d.append(f'"{k}" = :{k}')
                    params_d[k] = v
            
            # Upsert en DatosLaboralesEmpleado
            cols = ['"IdUsuario"'] + [f'"{k}"' for k in datos_laborales if datos_laborales[k] is not None]
            vals = [':id_usuario'] + [f':{k}' for k in datos_laborales if datos_laborales[k] is not None]
            updates = [f'"{k}" = EXCLUDED."{k}"' for k in datos_laborales if datos_laborales[k] is not None]

            sql_d = f"""
                INSERT INTO "DatosLaboralesEmpleado" ({", ".join(cols)})
                VALUES ({", ".join(vals)})
                ON CONFLICT ("IdUsuario") DO UPDATE
                SET {", ".join(updates)};
            """
            self.caller.LlamarFuncion(sql_d, params_d)

        return self.ObtenerEmpleadoPorId(id_usuario)

    # =========================================================================
    # 2. TURNOS Y HORARIOS
    # =========================================================================
    def ListarTurnos(self, area: str = "") -> list[dict]:
        params = {}
        where = ""
        if area and area != "TODAS":
            where = 'WHERE t."Area" = :area OR t."Area" = \'General\''
            params["area"] = area

        sql = f"""
            SELECT 
                t."IdTurno",
                t."NombreTurno",
                TO_CHAR(t."HoraInicio", 'HH24:MI:SS') as "HoraInicio",
                TO_CHAR(t."HoraFin", 'HH24:MI:SS') as "HoraFin",
                COALESCE(t."Area", 'General') as "Area",
                COALESCE(t."Color", '#1C96C5') as "Color",
                t."DescripcionTurno"
            FROM "Turno" t
            {where}
            ORDER BY t."IdTurno" ASC;
        """
        return self.caller.LlamarFuncion(sql, params)

    def ObtenerTurnoPorId(self, id_turno: int) -> dict | None:
        sql = """
            SELECT 
                t."IdTurno",
                t."NombreTurno",
                TO_CHAR(t."HoraInicio", 'HH24:MI:SS') as "HoraInicio",
                TO_CHAR(t."HoraFin", 'HH24:MI:SS') as "HoraFin",
                COALESCE(t."Area", 'General') as "Area",
                COALESCE(t."Color", '#1C96C5') as "Color",
                t."DescripcionTurno"
            FROM "Turno" t
            WHERE t."IdTurno" = :id_turno;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_turno": id_turno})

    def CrearTurno(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "Turno" (
                "NombreTurno", "HoraInicio", "HoraFin", "Area", "Color", "DescripcionTurno"
            ) VALUES (
                :NombreTurno, :HoraInicio::time, :HoraFin::time, :Area, :Color, :DescripcionTurno
            ) RETURNING "IdTurno";
        """
        res = self.caller.LlamarUnRegistro(sql, datos)
        return self.ObtenerTurnoPorId(res["IdTurno"])

    def ActualizarTurno(self, id_turno: int, datos: dict) -> dict | None:
        campos = []
        params = {"id_turno": id_turno}
        for k, v in datos.items():
            if v is not None:
                if k in ("HoraInicio", "HoraFin"):
                    campos.append(f'"{k}" = :{k}::time')
                else:
                    campos.append(f'"{k}" = :{k}')
                params[k] = v

        if campos:
            sql = f"""
                UPDATE "Turno"
                SET {", ".join(campos)}
                WHERE "IdTurno" = :id_turno;
            """
            self.caller.LlamarFuncion(sql, params)
        return self.ObtenerTurnoPorId(id_turno)

    def EliminarTurno(self, id_turno: int) -> bool:
        sql = 'DELETE FROM "Turno" WHERE "IdTurno" = :id_turno;'
        self.caller.LlamarFuncion(sql, {"id_turno": id_turno})
        return True

    # =========================================================================
    # 3. CRONOGRAMA DE TURNOS Y ASIGNACIONES
    # =========================================================================
    def ListarCronograma(self, fecha_inicio: date, fecha_fin: date, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        params = {"fecha_inicio": fecha_inicio, "fecha_fin": fecha_fin}
        where_clauses = ['a."Fecha" BETWEEN :fecha_inicio AND :fecha_fin']

        if id_sucursal is not None:
            where_clauses.append('COALESCE(d."IdSucursal", u."IdSucursal") = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        if area and area != "TODAS":
            where_clauses.append('COALESCE(a."Area", d."Area") = :area')
            params["area"] = area

        sql = f"""
            SELECT 
                a."IdAsistenciaDiaria",
                a."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreEmpleado",
                u."PrimerNombre",
                u."ApellidoPaterno",
                u."Ci",
                COALESCE(a."Area", d."Area", 'Rebobinado') as "Area",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                a."IdTurno",
                t."NombreTurno",
                t."Color" as "ColorTurno",
                TO_CHAR(t."HoraInicio", 'HH24:MI') as "TurnoHoraInicio",
                TO_CHAR(t."HoraFin", 'HH24:MI') as "TurnoHoraFin",
                a."Fecha",
                TO_CHAR(a."HoraEntrada", 'HH24:MI:SS') as "HoraEntrada",
                TO_CHAR(a."HoraSalida", 'HH24:MI:SS') as "HoraSalida",
                a."MinutosAtraso",
                a."HorasExtraTrabajadas",
                a."EsFalta",
                a."FaltaJustificada",
                a."Observacion"
            FROM "AsistenciaDiaria" a
            JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            LEFT JOIN "Turno" t ON a."IdTurno" = t."IdTurno"
            WHERE {" AND ".join(where_clauses)}
            ORDER BY a."Fecha" ASC, COALESCE(a."Area", d."Area") ASC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params)

    def AsignarTurno(self, id_usuario: int, id_turno: int, fecha: date, area: str = "", observacion: str = "") -> dict:
        sql = """
            INSERT INTO "AsistenciaDiaria" (
                "IdUsuario", "IdTurno", "Fecha", "Area", "Observacion"
            ) VALUES (
                :id_u, :id_t, :fecha, :area, :obs
            ) ON CONFLICT ("IdUsuario", "Fecha") DO UPDATE
            SET "IdTurno" = EXCLUDED."IdTurno",
                "Area" = COALESCE(EXCLUDED."Area", "AsistenciaDiaria"."Area"),
                "Observacion" = COALESCE(EXCLUDED."Observacion", "AsistenciaDiaria"."Observacion")
            RETURNING "IdAsistenciaDiaria", "IdUsuario", "IdTurno", "Fecha";
        """
        params = {
            "id_u": id_usuario,
            "id_t": id_turno,
            "fecha": fecha,
            "area": area or None,
            "obs": observacion or None
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def DesasignarTurno(self, id_usuario: int, fecha: date) -> bool:
        sql = """
            DELETE FROM "AsistenciaDiaria"
            WHERE "IdUsuario" = :id_usuario AND "Fecha" = :fecha AND "HoraEntrada" IS NULL;
        """
        self.caller.LlamarFuncion(sql, {"id_usuario": id_usuario, "fecha": fecha})
        return True

    # =========================================================================
    # 4. CONTROL DE ASISTENCIA Y MARCAS BIOMÉTRICAS
    # =========================================================================
    def ListarAsistencias(self, fecha_inicio: date | None = None, fecha_fin: date | None = None,
                          id_usuario: int | None = None, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where = ["1=1"]

        if id_sucursal:
            where.append('COALESCE(d."IdSucursal", u."IdSucursal") = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        if fecha_inicio:
            where.append('a."Fecha" >= :fecha_inicio')
            params["fecha_inicio"] = fecha_inicio
        if fecha_fin:
            where.append('a."Fecha" <= :fecha_fin')
            params["fecha_fin"] = fecha_fin

        if id_usuario is not None:
            where.append('a."IdUsuario" = :id_usuario')
            params["id_usuario"] = id_usuario

        if area and area != "TODAS":
            where.append('COALESCE(a."Area", d."Area") = :area')
            params["area"] = area

        sql = f"""
            SELECT 
                a."IdAsistenciaDiaria",
                a."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."PrimerNombre",
                u."ApellidoPaterno",
                COALESCE(u."ApellidoMaterno", '') as "ApellidoMaterno",
                u."Ci",
                u."Ci" as "CI",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                COALESCE(a."Area", d."Area", 'Rebobinado') as "Area",
                a."IdTurno",
                t."NombreTurno",
                TO_CHAR(t."HoraInicio", 'HH24:MI') as "TurnoHoraInicio",
                TO_CHAR(t."HoraFin", 'HH24:MI') as "TurnoHoraFin",
                TO_CHAR(t."HoraInicio", 'HH24:MI') as "TurnoHoraEntrada",
                TO_CHAR(t."HoraFin", 'HH24:MI') as "TurnoHoraSalida",
                a."Fecha",
                TO_CHAR(a."HoraEntrada", 'HH24:MI:SS') as "HoraEntrada",
                TO_CHAR(a."HoraSalida", 'HH24:MI:SS') as "HoraSalida",
                a."MinutosAtraso",
                a."HorasExtraTrabajadas",
                a."EsFalta",
                a."FaltaJustificada",
                CASE 
                    WHEN a."EsFalta" = true THEN 'FALTA'
                    WHEN COALESCE(a."MinutosAtraso", 0) > 0 THEN 'ATRASO'
                    ELSE 'PRESENTE'
                END as "Estado",
                a."Observacion"
            FROM "AsistenciaDiaria" a
            JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            LEFT JOIN "Turno" t ON a."IdTurno" = t."IdTurno"
            WHERE {" AND ".join(where)}
            ORDER BY a."Fecha" DESC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, params)

    def ObtenerAsistenciaPorId(self, id_asistencia: int) -> dict | None:
        sql = """
            SELECT 
                a."IdAsistenciaDiaria",
                a."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreCompleto",
                u."Ci",
                a."IdTurno",
                t."NombreTurno",
                a."Fecha",
                TO_CHAR(a."HoraEntrada", 'HH24:MI:SS') as "HoraEntrada",
                TO_CHAR(a."HoraSalida", 'HH24:MI:SS') as "HoraSalida",
                a."MinutosAtraso",
                a."HorasExtraTrabajadas",
                a."EsFalta",
                a."FaltaJustificada",
                a."Observacion"
            FROM "AsistenciaDiaria" a
            JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario"
            LEFT JOIN "Turno" t ON a."IdTurno" = t."IdTurno"
            WHERE a."IdAsistenciaDiaria" = :id_asistencia;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_asistencia": id_asistencia})

    def ActualizarAsistencia(self, id_asistencia: int, datos: dict) -> dict:
        campos = []
        params = {"id_asistencia": id_asistencia}
        for k, v in datos.items():
            if v is not None:
                if k in ("HoraEntrada", "HoraSalida"):
                    campos.append(f'"{k}" = CAST(:{k} AS TIME)')
                else:
                    campos.append(f'"{k}" = :{k}')
                params[k] = v

        if campos:
            sql = f"""
                UPDATE "AsistenciaDiaria"
                SET {", ".join(campos)}
                WHERE "IdAsistenciaDiaria" = :id_asistencia;
            """
            self.caller.LlamarFuncion(sql, params)

        return self.ObtenerAsistenciaPorId(id_asistencia)

    def RegistrarMarcaBiometrica(self, id_usuario: int, fecha_hora: datetime, tipo_marca: str, origen: str = "Biometrico", id_disp: str = "NG-ECO-01") -> dict:
        sql = """
            INSERT INTO "MarcaBiometrica" (
                "IdUsuario", "FechaHoraMarca", "TipoMarca", "OrigenDatos", "IdDispositivo"
            ) VALUES (
                :id_u, :fecha_hora, :tipo, :origen, :disp
            ) RETURNING "IdMarcaBiometrica", "IdUsuario", "FechaHoraMarca", "TipoMarca";
        """
        params = {
            "id_u": id_usuario,
            "fecha_hora": fecha_hora,
            "tipo": tipo_marca,
            "origen": origen,
            "disp": id_disp
        }
        return self.caller.LlamarUnRegistro(sql, params)

    def ImportarMarcacionesLote(self, marcas_lote: list[dict], tolerancia_minutos: int = 10) -> tuple[int, int]:
        """
        Inserta todas las marcaciones biométricas y recalcula AsistenciaDiaria en UNA sola transacción
        (4 consultas en lote + 1 commit en vez de N+1 commits por fila).
        """
        if not marcas_lote:
            return 0, 0

        db = self.db
        try:
            stmt_marca = text("""
                INSERT INTO "MarcaBiometrica" (
                    "IdUsuario", "FechaHoraMarca", "TipoMarca", "OrigenDatos", "IdDispositivo"
                ) VALUES (
                    :id_u, :fecha_hora, :tipo, :origen, :disp
                );
            """)
            db.execute(stmt_marca, [
                {
                    "id_u": m["id_usuario"],
                    "fecha_hora": m["fecha_hora"],
                    "tipo": m["tipo_marca"],
                    "origen": "Biometrico",
                    "disp": m["dispositivo"],
                }
                for m in marcas_lote
            ])

            agrupado: dict[tuple[int, date], dict] = {}
            for m in marcas_lote:
                fh: datetime = m["fecha_hora"]
                clave = (m["id_usuario"], fh.date())
                slot = agrupado.setdefault(clave, {"entrada": None, "salida": None})
                if m["tipo_marca"] == "Entrada":
                    if slot["entrada"] is None or fh.time() < slot["entrada"]:
                        slot["entrada"] = fh.time()
                else:
                    if slot["salida"] is None or fh.time() > slot["salida"]:
                        slot["salida"] = fh.time()

            claves = list(agrupado.keys())
            uids = list({u for u, _ in claves})
            fechas = [f for _, f in claves]
            f_min, f_max = min(fechas), max(fechas)

            stmt_ensure = text("""
                INSERT INTO "AsistenciaDiaria" ("IdUsuario", "IdTurno", "Fecha")
                VALUES (:id_u, 1, :fecha)
                ON CONFLICT ("IdUsuario", "Fecha") DO NOTHING;
            """)
            db.execute(stmt_ensure, [{"id_u": u, "fecha": f} for u, f in claves])

            stmt_sel = text("""
                SELECT
                    a."IdAsistenciaDiaria" AS id_asistencia,
                    a."IdUsuario" AS id_usuario,
                    a."Fecha" AS fecha,
                    TO_CHAR(a."HoraEntrada", 'HH24:MI:SS') AS hora_entrada,
                    TO_CHAR(a."HoraSalida", 'HH24:MI:SS') AS hora_salida,
                    COALESCE(TO_CHAR(t."HoraInicio", 'HH24:MI'), '06:00') AS turno_inicio,
                    COALESCE(TO_CHAR(t."HoraFin", 'HH24:MI'), '15:00') AS turno_fin,
                    COALESCE(a."MinutosAtraso", 0) AS min_atraso,
                    COALESCE(a."HorasExtraTrabajadas", 0) AS hrs_extra
                FROM "AsistenciaDiaria" a
                LEFT JOIN "Turno" t ON a."IdTurno" = t."IdTurno"
                WHERE a."IdUsuario" = ANY(:uids)
                  AND a."Fecha" BETWEEN :f_min AND :f_max;
            """)
            rows = db.execute(stmt_sel, {"uids": uids, "f_min": f_min, "f_max": f_max}).mappings().fetchall()
            mapa_asist = {(int(r["id_usuario"]), r["fecha"]): r for r in rows}

            updates_lote = []
            for (uid, fecha_d), slot in agrupado.items():
                asist = mapa_asist.get((uid, fecha_d))
                if not asist:
                    continue

                hora_ent_final = asist["hora_entrada"]
                hora_sal_final = asist["hora_salida"]
                min_atraso_final = int(asist["min_atraso"] or 0)
                hrs_extra_final = Decimal(str(asist["hrs_extra"] or 0))

                if slot["entrada"] is not None:
                    ent_str = slot["entrada"].strftime("%H:%M:%S")
                    if not hora_ent_final or ent_str < hora_ent_final:
                        hora_ent_final = ent_str
                        h_ini = datetime.strptime(asist["turno_inicio"] or "06:00", "%H:%M").time()
                        t_ini_dt = datetime.combine(fecha_d, h_ini)
                        t_ent_dt = datetime.combine(fecha_d, slot["entrada"])
                        if t_ent_dt > t_ini_dt:
                            diff_min = int((t_ent_dt - t_ini_dt).total_seconds() / 60)
                            min_atraso_final = max(0, diff_min - tolerancia_minutos) if diff_min > tolerancia_minutos else 0
                        else:
                            min_atraso_final = 0

                if slot["salida"] is not None:
                    sal_str = slot["salida"].strftime("%H:%M:%S")
                    if not hora_sal_final or sal_str > hora_sal_final:
                        hora_sal_final = sal_str
                        h_fin = datetime.strptime(asist["turno_fin"] or "15:00", "%H:%M").time()
                        t_fin_dt = datetime.combine(fecha_d, h_fin)
                        t_sal_dt = datetime.combine(fecha_d, slot["salida"])
                        if t_sal_dt > t_fin_dt:
                            diff_sec = (t_sal_dt - t_fin_dt).total_seconds()
                            hrs_extra_final = Decimal(str(round(diff_sec / 3600.0, 2)))
                        else:
                            hrs_extra_final = Decimal("0.00")

                updates_lote.append({
                    "id_asistencia": asist["id_asistencia"],
                    "hora_ent": hora_ent_final,
                    "hora_sal": hora_sal_final,
                    "min_atraso": min_atraso_final,
                    "hrs_extra": hrs_extra_final,
                })

            if updates_lote:
                stmt_upd = text("""
                    UPDATE "AsistenciaDiaria"
                    SET "EsFalta" = false,
                        "HoraEntrada" = CAST(:hora_ent AS TIME),
                        "HoraSalida" = CAST(:hora_sal AS TIME),
                        "MinutosAtraso" = :min_atraso,
                        "HorasExtraTrabajadas" = :hrs_extra
                    WHERE "IdAsistenciaDiaria" = :id_asistencia;
                """)
                db.execute(stmt_upd, updates_lote)

            db.commit()
            return len(marcas_lote), len(updates_lote)
        except Exception:
            db.rollback()
            raise

    def ListarMarcasBiometricas(self, fecha_inicio: date, fecha_fin: date, id_usuario: int | None = None) -> list[dict]:
        params = {"fecha_inicio": fecha_inicio, "fecha_fin": fecha_fin}
        where = ['mb."FechaHoraMarca"::date BETWEEN :fecha_inicio AND :fecha_fin']
        if id_usuario:
            where.append('mb."IdUsuario" = :id_usuario')
            params["id_usuario"] = id_usuario

        sql = f"""
            SELECT 
                mb."IdMarcaBiometrica",
                mb."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreCompleto",
                u."Ci",
                mb."FechaHoraMarca",
                mb."TipoMarca",
                mb."OrigenDatos",
                COALESCE(mb."IdDispositivo", 'NG-ECO-01') as "IdDispositivo",
                mb."FechaImportacion"
            FROM "MarcaBiometrica" mb
            JOIN "Usuario" u ON mb."IdUsuario" = u."IdUsuario"
            WHERE {" AND ".join(where)}
            ORDER BY mb."FechaHoraMarca" DESC
            LIMIT 500;
        """
        return self.caller.LlamarFuncion(sql, params)

    # =========================================================================
    # 5. CONFIGURACIÓN LABORAL
    # =========================================================================
    def ListarConfiguracionLaboral(self) -> list[dict]:
        cache_key = "rrhh:configuracion_laboral"
        cached_data = memory_cache.get(cache_key)
        if cached_data is not None:
            return cached_data

        sql = """
            SELECT 
                "IdConfiguracionLaboral",
                "Parametro",
                "Valor",
                "Descripcion",
                "FechaActualizacion"
            FROM "ConfiguracionLaboral"
            ORDER BY "IdConfiguracionLaboral" ASC;
        """
        res = self.caller.LlamarFuncion(sql, {})
        memory_cache.set(cache_key, res, ttl=180)
        return res

    def ActualizarParametroLaboral(self, id_config: int, valor: Decimal, descripcion: str | None = None) -> dict:
        memory_cache.invalidate_prefix("rrhh:config")
        campos = ['"Valor" = :valor', '"FechaActualizacion" = now()']
        params = {"id_config": id_config, "valor": valor}
        if descripcion is not None:
            campos.append('"Descripcion" = :desc')
            params["desc"] = descripcion

        sql = f"""
            UPDATE "ConfiguracionLaboral"
            SET {", ".join(campos)}
            WHERE "IdConfiguracionLaboral" = :id_config
            RETURNING "IdConfiguracionLaboral", "Parametro", "Valor", "Descripcion", "FechaActualizacion";
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def ObtenerValorConfiguracion(self, parametro: str, default: Decimal = Decimal("0")) -> Decimal:
        cache_key = f"rrhh:config:{parametro}"
        cached_data = memory_cache.get(cache_key)
        if cached_data is not None:
            return cached_data

        sql = 'SELECT "Valor" FROM "ConfiguracionLaboral" WHERE "Parametro" = :param;'
        res = self.caller.LlamarUnRegistro(sql, {"param": parametro})
        if res and res.get("Valor") is not None:
            val = Decimal(str(res["Valor"]))
            memory_cache.set(cache_key, val, ttl=180)
            return val
        return default

    def UpsertParametrosLaboralesBatch(self, parametros: list[dict]) -> list[dict]:
        memory_cache.invalidate_prefix("rrhh:config")
        for item in parametros:
            param = str(item.get("Parametro") or "").strip()
            if not param:
                continue
            valor = Decimal(str(item.get("Valor", 0)))
            desc = item.get("Descripcion")
            existente = self.caller.LlamarUnRegistro(
                'SELECT "IdConfiguracionLaboral" FROM "ConfiguracionLaboral" WHERE "Parametro" = :param;',
                {"param": param}
            )
            if existente:
                if desc is not None:
                    self.caller.LlamarFuncion(
                        'UPDATE "ConfiguracionLaboral" SET "Valor" = :valor, "Descripcion" = :desc, "FechaActualizacion" = now() WHERE "Parametro" = :param;',
                        {"valor": valor, "desc": desc, "param": param}
                    )
                else:
                    self.caller.LlamarFuncion(
                        'UPDATE "ConfiguracionLaboral" SET "Valor" = :valor, "FechaActualizacion" = now() WHERE "Parametro" = :param;',
                        {"valor": valor, "param": param}
                    )
            else:
                self.caller.LlamarFuncion(
                    'INSERT INTO "ConfiguracionLaboral" ("Parametro", "Valor", "Descripcion", "FechaActualizacion") VALUES (:param, :valor, :desc, now());',
                    {"param": param, "valor": valor, "desc": desc or param}
                )
        return self.ListarConfiguracionLaboral()

    # =========================================================================
    # 6. PLANILLAS DE SUELDOS & PERIODOS DE NÓMINA
    # =========================================================================
    def ListarPeriodosNomina(self) -> list[dict]:
        sql = """
            SELECT * FROM (
                SELECT DISTINCT ON (p."IdPeriodoNomina")
                    p."IdPeriodoNomina",
                    p."Mes",
                    p."Anio",
                    p."FechaInicio",
                    p."FechaFin",
                    p."Cerrado",
                    TO_CHAR(p."FechaInicio", 'TMMonth YYYY') as "NombrePeriodo",
                    pl."IdPlanilla",
                    pl."Aprobada",
                    CASE WHEN pl."Aprobada" THEN 'APROBADA' ELSE 'BORRADOR' END as "Estado",
                    pl."TotalLiquido"
                FROM "PeriodoNomina" p
                LEFT JOIN "Planilla" pl ON p."IdPeriodoNomina" = pl."IdPeriodoNomina"
                ORDER BY p."IdPeriodoNomina" DESC, pl."IdPlanilla" DESC
            ) sub
            ORDER BY sub."Anio" DESC, sub."Mes" DESC;
        """
        return self.caller.LlamarFuncion(sql, {})

    def ObtenerPeriodoPorId(self, id_periodo: int) -> dict | None:
        sql = """
            SELECT 
                "IdPeriodoNomina", "Mes", "Anio", "FechaInicio", "FechaFin", "Cerrado"
            FROM "PeriodoNomina"
            WHERE "IdPeriodoNomina" = :id_periodo;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_periodo": id_periodo})

    def CrearPeriodoNomina(self, mes: int, anio: int, fecha_inicio: date, fecha_fin: date) -> dict:
        sql = """
            INSERT INTO "PeriodoNomina" ("Mes", "Anio", "FechaInicio", "FechaFin", "Cerrado")
            VALUES (:mes, :anio, :f_ini, :f_fin, false)
            ON CONFLICT ("Mes", "Anio") DO UPDATE
            SET "FechaInicio" = EXCLUDED."FechaInicio", "FechaFin" = EXCLUDED."FechaFin"
            RETURNING "IdPeriodoNomina", "Mes", "Anio", "FechaInicio", "FechaFin", "Cerrado";
        """
        params = {"mes": mes, "anio": anio, "f_ini": fecha_inicio, "f_fin": fecha_fin}
        return self.caller.LlamarUnRegistro(sql, params)

    def ObtenerPlanillaPorPeriodo(self, id_periodo: int, tipo_planilla: str | None = None, id_sucursal: int | None = None) -> dict | None:
        where = ['pl."IdPeriodoNomina" = :id_periodo']
        params = {"id_periodo": id_periodo}
        if tipo_planilla:
            where.append('pl."TipoPlanilla" = :tipo_planilla')
            params["tipo_planilla"] = tipo_planilla
        if id_sucursal:
            where.append('COALESCE(pl."IdSucursal", 1) = :id_sucursal')
            params["id_sucursal"] = id_sucursal

        sql = f"""
            SELECT 
                pl."IdPlanilla",
                pl."IdPeriodoNomina",
                p."Mes",
                p."Anio",
                TO_CHAR(p."FechaInicio", 'TMMonth YYYY') as "NombrePeriodo",
                p."FechaInicio",
                p."FechaFin",
                pl."IdUsuarioGenera",
                CONCAT(ug."PrimerNombre", ' ', ug."ApellidoPaterno") as "GeneradoPor",
                pl."FechaGeneracion",
                pl."TotalSueldoBruto",
                pl."TotalDeducciones",
                pl."TotalLiquido",
                pl."Aprobada",
                COALESCE(pl."TipoPlanilla", 'INTERNA') as "TipoPlanilla",
                COALESCE(pl."IdSucursal", 1) as "IdSucursal",
                s."nombre" as "NombreSucursal",
                CASE WHEN pl."Aprobada" THEN 'APROBADA' ELSE 'BORRADOR' END as "Estado",
                pl."IdUsuarioAprueba",
                CONCAT(ua."PrimerNombre", ' ', ua."ApellidoPaterno") as "AprobadoPor",
                pl."FechaAprobacion",
                pl."Observacion"
            FROM "Planilla" pl
            JOIN "PeriodoNomina" p ON pl."IdPeriodoNomina" = p."IdPeriodoNomina"
            LEFT JOIN "Usuario" ug ON pl."IdUsuarioGenera" = ug."IdUsuario"
            LEFT JOIN "Usuario" ua ON pl."IdUsuarioAprueba" = ua."IdUsuario"
            LEFT JOIN "sucursales" s ON COALESCE(pl."IdSucursal", 1) = s."id"
            WHERE {" AND ".join(where)}
            ORDER BY pl."IdPlanilla" DESC;
        """
        return self.caller.LlamarUnRegistro(sql, params)

    def CrearPlanillaCabecera(self, id_periodo: int, id_usuario_genera: int, tipo_planilla: str = "INTERNA", id_sucursal: int | None = None) -> dict:
        sql = """
            INSERT INTO "Planilla" (
                "IdPeriodoNomina", "IdUsuarioGenera", "FechaGeneracion",
                "TotalSueldoBruto", "TotalDeducciones", "TotalLiquido", "Aprobada",
                "TipoPlanilla", "IdSucursal"
            ) VALUES (
                :id_periodo, :id_usuario, now(), 0, 0, 0, false,
                :tipo_planilla, :id_sucursal
            ) RETURNING "IdPlanilla";
        """
        return self.caller.LlamarUnRegistro(sql, {
            "id_periodo": id_periodo, 
            "id_usuario": id_usuario_genera,
            "tipo_planilla": tipo_planilla,
            "id_sucursal": id_sucursal
        })

    def EliminarDetallesPlanilla(self, id_planilla: int) -> None:
        sql = 'DELETE FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_planilla;'
        self.caller.LlamarFuncion(sql, {"id_planilla": id_planilla})

    def CrearDetallePlanilla(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "DetallePlanilla" (
                "IdPlanilla", "IdUsuario", "SueldoBasico", "MontoHorasExtra",
                "MontoComisiones", "TotalBonos", "DescuentoAtrasos", "DescuentoFaltas",
                "DescuentoNoVenta", "HorasTrabajadasAJ", "ValorHora",
                "AporteAFP", "OtrasDeducciones", "TotalGanado", "TotalDescuento",
                "LiquidoPagable", "Observacion",
                "DiasTrabajados", "HorasExtrasTotal", "DiasFalta", "HorasAtraso",
                "Anticipos", "FaltantesVentas", "AporteNacionalSolidario", "RCIVA",
                "MetodoPago", "Banco", "NroCuenta", "EsAsegurado", "DetalleHorasJson"
            ) VALUES (
                :IdPlanilla, :IdUsuario, :SueldoBasico, :MontoHorasExtra,
                :MontoComisiones, :TotalBonos, :DescuentoAtrasos, :DescuentoFaltas,
                :DescuentoNoVenta, :HorasTrabajadasAJ, :ValorHora,
                :AporteAFP, :OtrasDeducciones, :TotalGanado, :TotalDescuento,
                :LiquidoPagable, :Observacion,
                COALESCE(:DiasTrabajados, 30), COALESCE(:HorasExtrasTotal, 0.00), COALESCE(:DiasFalta, 0), COALESCE(:HorasAtraso, 0.00),
                COALESCE(:Anticipos, 0.00), COALESCE(:FaltantesVentas, 0.00), COALESCE(:AporteNacionalSolidario, 0.00), COALESCE(:RCIVA, 0.00),
                COALESCE(:MetodoPago, 'BANCO'), :Banco, :NroCuenta, COALESCE(:EsAsegurado, true), :DetalleHorasJson
            ) RETURNING "IdDetallePlanilla";
        """
        return self.caller.LlamarUnRegistro(sql, datos)

    def CrearDetallesPlanillaBatch(self, lista_datos: list[dict]) -> None:
        if not lista_datos:
            return
        sql = """
            INSERT INTO "DetallePlanilla" (
                "IdPlanilla", "IdUsuario", "SueldoBasico", "MontoHorasExtra",
                "MontoComisiones", "TotalBonos", "DescuentoAtrasos", "DescuentoFaltas",
                "DescuentoNoVenta", "HorasTrabajadasAJ", "ValorHora",
                "AporteAFP", "OtrasDeducciones", "TotalGanado", "TotalDescuento",
                "LiquidoPagable", "Observacion",
                "DiasTrabajados", "HorasExtrasTotal", "DiasFalta", "HorasAtraso",
                "Anticipos", "FaltantesVentas", "AporteNacionalSolidario", "RCIVA",
                "MetodoPago", "Banco", "NroCuenta", "EsAsegurado", "DetalleHorasJson"
            ) VALUES (
                :IdPlanilla, :IdUsuario, :SueldoBasico, :MontoHorasExtra,
                :MontoComisiones, :TotalBonos, :DescuentoAtrasos, :DescuentoFaltas,
                :DescuentoNoVenta, :HorasTrabajadasAJ, :ValorHora,
                :AporteAFP, :OtrasDeducciones, :TotalGanado, :TotalDescuento,
                :LiquidoPagable, :Observacion,
                COALESCE(:DiasTrabajados, 30), COALESCE(:HorasExtrasTotal, 0.00), COALESCE(:DiasFalta, 0), COALESCE(:HorasAtraso, 0.00),
                COALESCE(:Anticipos, 0.00), COALESCE(:FaltantesVentas, 0.00), COALESCE(:AporteNacionalSolidario, 0.00), COALESCE(:RCIVA, 0.00),
                COALESCE(:MetodoPago, 'BANCO'), :Banco, :NroCuenta, COALESCE(:EsAsegurado, true), :DetalleHorasJson
            );
        """
        self.caller.db.execute(text(sql), lista_datos)
        self.caller.db.commit()

    def ListarDetallesPlanilla(self, id_planilla: int) -> list[dict]:
        sql = """
            SELECT 
                dp."IdDetallePlanilla",
                dp."IdPlanilla",
                dp."IdUsuario",
                u."PrimerNombre",
                u."ApellidoPaterno",
                u."ApellidoMaterno",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreEmpleado",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."Ci" as "CI",
                COALESCE(d."Cargo", 'Operador') as "NombreCargo",
                dp."SueldoBasico" as "HaberBasico",
                dp."MontoHorasExtra" as "HorasExtrasMonto",
                dp."TotalBonos" as "BonoAntiguedad",
                dp."AporteAFP" as "DescuentoAFP",
                COALESCE(dp."Anticipos", dp."OtrasDeducciones", 0.00) as "Anticipos",
                COALESCE(dp."DiasTrabajados", 30) as "DiasTrabajados",
                COALESCE(dp."HorasExtrasTotal", 0.00) as "HorasExtrasTotal",
                COALESCE(dp."DiasFalta", 0) as "DiasFalta",
                COALESCE(dp."HorasAtraso", 0.00) as "HorasAtraso",
                COALESCE(dp."FaltantesVentas", 0.00) as "FaltantesVentas",
                COALESCE(dp."AporteNacionalSolidario", 0.00) as "AporteNacionalSolidario",
                COALESCE(dp."RCIVA", 0.00) as "RCIVA",
                COALESCE(dp."MetodoPago", 'BANCO') as "MetodoPago",
                COALESCE(dp."Banco", d."Banco", 'Banco Unión') as "Banco",
                COALESCE(dp."NroCuenta", d."CuentaBancaria", '') as "NroCuenta",
                COALESCE(dp."EsAsegurado", d."EsAsegurado", true) as "EsAsegurado",
                dp."DetalleHorasJson",
                u."Ci",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                COALESCE(d."Area", 'Rebobinado') as "Area",
                COALESCE(dp."NroCuenta", d."CuentaBancaria", 'Sin registrar') as "CuentaBancaria",
                dp."SueldoBasico",
                dp."MontoHorasExtra",
                dp."MontoComisiones",
                dp."TotalBonos",
                dp."DescuentoAtrasos",
                dp."DescuentoFaltas",
                COALESCE(dp."DescuentoNoVenta", 0.00) as "DescuentoNoVenta",
                COALESCE(dp."HorasTrabajadasAJ", 0.00) as "HorasTrabajadasAJ",
                COALESCE(dp."ValorHora", 0.0000) as "ValorHora",
                dp."AporteAFP",
                dp."OtrasDeducciones",
                dp."TotalGanado",
                dp."TotalDescuento",
                dp."LiquidoPagable",
                dp."Observacion"
            FROM "DetallePlanilla" dp
            JOIN "Usuario" u ON dp."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            WHERE dp."IdPlanilla" = :id_planilla
            ORDER BY COALESCE(dp."EsAsegurado", d."EsAsegurado", true) DESC, d."Area" ASC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"id_planilla": id_planilla})

    def ObtenerDetallePlanillaPorId(self, id_detalle: int) -> dict | None:
        sql = """
            SELECT 
                dp."IdDetallePlanilla",
                dp."IdPlanilla",
                pl."IdPeriodoNomina",
                p."Mes",
                p."Anio",
                TO_CHAR(p."FechaInicio", 'TMMonth YYYY') as "NombrePeriodo",
                p."FechaInicio",
                p."FechaFin",
                dp."IdUsuario",
                u."PrimerNombre",
                u."ApellidoPaterno",
                u."ApellidoMaterno",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreEmpleado",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                u."Ci" as "CI",
                COALESCE(d."Cargo", 'Operador') as "NombreCargo",
                dp."SueldoBasico" as "HaberBasico",
                dp."MontoHorasExtra" as "HorasExtrasMonto",
                dp."TotalBonos" as "BonoAntiguedad",
                dp."AporteAFP" as "DescuentoAFP",
                COALESCE(dp."Anticipos", dp."OtrasDeducciones", 0.00) as "Anticipos",
                COALESCE(dp."DiasTrabajados", 30) as "DiasTrabajados",
                COALESCE(dp."HorasExtrasTotal", 0.00) as "HorasExtrasTotal",
                COALESCE(dp."DiasFalta", 0) as "DiasFalta",
                COALESCE(dp."HorasAtraso", 0.00) as "HorasAtraso",
                COALESCE(dp."FaltantesVentas", 0.00) as "FaltantesVentas",
                COALESCE(dp."AporteNacionalSolidario", 0.00) as "AporteNacionalSolidario",
                COALESCE(dp."RCIVA", 0.00) as "RCIVA",
                COALESCE(dp."MetodoPago", 'BANCO') as "MetodoPago",
                COALESCE(dp."Banco", d."Banco", 'Banco Unión') as "Banco",
                COALESCE(dp."NroCuenta", d."CuentaBancaria", '') as "NroCuenta",
                COALESCE(dp."EsAsegurado", d."EsAsegurado", true) as "EsAsegurado",
                dp."DetalleHorasJson",
                u."Ci",
                d."FechaIngreso",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                COALESCE(d."Area", 'Rebobinado') as "Area",
                COALESCE(dp."NroCuenta", d."CuentaBancaria", 'Sin registrar') as "CuentaBancaria",
                dp."SueldoBasico",
                dp."MontoHorasExtra",
                dp."MontoComisiones",
                dp."TotalBonos",
                dp."DescuentoAtrasos",
                dp."DescuentoFaltas",
                COALESCE(dp."DescuentoNoVenta", 0.00) as "DescuentoNoVenta",
                COALESCE(dp."HorasTrabajadasAJ", 0.00) as "HorasTrabajadasAJ",
                COALESCE(dp."ValorHora", 0.0000) as "ValorHora",
                dp."AporteAFP",
                dp."OtrasDeducciones",
                dp."TotalGanado",
                dp."TotalDescuento",
                dp."LiquidoPagable",
                dp."Observacion",
                pl."Aprobada",
                CASE WHEN pl."Aprobada" THEN 'APROBADA' ELSE 'BORRADOR' END as "Estado",
                pl."FechaAprobacion"
            FROM "DetallePlanilla" dp
            JOIN "Planilla" pl ON dp."IdPlanilla" = pl."IdPlanilla"
            JOIN "PeriodoNomina" p ON pl."IdPeriodoNomina" = p."IdPeriodoNomina"
            JOIN "Usuario" u ON dp."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            WHERE dp."IdDetallePlanilla" = :id_detalle;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_detalle": id_detalle})

    def ActualizarDetallePlanilla(self, id_detalle: int, datos: dict) -> dict:
        campos = []
        params = {"id_detalle": id_detalle}
        for k, v in datos.items():
            if v is not None:
                campos.append(f'"{k}" = :{k}')
                params[k] = v

        if campos:
            sql = f"""
                UPDATE "DetallePlanilla"
                SET {", ".join(campos)}
                WHERE "IdDetallePlanilla" = :id_detalle;
            """
            self.caller.LlamarFuncion(sql, params)

        # Retornar detalle actualizado
        return self.ObtenerDetallePlanillaPorId(id_detalle)

    def RecalcularTotalesPlanilla(self, id_planilla: int) -> dict:
        sql = """
            UPDATE "Planilla" pl
            SET 
                "TotalSueldoBruto" = COALESCE((SELECT SUM("TotalGanado") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p), 0),
                "TotalDeducciones" = COALESCE((SELECT SUM("TotalDescuento") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p), 0),
                "TotalLiquido" = COALESCE((SELECT SUM("LiquidoPagable") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p), 0),
                "TotalAsegurados" = COALESCE((SELECT SUM("LiquidoPagable") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p AND COALESCE("EsAsegurado", true) = true), 0),
                "TotalExternos" = COALESCE((SELECT SUM("LiquidoPagable") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p AND COALESCE("EsAsegurado", true) = false), 0),
                "TotalHorasExtras" = COALESCE((SELECT SUM("MontoHorasExtra") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p), 0),
                "TotalDescuentos" = COALESCE((SELECT SUM("TotalDescuento") FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p), 0)
            WHERE pl."IdPlanilla" = :id_p
            RETURNING "IdPlanilla", "TotalSueldoBruto", "TotalDeducciones", "TotalLiquido", "TotalAsegurados", "TotalExternos", "TotalHorasExtras", "TotalDescuentos";
        """
        return self.caller.LlamarUnRegistro(sql, {"id_p": id_planilla})

    def ObtenerResumenBancario(self, id_planilla: int) -> list[dict]:
        sql = """
            SELECT 
                dp."IdDetallePlanilla",
                dp."IdPlanilla",
                dp."IdUsuario",
                CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreEmpleado",
                u."Ci" as "CI",
                COALESCE(d."Cargo", 'Operador') as "Cargo",
                COALESCE(dp."Banco", d."Banco", 'Banco Unión') as "Banco",
                COALESCE(dp."NroCuenta", d."CuentaBancaria", 'Sin registrar') as "CuentaBancaria",
                COALESCE(dp."MetodoPago", 'BANCO') as "MetodoPago",
                COALESCE(dp."EsAsegurado", d."EsAsegurado", true) as "EsAsegurado",
                CASE WHEN COALESCE(dp."EsAsegurado", d."EsAsegurado", true) THEN 'ASEGURADO' ELSE 'EXTERNO' END as "TipoPersonal",
                dp."SueldoBasico",
                dp."TotalGanado",
                dp."TotalDescuento",
                dp."LiquidoPagable"
            FROM "DetallePlanilla" dp
            JOIN "Usuario" u ON dp."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            WHERE dp."IdPlanilla" = :id_planilla
            ORDER BY COALESCE(dp."Banco", d."Banco", 'Banco Unión') ASC, u."PrimerNombre" ASC;
        """
        return self.caller.LlamarFuncion(sql, {"id_planilla": id_planilla})

    def AprobarPlanilla(self, id_planilla: int, id_usuario_aprueba: int, observacion: str = "") -> dict:
        sql = """
            UPDATE "Planilla"
            SET "Aprobada" = true,
                "IdUsuarioAprueba" = :id_usuario,
                "FechaAprobacion" = now(),
                "Observacion" = :obs
            WHERE "IdPlanilla" = :id_planilla
            RETURNING "IdPlanilla", "Aprobada", "FechaAprobacion";
        """
        res = self.caller.LlamarUnRegistro(sql, {
            "id_planilla": id_planilla,
            "id_usuario": id_usuario_aprueba,
            "obs": observacion or "Planilla aprobada por administración"
        })

        # Marcar periodo como cerrado
        sql_periodo = """
            UPDATE "PeriodoNomina"
            SET "Cerrado" = true
            WHERE "IdPeriodoNomina" = (SELECT "IdPeriodoNomina" FROM "Planilla" WHERE "IdPlanilla" = :id_p);
        """
        self.caller.LlamarFuncion(sql_periodo, {"id_p": id_planilla})
        return res

    # =========================================================================
    # 7. DASHBOARD RESUMEN DE RECURSOS HUMANOS
    # =========================================================================
    def ObtenerKPIsResumenRRHH(self, id_sucursal: int | None = None) -> dict:
        if id_sucursal is not None:
            sql = """
                SELECT 
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "TotalEmpleadosActivos",
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."EsAsegurado", true) = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "TotalInternosActivos",
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."EsAsegurado", true) = false AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "TotalExternosActivos",
                    (SELECT COUNT(*) FROM "Turno") as "TotalTurnosConfigurados",
                    (SELECT COUNT(*) FROM "AsistenciaDiaria" a JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario" LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE a."Fecha" = CURRENT_DATE AND a."HoraEntrada" IS NOT NULL AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "AsistenciasHoy",
                    (SELECT COUNT(*) FROM "AsistenciaDiaria" a JOIN "Usuario" u ON a."IdUsuario" = u."IdUsuario" LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE a."Fecha" = CURRENT_DATE AND a."EsFalta" = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "FaltasHoy",
                    (SELECT COALESCE(SUM(COALESCE(d."SueldoBasico", 2500.00)), 0) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."IdSucursal", u."IdSucursal") = :id_s) as "MasaSalarialMensual",
                    (SELECT COUNT(*) FROM "Planilla" WHERE "Aprobada" = true AND "IdSucursal" = :id_s) as "PlanillasAprobadas";
            """
            return self.caller.LlamarUnRegistro(sql, {"id_s": id_sucursal}) or {}
        else:
            sql = """
                SELECT 
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true) as "TotalEmpleadosActivos",
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."EsAsegurado", true) = true) as "TotalInternosActivos",
                    (SELECT COUNT(*) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true AND COALESCE(d."EsAsegurado", true) = false) as "TotalExternosActivos",
                    (SELECT COUNT(*) FROM "Turno") as "TotalTurnosConfigurados",
                    (SELECT COUNT(*) FROM "AsistenciaDiaria" WHERE "Fecha" = CURRENT_DATE AND "HoraEntrada" IS NOT NULL) as "AsistenciasHoy",
                    (SELECT COUNT(*) FROM "AsistenciaDiaria" WHERE "Fecha" = CURRENT_DATE AND "EsFalta" = true) as "FaltasHoy",
                    (SELECT COALESCE(SUM(COALESCE(d."SueldoBasico", 2500.00)), 0) FROM "Usuario" u LEFT JOIN "DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario" WHERE COALESCE(d."Activo", true) = true) as "MasaSalarialMensual",
                    (SELECT COUNT(*) FROM "Planilla" WHERE "Aprobada" = true) as "PlanillasAprobadas";
            """
            return self.caller.LlamarUnRegistro(sql, {}) or {}

    # =========================================================================
    # Integración contable y comisiones
    # =========================================================================
    def ObtenerTotalCobrosRepartidorPeriodo(self, id_usuario: int, fecha_inicio, fecha_fin) -> Decimal:
        """Cómputo de comisiones sobre ventas y entregas efectivamente cobradas en campo."""
        # 1. Buscar pagos registrados a través de la app móvil y asignaciones
        sql_pagos = """
            SELECT COALESCE(SUM(pp."Monto"), 0) as total
            FROM "PagoPedido" pp
            JOIN "Pedido" ped ON pp."IdPedido" = ped."IdPedido"
            JOIN "AsignacionRuta" ar ON ped."IdAsignacionRuta" = ar."IdAsignacionRuta"
            WHERE ar."IdUsuarioRepartidor" = :id_u
              AND pp."FechaPago"::date >= :f_ini
              AND pp."FechaPago"::date <= :f_fin;
        """
        res_pagos = self.caller.LlamarUnRegistro(sql_pagos, {"id_u": id_usuario, "f_ini": fecha_inicio, "f_fin": fecha_fin})
        total_pagos = Decimal(str(res_pagos.get("total", 0.0) if res_pagos else 0.0))

        # 2. Fallback a rendiciones en MovimientoCaja
        sql_caja = """
            SELECT COALESCE(SUM(mc."Monto"), 0) as total
            FROM "MovimientoCaja" mc
            JOIN "CategoriaMovimientoCaja" cat ON mc."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE mc."IdUsuario" = :id_u
              AND cat."TipoMovimiento" = 'Ingreso'
              AND (cat."NombreCategoria" ILIKE '%repart%' OR cat."NombreCategoria" ILIKE '%cobranza%')
              AND mc."FechaMovimiento"::date >= :f_ini
              AND mc."FechaMovimiento"::date <= :f_fin;
        """
        res_caja = self.caller.LlamarUnRegistro(sql_caja, {"id_u": id_usuario, "f_ini": fecha_inicio, "f_fin": fecha_fin})
        total_caja = Decimal(str(res_caja.get("total", 0.0) if res_caja else 0.0))

        return max(total_pagos, total_caja)

    def ObtenerTotalCobrosRepartidoresPeriodoBatch(self, fecha_inicio, fecha_fin) -> dict[int, Decimal]:
        sql_pagos = """
            SELECT ar."IdUsuarioRepartidor" as id_u, COALESCE(SUM(pp."Monto"), 0) as total
            FROM "PagoPedido" pp
            JOIN "Pedido" ped ON pp."IdPedido" = ped."IdPedido"
            JOIN "AsignacionRuta" ar ON ped."IdAsignacionRuta" = ar."IdAsignacionRuta"
            WHERE pp."FechaPago"::date >= :f_ini
              AND pp."FechaPago"::date <= :f_fin
            GROUP BY ar."IdUsuarioRepartidor";
        """
        filas_pagos = self.caller.LlamarFuncion(sql_pagos, {"f_ini": fecha_inicio, "f_fin": fecha_fin}, commit=False)
        totales: dict[int, Decimal] = {}
        for f in filas_pagos:
            if f.get("id_u"):
                totales[f["id_u"]] = Decimal(str(f["total"]))

        sql_caja = """
            SELECT mc."IdUsuario" as id_u, COALESCE(SUM(mc."Monto"), 0) as total
            FROM "MovimientoCaja" mc
            JOIN "CategoriaMovimientoCaja" cat ON mc."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE mc."IdUsuario" IS NOT NULL
              AND cat."TipoMovimiento" = 'Ingreso'
              AND (cat."NombreCategoria" ILIKE '%repart%' OR cat."NombreCategoria" ILIKE '%cobranza%')
              AND mc."FechaMovimiento"::date >= :f_ini
              AND mc."FechaMovimiento"::date <= :f_fin
            GROUP BY mc."IdUsuario";
        """
        filas_caja = self.caller.LlamarFuncion(sql_caja, {"f_ini": fecha_inicio, "f_fin": fecha_fin}, commit=False)
        for f in filas_caja:
            uid = f.get("id_u")
            if uid:
                total_caja = Decimal(str(f["total"]))
                totales[uid] = max(totales.get(uid, Decimal("0.00")), total_caja)

        return totales

    def ObtenerTotalAnticiposEmpleadoPeriodo(self, id_usuario: int, nombre_empleado: str, fecha_inicio, fecha_fin) -> Decimal:
        """Descuento de anticipos otorgados en caja durante el periodo de nómina."""
        sql_ant = """
            SELECT COALESCE(SUM(mc."Monto"), 0) as total
            FROM "MovimientoCaja" mc
            JOIN "CategoriaMovimientoCaja" cat ON mc."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE cat."TipoMovimiento" = 'Egreso'
              AND (cat."NombreCategoria" ILIKE '%anticipo%' OR cat."NombreCategoria" ILIKE '%adelanto%')
              AND (
                  mc."Solicitante" ILIKE :nom 
                  OR mc."Descripcion" ILIKE :nom
                  OR mc."IdUsuario" = :id_u
              )
              AND mc."FechaMovimiento"::date >= :f_ini
              AND mc."FechaMovimiento"::date <= :f_fin;
        """
        nom_param = f"%{nombre_empleado}%" if nombre_empleado else "---"
        res = self.caller.LlamarUnRegistro(sql_ant, {"id_u": id_usuario, "nom": nom_param, "f_ini": fecha_inicio, "f_fin": fecha_fin})
        return Decimal(str(res.get("total", 0.0) if res else 0.0))

    def ObtenerTotalAnticiposPeriodoBatch(self, fecha_inicio, fecha_fin) -> list[dict]:
        sql_ant = """
            SELECT mc."IdUsuario", mc."Solicitante", mc."Descripcion", mc."Monto"
            FROM "MovimientoCaja" mc
            JOIN "CategoriaMovimientoCaja" cat ON mc."IdCategoriaMovimientoCaja" = cat."IdCategoriaMovimientoCaja"
            WHERE cat."TipoMovimiento" = 'Egreso'
              AND (cat."NombreCategoria" ILIKE '%anticipo%' OR cat."NombreCategoria" ILIKE '%adelanto%')
              AND mc."FechaMovimiento"::date >= :f_ini
              AND mc."FechaMovimiento"::date <= :f_fin;
        """
        return self.caller.LlamarFuncion(sql_ant, {"f_ini": fecha_inicio, "f_fin": fecha_fin}, commit=False)

    def CrearAsientoEgresoPlanilla(self, id_planilla: int, id_usuario_aprueba: int) -> dict:
        """Generar asiento contable en flujo de caja al aprobar la planilla salarial."""
        # 1. Obtener datos de la planilla
        sql_pl = 'SELECT pl.*, pn."Mes", pn."Anio" FROM "Planilla" pl JOIN "PeriodoNomina" pn ON pl."IdPeriodoNomina" = pn."IdPeriodoNomina" WHERE pl."IdPlanilla" = :id_p;'
        pl = self.caller.LlamarUnRegistro(sql_pl, {"id_p": id_planilla})
        if not pl:
            return {}

        liquido_total = float(pl.get("TotalLiquido", 0.0))
        if liquido_total <= 0:
            return {}

        # 2. Verificar si ya existe movimiento para esta planilla
        ref = f"PLN-{id_planilla}"
        sql_dup = 'SELECT "IdMovimientoCaja" FROM "MovimientoCaja" WHERE "NumeroReferencia" = :ref;'
        dup = self.caller.LlamarUnRegistro(sql_dup, {"ref": ref})
        if dup:
            return dup

        # 3. Buscar sesión de caja abierta o la más reciente
        sql_caja = 'SELECT "IdAperturaCierreCaja" FROM "AperturaCierreCaja" WHERE "FechaCierre" IS NULL ORDER BY "FechaApertura" DESC LIMIT 1;'
        caja = self.caller.LlamarUnRegistro(sql_caja)
        if not caja:
            sql_last_caja = 'SELECT "IdAperturaCierreCaja" FROM "AperturaCierreCaja" ORDER BY "FechaApertura" DESC LIMIT 1;'
            caja = self.caller.LlamarUnRegistro(sql_last_caja)

        id_apertura = caja["IdAperturaCierreCaja"] if caja else 1

        # 4. Obtener o crear categoría Sueldos y Salarios
        sql_cat = """SELECT "IdCategoriaMovimientoCaja" FROM "CategoriaMovimientoCaja" WHERE "NombreCategoria" ILIKE '%sueldo%' OR "NombreCategoria" ILIKE '%salario%' LIMIT 1;"""
        cat = self.caller.LlamarUnRegistro(sql_cat)
        id_cat = cat["IdCategoriaMovimientoCaja"] if cat else 1

        # 5. Insertar Movimiento de Caja (Egreso)
        sql_insert = """
            INSERT INTO "MovimientoCaja" (
                "IdAperturaCierreCaja", "IdCategoriaMovimientoCaja",
                "Monto", "FechaMovimiento", "Solicitante", "Descripcion",
                "NumeroReferencia", "IdUsuario"
            ) VALUES (
                :id_apertura, :id_cat,
                :monto, NOW(), 'Planilla General de Personal',
                :desc, :ref, :id_u
            ) RETURNING *;
        """
        glosa = f"Asiento contable automático por pago de planilla de haberes {pl.get('Mes')}/{pl.get('Anio')} (Planilla #{id_planilla})"
        mov = self.caller.LlamarUnRegistro(sql_insert, {
            "id_apertura": id_apertura,
            "id_cat": id_cat,
            "monto": liquido_total,
            "desc": glosa,
            "ref": ref,
            "id_u": id_usuario_aprueba
        })

        # Registrar en auditoría
        try:
            sql_audit = """
                INSERT INTO "AuditLog" ("IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora")
                VALUES (:id_u, 'APROBACION_NOMINA', 'Planilla', :id_p, :det, NOW());
            """
            self.caller.LlamarFuncion(sql_audit, {
                "id_u": id_usuario_aprueba,
                "id_p": str(id_planilla),
                "det": f"Aprobación de nómina #{id_planilla} con generación de asiento automático por Bs. {liquido_total:.2f} (Ref: {ref})."
            })
        except Exception:
            pass

        return mov

    # =========================================================================
    # 8. FINIQUITOS LABORALES (MINISTERIO DE TRABAJO)
    # =========================================================================
    def ObtenerUltimos3Sueldos(self, id_usuario: int) -> list[Decimal]:
        sql = """
            SELECT dp."TotalGanado"
            FROM "DetallePlanilla" dp
            JOIN "Planilla" p ON dp."IdPlanilla" = p."IdPlanilla"
            WHERE dp."IdUsuario" = :id_u AND p."Aprobada" = true
            ORDER BY p."IdPeriodoNomina" DESC
            LIMIT 3;
        """
        rows = self.caller.LlamarFuncion(sql, {"id_u": id_usuario})
        if rows:
            return [Decimal(str(r["TotalGanado"])) for r in rows]
        # Si no hay planillas aprobadas previas, consultar sueldo basico del contrato
        emp = self.ObtenerEmpleadoPorId(id_usuario)
        sueldo = Decimal(str(emp.get("SueldoBasico") or 2500.00)) if emp else Decimal("2500.00")
        return [sueldo, sueldo, sueldo]

    def CrearFiniquito(self, datos: dict) -> dict:
        sql = """
            INSERT INTO "Finiquito" (
                "IdUsuario", "FechaIngreso", "FechaRetiro", "MotivoRetiro",
                "Anios", "Meses", "Dias", "Sueldo1", "Sueldo2", "Sueldo3",
                "SueldoPromedio", "MontoIndemnizacion", "AguinaldoDuodecimas",
                "VacacionDuodecimas", "Desahucios", "Deducciones", "MontoTotal",
                "AprobadoPorGerencia", "FechaCalculo"
            ) VALUES (
                :IdUsuario, :FechaIngreso, :FechaRetiro, :MotivoRetiro,
                :Anios, :Meses, :Dias, :Sueldo1, :Sueldo2, :Sueldo3,
                :SueldoPromedio, :MontoIndemnizacion, :AguinaldoDuodecimas,
                :VacacionDuodecimas, :Desahucios, :Deducciones, :MontoTotal,
                :AprobadoPorGerencia, NOW()
            ) RETURNING *;
        """
        return self.caller.LlamarUnRegistro(sql, datos)

    def ObtenerFiniquitoPorId(self, id_finiquito: int) -> dict | None:
        sql = """
            SELECT f.*, 
                   CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                   u."Ci",
                   COALESCE(d."Cargo", 'Operador') as "Cargo"
            FROM "Finiquito" f
            JOIN "Usuario" u ON f."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            WHERE f."IdFiniquito" = :id_f;
        """
        return self.caller.LlamarUnRegistro(sql, {"id_f": id_finiquito})

    def ListarFiniquitos(self, id_usuario: int | None = None, id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where_clauses = []
        if id_usuario:
            where_clauses.append('f."IdUsuario" = :id_u')
            params["id_u"] = id_usuario
        if id_sucursal is not None:
            where_clauses.append('COALESCE(d."IdSucursal", u."IdSucursal") = :id_s')
            params["id_s"] = id_sucursal

        where = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""

        sql = f"""
            SELECT f.*, 
                   CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno", ' ', COALESCE(u."ApellidoMaterno", '')) as "NombreCompleto",
                   u."Ci",
                   COALESCE(d."Cargo", 'Operador') as "Cargo",
                   COALESCE(d."IdSucursal", u."IdSucursal") as "IdSucursal"
            FROM "Finiquito" f
            JOIN "Usuario" u ON f."IdUsuario" = u."IdUsuario"
            LEFT JOIN "DatosLaboralesEmpleado" d ON u."IdUsuario" = d."IdUsuario"
            {where}
            ORDER BY f."FechaCalculo" DESC, f."IdFiniquito" DESC;
        """
        return self.caller.LlamarFuncion(sql, params)

    # =========================================================================
    # 9. DEDUCCIÓN COMPARTIDA POR NO VENTA Y FALTANTES
    # =========================================================================
    def CrearDeudaNoVenta(self, concepto: str, monto_total: Decimal, num_responsables: int, fecha_incidente: date, id_sucursal: int | None = None) -> int:
        sql = """
            INSERT INTO "deudas_no_venta" (
                "concepto", "monto_total", "num_responsables", "fecha_incidente", "estado", "id_sucursal"
            ) VALUES (
                :concepto, :monto_total, :num_responsables, :fecha_incidente, 'PENDIENTE', :id_sucursal
            ) RETURNING id;
        """
        res = self.caller.LlamarUnRegistro(sql, {
            "concepto": concepto,
            "monto_total": monto_total,
            "num_responsables": num_responsables,
            "fecha_incidente": fecha_incidente,
            "id_sucursal": id_sucursal or 1
        })
        return res["id"]

    def CrearDetalleNoVentaEmpleado(self, deuda_id: int, id_usuario: int, cuota: Decimal) -> None:
        sql = """
            INSERT INTO "detalles_no_venta_empleado" (
                "deuda_no_venta_id", "id_usuario", "cuota_descuento", "aplicado"
            ) VALUES (
                :deuda_id, :id_u, :cuota, false
            );
        """
        self.caller.LlamarFuncion(sql, {"deuda_id": deuda_id, "id_u": id_usuario, "cuota": cuota})

    def ListarDeudasNoVenta(self, id_sucursal: int | None = None) -> list[dict]:
        params = {}
        where = ""
        if id_sucursal:
            where = 'WHERE d."id_sucursal" = :id_s'
            params["id_s"] = id_sucursal

        sql = f"""
            SELECT d.*, s."nombre" as "NombreSucursal"
            FROM "deudas_no_venta" d
            LEFT JOIN "sucursales" s ON d."id_sucursal" = s."id"
            {where}
            ORDER BY d."fecha_incidente" DESC, d."id" DESC;
        """
        deudas = self.caller.LlamarFuncion(sql, params)
        if not deudas:
            return []

        deuda_ids = [d["id"] for d in deudas]
        sql_det = """
            SELECT det.*, CONCAT(u."PrimerNombre", ' ', u."ApellidoPaterno") as "NombreCompleto"
            FROM "detalles_no_venta_empleado" det
            JOIN "Usuario" u ON det."id_usuario" = u."IdUsuario"
            WHERE det."deuda_no_venta_id" = ANY(:deuda_ids);
        """
        detalles = self.caller.LlamarFuncion(sql_det, {"deuda_ids": deuda_ids})
        detalles_map = {}
        for det in detalles:
            detalles_map.setdefault(det["deuda_no_venta_id"], []).append(det)

        for d in deudas:
            d["Detalles"] = detalles_map.get(d["id"], [])

        return deudas

    def ObtenerCuotasNoVentaPendientes(self, id_usuario: int) -> list[dict]:
        sql = """
            SELECT det."id", det."cuota_descuento", d."concepto", d."fecha_incidente"
            FROM "detalles_no_venta_empleado" det
            JOIN "deudas_no_venta" d ON det."deuda_no_venta_id" = d."id"
            WHERE det."id_usuario" = :id_u AND det."aplicado" = false;
        """
        return self.caller.LlamarFuncion(sql, {"id_u": id_usuario})

    def ObtenerTodasCuotasNoVentaPendientes(self) -> list[dict]:
        sql = """
            SELECT det."id", det."id_usuario", det."cuota_descuento", d."concepto", d."fecha_incidente"
            FROM "detalles_no_venta_empleado" det
            JOIN "deudas_no_venta" d ON det."deuda_no_venta_id" = d."id"
            WHERE det."aplicado" = false;
        """
        return self.caller.LlamarFuncion(sql, {}, commit=False)

    def MarcarCuotasNoVentaAplicadas(self, detalles_ids: list[int], id_planilla: int) -> None:
        if not detalles_ids:
            return
        sql = """
            UPDATE "detalles_no_venta_empleado"
            SET "aplicado" = true, "id_planilla_aplicada" = :id_p
            WHERE "id" = ANY(:ids);
        """
        self.caller.LlamarFuncion(sql, {"ids": detalles_ids, "id_p": id_planilla})
