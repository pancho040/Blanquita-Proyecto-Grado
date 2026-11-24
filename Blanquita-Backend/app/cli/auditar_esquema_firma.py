#!/usr/bin/env python3
"""
Script de Auditoría Estricta de Esquema de Base de Datos para el Sistema de Firma Digital.
Papelera Blanquita S.R.L. - Fase 8.1 Contrato de Esquema Estricto.

Conecta mediante DATABASE_URL_ADMIN (o DATABASE_URL).
Evalúa todas las reglas mínimas del contrato de esquema:
- FirmaReporteAuditoria (CHECKs, DEFAULTs, triggers, UNIQUEs)
- FirmaTicket (TipoTicket, coherencia, ClaveSlot NOT NULL, sin defaults)
- PermisoFirmaUsuario (CHECKs, motivo >= 10, inmutabilidad, sin defaults, tipo bigint)
- ReporteFirmable (campos congelados, transiciones de estado, sin default IdSucursal)
- Triggers de auditoría en ReporteTipo y ReporteTipoFirmante (hacia AuditLog)
- AuditLog append-only (UPDATE, DELETE, TRUNCATE bloqueados)
- Restricciones FK (ON DELETE RESTRICT en todas las tablas de firma)
- RLS enabled y forced en todas las tablas de firma

Imprime OK o FALLA por cada regla. Termina con código 0 si todas pasan, o 1 si hay al menos una FALLA.
"""

import os
import sys
import psycopg2
from dotenv import load_dotenv

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))

# Cargar variables de entorno
load_dotenv(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
DB_URL = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")

TABLAS_FIRMA = [
    "FirmaReporteAuditoria",
    "ReporteFirmable",
    "ReporteFirmableVersion",
    "ReporteTipo",
    "ReporteTipoFirmante",
    "FirmaTicket",
    "FirmaUsuario",
    "FirmaPinChofer",
    "StepUpIntento",
    "PermisoFirmaUsuario"
]

fallas = []
exitos = []


def registrar_resultado(regla: str, ok: bool, detalle: str = ""):
    if ok:
        print(f"[OK] {regla}")
        exitos.append(regla)
    else:
        print(f"[FALLA] {regla}: {detalle}")
        fallas.append((regla, detalle))


def main():
    if not DB_URL:
        print("[FALLA] No se encontró DATABASE_URL_ADMIN ni DATABASE_URL en el entorno.")
        sys.exit(1)

    print("=" * 80)
    print("AUDITORÍA DE CONTRATO DE ESQUEMA ESTRICTO - FIRMA DIGITAL (FASE 8.1)")
    print("=" * 80)

    try:
        conn = psycopg2.connect(DB_URL)
        conn.autocommit = True
        cur = conn.cursor()
    except Exception as e:
        print(f"[FALLA] Error al conectar a la base de datos: {e}")
        sys.exit(1)

    # ---------------------------------------------------------
    # 1. FirmaReporteAuditoria: CHECKs
    # ---------------------------------------------------------
    cur.execute("""
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = 'FirmaReporteAuditoria' AND c.contype = 'c';
    """)
    checks_auditoria = {row[0]: row[1] for row in cur.fetchall()}

    # (1) TipoEvento IN ('FIRMA','NEGATIVA')
    chk_1 = any("TipoEvento" in d and "'FIRMA'" in d and "'NEGATIVA'" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (1) TipoEvento IN ('FIRMA','NEGATIVA')", chk_1, str(checks_auditoria))

    # (2) NivelAutenticacion IN ('AAL2','REAUTH_PIN','CAPTURA_EXTERNA')
    chk_2 = any("NivelAutenticacion" in d and "'AAL2'" in d and "'REAUTH_PIN'" in d and "'CAPTURA_EXTERNA'" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (2) NivelAutenticacion IN ('AAL2','REAUTH_PIN','CAPTURA_EXTERNA')", chk_2, str(checks_auditoria))

    # (3) TipoFirmante IN ('USUARIO','EXTERNO')
    chk_3 = any("TipoFirmante" in d and "'USUARIO'" in d and "'EXTERNO'" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (3) TipoFirmante IN ('USUARIO','EXTERNO')", chk_3, str(checks_auditoria))

    # (4) VersionFormatoHash IN (1,2,3)
    chk_4 = any("VersionFormatoHash" in d and "1" in d and "2" in d and "3" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (4) VersionFormatoHash IN (1,2,3)", chk_4, str(checks_auditoria))

    # (5) FIRMA => HuellaCertificado, Ip, UserAgent, TextoConsentimiento, VersionConsentimiento NOT NULL
    chk_5 = any("FIRMA" in d and "HuellaCertificado" in d and "Ip" in d and "UserAgent" in d and "TextoConsentimiento" in d and "VersionConsentimiento" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (5) FIRMA => Evidencia completa NOT NULL", chk_5, str(checks_auditoria))

    # (6) NEGATIVA => HuellaCertificado, Ip, MotivoNegativa NOT NULL
    chk_6 = any("NEGATIVA" in d and "HuellaCertificado" in d and "Ip" in d and "MotivoNegativa" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (6) NEGATIVA => Evidencia y MotivoNegativa NOT NULL", chk_6, str(checks_auditoria))

    # (7) Identidad: NEGATIVA o EXTERNO => IdUsuario NULL; FIRMA USUARIO => IdUsuario NOT NULL
    chk_7 = any("NEGATIVA" in d and "IdUsuario" in d and "EXTERNO" in d and "USUARIO" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (7) Identidad (NEGATIVA/EXTERNO => NULL, FIRMA USUARIO => NOT NULL)", chk_7, str(checks_auditoria))

    # (8) FIRMA USUARIO => IdFirmaUsuario NOT NULL, FIRMA EXTERNO => IdFirmaUsuario NULL
    chk_8 = any("IdFirmaUsuario" in d and "USUARIO" in d and "EXTERNO" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (8) FIRMA USUARIO => IdFirmaUsuario NOT NULL, EXTERNO => NULL", chk_8, str(checks_auditoria))

    # (9) TipoFirmante='EXTERNO' <=> NivelAutenticacion='CAPTURA_EXTERNA'
    chk_9 = any("TipoFirmante" in d and "EXTERNO" in d and "NivelAutenticacion" in d and "CAPTURA_EXTERNA" in d for d in checks_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: CHECK (9) TipoFirmante='EXTERNO' <=> NivelAutenticacion='CAPTURA_EXTERNA'", chk_9, str(checks_auditoria))

    # (10) Coherencia de autenticación y evidencia externa
    chk_10 = any("chk_firma_auditoria_coherencia_auth" in k for k in checks_auditoria.keys()) and any("chk_evidencia_externo_negativa" in k for k in checks_auditoria.keys())
    registrar_resultado("FirmaReporteAuditoria: CHECK (10) Coherencia autenticación y evidencia externa", chk_10, str(checks_auditoria))

    # Sin DEFAULTs peligrosos en FirmaReporteAuditoria
    cur.execute("""
        SELECT column_name, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'FirmaReporteAuditoria';
    """)
    cols_auditoria = {r[0]: r[1] for r in cur.fetchall()}
    sin_defaults = ["MetodoAuth", "Aal", "NivelAutenticacion", "TipoFirmante", "TipoEvento", "BaseAutorizacion", "VersionFormatoHash", "ClaveSlot", "Secuencia"]
    for col in sin_defaults:
        def_val = cols_auditoria.get(col)
        registrar_resultado(f"FirmaReporteAuditoria: Columna '{col}' SIN DEFAULT", def_val is None, f"Tiene default={def_val}")

    # Triggers en FirmaReporteAuditoria
    cur.execute("""
        SELECT tgname, proname, prosrc
        FROM pg_trigger tg
        JOIN pg_proc p ON tg.tgfoid = p.oid
        JOIN pg_class c ON tg.tgrelid = c.oid
        WHERE c.relname = 'FirmaReporteAuditoria' AND NOT tg.tgisinternal;
    """)
    trgs_auditoria = {r[0]: (r[1], r[2]) for r in cur.fetchall()}

    has_inmutable = any("inmutable" in t or "bloquear" in t for t in trgs_auditoria.keys())
    registrar_resultado("FirmaReporteAuditoria: Trigger inmutabilidad (UPDATE/DELETE bloqueados)", has_inmutable, str(list(trgs_auditoria.keys())))

    has_truncate = any("truncate" in t for t in trgs_auditoria.keys())
    registrar_resultado("FirmaReporteAuditoria: Trigger truncate bloqueado", has_truncate, str(list(trgs_auditoria.keys())))

    has_hash_previo = any("hash_previo" in t for t in trgs_auditoria.keys())
    registrar_resultado("FirmaReporteAuditoria: Trigger validación hash previo", has_hash_previo, str(list(trgs_auditoria.keys())))

    has_v3 = False
    v3_body = ""
    for name, (proname, body) in trgs_auditoria.items():
        if "version_hash_v3" in name or "v3" in name:
            has_v3 = True
            v3_body = body
            break
    registrar_resultado("FirmaReporteAuditoria: Trigger versión hash v3 (falla si NULL u otro valor)", has_v3, "No encontrado")
    if has_v3:
        print("\n--- CUERPO DE LA FUNCIÓN fn_trg_exigir_version_hash_v3 ---")
        print(v3_body.strip())
        print("----------------------------------------------------------\n")

    # UNIQUEs en FirmaReporteAuditoria
    cur.execute("""
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE tablename = 'FirmaReporteAuditoria';
    """)
    indexes_auditoria = {r[0]: r[1] for r in cur.fetchall()}
    has_uq_slot = any("IdReporteFirmable" in idx and "ClaveSlot" in idx for idx in indexes_auditoria.values())
    has_uq_sec = any("IdReporteFirmable" in idx and "Secuencia" in idx for idx in indexes_auditoria.values())
    has_uq_user = any("IdReporteFirmable" in idx and "IdUsuario" in idx and "WHERE" in idx and "NOT NULL" in idx for idx in indexes_auditoria.values())
    registrar_resultado("FirmaReporteAuditoria: UNIQUE (IdReporteFirmable, ClaveSlot)", has_uq_slot, str(indexes_auditoria))
    registrar_resultado("FirmaReporteAuditoria: UNIQUE (IdReporteFirmable, Secuencia)", has_uq_sec, str(indexes_auditoria))
    registrar_resultado("FirmaReporteAuditoria: UNIQUE parcial (IdReporteFirmable, IdUsuario) WHERE IdUsuario IS NOT NULL", has_uq_user, str(indexes_auditoria))

    # ---------------------------------------------------------
    # 2. FirmaTicket
    # ---------------------------------------------------------
    cur.execute("""
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = 'FirmaTicket' AND c.contype = 'c';
    """)
    checks_ticket = {r[0]: r[1] for r in cur.fetchall()}

    cur.execute("""
        SELECT column_name, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'FirmaTicket';
    """)
    cols_ticket = {r[0]: (r[1], r[2]) for r in cur.fetchall()}

    # TipoTicket IN ('USUARIO','EXTERNO') solamente
    chk_ticket_tipo = any("TipoTicket" in d and "'USUARIO'" in d and "'EXTERNO'" in d and "'STEP_UP'" not in d for d in checks_ticket.values())
    registrar_resultado("FirmaTicket: CHECK TipoTicket IN ('USUARIO','EXTERNO') solamente", chk_ticket_tipo, str(checks_ticket))

    # Sin default en TipoTicket
    def_tipo_ticket = cols_ticket.get("TipoTicket", (None, None))[1]
    registrar_resultado("FirmaTicket: TipoTicket SIN DEFAULT", def_tipo_ticket is None, f"Default: {def_tipo_ticket}")

    # ClaveSlot NOT NULL
    null_clave_slot = cols_ticket.get("ClaveSlot", (None, None))[0]
    registrar_resultado("FirmaTicket: ClaveSlot NOT NULL", null_clave_slot == "NO", f"is_nullable: {null_clave_slot}")

    # Coherencia EXTERNO/USUARIO
    chk_ticket_coherencia = any("chk_firma_ticket_coherencia" in k and "'EXTERNO'" in d and "IdUsuarioEmisor" in d and "IdDispositivo" in d and "'STEP_UP'" not in d for k, d in checks_ticket.items())
    registrar_resultado("FirmaTicket: CHECK coherencia EXTERNO / USUARIO estricta (sin STEP_UP)", chk_ticket_coherencia, str(checks_ticket))

    # ---------------------------------------------------------
    # 3. PermisoFirmaUsuario
    # ---------------------------------------------------------
    cur.execute("""
        SELECT conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = 'PermisoFirmaUsuario' AND c.contype = 'c';
    """)
    checks_permiso = {r[0]: r[1] for r in cur.fetchall()}

    cur.execute("""
        SELECT column_name, data_type, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'PermisoFirmaUsuario';
    """)
    cols_permiso = {r[0]: (r[1], r[2], r[3]) for r in cur.fetchall()}

    # Tipo bigint en IdPermiso
    tipo_id_permiso = cols_permiso.get("IdPermiso", (None, None, None))[0]
    registrar_resultado("PermisoFirmaUsuario: IdPermiso es de tipo 'bigint'", tipo_id_permiso == "bigint", f"Tipo actual: {tipo_id_permiso}")

    # Sin default en Accion ni Efecto
    def_accion = cols_permiso.get("Accion", (None, None, None))[2]
    def_efecto = cols_permiso.get("Efecto", (None, None, None))[2]
    registrar_resultado("PermisoFirmaUsuario: Accion SIN DEFAULT", def_accion is None, f"Default: {def_accion}")
    registrar_resultado("PermisoFirmaUsuario: Efecto SIN DEFAULT", def_efecto is None, f"Default: {def_efecto}")

    # Motivo NOT NULL con longitud >= 10
    null_motivo = cols_permiso.get("Motivo", (None, None, None))[1]
    has_chk_motivo = any("Motivo" in d and ("10" in d or "length" in d) for d in checks_permiso.values())
    registrar_resultado("PermisoFirmaUsuario: Motivo NOT NULL con longitud >= 10", (null_motivo == "NO" and has_chk_motivo), f"nullable={null_motivo}, chk={checks_permiso}")

    # CHECK Accion IN ('CREAR','FIRMAR','VER'), Efecto IN ('PERMITIR','DENEGAR')
    chk_accion = any("Accion" in d and "'CREAR'" in d and "'FIRMAR'" in d and "'VER'" in d for d in checks_permiso.values())
    chk_efecto = any("Efecto" in d and "'PERMITIR'" in d and "'DENEGAR'" in d for d in checks_permiso.values())
    registrar_resultado("PermisoFirmaUsuario: CHECK Accion IN ('CREAR','FIRMAR','VER')", chk_accion, str(checks_permiso))
    registrar_resultado("PermisoFirmaUsuario: CHECK Efecto IN ('PERMITIR','DENEGAR')", chk_efecto, str(checks_permiso))

    # IdUsuario <> OtorgadoPor
    chk_no_auto = any("IdUsuario" in d and "OtorgadoPor" in d and "<>" in d for d in checks_permiso.values())
    registrar_resultado("PermisoFirmaUsuario: CHECK IdUsuario <> OtorgadoPor", chk_no_auto, str(checks_permiso))

    # RevocadoPor y FechaRevocado ambos o ninguno
    chk_revocado = any("RevocadoPor" in d and "FechaRevocado" in d for d in checks_permiso.values())
    registrar_resultado("PermisoFirmaUsuario: CHECK RevocadoPor y FechaRevocado ambos o ninguno", chk_revocado, str(checks_permiso))

    # Trigger que bloquea DELETE y todo UPDATE salvo revocar
    cur.execute("""
        SELECT tgname, proname, prosrc
        FROM pg_trigger tg
        JOIN pg_proc p ON tg.tgfoid = p.oid
        JOIN pg_class c ON tg.tgrelid = c.oid
        WHERE c.relname = 'PermisoFirmaUsuario' AND NOT tg.tgisinternal;
    """)
    trgs_permiso = {r[0]: (r[1], r[2]) for r in cur.fetchall()}
    has_trg_permiso = any("inmutable" in t for t in trgs_permiso.keys())
    registrar_resultado("PermisoFirmaUsuario: Trigger bloquea DELETE y todo UPDATE salvo revocar", has_trg_permiso, str(list(trgs_permiso.keys())))

    # ---------------------------------------------------------
    # 4. ReporteFirmable
    # ---------------------------------------------------------
    cur.execute("""
        SELECT column_name, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ReporteFirmable';
    """)
    cols_reporte = {r[0]: r[1] for r in cur.fetchall()}
    def_sucursal = cols_reporte.get("IdSucursal")
    registrar_resultado("ReporteFirmable: IdSucursal SIN DEFAULT", def_sucursal is None, f"Default: {def_sucursal}")

    cur.execute("""
        SELECT tgname, proname, prosrc
        FROM pg_trigger tg
        JOIN pg_proc p ON tg.tgfoid = p.oid
        JOIN pg_class c ON tg.tgrelid = c.oid
        WHERE c.relname = 'ReporteFirmable' AND NOT tg.tgisinternal;
    """)
    trgs_reporte = {r[0]: (r[1], r[2]) for r in cur.fetchall()}

    has_trg_congelados = False
    for name, (proname, body) in trgs_reporte.items():
        if "inmutabilidad" in name and "TipoReporte" in body and "SlotsSnapshot" in body and "Sha256Contenido" in body:
            has_trg_congelados = True
            break
    registrar_resultado("ReporteFirmable: Trigger campos congelados e inmutabilidad", has_trg_congelados, str(list(trgs_reporte.keys())))

    # ---------------------------------------------------------
    # 5. Triggers de auditoría en ReporteTipo y ReporteTipoFirmante
    # ---------------------------------------------------------
    for tbl in ["ReporteTipo", "ReporteTipoFirmante"]:
        cur.execute("""
            SELECT tgname, proname
            FROM pg_trigger tg
            JOIN pg_proc p ON tg.tgfoid = p.oid
            JOIN pg_class c ON tg.tgrelid = c.oid
            WHERE c.relname = %s AND NOT tg.tgisinternal;
        """, (tbl,))
        trgs = [r[0] for r in cur.fetchall()]
        has_audit_trg = any("audit" in t for t in trgs)
        registrar_resultado(f"{tbl}: Trigger de auditoría hacia AuditLog", has_audit_trg, str(trgs))

    # AuditLog append-only
    cur.execute("""
        SELECT tgname, proname
        FROM pg_trigger tg
        JOIN pg_proc p ON tg.tgfoid = p.oid
        JOIN pg_class c ON tg.tgrelid = c.oid
        WHERE c.relname = 'AuditLog' AND NOT tg.tgisinternal;
    """)
    trgs_audit = [r[0] for r in cur.fetchall()]
    has_audit_mod = any("bloquear_modificacion" in t for t in trgs_audit)
    has_audit_trun = any("bloquear_truncate" in t or "truncate" in t for t in trgs_audit)
    registrar_resultado("AuditLog: Append-only (UPDATE, DELETE bloqueados)", has_audit_mod, str(trgs_audit))
    registrar_resultado("AuditLog: Append-only (TRUNCATE bloqueado)", has_audit_trun, str(trgs_audit))

    # ---------------------------------------------------------
    # 6. FKs ON DELETE RESTRICT en todas las tablas de firma
    # ---------------------------------------------------------
    cur.execute("""
        SELECT c.conname, t.relname, c.confdeltype
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = ANY(%s) AND c.contype = 'f';
    """, (TABLAS_FIRMA,))
    fks_no_restrict = [f"{r[1]}.{r[0]} (deltype={r[2]})" for r in cur.fetchall() if r[2] != 'r']
    registrar_resultado("Todas las Foreign Keys de tablas de firma son ON DELETE RESTRICT", len(fks_no_restrict) == 0, str(fks_no_restrict))

    # ---------------------------------------------------------
    # 7. RLS enabled + forced en todas las tablas de firma
    # ---------------------------------------------------------
    cur.execute("""
        SELECT relname, relrowsecurity, relforcerowsecurity
        FROM pg_class
        WHERE relname = ANY(%s);
    """, (TABLAS_FIRMA,))
    rls_incompletas = [r[0] for r in cur.fetchall() if not (r[1] and r[2])]
    registrar_resultado("Todas las tablas de firma tienen RLS ENABLED + FORCED", len(rls_incompletas) == 0, str(rls_incompletas))

    # ---------------------------------------------------------
    # 8. Reglas de Negocio de Matriz de Firmas y Registro (Fase 9.0)
    # ---------------------------------------------------------
    import re
    from app.Reportes.Registro import REGISTRO_REPORTES

    # Consultar todos los tipos activos en la BD
    cur.execute("""
        SELECT "TipoReporte", "Activo"
        FROM public."ReporteTipo"
        WHERE "Activo" = true;
    """)
    tipos_activos = [r[0] for r in cur.fetchall()]

    # (a) Todo tipo activo tiene generador registrado y modelo de parámetros en REGISTRO_REPORTES
    tipos_sin_generador = []
    for t in tipos_activos:
        cfg = REGISTRO_REPORTES.get(t)
        if not cfg or not cfg.get("generador") or not cfg.get("modelo_parametros"):
            tipos_sin_generador.append(t)
    registrar_resultado(
        "ReporteTipo: Todo tipo activo tiene generador y modelo registrados en REGISTRO_REPORTES",
        len(tipos_sin_generador) == 0,
        f"Tipos sin generador: {tipos_sin_generador}"
    )

    # (b) Todo tipo activo tiene slots configurados en ReporteTipoFirmante
    cur.execute("""
        SELECT "TipoReporte", "ClaveSlot", "GrupoOrden", "NivelAutenticacion", "TipoFirmante"
        FROM public."ReporteTipoFirmante"
        ORDER BY "TipoReporte", "GrupoOrden", "Orden";
    """)
    rows_slots = cur.fetchall()

    slots_por_tipo = {}
    for t_rep, c_slot, g_ord, n_aut, t_fir in rows_slots:
        slots_por_tipo.setdefault(t_rep, []).append({
            "clave": c_slot,
            "grupo": g_ord,
            "nivel": n_aut,
            "tipo_firmante": t_fir
        })

    tipos_activos_sin_slots = [t for t in tipos_activos if t not in slots_por_tipo or len(slots_por_tipo[t]) == 0]
    registrar_resultado(
        "ReporteTipoFirmante: Todo tipo activo tiene al menos un slot configurado",
        len(tipos_activos_sin_slots) == 0,
        f"Tipos sin slots: {tipos_activos_sin_slots}"
    )

    # (c) ClaveSlot cumple formato determinista ^[A-Z0-9_]{1,32}$
    regex_slot = re.compile(r"^[A-Z0-9_]{1,32}$")
    slots_invalidos = []
    grupos_discontinuos = []

    for t_rep, slist in slots_por_tipo.items():
        if t_rep not in tipos_activos:
            continue
        # Validar regex claves
        for s in slist:
            if not regex_slot.match(s["clave"]):
                slots_invalidos.append(f"{t_rep}.{s['clave']}")

        # Validar que GrupoOrden sea consecutivo iniciando en 1
        grupos_unicos = sorted(list(set(s["grupo"] for s in slist)))
        grupos_esperados = list(range(1, len(grupos_unicos) + 1))
        if grupos_unicos != grupos_esperados:
            grupos_discontinuos.append(f"{t_rep} (grupos: {grupos_unicos}, esperados: {grupos_esperados})")

    registrar_resultado(
        "ReporteTipoFirmante: Todas las ClaveSlot cumplen formato ^[A-Z0-9_]{1,32}$",
        len(slots_invalidos) == 0,
        f"Slots con formato inválido: {slots_invalidos}"
    )

    registrar_resultado(
        "ReporteTipoFirmante: GrupoOrden es estrictamente consecutivo desde 1",
        len(grupos_discontinuos) == 0,
        f"Tipos con saltos de grupo: {grupos_discontinuos}"
    )

    # (d) Columna RequierePermisoExplicito existe, es NOT NULL y sin DEFAULT
    cur.execute("""
        SELECT is_nullable, column_default 
        FROM information_schema.columns 
        WHERE table_schema = 'public' 
          AND table_name = 'ReporteTipoFirmante' 
          AND column_name = 'RequierePermisoExplicito';
    """)
    r_perm_exp = cur.fetchone()
    registrar_resultado(
        "ReporteTipoFirmante: Columna 'RequierePermisoExplicito' existe, es NOT NULL y sin DEFAULT",
        bool(r_perm_exp and r_perm_exp[0] == "NO" and r_perm_exp[1] is None),
        f"Columna RequierePermisoExplicito: {r_perm_exp}"
    )

    # (e) GERENCIA_GENERAL nunca debe tener un rol distinto de [3] (B1)
    cur.execute("""
        SELECT "TipoReporte", "ClaveSlot", "IdRolesPermitidos"
        FROM public."ReporteTipoFirmante"
        WHERE "ClaveSlot" = 'GERENCIA_GENERAL';
    """)
    slots_gg = cur.fetchall()
    gg_invalidos = [f"{t}.{c}: {r}" for t, c, r in slots_gg if r != [3]]
    registrar_resultado(
        "ReporteTipoFirmante: Slot GERENCIA_GENERAL tiene estrictamente IdRolesPermitidos = [3]",
        len(gg_invalidos) == 0 and len(slots_gg) > 0,
        f"Slots GERENCIA_GENERAL con roles inválidos: {gg_invalidos}"
    )

    print("=" * 80)
    print(f"RESUMEN AUDITORÍA: {len(exitos)} REGLAS OK, {len(fallas)} REGLAS CON FALLA")
    print("=" * 80)

    if fallas:
        print("\nDETALLE DE FALLAS:")
        for r, d in fallas:
            print(f" - {r}: {d}")
        sys.exit(1)
    else:
        print("\nTodas las reglas del contrato de esquema pasaron exitosamente.")
        sys.exit(0)


if __name__ == "__main__":
    main()
