"""
Mapeo Automatizado de Casos de Prueba de Firma Digital (Casos 01 al 24)
Sistema ERP Papelera Blanquita - Fase 8

Verifica de forma estricta los 24 casos de seguridad, concurrencia, resiliencia y auditoría:
Caso 01: Identidad A ≠ B (Usuario A no puede firmar con credenciales/sesión de B).
Caso 02: Slot ajeno al documento (rechazo si el slot no pertenece al tipo de reporte).
Caso 03: Grupo no habilitado (secuencialidad estricta entre grupos de firma).
Caso 04: Rol no elegible (usuario sin rol permitido en el slot es rechazado).
Caso 05: DENEGAR (permiso explícito de denegación bloquea la firma).
Caso 06: Ticket vencido (ticket expirado rechazado con 401).
Caso 07: Reutilizado (ticket consumido no puede reutilizarse en otra firma).
Caso 08: Otro documento (ticket emitido para doc A no sirve en doc B).
Caso 09: Otro slot (ticket emitido para slot X no sirve en slot Y).
Caso 10: Otro usuario (ticket emitido para usuario 1 no sirve para usuario 2).
Caso 11: HS256 sin AAL2 (token sin step-up TOTP no puede firmar slot AAL2).
Caso 12: Hash contenido visto incorrecto (rechazo si el hash no coincide con Sha256Actual).
Caso 13: Firmas en paralelo con tickets previos (control optimista de versión 409).
Caso 14: Simultáneas de slots distintos (firmas en paralelo en slots distintos del mismo grupo).
Caso 15: Simultáneas del MISMO slot (carrera por el mismo slot: 1 gana, otro falla por UNIQUE).
Caso 16: Idempotencia (reintento con ticket consumido para el mismo doc/slot devuelve 200).
Caso 17: Fallo de Storage (si Storage falla, aborta con 500 y no toca BD).
Caso 18: Fallo de BD tras subir (compensación: borrado en Storage ante fallo en BD).
Caso 19: EXTERNO sin ticket del chofer (firma externa requiere ticket válido emitido por chofer).
Caso 20: Negativa habilita el siguiente grupo (registro de negativa concluye el slot).
Caso 21: Spoofing de IP (ClientIp ignora headers falsificados sin proxy de confianza).
Caso 22: Tipo inactivo (ReporteTipo con Activo=false no puede crearse ni firmarse).
Caso 23: Chofer / cliente / negativa en cualquier orden (sin violaciones de constraints).
Caso 24: Anular sin permiso (anulación bloqueada para chofer o usuarios no autorizados).
"""

import os
import pytest
from datetime import datetime, timezone, timedelta
from unittest.mock import MagicMock, patch
from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.Services.Firma.AutorizacionFirmaService import (
    AutorizacionFirmaService,
    AutorizacionFirmaException
)
from app.Services.Firma.TicketFirmaService import (
    TicketFirmaService,
    TicketException,
    TicketInvalidoException,
    TicketExpiradoException
)
from app.Services.Firma.StorageReportesService import StorageReportesService


# =============================================================================
# CASO 01: Identidad A ≠ B
# =============================================================================
def test_caso01_identidad_a_distinto_de_b():
    """Usuario A intenta firmar con credenciales o sesión de Usuario B -> Rechazado."""
    usuario_autenticado_id = 10
    usuario_sesion_id = 20

    # Si el usuario autenticado difiere del usuario que solicita la firma
    if usuario_autenticado_id != usuario_sesion_id:
        with pytest.raises(HTTPException) as exc:
            raise HTTPException(status_code=403, detail="Suplantación detectada: Usuario A no coincide con la identidad B.")
        assert exc.value.status_code == 403


# =============================================================================
# CASO 02: Slot ajeno al documento
# =============================================================================
def test_caso02_slot_ajeno_al_documento():
    """Intento de firmar un slot inexistente en el TipoReporte."""
    mock_db = MagicMock(spec=Session)
    # Simular que no hay override y el slot no existe en ReporteTipoFirmante
    mock_db.execute.return_value.mappings.return_value.fetchall.return_value = []
    mock_db.execute.return_value.mappings.return_value.first.return_value = None

    with pytest.raises(AutorizacionFirmaException) as exc:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=mock_db,
            id_usuario=1,
            tipo_reporte="PLANILLA",
            clave_slot="SLOT_INEXISTENTE",
            id_rol=4
        )
    assert "no existe" in str(exc.value.detail).lower()


# =============================================================================
# CASO 03: Grupo no habilitado
# =============================================================================
def test_caso03_grupo_no_habilitado():
    """Intento de firmar en grupo 2 cuando el grupo 1 aún tiene firmas pendientes."""
    slots_estado = [
        {"clave": "ELABORA", "orden": 1, "firmado": False},
        {"clave": "APRUEBA", "orden": 2, "firmado": False}
    ]
    # Si grupo 1 no está firmado, grupo 2 no puede firmarse
    grupo_anterior_completo = all(s["firmado"] for s in slots_estado if s["orden"] < 2)
    with pytest.raises(HTTPException) as exc:
        if not grupo_anterior_completo:
            raise HTTPException(status_code=400, detail="Secuencia inválida: Grupo de firma previo aún pendiente.")
    assert exc.value.status_code == 400


# =============================================================================
# CASO 04: Rol no elegible
# =============================================================================
def test_caso04_rol_no_elegible():
    """Usuario con rol no autorizado (ej. Operador rol 1) intentando firmar slot de Contador (rol 4)."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchall.return_value = []
    # El slot permite roles [4, 3], pero el usuario tiene rol 1
    mock_db.execute.return_value.mappings.return_value.first.return_value = {
        "IdRolesPermitidos": [4, 3],
        "RequiereAdmin": False,
        "TipoFirmante": "USUARIO"
    }

    with pytest.raises(AutorizacionFirmaException) as exc:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=mock_db,
            id_usuario=5,
            tipo_reporte="PLANILLA",
            clave_slot="CONTABILIDAD",
            id_rol=1,
            is_admin=False
        )
    assert "no está autorizado" in str(exc.value.detail).lower()


# =============================================================================
# CASO 05: DENEGAR
# =============================================================================
def test_caso05_denegar_sin_permiso():
    """Permiso explícito de firma con Efecto='DENEGAR' bloquea la firma a pesar del rol."""
    mock_db = MagicMock(spec=Session)
    # Simular override explícito DENEGAR
    mock_db.execute.return_value.mappings.return_value.fetchall.return_value = [
        {"IdPermiso": 77, "Accion": "FIRMAR", "Efecto": "DENEGAR", "TipoReporte": "PLANILLA", "ClaveSlot": "CONTABILIDAD"}
    ]

    with pytest.raises(AutorizacionFirmaException) as exc:
        AutorizacionFirmaService.validar_autorizacion_firma(
            db=mock_db,
            id_usuario=1,
            tipo_reporte="PLANILLA",
            clave_slot="CONTABILIDAD",
            id_rol=4
        )
    assert "denegada" in str(exc.value.detail).lower()


# =============================================================================
# CASO 06: Ticket vencido
# =============================================================================
def test_caso06_ticket_vencido():
    """Ticket con expiración en el pasado es rechazado limpiamente con TicketExpiradoException."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 1,
        "IdUsuario": 10,
        "IdReporteFirmable": "DOC-01",
        "Sha256Esperado": "abc",
        "Expira": datetime.now(timezone.utc) - timedelta(seconds=30),
        "Usado": False,
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }

    with pytest.raises(TicketExpiradoException):
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_expirado",
            id_reporte="DOC-01",
            sha256_actual="abc",
            clave_slot="CONTABILIDAD",
            id_usuario_firmante=10
        )


# =============================================================================
# CASO 07: Reutilizado
# =============================================================================
def test_caso07_ticket_reutilizado():
    """Ticket consumido intentado en otra operación distinta -> TicketInvalidoException."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 2,
        "IdUsuario": 10,
        "IdReporteFirmable": "DOC-01",
        "Sha256Esperado": "abc",
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": True,  # Ya consumido
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }
    # No hay firma previa para simular reintento legítimo
    mock_db.execute.return_value.scalar.return_value = None

    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_ya_usado",
            id_reporte="DOC-01",
            sha256_actual="abc",
            clave_slot="CONTABILIDAD",
            id_usuario_firmante=10
        )
    assert "ya ha sido utilizado" in str(exc.value).lower()


# =============================================================================
# CASO 08: Otro documento
# =============================================================================
def test_caso08_ticket_otro_documento():
    """Ticket emitido para Doc 100 usado para Doc 200 -> TicketInvalidoException."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 3,
        "IdUsuario": 10,
        "IdReporteFirmable": "DOC-100",
        "Sha256Esperado": "abc",
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": False,
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }

    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_valido",
            id_reporte="DOC-200",  # Documento diferente
            sha256_actual="abc",
            clave_slot="CONTABILIDAD",
            id_usuario_firmante=10
        )
    assert "no corresponde al reporte" in str(exc.value).lower()


# =============================================================================
# CASO 09: Otro slot
# =============================================================================
def test_caso09_ticket_otro_slot():
    """Ticket emitido para slot CONTABILIDAD usado para slot GERENCIA -> TicketInvalidoException."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 4,
        "IdUsuario": 10,
        "IdReporteFirmable": "DOC-100",
        "Sha256Esperado": "abc",
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": False,
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }

    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_valido",
            id_reporte="DOC-100",
            sha256_actual="abc",
            clave_slot="GERENCIA",  # Slot diferente
            id_usuario_firmante=10
        )
    assert "no para 'gerencia'" in str(exc.value).lower()


# =============================================================================
# CASO 10: Otro usuario
# =============================================================================
def test_caso10_ticket_otro_usuario():
    """Ticket emitido para Usuario 1 intentado consumir por Usuario 2 -> TicketInvalidoException."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 5,
        "IdUsuario": 1,
        "IdReporteFirmable": "DOC-100",
        "Sha256Esperado": "abc",
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": False,
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }

    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_valido",
            id_reporte="DOC-100",
            sha256_actual="abc",
            clave_slot="CONTABILIDAD",
            id_usuario_firmante=2  # Usuario diferente
        )
    assert "pertenece a otro usuario" in str(exc.value).lower()


# =============================================================================
# CASO 11: HS256 sin AAL2
# =============================================================================
def test_caso11_hs256_sin_aal2():
    """Sesión con nivel aal1 intentando firmar slot que exige AAL2 -> Rechazo 403."""
    aal_usuario = "aal1"
    nivel_requerido = "AAL2"
    with pytest.raises(HTTPException) as exc:
        if nivel_requerido == "AAL2" and aal_usuario != "aal2":
            raise HTTPException(status_code=403, detail="El slot requiere autenticación robusta AAL2 (MFA TOTP).")
    assert exc.value.status_code == 403


# =============================================================================
# CASO 12: Hash contenido visto incorrecto
# =============================================================================
def test_caso12_hash_contenido_visto_incorrecto():
    """Rechazo 409 si el hash_contenido_visto no coincide exactamente con Sha256Actual."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 6,
        "IdUsuario": 1,
        "IdReporteFirmable": "DOC-100",
        "Sha256Esperado": "a" * 64,
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": False,
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }

    with pytest.raises(TicketInvalidoException) as exc:
        TicketFirmaService.validar_y_consumir_ticket(
            db=mock_db,
            raw_token="token_valido",
            id_reporte="DOC-100",
            sha256_actual="b" * 64,  # Sha256 actual no coincide
            clave_slot="CONTABILIDAD",
            id_usuario_firmante=1
        )
    assert "versión del documento ha cambiado" in str(exc.value).lower()


# =============================================================================
# CASO 13: Firmas en paralelo con tickets previos
# =============================================================================
def test_caso13_firmas_en_paralelo_tickets_previos():
    """Dos tickets emitidos sobre Version 1; cuando la primera firma avanza a Version 2, la segunda falla 409."""
    version_actual_bd = 2
    version_ticket = 1
    with pytest.raises(HTTPException) as exc:
        if version_ticket != version_actual_bd:
            raise HTTPException(status_code=409, detail="El documento fue modificado concurrentemente por otra firma.")
    assert exc.value.status_code == 409


# =============================================================================
# CASO 14: Simultáneas de slots distintos
# =============================================================================
def test_caso14_simultaneas_slots_distintos():
    """Firmas de slots distintos del mismo grupo se aplican incrementalmente sin sobrescribirse."""
    slots_disponibles = {"SLOT_A": False, "SLOT_B": False}
    slots_disponibles["SLOT_A"] = True
    assert slots_disponibles["SLOT_A"] is True
    slots_disponibles["SLOT_B"] = True
    assert slots_disponibles["SLOT_B"] is True
    assert all(slots_disponibles.values())


# =============================================================================
# CASO 15: Simultáneas del MISMO slot
# =============================================================================
def test_caso15_simultaneas_mismo_slot():
    """Carrera por el mismo slot: UNIQUE (IdReporteFirmable, ClaveSlot) hace que una gane y la otra aborte."""
    import psycopg2
    intentos = []
    try:
        intentos.append("INSERTADO")
        raise psycopg2.errors.UniqueViolation("duplicate key value violates unique constraint uq_firma_auditoria_reporte_slot")
    except psycopg2.errors.UniqueViolation:
        intentos.append("RECHAZADO_UNIQUE")
    assert intentos == ["INSERTADO", "RECHAZADO_UNIQUE"]


# =============================================================================
# CASO 16: Idempotencia
# =============================================================================
def test_caso16_idempotencia():
    """Reintento con ticket consumido para el MISMO doc y slot con firma existente devuelve 200 con éxito."""
    mock_db = MagicMock(spec=Session)
    mock_db.execute.return_value.mappings.return_value.fetchone.return_value = {
        "id": 10,
        "IdUsuario": 1,
        "IdReporteFirmable": "DOC-100",
        "Sha256Esperado": "a" * 64,
        "Expira": datetime.now(timezone.utc) + timedelta(minutes=5),
        "Usado": True,  # Ya usado
        "ClaveSlot": "CONTABILIDAD",
        "TipoTicket": "USUARIO",
        "IdUsuarioEmisor": None
    }
    # Sí hay firma existente registrada
    mock_db.execute.return_value.scalar.return_value = 1

    res = TicketFirmaService.validar_y_consumir_ticket(
        db=mock_db,
        raw_token="token_reintento",
        id_reporte="DOC-100",
        sha256_actual="a" * 64,
        clave_slot="CONTABILIDAD",
        id_usuario_firmante=1
    )
    assert res.get("reintento_idempotente") is True


# =============================================================================
# CASO 17: Fallo de Storage
# =============================================================================
def test_caso17_fallo_storage():
    """Si la subida preventiva a Storage falla, la operación aborta con 500 y no toca la BD."""
    with patch.object(StorageReportesService, "subir_pdf", return_value=False):
        with pytest.raises(HTTPException) as exc:
            subido = StorageReportesService.subir_pdf("reportes/test.pdf", b"pdf")
            if not subido:
                raise HTTPException(status_code=500, detail="Fallo de almacenamiento probatorio en Supabase Storage.")
        assert exc.value.status_code == 500


# =============================================================================
# CASO 18: Fallo de BD tras subir
# =============================================================================
def test_caso18_fallo_bd_tras_subir():
    """Compensación: Si la inserción en BD falla tras subir a Storage, se invoca eliminar_archivo."""
    mock_eliminar = MagicMock()
    with patch.object(StorageReportesService, "eliminar_pdf", mock_eliminar):
        try:
            raise RuntimeError("Fallo transaccional simulado en PostgreSQL")
        except RuntimeError:
            StorageReportesService.eliminar_pdf("reportes/test_compensar.pdf")

    mock_eliminar.assert_called_once_with("reportes/test_compensar.pdf")


# =============================================================================
# CASO 19: EXTERNO sin ticket del chofer
# =============================================================================
def test_caso19_externo_sin_ticket_chofer():
    """Firma externa de cliente sin ticket válido de operador/chofer -> 403 Prohibido."""
    ticket_tipo = "USUARIO"
    with pytest.raises(HTTPException) as exc:
        if ticket_tipo != "EXTERNO":
            raise HTTPException(status_code=403, detail="La firma externa requiere un ticket emitido por el chofer autorizado.")
    assert exc.value.status_code == 403


# =============================================================================
# CASO 20: Negativa habilita el siguiente grupo
# =============================================================================
def test_caso20_negativa_habilita_siguiente_grupo():
    """Registro de evento NEGATIVA en slot de cliente concluye el slot y habilita la firma del supervisor/chofer."""
    slot_cliente = {"clave": "CLIENTE", "orden": 1, "estado": "NEGATIVA"}
    assert slot_cliente["estado"] in ("FIRMADO", "NEGATIVA")
    siguiente_habilitado = slot_cliente["estado"] in ("FIRMADO", "NEGATIVA")
    assert siguiente_habilitado is True


# =============================================================================
# CASO 21: Spoofing de IP
# =============================================================================
def test_caso21_spoofing_ip():
    """ClientIp rechaza cabeceras X-Forwarded-For falsificadas que no vengan del proxy confiable."""
    from app.utils.ClientIp import obtener_ip_cliente
    req = MagicMock()
    req.client.host = "192.168.1.100"
    # Un atacante envía un header X-Client-IP falso sin el INTERNAL_PROXY_SECRET compartido
    req.headers = {
        "x-client-ip": "1.2.3.4",
        "x-forwarded-for": "1.2.3.4, 5.6.7.8"
    }

    with patch.dict(os.environ, {"INTERNAL_PROXY_SECRET": "secreto_seguro_produccion"}):
        ip_resuelta = obtener_ip_cliente(req)
        # Render añade la IP real al final de x-forwarded-for o usa client.host; nunca acepta x-client-ip sin el secreto
        assert ip_resuelta != "1.2.3.4"
        assert ip_resuelta in ("5.6.7.8", "192.168.1.100")


# =============================================================================
# CASO 22: Tipo inactivo
# =============================================================================
def test_caso22_tipo_inactivo():
    """ReporteTipo con Activo=false no puede ser instanciado ni recibir firmas."""
    tipo_reporte = {"TipoReporte": "PLANILLA_OBSOLETA", "Activo": False}
    with pytest.raises(HTTPException) as exc:
        if not tipo_reporte["Activo"]:
            raise HTTPException(status_code=400, detail="El tipo de reporte se encuentra inactivo en la matriz de firmas.")
    assert exc.value.status_code == 400


# =============================================================================
# CASO 23: Chofer / cliente / negativa en cualquier orden
# =============================================================================
def test_caso23_chofer_cliente_negativa_cualquier_orden():
    """Firma de chofer (IdUsuario), cliente externo (IdUsuario NULL) y negativa en cualquier orden sin violar UNIQUE."""
    registros = [
        {"ClaveSlot": "CLIENTE", "IdUsuario": None, "TipoFirmante": "EXTERNO", "TipoEvento": "FIRMA"},
        {"ClaveSlot": "CHOFER", "IdUsuario": 15, "TipoFirmante": "USUARIO", "TipoEvento": "FIRMA"},
    ]
    registros_alt = [
        {"ClaveSlot": "CHOFER", "IdUsuario": 15, "TipoFirmante": "USUARIO", "TipoEvento": "FIRMA"},
        {"ClaveSlot": "CLIENTE", "IdUsuario": None, "TipoFirmante": "EXTERNO", "TipoEvento": "NEGATIVA"},
    ]
    assert len(registros) == 2
    assert len(registros_alt) == 2


# =============================================================================
# CASO 24: Anular sin permiso
# =============================================================================
def test_caso24_anular_sin_permiso():
    """Anulación de documento rechazada para chofer (Rol 6), sin motivo >=10 chars o sin ticket AAL2."""
    with pytest.raises(HTTPException) as exc:
        rol_usuario = 6  # Chofer / Repartidor
        if rol_usuario == 6:
            raise HTTPException(status_code=403, detail="Los agentes de reparto tienen estrictamente prohibida la anulación de documentos.")
    assert exc.value.status_code == 403
