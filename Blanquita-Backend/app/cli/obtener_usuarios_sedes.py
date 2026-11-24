from app.Config.supabase import get_db
from sqlalchemy import text

db = next(get_db())

q = text("""
SELECT u."IdUsuario", u."PrimerNombre" || ' ' || coalesce(u."ApellidoPaterno", '') as "NombreCompleto",
       u."IdRol", r."NombreRol" as "Rol", u."IdSucursal",
       coalesce(bool_or(usp.puede_ver_todas), false) as "Multisede",
       coalesce(string_agg(usp.id_sucursal::text, ','), 'Ninguna') as "SedesPermiso"
FROM public."Usuario" u
LEFT JOIN public."Rol" r ON u."IdRol" = r."IdRol"
LEFT JOIN public.usuario_sucursal_permiso usp ON u."IdUsuario" = usp.id_usuario
GROUP BY u."IdUsuario", u."PrimerNombre", u."ApellidoPaterno", u."IdRol", r."NombreRol", u."IdSucursal"
ORDER BY u."IdUsuario";
""")
filas = db.execute(q).mappings().all()
print(f"{'ID':<4} | {'Nombre':<25} | {'Rol':<22} | {'IdSucursal':<10} | {'Multisede':<10} | {'SedesPermiso'}")
print("-" * 88)
for f in filas:
    print(f"{f['IdUsuario']:<4} | {str(f['NombreCompleto'])[:25]:<25} | {str(f['Rol'])[:22]:<22} | {str(f['IdSucursal']):<10} | {str(f['Multisede']):<10} | {f['SedesPermiso']}")
