import json
import threading
from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, Body, Depends, status, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Auth.Dependencies import get_current_user, require_admin_db
from app.Auth.PermisosUsuario import (
    obtener_mapa_permisos_usuarios,
    obtener_permisos_usuario,
    guardar_permisos_usuario,
)
from app.Config.supabase import get_db
from app.Auth.AlcanceSucursal import resolver_alcance_usuario
from app.Constants.Roles import ROL_GERENTE_GENERAL
from app.Models.Usuario.Usuario import (
    PerfilUpdate,
    UsuarioCreate,
    UsuarioPerfil,
    UsuarioResponse,
)
from app.Services.Usuario.UsuarioService import UsuarioService


UsuarioRouter = APIRouter(prefix="/Usuario", tags=["Funciones Usuario"])

_TABLA_PREF_UI = "UsuarioPreferenciasUI"
_ACCION_PREF_UI = "ACTUALIZAR_PREFERENCIAS_UI"
_PREFERENCIAS_UI_DEFAULT: Dict[str, str] = {"tema": "light", "densidad": "comfortable"}
_PREFERENCIAS_UI_CACHE: Dict[int, Dict[str, str]] = {}
_PREFERENCIAS_UI_LOCK = threading.Lock()


class PreferenciasUIResponse(BaseModel):
    tema: Literal["light", "dark", "system"] = "light"
    densidad: Literal["compact", "comfortable"] = "comfortable"


class PreferenciasUIUpdate(BaseModel):
    tema: Optional[Literal["light", "dark", "system"]] = None
    densidad: Optional[Literal["compact", "comfortable"]] = None


def _normalizar_preferencias_ui(raw: Any) -> Dict[str, str]:
    datos: Dict[str, Any] = {}
    if isinstance(raw, dict):
        datos = raw
    elif isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                datos = parsed
        except Exception:
            datos = {}

    tema = datos.get("tema")
    densidad = datos.get("densidad")
    return {
        "tema": tema if tema in ("light", "dark", "system") else _PREFERENCIAS_UI_DEFAULT["tema"],
        "densidad": densidad if densidad in ("compact", "comfortable") else _PREFERENCIAS_UI_DEFAULT["densidad"],
    }


def _leer_preferencias_ui_usuario(id_usuario: int, db: Session) -> Dict[str, str]:
    """Lee preferencias UI desde AuditLog (savepoint seguro) con respaldo en memoria."""
    if id_usuario > 0 and db is not None:
        try:
            with db.begin_nested():
                row = db.execute(
                    text("""
                        SELECT "DatosNuevos"
                        FROM public."AuditLog"
                        WHERE "TablaAfectada" = :tabla
                          AND "Accion" = :accion
                          AND "IdRegistroAfectado" = :uid
                        ORDER BY "IdAuditLog" DESC
                        LIMIT 1
                    """),
                    {
                        "tabla": _TABLA_PREF_UI,
                        "accion": _ACCION_PREF_UI,
                        "uid": str(id_usuario),
                    },
                ).fetchone()
            if row and row[0] is not None:
                prefs = _normalizar_preferencias_ui(row[0])
                with _PREFERENCIAS_UI_LOCK:
                    _PREFERENCIAS_UI_CACHE[id_usuario] = dict(prefs)
                return prefs
        except Exception:
            pass

    with _PREFERENCIAS_UI_LOCK:
        if id_usuario in _PREFERENCIAS_UI_CACHE:
            return dict(_PREFERENCIAS_UI_CACHE[id_usuario])
    return dict(_PREFERENCIAS_UI_DEFAULT)


def _guardar_preferencias_ui_usuario(
    id_usuario: int,
    anteriores: Dict[str, str],
    nuevas: Dict[str, str],
    db: Session,
) -> Dict[str, str]:
    """Guarda preferencias UI en memoria y best-effort en AuditLog sin alterar DDL."""
    with _PREFERENCIAS_UI_LOCK:
        _PREFERENCIAS_UI_CACHE[id_usuario] = dict(nuevas)

    if id_usuario > 0 and db is not None:
        try:
            with db.begin_nested():
                db.execute(
                    text("""
                        INSERT INTO public."AuditLog" (
                            "IdUsuario", "Accion", "TablaAfectada", "IdRegistroAfectado",
                            "DatosAnteriores", "DatosNuevos", "FechaHora", "Detalle"
                        )
                        VALUES (
                            :uid, :accion, :tabla, :uid_str,
                            CAST(:anteriores AS jsonb), CAST(:nuevos AS jsonb), now(), :detalle
                        )
                    """),
                    {
                        "uid": id_usuario,
                        "accion": _ACCION_PREF_UI,
                        "tabla": _TABLA_PREF_UI,
                        "uid_str": str(id_usuario),
                        "anteriores": json.dumps(anteriores),
                        "nuevos": json.dumps(nuevas),
                        "detalle": f"Actualización de preferencias UI (tema={nuevas['tema']}, densidad={nuevas['densidad']})",
                    },
                )
            db.commit()
        except Exception:
            pass

    return nuevas


def get_usuario_service(db: Session = Depends(get_db)) -> UsuarioService:
    return UsuarioService(db)


@UsuarioRouter.get("/preferencias", response_model=PreferenciasUIResponse)
def ObtenerPreferenciasUI(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retorna las preferencias de interfaz (tema y densidad) del usuario autenticado."""
    id_u = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    return _leer_preferencias_ui_usuario(id_u, db)


@UsuarioRouter.patch("/preferencias", response_model=PreferenciasUIResponse)
def ActualizarPreferenciasUI(
    payload: PreferenciasUIUpdate,
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Actualiza las preferencias de interfaz (tema y densidad) del usuario autenticado."""
    id_u = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    actuales = _leer_preferencias_ui_usuario(id_u, db)
    nuevas = {
        "tema": payload.tema if payload.tema is not None else actuales["tema"],
        "densidad": payload.densidad if payload.densidad is not None else actuales["densidad"],
    }
    return _guardar_preferencias_ui_usuario(id_u, actuales, nuevas, db)


@UsuarioRouter.post(
    "/crear",
    response_model=UsuarioResponse,
    status_code=status.HTTP_201_CREATED,
)
def CrearUsuario(
    datos: UsuarioCreate,
    service: UsuarioService = Depends(get_usuario_service),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    # RBAC Estricto: Únicamente el Gerente General (IdRol = 3) tiene autorización para crear colaboradores o asignar roles.
    # Un usuario con IsAdmin = true de otro rol (ej. Líder de Inventario IdRol=2) NO está autorizado (403 Forbidden).
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación restringida: únicamente el Gerente General tiene autorización para registrar colaboradores o asignar roles."
        )

    # Validar que la sucursal asignada exista y esté activa (si se especifica)
    if datos.IdSucursal is not None:
        suc = db.execute(text("SELECT id FROM sucursales WHERE id = :sid AND activa = true"), {"sid": datos.IdSucursal}).fetchone()
        if not suc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Sucursal inválida o inactiva (ID {datos.IdSucursal})."
            )

    return service.CrearUsuario(datos)

@UsuarioRouter.get(
    "/ver",
    response_model=UsuarioPerfil,
)
def VerPerfil(
    service: UsuarioService = Depends(get_usuario_service),
    usuario_actual: dict = Depends(get_current_user),
):
    return service.ObtenerPerfil(usuario_actual)

@UsuarioRouter.post(
    "/editar",
    response_model=UsuarioPerfil,
)
def EditarPerfil(
    datos: PerfilUpdate,
    service: UsuarioService = Depends(get_usuario_service),
    usuario_actual: dict = Depends(get_current_user),
):
    return service.EditarPerfil(usuario_actual, datos)


@UsuarioRouter.get(
    "/listar",
    response_model=list[dict],
)
def ListarUsuarios(
    id_sucursal: Optional[int] = Query(None, description="Filtrar por sucursal (solo multisede)"),
    service: UsuarioService = Depends(get_usuario_service),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    """
    Lista los colaboradores registrados.
    Aplica principio de fallo cerrado y aislamiento estricto:
    Un usuario sin permiso multisede explícito solo puede ver los colaboradores de su propia sucursal,
    incluso si posee la marca IsAdmin = true.
    """
    id_u = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    alcance = resolver_alcance_usuario(id_usuario=id_u, db=db)

    if not alcance.puede_ver_todas:
        # Sede fija: aislamiento estricto
        sucursal_efectiva = alcance.sucursal_asignada_defecto or (alcance.sucursales_permitidas[0] if alcance.sucursales_permitidas else None)
        usuarios_lista = service.ListarUsuarios(sucursal_id=sucursal_efectiva)
    else:
        # Multisede: puede ver todas o filtrar por la sucursal solicitada
        usuarios_lista = service.ListarUsuarios(sucursal_id=id_sucursal)

    # Enriquecer cada usuario con su alcance territorial real desde usuario_sucursal_permiso
    permisos_filas = db.execute(text("""
        SELECT id_usuario, id_sucursal, puede_ver_todas
        FROM usuario_sucursal_permiso
    """)).fetchall()
    mapa_permisos_suc = {}
    for uid_row, sid_row, ver_todas_row in permisos_filas:
        entry = mapa_permisos_suc.setdefault(int(uid_row), {"puede_ver_todas": False, "sucursales": set()})
        if ver_todas_row:
            entry["puede_ver_todas"] = True
        if sid_row is not None:
            entry["sucursales"].add(int(sid_row))

    mapa_permisos_mod = obtener_mapa_permisos_usuarios(db)

    # Enriquecer tipo de personal (Interno/Asegurado vs Externo), área y cargo desde DatosLaboralesEmpleado
    datos_laborales_filas = db.execute(text("""
        SELECT "IdUsuario", "EsAsegurado", "Area", "Cargo", "Activo"
        FROM "DatosLaboralesEmpleado"
    """)).fetchall()
    mapa_laboral = {}
    for uid_row, es_aseg_row, area_row, cargo_row, act_row in datos_laborales_filas:
        mapa_laboral[int(uid_row)] = {
            "es_asegurado": True if es_aseg_row is None else bool(es_aseg_row),
            "area": area_row,
            "cargo": cargo_row,
            "activo_laboral": True if act_row is None else bool(act_row),
        }

    for u in usuarios_lista:
        uid = int(u.get("IdUsuario") or u.get("id") or 0)
        info_suc = mapa_permisos_suc.get(uid)
        if info_suc:
            puede_todas = bool(info_suc["puede_ver_todas"])
            sucs = sorted(info_suc["sucursales"]) if not puede_todas else [1, 2]
        else:
            id_suc_u = u.get("IdSucursal")
            puede_todas = id_suc_u is None
            sucs = [1, 2] if puede_todas else [int(id_suc_u)]
        u["puede_ver_todas"] = puede_todas
        u["sucursales_permitidas"] = sucs
        info_mod = mapa_permisos_mod.get(uid)
        u["personalizado"] = bool(info_mod["personalizado"]) if info_mod else False
        u["permisos_personalizados"] = info_mod["permisos"] if (info_mod and info_mod["personalizado"]) else None
        info_lab = mapa_laboral.get(uid)
        es_aseg = info_lab["es_asegurado"] if info_lab else True
        u["es_asegurado"] = es_aseg
        u["tipo_personal"] = "INTERNO" if es_aseg else "EXTERNO"
        u["area"] = (info_lab["area"] if info_lab else None) or "General"
        u["cargo"] = (info_lab["cargo"] if info_lab else None) or ""
        if info_lab is not None:
            u["Activo"] = info_lab["activo_laboral"]

    return usuarios_lista


@UsuarioRouter.get("/mis-permisos", response_model=dict)
def ObtenerMisPermisos(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retorna los permisos personalizados persistidos en BD para el usuario autenticado."""
    id_u = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    return obtener_permisos_usuario(id_u, db)


@UsuarioRouter.get("/{id_usuario}/permisos", response_model=dict)
def ObtenerPermisosDeUsuario(
    id_usuario: int,
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Solo Gerencia General puede consultar permisos.")
    return obtener_permisos_usuario(id_usuario, db)


@UsuarioRouter.put("/{id_usuario}/permisos", response_model=dict)
def ActualizarPermisosDeUsuario(
    id_usuario: int,
    payload: Dict[str, Any] = Body(...),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    """Guarda de forma persistente los permisos personalizados de un colaborador (Solo Gerencia General)."""
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación restringida: únicamente el Gerente General puede modificar permisos.",
        )
    admin_id = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    if id_usuario == admin_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No puedes modificar tus propios permisos personalizados.",
        )
    personalizado = bool(payload.get("personalizado", False))
    permisos = payload.get("permisos") or {}
    return guardar_permisos_usuario(id_usuario, personalizado, permisos, admin_id, db)


@UsuarioRouter.get(
    "/mi-alcance",
    response_model=dict,
)
def ObtenerMiAlcance(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retorna las sucursales permitidas y estado multisede del usuario autenticado."""
    id_u = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    alcance = resolver_alcance_usuario(id_usuario=id_u, db=db)
    
    # Obtener nombres de las sucursales
    sucursales_db = db.execute(text("SELECT id, nombre, ciudad FROM sucursales WHERE activa = true ORDER BY id")).fetchall()
    mapa_sucursales = {s[0]: {"id": s[0], "nombre": s[1], "ciudad": s[2]} for s in sucursales_db}
    
    lista_permitidas = [mapa_sucursales[sid] for sid in alcance.sucursales_permitidas if sid in mapa_sucursales]
    
    return {
        "id_usuario": id_u,
        "puede_ver_todas": alcance.puede_ver_todas,
        "sucursal_defecto": alcance.sucursal_asignada_defecto or (alcance.sucursales_permitidas[0] if alcance.sucursales_permitidas else 1),
        "sucursales_permitidas": lista_permitidas,
    }


@UsuarioRouter.put(
    "/{id_usuario}/sucursal",
    response_model=dict,
)
def ActualizarSucursal(
    id_usuario: int,
    id_sucursal: int | None = None,
    puede_ver_todas: bool = False,
    sucursales_ids: Optional[List[int]] = Query(None, description="Lista explícita de sucursales permitidas"),
    service: UsuarioService = Depends(get_usuario_service),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    """
    Configura la sucursal de operación y permisos explícitos de un colaborador.
    Regla estricta: Nadie puede auto-ampliarse su propio alcance.
    """
    admin_id = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    
    # Decisión explícita: Modificación de permisos de sucursal reservada SOLO al Gerente General (IdRol = 3)
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación restringida: únicamente el Gerente General tiene autorización para modificar permisos de sucursales."
        )

    # Bloqueo de auto-ampliación
    if int(id_usuario) == admin_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación no permitida: ningún colaborador puede modificar o ampliar su propio alcance de sucursales."
        )

    # 1. Actualizar IdSucursal en tabla Usuario
    resultado = service.ActualizarSucursalUsuario(id_usuario, id_sucursal)

    # 2. Sincronizar usuario_sucursal_permiso de forma explícita
    if puede_ver_todas:
        # Multisede: fila con id_sucursal=NULL (puede_ver_todas=True) y filas para 1 y 2
        db.execute(text("""
            INSERT INTO usuario_sucursal_permiso (id_usuario, id_sucursal, puede_ver_todas, puede_escribir, creado_por)
            VALUES (:uid, NULL, true, true, :admin_id)
            ON CONFLICT DO NOTHING;
            INSERT INTO usuario_sucursal_permiso (id_usuario, id_sucursal, puede_ver_todas, puede_escribir, creado_por)
            VALUES (:uid, 1, false, true, :admin_id)
            ON CONFLICT DO NOTHING;
            INSERT INTO usuario_sucursal_permiso (id_usuario, id_sucursal, puede_ver_todas, puede_escribir, creado_por)
            VALUES (:uid, 2, false, true, :admin_id)
            ON CONFLICT DO NOTHING;
        """), {"uid": id_usuario, "admin_id": admin_id})
    else:
        # Sedes explícitas o sede fija: limpiar y asignar todas las indicadas
        db.execute(text("""
            DELETE FROM usuario_sucursal_permiso 
            WHERE id_usuario = :uid;
        """), {"uid": id_usuario})

        lista_sedes = sorted({int(s) for s in (sucursales_ids or []) if s is not None})
        if not lista_sedes:
            lista_sedes = [int(id_sucursal or 1)]
        for sid_efectivo in lista_sedes:
            db.execute(text("""
                INSERT INTO usuario_sucursal_permiso (id_usuario, id_sucursal, puede_ver_todas, puede_escribir, creado_por)
                VALUES (:uid, :sid, false, true, :admin_id);
            """), {"uid": id_usuario, "sid": sid_efectivo, "admin_id": admin_id})

    # 3. Registrar auditoría (en savepoint para no abortar la transacción si el esquema difiere)
    try:
        with db.begin_nested():
            db.execute(text("""
                INSERT INTO auditoria_transaccional (tabla, accion, id_registro, id_usuario, detalle, fecha)
                VALUES ('Usuario', 'ACTUALIZAR_SUCURSAL', :uid, :admin_id, :det, now())
            """), {
                "uid": id_usuario,
                "admin_id": admin_id,
                "det": f"Cambio de sucursal a {id_sucursal} (multisede: {puede_ver_todas}) realizado por admin {admin_id}"
            })
    except Exception:
        pass # Si la tabla auditoria_transaccional tiene otro formato, no bloquear la transacción

    db.commit()
    return resultado


@UsuarioRouter.get(
    "/roles",
    response_model=list[dict],
)
def ListarRoles(
    usuario_actual: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Retorna el catálogo de roles del sistema.
    Solo accesible por Gerente General (IdRol = 3).
    """
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación restringida: únicamente el Gerente General puede consultar y administrar roles del sistema."
        )
    roles = db.execute(text('SELECT "IdRol", "NombreRol", "Descripcion" FROM "Rol" ORDER BY "IdRol"')).fetchall()
    return [{"IdRol": r[0], "Nombre": r[1], "Descripcion": r[2]} for r in roles]


@UsuarioRouter.put(
    "/{id_usuario}/rol",
    response_model=dict,
)
def ActualizarRolUsuario(
    id_usuario: int,
    id_rol: int = Query(..., description="Nuevo ID de Rol"),
    usuario_actual: dict = Depends(require_admin_db),
    db: Session = Depends(get_db),
):
    """
    Asigna un nuevo rol a un colaborador.
    Exclusivo para Gerente General (IdRol = 3).
    """
    if int(usuario_actual.get("IdRol", 0)) != ROL_GERENTE_GENERAL:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación restringida: únicamente el Gerente General tiene autorización para modificar roles de colaboradores."
        )
    # Bloqueo de auto-modificación de rol
    admin_id = int(usuario_actual.get("IdUsuario") or usuario_actual.get("id") or 0)
    if int(id_usuario) == admin_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operación no permitida: ningún colaborador puede modificar su propio rol."
        )

    # Validar que el rol exista
    rol = db.execute(text('SELECT "IdRol" FROM "Rol" WHERE "IdRol" = :rid'), {"rid": id_rol}).fetchone()
    if not rol:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El rol especificado no existe.")

    db.execute(text('UPDATE "Usuario" SET "IdRol" = :rid WHERE "IdUsuario" = :uid'), {"rid": id_rol, "uid": id_usuario})
    db.commit()
    return {"mensaje": f"Rol actualizado a {id_rol} para usuario {id_usuario}"}
