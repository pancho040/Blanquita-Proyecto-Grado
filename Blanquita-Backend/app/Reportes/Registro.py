"""Registro Central y Desacoplado de Tipos de Reportes Firmables.

Define la configuración, modelos de parámetros, roles autorizados para la creación,
y resolución dinámica de slots de firma desde la matriz de base de datos.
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
from app.Reportes.LayoutFirmas import SlotFirma, layout_hoja_firmas
from app.Services.Reportes.FlujoCajaReporteService import (
    FlujoCajaReporteService,
    FlujoCajaParametros
)


class PlanillaParametros(BaseModel):
    """Parámetros para la generación de la planilla de sueldos."""
    mes: int = Field(..., ge=1, le=12, description="Mes del periodo (1-12)")
    anio: int = Field(..., ge=2024, le=2050, description="Año del periodo")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal específica")


class ReporteRrhhParametros(BaseModel):
    """Parámetros para reportes de personal y asistencia."""
    fecha_inicio: Optional[date] = Field(None, description="Fecha de inicio")
    fecha_fin: Optional[date] = Field(None, description="Fecha de fin")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


class CierreRutaParametros(BaseModel):
    """Parámetros para acta de cierre y liquidación de ruta."""
    id_ruta: int = Field(..., description="ID de la ruta de distribución")
    fecha_cierre: Optional[date] = Field(None, description="Fecha de cierre")


class VentaEntregaParametros(BaseModel):
    """Parámetros para nota de entrega de mercadería y remisión."""
    id_pedido: Optional[int] = Field(None, description="ID del pedido o nota de entrega")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


class SolicitudDespachoParametros(BaseModel):
    """Parámetros para acta y orden de despacho para carga de camión."""
    id_solicitud: Optional[int] = Field(None, description="ID de la solicitud de carga")
    id_sucursal: Optional[int] = Field(None, description="ID de sucursal")


REGISTRO_REPORTES: Dict[str, Dict[str, Any]] = {
    "FLUJO_CAJA": {
        "generador": FlujoCajaReporteService.generar_pdf,
        "modelo_parametros": FlujoCajaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],  # [4, 3]
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Contabilidad",
        "descripcion": "Reporte Oficial de Flujo de Caja, Tesorería y Movimientos de Bancos",
    },
    "PLANILLA": {
        "generador": None,  # Módulo habilitado para firma en fase posterior
        "modelo_parametros": PlanillaParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],  # [4, 3]
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "RRHH",
        "descripcion": "Planilla mensual de sueldos y aportes de ley",
    },
    "REPORTE_RRHH": {
        "generador": None,
        "modelo_parametros": ReporteRrhhParametros,
        "roles_creadores": [ROL_CONTADOR, ROL_GERENTE_GENERAL],  # [4, 3]
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "RRHH",
        "descripcion": "Reportes y métricas de personal y asistencia",
    },
    "CIERRE_RUTA": {
        "generador": None,
        "modelo_parametros": CierreRutaParametros,
        "roles_creadores": [ROL_SUPERVISOR, ROL_GERENTE_GENERAL],  # [5, 3]
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Acta de rendición, arqueo y cierre de ruta de distribución",
    },
    "VENTA_ENTREGA": {
        "generador": FlujoCajaReporteService.generar_pdf,
        "modelo_parametros": VentaEntregaParametros,
        "roles_creadores": [ROL_CHOFER, ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Nota de entrega de mercadería y remisión",
    },
    "SOLICITUD_DESPACHO": {
        "generador": FlujoCajaReporteService.generar_pdf,
        "modelo_parametros": SolicitudDespachoParametros,
        "roles_creadores": [ROL_SUPERVISOR, ROL_GERENTE_GENERAL, ROL_CONTADOR],
        "layout_tipo": "HOJA_FIRMAS",
        "modulo": "Logistica",
        "descripcion": "Acta y orden de despacho para carga de camión",
    },
}


def obtener_configuracion_reporte(tipo_reporte: str) -> Dict[str, Any]:
    """Obtiene la configuración del registro para un tipo de reporte."""
    tipo_norm = tipo_reporte.upper().strip()
    if tipo_norm not in REGISTRO_REPORTES:
        tipos_validos = ", ".join(REGISTRO_REPORTES.keys())
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tipo de reporte '{tipo_reporte}' no soportado. Tipos válidos: {tipos_validos}"
        )
    return REGISTRO_REPORTES[tipo_norm]


def resolver_slots_dinamicos(db: Session, tipo_reporte: str) -> List[Dict[str, Any]]:
    """Consulta dinámica de la matriz ReporteTipoFirmante para un tipo de reporte.

    Lanza HTTP 400 si el tipo no tiene firmantes configurados en la BD.
    """
    tipo_norm = tipo_reporte.upper().strip()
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
            "Orden"
        FROM public."ReporteTipoFirmante"
        WHERE "TipoReporte" = :tipo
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
            "orden": int(r["Orden"])
        })

    return slots


def construir_slots_geometria(
    slots_db: List[Dict[str, Any]],
    layout_tipo: str = "HOJA_FIRMAS",
    pagina: int = 1
) -> List[SlotFirma]:
    """Convierte la especificación de negocio en geometría concreta SlotFirma."""
    # Usamos layout_hoja_firmas de LayoutFirmas.py
    return layout_hoja_firmas(slots_db, pagina=pagina)
