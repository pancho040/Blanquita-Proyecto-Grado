from typing import Optional, List
from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session
from datetime import date

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR, ROL_AGENTE_REPARTO
from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Models.Contabilidad.CuentasCobrarModel import (
    NotaVentaCrear, NotaVentaAjustarKevin, NotaVentaResponse,
    CuentaCobrarResponse, AbonoCuentaCobrarCrear, AbonoCuentaCobrarResponse,
    CierreTurnoChoferRequest, CierreTurnoResponse, PlanillaAbonosMasivosRequest,
    ResumenCarteraCliente
)

CuentasCobrarRouter = APIRouter(prefix="/cxc", tags=["Contabilidad - Cuentas por Cobrar y Notas de Venta"])

PERMISOS_CXC = [ROL_CONTADOR, ROL_GERENTE_GENERAL]
PERMISOS_CXC_LECTURA = [ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR]
PERMISOS_VENTA_Y_REPARTO = [ROL_CONTADOR, ROL_GERENTE_GENERAL, ROL_SUPERVISOR, ROL_AGENTE_REPARTO]


# --- Notas de Venta por Camión / Despacho ---
@CuentasCobrarRouter.get("/notas-venta")
def listar_notas_venta(
    id_cliente: Optional[int] = Query(None),
    id_chofer: Optional[int] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    destino: Optional[str] = Query(None),
    fecha_desde: Optional[date] = Query(None),
    fecha_hasta: Optional[date] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    estado_pago: Optional[str] = Query(None),
    busqueda: str = Query(""),
    limit: int = Query(25),
    offset: int = Query(0),
    page: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC_LECTURA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if page is not None and page > 0:
        offset = (page - 1) * limit

    f_ini = fecha_desde or fecha_inicio
    f_fin = fecha_hasta or fecha_fin
    sid_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else id_sucursal
    notas = CuentasCobrarService(db).ListarNotasVenta(
        id_cliente=id_cliente,
        id_chofer=id_chofer,
        destino=destino,
        fecha_inicio=f_ini,
        fecha_fin=f_fin,
        busqueda=busqueda,
        estado_pago=estado_pago,
        limit=limit,
        offset=offset,
        id_sucursal=sid_filtro
    )
    
    total_notas = notas[0]["total_count"] if notas and "total_count" in notas[0] else len(notas)

    # Adaptar campos para compatibilidad con la interfaz
    resultado_notas = []
    for n in notas:
        saldo = float(n.get("SaldoPendiente") or 0.0)
        tot = float(n.get("ImporteNeto") or n.get("TotalVentaBruto") or 0.0)
        estado_cobranza = str(n.get("EstadoCobranza") or "").strip().upper()
        if estado_cobranza in ("ANULADO", "ANULADA"):
            est = "Anulado"
        elif saldo <= 0.01:
            est = "Pagado"
        elif saldo < (tot - 0.01):
            est = "Parcial"
        else:
            est = "Pendiente"
        cond = "Crédito" if saldo > 0.01 else "Contado"

        n["NumeroNota"] = n.get("NumeroNotaVenta")
        n["FechaEmision"] = n.get("FechaVenta")
        n["RazonSocial"] = n.get("ClienteNombre") or n.get("ClienteNombreLibre") or "Cliente Ocasional"
        n["Ciudad"] = n.get("DestinoDepartamento")
        n["NumeroCamion"] = str(n.get("CantidadCamiones", 1))
        n["Placa"] = n.get("PlacaCamion")
        n["FleteChofer"] = 0.0
        n["CondicionVenta"] = cond
        n["TotalNeto"] = tot
        n["SaldoPendiente"] = saldo
        n["EstadoPago"] = est
        n["MetodoPago"] = TesoreriaService.normalizar_metodo_pago(n.get("MetodoPago"))
        resultado_notas.append(n)

    return {
        "items": resultado_notas,
        "total": total_notas,
        "limit": limit,
        "offset": offset,
        "page": (offset // limit) + 1 if limit > 0 else 1,
        "total_paginas": (total_notas + limit - 1) // limit if limit > 0 else 1
    }

@CuentasCobrarRouter.get("/notas-venta/{id_nota}")
def obtener_nota_venta(
    id_nota: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC_LECTURA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    n = CuentasCobrarService(db).ObtenerNotaVentaDetalle(id_nota)
    if not n:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")
    # Regla OWASP / Mínima revelación: 404 defensivo si pertenece a otra sucursal
    alcance.validar_recurso(n.get("IdSucursal"), nombre_recurso="nota de venta", responder_404=True)
    n["NumeroNota"] = n.get("NumeroNotaVenta")
    n["TotalNeto"] = float(n.get("ImporteNeto") or n.get("TotalVentaBruto") or 0.0)
    n["SaldoPendiente"] = float(n.get("SaldoPendiente") or 0.0)
    n["CondicionVenta"] = "Crédito" if n["SaldoPendiente"] > 0 else "Contado"
    n["Cliente"] = {
        "RazonSocial": n.get("ClienteNombre") or n.get("ClienteNombreLibre") or "Cliente Ocasional",
        "Ciudad": n.get("DestinoDepartamento") or "Sucre"
    }

    detalles_normalizados = []
    for d in n.get("Detalles", []):
        item = dict(d)
        item["IdDetalleNota"] = item.get("IdDetalleNotaVenta") or item.get("IdDetalleNota")
        item["Presentacion"] = item.get("NombreProducto") or item.get("Presentacion") or "Producto"
        item["PaquetesEntregados"] = item.get("Cantidad") if item.get("Cantidad") is not None else item.get("PaquetesEntregados")
        detalles_normalizados.append(item)
    n["Detalles"] = detalles_normalizados
    return n

@CuentasCobrarRouter.post("/notas-venta")
def crear_nota_venta(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_VENTA_Y_REPARTO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    # Regla de Oro de Escritura en Backend: 400 en consolidado sin sede, 403 si sede cruzada
    sid_operacion = alcance.validar_escritura(dto.get("id_sucursal") or dto.get("IdSucursal"))

    num_nota = dto.get("numero_nota") or dto.get("NumeroNotaVenta", "NV-000")
    total = float(dto.get("total_neto") or dto.get("TotalVentaBruto") or dto.get("subtotal") or 0.0)
    
    id_cli_raw = dto.get("id_cliente") if dto.get("id_cliente") is not None else dto.get("IdCliente")
    try:
        id_cli = int(id_cli_raw) if id_cli_raw not in (None, "", "null", 0) else None
    except (ValueError, TypeError):
        id_cli = None

    detalles = []
    for d in dto.get("detalles", []):
        detalles.append({
            "IdPresentacion": d.get("presentacion_id") or d.get("IdPresentacion"),
            "NombreProducto": d.get("presentacion") or d.get("NombreProducto", "Papel"),
            "Cantidad": float(d.get("paquetes_entregados") or d.get("Cantidad", 1)),
            "PrecioUnitario": float(d.get("precio_unitario") or d.get("PrecioUnitario", 0)),
            "Subtotal": float(d.get("subtotal") or 0),
            "EsBonificacionBandeo": bool(d.get("es_bonificacion_bandeo") or d.get("EsBonificacionBandeo", False))
        })

    id_chofer_asignado = dto.get("id_chofer") or dto.get("IdChofer")
    if not id_chofer_asignado and usuario.get("IdRol") == ROL_AGENTE_REPARTO:
        id_chofer_asignado = usuario["IdUsuario"]

    nv = NotaVentaCrear(
        NumeroNotaVenta=num_nota,
        NumeroNotaEntrega=dto.get("numero_entrega") or dto.get("NumeroNotaEntrega"),
        IdCliente=id_cli,
        ClienteNombreLibre=dto.get("cliente_nombre_libre") or dto.get("ClienteNombreLibre"),
        DestinoDepartamento=dto.get("destino_departamento") or dto.get("DestinoDepartamento") or "Sucre",
        IdChofer=id_chofer_asignado,
        Chofer=dto.get("chofer") or usuario.get("NombreCompleto"),
        PlacaCamion=dto.get("placa") or dto.get("PlacaCamion"),
        TotalVentaBruto=total,
        ImporteNeto=float(dto.get("importe_neto") or total),
        EsCredito=dto.get("condicion_venta") == "Crédito" or bool(dto.get("es_credito")),
        IdSucursal=sid_operacion,
        MetodoPago=dto.get("metodo_pago") or dto.get("MetodoPago") or "Efectivo",
        MontoEfectivo=float(dto.get("monto_efectivo") or dto.get("MontoEfectivo") or 0.0),
        MontoQR=float(dto.get("monto_qr") or dto.get("MontoQR") or 0.0),
        MontoCredito=float(dto.get("monto_credito") or dto.get("MontoCredito") or 0.0),
        ComprobanteQRArchivoId=dto.get("comprobante_qr_archivo_id") or dto.get("ComprobanteQRArchivoId"),
        FirmaDigitalUrl=dto.get("firma_digital_url") or dto.get("FirmaDigitalUrl"),
        FirmaNombre=dto.get("firma_nombre") or dto.get("FirmaNombre"),
        FirmaCi=dto.get("firma_ci") or dto.get("FirmaCi"),
        Observacion=dto.get("observaciones") or dto.get("Observacion"),
        Detalles=detalles
    )

    # Normalización contable de montos según condición de venta y método de pago
    if not nv.EsCredito and nv.MontoEfectivo == 0.0 and nv.MontoQR == 0.0:
        if str(nv.MetodoPago).upper() == "QR":
            nv.MontoQR = nv.ImporteNeto
        else:
            nv.MontoEfectivo = nv.ImporteNeto
    elif nv.EsCredito and nv.MontoCredito == 0.0:
        nv.MontoCredito = nv.ImporteNeto

    return CuentasCobrarService(db).CrearNotaVenta(nv, usuario["IdUsuario"])

class AnularNotaVentaRequest(BaseModel):
    motivo: str = Field(..., min_length=3, description="Motivo de la anulación")


class AnularNotasVentaMasivoRequest(BaseModel):
    ids_notas: List[int] = Field(..., min_items=1, description="Lista de IDs de notas a anular")
    motivo: str = Field(..., min_length=3, description="Motivo de la anulación en lote")


@CuentasCobrarRouter.put("/notas-venta/{id_nota}/ajuste-kevin")
def ajustar_nota_venta_kevin(
    id_nota: int,
    dto: NotaVentaAjustarKevin,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Permite a Supervisión o Administrador ajustar importes de una nota con notificación al chofer."""
    n = CuentasCobrarService(db).ObtenerNotaVentaDetalle(id_nota)
    if not n:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")
    alcance.validar_recurso(n.get("IdSucursal"), nombre_recurso="nota de venta", responder_404=True)
    return CuentasCobrarService(db).AjustarNotaVentaKevin(id_nota, dto, usuario["IdUsuario"])


@CuentasCobrarRouter.post("/notas-venta/{id_nota}/anular")
def anular_nota_venta(
    id_nota: int,
    payload: AnularNotaVentaRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anula una Nota de Venta individual si no está bloqueada por documento firmable activo."""
    n = CuentasCobrarService(db).ObtenerNotaVentaDetalle(id_nota)
    if not n:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nota de venta no encontrada")
    alcance.validar_recurso(n.get("IdSucursal"), nombre_recurso="nota de venta", responder_404=True)
    return CuentasCobrarService(db).AnularNotaVenta(id_nota, payload.motivo, usuario["IdUsuario"])


@CuentasCobrarRouter.post("/notas-venta/anular-masivo")
def anular_notas_venta_masivo(
    payload: AnularNotasVentaMasivoRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anula en lote múltiples Notas de Venta verificando que ninguna esté bloqueada por firma."""
    for id_n in payload.ids_notas:
        n = CuentasCobrarService(db).ObtenerNotaVentaDetalle(id_n)
        if n:
            alcance.validar_recurso(n.get("IdSucursal"), nombre_recurso="nota de venta", responder_404=True)
    return CuentasCobrarService(db).AnularNotasVentaMasivo(payload.ids_notas, payload.motivo, usuario["IdUsuario"])

@CuentasCobrarRouter.post("/chofer/cierre-turno")
def cierre_turno_chofer(
    dto: CierreTurnoChoferRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_VENTA_Y_REPARTO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Cierre de turno diario: comparativa stock cargado vs vendido vs devuelto y liquidación de mermas/faltantes."""
    sql = text('SELECT r."IdSucursal" FROM "AsignacionRuta" ar JOIN "RutaDistribucion" r ON ar."IdRutaDistribucion" = r."IdRutaDistribucion" WHERE ar."IdAsignacionRuta" = :id')
    row = db.execute(sql, {"id": dto.IdAsignacionRuta}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asignación de ruta no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="asignación de ruta", responder_404=True)
    return CuentasCobrarService(db).ProcesarCierreTurnoChofer(dto, usuario["IdUsuario"])

@CuentasCobrarRouter.post("/abonos/chofer")
def registrar_abono_chofer(
    dto: AbonoCuentaCobrarCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_VENTA_Y_REPARTO)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """El chofer registra un cobro en calle. Si es QR, la foto es obligatoria. Nace PENDIENTE_APROBACION."""
    cxc = CuentasCobrarService(db).ObtenerCuentaCobrarDetalle(dto.IdCuentaCobrar)
    if not cxc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    alcance.validar_recurso(cxc.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    return CuentasCobrarService(db).RegistrarAbonoChofer(dto, usuario["IdUsuario"])

@CuentasCobrarRouter.get("/comprobantes/{id_comprobante}/imagen")
def obtener_imagen_comprobante(
    id_comprobante: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal),
):
    """Sirve la imagen de un comprobante (Supabase Storage privado o Cloudinary) sin exponer claves."""
    import httpx
    from fastapi.responses import Response, RedirectResponse
    from app.Services.Common.FileStorageService import FileStorageService

    row = db.execute(
        text("""
            SELECT "UrlArchivo", "StorageProvider", "StoragePath", "Formato"
            FROM public."ComprobanteArchivo"
            WHERE "IdComprobante" = :cid
            LIMIT 1
        """),
        {"cid": id_comprobante},
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comprobante no encontrado.")

    url_archivo = str(row.get("UrlArchivo") or "")
    provider = str(row.get("StorageProvider") or "").lower()
    storage_path = str(row.get("StoragePath") or "").strip()
    formato = str(row.get("Formato") or "JPEG").upper()
    mime = "image/png" if formato == "PNG" else ("image/webp" if formato == "WEBP" else "image/jpeg")

    if url_archivo.startswith(("http://", "https://")) and provider != "supabase":
        return RedirectResponse(url=url_archivo)

    if not storage_path and "/comprobantes-privados/" in url_archivo:
        storage_path = url_archivo.split("/comprobantes-privados/", 1)[1]

    if storage_path:
        signed_url = FileStorageService.generar_url_firmada(storage_path, duracion_segundos=600)
        if signed_url and signed_url.startswith(("http://", "https://")):
            try:
                with httpx.Client(timeout=15.0) as client:
                    r = client.get(signed_url)
                    if r.status_code == 200:
                        ct = r.headers.get("content-type") or mime
                        return Response(
                            content=r.content,
                            media_type=ct,
                            headers={"Cache-Control": "private, max-age=300"},
                        )
            except Exception:
                pass

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="No se pudo cargar la imagen del comprobante. Contacta a soporte.",
    )


@CuentasCobrarRouter.get("/abonos/pendientes")
def listar_abonos_pendientes(
    id_cliente: Optional[int] = Query(None),
    id_chofer: Optional[int] = Query(None),
    metodo_pago: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Bandeja de verificación de abonos QR / Transferencia y cobros en ruta pendientes de conciliación."""
    return CuentasCobrarService(db).ListarAbonosPendientes(
        id_sucursal=alcance.sucursal_efectiva,
        id_cliente=id_cliente,
        id_chofer=id_chofer,
        metodo_pago=metodo_pago,
    )

@CuentasCobrarRouter.post("/abonos/directo")
def registrar_abono_directo(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Registra un abono aprobado directamente por Contador o Gerente con impacto automático en Caja y PlanPago."""
    id_cxc_raw = dto.get("id_cuenta_cobrar") or dto.get("IdCuentaCobrar")
    if not id_cxc_raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Debe especificar id_cuenta_cobrar.")
    id_cxc = int(id_cxc_raw)
    c = CuentasCobrarService(db).ObtenerCuentaCobrarDetalle(id_cxc)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    nombre_aprobador = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    return CuentasCobrarService(db).RegistrarAbonoDirecto(dto, usuario["IdUsuario"], usuario_nombre=nombre_aprobador)

@CuentasCobrarRouter.put("/abonos/{id_abono}/resolver")
@CuentasCobrarRouter.post("/abonos/{id_abono}/resolver-gerencia")
def resolver_abono_kevin(
    id_abono: int,
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Contabilidad aprueba o rechaza el cobro. Al aprobar, descuenta saldo, actualiza PlanPago e impacta MovimientoCaja."""
    sql = text('SELECT COALESCE(cxc."IdSucursal", c."IdSucursal", 1) FROM "AbonoCuentaCobrar" a JOIN "CuentaCobrar" cxc ON a."IdCuentaCobrar" = cxc."IdCuentaCobrar" LEFT JOIN "Cliente" c ON cxc."IdCliente" = c."IdCliente" WHERE a."IdAbonoCuentaCobrar" = :id')
    row = db.execute(sql, {"id": id_abono}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Abono no encontrado")
    alcance.validar_recurso(row[0], nombre_recurso="abono", responder_404=True)
    aprobado = bool(dto.get("aprobado", False))
    obs = str(dto.get("observacion", ""))
    nombre_aprobador = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    return CuentasCobrarService(db).ResolverAbonoKevin(
        id_abono, aprobado, usuario["IdUsuario"], obs, aprobador_nombre=nombre_aprobador
    )

@CuentasCobrarRouter.post("/abonos/masivos")
def procesar_abonos_masivos(
    dto: PlanillaAbonosMasivosRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Conciliación bancaria masiva por planilla Excel para cadenas de clientes."""
    for item in dto.Abonos:
        if item.IdCuentaCobrar:
            c = CuentasCobrarService(db).ObtenerCuentaCobrarDetalle(item.IdCuentaCobrar)
            if c:
                alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    nombre_aprobador = f"{usuario.get('PrimerNombre', '')} {usuario.get('ApellidoPaterno', '')}".strip() or None
    return CuentasCobrarService(db).ProcesarAbonosMasivos(dto, usuario["IdUsuario"], aprobador_nombre=nombre_aprobador)


# --- Cuentas por Cobrar a Clientes ---
@CuentasCobrarRouter.get("/cuentas")
def listar_cuentas_cobrar(
    id_cliente: Optional[int] = Query(None),
    id_chofer: Optional[int] = Query(None),
    fecha_desde: Optional[date] = Query(None),
    fecha_hasta: Optional[date] = Query(None),
    id_estado: Optional[str] = Query(None),
    busqueda: Optional[str] = Query(None),
    solo_con_saldo: bool = Query(False),
    solo_vencidas: bool = Query(False),
    limit: int = Query(25),
    offset: int = Query(0),
    page: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if page is not None and page > 0:
        offset = (page - 1) * limit

    # Mapeo flexible de estado (int o nombre) para evitar errores 422
    id_estado_int = None
    if id_estado is not None and str(id_estado).strip() != "" and str(id_estado).upper() != "TODOS":
        mapa_estados = {"pendiente": 1, "parcial": 2, "pagada": 3, "pagado": 3}
        val_str = str(id_estado).strip().lower()
        if val_str in mapa_estados:
            id_estado_int = mapa_estados[val_str]
        else:
            try:
                id_estado_int = int(val_str)
            except ValueError:
                id_estado_int = None

    cxc_srv = CuentasCobrarService(db)
    dias_bloqueo = cxc_srv.repo.ObtenerDiasBloqueoMora()
    cuentas = cxc_srv.ListarCuentasCobrar(
        id_cliente=id_cliente,
        id_chofer=id_chofer,
        fecha_desde=fecha_desde,
        fecha_hasta=fecha_hasta,
        id_estado=id_estado_int,
        solo_con_saldo=solo_con_saldo,
        solo_vencidas=solo_vencidas,
        busqueda=busqueda,
        limit=limit,
        offset=offset,
        id_sucursal=alcance.sucursal_efectiva
    )
    
    total_registros = cuentas[0]["total_count"] if cuentas and "total_count" in cuentas[0] else len(cuentas)

    resultado = []
    for c in cuentas:
        monto_total = float(c.get("MontoTotal") or 0.0)
        saldo_pendiente = float(c.get("SaldoPendiente") or 0.0)
        dias_mora = int(c.get("DiasMora") or 0)
        es_vencida = (saldo_pendiente > 0.01 and dias_mora > dias_bloqueo)
        est = "Pagada" if saldo_pendiente <= 0.01 else ("Parcial" if saldo_pendiente < (monto_total - 0.01) else "Pendiente")

        c["MontoTotal"] = monto_total
        c["SaldoPendiente"] = saldo_pendiente
        c["DiasMora"] = dias_mora
        c["DiasBloqueoMora"] = dias_bloqueo
        c["RazonSocial"] = c.get("RazonSocialCliente")
        c["Ciudad"] = c.get("CiudadDestino", "Sucre")
        c["NumeroNota"] = c.get("NumeroNotaVenta") or f"NV-{c.get('IdNotaVenta', c.get('IdCuentaCobrar'))}"
        c["EsVencida"] = es_vencida
        c["Estado"] = est

        resultado.append(c)

    return {
        "items": resultado,
        "total": total_registros,
        "limit": limit,
        "offset": offset,
        "page": (offset // limit) + 1 if limit > 0 else 1,
        "total_paginas": (total_registros + limit - 1) // limit if limit > 0 else 1
    }


@CuentasCobrarRouter.get("/cuentas/{id_cuenta}/plan-pagos")
def obtener_plan_pagos_cuenta(
    id_cuenta: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC_LECTURA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Lista las cuotas del plan de pagos de una Cuenta por Cobrar."""
    srv = CuentasCobrarService(db)
    c = srv.repo.ObtenerCuentaCobrarPorId(id_cuenta)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    return {
        "id_cuenta_cobrar": id_cuenta,
        "saldo_pendiente": float(c.get("SaldoPendiente") or 0.0),
        "plan_pagos": srv.ObtenerPlanPagos(id_cuenta),
    }


@CuentasCobrarRouter.post("/cuentas/{id_cuenta}/plan-pagos")
def generar_plan_pagos_cuenta(
    id_cuenta: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Genera o regenera el plan de pagos en cuotas invocando public.fn_generar_plan_pagos."""
    srv = CuentasCobrarService(db)
    c = srv.repo.ObtenerCuentaCobrarPorId(id_cuenta)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)

    cuotas = int(dto.get("cuotas") or dto.get("numero_cuotas") or 1)
    plazo_dias = int(dto.get("plazo_dias") or dto.get("plazo") or 15)
    saldo = dto.get("saldo")
    fecha_base_raw = dto.get("fecha_base")
    fecha_base = date.fromisoformat(str(fecha_base_raw)[:10]) if fecha_base_raw else None
    return srv.GenerarPlanPagos(
        id_cxc=id_cuenta,
        cuotas=cuotas,
        plazo_dias=plazo_dias,
        fecha_base=fecha_base,
        saldo=float(saldo) if saldo is not None else None,
    )

@CuentasCobrarRouter.post("/cuentas")
def crear_cuenta_cobrar_manual(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Permite registrar manualmente una Cuenta por Cobrar desde el módulo web."""
    sid = alcance.validar_escritura(dto.get("id_sucursal") or dto.get("IdSucursal"))
    dto["IdSucursal"] = sid
    dto["id_sucursal"] = sid
    return CuentasCobrarService(db).CrearCuentaCobrarManual(dto, usuario["IdUsuario"])

@CuentasCobrarRouter.get("/cuentas/{id_cxc}")
def obtener_cuenta_cobrar(
    id_cxc: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    c = CuentasCobrarService(db).ObtenerCuentaCobrarDetalle(id_cxc)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    # Regla OWASP / Mínima revelación: 404 defensivo si pertenece a otra sucursal
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    c["Cliente"] = {"RazonSocial": c.get("RazonSocialCliente"), "Ciudad": c.get("CiudadDestino")}
    for ab in c.get("Abonos", []):
        ab["IdAbono"] = ab.get("IdAbonoCuentaCobrar")
        ab["NumeroDeposito"] = ab.get("NumeroReferencia")
        ab["MontoAbono"] = ab.get("MontoAbonado")
    return c

@CuentasCobrarRouter.post("/abonos")
def registrar_abono(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    id_cxc = int(dto.get("id_cuenta_cobrar") or dto.get("IdCuentaCobrar"))
    c = CuentasCobrarService(db).ObtenerCuentaCobrarDetalle(id_cxc)
    if not c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Cuenta por cobrar no encontrada")
    alcance.validar_recurso(c.get("IdSucursal"), nombre_recurso="cuenta por cobrar", responder_404=True)
    abono_dto = AbonoCuentaCobrarCrear(
        IdCuentaCobrar=id_cxc,
        MontoAbonado=float(dto.get("monto_abono") or dto.get("MontoAbonado")),
        IdCuentaBancaria=dto.get("id_cuenta_bancaria"),
        NumeroReferencia=dto.get("numero_deposito") or dto.get("NumeroReferencia"),
        Depositante=dto.get("depositante"),
        MontoDolares=float(dto.get("monto_dolares") or 0.0),
        TipoCambio=float(dto.get("tipo_cambio") or 1.0),
        Observacion=dto.get("observaciones")
    )
    return CuentasCobrarService(db).RegistrarAbono(abono_dto, usuario["IdUsuario"])

@CuentasCobrarRouter.get("/cartera-resumen")
@CuentasCobrarRouter.get("/resumen-cartera")
def obtener_resumen_cartera(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    srv = CuentasCobrarService(db)
    dias_bloqueo = srv.repo.ObtenerDiasBloqueoMora()
    rows = srv.ObtenerResumenCartera(alcance.sucursal_efectiva)
    total_por_cobrar = sum(float(r.get("SaldoPorCobrar", 0)) for r in rows)
    total_despachado = sum(float(r.get("MontoDespachoTotal", 0)) for r in rows)
    total_abonado = sum(float(r.get("TotalDepositos", 0)) for r in rows)
    vencida = sum(float(r.get("SaldoPorCobrar", 0)) for r in rows if float(r.get("DiasMoraPromedio", 0)) > dias_bloqueo)
    clientes_mora = sum(1 for r in rows if float(r.get("DiasMoraPromedio", 0)) > dias_bloqueo and float(r.get("SaldoPorCobrar", 0)) > 0)

    return {
        "TotalPorCobrar": total_por_cobrar,
        "TotalDespachado": total_despachado,
        "TotalAbonado": total_abonado,
        "CarteraVigente": total_por_cobrar - vencida,
        "CarteraVencida": vencida,
        "ClientesEnMora": clientes_mora,
        "DiasBloqueoMora": dias_bloqueo,
        "TotalCuentasActivas": len(rows),
        "Clientes": rows
    }

@CuentasCobrarRouter.get("/clientes")
def listar_clientes_cxc(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC_LECTURA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    where = ""
    params = {}
    if alcance.sucursal_efectiva:
        where = 'WHERE "IdSucursal" = :id_s'
        params["id_s"] = alcance.sucursal_efectiva
    sql = f'SELECT "IdCliente", "RazonSocial", "NombreComercial", "NitCi", "CiudadDestino" as "Ciudad", "IdSucursal" FROM "Cliente" {where} ORDER BY "RazonSocial" ASC;'
    return CuentasCobrarService(db).repo.caller.LlamarFuncion(sql, params)

@CuentasCobrarRouter.get("/clientes/{id_cliente}/estado-credito")
def verificar_estado_credito_cliente(
    id_cliente: int,
    nuevo_monto: float = Query(0.0),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC_LECTURA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consulta si un cliente está bloqueado para venta a crédito por mora o límite de crédito."""
    sql = 'SELECT "IdSucursal" FROM "Cliente" WHERE "IdCliente" = :id_c;'
    cli = db.execute(text(sql), {"id_c": id_cliente}).fetchone()
    if cli:
        alcance.validar_recurso(cli[0], nombre_recurso="cliente", responder_404=True)
    return CuentasCobrarService(db).VerificarEstadoCredito(id_cliente, nuevo_monto)

@CuentasCobrarRouter.post("/clientes/{id_cliente}/recordatorio-mora")
def registrar_recordatorio_mora(
    id_cliente: int,
    dto: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_CXC)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Registra en el log de auditoría el recordatorio de mora enviado al cliente."""
    from sqlalchemy import text
    sql_c = 'SELECT "IdSucursal" FROM "Cliente" WHERE "IdCliente" = :id_c;'
    cli = db.execute(text(sql_c), {"id_c": id_cliente}).fetchone()
    if cli:
        alcance.validar_recurso(cli[0], nombre_recurso="cliente", responder_404=True)

    obs = dto.get("detalle") or f"Recordatorio de mora emitido por {usuario.get('PrimerNombre', 'Contador')} vía mensajería digital."
    sql_audit = """
        INSERT INTO "AuditLog" ("IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle", "FechaHora")
        VALUES (:id_usuario, 'RECORDATORIO_MORA', 'Cliente', :id_cliente, :detalle, NOW())
        RETURNING "IdAuditLog";
    """
    res = db.execute(text(sql_audit), {
        "id_usuario": usuario["IdUsuario"],
        "id_cliente": str(id_cliente),
        "detalle": obs
    }).fetchone()
    db.commit()
    return {"success": True, "mensaje": "Recordatorio registrado con trazabilidad", "id_audit": res[0] if res else None}
