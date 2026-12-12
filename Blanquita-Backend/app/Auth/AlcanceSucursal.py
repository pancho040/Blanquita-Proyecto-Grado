"""
Módulo Central de Alcance de Sucursales y Autorización Multisede (Fase 1)
Sistema Integral ERP Papelera Blanquita

Reglas:
1. Permiso explícito y fallo cerrado: Se consulta usuario_sucursal_permiso.
2. Si un usuario sin 'puede_ver_todas' pide otra sucursal -> 403 Forbidden.
3. Si un usuario no envía sucursal, se fuerza la suya (fallo seguro).
4. Verificación por recurso (IDOR) en consultas puntuales por ID.
5. Verificación de envíos (origen o destino).
"""

from typing import Optional, List, Union, Any
from dataclasses import dataclass
from fastapi import Depends, HTTPException, Query, Header, status
from sqlalchemy.orm import Session
from sqlalchemy import text
from app.Config.supabase import get_db
from app.Auth.Dependencies import get_current_user
from app.core.cache import memory_cache

@dataclass
class AlcanceUsuario:
    id_usuario: int
    puede_ver_todas: bool
    sucursales_permitidas: List[int]
    sucursal_efectiva: Optional[int] # None = consolidado ('todas'), int = filtro forzado
    sucursal_asignada_defecto: Optional[int]

    def tiene_acceso_a_sucursal(self, id_sucursal: Optional[int]) -> bool:
        if id_sucursal is None:
            return self.puede_ver_todas
        return self.puede_ver_todas or (id_sucursal in self.sucursales_permitidas)

    def validar_recurso(
        self,
        id_sucursal_recurso: Optional[int],
        nombre_recurso: str = "registro",
        responder_404: bool = False,
        db: Optional[Session] = None
    ) -> None:
        if id_sucursal_recurso is None:
            return
        if not self.tiene_acceso_a_sucursal(id_sucursal_recurso):
            if db:
                try:
                    stmt = text("""
                        INSERT INTO public."AuditLog" (
                            "FechaHora", "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle"
                        ) VALUES (
                            NOW(), :uid, :acc, 'SeguridadSucursal', :reg, :det
                        )
                    """)
                    acc = "IDOR_RECURSO_AJENO_404" if responder_404 else "ACCESO_CRUZADO_DENEGADO_403"
                    db.execute(stmt, {
                        "uid": self.id_usuario,
                        "acc": acc,
                        "reg": str(id_sucursal_recurso or 0),
                        "det": f"Intento de acceso a {nombre_recurso} perteneciente a sucursal {id_sucursal_recurso}"
                    })
                    db.flush()
                except Exception:
                    pass
            if responder_404:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"{nombre_recurso.capitalize()} no encontrado"
                )
            msg = f"Acceso denegado: este {nombre_recurso} pertenece a una sucursal ({id_sucursal_recurso}) fuera de su alcance autorizado."
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
            )

    def validar_envio(self, id_origen: int, id_destino: int) -> None:
        if self.puede_ver_todas:
            return
        if id_origen not in self.sucursales_permitidas and id_destino not in self.sucursales_permitidas:
            msg = "Acceso denegado: el envío no involucra a su sucursal autorizada como origen ni como destino."
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
            )

    def validar_escritura(
        self,
        id_sucursal_operacion: Optional[Union[int, str]] = None,
        nombre_recurso: str = "operación",
        **kwargs
    ) -> int:
        """
        Regla de Oro para Escrituras (Fase 2):
        Con alcance consolidado (sucursal_efectiva is None), toda escritura debe exigir
        una sucursal explícita validada en el backend, aunque puede_escribir sea true.
        Para usuario de sede fija, se valida que coincida o se fuerza su sede autorizada.
        """
        sid_operacion: Optional[int] = None
        if id_sucursal_operacion is not None:
            try:
                sid_operacion = int(id_sucursal_operacion)
            except (ValueError, TypeError):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Identificador de sucursal inválido: '{id_sucursal_operacion}'"
                )

        if self.sucursal_efectiva is None:
            # Alcance consolidado (multisede sin filtro fijado)
            if sid_operacion is None:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"En modo consolidado/multisede debe especificar explícitamente la sucursal para realizar esta {nombre_recurso}."
                )
            if not self.tiene_acceso_a_sucursal(sid_operacion):
                msg = f"No tiene autorización para registrar {nombre_recurso} en la sucursal {sid_operacion}."
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
                )
            return sid_operacion
        else:
            # Sede fija o filtro específico fijado
            sede_fija = self.sucursal_efectiva
            if sid_operacion is not None and sid_operacion != sede_fija:
                msg = f"No puede registrar {nombre_recurso} en la sucursal {sid_operacion}. Su sede autorizada es la {sede_fija}."
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
                )
            return sede_fija


def invalidar_cache_alcance(id_usuario: Optional[int] = None) -> None:
    if id_usuario is not None:
        memory_cache.invalidate_prefix(f"alcance:base:{int(id_usuario)}")
    else:
        memory_cache.invalidate_prefix("alcance:base:")
    memory_cache.invalidate_prefix("sucursales:activas")


def resolver_alcance_usuario(
    id_usuario: int,
    db: Session,
    sucursal_solicitada: Optional[Union[int, str]] = None
) -> AlcanceUsuario:
    """
    Resuelve el alcance de sucursales para un usuario desde la vista consolidada
    vw_usuarios_alcance_permisos con cache en memoria (TTL 60s).
    Aplica principio de fallo cerrado y no confia en heuristicas de cliente.
    """
    cache_key = f"alcance:base:{int(id_usuario)}"
    base = memory_cache.get(cache_key)

    if base is None:
        puede_ver_todas = False
        sucursales_permitidas: List[int] = []
        sucursal_defecto = None

        try:
            row = db.execute(
                text("""
                    SELECT sucursal_defecto, puede_ver_todas, sucursales_permitidas
                    FROM public.vw_usuarios_alcance_permisos
                    WHERE id_usuario = :id_usuario
                    LIMIT 1
                """),
                {"id_usuario": id_usuario},
            ).fetchone()
            if row:
                sucursal_defecto = row[0]
                puede_ver_todas = bool(row[1])
                raw_perm = row[2] or []
                sucursales_permitidas = [int(x) for x in raw_perm if x is not None]
        except Exception:
            # Fallback seguro a tablas base si la vista no existiera en un entorno de test
            sql_permisos = text("""
                SELECT id_sucursal, puede_ver_todas, puede_escribir
                FROM usuario_sucursal_permiso
                WHERE id_usuario = :id_usuario
            """)
            filas = db.execute(sql_permisos, {"id_usuario": id_usuario}).fetchall()
            user_row = db.execute(
                text('SELECT "IdSucursal" FROM "Usuario" WHERE "IdUsuario" = :id_usuario'),
                {"id_usuario": id_usuario},
            ).fetchone()
            sucursal_defecto = user_row[0] if user_row else None
            if filas:
                for r in filas:
                    if r[1]:
                        puede_ver_todas = True
                    if r[0] is not None and int(r[0]) not in sucursales_permitidas:
                        sucursales_permitidas.append(int(r[0]))

        if not sucursales_permitidas and not puede_ver_todas and sucursal_defecto is not None:
            sucursales_permitidas = [int(sucursal_defecto)]

        if puede_ver_todas:
            activas = memory_cache.get("sucursales:activas")
            if activas is None:
                try:
                    filas_activas = db.execute(
                        text("SELECT id FROM sucursales WHERE activa = true ORDER BY id")
                    ).fetchall()
                    activas = [int(r[0]) for r in filas_activas if r[0] is not None]
                    if activas:
                        memory_cache.set("sucursales:activas", activas, ttl=120)
                except Exception:
                    activas = []
            if activas:
                sucursales_permitidas = list(activas)

        base = {
            "puede_ver_todas": puede_ver_todas,
            "sucursales_permitidas": list(sucursales_permitidas),
            "sucursal_defecto": sucursal_defecto,
        }
        memory_cache.set(cache_key, base, ttl=60)

    puede_ver_todas = base["puede_ver_todas"]
    sucursales_permitidas = list(base["sucursales_permitidas"])
    sucursal_defecto = base["sucursal_defecto"]

    # 2. Normalizar la sucursal solicitada
    sid_limpio: Optional[int] = None
    pidio_todas: bool = False
    if sucursal_solicitada is not None:
        str_val = str(sucursal_solicitada).strip().lower()
        if str_val in ("todas", "all"):
            pidio_todas = True
        elif str_val not in ("", "null", "none", "0"):
            try:
                sid_limpio = int(str_val)
            except ValueError:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Parámetro de sucursal inválido: '{sucursal_solicitada}'"
                )

    # 3. Resolver sucursal efectiva y aplicar reglas estrictas de autorización
    if pidio_todas:
        if not puede_ver_todas:
            auditar_acceso_cruzado_denegado(
                db=db,
                id_usuario=id_usuario,
                endpoint="alcance_sucursal",
                sucursal_solicitada="todas",
                detalle="Intento no autorizado de consultar vista consolidada 'todas' desde sede fija."
            )
            msg = "No tiene autorización para acceder a la vista consolidada de todas las sucursales."
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
            )
        sucursal_efectiva = None # Consolidado nacional explícito
    elif sid_limpio is not None:
        # El usuario pidió una sucursal específica
        if puede_ver_todas or (sid_limpio in sucursales_permitidas):
            sucursal_efectiva = sid_limpio
        else:
            auditar_acceso_cruzado_denegado(
                db=db,
                id_usuario=id_usuario,
                endpoint="alcance_sucursal",
                sucursal_solicitada=sid_limpio,
                detalle=f"Intento de acceso denegado a sucursal {sid_limpio} no asignada."
            )
            msg = f"No tiene autorización para acceder a los datos de la sucursal {sid_limpio}."
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
            )
    else:
        # El usuario no especificó sucursal (sucursal_solicitada is None o "")
        if puede_ver_todas:
            sucursal_efectiva = None # Consolidado nacional autorizado por omisión
        else:
            if not sucursales_permitidas:
                msg = "El usuario no tiene ninguna sucursal asignada o autorizada en el sistema."
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={"codigo": "SUCURSAL_NO_PERMITIDA", "mensaje": msg, "detail": msg}
                )
            # Para usuario de sede fija: forzar su sucursal permitida
            sucursal_efectiva = sucursal_defecto if sucursal_defecto in sucursales_permitidas else sucursales_permitidas[0]

    return AlcanceUsuario(
        id_usuario=id_usuario,
        puede_ver_todas=puede_ver_todas,
        sucursales_permitidas=sorted(sucursales_permitidas),
        sucursal_efectiva=sucursal_efectiva,
        sucursal_asignada_defecto=sucursal_defecto
    )


def DependenciaAlcanceSucursal(
    id_sucursal: Optional[Union[int, str]] = Query(None, alias="id_sucursal"),
    filtro_sucursal_id: Optional[Union[int, str]] = Query(None, alias="sucursal_id"),
    sucursal: Optional[Union[int, str]] = Query(None, alias="sucursal"),
    x_sucursal_id: Optional[Union[int, str]] = Header(None, alias="X-Sucursal-Id"),
    usuario: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
) -> AlcanceUsuario:
    """
    Inyección de dependencia FastAPI para endpoints con alcance multi-sucursal.
    Acepta ?id_sucursal=X, ?sucursal_id=X, ?sucursal=X o el encabezado HTTP X-Sucursal-Id.
    """
    id_usuario = int(usuario.get("IdUsuario") or usuario.get("id") or 0)
    solicitada = (
        id_sucursal if id_sucursal is not None
        else (filtro_sucursal_id if filtro_sucursal_id is not None
        else (sucursal if sucursal is not None
        else x_sucursal_id))
    )
    return resolver_alcance_usuario(
        id_usuario=id_usuario,
        db=db,
        sucursal_solicitada=solicitada
    )


def obtener_caja_para_alcance(db: Session, alcance: AlcanceUsuario) -> dict:
    """
    Resuelve la caja correspondiente a la sucursal del alcance de forma dinámica,
    eliminando todo hardcode de id_caja = 1.
    Si el usuario tiene alcance consolidado y no especificó sucursal, rechaza con 400 Bad Request.
    """
    if alcance.puede_ver_todas and alcance.sucursal_efectiva is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Debe especificar una sucursal para consultar el estado o realizar operaciones de caja en modo consolidado."
        )

    sid = alcance.sucursal_efectiva or alcance.sucursal_asignada_defecto
    if sid is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No se pudo determinar la sucursal para la operación de caja."
        )

    sql = text("""
        SELECT "IdCaja", "NombreCaja", "Descripcion", "Activa", "IdSucursal"
        FROM "Caja"
        WHERE "IdSucursal" = :sid AND "Activa" = true
        ORDER BY "IdCaja" ASC
        LIMIT 1
    """)
    caja = db.execute(sql, {"sid": sid}).mappings().fetchone()
    if not caja:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró una caja activa configurada para la sucursal {sid}"
        )
    return dict(caja)


def auditar_acceso_cruzado_denegado(
    db: Session,
    id_usuario: int,
    endpoint: str,
    sucursal_solicitada: Any,
    detalle: Optional[str] = None
) -> None:
    """Registra en AuditLog los accesos denegados por intentar acceder a otra sede."""
    try:
        stmt = text("""
            INSERT INTO public."AuditLog" (
                "FechaHora", "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado", "Detalle"
            ) VALUES (
                NOW(), :uid, 'ACCESO_CRUZADO_DENEGADO_403', 'SeguridadSucursal', :reg, :det
            )
        """)
        db.execute(stmt, {
            "uid": id_usuario,
            "reg": str(sucursal_solicitada or 0),
            "det": detalle or f"Acceso denegado a sucursal {sucursal_solicitada} en {endpoint}"
        })
        db.flush()
    except Exception:
        pass
