#!/usr/bin/env python3
"""
Conteo de Firmantes Activos por Slot de Reporte Firmable.
Papelera Blanquita S.R.L. - Fase 9

Evalúa para cada slot de ReporteTipoFirmante cuántos usuarios activos en la base de datos
están efectivamente habilitados para firmar según:
- Roles permitidos (IdRolesPermitidos).
- RequierePermisoExplicito (B3): si True, requiere permiso explícito PERMITIR (rol 3 exento).
- Desglose por sucursal (Sucursal 1 Sucre, Sucursal 2 Potosí).
- Columna PERMISOS_EXPLICITOS_OTORGADOS.
- Marca "[BLOQUEADO salvo Gerente]" si REQ_PERM=True y PERMISOS_EXPLICITOS_OTORGADOS=0.
"""
import os
import sys
from pathlib import Path
from dotenv import load_dotenv
import psycopg2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))
load_dotenv(Path(__file__).resolve().parent.parent.parent / ".env")

DB_URL = os.getenv("DATABASE_URL_ADMIN") or os.getenv("DATABASE_URL")


def main():
    if not DB_URL:
        print("[ERROR] No se encontró DATABASE_URL_ADMIN ni DATABASE_URL.")
        sys.exit(1)

    conn = psycopg2.connect(DB_URL)
    conn.autocommit = True
    cur = conn.cursor()

    cur.execute("""
        SELECT 
            rtf."TipoReporte",
            rtf."ClaveSlot",
            rtf."Etiqueta",
            rtf."TipoFirmante",
            rtf."NivelAutenticacion",
            rtf."GrupoOrden",
            rtf."IdRolesPermitidos",
            rtf."Obligatorio",
            rtf."RequierePermisoExplicito"
        FROM public."ReporteTipoFirmante" rtf
        JOIN public."ReporteTipo" rt ON rtf."TipoReporte" = rt."TipoReporte"
        WHERE rt."Activo" = true
        ORDER BY rtf."TipoReporte", rtf."GrupoOrden", rtf."Orden";
    """)
    slots = cur.fetchall()

    encabezado = (
        f"{'TIPO REPORTE':<19} | {'CLAVE SLOT':<21} | {'GRP':<3} | {'ROLES':<7} | "
        f"{'REQ_PERM':<8} | {'PERM_OTORG':<10} | {'SUC 1':<5} | {'SUC 2':<5} | {'TOTAL':<5} | {'ESTADO / ALERTA'}"
    )
    sep = "=" * len(encabezado)

    print(sep)
    print(encabezado)
    print(sep)

    total_bloqueados_salvo_gerente = 0
    total_deadlocks = 0

    for tipo, clave, etiqueta, tipo_firmante, nivel_auth, grupo, roles, obligatorio, req_permiso in slots:
        if tipo_firmante == "EXTERNO":
            print(
                f"{tipo:<19} | {clave:<21} | {grupo:<3} | {'N/A':<7} | "
                f"{str(req_permiso):<8} | {'N/A':<10} | {'N/A':<5} | {'N/A':<5} | {'EXT':<5} | [OK] Externo (sin cuenta ERP)"
            )
            continue

        roles_list = list(roles) if roles else []

        # 1. Conteo de permisos explícitos otorgados activos (PERMITIR no revocado)
        cur.execute("""
            SELECT COUNT(DISTINCT "IdUsuario")
            FROM public."PermisoFirmaUsuario"
            WHERE "FechaRevocado" IS NULL
              AND "Accion" = 'FIRMAR'
              AND "Efecto" = 'PERMITIR'
              AND ("TipoReporte" IS NULL OR "TipoReporte" = %s)
              AND ("ClaveSlot" IS NULL OR "ClaveSlot" = %s);
        """, (tipo, clave))
        permisos_explicitos_otorgados = cur.fetchone()[0]

        # 2. Conteo de firmantes habilitados por sucursal
        def contar_firmantes_sucursal(id_suc: int = None) -> int:
            filtro_suc = ""
            args_suc = []
            if id_suc is not None:
                filtro_suc = """
                    AND (
                        u."IdSucursal" = %s
                        OR u."IdUsuario" IN (
                            SELECT usp."id_usuario" 
                            FROM public."usuario_sucursal_permiso" usp 
                            WHERE usp."id_sucursal" = %s OR usp."puede_ver_todas" = true
                        )
                    )
                """
                args_suc = [id_suc, id_suc]

            if req_permiso:
                query = f"""
                    WITH denegados AS (
                        SELECT "IdUsuario" FROM public."PermisoFirmaUsuario"
                        WHERE "FechaRevocado" IS NULL 
                          AND "Accion" = 'FIRMAR'
                          AND "Efecto" = 'DENEGAR'
                          AND ("TipoReporte" IS NULL OR "TipoReporte" = %s)
                          AND ("ClaveSlot" IS NULL OR "ClaveSlot" = %s)
                    ),
                    permitidos_explicitos AS (
                        SELECT "IdUsuario" FROM public."PermisoFirmaUsuario"
                        WHERE "FechaRevocado" IS NULL 
                          AND "Accion" = 'FIRMAR'
                          AND "Efecto" = 'PERMITIR'
                          AND ("TipoReporte" IS NULL OR "TipoReporte" = %s)
                          AND ("ClaveSlot" IS NULL OR "ClaveSlot" = %s)
                    )
                    SELECT COUNT(DISTINCT u."IdUsuario")
                    FROM public."Usuario" u
                    WHERE u."IdEstadoUsuario" = 1
                      {filtro_suc}
                      AND u."IdUsuario" NOT IN (SELECT "IdUsuario" FROM denegados)
                      AND (
                          (u."IdRol" = 3 AND 3 = ANY(%s))
                          OR
                          (u."IdRol" = ANY(%s) AND u."IdUsuario" IN (SELECT "IdUsuario" FROM permitidos_explicitos))
                      );
                """
                params = [tipo, clave, tipo, clave] + args_suc + [roles_list, roles_list]
            else:
                query = f"""
                    WITH denegados AS (
                        SELECT "IdUsuario" FROM public."PermisoFirmaUsuario"
                        WHERE "FechaRevocado" IS NULL 
                          AND "Accion" = 'FIRMAR'
                          AND "Efecto" = 'DENEGAR'
                          AND ("TipoReporte" IS NULL OR "TipoReporte" = %s)
                          AND ("ClaveSlot" IS NULL OR "ClaveSlot" = %s)
                    )
                    SELECT COUNT(DISTINCT u."IdUsuario")
                    FROM public."Usuario" u
                    WHERE u."IdEstadoUsuario" = 1
                      {filtro_suc}
                      AND u."IdRol" = ANY(%s)
                      AND u."IdUsuario" NOT IN (SELECT "IdUsuario" FROM denegados);
                """
                params = [tipo, clave] + args_suc + [roles_list]

            cur.execute(query, params)
            return cur.fetchone()[0]

        cnt_suc1 = contar_firmantes_sucursal(1)
        cnt_suc2 = contar_firmantes_sucursal(2)
        cnt_total = contar_firmantes_sucursal(None)

        # 3. Determinación de Estado / Alerta
        if cnt_total == 0:
            alerta = "[ALERTA: 0 FIRMANTES (DEADLOCK)]"
            total_deadlocks += 1
        elif req_permiso and permisos_explicitos_otorgados == 0:
            alerta = "[BLOQUEADO salvo Gerente]"
            total_bloqueados_salvo_gerente += 1
        else:
            alerta = "[OK]"

        print(
            f"{tipo:<19} | {clave:<21} | {grupo:<3} | {str(roles_list):<7} | "
            f"{str(req_permiso):<8} | {permisos_explicitos_otorgados:<10} | {cnt_suc1:<5} | {cnt_suc2:<5} | {cnt_total:<5} | {alerta}"
        )

    print(sep)
    print(f"Total slots evaluados: {len(slots)}")
    print(f"Slots marcados [BLOQUEADO salvo Gerente] (REQ_PERM=True y 0 permisos otorgados): {total_bloqueados_salvo_gerente}")
    print(f"Slots con 0 firmantes en total (deadlock absoluto): {total_deadlocks}")
    print(sep)

    cur.close()
    conn.close()


if __name__ == "__main__":
    main()
