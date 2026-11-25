"""Registro Central y Desacoplado de Tipos de Reportes Firmables.

Define la configuración, modelos de parámetros, roles autorizados para la creación,
generadores oficiales o provisionales genéricos, y resolución dinámica de slots de firma
desde la matriz de base de datos.
"""
from typing import Callable, Dict, Any, List, Optional, Type
from datetime import date
from pydantic import BaseModel, Field
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Constants.Roles import (
    ROL_OPERADOR,
    ROL_LIDER_INVENTARIO_PRODUCCION,
    ROL_GERENTE_GENERAL,
    ROL_CONTADOR,
    ROL_SUPERVISOR,
    ROL_CHOFER
)
from app.Reportes.LayoutFirmas import SlotFirma, layout_hoja_firmas, layout_pie_documento_corto
from app.Auth.AlcanceSucursal import AlcanceUsuario
from app.Reportes.Plantillas.ProvisionalGenerica import ProvisionalGenericaService
from app.Reportes.Snapshots.GeneradorSnapshot import obtener_constructor_snapshot
from app.Services.Reportes.FlujoCajaReporteService import (
    FlujoCajaReporteService,
    FlujoCajaParametros
)
from app.Services.Reportes.VentaEntregaReporteService import (
    VentaEntregaReporteService,
    VentaEntregaParametros
)


# =============================================================================
# MODELOS PYDANTIC DE PARÁMETROS POR TIPO DE REPORTE
# =============================================================================
class SalidaCargaParametros(BaseModel):
    id_solicitud: Optional[int] = Field(None, description="ID de solicitud de carga")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    fecha: Optional[date] = Field(None, description="Fecha de despacho")
    chofer: Optional[str] = Field(None, description="Nombre o identificador del chofer")
    placa: Optional[str] = Field(None, description="Placa del camión")


class CobroParametros(BaseModel):
    id_abono: Optional[int] = Field(None, description="ID de abono registrado")
    id_cxc: Optional[int] = Field(None, description="ID de cuenta por cobrar")
    monto: float = Field(0.0, description="Monto cobrado en Bs")
    metodo_pago: Optional[str] = Field("Efectivo", description="Método de pago (Efectivo/QR)")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    cliente: Optional[str] = Field(None, description="Razón social o nombre del cliente")
    chofer: Optional[str] = Field(None, description="Chofer recaudador")


class CierreRutaParametros(BaseModel):
    id_ruta: int = Field(..., description="ID de la ruta de distribución")
    fecha_cierre: Optional[date] = Field(None, description="Fecha de cierre")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    total_recaudado: Optional[float] = Field(0.0, description="Total recaudado")
    diferencia: Optional[float] = Field(0.0, description="Diferencia de arqueo")


class SolicitudDespachoParametros(BaseModel):
    id_solicitud: Optional[int] = Field(None, description="ID de la solicitud de carga")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    fecha: Optional[date] = Field(None, description="Fecha programada")


class CajaChicaParametros(BaseModel):
    id_caja: Optional[int] = Field(None, description="ID de caja chica")
    periodo: Optional[str] = Field(None, description="Periodo de rendición")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    fondo_fijo: Optional[float] = Field(500.0, description="Monto del fondo fijo")
    total_gastos: Optional[float] = Field(0.0, description="Total de gastos presentados")
    saldo_disponible: Optional[float] = Field(0.0, description="Saldo disponible")


class PagoTesoreriaParametros(BaseModel):
    nro_comprobante: Optional[str] = Field(None, description="Número de comprobante de egreso")
    beneficiario: Optional[str] = Field(None, description="Beneficiario del pago")
    monto: float = Field(..., description="Importe total pagado en Bs")
    concepto: Optional[str] = Field(None, description="Glosa o justificación contable")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


class ArqueoCajaParametros(BaseModel):
    id_caja: Optional[int] = Field(None, description="ID de caja auditada")
    fecha: Optional[date] = Field(None, description="Fecha del arqueo")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")
    saldo_sistema: Optional[float] = Field(0.0, description="Saldo registrado en sistema")
    saldo_fisico: Optional[float] = Field(0.0, description="Efectivo físico contado")


class ConciliacionBancariaParametros(BaseModel):
    id_cuenta_bancaria: Optional[int] = Field(None, description="ID de cuenta bancaria")
    mes: int = Field(..., ge=1, le=12, description="Mes conciliado")
    anio: int = Field(..., ge=2024, le=2050, description="Año conciliado")
    saldo_banco: Optional[float] = Field(0.0, description="Saldo extracto bancario")
    saldo_libros: Optional[float] = Field(0.0, description="Saldo según libro mayor")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


class CxcParametros(BaseModel):
    fecha_corte: Optional[date] = Field(None, description="Fecha de corte para cartera")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal o consolidado")
    total_vigente: Optional[float] = Field(0.0, description="Total cartera vigente")
    total_vencido: Optional[float] = Field(0.0, description="Total cartera vencida")


class CxpParametros(BaseModel):
    fecha_corte: Optional[date] = Field(None, description="Fecha de corte de obligaciones")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal o consolidado")
    total_deuda: Optional[float] = Field(0.0, description="Total adeudado a proveedores")


class PlanillaParametros(BaseModel):
    mes: int = Field(..., ge=1, le=12, description="Mes del periodo (1-12)")
    anio: int = Field(..., ge=2024, le=2050, description="Año del periodo")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal específica")


class ReporteRrhhParametros(BaseModel):
    fecha_inicio: Optional[date] = Field(None, description="Fecha de inicio")
    fecha_fin: Optional[date] = Field(None, description="Fecha de fin")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


class InventarioBobinaPapelParametros(BaseModel):
    fecha_corte: Optional[date] = Field(None, description="Fecha de corte de stock")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


# =============================================================================
# FACTORY GENERADOR PROVISIONAL GENÉRICO
# =============================================================================
def _crear_generador_provisional(tipo_reporte: str, titulo: str, layout_tipo: str = "HOJA_FIRMAS") -> Callable:
    """Crea una función generadora conforme a la firma esperada por DocumentosFirmablesRouter."""
    def _generador(
        db: Session,
        parametros: Dict[str, Any],
        alcance: AlcanceUsuario,
        codigo_verificacion: str,
        slots: List[SlotFirma],
    ):
        constructor_snap = obtener_constructor_snapshot(tipo_reporte)
        snapshot = constructor_snap(db, parametros) if constructor_snap else {}
        return ProvisionalGenericaService.generar_pdf(
            tipo_reporte=tipo_reporte,
            titulo=titulo,
            parametros=parametros,
            snapshot=snapshot,
            codigo_verificacion=codigo_verificacion,
            slots=slots,
            layout_tipo=layout_tipo,
        )
    return _generador


# =============================================================================
# REGISTRO CENTRAL DE REPORTES
# =============================================================================
REGISTRO_REPORTES: Dict[str, Dict[str, Any]] = {
    # --- LOGÍSTICA ---
    "VENTA_ENTREGA": {
        "generador": VentaEntregaReporteService.generar_pdf,
        "modelo_parametros": VentaEntregaParametros,
        "roles_creadores": [ROL_CHOFER, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR],
        "layout_tipo": "PIE_CORTO",
        "modulo": "Contabilidad",
        "descripcion": "Nota de entrega de mercadería y remisión en ruta",
    },
    "SALIDA_CARGA": {
        "generador": _crear_generador_provisional("SALIDA_CARGA", "Acta de Salida y Despacho de Carga", "HOJA_FIRMAS"),
        "modelo_parametros": SalidaCargaParametros,
        "roles_creadores": [ROL_SUPERVISOR, ROL_CHOFER, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Acta de salida y despacho de carga de camión",
    },
    "COBRO": {
        "generador": _crear_generador_provisional("COBRO", "Recibo Oficial de Cobranza en Ruta", "PIE_CORTO"),
        "modelo_parametros": CobroParametros,
        "roles_creadores": [ROL_CHOFER, ROL_SUPERVISOR, ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "PIE_CORTO",
        "modulo": "Contabilidad",
        "descripcion": "Recibo oficial de cobranza en ruta",
    },
    "CIERRE_RUTA": {
        "generador": _crear_generador_provisional("CIERRE_RUTA", "Acta de Rendición y Cierre de Ruta", "HOJA_FIRMAS"),
        "modelo_parametros": CierreRutaParametros,
        "roles_creadores": [ROL_CHOFER, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Acta de rendición, arqueo y cierre de ruta de distribución",
    },
    "SOLICITUD_DESPACHO": {
        "generador": _crear_generador_provisional("SOLICITUD_DESPACHO", "Orden y Solicitud de Despacho", "HOJA_FIRMAS"),
        "modelo_parametros": SolicitudDespachoParametros,
        "roles_creadores": [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Acta y orden de despacho para carga de camión",
    },

    # --- CONTABILIDAD ---
    "FLUJO_CAJA": {
        "generador": FlujoCajaReporteService.generar_pdf,
        "modelo_parametros": FlujoCajaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Reporte Oficial de Flujo de Caja, Tesorería y Movimientos de Bancos",
    },
    "CAJA_CHICA": {
        "generador": _crear_generador_provisional("CAJA_CHICA", "Rendición de Caja Chica Operativa", "HOJA_FIRMAS"),
        "modelo_parametros": CajaChicaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_SUPERVISOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Rendición y reposición de caja chica operativa",
    },
    "PAGO_TESORERIA": {
        "generador": _crear_generador_provisional("PAGO_TESORERIA", "Comprobante de Egreso de Tesorería", "HOJA_FIRMAS"),
        "modelo_parametros": PagoTesoreriaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Comprobante de pago y egreso de tesorería",
    },
    "ARQUEO_CAJA": {
        "generador": _crear_generador_provisional("ARQUEO_CAJA", "Acta de Arqueo de Caja y Valores", "HOJA_FIRMAS"),
        "modelo_parametros": ArqueoCajaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_SUPERVISOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Acta de arqueo sorpresivo o diario de caja chica",
    },
    "CONCILIACION_BANCARIA": {
        "generador": _crear_generador_provisional("CONCILIACION_BANCARIA", "Acta Mensual de Conciliación Bancaria", "HOJA_FIRMAS"),
        "modelo_parametros": ConciliacionBancariaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Acta mensual de conciliación bancaria y tesorería",
    },
    "CxC": {
        "generador": _crear_generador_provisional("CxC", "Estado Consolidado de Cuentas por Cobrar", "HOJA_FIRMAS"),
        "modelo_parametros": CxcParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Estado consolidado de cuentas por cobrar y cartera",
    },
    "CxP": {
        "generador": _crear_generador_provisional("CxP", "Estado Consolidado de Cuentas por Pagar", "HOJA_FIRMAS"),
        "modelo_parametros": CxpParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Estado consolidado de cuentas por pagar a proveedores",
    },

    # --- RECURSOS HUMANOS ---
    "PLANILLA": {
        "generador": _crear_generador_provisional("PLANILLA", "Planilla Mensual de Sueldos y Aportes", "HOJA_FIRMAS"),
        "modelo_parametros": PlanillaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "RRHH",
        "descripcion": "Planilla mensual de sueldos y aportes de ley",
    },
    "PLANILLA_SUELDOS": {
        "generador": _crear_generador_provisional("PLANILLA_SUELDOS", "Planilla de Sueldos y Salarios", "HOJA_FIRMAS"),
        "modelo_parametros": PlanillaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "RRHH",
        "descripcion": "Planilla mensual de sueldos y aportes de ley",
    },
    "REPORTE_RRHH": {
        "generador": _crear_generador_provisional("REPORTE_RRHH", "Reporte de Asistencia y Personal RRHH", "HOJA_FIRMAS"),
        "modelo_parametros": ReporteRrhhParametros,
        "roles_creadores": [ROL_OPERADOR, ROL_CONTADOR, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "RRHH",
        "descripcion": "Reportes y métricas de personal y asistencia",
    },

    # --- PLANTA (Informativo de solo lectura) ---
    "INVENTARIO_BOBINA_PAPEL": {
        "generador": _crear_generador_provisional("INVENTARIO_BOBINA_PAPEL", "Histórico de Stock de Bobinas de Papel", "HOJA_FIRMAS"),
        "modelo_parametros": InventarioBobinaPapelParametros,
        "roles_creadores": [ROL_LIDER_INVENTARIO_PRODUCCION, ROL_GERENTE_GENERAL],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Planta",
        "descripcion": "Reporte histórico de stock de bobinas de papel",
    },
}


MODULOS_ROLES_PERMITIDOS: Dict[str, List[int]] = {
    "Contabilidad": [ROL_CONTADOR, ROL_GERENTE_GENERAL],
    "RRHH": [ROL_OPERADOR, ROL_CONTADOR, ROL_GERENTE_GENERAL],
    "Logistica": [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CHOFER],
    "Planta": [ROL_LIDER_INVENTARIO_PRODUCCION, ROL_GERENTE_GENERAL],
}


def normalizar_nombre_modulo(modulo: str) -> str:
    mod_norm = (modulo or "").strip().lower()
    for nombre in MODULOS_ROLES_PERMITIDOS:
        if nombre.lower() == mod_norm:
            return nombre
    validos = ", ".join(MODULOS_ROLES_PERMITIDOS.keys())
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail={"codigo": "MODULO_INVALIDO", "mensaje": f"Módulo '{modulo}' no válido. Módulos permitidos: {validos}"}
    )


def validar_acceso_modulo_reporte(modulo: str, id_rol: int, is_admin: bool = False) -> str:
    modulo_norm = normalizar_nombre_modulo(modulo)
    if is_admin:
        return modulo_norm
    roles_ok = MODULOS_ROLES_PERMITIDOS.get(modulo_norm, [])
    if int(id_rol) not in roles_ok:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "codigo": "MODULO_NO_PERMITIDO",
                "mensaje": f"El rol actual no tiene permisos para acceder a los documentos del módulo '{modulo_norm}'."
            }
        )
    return modulo_norm


def obtener_tipos_por_modulo(modulo: str) -> List[str]:
    modulo_norm = normalizar_nombre_modulo(modulo)
    return [k for k, v in REGISTRO_REPORTES.items() if str(v.get("modulo", "")).lower() == modulo_norm.lower()]


def obtener_configuracion_reporte(tipo_reporte: str) -> Dict[str, Any]:
    """Obtiene la configuración del registro para un tipo de reporte (insensible a mayúsculas/minúsculas)."""
    tipo_norm = tipo_reporte.upper().strip()
    key_match = next((k for k in REGISTRO_REPORTES if k.upper() == tipo_norm), None)
    if not key_match:
        tipos_validos = ", ".join(REGISTRO_REPORTES.keys())
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tipo de reporte '{tipo_reporte}' no soportado. Tipos válidos: {tipos_validos}"
        )
    return REGISTRO_REPORTES[key_match]


def resolver_slots_dinamicos(db: Session, tipo_reporte: str) -> List[Dict[str, Any]]:
    """Consulta dinámica de la matriz ReporteTipoFirmante para un tipo de reporte.

    Lanza HTTP 400 si el tipo no tiene firmantes configurados en la BD.
    """
    tipo_norm = tipo_reporte.strip()
    sql = text("""
        SELECT 
            "ClaveSlot",
            "Etiqueta",
            "TipoFirmante",
            "NivelAutenticacion",
            "GrupoOrden",
            "IdRolesPermitidos",
            "RequiereAdmin",
            "Obligatorio",
            "Orden",
            "RequierePermisoExplicito"
        FROM public."ReporteTipoFirmante"
        WHERE "TipoReporte" = :tipo OR UPPER("TipoReporte") = UPPER(:tipo)
        ORDER BY "Orden" ASC, "ClaveSlot" ASC;
    """)
    rows = db.execute(sql, {"tipo": tipo_norm}).mappings().fetchall()

    if not rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"tipo de reporte sin firmantes configurados: '{tipo_reporte}'"
        )

    slots: List[Dict[str, Any]] = []
    for r in rows:
        roles_raw = r["IdRolesPermitidos"]
        roles_list: List[int] = []
        if isinstance(roles_raw, list):
            roles_list = [int(x) for x in roles_raw]
        elif isinstance(roles_raw, (set, tuple)):
            roles_list = [int(x) for x in roles_raw]

        slots.append({
            "clave": str(r["ClaveSlot"]).upper(),
            "etiqueta": str(r["Etiqueta"]),
            "tipo_firmante": str(r["TipoFirmante"]),
            "nivel_autenticacion": str(r["NivelAutenticacion"]),
            "grupo_orden": int(r["GrupoOrden"]),
            "roles_permitidos": roles_list,
            "requiere_admin": bool(r["RequiereAdmin"]),
            "obligatorio": bool(r["Obligatorio"]),
            "orden": int(r["Orden"]),
            "requiere_permiso_explicito": bool(r.get("RequierePermisoExplicito", False))
        })

    return slots


def construir_slots_geometria(
    slots_db: List[Dict[str, Any]],
    layout_tipo: str = "HOJA_FIRMAS",
    pagina: int = 1
) -> List[SlotFirma]:
    """Convierte la especificación de negocio en geometría concreta SlotFirma."""
    if layout_tipo == "PIE_CORTO":
        return layout_pie_documento_corto(slots_db, pagina=pagina)
    return layout_hoja_firmas(slots_db, pagina=pagina)
