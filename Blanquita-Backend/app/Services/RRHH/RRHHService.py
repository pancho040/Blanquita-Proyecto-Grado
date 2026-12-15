from sqlalchemy.orm import Session
from fastapi import HTTPException, status
from datetime import date, datetime, timedelta, time
from decimal import Decimal, ROUND_HALF_UP
import re
import calendar
import io
import openpyxl

from app.Repository.RRHH.RRHHRepository import RRHHRepository
from app.Services.Usuario.AuditService import AuditService

def numero_a_palabras_bob(monto: Decimal) -> str:
    """Convierte un importe numérico en Bs. a su representación literal oficial en español."""
    try:
        entero = int(monto)
        centavos = int((monto - entero) * 100)
        
        unidades = ["", "UN", "DOS", "TRES", "CUATRO", "CINCO", "SEIS", "SIETE", "OCHO", "NUEVE"]
        dieces = ["DIEZ", "ONCE", "DOCE", "TRECE", "CATORCE", "QUINCE", "DIECISEIS", "DIECISIETE", "DIECIOCHO", "DIECINUEVE"]
        decenas = ["", "DIEZ", "VEINTE", "TREINTA", "CUARENTA", "CINCUENTA", "SESENTA", "SETENTA", "OCHENTA", "NOVENTA"]
        centenas = ["", "CIENTO", "DOSCIENTOS", "TRESCIENTOS", "CUATROCIENTOS", "QUINIENTOS", "SEISCIENTOS", "SETECIENTOS", "OCHOCIENTOS", "NOVECIENTOS"]

        def convertir_grupo(n):
            if n == 0:
                return ""
            if n == 100:
                return "CIEN"
            res = []
            c = n // 100
            d = (n % 100) // 10
            u = n % 10
            if c > 0:
                res.append(centenas[c])
            if d == 1:
                res.append(dieces[u])
            elif d == 2 and u > 0:
                res.append(f"VEINTI{unidades[u]}")
            else:
                if d > 0:
                    res.append(decenas[d])
                if u > 0:
                    if d > 0:
                        res.append(f"Y {unidades[u]}")
                    else:
                        res.append(unidades[u])
            return " ".join(res).strip()

        if entero == 0:
            texto = "CERO"
        elif entero < 1000:
            texto = convertir_grupo(entero)
        elif entero < 1000000:
            miles = entero // 1000
            resto = entero % 1000
            txt_miles = "MIL" if miles == 1 else f"{convertir_grupo(miles)} MIL"
            txt_resto = convertir_grupo(resto)
            texto = f"{txt_miles} {txt_resto}".strip()
        else:
            millones = entero // 1000000
            resto = entero % 1000000
            txt_millones = "UN MILLON" if millones == 1 else f"{convertir_grupo(millones)} MILLONES"
            miles = resto // 1000
            subresto = resto % 1000
            txt_miles = f"{convertir_grupo(miles)} MIL" if miles > 0 else ""
            txt_resto = convertir_grupo(subresto)
            texto = f"{txt_millones} {txt_miles} {txt_resto}".strip()

        return f"{texto} {centavos:02d}/100 BOLIVIANOS"
    except Exception:
        return f"{monto:.2f} BOLIVIANOS"


class RRHHService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = RRHHRepository(db)

    # =========================================================================
    # 1. EMPLEADOS
    # =========================================================================
    def ListarEmpleados(self, busqueda: str = "", area: str = "", activo: bool | None = None, es_asegurado: bool | None = None, id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarEmpleados(busqueda, area, activo, es_asegurado, id_sucursal)

    def ListarEmpleadosSimple(self, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarEmpleadosSimple(area, id_sucursal)

    def ObtenerEmpleado(self, id_usuario: int) -> dict:
        emp = self.repository.ObtenerEmpleadoPorId(id_usuario)
        if not emp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Empleado no encontrado")
        return emp

    def ActualizarEmpleado(self, id_usuario: int, datos: dict) -> dict:
        self.ObtenerEmpleado(id_usuario)

        campos_usuario = {
            "PrimerNombre": datos.get("PrimerNombre"),
            "SegundoNombre": datos.get("SegundoNombre"),
            "ApellidoPaterno": datos.get("ApellidoPaterno"),
            "ApellidoMaterno": datos.get("ApellidoMaterno"),
            "Celular": datos.get("Celular"),
        }
        campos_laborales = {
            "Cargo": datos.get("Cargo"),
            "Area": datos.get("Area"),
            "SueldoBasico": datos.get("SueldoBasico"),
            "FechaIngreso": datos.get("FechaIngreso"),
            "FechaRetiro": datos.get("FechaRetiro"),
            "PorcentajeComisionDefault": datos.get("PorcentajeComisionDefault"),
            "CuentaBancaria": datos.get("CuentaBancaria"),
            "Banco": datos.get("Banco"),
            "Activo": datos.get("Activo"),
            "EsAsegurado": datos.get("EsAsegurado"),
            "IdSucursal": datos.get("IdSucursal"),
        }
        return self.repository.ActualizarEmpleado(id_usuario, campos_usuario, campos_laborales)

    # =========================================================================
    # 2. TURNOS & HORARIOS
    # =========================================================================
    def ListarTurnos(self, area: str = "") -> list[dict]:
        return self.repository.ListarTurnos(area)

    def CrearTurno(self, datos: dict) -> dict:
        return self.repository.CrearTurno(datos)

    def ActualizarTurno(self, id_turno: int, datos: dict) -> dict:
        t = self.repository.ObtenerTurnoPorId(id_turno)
        if not t:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado")
        return self.repository.ActualizarTurno(id_turno, datos)

    def EliminarTurno(self, id_turno: int) -> bool:
        t = self.repository.ObtenerTurnoPorId(id_turno)
        if not t:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Turno no encontrado")
        return self.repository.EliminarTurno(id_turno)

    # =========================================================================
    # 3. CRONOGRAMA DE TURNOS SEMANAL
    # =========================================================================
    def ObtenerCronograma(self, fecha_inicio: date, fecha_fin: date, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarCronograma(fecha_inicio, fecha_fin, area, id_sucursal)

    def _validar_personal_apto_turno_fabrica(self, id_usuario: int) -> None:
        from sqlalchemy import text
        from app.Constants.Roles import ROL_CHOFER
        row = self.db.execute(
            text("""
                SELECT u."IdRol", COALESCE(r."NombreRol", ''), COALESCE(d."Cargo", '')
                FROM public."Usuario" u
                LEFT JOIN public."Rol" r ON r."IdRol" = u."IdRol"
                LEFT JOIN public."DatosLaboralesEmpleado" d ON d."IdUsuario" = u."IdUsuario"
                WHERE u."IdUsuario" = :uid
                LIMIT 1
            """),
            {"uid": id_usuario},
        ).fetchone()
        if not row:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Empleado no encontrado."
            )
        id_rol, nombre_rol, cargo = row[0], str(row[1] or "").lower(), str(row[2] or "").lower()
        if id_rol == ROL_CHOFER or any(k in f"{nombre_rol} {cargo}" for k in ("chofer", "conductor", "repartidor")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No se pueden asignar turnos de fábrica a conductores o repartidores."
            )

    def AsignarTurno(self, id_usuario: int, id_turno: int, fecha: date, area: str = "", observacion: str = "") -> dict:
        self._validar_personal_apto_turno_fabrica(id_usuario)
        return self.repository.AsignarTurno(id_usuario, id_turno, fecha, area, observacion)

    def AsignarTurnosBatch(self, lista_asignaciones: list[dict]) -> dict:
        total = 0
        validados = set()
        for item in lista_asignaciones:
            uid = int(item["IdUsuario"])
            if uid not in validados:
                self._validar_personal_apto_turno_fabrica(uid)
                validados.add(uid)
            self.repository.AsignarTurno(
                id_usuario=item["IdUsuario"],
                id_turno=item["IdTurno"],
                fecha=item["Fecha"],
                area=item.get("Area", ""),
                observacion=item.get("Observacion", "")
            )
            total += 1
        return {"mensaje": f"Se programaron {total} asignaciones de turno correctamente"}

    def DesasignarTurno(self, id_usuario: int, fecha: date) -> bool:
        return self.repository.DesasignarTurno(id_usuario, fecha)

    # =========================================================================
    # 4. ASISTENCIA & BIOMÉTRICO (NG-ECO / ZKTECO)
    # =========================================================================
    def ListarAsistencias(self, fecha_inicio: date | None = None, fecha_fin: date | None = None,
                          id_usuario: int | None = None, area: str = "", id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarAsistencias(fecha_inicio, fecha_fin, id_usuario, area, id_sucursal)

    def ActualizarAsistencia(self, id_asistencia: int, datos: dict) -> dict:
        asist = self.repository.ObtenerAsistenciaPorId(id_asistencia)
        if not asist:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Registro de asistencia no encontrado")
        return self.repository.ActualizarAsistencia(id_asistencia, datos)

    def RegistrarMarcaManual(self, id_usuario: int, fecha_hora: datetime, tipo_marca: str, origen: str = "Manual", id_disp: str = "WEB-ADMIN") -> dict:
        # 1. Guardar en MarcaBiometrica
        marca = self.repository.RegistrarMarcaBiometrica(id_usuario, fecha_hora, tipo_marca, origen, id_disp)

        # 2. Procesar e impactar en AsistenciaDiaria
        self._ProcesarMarcaEnAsistencia(id_usuario, fecha_hora, tipo_marca)
        return marca

    def ImportarMarcacionesBiometrico(self, items: list[dict]) -> dict:
        """
        Procesa un lote de marcaciones importadas desde el biométrico NGTeco/ZKTeco.
        Mapea el código de usuario (CI o ID) al usuario del sistema y computa asistencia.
        """
        tolerancia_minutos = int(self.repository.ObtenerValorConfiguracion("ToleranciaAtrasoMinutos", Decimal("10")))

        # Mapeo en memoria de CI y IdUsuario
        empleados = self.repository.ListarEmpleados()
        mapa_ci = {str(e["Ci"]).strip(): e["IdUsuario"] for e in empleados}
        mapa_id = {str(e["IdUsuario"]): e["IdUsuario"] for e in empleados}

        marcas_validas: list[dict] = []
        total_ignoradas = 0

        for item in items:
            cod_usr = str(item.get("CodigoUsuario") or item.get("Identificador") or "").strip()
            id_usuario = mapa_ci.get(cod_usr) or mapa_id.get(cod_usr)
            if not id_usuario:
                total_ignoradas += 1
                continue

            fh_str = str(item.get("FechaHora", "")).strip()
            try:
                # Soportar múltiples formatos de fecha/hora de biométricos
                fh = None
                for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%Y/%m/%d %H:%M:%S"):
                    try:
                        fh = datetime.strptime(fh_str, fmt)
                        break
                    except ValueError:
                        pass
                if not fh:
                    total_ignoradas += 1
                    continue
            except Exception:
                total_ignoradas += 1
                continue

            # Determinar tipo de marca (Entrada o Salida)
            estado_raw = str(item.get("Estado") or item.get("Tipo") or "").lower()
            if "out" in estado_raw or "salida" in estado_raw:
                tipo_marca = "Salida"
            elif "in" in estado_raw or "entrada" in estado_raw:
                tipo_marca = "Entrada"
            else:
                # Auto-detección por hora (antes de las 13:00 entrada, después salida)
                tipo_marca = "Entrada" if fh.hour < 13 else "Salida"

            dispositivo = item.get("Dispositivo") or item.get("IdDispositivo") or "NG-ECO-01"
            marcas_validas.append({
                "id_usuario": id_usuario,
                "fecha_hora": fh,
                "tipo_marca": tipo_marca,
                "dispositivo": dispositivo,
            })

        # Ruta rápida en lote (1 sola transacción en BD)
        if hasattr(self.repository, "ImportarMarcacionesLote"):
            total_procesadas, asistencias_count = self.repository.ImportarMarcacionesLote(
                marcas_validas, tolerancia_minutos=tolerancia_minutos
            )
        else:
            total_procesadas = 0
            asistencias_afectadas: set[tuple[int, object]] = set()
            for m in marcas_validas:
                self.repository.RegistrarMarcaBiometrica(
                    m["id_usuario"], m["fecha_hora"], m["tipo_marca"], "Biometrico", m["dispositivo"]
                )
                self._ProcesarMarcaEnAsistencia(
                    m["id_usuario"], m["fecha_hora"], m["tipo_marca"], tolerancia_minutos
                )
                asistencias_afectadas.add((m["id_usuario"], m["fecha_hora"].date()))
                total_procesadas += 1
            asistencias_count = len(asistencias_afectadas)

        return {
            "mensaje": f"Se procesaron con éxito {total_procesadas} marcaciones del biométrico",
            "total_procesadas": total_procesadas,
            "total_ignoradas": total_ignoradas,
            "registros_guardados": total_procesadas,
            "asistencias_procesadas": asistencias_count,
        }

    def _ProcesarMarcaEnAsistencia(self, id_usuario: int, fecha_hora: datetime, tipo_marca: str, tolerancia: int = 10):
        fecha_d = fecha_hora.date()
        hora_t = fecha_hora.time()
        hora_str = hora_t.strftime("%H:%M:%S")

        # Buscar si ya existe AsistenciaDiaria para este usuario y fecha
        asists = self.repository.ListarAsistencias(fecha_d, fecha_d, id_usuario)
        asist = asists[0] if asists else None

        # Si no existe, crear registro base (asociar con turno 1 por defecto si no tenía asignado)
        if not asist:
            asist_res = self.repository.AsignarTurno(id_usuario, 1, fecha_d)
            asists = self.repository.ListarAsistencias(fecha_d, fecha_d, id_usuario)
            asist = asists[0] if asists else None

        if not asist:
            return

        id_asistencia = asist["IdAsistenciaDiaria"]
        hora_entrada_actual = asist.get("HoraEntrada")
        hora_salida_actual = asist.get("HoraSalida")

        updates = {"EsFalta": False}

        if tipo_marca == "Entrada":
            # Si no tiene entrada, o la nueva es más temprana
            if not hora_entrada_actual or hora_str < hora_entrada_actual:
                updates["HoraEntrada"] = hora_str

                # Calcular minutos de atraso vs TurnoHoraInicio
                t_ini_str = asist.get("TurnoHoraInicio") or "06:00"
                h_ini = datetime.strptime(t_ini_str, "%H:%M").time()
                t_ini_dt = datetime.combine(fecha_d, h_ini)
                t_ent_dt = datetime.combine(fecha_d, hora_t)

                if t_ent_dt > t_ini_dt:
                    diff_min = int((t_ent_dt - t_ini_dt).total_seconds() / 60)
                    updates["MinutosAtraso"] = max(0, diff_min - tolerancia) if diff_min > tolerancia else 0
                else:
                    updates["MinutosAtraso"] = 0
        else:
            # Salida: si no tiene salida, o la nueva es más tardía
            if not hora_salida_actual or hora_str > hora_salida_actual:
                updates["HoraSalida"] = hora_str

                # Calcular horas extras vs TurnoHoraFin
                t_fin_str = asist.get("TurnoHoraFin") or "15:00"
                h_fin = datetime.strptime(t_fin_str, "%H:%M").time()
                t_fin_dt = datetime.combine(fecha_d, h_fin)
                t_sal_dt = datetime.combine(fecha_d, hora_t)

                if t_sal_dt > t_fin_dt:
                    diff_sec = (t_sal_dt - t_fin_dt).total_seconds()
                    hrs_extra = Decimal(str(round(diff_sec / 3600.0, 2)))
                    updates["HorasExtraTrabajadas"] = hrs_extra
                else:
                    updates["HorasExtraTrabajadas"] = Decimal("0.00")

        self.repository.ActualizarAsistencia(id_asistencia, updates)

    # =========================================================================
    # 5. CONFIGURACIÓN LABORAL
    # =========================================================================
    def ListarConfiguracion(self) -> list[dict]:
        return self.repository.ListarConfiguracionLaboral()

    def ActualizarConfiguracion(self, id_config: int, valor: Decimal, descripcion: str | None = None) -> dict:
        return self.repository.ActualizarParametroLaboral(id_config, valor, descripcion)

    def ActualizarConfiguracionLote(self, parametros: list[dict]) -> list[dict]:
        mapa = {str(p.get("Parametro")): p for p in parametros if p.get("Parametro")}
        # Si se envían los 4 componentes de AFP, recalcular automáticamente PorcentajeAporteAFPGestora
        claves_afp = [
            "PorcentajeAporteAFPVejez",
            "PorcentajeRiesgoComun",
            "PorcentajeComisionAFP",
            "PorcentajeAporteSolidario",
        ]
        if all(k in mapa for k in claves_afp):
            suma_afp = sum((Decimal(str(mapa[k].get("Valor", 0))) for k in claves_afp), Decimal("0")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            mapa["PorcentajeAporteAFPGestora"] = {
                "Parametro": "PorcentajeAporteAFPGestora",
                "Valor": suma_afp,
                "Descripcion": f"Total aporte laboral Gestora Pública ({suma_afp}%; Externos 0%)",
            }
        return self.repository.UpsertParametrosLaboralesBatch(list(mapa.values()))

    # =========================================================================
    # 6. PLANILLAS DE SUELDOS & BOLETAS DE PAGO
    # =========================================================================
    def ListarPeriodos(self) -> list[dict]:
        return self.repository.ListarPeriodosNomina()

    def CrearPeriodo(self, mes: int, anio: int, fecha_inicio: date, fecha_fin: date) -> dict:
        return self.repository.CrearPeriodoNomina(mes, anio, fecha_inicio, fecha_fin)

    def ObtenerPlanillaPeriodo(self, id_periodo: int, tipo_planilla: str | None = None, id_sucursal: int | None = None) -> dict | None:
        planilla = self.repository.ObtenerPlanillaPorPeriodo(id_periodo, tipo_planilla, id_sucursal)
        if not planilla:
            return None
        detalles = self.repository.ListarDetallesPlanilla(planilla["IdPlanilla"])
        return {
            "Planilla": planilla,
            "Detalles": detalles,
            **planilla
        }

    def GenerarPlanilla(self, id_periodo: int, id_usuario_genera: int, tipo_planilla: str = "INTERNA", id_sucursal: int | None = None) -> dict:
        periodo = self.repository.ObtenerPeriodoPorId(id_periodo)
        if not periodo:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Periodo de nómina no encontrado")

        f_ini = periodo["FechaInicio"]
        f_fin = periodo["FechaFin"]
        tipo = tipo_planilla.upper()

        # Parámetros laborales vigentes (Planilla Excel SHEMA ASOCIADOS S.R.L.)
        dias_mes = self.repository.ObtenerValorConfiguracion("DiasMesComercial", Decimal("30"))
        if dias_mes <= 0:
            dias_mes = Decimal("30")
        horas_dia = self.repository.ObtenerValorConfiguracion("HorasJornadaDiaria", Decimal("8"))
        if horas_dia <= 0:
            horas_dia = Decimal("8")
        horas_mes = dias_mes * horas_dia  # 240 por defecto
        recargo_he = self.repository.ObtenerValorConfiguracion("RecargoHoraExtraPorcentaje", Decimal("0"))
        factor_he = Decimal("1.0") + (recargo_he / Decimal("100"))
        porcentaje_afp = self.repository.ObtenerValorConfiguracion("PorcentajeAporteAFPGestora", Decimal("12.71"))
        afp_sobre_he = self.repository.ObtenerValorConfiguracion("AfpAplicaSobreHorasExtras", Decimal("0")) > Decimal("0")

        # 1. Obtener o crear cabecera Planilla
        planilla = self.repository.ObtenerPlanillaPorPeriodo(id_periodo, tipo, id_sucursal)
        if not planilla:
            res_pl = self.repository.CrearPlanillaCabecera(id_periodo, id_usuario_genera, tipo, id_sucursal)
            id_planilla = res_pl["IdPlanilla"]
        else:
            id_planilla = planilla["IdPlanilla"]
            if planilla["Aprobada"]:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="La planilla de este periodo ya está aprobada y cerrada")

        # 2. Limpiar detalles previos para recalcular
        self.repository.EliminarDetallesPlanilla(id_planilla)

        # 3. Filtrar empleados según el tipo de planilla y pre-cargar datos en batch
        detalles_a_crear = []
        if tipo == "OFICIAL":
            # Planilla Oficial para Ministerio de Trabajo y Gestora: solo personal Asegurado
            empleados = self.repository.ListarEmpleados(activo=True, es_asegurado=True, id_sucursal=id_sucursal)
            for emp in empleados:
                id_u = emp["IdUsuario"]
                sueldo_basico = Decimal(str(emp.get("SueldoBasico", 2500.00)))
                total_ganado = sueldo_basico.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                aporte_afp = (total_ganado * (porcentaje_afp / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                total_descuento = aporte_afp
                liquido_pagable = (total_ganado - total_descuento).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                valor_hora = (sueldo_basico / Decimal("240")).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

                nro_cuenta_of = emp.get("CuentaBancaria") or ""
                banco_of = emp.get("Banco") or "Banco Unión"
                metodo_pago_of = "BANCO" if nro_cuenta_of and nro_cuenta_of.lower() != "sin registrar" else "EFECTIVO"

                detalles_a_crear.append({
                    "IdPlanilla": id_planilla,
                    "IdUsuario": id_u,
                    "SueldoBasico": sueldo_basico,
                    "MontoHorasExtra": Decimal("0.00"),
                    "MontoComisiones": Decimal("0.00"),
                    "TotalBonos": Decimal("0.00"),
                    "DescuentoAtrasos": Decimal("0.00"),
                    "DescuentoFaltas": Decimal("0.00"),
                    "DescuentoNoVenta": Decimal("0.00"),
                    "HorasTrabajadasAJ": Decimal("0.00"),
                    "ValorHora": valor_hora,
                    "AporteAFP": aporte_afp,
                    "OtrasDeducciones": Decimal("0.00"),
                    "TotalGanado": total_ganado,
                    "TotalDescuento": total_descuento,
                    "LiquidoPagable": liquido_pagable,
                    "DiasTrabajados": 30,
                    "HorasExtrasTotal": Decimal("0.00"),
                    "DiasFalta": 0,
                    "HorasAtraso": Decimal("0.00"),
                    "Anticipos": Decimal("0.00"),
                    "FaltantesVentas": Decimal("0.00"),
                    "AporteNacionalSolidario": Decimal("0.00"),
                    "RCIVA": Decimal("0.00"),
                    "MetodoPago": metodo_pago_of,
                    "Banco": banco_of,
                    "NroCuenta": nro_cuenta_of,
                    "EsAsegurado": True,
                    "DetalleHorasJson": None,
                    "Observacion": "Planilla Oficial Ministerial Gestora 12.71%"
                })
            self.repository.CrearDetallesPlanillaBatch(detalles_a_crear)
        else:
            # Planilla Interna de Planta / Asegurados / Externos: computable completo
            empleados = self.repository.ListarEmpleados(activo=True, id_sucursal=id_sucursal)

            tipo_upper = tipo.upper() if tipo else "INTERNA"
            if tipo_upper in ["ASEGURADO", "ASEGURADOS"]:
                empleados = [e for e in empleados if e.get("EsAsegurado", True)]
            elif tipo_upper in ["EXTERNO", "EXTERNOS"]:
                empleados = [e for e in empleados if not e.get("EsAsegurado", True)]
            
            # Pre-carga en batch antes del bucle de empleados para eliminar N+1
            asistencias_todas = self.repository.ListarAsistencias(f_ini, f_fin)
            asistencias_por_usuario = {}
            for a in asistencias_todas:
                uid = a.get("IdUsuario")
                if uid:
                    asistencias_por_usuario.setdefault(uid, []).append(a)

            cuotas_todas = self.repository.ObtenerTodasCuotasNoVentaPendientes()
            cuotas_por_usuario = {}
            for c in cuotas_todas:
                uid = c.get("id_usuario")
                if uid:
                    cuotas_por_usuario.setdefault(uid, []).append(c)

            cobros_por_repartidor = self.repository.ObtenerTotalCobrosRepartidoresPeriodoBatch(f_ini, f_fin)
            anticipos_todos = self.repository.ObtenerTotalAnticiposPeriodoBatch(f_ini, f_fin)

            cuotas_aplicadas_ids = []

            for emp in empleados:
                id_u = emp["IdUsuario"]
                sueldo_basico = Decimal(str(emp.get("SueldoBasico", 2500.00)))
                es_asegurado = bool(emp.get("EsAsegurado", True))

                asistencias_emp = asistencias_por_usuario.get(id_u, [])
                total_hrs_extra = sum([Decimal(str(a.get("HorasExtraTrabajadas") or 0)) for a in asistencias_emp], Decimal("0.00"))
                total_min_atraso = sum([int(a.get("MinutosAtraso") or 0) for a in asistencias_emp])
                dias_falta = sum([1 for a in asistencias_emp if a.get("EsFalta") and not a.get("FaltaJustificada")])

                # Fórmulas exactas de cálculo (PLANILLA OCTUBRE 2026 - SHEMA ASOCIADOS S.R.L.):
                # Valor Día = Haber Básico / DiasMesComercial (30)
                # Valor Hora = (Haber Básico / 30) / 8 = Haber Básico / 240
                valor_hora_normal = (sueldo_basico / horas_mes).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
                valor_hora_extra = valor_hora_normal * factor_he

                monto_horas_extra = (total_hrs_extra * valor_hora_extra).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                horas_atraso = (Decimal(str(total_min_atraso)) / Decimal("60")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                descuento_atrasos = (horas_atraso * valor_hora_normal).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                # Descuento de faltas: (Haber Básico / 30) * Días de falta
                valor_dia = (sueldo_basico / dias_mes).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                descuento_faltas = (Decimal(str(dias_falta)) * valor_dia).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                # Deducciones pendientes de No Venta imputadas
                cuotas_no_venta = cuotas_por_usuario.get(id_u, [])
                descuento_no_venta = sum([Decimal(str(c["cuota_descuento"])) for c in cuotas_no_venta], Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                if cuotas_no_venta:
                    cuotas_aplicadas_ids.extend([c["id"] for c in cuotas_no_venta])

                # Comisiones de ventas / reparto
                pct_comision = Decimal(str(emp.get("PorcentajeComisionDefault") or 0.0))
                if pct_comision <= Decimal("0.0") and (emp.get("IdRol") == 4 or "repart" in (emp.get("NombreCargo") or "").lower()):
                    pct_comision = Decimal("2.0")

                monto_comisiones = Decimal("0.00")
                if pct_comision > Decimal("0.0"):
                    total_cobrado_ruta = cobros_por_repartidor.get(id_u, Decimal("0.00"))
                    monto_comisiones = (total_cobrado_ruta * (pct_comision / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                total_bonos = Decimal("0.00")
                nom_emp = f"{emp.get('PrimerNombre', '')} {emp.get('ApellidoPaterno', '')}".strip().lower()
                total_anticipos = Decimal("0.00")
                for ant in anticipos_todos:
                    ant_uid = ant.get("IdUsuario")
                    solicitante = (ant.get("Solicitante") or "").lower()
                    desc = (ant.get("Descripcion") or "").lower()
                    if ant_uid == id_u or (nom_emp and (nom_emp in solicitante or nom_emp in desc)):
                        total_anticipos += Decimal(str(ant.get("Monto") or 0))

                anticipos = total_anticipos.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                otras_deducciones = Decimal("0.00")

                total_ganado = (sueldo_basico + monto_horas_extra + monto_comisiones + total_bonos).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                
                # REGLA FUNDAMENTAL (PLANILLA OCTUBRE 2026):
                # - Personal Interno/Asegurado: AFP 12.71% (10% Vejez + 1.71% Riesgo Común + 0.5% Comisión + 0.5% Solidario)
                #   sobre Haber Básico (o Total Ganado si AfpAplicaSobreHorasExtras = 1)
                # - Personal Externo: NO tiene retención de AFP (0%)
                if es_asegurado:
                    base_afp = total_ganado if afp_sobre_he else sueldo_basico
                    aporte_afp = (base_afp * (porcentaje_afp / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                else:
                    aporte_afp = Decimal("0.00")

                total_descuento = (descuento_atrasos + descuento_faltas + aporte_afp + anticipos + otras_deducciones + descuento_no_venta).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                liquido_pagable = (total_ganado - total_descuento).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                banco = emp.get("Banco") or "Banco Unión"
                nro_cuenta = emp.get("CuentaBancaria") or ""
                metodo_pago = "BANCO" if nro_cuenta and nro_cuenta.lower() != "sin registrar" else "EFECTIVO"

                detalles_a_crear.append({
                    "IdPlanilla": id_planilla,
                    "IdUsuario": id_u,
                    "SueldoBasico": sueldo_basico,
                    "MontoHorasExtra": monto_horas_extra,
                    "MontoComisiones": monto_comisiones,
                    "TotalBonos": total_bonos,
                    "DescuentoAtrasos": descuento_atrasos,
                    "DescuentoFaltas": descuento_faltas,
                    "DescuentoNoVenta": descuento_no_venta,
                    "HorasTrabajadasAJ": Decimal("0.00"),
                    "ValorHora": valor_hora_normal,
                    "AporteAFP": aporte_afp,
                    "OtrasDeducciones": otras_deducciones,
                    "TotalGanado": total_ganado,
                    "TotalDescuento": total_descuento,
                    "LiquidoPagable": liquido_pagable,
                    "DiasTrabajados": max(0, 30 - dias_falta),
                    "HorasExtrasTotal": total_hrs_extra,
                    "DiasFalta": dias_falta,
                    "HorasAtraso": horas_atraso,
                    "Anticipos": anticipos,
                    "FaltantesVentas": Decimal("0.00"),
                    "AporteNacionalSolidario": Decimal("0.00"),
                    "RCIVA": Decimal("0.00"),
                    "MetodoPago": metodo_pago,
                    "Banco": banco,
                    "NroCuenta": nro_cuenta,
                    "EsAsegurado": es_asegurado,
                    "DetalleHorasJson": None,
                    "Observacion": f"{'Asegurado' if es_asegurado else 'Externo'}: {total_hrs_extra}h extras, {total_min_atraso}m atraso, {dias_falta} faltas"
                })

            if cuotas_aplicadas_ids:
                self.repository.MarcarCuotasNoVentaAplicadas(cuotas_aplicadas_ids, id_planilla)
            self.repository.CrearDetallesPlanillaBatch(detalles_a_crear)

        # 4. Recalcular totales de cabecera
        self.repository.RecalcularTotalesPlanilla(id_planilla)
        return self.ObtenerPlanillaPeriodo(id_periodo, tipo, id_sucursal)

    def EditarDetallePlanilla(self, id_detalle: int, datos: dict) -> dict:
        det = self.repository.ObtenerDetallePlanillaPorId(id_detalle)
        if not det:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Línea de detalle no encontrada")
        if det.get("Aprobada"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No se puede modificar una planilla aprobada")

        dias_mes = self.repository.ObtenerValorConfiguracion("DiasMesComercial", Decimal("30"))
        if dias_mes <= 0:
            dias_mes = Decimal("30")
        horas_dia = self.repository.ObtenerValorConfiguracion("HorasJornadaDiaria", Decimal("8"))
        if horas_dia <= 0:
            horas_dia = Decimal("8")
        horas_mes = dias_mes * horas_dia
        afp_sobre_he = self.repository.ObtenerValorConfiguracion("AfpAplicaSobreHorasExtras", Decimal("0")) > Decimal("0")

        sueldo_basico = Decimal(str(datos.get("SueldoBasico", datos.get("HaberBasico", det["SueldoBasico"]))))
        valor_hora = (sueldo_basico / horas_mes).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
        monto_he = Decimal(str(datos.get("MontoHorasExtra", datos.get("HorasExtrasMonto", det["MontoHorasExtra"]))))
        monto_com = Decimal(str(datos.get("MontoComisiones", det["MontoComisiones"])))
        
        if "BonoAntiguedad" in datos or "OtrosBonos" in datos:
            bonos = Decimal(str(datos.get("BonoAntiguedad", 0))) + Decimal(str(datos.get("OtrosBonos", 0)))
        else:
            bonos = Decimal(str(datos.get("TotalBonos", det["TotalBonos"])))

        desc_atrasos = Decimal(str(datos.get("DescuentoAtrasos", det["DescuentoAtrasos"])))
        desc_faltas = Decimal(str(datos.get("DescuentoFaltas", det["DescuentoFaltas"])))
        
        es_aseg = bool(datos.get("EsAsegurado", det.get("EsAsegurado", True)))
        dias_trab = Decimal(str(datos.get("DiasTrabajados", det.get("DiasTrabajados", dias_mes)) or dias_mes))
        haber_computable = (
            (sueldo_basico / dias_mes * dias_trab).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if "DiasTrabajados" in datos and dias_trab != dias_mes
            else sueldo_basico
        )

        total_ganado = (haber_computable + monto_he + monto_com + bonos).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if "TotalGanado" in datos and datos["TotalGanado"] is not None:
            total_ganado = Decimal(str(datos["TotalGanado"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        afp_val = datos.get("AporteAFP", datos.get("DescuentoAFP"))
        if afp_val is not None:
            afp = Decimal(str(afp_val))
        elif es_aseg:
            porcentaje_afp = self.repository.ObtenerValorConfiguracion("PorcentajeAporteAFPGestora", Decimal("12.71"))
            base_afp = total_ganado if afp_sobre_he else haber_computable
            afp = (base_afp * (porcentaje_afp / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        else:
            afp = Decimal("0.00")

        anticipos = Decimal(str(datos.get("Anticipos", det.get("Anticipos", 0.00))))
        faltantes = Decimal(str(datos.get("FaltantesVentas", det.get("FaltantesVentas", 0.00))))
        otras_ded = Decimal(str(datos.get("OtrasDeducciones", datos.get("OtrosDescuentos", det.get("OtrasDeducciones", 0.00)))))
        desc_no_venta = Decimal(str(datos.get("DescuentoNoVenta", det.get("DescuentoNoVenta", 0.00))))
        rciva = Decimal(str(datos.get("RCIVA", det.get("RCIVA", 0.00))))
        aporte_solidario = Decimal(str(datos.get("AporteNacionalSolidario", det.get("AporteNacionalSolidario", 0.00))))

        total_descuento = (desc_atrasos + desc_faltas + afp + anticipos + faltantes + otras_ded + desc_no_venta + rciva + aporte_solidario).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if "TotalDescuento" in datos and datos["TotalDescuento"] is not None:
            total_descuento = Decimal(str(datos["TotalDescuento"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        elif "TotalDescuentos" in datos and datos["TotalDescuentos"] is not None:
            total_descuento = Decimal(str(datos["TotalDescuentos"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        liquido = (total_ganado - total_descuento).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if "LiquidoPagable" in datos and datos["LiquidoPagable"] is not None:
            liquido = Decimal(str(datos["LiquidoPagable"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        updates = {
            "SueldoBasico": sueldo_basico,
            "ValorHora": valor_hora,
            "MontoHorasExtra": monto_he,
            "MontoComisiones": monto_com,
            "TotalBonos": bonos,
            "DescuentoAtrasos": desc_atrasos,
            "DescuentoFaltas": desc_faltas,
            "DescuentoNoVenta": desc_no_venta,
            "AporteAFP": afp,
            "Anticipos": anticipos,
            "FaltantesVentas": faltantes,
            "OtrasDeducciones": otras_ded,
            "TotalGanado": total_ganado,
            "TotalDescuento": total_descuento,
            "LiquidoPagable": liquido,
            "EsAsegurado": es_aseg,
            "Observacion": datos.get("Observacion", datos.get("Observaciones", det.get("Observacion")))
        }

        for opc in [
            "DiasTrabajados", "HorasExtrasTotal", "DiasFalta", "HorasAtraso",
            "AporteNacionalSolidario", "RCIVA", "MetodoPago", "Banco", "NroCuenta", "DetalleHorasJson"
        ]:
            if opc in datos and datos[opc] is not None:
                updates[opc] = datos[opc]

        # Sincronizar sueldo básico y estado asegurado en ficha DatosLaboralesEmpleado
        try:
            self.repository.caller.LlamarFuncion(
                'UPDATE "DatosLaboralesEmpleado" SET "SueldoBasico" = :sb, "EsAsegurado" = :ea WHERE "IdUsuario" = :uid;',
                {"sb": sueldo_basico, "ea": es_aseg, "uid": det["IdUsuario"]}
            )
        except Exception:
            pass

        res = self.repository.ActualizarDetallePlanilla(id_detalle, updates)
        self.repository.RecalcularTotalesPlanilla(det["IdPlanilla"])
        return res

    def AprobarPlanilla(self, id_planilla: int, id_usuario_aprueba: int, observacion: str = "") -> dict:
        res = self.repository.AprobarPlanilla(id_planilla, id_usuario_aprueba, observacion)
        # Generar comprobante de egreso y asiento en flujo de caja + Contabilidad General (HU-11)
        try:
            self.repository.CrearAsientoEgresoPlanilla(id_planilla, id_usuario_aprueba)
            from app.Services.Contabilidad.ContabilidadGeneralService import ContabilidadGeneralService
            ContabilidadGeneralService(self.db).RegistrarAsientoPlanilla(id_planilla, id_usuario_aprueba)
            self.db.commit()
        except Exception as e:
            print(f"Advertencia al generar asiento contable de nómina: {e}")
        return res

    def GenerarBoletaPago(self, id_detalle: int) -> dict:
        det = self.repository.ObtenerDetallePlanillaPorId(id_detalle)
        if not det:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Detalle de planilla no encontrado")

        liquido = Decimal(str(det["LiquidoPagable"]))
        literal = numero_a_palabras_bob(liquido)
        es_aseg = bool(det.get("EsAsegurado", True))

        # Haberes
        haberes = [
            {"Concepto": "Haber Básico", "Monto": det["SueldoBasico"]},
        ]
        if Decimal(str(det.get("MontoHorasExtra") or 0)) > 0:
            hrs_he = det.get("HorasExtrasTotal") or Decimal("0.00")
            haberes.append({"Concepto": f"Horas Extraordinarias ({hrs_he} hrs)", "Monto": det["MontoHorasExtra"]})
        if Decimal(str(det.get("MontoComisiones") or 0)) > 0:
            haberes.append({"Concepto": "Comisiones de Reparto / Ventas", "Monto": det["MontoComisiones"]})
        if Decimal(str(det.get("TotalBonos") or 0)) > 0:
            haberes.append({"Concepto": "Bono de Antigüedad / Otros Bonos", "Monto": det["TotalBonos"]})

        # Descuentos (desglose real según PLANILLA OCTUBRE 2026: 10% + 1.71% + 0.5% + 0.5% = 12.71%)
        descuentos = []
        if es_aseg:
            afp_monto = Decimal(str(det.get("AporteAFP") or 0))
            pct_vejez = self.repository.ObtenerValorConfiguracion("PorcentajeAporteAFPVejez", Decimal("10.00"))
            pct_riesgo = self.repository.ObtenerValorConfiguracion("PorcentajeRiesgoComun", Decimal("1.71"))
            pct_com = self.repository.ObtenerValorConfiguracion("PorcentajeComisionAFP", Decimal("0.50"))
            pct_sol = self.repository.ObtenerValorConfiguracion("PorcentajeAporteSolidario", Decimal("0.50"))
            pct_total = pct_vejez + pct_riesgo + pct_com + pct_sol
            if pct_total > 0 and afp_monto > 0:
                m_vejez = (afp_monto * (pct_vejez / pct_total)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                m_riesgo = (afp_monto * (pct_riesgo / pct_total)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                m_com = (afp_monto * (pct_com / pct_total)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                m_sol = (afp_monto - m_vejez - m_riesgo - m_com).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                descuentos.append({"Concepto": f"Aporte Vejez ({pct_vejez}%)", "Monto": m_vejez})
                descuentos.append({"Concepto": f"Riesgo Común ({pct_riesgo}%)", "Monto": m_riesgo})
                descuentos.append({"Concepto": f"Comisión AFP ({pct_com}%)", "Monto": m_com})
                descuentos.append({"Concepto": f"Aporte Solidario ({pct_sol}%)", "Monto": m_sol})
            else:
                descuentos.append({"Concepto": f"Aporte Laboral Gestora / AFP ({pct_total}%)", "Monto": afp_monto})
        else:
            descuentos.append({"Concepto": "Aporte Gestora / AFP (0% - Personal Externo)", "Monto": Decimal("0.00")})

        if Decimal(str(det.get("DescuentoFaltas") or 0)) > 0:
            dias_f = det.get("DiasFalta") or 0
            descuentos.append({"Concepto": f"Descuento por Faltas ({dias_f} días)", "Monto": det["DescuentoFaltas"]})
        if Decimal(str(det.get("DescuentoAtrasos") or 0)) > 0:
            hrs_atr = det.get("HorasAtraso") or Decimal("0.00")
            descuentos.append({"Concepto": f"Descuento Horas no trabajadas / Atrasos ({hrs_atr} hrs)", "Monto": det["DescuentoAtrasos"]})
        if Decimal(str(det.get("Anticipos") or 0)) > 0:
            descuentos.append({"Concepto": "Anticipos / Adelantos de Sueldo", "Monto": det["Anticipos"]})
        if Decimal(str(det.get("FaltantesVentas") or 0)) > 0:
            descuentos.append({"Concepto": "Faltantes en Cobranzas / Ventas", "Monto": det["FaltantesVentas"]})
        if Decimal(str(det.get("DescuentoNoVenta") or 0)) > 0:
            descuentos.append({"Concepto": "Deducción por No Venta / Incidentes", "Monto": det["DescuentoNoVenta"]})
        if Decimal(str(det.get("RCIVA") or 0)) > 0:
            descuentos.append({"Concepto": "Retención Impositiva RC-IVA", "Monto": det["RCIVA"]})
        if Decimal(str(det.get("OtrasDeducciones") or 0)) > 0 and Decimal(str(det.get("Anticipos") or 0)) == 0:
            descuentos.append({"Concepto": "Otras Deducciones del Mes", "Monto": det["OtrasDeducciones"]})

        return {
            "Empresa": {
                "RazonSocial": "SHEMA ASOCIADOS S.R.L.",
                "De": "OSVALDO TÉLLEZ UGARTE",
                "Nit": "335142029",
                "NroPatronal": "060-210-348",
                "Direccion": "Zona Lajastambo, Barrio Villa Tunari S/N",
                "Ciudad": "Sucre - Bolivia",
                "Telefono": "64-55355"
            },
            "Periodo": {
                "IdPeriodoNomina": det["IdPeriodoNomina"],
                "NombrePeriodo": det["NombrePeriodo"],
                "Mes": det["Mes"],
                "Anio": det["Anio"],
                "FechaInicio": det["FechaInicio"],
                "FechaFin": det["FechaFin"]
            },
            "Empleado": {
                "IdUsuario": det["IdUsuario"],
                "NombreEmpleado": det["NombreEmpleado"],
                "Ci": det["Ci"],
                "Cargo": det["Cargo"],
                "Area": det["Area"],
                "FechaIngreso": det.get("FechaIngreso"),
                "Banco": det.get("Banco") or "Banco Unión",
                "CuentaBancaria": det.get("NroCuenta") or det.get("CuentaBancaria") or "Efectivo",
                "DiasTrabajados": det.get("DiasTrabajados", 30),
                "EsAsegurado": es_aseg,
                "TipoPersonal": "ASEGURADO" if es_aseg else "EXTERNO"
            },
            "Haberes": haberes,
            "Descuentos": descuentos,
            "Totales": {
                "TotalGanado": det["TotalGanado"],
                "TotalDescuento": det["TotalDescuento"],
                "LiquidoPagable": det["LiquidoPagable"],
                "LiquidoPagableLiteral": literal
            },
            "Metadatos": {
                "IdDetallePlanilla": det["IdDetallePlanilla"],
                "IdPlanilla": det["IdPlanilla"],
                "Aprobada": det["Aprobada"],
                "FechaAprobacion": det["FechaAprobacion"],
                "Observacion": det["Observacion"]
            }
        }

    def GenerarBoletasPlanilla(self, id_planilla: int) -> list[dict]:
        detalles = self.repository.ListarDetallesPlanilla(id_planilla)
        boletas = []
        for d in detalles:
            b = self.GenerarBoletaPago(d["IdDetallePlanilla"])
            boletas.append(b)
        return boletas

    def ObtenerResumenBancario(self, id_planilla: int) -> dict:
        items = self.repository.ObtenerResumenBancario(id_planilla)
        totales_por_banco = {}
        total_asegurados = Decimal("0.00")
        total_externos = Decimal("0.00")
        total_general = Decimal("0.00")

        for item in items:
            banco = item.get("Banco") or "Banco Unión"
            liq = Decimal(str(item.get("LiquidoPagable") or 0))
            totales_por_banco[banco] = (totales_por_banco.get(banco, Decimal("0.00")) + liq).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            total_general += liq
            if item.get("EsAsegurado"):
                total_asegurados += liq
            else:
                total_externos += liq

        return {
            "IdPlanilla": id_planilla,
            "TotalAsegurados": total_asegurados,
            "TotalExternos": total_externos,
            "TotalGeneral": total_general,
            "TotalesPorBanco": totales_por_banco,
            "Detalles": items
        }

    def ActualizarHorasExtrasBatch(self, id_planilla: int, items: list[dict]) -> dict:
        dias_mes = self.repository.ObtenerValorConfiguracion("DiasMesComercial", Decimal("30"))
        horas_dia = self.repository.ObtenerValorConfiguracion("HorasJornadaDiaria", Decimal("8"))
        horas_mes = (dias_mes if dias_mes > 0 else Decimal("30")) * (horas_dia if horas_dia > 0 else Decimal("8"))
        recargo_he = self.repository.ObtenerValorConfiguracion("RecargoHoraExtraPorcentaje", Decimal("0"))
        factor_he = Decimal("1.0") + (recargo_he / Decimal("100"))
        porcentaje_afp = self.repository.ObtenerValorConfiguracion("PorcentajeAporteAFPGestora", Decimal("12.71"))
        afp_sobre_he = self.repository.ObtenerValorConfiguracion("AfpAplicaSobreHorasExtras", Decimal("0")) > Decimal("0")

        for it in items:
            uid = it.get("IdUsuario")
            hrs_extra = Decimal(str(it.get("HorasExtrasTotal") or 0))
            hrs_atraso = Decimal(str(it.get("HorasAtraso") or 0))
            detalle_dias = it.get("DetalleDias")

            sql = 'SELECT "IdDetallePlanilla", "SueldoBasico", "MontoComisiones", "TotalBonos", "DescuentoFaltas", "Anticipos", "FaltantesVentas", "DescuentoNoVenta", "OtrasDeducciones", "EsAsegurado" FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p AND "IdUsuario" = :id_u;'
            row = self.repository.caller.LlamarUnRegistro(sql, {"id_p": id_planilla, "id_u": uid})
            if row:
                id_det = row["IdDetallePlanilla"]
                sueldo = Decimal(str(row["SueldoBasico"]))
                es_aseg = bool(row.get("EsAsegurado", True))
                v_hora = (sueldo / horas_mes).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
                monto_he = (hrs_extra * v_hora * factor_he).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                monto_atraso = (hrs_atraso * v_hora).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                com = Decimal(str(row.get("MontoComisiones") or 0))
                bono = Decimal(str(row.get("TotalBonos") or 0))
                tot_gan = (sueldo + monto_he + com + bono).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                base_afp = tot_gan if afp_sobre_he else sueldo
                afp = (base_afp * (porcentaje_afp / Decimal("100"))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if es_aseg else Decimal("0.00")
                d_faltas = Decimal(str(row.get("DescuentoFaltas") or 0))
                anticipos = Decimal(str(row.get("Anticipos") or 0))
                faltantes = Decimal(str(row.get("FaltantesVentas") or 0))
                no_vta = Decimal(str(row.get("DescuentoNoVenta") or 0))
                otras = Decimal(str(row.get("OtrasDeducciones") or 0))

                tot_desc = (monto_atraso + d_faltas + afp + anticipos + faltantes + no_vta + otras).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                liq = (tot_gan - tot_desc).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                datos_upd = {
                    "HorasExtrasTotal": hrs_extra,
                    "MontoHorasExtra": monto_he,
                    "HorasAtraso": hrs_atraso,
                    "DescuentoAtrasos": monto_atraso,
                    "AporteAFP": afp,
                    "TotalGanado": tot_gan,
                    "TotalDescuento": tot_desc,
                    "LiquidoPagable": liq,
                    "DetalleHorasJson": detalle_dias
                }
                self.repository.ActualizarDetallePlanilla(id_det, datos_upd)

        self.repository.RecalcularTotalesPlanilla(id_planilla)
        return {"mensaje": "Horas extras actualizadas correctamente", "actualizados": len(items)}

    def ActualizarDescuentosBatch(self, id_planilla: int, items: list[dict]) -> dict:
        for it in items:
            uid = it.get("IdUsuario")
            dias_falta = int(it.get("DiasFalta") or 0)
            anticipos = Decimal(str(it.get("Anticipos") or 0))
            faltantes = Decimal(str(it.get("FaltantesVentas") or 0))
            otras = Decimal(str(it.get("OtrasDeducciones") or 0))

            sql = 'SELECT "IdDetallePlanilla", "SueldoBasico", "TotalGanado", "DescuentoAtrasos", "DescuentoNoVenta", "AporteAFP", "EsAsegurado" FROM "DetallePlanilla" WHERE "IdPlanilla" = :id_p AND "IdUsuario" = :id_u;'
            row = self.repository.caller.LlamarUnRegistro(sql, {"id_p": id_planilla, "id_u": uid})
            if row:
                id_det = row["IdDetallePlanilla"]
                sueldo = Decimal(str(row["SueldoBasico"]))
                v_dia = (sueldo / Decimal("30")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                monto_faltas = (Decimal(str(dias_falta)) * v_dia).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                tot_gan = Decimal(str(row["TotalGanado"]))
                desc_atraso = Decimal(str(row.get("DescuentoAtrasos") or 0))
                afp = Decimal(str(row.get("AporteAFP") or 0))
                no_vta = Decimal(str(row.get("DescuentoNoVenta") or 0))

                tot_desc = (desc_atraso + monto_faltas + afp + anticipos + faltantes + no_vta + otras).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                liq = (tot_gan - tot_desc).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

                datos_upd = {
                    "DiasFalta": dias_falta,
                    "DescuentoFaltas": monto_faltas,
                    "Anticipos": anticipos,
                    "FaltantesVentas": faltantes,
                    "OtrasDeducciones": otras,
                    "TotalDescuento": tot_desc,
                    "LiquidoPagable": liq
                }
                self.repository.ActualizarDetallePlanilla(id_det, datos_upd)

        self.repository.RecalcularTotalesPlanilla(id_planilla)
        return {"mensaje": "Descuentos actualizados correctamente", "actualizados": len(items)}

    # =========================================================================
    # 7. RESUMEN / KPIS
    # =========================================================================
    def ObtenerResumenKPIs(self, id_sucursal: int | None = None) -> dict:
        return self.repository.ObtenerKPIsResumenRRHH(id_sucursal)

    # =========================================================================
    # 8. FINIQUITOS LABORALES (MINISTERIO DE TRABAJO)
    # =========================================================================
    @staticmethod
    def calcular_antiguedad_calendario(f_inicio: date, f_fin: date):
        if f_fin < f_inicio:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La fecha de retiro debe ser posterior a la fecha de ingreso"
            )
        anios = f_fin.year - f_inicio.year
        meses = f_fin.month - f_inicio.month
        dias = f_fin.day - f_inicio.day

        if dias < 0:
            meses -= 1
            mes_ant = f_fin.month - 1 if f_fin.month > 1 else 12
            anio_ant = f_fin.year if f_fin.month > 1 else f_fin.year - 1
            dias_en_mes_ant = calendar.monthrange(anio_ant, mes_ant)[1]
            dias += dias_en_mes_ant

        if meses < 0:
            anios -= 1
            meses += 12

        return anios, meses, dias

    def CalcularYRegistrarFiniquito(self, dto) -> dict:
        emp = self.repository.ObtenerEmpleadoPorId(dto.IdUsuario)
        if not emp:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Empleado no encontrado")

        f_ingreso = emp.get("FechaIngreso")
        if not f_ingreso:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El empleado no tiene registrada su fecha de ingreso laboral"
            )
        f_retiro = dto.FechaRetiro

        # Regla legal: Elegibilidad continua >= 90 días (3 meses)
        dias_totales = (f_retiro - f_ingreso).days
        if dias_totales < 90:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El empleado no cumple la antigüedad mínima legal de 3 meses (90 días) para percibir indemnización"
            )

        anios, meses, dias = self.calcular_antiguedad_calendario(f_ingreso, f_retiro)

        # Sueldos últimos 3 meses
        if dto.Sueldo1 is not None and dto.Sueldo2 is not None and dto.Sueldo3 is not None:
            s1, s2, s3 = Decimal(str(dto.Sueldo1)), Decimal(str(dto.Sueldo2)), Decimal(str(dto.Sueldo3))
        else:
            sueldos = self.repository.ObtenerUltimos3Sueldos(dto.IdUsuario)
            s1 = sueldos[0] if len(sueldos) > 0 else Decimal(str(emp.get("SueldoBasico", 2500)))
            s2 = sueldos[1] if len(sueldos) > 1 else s1
            s3 = sueldos[2] if len(sueldos) > 2 else s2

        sueldo_promedio = ((s1 + s2 + s3) / Decimal("3")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        # Indemnización legal Art. 13 LGT: (Promedio * Años) + (Promedio / 12 * Meses) + (Promedio / 360 * Días)
        ind_anios = (sueldo_promedio * Decimal(str(anios))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ind_meses = ((sueldo_promedio / Decimal("12")) * Decimal(str(meses))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        ind_dias = ((sueldo_promedio / Decimal("360")) * Decimal(str(dias))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        monto_indemnizacion = ind_anios + ind_meses + ind_dias

        # Duodécimas de Aguinaldo (enero a mes/día de retiro en el año corriente)
        aguinaldo_duodecimas = Decimal("0.00")
        if dto.IncluirAguinaldoDuodecimas:
            meses_anio = f_retiro.month - 1
            dias_anio = f_retiro.day
            aguinaldo_duodecimas = (
                ((sueldo_promedio / Decimal("12")) * Decimal(str(meses_anio))) +
                ((sueldo_promedio / Decimal("360")) * Decimal(str(dias_anio)))
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        # Duodécimas de Vacaciones
        vacacion_duodecimas = Decimal("0.00")
        if dto.IncluirVacacionDuodecimas:
            dias_vac = Decimal("15.0")
            valor_dia = sueldo_promedio / Decimal("30")
            vacacion_duodecimas = (valor_dia * (Decimal(str(meses)) / Decimal("12")) * dias_vac).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        desahucios = Decimal("0.00")
        if (dto.MotivoRetiro or "").upper() == "DESPIDO INTEMPESTIVO":
            desahucios = (sueldo_promedio * Decimal("3")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        deducciones = Decimal(str(dto.Deducciones or "0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        monto_total = (monto_indemnizacion + aguinaldo_duodecimas + vacacion_duodecimas + desahucios - deducciones).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        literal = numero_a_palabras_bob(monto_total)

        datos_finiquito = {
            "IdUsuario": dto.IdUsuario,
            "FechaIngreso": f_ingreso,
            "FechaRetiro": f_retiro,
            "MotivoRetiro": dto.MotivoRetiro or "Retiro Voluntario",
            "Anios": anios,
            "Meses": meses,
            "Dias": dias,
            "Sueldo1": s1,
            "Sueldo2": s2,
            "Sueldo3": s3,
            "SueldoPromedio": sueldo_promedio,
            "MontoIndemnizacion": monto_indemnizacion,
            "AguinaldoDuodecimas": aguinaldo_duodecimas,
            "VacacionDuodecimas": vacacion_duodecimas,
            "Desahucios": desahucios,
            "Deducciones": deducciones,
            "MontoTotal": monto_total,
            "AprobadoPorGerencia": False
        }

        creado = self.repository.CrearFiniquito(datos_finiquito)
        creado["NombreCompleto"] = emp["NombreCompleto"]
        creado["Ci"] = emp["Ci"]
        creado["Cargo"] = emp["Cargo"]
        creado["MontoTotalLiteral"] = literal

        # Actualizar fecha de retiro en datos laborales
        self.repository.ActualizarEmpleado(dto.IdUsuario, {}, {"FechaRetiro": f_retiro, "Activo": False})
        return creado

    def ListarFiniquitos(self, id_usuario: int | None = None, id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarFiniquitos(id_usuario, id_sucursal)

    def ObtenerFiniquito(self, id_finiquito: int) -> dict:
        fin = self.repository.ObtenerFiniquitoPorId(id_finiquito)
        if not fin:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Liquidación de finiquito no encontrada")
        fin["MontoTotalLiteral"] = numero_a_palabras_bob(Decimal(str(fin["MontoTotal"])))
        return fin

    # =========================================================================
    # 9. DEDUCCIÓN COMPARTIDA POR NO VENTA Y FALTANTES
    # =========================================================================
    def RegistrarNoVenta(self, dto) -> dict:
        num_resp = len(dto.ResponsablesIds)
        if num_resp == 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe asignar al menos un empleado responsable")

        monto_total = Decimal(str(dto.MontoTotal)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        cuota_ind = (monto_total / Decimal(str(num_resp))).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        fecha_inc = dto.FechaIncidente or date.today()

        deuda_id = self.repository.CrearDeudaNoVenta(
            dto.Concepto, monto_total, num_resp, fecha_inc, dto.IdSucursal
        )

        detalles = []
        for id_u in dto.ResponsablesIds:
            emp = self.repository.ObtenerEmpleadoPorId(id_u)
            nom = emp["NombreCompleto"] if emp else f"Empleado #{id_u}"
            self.repository.CrearDetalleNoVentaEmpleado(deuda_id, id_u, cuota_ind)
            detalles.append({
                "IdUsuario": id_u,
                "NombreCompleto": nom,
                "CuotaDescuento": cuota_ind,
                "Aplicado": False
            })

        return {
            "Id": deuda_id,
            "Concepto": dto.Concepto,
            "MontoTotal": monto_total,
            "NumResponsables": num_resp,
            "CuotaIndividual": cuota_ind,
            "FechaIncidente": fecha_inc,
            "Estado": "PENDIENTE",
            "Detalles": detalles
        }

    def ListarDeudasNoVenta(self, id_sucursal: int | None = None) -> list[dict]:
        return self.repository.ListarDeudasNoVenta(id_sucursal)

    # =========================================================================
    # 10. IMPORTADOR DE ASISTENCIA EXCEL DE DON OSVALDO (COLUMNA AJ)
    # =========================================================================
    def ImportarAsistenciaExcelOsvaldo(self, file_bytes: bytes, mes: int, anio: int, id_sucursal: int | None = None) -> dict:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active

        # Ubicar columna AJ (columna 36 en base 1)
        col_aj_idx = 36
        # Escaneo de cabecera en fila 1 y 2 por si hay rótulo explícito
        for row in range(1, 4):
            for col in range(1, ws.max_column + 1):
                val = str(ws.cell(row=row, column=col).value or "").strip().upper()
                if "HORAS TRABAJADAS" in val or val == "AJ" or "TOTAL HORAS" in val:
                    col_aj_idx = col
                    break

        filas_procesadas = 0
        empleados_afectados = 0
        total_horas = Decimal("0.00")
        total_dias_falta = 0
        detalles = []

        empleados_map = {str(emp["Ci"]).strip(): emp for emp in self.repository.ListarEmpleados(activo=True, id_sucursal=id_sucursal)}
        # También mapeo por nombre
        nombres_map = {emp["PrimerNombre"].strip().upper(): emp for emp in self.repository.ListarEmpleados(activo=True, id_sucursal=id_sucursal)}

        for r in range(2, ws.max_row + 1):
            val_ident = ws.cell(row=r, column=1).value or ws.cell(row=r, column=2).value
            if not val_ident:
                continue

            str_ident = str(val_ident).strip()
            val_aj = ws.cell(row=r, column=col_aj_idx).value

            emp_match = empleados_map.get(str_ident) or nombres_map.get(str_ident.upper())
            if not emp_match:
                # Intentar buscar por coincidencia en NombreCompleto
                for emp in empleados_map.values():
                    if str_ident.upper() in emp["NombreCompleto"].upper():
                        emp_match = emp
                        break

            if emp_match and val_aj is not None:
                try:
                    num_aj = Decimal(str(val_aj))
                except Exception:
                    continue

                filas_procesadas += 1
                id_u = emp_match["IdUsuario"]
                fecha_ref = date(anio, mes, 1)

                if num_aj < 0:
                    # Número negativo representa días de falta injustificada
                    dias_f = abs(int(num_aj))
                    total_dias_falta += dias_f
                    for d in range(1, min(dias_f + 1, 29)):
                        self.repository.RegistrarAsistenciaDiaria({
                            "IdUsuario": id_u,
                            "IdTurno": 1,
                            "Fecha": date(anio, mes, d),
                            "HoraEntrada": None,
                            "HoraSalida": None,
                            "MinutosAtraso": 0,
                            "HorasExtraTrabajadas": Decimal("0.00"),
                            "EsFalta": True,
                            "FaltaJustificada": False,
                            "Observacion": f"Falta registrada vía importador de asistencia Don Osvaldo ({num_aj} días)",
                            "Area": emp_match.get("Area") or "Planta"
                        })
                    detalles.append({
                        "IdUsuario": id_u,
                        "NombreCompleto": emp_match["NombreCompleto"],
                        "Tipo": "FALTAS",
                        "Valor": dias_f
                    })
                else:
                    # Número positivo representa horas trabajadas a liquidar
                    total_horas += num_aj
                    self.repository.RegistrarAsistenciaDiaria({
                        "IdUsuario": id_u,
                        "IdTurno": 1,
                        "Fecha": fecha_ref,
                        "HoraEntrada": time(8, 0),
                        "HoraSalida": time(16, 0),
                        "MinutosAtraso": 0,
                        "HorasExtraTrabajadas": num_aj,
                        "EsFalta": False,
                        "FaltaJustificada": False,
                        "Observacion": f"Horas columna AJ Don Osvaldo: {num_aj} hrs",
                        "Area": emp_match.get("Area") or "Planta"
                    })
                    detalles.append({
                        "IdUsuario": id_u,
                        "NombreCompleto": emp_match["NombreCompleto"],
                        "Tipo": "HORAS_TRABAJADAS",
                        "Valor": float(num_aj)
                    })
                empleados_afectados += 1

        return {
            "TotalFilasProcesadas": filas_procesadas,
            "TotalEmpleadosAfectados": empleados_afectados,
            "TotalHorasComputadas": total_horas,
            "TotalDiasFaltados": total_dias_falta,
            "DetallePorEmpleado": detalles
        }

    # =========================================================================
    # 11. PAPELETA DE PAGO FORMAL (2 COPIAS POR HOJA)
    # =========================================================================
    def GenerarPapeletaPagoDoble(self, id_detalle: int) -> dict:
        boleta_base = self.GenerarBoletaPago(id_detalle)
        copia_trabajador = dict(boleta_base)
        copia_trabajador["Ejemplar"] = "COPIA DEL TRABAJADOR"
        copia_trabajador["PieFirma"] = "Recibí conforme el importe líquido indicado en la presente boleta."

        copia_empresa = dict(boleta_base)
        copia_empresa["Ejemplar"] = "COPIA DE LA EMPRESA (ARCHIVO RRHH)"
        copia_empresa["PieFirma"] = "Firma del Trabajador: ____________________________  CI: ________________"

        return {
            "Formato": "2_COPIAS_POR_HOJA",
            "CopiaTrabajador": copia_trabajador,
            "CopiaEmpresa": copia_empresa,
            "Metadatos": boleta_base["Metadatos"]
        }

    # =========================================================================
    # 12. FÓRMULAS EDITABLES DE PLANILLA
    # =========================================================================
    _TIPOS_PERSONAL_VALIDOS = {"INTERNO", "EXTERNO", "AMBOS"}
    _CATEGORIAS_FORMULA_VALIDAS = {"INGRESO", "DESCUENTO", "CALCULO", "LIQUIDO"}

    def ListarFormulasPlanilla(
        self,
        tipo_personal: str | None = None,
        solo_activas: bool | None = None,
    ) -> list[dict]:
        return self.repository.ListarFormulasPlanilla(tipo_personal, solo_activas)

    def CrearFormulaPlanilla(self, datos: dict, id_usuario: int) -> dict:
        codigo = str(datos.get("codigo") or "").strip().upper()
        nombre = str(datos.get("nombre") or "").strip()
        expresion = str(datos.get("expresion") or "").strip()
        if not codigo or not nombre or not expresion:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Los campos codigo, nombre y expresion son obligatorios.",
            )

        tipo_personal = str(datos.get("tipo_personal") or "AMBOS").strip().upper()
        if tipo_personal not in self._TIPOS_PERSONAL_VALIDOS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Tipo de personal inválido. Use INTERNO, EXTERNO o AMBOS.",
            )

        categoria = str(datos.get("categoria") or "CALCULO").strip().upper()
        if categoria not in self._CATEGORIAS_FORMULA_VALIDAS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Categoría de fórmula inválida. Use INGRESO, DESCUENTO, CALCULO o LIQUIDO.",
            )

        if self.repository.ObtenerFormulaPlanillaPorCodigo(codigo):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Ya existe una fórmula registrada con el código '{codigo}'.",
            )

        nombre_usuario = self.repository.ObtenerNombreUsuarioPorId(id_usuario)
        payload = {
            "codigo": codigo,
            "nombre": nombre,
            "tipo_personal": tipo_personal,
            "categoria": categoria,
            "expresion": expresion,
            "descripcion": datos.get("descripcion"),
            "activa": bool(datos.get("activa", True)),
            "orden": int(datos.get("orden") if datos.get("orden") is not None else 10),
            "editado_por_id": id_usuario,
            "editado_por_nombre": nombre_usuario,
        }
        creada = self.repository.CrearFormulaPlanilla(payload)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            rol="RRHH/Admin",
            modulo_tabla="formula_planilla",
            accion="CREAR_FORMULA_PLANILLA",
            id_registro=str(creada["id"]),
            detalle=f"Fórmula de planilla creada: {codigo} ({nombre})",
            datos_nuevos=payload,
        )
        self.db.commit()
        return creada

    def ActualizarFormulaPlanilla(self, id_formula: int, datos: dict, id_usuario: int) -> dict:
        actual = self.repository.ObtenerFormulaPlanillaPorId(id_formula)
        if not actual:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Fórmula de planilla no encontrada.",
            )

        cambios = dict(datos)
        if "codigo" in cambios and cambios["codigo"] is not None:
            nuevo_cod = str(cambios["codigo"]).strip().upper()
            if not nuevo_cod:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El código de la fórmula no puede estar vacío.")
            dup = self.repository.ObtenerFormulaPlanillaPorCodigo(nuevo_cod)
            if dup and dup["id"] != id_formula:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Ya existe otra fórmula con el código '{nuevo_cod}'.",
                )
            cambios["codigo"] = nuevo_cod

        if "nombre" in cambios and cambios["nombre"] is not None:
            cambios["nombre"] = str(cambios["nombre"]).strip()
            if not cambios["nombre"]:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El nombre de la fórmula no puede estar vacío.")

        if "expresion" in cambios and cambios["expresion"] is not None:
            cambios["expresion"] = str(cambios["expresion"]).strip()
            if not cambios["expresion"]:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="La expresión de la fórmula no puede estar vacía.")

        if "tipo_personal" in cambios and cambios["tipo_personal"] is not None:
            tp = str(cambios["tipo_personal"]).strip().upper()
            if tp not in self._TIPOS_PERSONAL_VALIDOS:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Tipo de personal inválido. Use INTERNO, EXTERNO o AMBOS.")
            cambios["tipo_personal"] = tp

        if "categoria" in cambios and cambios["categoria"] is not None:
            cat = str(cambios["categoria"]).strip().upper()
            if cat not in self._CATEGORIAS_FORMULA_VALIDAS:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Categoría inválida. Use INGRESO, DESCUENTO, CALCULO o LIQUIDO.")
            cambios["categoria"] = cat

        nombre_usuario = self.repository.ObtenerNombreUsuarioPorId(id_usuario)
        cambios["editado_por_id"] = id_usuario
        cambios["editado_por_nombre"] = nombre_usuario

        actualizada = self.repository.ActualizarFormulaPlanilla(id_formula, cambios)
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            rol="RRHH/Admin",
            modulo_tabla="formula_planilla",
            accion="ACTUALIZAR_FORMULA_PLANILLA",
            id_registro=str(id_formula),
            detalle=f"Fórmula de planilla actualizada: {actualizada['codigo']} ({actualizada['nombre']})",
            datos_anteriores=actual,
            datos_nuevos=actualizada,
        )
        self.db.commit()
        return actualizada

    def EliminarFormulaPlanilla(self, id_formula: int, id_usuario: int, solo_desactivar: bool = False) -> dict:
        actual = self.repository.ObtenerFormulaPlanillaPorId(id_formula)
        if not actual:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Fórmula de planilla no encontrada.",
            )

        nombre_usuario = self.repository.ObtenerNombreUsuarioPorId(id_usuario)
        self.repository.EliminarFormulaPlanilla(
            id_formula,
            solo_desactivar=solo_desactivar,
            editado_por_id=id_usuario,
            editado_por_nombre=nombre_usuario,
        )
        accion = "DESACTIVAR_FORMULA_PLANILLA" if solo_desactivar else "ELIMINAR_FORMULA_PLANILLA"
        AuditService.registrar_evento(
            self.db,
            id_usuario=id_usuario,
            usuario_nombre=nombre_usuario,
            rol="RRHH/Admin",
            modulo_tabla="formula_planilla",
            accion=accion,
            id_registro=str(id_formula),
            detalle=f"Fórmula de planilla {'desactivada' if solo_desactivar else 'eliminada'}: {actual['codigo']} ({actual['nombre']})",
            datos_anteriores=actual,
            datos_nuevos={"activa": False} if solo_desactivar else None,
        )
        self.db.commit()
        return {
            "mensaje": "Fórmula desactivada correctamente" if solo_desactivar else "Fórmula eliminada correctamente",
            "id": id_formula,
        }
