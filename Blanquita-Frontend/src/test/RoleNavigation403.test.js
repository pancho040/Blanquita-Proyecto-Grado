import { describe, it, expect, vi, beforeEach } from 'vitest';
import { onRequest } from '../middleware';
import * as authServer from '../lib/auth-server';

describe('Matriz de Navegación por Rol y Respuestas 403 (Sin 302 silencioso)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function simularPeticion(pathname, sesionUsuario = null, accept = 'text/html') {
    if (sesionUsuario) {
      vi.spyOn(authServer, 'resolverSesion').mockResolvedValue({
        IdUsuario: sesionUsuario.IdUsuario ?? 1,
        IdRol: sesionUsuario.IdRol,
        IsAdmin: Boolean(sesionUsuario.IsAdmin),
        personalizado: false,
        permisosPersonalizados: null
      });
    } else {
      vi.spyOn(authServer, 'resolverSesion').mockResolvedValue(null);
    }

    const context = {
      url: new URL(`http://localhost:4321${pathname}`),
      request: new Request(`http://localhost:4321${pathname}`, {
        headers: { accept }
      }),
      cookies: {
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn()
      },
      locals: {},
      redirect: vi.fn((destino) => {
        return new Response(null, {
          status: 302,
          headers: { Location: destino }
        });
      })
    };

    const next = vi.fn(() => new Response('OK_AUTORIZADO', { status: 200 }));

    return { context, next };
  }

  const MATRIZ_PRUEBAS = [
    // Rol 4 (Contador)
    { rol: 4, rolNombre: 'Contador', ruta: '/perfil', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/inicio', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/documentos', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/firma/mi-firma', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/seguridad/mfa', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/aprobaciones', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/contador/notas-venta', statusEsperado: 200 },
    { rol: 4, rolNombre: 'Contador', ruta: '/admin/usuarios', statusEsperado: 403 },
    { rol: 4, rolNombre: 'Contador', ruta: '/supervisor/inicio', statusEsperado: 403 },

    // Rol 5 (Supervisor)
    { rol: 5, rolNombre: 'Supervisor', ruta: '/perfil', statusEsperado: 200 },
    { rol: 5, rolNombre: 'Supervisor', ruta: '/supervisor/inicio', statusEsperado: 200 },
    { rol: 5, rolNombre: 'Supervisor', ruta: '/contador/inicio', statusEsperado: 403 },
    { rol: 5, rolNombre: 'Supervisor', ruta: '/contador/notas-venta', statusEsperado: 403 },
    { rol: 5, rolNombre: 'Supervisor', ruta: '/contador/firma/mi-firma', statusEsperado: 403 },
    { rol: 5, rolNombre: 'Supervisor', ruta: '/contador/seguridad/mfa', statusEsperado: 403 },

    // Rol 6 (Repartidor / Chofer)
    { rol: 6, rolNombre: 'Repartidor', ruta: '/repartidor/inicio', statusEsperado: 200 },
    { rol: 6, rolNombre: 'Repartidor', ruta: '/contador/inicio', statusEsperado: 403 },
    { rol: 6, rolNombre: 'Repartidor', ruta: '/admin/usuarios', statusEsperado: 403 },

    // Rol 1 (Operador)
    { rol: 1, rolNombre: 'Operador', ruta: '/operador/inicio', statusEsperado: 200 },
    { rol: 1, rolNombre: 'Operador', ruta: '/contador/inicio', statusEsperado: 403 },

    // Rol 2 (Encargado)
    { rol: 2, rolNombre: 'Encargado', ruta: '/encargado/inicio', statusEsperado: 200 },
    { rol: 2, rolNombre: 'Encargado', ruta: '/contador/inicio', statusEsperado: 403 },

    // Rol 3 (Gerente General)
    { rol: 3, rolNombre: 'Gerente General', ruta: '/gerente/inicio', statusEsperado: 200 },
    { rol: 3, rolNombre: 'Gerente General', ruta: '/admin/roles', statusEsperado: 200 },
    { rol: 3, rolNombre: 'Gerente General', ruta: '/contador/inicio', statusEsperado: 200 },

    // IsAdmin (Administrador total)
    { rol: 5, rolNombre: 'Admin(Rol 5+IsAdmin)', isAdmin: true, ruta: '/contador/inicio', statusEsperado: 200 },
    { rol: 5, rolNombre: 'Admin(Rol 5+IsAdmin)', isAdmin: true, ruta: '/admin/usuarios', statusEsperado: 200 },

    // No autenticado
    { rol: null, rolNombre: 'Anónimo', ruta: '/contador/inicio', statusEsperado: 302 }
  ];

  MATRIZ_PRUEBAS.forEach(({ rol, rolNombre, isAdmin, ruta, statusEsperado }) => {
    it(`${rolNombre} navegando a ${ruta} -> responde HTTP ${statusEsperado}`, async () => {
      const sesion = rol !== null ? { IdRol: rol, IsAdmin: Boolean(isAdmin) } : null;
      const { context, next } = simularPeticion(ruta, sesion);

      const res = await onRequest(context, next);

      expect(res.status).toBe(statusEsperado);

      if (statusEsperado === 403) {
        expect(context.redirect).not.toHaveBeenCalled();
        const bodyText = await res.text();
        expect(bodyText).toContain('403');
      } else if (statusEsperado === 302) {
        expect(context.redirect).toHaveBeenCalled();
      } else if (statusEsperado === 200) {
        expect(next).toHaveBeenCalled();
      }
    });
  });
});
