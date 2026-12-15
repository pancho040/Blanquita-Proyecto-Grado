import calendar
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.Repository.Contabilidad.ContabilidadGeneralRepository import ContabilidadGeneralRepository

try:
    from zoneinfo import ZoneInfo
    TZ_BOLIVIA = ZoneInfo("America/La_Paz")
except Exception:
    TZ_BOLIVIA = None


MESES_ES = {
    1: "Enero", 2: "Febrero", 3: "Marzo", 4: "Abril",
    5: "Mayo", 6: "Junio", 7: "Julio", 8: "Agosto",
    9: "Septiembre", 10: "Octubre", 11: "Noviembre", 12: "Diciembre",
}

NATURALEZA_POR_TIPO = {
    "ACTIVO": "DEUDORA",
    "COSTO": "DEUDORA",
    "GASTO": "DEUDORA",
    "PASIVO": "ACREEDORA",
    "PATRIMONIO": "ACREEDORA",
    "INGRESO": "ACREEDORA",
}

MODULO_ORIGEN_LABELS = {
    "MANUAL": "Asiento Manual",
    "APERTURA": "Balance de Apertura",
    "VENTA": "Nota de Venta",
    "CXC_ABONO": "Cobro de Cuenta por Cobrar",
    "CAJA_CHICA": "Rendición Caja Chica",
    "CXP_COMPRA": "Compra / CxP Proveedor",
    "CXP_PAGO": "Pago a Proveedor",
    "PLANILLA": "Liquidación de Planilla (HU-11)",
    "CAJA_MOVIMIENTO": "Movimiento de Caja / Banco",
    "ARQUEO_CAJA": "Diferencia de Arqueo",
    "CIERRE_GESTION": "Cierre de Gestión",
    "REVERSION": "Contraasiento de Reversión",
}


class ContabilidadValidationError(ValueError):
    """Error de validación contable (400)."""


class ContabilidadNotFoundError(LookupError):
    """Recurso contable inexistente (404)."""


def _q2(val: Any) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _fecha_hoy_bolivia() -> date:
    if TZ_BOLIVIA is not None:
        return datetime.now(TZ_BOLIVIA).date()
    return date.today()


def _to_date(val: Any) -> date:
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    return _fecha_hoy_bolivia()


class ContabilidadGeneralService:
    def __init__(self, db: Session):
        self.db = db
        self.repo = ContabilidadGeneralRepository(db)
        self._mapa_cuentas_cache: Optional[Dict[str, int]] = None

    def _mapa_cuentas(self) -> Dict[str, int]:
        if self._mapa_cuentas_cache is None:
            self._mapa_cuentas_cache = self.repo.ObtenerMapaConfiguracionCuentas()
        return self._mapa_cuentas_cache

    def _id_cuenta_por_clave(self, clave: str, fallback_codigo: Optional[str] = None) -> int:
        mapa = self._mapa_cuentas()
        if clave in mapa:
            return mapa[clave]
        if fallback_codigo:
            cta = self.repo.ObtenerCuentaPorCodigo(fallback_codigo)
            if cta:
                return int(cta["IdCuentaContable"])
        raise ContabilidadValidationError(
            f"No existe cuenta contable configurada para el evento '{clave}'."
        )

    # =========================================================
    # GESTIONES FISCALES Y PERIODOS CONTABLES
    # =========================================================
    def ListarGestiones(self) -> List[Dict[str, Any]]:
        return self.repo.ListarGestiones()

    def _calcular_rango_gestion(self, payload: Any) -> Tuple[date, date]:
        if payload.TipoEjercicio == "INDUSTRIAL_ABR_MAR":
            if payload.FechaInicio and payload.FechaFin:
                return payload.FechaInicio, payload.FechaFin
            anio = int(payload.AnioInicio)
            return date(anio, 4, 1), date(anio + 1, 3, 31)
        if payload.TipoEjercicio == "COMERCIAL_ENE_DIC":
            if payload.FechaInicio and payload.FechaFin:
                return payload.FechaInicio, payload.FechaFin
            anio = int(payload.AnioInicio)
            return date(anio, 1, 1), date(anio, 12, 31)
        return payload.FechaInicio, payload.FechaFin

    @staticmethod
    def _generar_meses_rango(f_ini: date, f_fin: date) -> List[Tuple[int, int, str, date, date]]:
        resultado: List[Tuple[int, int, str, date, date]] = []
        y, m = f_ini.year, f_ini.month
        while (y, m) <= (f_fin.year, f_fin.month):
            ultimo_dia = calendar.monthrange(y, m)[1]
            m_ini = max(f_ini, date(y, m, 1))
            m_fin = min(f_fin, date(y, m, ultimo_dia))
            resultado.append((y, m, f"{MESES_ES[m]} {y}", m_ini, m_fin))
            m += 1
            if m > 12:
                m = 1
                y += 1
        return resultado

    def CrearGestion(self, payload: Any, id_usuario: int) -> Dict[str, Any]:
        f_ini, f_fin = self._calcular_rango_gestion(payload)
        solape = self.repo.VerificarSolapamientoGestion(f_ini, f_fin)
        if solape:
            raise ContabilidadValidationError(
                f"El rango {f_ini} a {f_fin} se solapa con la gestión '{solape['Nombre']}' ({solape['FechaInicio']} a {solape['FechaFin']})."
            )
        gestion = self.repo.CrearGestion(
            nombre=payload.Nombre.strip(),
            fecha_inicio=f_ini,
            fecha_fin=f_fin,
            tipo_ejercicio=payload.TipoEjercicio,
            es_por_defecto=payload.EsPorDefecto,
            id_usuario=id_usuario,
        )
        periodos = []
        if payload.GenerarPeriodosMensuales:
            for anio, mes, nom, p_ini, p_fin in self._generar_meses_rango(f_ini, f_fin):
                periodos.append(
                    self.repo.CrearPeriodo(int(gestion["IdGestion"]), anio, mes, nom, p_ini, p_fin)
                )
        self.repo.RegistrarAudit(
            id_usuario, "CREAR", "GestionContable", str(gestion["IdGestion"]),
            f"Creación de gestión contable {gestion['Nombre']} ({payload.TipoEjercicio})"
        )
        self.db.commit()
        gestion["Periodos"] = periodos
        return gestion

    def ActivarGestionPorDefecto(self, id_gestion: int, id_usuario: int) -> Dict[str, Any]:
        g = self.repo.ObtenerGestionPorId(id_gestion)
        if not g:
            raise ContabilidadNotFoundError("Gestión contable no encontrada.")
        res = self.repo.ActivarGestionPorDefecto(id_gestion)
        self.repo.RegistrarAudit(
            id_usuario, "ACTUALIZAR", "GestionContable", str(id_gestion),
            f"Se marcó como gestión por defecto: {res['Nombre']}"
        )
        self.db.commit()
        return res

    def CambiarEstadoPeriodo(self, id_periodo: int, nuevo_estado: str, id_usuario: int) -> Dict[str, Any]:
        if nuevo_estado not in ("ABIERTO", "CERRADO"):
            raise ContabilidadValidationError("Estado de periodo inválido. Use ABIERTO o CERRADO.")
        res = self.repo.CambiarEstadoPeriodo(id_periodo, nuevo_estado, id_usuario)
        if not res:
            raise ContabilidadNotFoundError("Periodo contable no encontrado.")
        self.repo.RegistrarAudit(
            id_usuario, "ACTUALIZAR", "PeriodoContable", str(id_periodo),
            f"Periodo {res['Nombre']} cambiado a estado {nuevo_estado}"
        )
        self.db.commit()
        return res

    # =========================================================
    # PLAN DE CUENTAS Y CONFIGURACIÓN
    # =========================================================
    def ListarPlanCuentas(self, solo_activas: bool = False, solo_movimiento: bool = False) -> List[Dict[str, Any]]:
        return self.repo.ListarPlanCuentas(solo_activas=solo_activas, solo_movimiento=solo_movimiento)

    def CrearCuenta(self, payload: Any, id_usuario: int) -> Dict[str, Any]:
        codigo = payload.Codigo.strip()
        if self.repo.ObtenerCuentaPorCodigo(codigo):
            raise ContabilidadValidationError(f"Ya existe una cuenta contable con el código '{codigo}'.")
        naturaleza = payload.Naturaleza or NATURALEZA_POR_TIPO[payload.TipoCuenta]
        nivel = payload.Nivel or (codigo.count(".") + 1)
        id_padre = payload.IdCuentaPadre
        if id_padre is None and "." in codigo:
            cod_padre = codigo.rsplit(".", 1)[0]
            padre = self.repo.ObtenerCuentaPorCodigo(cod_padre)
            if padre:
                id_padre = int(padre["IdCuentaContable"])
        cta = self.repo.CrearCuenta({
            "Codigo": codigo,
            "Nombre": payload.Nombre.strip(),
            "TipoCuenta": payload.TipoCuenta,
            "Naturaleza": naturaleza,
            "Nivel": min(max(int(nivel), 1), 6),
            "IdCuentaPadre": id_padre,
            "PermiteMovimiento": payload.PermiteMovimiento,
            "Activa": payload.Activa,
        })
        self.repo.RegistrarAudit(
            id_usuario, "CREAR", "PlanCuentas", str(cta["IdCuentaContable"]),
            f"Cuenta creada: {cta['Codigo']} - {cta['Nombre']}"
        )
        self.db.commit()
        return cta

    def ActualizarCuenta(self, id_cuenta: int, payload: Any, id_usuario: int) -> Dict[str, Any]:
        actual = self.repo.ObtenerCuentaPorId(id_cuenta)
        if not actual:
            raise ContabilidadNotFoundError("Cuenta contable no encontrada.")
        datos = payload.model_dump(exclude_unset=True)
        if datos.get("PermiteMovimiento") is False:
            usado = self.repo._one(
                'SELECT 1 AS existe FROM public."DetalleAsientoContable" WHERE "IdCuentaContable" = :id LIMIT 1;',
                {"id": id_cuenta},
            )
            if usado:
                raise ContabilidadValidationError(
                    "No se puede convertir en cuenta de agrupación porque ya posee movimientos registrados."
                )
        res = self.repo.ActualizarCuenta(id_cuenta, datos)
        self.repo.RegistrarAudit(
            id_usuario, "ACTUALIZAR", "PlanCuentas", str(id_cuenta),
            f"Cuenta actualizada: {res['Codigo']} - {res['Nombre']}"
        )
        self.db.commit()
        return res

    def ListarConfiguracionCuentas(self) -> List[Dict[str, Any]]:
        return self.repo.ListarConfiguracionCuentas()

    def ActualizarConfiguracionCuenta(self, clave: str, id_cuenta: int, id_usuario: int) -> Dict[str, Any]:
        cta = self.repo.ObtenerCuentaPorId(id_cuenta)
        if not cta:
            raise ContabilidadNotFoundError("La cuenta contable seleccionada no existe.")
        if not cta["Activa"] or not cta["PermiteMovimiento"]:
            raise ContabilidadValidationError(
                "Solo se puede asignar una cuenta activa que permita movimientos analíticos."
            )
        res = self.repo.ActualizarConfiguracionCuenta(clave, id_cuenta, id_usuario)
        if not res:
            raise ContabilidadNotFoundError(f"La clave de configuración '{clave}' no existe.")
        self._mapa_cuentas_cache = None
        self.repo.RegistrarAudit(
            id_usuario, "CONFIGURAR", "ConfiguracionCuentasContables", clave,
            f"Mapeo '{clave}' asignado a cuenta {cta['Codigo']} - {cta['Nombre']}"
        )
        self.db.commit()
        return res

    # =========================================================
    # NÚCLEO DE ASIENTOS (VALIDACIÓN + PARTIDA DOBLE)
    # =========================================================
    def _resolver_periodo_abierto(self, fecha: date) -> Dict[str, Any]:
        per = self.repo.ResolverGestionYPeriodoPorFecha(fecha)
        if not per:
            raise ContabilidadValidationError(
                f"No existe una gestión o periodo contable configurado que incluya la fecha {fecha.isoformat()}."
            )
        if per["EstadoGestion"] == "CERRADA":
            raise ContabilidadValidationError(
                f"La gestión '{per['NombreGestion']}' se encuentra CERRADA; no admite nuevos registros."
            )
        if per["EstadoPeriodo"] == "CERRADO":
            raise ContabilidadValidationError(
                f"El periodo {per['Anio']}-{per['Mes']:02d} se encuentra CERRADO."
            )
        return per

    def _validar_lineas_asiento(self, lineas: List[Dict[str, Any]], exigir_balance: bool = True) -> Tuple[Decimal, Decimal]:
        if len(lineas) < 2:
            raise ContabilidadValidationError("Todo asiento contable debe tener al menos dos líneas.")
        tot_d = Decimal("0.00")
        tot_h = Decimal("0.00")
        for idx, l in enumerate(lineas, start=1):
            id_cta = int(l["IdCuentaContable"])
            cta = self.repo.ObtenerCuentaPorId(id_cta)
            if not cta:
                raise ContabilidadValidationError(f"Línea {idx}: la cuenta contable {id_cta} no existe.")
            if not cta["Activa"]:
                raise ContabilidadValidationError(f"Línea {idx}: la cuenta '{cta['Codigo']} - {cta['Nombre']}' está inactiva.")
            if not cta["PermiteMovimiento"]:
                raise ContabilidadValidationError(
                    f"Línea {idx}: la cuenta '{cta['Codigo']} - {cta['Nombre']}' es de agrupación y no acepta imputación directa."
                )
            d = _q2(l.get("Debe", 0))
            h = _q2(l.get("Haber", 0))
            if (d > 0 and h > 0) or (d == 0 and h == 0):
                raise ContabilidadValidationError(
                    f"Línea {idx}: debe registrar valor estrictamente positivo en Debe o en Haber, nunca en ambos."
                )
            tot_d += d
            tot_h += h
        if exigir_balance and (tot_d <= Decimal("0.00") or tot_d != tot_h):
            raise ContabilidadValidationError(
                f"Principio de partida doble incumplido: Total Debe ({tot_d:.2f}) != Total Haber ({tot_h:.2f})."
            )
        return tot_d, tot_h

    def _crear_asiento_interno(
        self,
        *,
        id_sucursal: int,
        tipo_comprobante: str,
        fecha_asiento: date,
        glosa: str,
        lineas: List[Dict[str, Any]],
        id_usuario: int,
        origen_modulo: str = "MANUAL",
        origen_tabla: Optional[str] = None,
        origen_id: Optional[int] = None,
        con_factura: bool = False,
        numero_factura: Optional[str] = None,
        nit_contraparte: Optional[str] = None,
        razon_social_contraparte: Optional[str] = None,
        id_asiento_reversion: Optional[int] = None,
        contabilizar: bool = True,
    ) -> Dict[str, Any]:
        if origen_modulo != "MANUAL" and origen_tabla and origen_id is not None:
            existente = self.repo.BuscarAsientoIdempotente(origen_modulo, origen_tabla, int(origen_id))
            if existente:
                return existente

        per = self._resolver_periodo_abierto(fecha_asiento)
        self._validar_lineas_asiento(lineas, exigir_balance=contabilizar)
        nro = self.repo.GenerarNumeroComprobante(
            tipo_comprobante, id_sucursal, int(per["IdGestion"]), fecha_asiento.year, fecha_asiento.month
        )
        cabecera = {
            "IdGestion": int(per["IdGestion"]),
            "IdPeriodo": int(per["IdPeriodo"]),
            "IdSucursal": id_sucursal,
            "NumeroComprobante": nro,
            "TipoComprobante": tipo_comprobante,
            "FechaAsiento": fecha_asiento,
            "Glosa": glosa.strip()[:600],
            "OrigenModulo": origen_modulo,
            "OrigenTabla": origen_tabla,
            "OrigenId": origen_id,
            "ConFactura": bool(con_factura),
            "NumeroFactura": numero_factura,
            "NitContraparte": nit_contraparte,
            "RazonSocialContraparte": razon_social_contraparte,
            "IdAsientoReversion": id_asiento_reversion,
            "IdUsuarioRegistro": id_usuario,
            "IdUsuarioAprobacion": id_usuario if contabilizar else None,
        }
        return self.repo.InsertarAsientoCompleto(cabecera, lineas, contabilizar=contabilizar)

    def CrearAsientoManual(self, payload: Any, id_usuario: int) -> Dict[str, Any]:
        lineas = [d.model_dump() for d in payload.Detalles]
        origen_mod = "APERTURA" if payload.TipoComprobante == "APERTURA" else "MANUAL"
        asiento = self._crear_asiento_interno(
            id_sucursal=payload.IdSucursal,
            tipo_comprobante=payload.TipoComprobante,
            fecha_asiento=payload.FechaAsiento,
            glosa=payload.Glosa,
            lineas=lineas,
            id_usuario=id_usuario,
            origen_modulo=origen_mod,
            con_factura=payload.ConFactura,
            numero_factura=payload.NumeroFactura,
            nit_contraparte=payload.NitContraparte,
            razon_social_contraparte=payload.RazonSocialContraparte,
            contabilizar=payload.ContabilizarInmediato,
        )
        self.repo.RegistrarAudit(
            id_usuario, "CREAR", "AsientoContable", str(asiento["IdAsiento"]),
            f"Comprobante {asiento['NumeroComprobante']} ({asiento['Estado']}) Bs. {asiento['TotalDebe']}"
        )
        self.db.commit()
        return self.repo.ObtenerAsientoPorId(int(asiento["IdAsiento"]))

    def ContabilizarBorrador(self, id_asiento: int, id_usuario: int) -> Dict[str, Any]:
        actual = self.repo.ObtenerAsientoPorId(id_asiento)
        if not actual:
            raise ContabilidadNotFoundError("Asiento contable no encontrado.")
        if actual["Estado"] != "BORRADOR":
            raise ContabilidadValidationError(f"El asiento ya se encuentra en estado {actual['Estado']}.")
        self._resolver_periodo_abierto(_to_date(actual["FechaAsiento"]))
        self._validar_lineas_asiento(actual["Detalles"], exigir_balance=True)
        self.repo.ContabilizarBorrador(id_asiento, id_usuario)
        self.repo.RegistrarAudit(
            id_usuario, "ACTUALIZAR", "AsientoContable", str(id_asiento),
            f"Borrador {actual['NumeroComprobante']} contabilizado"
        )
        self.db.commit()
        return self.repo.ObtenerAsientoPorId(id_asiento)

    def RevertirAsiento(self, id_asiento: int, payload: Any, id_usuario: int) -> Dict[str, Any]:
        orig = self.repo.ObtenerAsientoPorId(id_asiento)
        if not orig:
            raise ContabilidadNotFoundError("Asiento contable no encontrado.")
        if orig["Estado"] == "ANULADO":
            raise ContabilidadValidationError("El asiento ya fue anulado mediante contraasiento previo.")
        if orig["Estado"] != "CONTABILIZADO":
            raise ContabilidadValidationError("Solo se pueden revertir asientos en estado CONTABILIZADO.")
        if orig["TipoComprobante"] == "REVERSION":
            raise ContabilidadValidationError("No se permite revertir un contraasiento de reversión.")

        fecha_rev = payload.FechaReversion or _fecha_hoy_bolivia()
        per_rev = self.repo.ResolverGestionYPeriodoPorFecha(fecha_rev)
        if not per_rev or per_rev["EstadoGestion"] == "CERRADA" or per_rev["EstadoPeriodo"] == "CERRADO":
            fecha_rev = _to_date(orig["FechaAsiento"])

        contra_lineas = []
        for det in orig["Detalles"]:
            contra_lineas.append({
                "IdCuentaContable": int(det["IdCuentaContable"]),
                "GlosaLinea": f"Reversión: {det.get('GlosaLinea') or orig['NumeroComprobante']}",
                "Debe": float(det["Haber"]),
                "Haber": float(det["Debe"]),
                "TipoTercero": det.get("TipoTercero") or "NINGUNO",
                "IdTercero": det.get("IdTercero"),
                "ReferenciaDoc": orig["NumeroComprobante"],
            })

        reversion = self._crear_asiento_interno(
            id_sucursal=int(orig["IdSucursal"]),
            tipo_comprobante="REVERSION",
            fecha_asiento=fecha_rev,
            glosa=f"REVERSIÓN DE {orig['NumeroComprobante']} — Motivo: {payload.Motivo.strip()}",
            lineas=contra_lineas,
            id_usuario=id_usuario,
            origen_modulo="REVERSION",
            origen_tabla="AsientoContable",
            origen_id=id_asiento,
            id_asiento_reversion=id_asiento,
            contabilizar=True,
        )
        self.repo.MarcarAsientoAnulado(id_asiento, int(reversion["IdAsiento"]), payload.Motivo.strip())
        self.repo.RegistrarAudit(
            id_usuario, "REVERTIR", "AsientoContable", str(id_asiento),
            f"Anulado {orig['NumeroComprobante']} con contraasiento {reversion['NumeroComprobante']}"
        )
        self.db.commit()
        return {
            "asiento_anulado": self.repo.ObtenerAsientoPorId(id_asiento),
            "contraasiento": self.repo.ObtenerAsientoPorId(int(reversion["IdAsiento"])),
        }

    # =========================================================
    # CONSULTAS: DIARIO, MAYOR, SUMAS Y SALDOS, EE.FF., RCV
    # =========================================================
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
        return self.repo.ListarAsientos(
            id_gestion=id_gestion,
            id_periodo=id_periodo,
            id_sucursal=id_sucursal,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            tipo_comprobante=tipo_comprobante,
            estado=estado,
            origen_modulo=origen_modulo,
            busqueda=busqueda,
            limit=limit,
            offset=offset,
        )

    def ObtenerAsientoPorId(self, id_asiento: int) -> Dict[str, Any]:
        res = self.repo.ObtenerAsientoPorId(id_asiento)
        if not res:
            raise ContabilidadNotFoundError("Asiento contable no encontrado.")
        return res

    def ObtenerLibroMayor(
        self,
        id_cuenta: int,
        id_gestion: Optional[int] = None,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Dict[str, Any]:
        data = self.repo.ConsultarLibroMayor(
            id_cuenta=id_cuenta,
            id_gestion=id_gestion,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            id_sucursal=id_sucursal,
        )
        if not data["cuenta"]:
            raise ContabilidadNotFoundError("Cuenta contable no encontrada.")
        return data

    def ObtenerSumasYSaldos(
        self,
        id_gestion: Optional[int] = None,
        id_periodo: Optional[int] = None,
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Dict[str, Any]:
        if id_gestion is None and not fecha_inicio and not fecha_fin:
            g_def = self.repo.ObtenerGestionPorDefecto()
            if g_def:
                id_gestion = int(g_def["IdGestion"])

        filas = self.repo.ConsultarSumasYSaldos(
            id_gestion=id_gestion,
            id_periodo=id_periodo,
            fecha_inicio=fecha_inicio,
            fecha_fin=fecha_fin,
            id_sucursal=id_sucursal,
        )
        for f in filas:
            for k in ("SumaDebe", "SumaHaber", "SaldoDeudor", "SaldoAcreedor"):
                f[k] = round(float(f[k] or 0), 2)

        tot_debe = round(sum(f["SumaDebe"] for f in filas), 2)
        tot_haber = round(sum(f["SumaHaber"] for f in filas), 2)
        tot_deudor = round(sum(f["SaldoDeudor"] for f in filas), 2)
        tot_acreedor = round(sum(f["SaldoAcreedor"] for f in filas), 2)
        return {
            "id_gestion": id_gestion,
            "filas": filas,
            "totales": {
                "suma_debe": tot_debe,
                "suma_haber": tot_haber,
                "saldo_deudor": tot_deudor,
                "saldo_acreedor": tot_acreedor,
                "cuadra_sumas": abs(tot_debe - tot_haber) < 0.05,
                "cuadra_saldos": abs(tot_deudor - tot_acreedor) < 0.05,
            },
        }

    def ObtenerEstadosFinancieros(
        self,
        id_gestion: Optional[int] = None,
        id_periodo: Optional[int] = None,
        fecha_corte: Optional[date] = None,
        fecha_inicio: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Dict[str, Any]:
        if id_gestion is None:
            g_def = self.repo.ObtenerGestionPorDefecto()
            if g_def:
                id_gestion = int(g_def["IdGestion"])

        filas = self.repo.ConsultarSaldosPorClase(
            id_gestion=id_gestion,
            id_periodo=id_periodo,
            fecha_corte=fecha_corte,
            id_sucursal=id_sucursal,
            solo_rango_inicio=fecha_inicio,
        )

        activos, pasivos, patrimonio = [], [], []
        ingresos, costos, gastos = [], [], []

        for r in filas:
            item = {
                "IdCuentaContable": int(r["IdCuentaContable"]),
                "Codigo": r["Codigo"],
                "Nombre": r["Nombre"],
                "TipoCuenta": r["TipoCuenta"],
                "Naturaleza": r["Naturaleza"],
                "CodigoPadre": r.get("CodigoPadre"),
                "NombrePadre": r.get("NombrePadre"),
                "Saldo": round(float(r["SaldoNeto"] or 0), 2),
            }
            if abs(item["Saldo"]) < 0.005:
                continue
            tc = r["TipoCuenta"]
            if tc == "ACTIVO":
                activos.append(item)
            elif tc == "PASIVO":
                pasivos.append(item)
            elif tc == "PATRIMONIO":
                patrimonio.append(item)
            elif tc == "INGRESO":
                # Cuentas de ingreso con naturaleza DEUDORA (ej. Descuentos s/Ventas) restan al ingreso neto
                if r["Naturaleza"] == "DEUDORA":
                    item["Saldo"] = round(-abs(item["Saldo"]), 2)
                ingresos.append(item)
            elif tc == "COSTO":
                costos.append(item)
            elif tc == "GASTO":
                gastos.append(item)

        tot_ing = round(sum(x["Saldo"] for x in ingresos), 2)
        tot_cos = round(sum(x["Saldo"] for x in costos), 2)
        tot_gas = round(sum(x["Saldo"] for x in gastos), 2)
        utilidad_bruta = round(tot_ing - tot_cos, 2)
        resultado_ejercicio = round(utilidad_bruta - tot_gas, 2)

        tot_act = round(sum(x["Saldo"] for x in activos), 2)
        tot_pas = round(sum(x["Saldo"] for x in pasivos), 2)
        tot_pat_cuentas = round(sum(x["Saldo"] for x in patrimonio), 2)

        patrimonio_con_resultado = list(patrimonio)
        if abs(resultado_ejercicio) >= 0.01:
            patrimonio_con_resultado.append({
                "IdCuentaContable": 0,
                "Codigo": "3.2.1.02*",
                "Nombre": "Resultado del Ejercicio (En Curso)",
                "TipoCuenta": "PATRIMONIO",
                "Naturaleza": "ACREEDORA",
                "CodigoPadre": "3.2.1",
                "NombrePadre": "Resultados Acumulados y del Ejercicio",
                "Saldo": resultado_ejercicio,
                "EsCalculado": True,
            })

        tot_pat = round(tot_pat_cuentas + resultado_ejercicio, 2)
        pasivo_mas_patrimonio = round(tot_pas + tot_pat, 2)
        diferencia = round(tot_act - pasivo_mas_patrimonio, 2)

        return {
            "id_gestion": id_gestion,
            "estado_resultados": {
                "ingresos": ingresos,
                "costos": costos,
                "gastos": gastos,
                "total_ingresos": tot_ing,
                "total_costos": tot_cos,
                "utilidad_bruta": utilidad_bruta,
                "total_gastos": tot_gas,
                "resultado_ejercicio": resultado_ejercicio,
            },
            "balance_general": {
                "activos": activos,
                "pasivos": pasivos,
                "patrimonio": patrimonio_con_resultado,
                "total_activo": tot_act,
                "total_pasivo": tot_pas,
                "total_patrimonio": tot_pat,
                "total_pasivo_patrimonio": pasivo_mas_patrimonio,
                "diferencia_ecuacion": diferencia,
                "ecuacion_cuadrada": abs(diferencia) < 0.05,
            },
        }

    def ObtenerAuxiliarRCV(
        self,
        tipo: str = "VENTAS",
        fecha_inicio: Optional[date] = None,
        fecha_fin: Optional[date] = None,
        id_sucursal: Optional[int] = None,
    ) -> Dict[str, Any]:
        filas = self.repo.ConsultarAuxiliarRCV(
            tipo=tipo, fecha_inicio=fecha_inicio, fecha_fin=fecha_fin, id_sucursal=id_sucursal
        )
        for f in filas:
            for k in ("ImporteTotal", "Iva13", "ImporteNeto"):
                f[k] = round(float(f[k] or 0), 2)
        return {
            "tipo": tipo.upper(),
            "filas": filas,
            "totales": {
                "cantidad": len(filas),
                "importe_total": round(sum(f["ImporteTotal"] for f in filas), 2),
                "iva_13": round(sum(f["Iva13"] for f in filas), 2),
                "importe_neto": round(sum(f["ImporteNeto"] for f in filas), 2),
            },
        }

    def CerrarGestion(self, id_gestion: int, payload: Any, id_usuario: int) -> Dict[str, Any]:
        g = self.repo.ObtenerGestionPorId(id_gestion)
        if not g:
            raise ContabilidadNotFoundError("Gestión contable no encontrada.")

        origen_id = id_gestion * 100 + int(payload.IdSucursal)
        existente = self.repo.BuscarAsientoIdempotente("CIERRE_GESTION", "GestionContable", origen_id)
        if existente:
            raise ContabilidadValidationError(
                f"Ya existe el asiento de cierre {existente['NumeroComprobante']} para esta gestión y sucursal."
            )

        eeff = self.ObtenerEstadosFinancieros(id_gestion=id_gestion, id_sucursal=payload.IdSucursal)
        er = eeff["estado_resultados"]
        lineas: List[Dict[str, Any]] = []

        for ing in er["ingresos"]:
            val = _q2(ing["Saldo"])
            if val > 0:
                lineas.append({
                    "IdCuentaContable": ing["IdCuentaContable"],
                    "GlosaLinea": f"Cierre de cuenta de ingreso {ing['Codigo']}",
                    "Debe": float(val),
                    "Haber": 0.0,
                })
            elif val < 0:
                lineas.append({
                    "IdCuentaContable": ing["IdCuentaContable"],
                    "GlosaLinea": f"Cierre de descuento sobre ventas {ing['Codigo']}",
                    "Debe": 0.0,
                    "Haber": float(abs(val)),
                })

        for c in er["costos"] + er["gastos"]:
            val = _q2(c["Saldo"])
            if val > 0:
                lineas.append({
                    "IdCuentaContable": c["IdCuentaContable"],
                    "GlosaLinea": f"Cierre de cuenta de resultado {c['Codigo']}",
                    "Debe": 0.0,
                    "Haber": float(val),
                })

        if not lineas:
            raise ContabilidadValidationError("No existen saldos pendientes en cuentas de resultado para cerrar.")

        res_ej = _q2(sum(_q2(l["Debe"]) for l in lineas) - sum(_q2(l["Haber"]) for l in lineas))
        cta_res = self.repo.ObtenerCuentaPorCodigo("3.2.1.02")
        if not cta_res:
            raise ContabilidadValidationError("No existe la cuenta patrimonial 3.2.1.02 (Resultado de la Gestión).")

        if res_ej > 0:
            lineas.append({
                "IdCuentaContable": int(cta_res["IdCuentaContable"]),
                "GlosaLinea": "Utilidad neta trasladada a Resultado de la Gestión",
                "Debe": 0.0,
                "Haber": float(res_ej),
            })
        elif res_ej < 0:
            lineas.append({
                "IdCuentaContable": int(cta_res["IdCuentaContable"]),
                "GlosaLinea": "Pérdida neta trasladada a Resultado de la Gestión",
                "Debe": float(abs(res_ej)),
                "Haber": 0.0,
            })

        fecha_cierre = payload.FechaCierre or _to_date(g["FechaFin"])
        obs = f" ({payload.Observacion.strip()})" if payload.Observacion else ""
        asiento = self._crear_asiento_interno(
            id_sucursal=payload.IdSucursal,
            tipo_comprobante="CIERRE",
            fecha_asiento=fecha_cierre,
            glosa=f"Cierre de cuentas de resultado — {g['Nombre']}{obs}",
            lineas=lineas,
            id_usuario=id_usuario,
            origen_modulo="CIERRE_GESTION",
            origen_tabla="GestionContable",
            origen_id=origen_id,
            contabilizar=True,
        )
        self.repo.RegistrarAudit(
            id_usuario, "CIERRE", "GestionContable", str(id_gestion),
            f"Asiento de cierre {asiento['NumeroComprobante']} por resultado Bs. {res_ej:.2f}"
        )
        self.db.commit()
        return {
            "asiento_cierre": self.repo.ObtenerAsientoPorId(int(asiento["IdAsiento"])),
            "resultado_gestion": float(res_ej),
        }

    # =========================================================
    # HOOKS TRANSACCIONALES AUTOMÁTICOS (CORREN EN SAVEPOINT)
    # =========================================================
    def _ejecutar_hook_seguro(self, fn, *args, **kwargs) -> Optional[Dict[str, Any]]:
        """Ejecuta un hook contable dentro de un savepoint aislado (no interrumpe ni commitea la UoW del caller)."""
        try:
            with self.db.begin_nested():
                return fn(*args, **kwargs)
        except Exception as exc:
            print(f"[ContabilidadGeneral Hook] Advertencia no bloqueante ({fn.__name__}): {exc}")
            return None

    def RegistrarAsientoNotaVenta(
        self, id_nota_venta: int, id_usuario: int, con_factura: bool = False, numero_factura: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(
            self._impl_nota_venta, id_nota_venta, id_usuario, con_factura, numero_factura
        )

    def _impl_nota_venta(
        self, id_nota_venta: int, id_usuario: int, con_factura: bool = False, numero_factura: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        nv = self.repo._one("""
            SELECT nv.*, c."RazonSocial", c."NombreComercial", c."NitCi"
            FROM public."NotaVenta" nv
            LEFT JOIN public."Cliente" c ON c."IdCliente" = nv."IdCliente"
            WHERE nv."IdNotaVenta" = :id;
        """, {"id": id_nota_venta})
        if not nv or str(nv.get("EstadoCobranza") or "").lower() == "anulada":
            return None

        neto = _q2(nv.get("ImporteNeto"))
        if neto <= 0:
            return None

        m_ef = _q2(nv.get("MontoEfectivo"))
        m_qr = _q2(nv.get("MontoQR"))
        m_cred = _q2(nv.get("MontoCredito"))
        if m_ef + m_qr + m_cred == 0:
            pagado = _q2(nv.get("TotalCancelado"))
            metodo = str(nv.get("MetodoPago") or "").upper()
            if "QR" in metodo or "TRANSF" in metodo:
                m_qr = pagado
            else:
                m_ef = pagado
            m_cred = max(Decimal("0.00"), neto - m_ef - m_qr)

        # Ajustar diferencia de centavos respecto al ImporteNeto
        diff = neto - (m_ef + m_qr + m_cred)
        if abs(diff) > 0:
            if m_cred > 0:
                m_cred = max(Decimal("0.00"), m_cred + diff)
            elif m_ef > 0:
                m_ef = max(Decimal("0.00"), m_ef + diff)
            else:
                m_qr = max(Decimal("0.00"), m_qr + diff)

        lineas: List[Dict[str, Any]] = []
        id_cli = nv.get("IdCliente")
        nom_cli = nv.get("RazonSocial") or nv.get("NombreComercial") or nv.get("ClienteNombreLibre") or "Cliente Varios"
        ref = nv.get("NumeroNotaVenta") or f"NV-{id_nota_venta}"

        if m_ef > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01"),
                "GlosaLinea": f"Cobro en efectivo — {nom_cli}",
                "Debe": float(m_ef), "Haber": 0.0, "ReferenciaDoc": ref,
            })
        if m_qr > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("BANCOS_MN", "1.1.1.03"),
                "GlosaLinea": f"Cobro QR / Transferencia — {nom_cli}",
                "Debe": float(m_qr), "Haber": 0.0, "ReferenciaDoc": ref,
            })
        if m_cred > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("CXC_CLIENTES", "1.1.2.01"),
                "GlosaLinea": f"Cuenta por cobrar cliente — {nom_cli}",
                "Debe": float(m_cred), "Haber": 0.0,
                "TipoTercero": "CLIENTE" if id_cli else "NINGUNO",
                "IdTercero": int(id_cli) if id_cli else None,
                "ReferenciaDoc": ref,
            })

        if con_factura:
            iva = _q2(neto * Decimal("0.13"))
            venta_neta = neto - iva
            it = _q2(neto * Decimal("0.03"))
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("VENTAS_MERCADERIA", "4.1.1.01"),
                "GlosaLinea": f"Venta neta facturada (87 %) — {ref}",
                "Debe": 0.0, "Haber": float(venta_neta), "ReferenciaDoc": ref,
            })
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("IVA_DEBITO_FISCAL", "2.1.3.01"),
                "GlosaLinea": f"IVA Débito Fiscal (13 %) — {ref}",
                "Debe": 0.0, "Haber": float(iva), "ReferenciaDoc": ref,
            })
            if it > 0:
                lineas.append({
                    "IdCuentaContable": self._id_cuenta_por_clave("IT_GASTO", "5.2.2.04"),
                    "GlosaLinea": f"Impuesto a las Transacciones (3 %) — {ref}",
                    "Debe": float(it), "Haber": 0.0, "ReferenciaDoc": ref,
                })
                lineas.append({
                    "IdCuentaContable": self._id_cuenta_por_clave("IT_POR_PAGAR", "2.1.3.02"),
                    "GlosaLinea": f"IT por pagar (3 %) — {ref}",
                    "Debe": 0.0, "Haber": float(it), "ReferenciaDoc": ref,
                })
        else:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("VENTAS_MERCADERIA", "4.1.1.01"),
                "GlosaLinea": f"Ingreso por venta de papel — {ref}",
                "Debe": 0.0, "Haber": float(neto), "ReferenciaDoc": ref,
            })

        tipo_comp = "TRASPASO" if (m_ef == 0 and m_qr == 0) else "INGRESO"
        return self._crear_asiento_interno(
            id_sucursal=int(nv.get("IdSucursal") or 1),
            tipo_comprobante=tipo_comp,
            fecha_asiento=_to_date(nv.get("FechaVenta")),
            glosa=f"Venta {ref} — {nom_cli} ({nv.get('EstadoCobranza') or 'Registrada'})",
            lineas=lineas,
            id_usuario=int(nv.get("IdUsuarioRegistro") or id_usuario),
            origen_modulo="VENTA",
            origen_tabla="NotaVenta",
            origen_id=id_nota_venta,
            con_factura=con_factura,
            numero_factura=numero_factura,
            nit_contraparte=nv.get("NitCi"),
            razon_social_contraparte=nom_cli,
            contabilizar=True,
        )

    def RegistrarAsientoAbonoCxC(self, id_abono: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_abono_cxc, id_abono, id_usuario)

    def _impl_abono_cxc(self, id_abono: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        ab = self.repo._one("""
            SELECT ab.*, cc."IdCliente", cc."IdSucursal", c."RazonSocial", c."NombreComercial", c."NitCi"
            FROM public."AbonoCuentaCobrar" ab
            JOIN public."CuentaCobrar" cc ON cc."IdCuentaCobrar" = ab."IdCuentaCobrar"
            LEFT JOIN public."Cliente" c ON c."IdCliente" = cc."IdCliente"
            WHERE ab."IdAbonoCuentaCobrar" = :id;
        """, {"id": id_abono})
        if not ab or str(ab.get("EstadoAprobacion") or "").upper() != "APROBADO":
            return None

        monto = _q2(ab.get("MontoAbonado"))
        if monto <= 0:
            return None

        metodo = str(ab.get("MetodoPago") or "").upper()
        es_banco = ("QR" in metodo or "TRANSF" in metodo or ab.get("IdCuentaBancaria") is not None)
        cta_entrada = self._id_cuenta_por_clave("BANCOS_MN" if es_banco else "CAJA_MN")
        cta_cxc = self._id_cuenta_por_clave("CXC_CLIENTES", "1.1.2.01")
        nom_cli = ab.get("RazonSocial") or ab.get("NombreComercial") or "Cliente"
        ref = ab.get("NumeroReferencia") or f"CXC-AB-{id_abono}"

        lineas = [
            {
                "IdCuentaContable": cta_entrada,
                "GlosaLinea": f"Cobro {'QR/Banco' if es_banco else 'Efectivo'} — {nom_cli}",
                "Debe": float(monto), "Haber": 0.0, "ReferenciaDoc": ref,
            },
            {
                "IdCuentaContable": cta_cxc,
                "GlosaLinea": f"Amortización CxC — {nom_cli}",
                "Debe": 0.0, "Haber": float(monto),
                "TipoTercero": "CLIENTE", "IdTercero": int(ab["IdCliente"]), "ReferenciaDoc": ref,
            },
        ]
        return self._crear_asiento_interno(
            id_sucursal=int(ab.get("IdSucursal") or 1),
            tipo_comprobante="INGRESO",
            fecha_asiento=_to_date(ab.get("FechaAbono")),
            glosa=f"Cobro cuenta por cobrar ({metodo or 'Efectivo'}) — {nom_cli}",
            lineas=lineas,
            id_usuario=int(ab.get("IdUsuario") or id_usuario),
            origen_modulo="CXC_ABONO",
            origen_tabla="AbonoCuentaCobrar",
            origen_id=id_abono,
            nit_contraparte=ab.get("NitCi"),
            razon_social_contraparte=nom_cli,
            contabilizar=True,
        )

    def RegistrarAsientoRendicionCajaChica(self, id_solicitud: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_caja_chica, id_solicitud, id_usuario)

    def _impl_caja_chica(self, id_solicitud: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        sc = self.repo._one("""
            SELECT s.*, cat."NombreCategoria"
            FROM public."SolicitudCajaChica" s
            LEFT JOIN public."CategoriaMovimientoCaja" cat ON cat."IdCategoriaMovimientoCaja" = s."IdCategoriaMovimientoCaja"
            WHERE s."IdSolicitudCajaChica" = :id;
        """, {"id": id_solicitud})
        if not sc or str(sc.get("Estado") or "").upper() != "RENDIDO":
            return None

        gasto = _q2(sc.get("MontoGastoReal") or sc.get("MontoEntregado") or sc.get("MontoSolicitado"))
        if gasto <= 0:
            return None

        dest = str(sc.get("DestinoJustificacion") or "").lower()
        clave_gasto = "GASTOS_CAJA_CHICA"
        if any(w in dest for w in ("combustible", "diesel", "diésel", "gasolina")):
            clave_gasto = "COMBUSTIBLE_FLOTA"
        elif any(w in dest for w in ("flete", "envio", "envío", "encomienda", "alquiler", "servicio")):
            clave_gasto = "SERVICIOS_BASICOS"
        elif any(w in dest for w in ("limpieza", "oficina", "papeleria", "escritorio", "mantenimiento")):
            clave_gasto = "GASTOS_ADMIN"

        con_fac = bool(sc.get("RespaldoDoc"))
        cta_gasto = self._id_cuenta_por_clave(clave_gasto, "5.2.2.05")
        cta_origen = self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01")
        ref = sc.get("CodigoSolicitud") or f"CC-{id_solicitud}"
        lineas: List[Dict[str, Any]] = []

        if con_fac:
            iva = _q2(gasto * Decimal("0.13"))
            neto = gasto - iva
            lineas.append({
                "IdCuentaContable": cta_gasto,
                "GlosaLinea": sc.get("DestinoJustificacion") or f"Rendición {ref}",
                "Debe": float(neto), "Haber": 0.0, "ReferenciaDoc": ref,
            })
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("IVA_CREDITO_FISCAL", "1.1.2.02"),
                "GlosaLinea": f"IVA Crédito Fiscal (13 %) — {ref}",
                "Debe": float(iva), "Haber": 0.0, "ReferenciaDoc": ref,
            })
        else:
            lineas.append({
                "IdCuentaContable": cta_gasto,
                "GlosaLinea": sc.get("DestinoJustificacion") or f"Gasto menor rendido {ref}",
                "Debe": float(gasto), "Haber": 0.0, "ReferenciaDoc": ref,
            })

        lineas.append({
            "IdCuentaContable": cta_origen,
            "GlosaLinea": f"Egreso de efectivo por rendición {ref}",
            "Debe": 0.0, "Haber": float(gasto), "ReferenciaDoc": ref,
        })

        return self._crear_asiento_interno(
            id_sucursal=int(sc.get("IdSucursal") or 1),
            tipo_comprobante="EGRESO",
            fecha_asiento=_to_date(sc.get("FechaSolicitud")),
            glosa=f"Rendición Caja Chica {ref} — {sc.get('DestinoJustificacion') or sc.get('NombreSolicitante')}",
            lineas=lineas,
            id_usuario=int(sc.get("id_usuario_solicitante") or id_usuario),
            origen_modulo="CAJA_CHICA",
            origen_tabla="SolicitudCajaChica",
            origen_id=id_solicitud,
            con_factura=con_fac,
            numero_factura=sc.get("RespaldoDoc"),
            razon_social_contraparte=sc.get("NombreSolicitante"),
            contabilizar=True,
        )

    def RegistrarAsientoCompraCxP(self, id_cuenta_pagar: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_compra_cxp, id_cuenta_pagar, id_usuario)

    def _impl_compra_cxp(self, id_cuenta_pagar: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        cp = self.repo._one("""
            SELECT cp.*, pr."NombreProveedor"
            FROM public."CuentaPagarProveedor" cp
            LEFT JOIN public."Proveedor" pr ON pr."IdProveedor" = cp."IdProveedor"
            WHERE cp."IdCuentaPagar" = :id;
        """, {"id": id_cuenta_pagar})
        if not cp:
            return None

        total = _q2(cp.get("PrecioFacturado"))
        if total <= 0:
            return None

        num_fac = str(cp.get("NumeroFactura") or "").strip() or None
        con_fac = bool(num_fac)
        ref = num_fac or cp.get("NumeroNota") or f"CXP-{id_cuenta_pagar}"
        nom_prov = cp.get("NombreProveedor") or "Proveedor"
        cta_compra = self._id_cuenta_por_clave("COMPRAS_MATERIA_PRIMA", "5.1.1.01")
        cta_cxp = self._id_cuenta_por_clave("CXP_PROVEEDORES", "2.1.1.01")

        lineas: List[Dict[str, Any]] = []
        if con_fac:
            iva = _q2(total * Decimal("0.13"))
            neto = total - iva
            lineas.append({
                "IdCuentaContable": cta_compra,
                "GlosaLinea": f"{cp.get('ConceptoMaterial') or 'Compra materia prima'} (87 %)",
                "Debe": float(neto), "Haber": 0.0,
                "TipoTercero": "PROVEEDOR", "IdTercero": int(cp["IdProveedor"]), "ReferenciaDoc": ref,
            })
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("IVA_CREDITO_FISCAL", "1.1.2.02"),
                "GlosaLinea": f"IVA Crédito Fiscal (13 %) — {ref}",
                "Debe": float(iva), "Haber": 0.0, "ReferenciaDoc": ref,
            })
        else:
            lineas.append({
                "IdCuentaContable": cta_compra,
                "GlosaLinea": cp.get("ConceptoMaterial") or "Compra materia prima / insumos",
                "Debe": float(total), "Haber": 0.0,
                "TipoTercero": "PROVEEDOR", "IdTercero": int(cp["IdProveedor"]), "ReferenciaDoc": ref,
            })

        lineas.append({
            "IdCuentaContable": cta_cxp,
            "GlosaLinea": f"Obligación por pagar — {nom_prov}",
            "Debe": 0.0, "Haber": float(total),
            "TipoTercero": "PROVEEDOR", "IdTercero": int(cp["IdProveedor"]), "ReferenciaDoc": ref,
        })

        return self._crear_asiento_interno(
            id_sucursal=int(cp.get("IdSucursal") or 1),
            tipo_comprobante="TRASPASO",
            fecha_asiento=_to_date(cp.get("FechaRecepcion")),
            glosa=f"Compra a {nom_prov} ({ref}) — {cp.get('ConceptoMaterial') or 'Insumos'}",
            lineas=lineas,
            id_usuario=int(cp.get("IdUsuarioRegistro") or id_usuario),
            origen_modulo="CXP_COMPRA",
            origen_tabla="CuentaPagarProveedor",
            origen_id=id_cuenta_pagar,
            con_factura=con_fac,
            numero_factura=num_fac,
            razon_social_contraparte=nom_prov,
            contabilizar=True,
        )

    def RegistrarAsientoPagoCxP(self, id_pago: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_pago_cxp, id_pago, id_usuario)

    def _impl_pago_cxp(self, id_pago: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        pg = self.repo._one("""
            SELECT pg.*, cp."IdProveedor", cp."IdSucursal", cp."NumeroFactura", cp."NumeroNota", pr."NombreProveedor"
            FROM public."PagoCuentaPagar" pg
            JOIN public."CuentaPagarProveedor" cp ON cp."IdCuentaPagar" = pg."IdCuentaPagar"
            LEFT JOIN public."Proveedor" pr ON pr."IdProveedor" = cp."IdProveedor"
            WHERE pg."IdPagoCuentaPagar" = :id;
        """, {"id": id_pago})
        if not pg:
            return None

        monto = _q2(pg.get("MontoPagado"))
        if monto <= 0:
            return None

        es_comp = bool(pg.get("EsCompensacion"))
        es_banco = pg.get("IdCuentaBancaria") is not None
        cta_cxp = self._id_cuenta_por_clave("CXP_PROVEEDORES", "2.1.1.01")
        if es_comp:
            cta_salida = self._id_cuenta_por_clave("VENTAS_MERCADERIA", "4.1.1.01")
        elif es_banco:
            cta_salida = self._id_cuenta_por_clave("BANCOS_MN", "1.1.1.03")
        else:
            cta_salida = self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01")

        nom_prov = pg.get("NombreProveedor") or "Proveedor"
        ref = pg.get("NumeroFactura") or pg.get("NumeroNota") or f"PAG-CXP-{id_pago}"

        lineas = [
            {
                "IdCuentaContable": cta_cxp,
                "GlosaLinea": f"Cancelación CxP — {nom_prov}",
                "Debe": float(monto), "Haber": 0.0,
                "TipoTercero": "PROVEEDOR", "IdTercero": int(pg["IdProveedor"]), "ReferenciaDoc": ref,
            },
            {
                "IdCuentaContable": cta_salida,
                "GlosaLinea": "Compensación con producto" if es_comp else ("Pago bancario a proveedor" if es_banco else "Pago en efectivo a proveedor"),
                "Debe": 0.0, "Haber": float(monto), "ReferenciaDoc": ref,
            },
        ]
        return self._crear_asiento_interno(
            id_sucursal=int(pg.get("IdSucursal") or 1),
            tipo_comprobante="TRASPASO" if es_comp else "EGRESO",
            fecha_asiento=_to_date(pg.get("FechaPago")),
            glosa=f"Pago a proveedor {nom_prov} ({ref})",
            lineas=lineas,
            id_usuario=int(pg.get("IdUsuario") or id_usuario),
            origen_modulo="CXP_PAGO",
            origen_tabla="PagoCuentaPagar",
            origen_id=id_pago,
            razon_social_contraparte=nom_prov,
            contabilizar=True,
        )

    def RegistrarAsientoPlanilla(self, id_planilla: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_planilla, id_planilla, id_usuario)

    def _impl_planilla(self, id_planilla: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        pl = self.repo._one('SELECT * FROM public."Planilla" WHERE "IdPlanilla" = :id;', {"id": id_planilla})
        if not pl or not pl.get("Aprobada"):
            return None

        # Sumar desde DetallePlanilla para garantizar exactitud matemática (evita discrepancias en totales cacheados)
        det = self.repo._one("""
            SELECT COUNT(*) AS filas,
                   COALESCE(SUM(COALESCE("TotalGanado", 0)), 0) AS total_ganado,
                   COALESCE(SUM(COALESCE("AporteAFP", 0) + COALESCE("AporteNacionalSolidario", 0)), 0) AS total_afp,
                   COALESCE(SUM(COALESCE("Anticipos", 0)), 0) AS total_anticipos,
                   COALESCE(SUM(COALESCE("LiquidoPagable", 0)), 0) AS total_liquido
            FROM public."DetallePlanilla"
            WHERE "IdPlanilla" = :id;
        """, {"id": id_planilla})

        if det and int(det["filas"] or 0) > 0:
            total_ganado = _q2(det["total_ganado"])
            total_afp = _q2(det["total_afp"])
            total_anticipos = _q2(det["total_anticipos"])
            total_liquido = _q2(det["total_liquido"])
        else:
            total_ganado = _q2(pl.get("TotalSueldoBruto"))
            total_afp = _q2(pl.get("TotalDeducciones"))
            total_anticipos = Decimal("0.00")
            total_liquido = _q2(pl.get("TotalLiquido"))

        if total_ganado <= 0:
            return None

        suma_haber = total_liquido + total_afp + total_anticipos
        otras_retenciones = max(Decimal("0.00"), total_ganado - suma_haber)
        # Si líquido + retenciones supera total_ganado por redondeo/fórmula previa, equilibrar contra gasto
        if suma_haber > total_ganado:
            total_ganado = suma_haber

        ref = f"PLA-{id_planilla}"
        lineas: List[Dict[str, Any]] = [
            {
                "IdCuentaContable": self._id_cuenta_por_clave("SUELDOS_SALARIOS_GASTO", "5.2.1.01"),
                "GlosaLinea": "Total ganado sueldos, horas extra y comisiones",
                "Debe": float(total_ganado), "Haber": 0.0, "ReferenciaDoc": ref,
            },
            {
                "IdCuentaContable": self._id_cuenta_por_clave("SUELDOS_POR_PAGAR", "2.1.2.01"),
                "GlosaLinea": "Líquido pagable al personal",
                "Debe": 0.0, "Haber": float(total_liquido), "ReferenciaDoc": ref,
            },
        ]
        if total_afp > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("APORTES_GESTORA_PAGAR", "2.1.2.02"),
                "GlosaLinea": "Aportes laborales Gestora / AFP retenidos (12.71 %)",
                "Debe": 0.0, "Haber": float(total_afp), "ReferenciaDoc": ref,
            })
        if total_anticipos > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("ANTICIPOS_PERSONAL", "1.1.2.03"),
                "GlosaLinea": "Recuperación de anticipos al personal",
                "Debe": 0.0, "Haber": float(total_anticipos), "ReferenciaDoc": ref,
            })
        if otras_retenciones > 0:
            lineas.append({
                "IdCuentaContable": self._id_cuenta_por_clave("RETENCIONES_LABORALES", "2.1.2.04"),
                "GlosaLinea": "Retenciones por faltas, atrasos, RC-IVA y multas",
                "Debe": 0.0, "Haber": float(otras_retenciones), "ReferenciaDoc": ref,
            })

        return self._crear_asiento_interno(
            id_sucursal=int(pl.get("IdSucursal") or 1),
            tipo_comprobante="EGRESO",
            fecha_asiento=_to_date(pl.get("FechaAprobacion") or pl.get("FechaGeneracion")),
            glosa=f"Devengamiento y liquidación de Planilla #{id_planilla} ({pl.get('TipoPlanilla') or 'INTERNA'})",
            lineas=lineas,
            id_usuario=int(pl.get("IdUsuarioAprueba") or id_usuario),
            origen_modulo="PLANILLA",
            origen_tabla="Planilla",
            origen_id=id_planilla,
            contabilizar=True,
        )

    def RegistrarAsientoMovimientoCaja(self, id_movimiento_caja: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(self._impl_movimiento_caja, id_movimiento_caja, id_usuario)

    def _impl_movimiento_caja(self, id_movimiento_caja: int, id_usuario: int) -> Optional[Dict[str, Any]]:
        mov = self.repo._one("""
            SELECT m.*, cat."NombreCategoria", cat."TipoMovimiento"
            FROM public."MovimientoCaja" m
            LEFT JOIN public."CategoriaMovimientoCaja" cat ON cat."IdCategoriaMovimientoCaja" = m."IdCategoriaMovimientoCaja"
            WHERE m."IdMovimientoCaja" = :id;
        """, {"id": id_movimiento_caja})
        if not mov or mov.get("Anulado"):
            return None

        # Evitar doble contabilización si proviene de otro módulo con su propio asiento
        om = str(mov.get("origen_modulo") or "").upper()
        if om in ("NOTA_VENTA", "CXC_ABONO", "CAJA_CHICA", "CXP_PAGO", "PLANILLA"):
            return None

        monto = _q2(mov.get("Monto"))
        if monto <= 0:
            return None

        tipo_mov = str(mov.get("TipoMovimiento") or "Ingreso").lower()
        cat_nom = str(mov.get("NombreCategoria") or "").lower()
        desc = str(mov.get("Descripcion") or "").strip()
        metodo = str(mov.get("MetodoPago") or "").upper()
        es_banco = ("QR" in metodo or "TRANSF" in metodo or mov.get("IdCuentaBancaria") is not None)
        ref = f"CAJA-{id_movimiento_caja}"

        cta_caja = self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01")
        cta_banco = self._id_cuenta_por_clave("BANCOS_MN", "1.1.1.03")

        # Depósito bancario desde caja (egreso de caja -> ingreso en banco)
        if "depósito" in cat_nom or "deposito" in cat_nom or "banco" in cat_nom:
            lineas = [
                {"IdCuentaContable": cta_banco, "GlosaLinea": desc or "Depósito a banco", "Debe": float(monto), "Haber": 0.0, "ReferenciaDoc": ref},
                {"IdCuentaContable": cta_caja, "GlosaLinea": "Salida de efectivo hacia banco", "Debe": 0.0, "Haber": float(monto), "ReferenciaDoc": ref},
            ]
            tipo_comp = "TRASPASO"
        elif tipo_mov == "ingreso":
            cta_debe = cta_banco if es_banco else cta_caja
            es_venta = (
                om in ("RUTA_COBRO", "DISTRIBUIDOR")
                or "venta" in cat_nom
                or "rendición de ruta" in cat_nom
            )
            cta_haber = self._id_cuenta_por_clave("VENTAS_MERCADERIA" if es_venta else "OTROS_INGRESOS_CAJA")
            lineas = [
                {"IdCuentaContable": cta_debe, "GlosaLinea": desc or "Ingreso a caja/banco", "Debe": float(monto), "Haber": 0.0, "ReferenciaDoc": ref},
                {"IdCuentaContable": cta_haber, "GlosaLinea": desc or "Contrapartida ingreso", "Debe": 0.0, "Haber": float(monto), "ReferenciaDoc": ref},
            ]
            tipo_comp = "INGRESO"
        else:
            cta_haber = cta_banco if es_banco else cta_caja
            clave_eg = "GASTOS_ADMIN"
            if "nómina" in cat_nom or "nomina" in cat_nom or "sueldo" in cat_nom:
                clave_eg = "SUELDOS_POR_PAGAR"
            elif "proveedor" in cat_nom:
                clave_eg = "CXP_PROVEEDORES"
            elif "combustible" in desc.lower():
                clave_eg = "COMBUSTIBLE_FLOTA"
            cta_debe = self._id_cuenta_por_clave(clave_eg, "5.2.2.03")
            lineas = [
                {"IdCuentaContable": cta_debe, "GlosaLinea": desc or "Egreso operativo", "Debe": float(monto), "Haber": 0.0, "ReferenciaDoc": ref},
                {"IdCuentaContable": cta_haber, "GlosaLinea": desc or "Salida de caja/banco", "Debe": 0.0, "Haber": float(monto), "ReferenciaDoc": ref},
            ]
            tipo_comp = "EGRESO"

        return self._crear_asiento_interno(
            id_sucursal=int(mov.get("IdSucursal") or 1),
            tipo_comprobante=tipo_comp,
            fecha_asiento=_to_date(mov.get("FechaMovimiento")),
            glosa=desc or f"Movimiento directo de caja #{id_movimiento_caja} ({mov.get('NombreCategoria') or om or 'General'})",
            lineas=lineas,
            id_usuario=int(mov.get("IdUsuario") or id_usuario),
            origen_modulo="CAJA_MOVIMIENTO",
            origen_tabla="MovimientoCaja",
            origen_id=id_movimiento_caja,
            contabilizar=True,
        )

    def RegistrarAsientoDiferenciaArqueo(
        self, id_cierre_caja: int, diferencia: float, id_sucursal: int, fecha_cierre: date, id_usuario: int
    ) -> Optional[Dict[str, Any]]:
        return self._ejecutar_hook_seguro(
            self._impl_diferencia_arqueo, id_cierre_caja, diferencia, id_sucursal, fecha_cierre, id_usuario
        )

    def RevertirAsientoPorOrigen(
        self, modulo: str, tabla: str, origen_id: int, motivo: str, id_usuario: int
    ) -> Optional[Dict[str, Any]]:
        def _impl():
            asiento = self.repo.BuscarAsientoIdempotente(modulo, tabla, origen_id)
            if not asiento or asiento.get("Estado") != "CONTABILIZADO":
                return None
            from types import SimpleNamespace
            return self.RevertirAsiento(
                int(asiento["IdAsiento"]),
                SimpleNamespace(Motivo=motivo[:390], FechaReversion=_fecha_hoy_bolivia()),
                id_usuario,
            )
        return self._ejecutar_hook_seguro(_impl)

    def _impl_diferencia_arqueo(
        self, id_cierre_caja: int, diferencia: float, id_sucursal: int, fecha_cierre: date, id_usuario: int
    ) -> Optional[Dict[str, Any]]:
        diff = _q2(diferencia)
        if abs(diff) < Decimal("0.01"):
            return None
        cta_caja = self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01")
        ref = f"ARQ-{id_cierre_caja}"
        if diff > 0:
            # Sobrante: entra efectivo, abona Otros Ingresos
            lineas = [
                {"IdCuentaContable": cta_caja, "GlosaLinea": "Sobrante verificado en arqueo de cierre", "Debe": float(diff), "Haber": 0.0, "ReferenciaDoc": ref},
                {"IdCuentaContable": self._id_cuenta_por_clave("OTROS_INGRESOS_CAJA", "4.2.1.01"), "GlosaLinea": "Sobrante de caja", "Debe": 0.0, "Haber": float(diff), "ReferenciaDoc": ref},
            ]
            tipo = "INGRESO"
            glosa = f"Ajuste por sobrante en arqueo de cierre de caja #{id_cierre_caja}"
        else:
            falt = abs(diff)
            lineas = [
                {"IdCuentaContable": self._id_cuenta_por_clave("FALTANTES_CAJA", "5.2.2.06"), "GlosaLinea": "Faltante detectado en arqueo de cierre", "Debe": float(falt), "Haber": 0.0, "ReferenciaDoc": ref},
                {"IdCuentaContable": cta_caja, "GlosaLinea": "Ajuste salida por faltante de efectivo", "Debe": 0.0, "Haber": float(falt), "ReferenciaDoc": ref},
            ]
            tipo = "AJUSTE"
            glosa = f"Ajuste por faltante en arqueo de cierre de caja #{id_cierre_caja}"

        return self._crear_asiento_interno(
            id_sucursal=id_sucursal,
            tipo_comprobante=tipo,
            fecha_asiento=fecha_cierre,
            glosa=glosa,
            lineas=lineas,
            id_usuario=id_usuario,
            origen_modulo="ARQUEO_CAJA",
            origen_tabla="AperturaCierreCaja",
            origen_id=id_cierre_caja,
            contabilizar=True,
        )

    # =========================================================
    # GENERACIÓN / BACKFILL DE ASIENTOS HISTÓRICOS
    # =========================================================
    def GenerarAsientosHistoricos(self, id_sucursal: Optional[int], id_usuario: int) -> Dict[str, Any]:
        filtro_suc = ' AND "IdSucursal" = :suc' if id_sucursal is not None else ""
        params = {"suc": id_sucursal} if id_sucursal is not None else {}

        creados = {
            "apertura": 0,
            "notas_venta": 0,
            "abonos_cxc": 0,
            "caja_chica": 0,
            "compras_cxp": 0,
            "pagos_cxp": 0,
            "planillas": 0,
            "movimientos_caja": 0,
        }

        # 0. Sembrar un asiento de Apertura equilibrado para cada sucursal activa si no existe ninguno
        sucs = self.repo._rows(
            'SELECT "id", "nombre" FROM public."sucursales" WHERE COALESCE("activa", TRUE) = TRUE'
            + (' AND "id" = :suc' if id_sucursal is not None else "")
            + ' ORDER BY "id" ASC;',
            params,
        )
        g_def = self.repo.ObtenerGestionPorDefecto()
        if g_def:
            f_apertura = _to_date(g_def["FechaInicio"])
            for s in sucs:
                sid = int(s["id"])
                if not self.repo.BuscarAsientoIdempotente("APERTURA", "GestionContable", sid):
                    cta_caja = self._id_cuenta_por_clave("CAJA_MN", "1.1.1.01")
                    cta_banco = self._id_cuenta_por_clave("BANCOS_MN", "1.1.1.03")
                    cta_cap = int(self.repo.ObtenerCuentaPorCodigo("3.1.1.01")["IdCuentaContable"])
                    monto_caja = 15000.00 if sid == 1 else 5000.00
                    monto_banco = 85000.00 if sid == 1 else 25000.00
                    total_cap = round(monto_caja + monto_banco, 2)
                    res = self._ejecutar_hook_seguro(
                        self._crear_asiento_interno,
                        id_sucursal=sid,
                        tipo_comprobante="APERTURA",
                        fecha_asiento=f_apertura,
                        glosa=f"Balance de Apertura Gestión {g_def['Nombre']} — {s['nombre']}",
                        lineas=[
                            {"IdCuentaContable": cta_caja, "GlosaLinea": "Fondo inicial en Caja M/N", "Debe": monto_caja, "Haber": 0.0, "ReferenciaDoc": f"APE-S{sid}"},
                            {"IdCuentaContable": cta_banco, "GlosaLinea": "Saldo inicial en Bancos M/N", "Debe": monto_banco, "Haber": 0.0, "ReferenciaDoc": f"APE-S{sid}"},
                            {"IdCuentaContable": cta_cap, "GlosaLinea": "Capital Social asignado a sucursal", "Debe": 0.0, "Haber": total_cap, "ReferenciaDoc": f"APE-S{sid}"},
                        ],
                        id_usuario=id_usuario,
                        origen_modulo="APERTURA",
                        origen_tabla="GestionContable",
                        origen_id=sid,
                        contabilizar=True,
                    )
                    if res:
                        creados["apertura"] += 1

        # 1. Notas de Venta
        nvs = self.repo._rows(
            f'SELECT "IdNotaVenta" FROM public."NotaVenta" WHERE COALESCE("EstadoCobranza",\'\') <> \'Anulada\'{filtro_suc} ORDER BY "IdNotaVenta" ASC;',
            params,
        )
        for r in nvs:
            if not self.repo.BuscarAsientoIdempotente("VENTA", "NotaVenta", int(r["IdNotaVenta"])):
                if self.RegistrarAsientoNotaVenta(int(r["IdNotaVenta"]), id_usuario):
                    creados["notas_venta"] += 1

        # 2. Abonos CxC aprobados
        cxc_sql = """
            SELECT ab."IdAbonoCuentaCobrar"
            FROM public."AbonoCuentaCobrar" ab
            JOIN public."CuentaCobrar" cc ON cc."IdCuentaCobrar" = ab."IdCuentaCobrar"
            WHERE ab."EstadoAprobacion" = 'APROBADO'
        """ + (' AND cc."IdSucursal" = :suc' if id_sucursal is not None else "") + ' ORDER BY ab."IdAbonoCuentaCobrar" ASC;'
        for r in self.repo._rows(cxc_sql, params):
            if not self.repo.BuscarAsientoIdempotente("CXC_ABONO", "AbonoCuentaCobrar", int(r["IdAbonoCuentaCobrar"])):
                if self.RegistrarAsientoAbonoCxC(int(r["IdAbonoCuentaCobrar"]), id_usuario):
                    creados["abonos_cxc"] += 1

        # 3. Caja Chica rendida
        for r in self.repo._rows(
            f'SELECT "IdSolicitudCajaChica" FROM public."SolicitudCajaChica" WHERE "Estado" = \'RENDIDO\'{filtro_suc} ORDER BY "IdSolicitudCajaChica" ASC;',
            params,
        ):
            if not self.repo.BuscarAsientoIdempotente("CAJA_CHICA", "SolicitudCajaChica", int(r["IdSolicitudCajaChica"])):
                if self.RegistrarAsientoRendicionCajaChica(int(r["IdSolicitudCajaChica"]), id_usuario):
                    creados["caja_chica"] += 1

        # 4. Compras CxP
        for r in self.repo._rows(
            f'SELECT "IdCuentaPagar" FROM public."CuentaPagarProveedor" WHERE 1=1{filtro_suc} ORDER BY "IdCuentaPagar" ASC;',
            params,
        ):
            if not self.repo.BuscarAsientoIdempotente("CXP_COMPRA", "CuentaPagarProveedor", int(r["IdCuentaPagar"])):
                if self.RegistrarAsientoCompraCxP(int(r["IdCuentaPagar"]), id_usuario):
                    creados["compras_cxp"] += 1

        # 5. Pagos CxP
        pag_sql = """
            SELECT pg."IdPagoCuentaPagar"
            FROM public."PagoCuentaPagar" pg
            JOIN public."CuentaPagarProveedor" cp ON cp."IdCuentaPagar" = pg."IdCuentaPagar"
            WHERE 1=1
        """ + (' AND cp."IdSucursal" = :suc' if id_sucursal is not None else "") + ' ORDER BY pg."IdPagoCuentaPagar" ASC;'
        for r in self.repo._rows(pag_sql, params):
            if not self.repo.BuscarAsientoIdempotente("CXP_PAGO", "PagoCuentaPagar", int(r["IdPagoCuentaPagar"])):
                if self.RegistrarAsientoPagoCxP(int(r["IdPagoCuentaPagar"]), id_usuario):
                    creados["pagos_cxp"] += 1

        # 6. Planillas aprobadas
        for r in self.repo._rows(
            f'SELECT "IdPlanilla" FROM public."Planilla" WHERE "Aprobada" = TRUE{filtro_suc} ORDER BY "IdPlanilla" ASC;',
            params,
        ):
            if not self.repo.BuscarAsientoIdempotente("PLANILLA", "Planilla", int(r["IdPlanilla"])):
                if self.RegistrarAsientoPlanilla(int(r["IdPlanilla"]), id_usuario):
                    creados["planillas"] += 1

        # 7. Movimientos directos de Caja (RUTA_COBRO, DISTRIBUIDOR, depósitos, etc.)
        mov_sql = """
            SELECT "IdMovimientoCaja"
            FROM public."MovimientoCaja"
            WHERE "Anulado" = FALSE
              AND (origen_modulo IS NULL OR origen_modulo NOT IN ('NOTA_VENTA', 'CXC_ABONO', 'CAJA_CHICA', 'CXP_PAGO', 'PLANILLA'))
        """ + (' AND "IdSucursal" = :suc' if id_sucursal is not None else "") + ' ORDER BY "IdMovimientoCaja" ASC;'
        for r in self.repo._rows(mov_sql, params):
            if not self.repo.BuscarAsientoIdempotente("CAJA_MOVIMIENTO", "MovimientoCaja", int(r["IdMovimientoCaja"])):
                if self.RegistrarAsientoMovimientoCaja(int(r["IdMovimientoCaja"]), id_usuario):
                    creados["movimientos_caja"] += 1

        total = sum(creados.values())
        self.repo.RegistrarAudit(
            id_usuario, "CONTABILIZAR_HISTORICOS", "AsientoContable", str(total),
            f"Generación histórica automática: {creados}"
        )
        self.db.commit()
        return {"total_creados": total, "detalle": creados}
