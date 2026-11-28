from decimal import Decimal
from typing import List, Optional, Any, Dict
from pydantic import BaseModel, Field
from datetime import datetime, date


class DocumentoEncontrado(BaseModel):
    tipo_documento: str # NOTA_VENTA | CAJA_CHICA | ABONO_CXC | PEDIDO_DISTRIBUIDOR | PLANILLA
    id_registro: int
    codigo: str
    titulo: str
    descripcion: Optional[str] = None
    monto: Decimal = Decimal("0.00")
    fecha: Optional[str] = None
    estado: str
    solicitante_o_cliente: Optional[str] = None
    sucursal: Optional[str] = None
    ruta_acceso: str
    detalles: Optional[Dict[str, Any]] = None


class BuscadorGlobalResponse(BaseModel):
    codigo_buscado: str
    coincidencia_exacta: bool
    total_encontrados: int
    documentos: List[DocumentoEncontrado]


class SaldoBancoItem(BaseModel):
    id_cuenta: int
    nombre_banco: str
    sigla: str
    numero_cuenta: str
    proposito: str
    moneda: str = "BOB"
    saldo_actual: Decimal
    saldo_conciliado: Decimal
    diferencia: Decimal
    fecha_ultima_conciliacion: Optional[str] = None


class AlertaGerencialItem(BaseModel):
    tipo: str # PRECIO_MODIFICADO | NOTA_AJUSTADA | COBRANZA_ALERTA | CAJA_CHICA_PENDIENTE
    mensaje: str
    codigo_referencia: Optional[str] = None
    fecha: str
    severidad: str # INFO | WARNING | DANGER


class KPIsEjecutivosResponse(BaseModel):
    fecha_consulta: str
    ventas_hoy_monto: Decimal
    ventas_hoy_cantidad: int
    cuentas_cobrar_saldo_total: Decimal
    cuentas_cobrar_en_mora: Decimal
    vales_caja_chica_pendientes_cantidad: int
    vales_caja_chica_pendientes_monto: Decimal
    saldos_bancarios_total: Decimal
    bancos: List[SaldoBancoItem]
    alertas: List[AlertaGerencialItem]


class RegistrarFirmaSelloRequest(BaseModel):
    tipo_documento: str
    id_registro_documento: int
    codigo_referencia: Optional[str] = None
    url_foto_firma_sello: Optional[str] = None
    observaciones: Optional[str] = None


class FirmaSelloResponse(BaseModel):
    id_firma: int
    tipo_documento: str
    id_registro_documento: int
    codigo_referencia: Optional[str] = None
    url_foto_firma_sello: Optional[str] = None
    observaciones: Optional[str] = None
    fecha_firma: str
    firmado_por: str


class ConciliarBancoRequest(BaseModel):
    saldo_conciliado: Decimal
    observaciones: Optional[str] = None


class MateriaPrimaItem(BaseModel):
    categoria: str
    cantidad_unidades: int
    peso_o_medida: str
    costo_unitario_estimado: Decimal
    valor_total_estimado: Decimal


class ProductoTerminadoItem(BaseModel):
    producto_nombre: str
    presentacion_codigo: str
    tipo_contenedor: str
    stock_paquetes: Decimal
    precio_referencial: Decimal
    valor_total_estimado: Decimal


class ReporteConsolidadoPlantaResponse(BaseModel):
    fecha_corte: str
    total_valor_inventario_planta: Decimal
    total_materias_primas_valor: Decimal
    total_producto_terminado_valor: Decimal
    materias_primas: List[MateriaPrimaItem]
    producto_terminado: List[ProductoTerminadoItem]
    nota_auditoria: str


class SerieDiariaVentaItem(BaseModel):
    fecha: str
    monto: Decimal = Decimal("0.00")
    cantidad: int = 0


class VentasEjecutivasResumen(BaseModel):
    hoy_monto: Decimal = Decimal("0.00")
    hoy_cantidad: int = 0
    ayer_monto: Decimal = Decimal("0.00")
    variacion_dia_pct: float = 0.0
    mes_actual_monto: Decimal = Decimal("0.00")
    mes_actual_cantidad: int = 0
    mes_anterior_monto: Decimal = Decimal("0.00")
    variacion_mes_pct: float = 0.0
    ticket_promedio: Decimal = Decimal("0.00")
    serie_diaria: List[SerieDiariaVentaItem] = Field(default_factory=list)


class FlujoPeriodoItem(BaseModel):
    ingresos: Decimal = Decimal("0.00")
    egresos: Decimal = Decimal("0.00")
    neto: Decimal = Decimal("0.00")


class FinanzasEjecutivasResumen(BaseModel):
    liquidez_total_bob: Decimal = Decimal("0.00")
    total_bancos_bob: Decimal = Decimal("0.00")
    total_bancos_usd: Decimal = Decimal("0.00")
    saldo_caja_fisica: Decimal = Decimal("0.00")
    caja_abierta: bool = False
    cxc_saldo_total: Decimal = Decimal("0.00")
    cxc_en_mora: Decimal = Decimal("0.00")
    cxc_morosidad_pct: float = 0.0
    cxc_clientes_deuda: int = 0
    cxp_saldo_total: Decimal = Decimal("0.00")
    cxp_vencida: Decimal = Decimal("0.00")
    caja_chica_pendientes_cantidad: int = 0
    caja_chica_pendientes_monto: Decimal = Decimal("0.00")
    flujo_periodo: FlujoPeriodoItem = Field(default_factory=FlujoPeriodoItem)


class LogisticaEjecutivaResumen(BaseModel):
    asignaciones_hoy: int = 0
    rutas_en_curso: int = 0
    rutas_finalizadas: int = 0
    paradas_programadas: int = 0
    paradas_completadas: int = 0
    efectividad_pct: float = 0.0
    cobrado_hoy_ruta: Decimal = Decimal("0.00")
    solicitudes_carga_pendientes: int = 0


class RRHHEjecutivoResumen(BaseModel):
    empleados_activos: int = 0
    asistencias_hoy: int = 0
    masa_salarial_mensual: Decimal = Decimal("0.00")


class PendientesEjecutivosResumen(BaseModel):
    vales_caja_chica: int = 0
    pedidos_distribuidores: int = 0
    documentos_por_firmar: int = 0
    solicitudes_carga: int = 0


class ComparativoSucursalItem(BaseModel):
    id_sucursal: int
    nombre: str
    ventas_mes: Decimal = Decimal("0.00")
    cartera_cxc: Decimal = Decimal("0.00")
    rutas_hoy: int = 0
    caja_actual: Decimal = Decimal("0.00")


class MetaCacheInfo(BaseModel):
    hit: bool = False
    ttl_segundos: int = 60
    generado_en: str


class DashboardEjecutivoResponse(BaseModel):
    fecha_consulta: str
    dias_periodo: int
    id_sucursal: Optional[int] = None
    ventas: VentasEjecutivasResumen
    finanzas: FinanzasEjecutivasResumen
    logistica: LogisticaEjecutivaResumen
    rrhh: RRHHEjecutivoResumen
    pendientes: PendientesEjecutivosResumen
    comparativo_sucursales: List[ComparativoSucursalItem] = Field(default_factory=list)
    bancos: List[SaldoBancoItem] = Field(default_factory=list)
    alertas: List[AlertaGerencialItem] = Field(default_factory=list)
    firmas_recientes: List[FirmaSelloResponse] = Field(default_factory=list)
    meta_cache: MetaCacheInfo
