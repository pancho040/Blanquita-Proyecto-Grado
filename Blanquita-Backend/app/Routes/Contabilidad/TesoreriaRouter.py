from typing import Optional
from fastapi import APIRouter, Depends, Query, Path, HTTPException, status, UploadFile, File, Form, Response
from sqlalchemy.orm import Session
from sqlalchemy import text
from datetime import date

from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user, require_role
from app.Auth.AlcanceSucursal import AlcanceUsuario, DependenciaAlcanceSucursal, obtener_caja_para_alcance
from app.Constants.Roles import ROL_CONTADOR, ROL_GERENTE_GENERAL
from app.core.cache import memory_cache, aplicar_headers_cache
from app.Services.Contabilidad.TesoreriaService import TesoreriaService
from app.Services.Common.CloudinaryService import CloudinaryService
from app.Models.Contabilidad.TesoreriaModel import (
    CuentaBancariaCrear, CuentaBancariaActualizar, CuentaBancariaResponse,
    AperturaCajaCrear, CierreCajaCrear, AperturaCierreCajaResponse,
    CategoriaMovimientoResponse, MovimientoCajaCrear, MovimientoCajaResponse,
    SolicitudCajaChicaCrear, SolicitudCajaChicaActualizarEstado, SolicitudCajaChicaResponse,
    EntregaFondosCajaChicaRequest, RendicionGastoCajaChicaRequest, ResolverAprobacionGerenciaRequest
)

TesoreriaRouter = APIRouter(prefix="/tesoreria", tags=["Contabilidad - Tesorería y Caja"])

PERMISOS_TESORERIA = [ROL_CONTADOR, ROL_GERENTE_GENERAL]


def _invalidar_cache_tesoreria() -> None:
    memory_cache.invalidate_prefix("dashboard:tesoreria:")
    memory_cache.invalidate_prefix("gerencia:")


# ==========================================
# CUENTAS BANCARIAS
# ==========================================
@TesoreriaRouter.get("/bancos")
def listar_cuentas_bancarias(
    solo_activas: bool = Query(False),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: La administración de cuentas bancarias es de alcance corporativo y requiere permisos multisede."
        )
    cuentas = TesoreriaService(db).ListarCuentasBancarias()
    if solo_activas:
        cuentas = [c for c in cuentas if c.get("Activa", True)]
    # Normalizar campos para compatibilidad
    for c in cuentas:
        c["SaldoActual"] = float(c.get("SaldoActual") or 0.0)
        c["TipoMoneda"] = c.get("Moneda", "BOB")
        c["Activo"] = c.get("Activa", True)
        if not c.get("Titular"):
            c["Titular"] = "Shema Asociados S.R.L."
    return cuentas

@TesoreriaRouter.get("/bancos/simple")
def listar_cuentas_bancarias_simple(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA))
):
    """Listado ligero de cuentas bancarias activas para selectores de pago y cobro."""
    sql = """
        SELECT 
            "IdCuentaBancaria",
            "NombreBanco",
            "NumeroCuenta",
            COALESCE("Moneda", 'BOB') as "Moneda",
            COALESCE("SaldoActual", 0.00) as "SaldoActual"
        FROM "CuentaBancariaEmpresa"
        WHERE COALESCE("Activa", true) = true
        ORDER BY "NombreBanco" ASC;
    """
    return TesoreriaService(db).repo.caller.LlamarFuncion(sql)

@TesoreriaRouter.post("/bancos", response_model=CuentaBancariaResponse)
def crear_cuenta_bancaria(
    dto: CuentaBancariaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: La administración de cuentas bancarias es de alcance corporativo y requiere permisos multisede."
        )
    res = TesoreriaService(db).CrearCuentaBancaria(dto)
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.put("/bancos/{id_cuenta}")
def actualizar_cuenta_bancaria(
    id_cuenta: int = Path(...),
    dto: CuentaBancariaActualizar = None,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if not alcance.puede_ver_todas:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: La administración de cuentas bancarias es de alcance corporativo y requiere permisos multisede."
        )
    # Actualización directa
    repo = TesoreriaService(db).repo
    sql = """
        UPDATE "CuentaBancariaEmpresa"
        SET "NombreBanco" = COALESCE(:NombreBanco, "NombreBanco"),
            "NumeroCuenta" = COALESCE(:NumeroCuenta, "NumeroCuenta"),
            "TipoCuenta" = COALESCE(:TipoCuenta, "TipoCuenta"),
            "SaldoActual" = COALESCE(:SaldoActual, "SaldoActual"),
            "Activa" = COALESCE(:Activa, "Activa")
        WHERE "IdCuentaBancaria" = :id_cuenta
        RETURNING *;
    """
    params = dto.model_dump(exclude_unset=True) if dto else {}
    params["id_cuenta"] = id_cuenta
    params.setdefault("NombreBanco", None)
    params.setdefault("NumeroCuenta", None)
    params.setdefault("TipoCuenta", None)
    params.setdefault("SaldoActual", None)
    params.setdefault("Activa", None)
    res = repo.caller.LlamarUnRegistro(sql, params)
    _invalidar_cache_tesoreria()
    return res


# ==========================================
# CATEGORÍAS DE MOVIMIENTO
# ==========================================
@TesoreriaRouter.get("/categorias-caja")
@TesoreriaRouter.get("/caja/categorias")
def listar_categorias_movimiento(
    tipo: Optional[str] = Query(None, description="'Ingreso' o 'Egreso'"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA))
):
    cats = TesoreriaService(db).ListarCategoriasMovimiento(tipo)
    for c in cats:
        c["IdCategoria"] = c.get("IdCategoriaMovimientoCaja")
        c["Tipo"] = c.get("TipoMovimiento")
    return cats


# ==========================================
# ESTADO DE CAJA, APERTURA Y CIERRE
# ==========================================
@TesoreriaRouter.get("/cajas/actual")
@TesoreriaRouter.get("/caja/estado")
def obtener_estado_caja(
    id_caja: Optional[int] = Query(None, description="Id de la caja"),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if id_caja is None:
        caja_info = obtener_caja_para_alcance(db, alcance)
        caja_id = caja_info["IdCaja"]
    else:
        # Verificación IDOR si se solicita una caja específica por ID
        sql_caja = text('SELECT "IdSucursal" FROM "Caja" WHERE "IdCaja" = :id_caja')
        caja_row = db.execute(sql_caja, {"id_caja": id_caja}).fetchone()
        if not caja_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Caja no encontrada")
        alcance.validar_recurso(caja_row[0], "caja", responder_404=True)
        caja_id = id_caja

    estado = TesoreriaService(db).ObtenerEstadoCajaActual(caja_id)
    if not estado.get("CajaAbierta") or not estado.get("Detalle"):
        return None
    detalle = estado["Detalle"]
    detalle["IdAperturaCierre"] = detalle.get("IdAperturaCierreCaja")
    detalle["SaldoFinalTeorico"] = detalle.get("SaldoTeorico", detalle.get("SaldoInicial", 0.0))
    detalle["Estado"] = "Abierta"
    return detalle

@TesoreriaRouter.get("/cajas")
def listar_cajas_historial(
    limit: int = Query(20),
    offset: int = Query(0),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    where_sql = ""
    params = {"limit": limit, "offset": offset}
    if alcance.sucursal_efectiva is not None:
        where_sql = 'WHERE c."IdSucursal" = :sucursal_id'
        params["sucursal_id"] = alcance.sucursal_efectiva

    sql = f"""
        SELECT ac.*, c."NombreCaja", c."IdSucursal", e."NombreEstado",
               u1."PrimerNombre" || ' ' || u1."ApellidoPaterno" as "NombreUsuarioApertura",
               u2."PrimerNombre" || ' ' || u2."ApellidoPaterno" as "NombreUsuarioCierre"
        FROM "AperturaCierreCaja" ac
        JOIN "Caja" c ON ac."IdCaja" = c."IdCaja"
        JOIN "EstadoAperturaCaja" e ON ac."IdEstadoAperturaCaja" = e."IdEstadoAperturaCaja"
        LEFT JOIN "Usuario" u1 ON ac."IdUsuarioApertura" = u1."IdUsuario"
        LEFT JOIN "Usuario" u2 ON ac."IdUsuarioCierre" = u2."IdUsuario"
        {where_sql}
        ORDER BY ac."FechaApertura" DESC
        LIMIT :limit OFFSET :offset;
    """
    rows = TesoreriaService(db).repo.caller.LlamarFuncion(sql, params)
    for r in rows:
        r["IdAperturaCierre"] = r.get("IdAperturaCierreCaja")
        r["Estado"] = "Abierta" if r.get("FechaCierre") is None else "Cerrada"
        r["SaldoFinalTeorico"] = r.get("SaldoTeorico", r.get("SaldoInicial", 0.0))
        r["SaldoFinalReal"] = r.get("SaldoReal")
    return rows

@TesoreriaRouter.post("/cajas/apertura")
@TesoreriaRouter.post("/caja/abrir")
def abrir_caja(
    dto: AperturaCajaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    # Si no se pasó IdCaja, resolver dinámicamente según el alcance (rechaza 400 en consolidado sin sucursal)
    if not dto.IdCaja:
        caja_info = obtener_caja_para_alcance(db, alcance)
        dto.IdCaja = caja_info["IdCaja"]
    else:
        sql_caja = text('SELECT "IdSucursal" FROM "Caja" WHERE "IdCaja" = :id_caja')
        caja_row = db.execute(sql_caja, {"id_caja": dto.IdCaja}).fetchone()
        if not caja_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Caja no encontrada")
        alcance.validar_recurso(caja_row[0], nombre_recurso="caja", responder_404=True)

    res = TesoreriaService(db).AbrirCaja(dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/cajas/cierre")
@TesoreriaRouter.post("/caja/cerrar")
def cerrar_caja_con_arqueo(
    dto: CierreCajaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql_ac = text('SELECT c."IdSucursal" FROM "AperturaCierreCaja" ac JOIN "Caja" c ON ac."IdCaja" = c."IdCaja" WHERE ac."IdAperturaCierreCaja" = :id_ac')
    row = db.execute(sql_ac, {"id_ac": dto.IdAperturaCierreCaja}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Apertura de caja no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="caja", responder_404=True)

    res = TesoreriaService(db).CerrarCaja(dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res


# ==========================================
# MOVIMIENTOS DE CAJA / LIBRO DIARIO
# ==========================================
@TesoreriaRouter.get("/movimientos")
@TesoreriaRouter.get("/caja/movimientos")
def listar_movimientos_caja(
    id_apertura_cierre: Optional[int] = Query(None),
    id_apertura: Optional[int] = Query(None),
    fecha_desde: Optional[date] = Query(None),
    fecha_hasta: Optional[date] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    tipo: Optional[str] = Query(None),
    id_cuenta_bancaria: Optional[int] = Query(None),
    id_cliente: Optional[int] = Query(None),
    id_chofer: Optional[int] = Query(None),
    id_usuario: Optional[int] = Query(None),
    metodo_pago: Optional[str] = Query(None),
    origen_modulo: Optional[str] = Query(None),
    busqueda: Optional[str] = Query(None),
    es_corporativo: Optional[bool] = Query(None, description="Filtrar movimientos corporativos"),
    limit: int = Query(25),
    offset: int = Query(0),
    page: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if page is not None and page > 0:
        offset = (page - 1) * limit

    # Si se solicitan explícitamente movimientos corporativos, verificar permisos multisede
    if es_corporativo is True:
        if not alcance.puede_ver_todas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso denegado: solo usuarios con alcance multisede pueden consultar movimientos corporativos."
            )
        sucursal_efectiva = None
    else:
        sucursal_efectiva = alcance.sucursal_efectiva

    apertura = id_apertura_cierre or id_apertura
    f_ini = fecha_desde or fecha_inicio
    f_fin = fecha_hasta or fecha_fin
    movs = TesoreriaService(db).ListarMovimientosCaja(
        id_apertura=apertura,
        fecha_inicio=f_ini,
        fecha_fin=f_fin,
        tipo=tipo,
        id_cuenta_bancaria=id_cuenta_bancaria,
        busqueda=busqueda,
        limit=limit,
        offset=offset,
        id_sucursal=sucursal_efectiva,
        es_corporativo=es_corporativo,
        id_cliente=id_cliente,
        id_chofer=id_chofer,
        id_usuario=id_usuario,
        metodo_pago=metodo_pago,
        origen_modulo=origen_modulo,
    )
    
    total_registros = movs[0]["total_count"] if movs and "total_count" in movs[0] else len(movs)

    resultado = []
    for m in movs:
        m["IdMovimiento"] = m.get("IdMovimientoCaja")
        m["Tipo"] = m.get("TipoMovimiento", "Ingreso")
        m["Monto"] = float(m.get("Monto") or 0.0)
        m["Beneficiario"] = m.get("Solicitante") or m.get("NombreCliente") or "General"
        m["Glosa"] = m.get("Descripcion") or m.get("Respaldo") or ""
        m["NumeroComprobante"] = m.get("NumeroReferencia") or m.get("NotaCodigo") or f"MOV-{m.get('IdMovimientoCaja')}"
        m["MetodoPago"] = TesoreriaService.normalizar_metodo_pago(m.get("MetodoPago"))
        m["IdSucursal"] = m.get("IdSucursal")
        m["es_corporativo"] = m.get("es_corporativo", False)
        comp_id = m.get("id_comprobante_archivo")
        m["comprobante_url"] = f"/api/cxc/comprobantes/{comp_id}/imagen" if comp_id else m.get("UrlComprobante")
        resultado.append(m)

    return {
        "items": resultado,
        "total": total_registros,
        "limit": limit,
        "offset": offset,
        "page": (offset // limit) + 1 if limit > 0 else 1,
        "total_paginas": (total_registros + limit - 1) // limit if limit > 0 else 1
    }


@TesoreriaRouter.get("/movimientos/{id_movimiento}/detalle")
@TesoreriaRouter.get("/caja/movimientos/{id_movimiento}/detalle")
def obtener_detalle_movimiento_caja(
    id_movimiento: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Devuelve la trazabilidad completa de un movimiento de caja (origen, cliente, chofer, aprobador, comprobante y detalle)."""
    mov = TesoreriaService(db).ObtenerMovimientoDetalle(id_movimiento)
    if mov.get("es_corporativo"):
        if not alcance.puede_ver_todas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso denegado: movimiento corporativo reservado a alcance multisede."
            )
    elif mov.get("IdSucursal") is not None:
        alcance.validar_recurso(mov.get("IdSucursal"), nombre_recurso="movimiento de caja", responder_404=True)
    return mov

@TesoreriaRouter.post("/movimientos")
@TesoreriaRouter.post("/caja/movimientos")
def registrar_movimiento_caja(
    dto: MovimientoCajaCrear,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if dto.IdAperturaCierreCaja:
        sql_caja = 'SELECT c."IdSucursal" FROM "AperturaCierreCaja" a JOIN "Caja" c ON a."IdCaja" = c."IdCaja" WHERE a."IdAperturaCierreCaja" = :id_ap;'
        row_caja = db.execute(text(sql_caja), {"id_ap": dto.IdAperturaCierreCaja}).fetchone()
        if not row_caja:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Apertura de caja no encontrada")
        alcance.validar_recurso(row_caja[0], nombre_recurso="caja", responder_404=True)
        dto.IdSucursal = row_caja[0]
        dto.EsCorporativo = False
    elif dto.EsCorporativo:
        if not alcance.puede_ver_todas:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Acceso denegado: solo usuarios con alcance multisede pueden registrar movimientos corporativos."
            )
        dto.IdSucursal = None
    elif dto.IdSucursal:
        alcance.validar_recurso(dto.IdSucursal, nombre_recurso="sucursal", responder_404=False)
    else:
        # Si el usuario es de sede fija, se puede usar su sede por defecto si no es corporativo
        if alcance.sucursal_efectiva:
            dto.IdSucursal = alcance.sucursal_efectiva
            dto.EsCorporativo = False
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Debe especificar la caja (apertura), la sucursal de destino o marcar el movimiento explícitamente como corporativo."
            )

    res = TesoreriaService(db).RegistrarMovimientoCaja(dto, usuario["IdUsuario"])
    res["IdMovimiento"] = res.get("IdMovimientoCaja")
    res["Tipo"] = res.get("TipoMovimiento", "Ingreso")
    res["Beneficiario"] = res.get("Solicitante")
    res["Glosa"] = res.get("Descripcion")
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/movimientos/{id_movimiento}/anular")
def anular_movimiento_caja(
    id_movimiento: int,
    datos: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anula un movimiento de caja con reversión bancaria y registro de auditoría."""
    sql_mov = 'SELECT COALESCE(mc."IdSucursal", c."IdSucursal") FROM "MovimientoCaja" mc LEFT JOIN "AperturaCierreCaja" a ON mc."IdAperturaCierreCaja" = a."IdAperturaCierreCaja" LEFT JOIN "Caja" c ON a."IdCaja" = c."IdCaja" WHERE mc."IdMovimientoCaja" = :id_m;'
    row_mov = db.execute(text(sql_mov), {"id_m": id_movimiento}).fetchone()
    if not row_mov:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Movimiento no encontrado")
    if row_mov[0] is not None:
        alcance.validar_recurso(row_mov[0], nombre_recurso="movimiento de caja", responder_404=True)
    motivo = datos.get("motivo", "Anulación autorizada por administración")
    res = TesoreriaService(db).AnularMovimientoCaja(id_movimiento, usuario["IdUsuario"], motivo)
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.delete("/movimientos/{id_movimiento}")
def eliminar_movimiento_caja(
    id_movimiento: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Anulación lógica de movimiento contable."""
    sql_mov = 'SELECT COALESCE(mc."IdSucursal", c."IdSucursal") FROM "MovimientoCaja" mc LEFT JOIN "AperturaCierreCaja" a ON mc."IdAperturaCierreCaja" = a."IdAperturaCierreCaja" LEFT JOIN "Caja" c ON a."IdCaja" = c."IdCaja" WHERE mc."IdMovimientoCaja" = :id_m;'
    row_mov = db.execute(text(sql_mov), {"id_m": id_movimiento}).fetchone()
    if not row_mov:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Movimiento no encontrado")
    if row_mov[0] is not None:
        alcance.validar_recurso(row_mov[0], nombre_recurso="movimiento de caja", responder_404=True)
    res = TesoreriaService(db).AnularMovimientoCaja(id_movimiento, usuario["IdUsuario"], "Eliminación convertida en anulación lógica por ajuste contable")
    _invalidar_cache_tesoreria()
    return res


# ==========================================
# SOLICITUDES DE CAJA CHICA (SC) Y KPIS
# ==========================================
@TesoreriaRouter.get("/caja-chica-kpis")
@TesoreriaRouter.get("/caja-chica/kpis")
def obtener_caja_chica_kpis(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    repo = TesoreriaService(db).repo
    where = ""
    params = {}
    if alcance.sucursal_efectiva:
        where = 'WHERE COALESCE(sc."IdSucursal", c."IdSucursal", 1) = :id_s'
        params["id_s"] = alcance.sucursal_efectiva

    sql = f"""
        SELECT 
            COUNT(*) as "Total",
            COUNT(CASE WHEN UPPER(COALESCE(sc."Estado", '')) IN ('PENDIENTE', 'ENTREGADO') THEN 1 END) as "Pendientes",
            COUNT(CASE WHEN UPPER(COALESCE(sc."Estado", '')) IN ('ENTREGADO', 'APROBADA', 'APROBADO') THEN 1 END) as "Aprobadas",
            COUNT(CASE WHEN UPPER(COALESCE(sc."Estado", '')) IN ('RENDIDO', 'RENDIDA') THEN 1 END) as "Rendidas",
            COUNT(CASE WHEN UPPER(COALESCE(sc."Estado", '')) IN ('RECHAZADO', 'RECHAZADA') THEN 1 END) as "Rechazadas",
            COALESCE(SUM(sc."MontoSolicitado"), 0) as "MontoTotalSolicitado",
            COALESCE(SUM(CASE WHEN UPPER(COALESCE(sc."Estado", '')) IN ('RENDIDO', 'RENDIDA') THEN COALESCE(sc."MontoGastoReal", sc."MontoSolicitado") ELSE 0 END), 0) as "MontoTotalRendido"
        FROM "SolicitudCajaChica" sc
        LEFT JOIN "Caja" c ON sc."IdCaja" = c."IdCaja"
        {where};
    """
    res = repo.caller.LlamarUnRegistro(sql, params)
    return {
        "Total": int(res.get("Total", 0)) if res else 0,
        "Pendientes": int(res.get("Pendientes", 0)) if res else 0,
        "Aprobadas": int(res.get("Aprobadas", 0)) if res else 0,
        "Rendidas": int(res.get("Rendidas", 0)) if res else 0,
        "Rechazadas": int(res.get("Rechazadas", 0)) if res else 0,
        "MontoTotalSolicitado": float(res.get("MontoTotalSolicitado", 0.0)) if res else 0.0,
        "MontoTotalRendido": float(res.get("MontoTotalRendido", 0.0)) if res else 0.0,
    }


@TesoreriaRouter.get("/solicitudes-caja-chica")
@TesoreriaRouter.get("/caja-chica/solicitudes")
def listar_solicitudes_caja_chica(
    estado: Optional[str] = Query(None),
    fecha_desde: Optional[date] = Query(None),
    fecha_hasta: Optional[date] = Query(None),
    fecha_inicio: Optional[date] = Query(None),
    fecha_fin: Optional[date] = Query(None),
    id_usuario_solicitante: Optional[int] = Query(None),
    id_sucursal: Optional[int] = Query(None),
    busqueda: Optional[str] = Query(None),
    limit: int = Query(25),
    offset: int = Query(0),
    page: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    if page is not None and page > 0:
        offset = (page - 1) * limit

    f_ini = fecha_desde or fecha_inicio
    f_fin = fecha_hasta or fecha_fin
    sid_filtro = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else id_sucursal

    sols = TesoreriaService(db).ListarSolicitudesCajaChica(
        estado=estado,
        fecha_inicio=f_ini,
        fecha_fin=f_fin,
        id_sucursal=sid_filtro,
        busqueda=busqueda,
        limit=limit,
        offset=offset,
        id_usuario_solicitante=id_usuario_solicitante,
    )
    
    total_registros = sols[0]["total_count"] if sols and "total_count" in sols[0] else len(sols)

    resultado = []
    for s in sols:
        monto_sol = float(s.get("MontoSolicitado") or 0.0)
        monto_ent = float(s.get("MontoEntregado") if s.get("MontoEntregado") is not None else monto_sol)
        monto_real = float(s["MontoGastoReal"]) if s.get("MontoGastoReal") is not None else None
        monto_reint = float(s["MontoReintegro"]) if s.get("MontoReintegro") is not None else None
        est = s.get("Estado", "ENTREGADO")
        comp_id = s.get("IdComprobanteArchivo")

        s["IdSolicitud"] = s.get("IdSolicitudCajaChica")
        s["NumeroSolicitud"] = s.get("CodigoSolicitud")
        s["Solicitante"] = s.get("NombreEmpleadoSolicitante") or s.get("NombreSolicitante")
        s["Departamento"] = s.get("CargoSolicitante") or "Personal"
        s["Justificacion"] = s.get("DestinoJustificacion")
        s["MontoSolicitado"] = monto_sol
        s["MontoEntregado"] = monto_ent
        s["MontoGastoReal"] = monto_real
        s["MontoReintegro"] = monto_reint
        s["MontoGastado"] = monto_real if monto_real is not None else (monto_sol if str(est).upper() in ("RENDIDO", "RENDIDA") else None)
        s["Estado"] = est
        s["comprobante_url"] = f"/api/cxc/comprobantes/{comp_id}/imagen" if comp_id else s.get("UrlComprobante")
        resultado.append(s)

    return {
        "items": resultado,
        "total": total_registros,
        "limit": limit,
        "offset": offset,
        "page": (offset // limit) + 1 if limit > 0 else 1,
        "total_paginas": (total_registros + limit - 1) // limit if limit > 0 else 1
    }

@TesoreriaRouter.post("/solicitudes-caja-chica")
@TesoreriaRouter.post("/caja-chica/solicitudes")
def crear_solicitud_caja_chica(
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    # Regla de Oro: En modo consolidado exige sucursal explícita; en sede fija fuerza sucursal
    sid_req = dto.get("IdSucursal") or dto.get("id_sucursal")
    sid = alcance.validar_escritura(sid_req)
    dto["IdSucursal"] = sid

    res = TesoreriaService(db).CrearSolicitudCajaChica(dto, usuario_autenticado=usuario)
    res["IdSolicitud"] = res.get("IdSolicitudCajaChica")
    res["NumeroSolicitud"] = res.get("CodigoSolicitud")
    res["Solicitante"] = res.get("NombreSolicitante")
    res["Departamento"] = res.get("CargoSolicitante")
    res["Justificacion"] = res.get("DestinoJustificacion")
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/solicitudes-caja-chica/{id_solicitud}/aprobar")
def aprobar_solicitud(
    id_solicitud: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    dto = SolicitudCajaChicaActualizarEstado(Estado="Aprobada", GenerarMovimientoCaja=True)
    res = TesoreriaService(db).ActualizarEstadoSolicitud(id_solicitud, dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/solicitudes-caja-chica/{id_solicitud}/rechazar")
def rechazar_solicitud(
    id_solicitud: int,
    datos: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    dto = SolicitudCajaChicaActualizarEstado(
        Estado="Rechazada",
        MotivoRechazo=datos.get("motivo_rechazo", "Rechazada por administración")
    )
    res = TesoreriaService(db).ActualizarEstadoSolicitud(id_solicitud, dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/solicitudes-caja-chica/{id_solicitud}/descargar")
def descargar_solicitud(
    id_solicitud: int,
    datos: dict = {},
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    dto = SolicitudCajaChicaActualizarEstado(
        Estado="Rendida",
        MontoGastado=datos.get("monto_gastado"),
        DetalleDescargo=datos.get("detalle_descargo")
    )
    res = TesoreriaService(db).ActualizarEstadoSolicitud(id_solicitud, dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res

# --- ENDPOINTS FASE 3: CICLO OPERATIVO Y APROBACIÓN GERENCIAL ---
@TesoreriaRouter.post("/caja-chica/{id_solicitud}/entregar-fondos")
def entregar_fondos_caja_chica(
    id_solicitud: int,
    dto: EntregaFondosCajaChicaRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Pasa la solicitud de PENDIENTE a ENTREGADO registrando el monto entregado en efectivo."""
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    res = TesoreriaService(db).EntregarFondosCajaChica(id_solicitud, dto)
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/caja-chica/subir-comprobante")
def subir_comprobante_caja_chica(
    archivo: UploadFile = File(...),
    id_solicitud: Optional[int] = Form(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Sube una foto o comprobante digital a Cloudinary con compresión y cuota controlada (máx 5MB)."""
    return CloudinaryService.subir_comprobante(
        session=db,
        archivo=archivo,
        entidad_origen="CAJA_CHICA",
        id_registro_origen=id_solicitud or 0
    )

@TesoreriaRouter.post("/caja-chica/{id_solicitud}/rendir")
def rendir_gasto_caja_chica(
    id_solicitud: int,
    dto: dict,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Pasa el vale directamente a RENDIDO registrando gasto real, reintegro, comprobante e impacto automático en Caja."""
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    res = TesoreriaService(db).RendirGastoCajaChica(id_solicitud, dto, usuario_autenticado=usuario)
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.post("/caja-chica/{id_solicitud}/resolver-gerencia")
def resolver_aprobacion_gerencial(
    id_solicitud: int,
    dto: ResolverAprobacionGerenciaRequest,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_GERENTE_GENERAL])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Gerencia General aprueba o rechaza el vale rendido generando el egreso neto real en caja."""
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    res = TesoreriaService(db).ResolverAprobacionGerencia(id_solicitud, dto, usuario["IdUsuario"])
    _invalidar_cache_tesoreria()
    return res

@TesoreriaRouter.get("/caja-chica/{id_solicitud}/imprimir")
def imprimir_vale_caja_chica(
    id_solicitud: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Valida que la aprobación gerencial esté concedida antes de permitir la impresión formal."""
    sql = text('SELECT "IdSucursal" FROM "SolicitudCajaChica" WHERE "IdSolicitudCajaChica" = :id')
    row = db.execute(sql, {"id": id_solicitud}).fetchone()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Solicitud de caja chica no encontrada")
    alcance.validar_recurso(row[0], nombre_recurso="solicitud de caja chica", responder_404=True)

    return TesoreriaService(db).ValidarImpresionVale(id_solicitud)

@TesoreriaRouter.get("/caja-chica/pendientes-gerencia")
def listar_pendientes_gerencia(
    id_sucursal: Optional[int] = Query(None),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role([ROL_GERENTE_GENERAL])),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Bandeja de vales rendidos pendientes de autorización gerencial."""
    sid = alcance.sucursal_efectiva if alcance.sucursal_efectiva is not None else id_sucursal
    return TesoreriaService(db).ListarPendientesAprobacionGerencia(sid)


# ==========================================
# DASHBOARD KPIS CONSOLIDADOS
# ==========================================
@TesoreriaRouter.get("/dashboard-kpis")
def obtener_dashboard_kpis(
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    repo = TesoreriaService(db).repo
    filtro_cxc = 'AND "IdSucursal" = :id_s' if alcance.sucursal_efectiva else ""
    params = {"id_s": alcance.sucursal_efectiva} if alcance.sucursal_efectiva else {}
    sql = f"""
        SELECT 
            COALESCE(SUM(CASE WHEN "Moneda" = 'BOB' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosBOB",
            COALESCE(SUM(CASE WHEN "Moneda" = 'USD' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosUSD",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaPagarProveedor" WHERE "SaldoPendiente" > 0) as "TotalCuentasPagar",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaCobrar" WHERE "SaldoPendiente" > 0 {filtro_cxc}) as "TotalCuentasCobrar"
        FROM "CuentaBancariaEmpresa";
    """
    row = repo.caller.LlamarUnRegistro(sql, params) or {}
    return {
        "TotalBancosBOB": float(row.get("TotalBancosBOB", 0.0)),
        "TotalBancosUSD": float(row.get("TotalBancosUSD", 0.0)),
        "TotalCuentasPagar": float(row.get("TotalCuentasPagar", 0.0)),
        "TotalCuentasCobrar": float(row.get("TotalCuentasCobrar", 0.0)),
    }

@TesoreriaRouter.get("/cajas/{id_apertura}/resumen-gerencial")
def obtener_resumen_gerencial_caja(
    id_apertura: int,
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Genera el resumen consolidado de liquidez y conciliación para Gerencia General."""
    sql_c = 'SELECT c."IdSucursal" FROM "AperturaCierreCaja" a JOIN "Caja" c ON a."IdCaja" = c."IdCaja" WHERE a."IdAperturaCierreCaja" = :id_ap;'
    r_c = db.execute(text(sql_c), {"id_ap": id_apertura}).fetchone()
    if not r_c:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Apertura de caja no encontrada")
    alcance.validar_recurso(r_c[0], nombre_recurso="caja", responder_404=True)
    return TesoreriaService(db).ObtenerResumenGerencial(id_apertura)


@TesoreriaRouter.get("/inicio-resumen")
def obtener_inicio_contable_resumen(
    response: Response,
    id_caja: int = Query(1, ge=1),
    limit_movs: int = Query(7, ge=1, le=50),
    force_refresh: bool = Query(False),
    db: Session = Depends(get_db),
    usuario: dict = Depends(require_role(PERMISOS_TESORERIA)),
    alcance: AlcanceUsuario = Depends(DependenciaAlcanceSucursal)
):
    """Consolida KPIs, caja actual, bancos, movimientos recientes, cartera CxC y resumen CxP en 1 petición."""
    from app.Services.Contabilidad.CuentasCobrarService import CuentasCobrarService
    from app.Services.Contabilidad.CuentasPagarService import CuentasPagarService

    cache_key = f"dashboard:tesoreria:{alcance.sucursal_efectiva or 'todas'}:{id_caja}:{limit_movs}"
    if not force_refresh:
        cached = memory_cache.get(cache_key)
        if cached is not None:
            aplicar_headers_cache(response, True, 45)
            return cached

    tesoreria = TesoreriaService(db)
    repo = tesoreria.repo
    filtro_cxc = 'AND "IdSucursal" = :id_s' if alcance.sucursal_efectiva else ""
    params = {"id_s": alcance.sucursal_efectiva} if alcance.sucursal_efectiva else {}
    sql_kpis = f"""
        SELECT 
            COALESCE(SUM(CASE WHEN "Moneda" = 'BOB' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosBOB",
            COALESCE(SUM(CASE WHEN "Moneda" = 'USD' AND "Activa" = true THEN "SaldoActual" ELSE 0 END), 0) as "TotalBancosUSD",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaPagarProveedor" WHERE "SaldoPendiente" > 0) as "TotalCuentasPagar",
            (SELECT COALESCE(SUM("SaldoPendiente"), 0) FROM "CuentaCobrar" WHERE "SaldoPendiente" > 0 {filtro_cxc}) as "TotalCuentasCobrar"
        FROM "CuentaBancariaEmpresa";
    """
    row = repo.caller.LlamarUnRegistro(sql_kpis, params) or {}
    kpis = {
        "TotalBancosBOB": float(row.get("TotalBancosBOB", 0.0)),
        "TotalBancosUSD": float(row.get("TotalBancosUSD", 0.0)),
        "TotalCuentasPagar": float(row.get("TotalCuentasPagar", 0.0)),
        "TotalCuentasCobrar": float(row.get("TotalCuentasCobrar", 0.0)),
    }

    try:
        if alcance.sucursal_efectiva is not None:
            id_caja_efectiva = obtener_caja_para_alcance(db, alcance)["IdCaja"]
        else:
            id_caja_efectiva = id_caja
        caja_actual = tesoreria.ObtenerEstadoCajaActual(id_caja_efectiva)
    except Exception:
        caja_actual = None

    bancos = []
    if alcance.puede_ver_todas:
        try:
            cuentas = [c for c in tesoreria.ListarCuentasBancarias() if c.get("Activa", True)]
            for c in cuentas:
                c["SaldoActual"] = float(c.get("SaldoActual") or 0.0)
                c["TipoMoneda"] = c.get("Moneda", "BOB")
                c["Activo"] = c.get("Activa", True)
                if not c.get("Titular"):
                    c["Titular"] = "Shema Asociados S.R.L."
            bancos = cuentas
        except Exception:
            bancos = []

    try:
        movs = tesoreria.ListarMovimientosCaja(id_sucursal=alcance.sucursal_efectiva) or []
        movimientos_recientes = movs[:limit_movs]
    except Exception:
        movimientos_recientes = []

    try:
        cartera = CuentasCobrarService(db).ObtenerResumenCartera(alcance.sucursal_efectiva)
    except Exception:
        cartera = None

    cxp = None
    if alcance.puede_ver_todas:
        try:
            sql_cxp = """
                SELECT 
                    COALESCE(SUM("SaldoPendiente"), 0) as "TotalDeuda",
                    COUNT(*) as "TotalCuentas",
                    COUNT(CASE WHEN "SaldoPendiente" > 0 THEN 1 END) as "FacturasPendientes",
                    COUNT(CASE WHEN "SaldoPendiente" > 0 AND "FechaRecepcion" < CURRENT_DATE - INTERVAL '30 days' THEN 1 END) as "FacturasVencidas",
                    COUNT(DISTINCT CASE WHEN "SaldoPendiente" > 0 THEN "IdProveedor" END) as "ProveedoresConDeuda",
                    (SELECT COUNT(*) FROM "Proveedor") as "TotalProveedores"
                FROM "CuentaPagarProveedor";
            """
            res_cxp = CuentasPagarService(db).repo.caller.LlamarUnRegistro(sql_cxp)
            if res_cxp:
                cxp = {
                    "TotalDeuda": float(res_cxp.get("TotalDeuda", 0.0)),
                    "TotalCuentas": int(res_cxp.get("TotalCuentas", 0)),
                    "FacturasPendientes": int(res_cxp.get("FacturasPendientes", 0)),
                    "FacturasVencidas": int(res_cxp.get("FacturasVencidas", 0)),
                    "ProveedoresConDeuda": int(res_cxp.get("ProveedoresConDeuda", 0)),
                    "TotalProveedores": int(res_cxp.get("TotalProveedores", 0)),
                }
        except Exception:
            cxp = None

    resultado = {
        "kpis": kpis,
        "caja_actual": caja_actual,
        "bancos": bancos,
        "movimientos_recientes": movimientos_recientes,
        "cartera": cartera,
        "cxp": cxp,
    }
    memory_cache.set(cache_key, resultado, ttl=45)
    aplicar_headers_cache(response, False, 45)
    return resultado
