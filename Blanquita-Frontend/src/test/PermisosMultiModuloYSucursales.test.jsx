import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { onRequest } from '../middleware';
import * as authServer from '../lib/auth-server';
import { validarRolServidor } from '../lib/auth-server';
import SideBar from '@/components/layout/SideBar';
import NotificacionesBell from '@/components/common/NotificacionesBell';
import ModalPermisosUsuario from '@/components/Admin/Roles/ModalPermisosUsuario';
import {
  guardarPermisosUsuarioEnCliente,
  obtenerUsuarioConPermisosGuardados,
} from '@/constants/RolesPermisos';

const mockBranchState = vi.hoisted(() => ({
  sucursalActiva: 1,
  sucursalesPermitidas: [1],
  puedeVerTodas: false,
  cambiarSucursal: vi.fn(),
}));

vi.mock('@/stores/branchStore', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useBranch: () => mockBranchState,
  };
});

describe('Permisos Multi-Módulo y Aislamiento por Sucursales', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    mockBranchState.sucursalActiva = 1;
    mockBranchState.sucursalesPermitidas = [1];
    mockBranchState.puedeVerTodas = false;
  });

  function crearContexto(pathname, sesionPersonalizada) {
    vi.spyOn(authServer, 'resolverSesion').mockResolvedValue(sesionPersonalizada);
    const context = {
      url: new URL(`http://localhost:4321${pathname}`),
      request: new Request(`http://localhost:4321${pathname}`, {
        headers: { accept: 'text/html' },
      }),
      cookies: {
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn(),
      },
      locals: {},
      redirect: vi.fn((destino) => new Response(null, { status: 302, headers: { Location: destino } })),
    };
    const next = vi.fn(() => new Response('OK', { status: 200 }));
    return { context, next };
  }

  it('Middleware permite a Rol 5 con permiso personalizado acceder a /contabilidad/caja y bloquea /contabilidad/bancos con 403', async () => {
    const sesion = {
      IdUsuario: 50,
      IdRol: 5,
      IsAdmin: false,
      personalizado: true,
      permisosPersonalizados: {
        logistica: { ver: true, editar: true, eliminar: false, partes: { inicio: true, rutas: true } },
        contabilidad: { ver: true, editar: false, eliminar: false, partes: { caja: true, bancos: false } },
      },
    };

    const reqPermitido = crearContexto('/contabilidad/caja', { ...sesion });
    const resPermitido = await onRequest(reqPermitido.context, reqPermitido.next);
    expect(resPermitido.status).toBe(200);
    expect(reqPermitido.context.locals.rutaActual).toBe('/contabilidad/caja');

    const reqDenegado = crearContexto('/contabilidad/bancos', { ...sesion });
    const resDenegado = await onRequest(reqDenegado.context, reqDenegado.next);
    expect(resDenegado.status).toBe(403);
  });

  it('validarRolServidor respeta permisos personalizados en rutas autorizadas y bloquea las no autorizadas', () => {
    const usuario = {
      IdUsuario: 50,
      IdRol: 5,
      IsAdmin: false,
      personalizado: true,
      permisosPersonalizados: {
        contabilidad: { ver: true, partes: { caja: true, bancos: false } },
      },
    };

    const ok = validarRolServidor({ usuario, rutaActual: '/contabilidad/caja' }, [4]);
    expect(ok.permitido).toBe(true);
    expect(ok.status).toBe(200);

    const denegado = validarRolServidor({ usuario, rutaActual: '/contabilidad/bancos' }, [4]);
    expect(denegado.permitido).toBe(false);
    expect(denegado.status).toBe(403);
  });

  it('SideBar agrupa opciones autorizadas de distintos módulos dentro de su acordeón correspondiente', () => {
    const usuario = {
      IdUsuario: 50,
      IdRol: 5,
      IsAdmin: false,
      PrimerNombre: 'Carlos',
      ApellidoPaterno: 'Mendoza',
      personalizado: true,
      permisosPersonalizados: {
        logistica: { ver: true, partes: { inicio: true, rutas: true } },
        contabilidad: { ver: true, partes: { caja: true } },
        rrhh: { ver: true, partes: { planillas: true } },
      },
    };

    render(<SideBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/logistica/inicio" />);

    expect(screen.getByText('Logística')).toBeTruthy();
    expect(screen.getByText('Contabilidad')).toBeTruthy();
    expect(screen.getByText('Recursos Humanos')).toBeTruthy();

    fireEvent.click(screen.getByText('Contabilidad'));
    expect(screen.getByText('Caja & Rendiciones')).toBeTruthy();

    fireEvent.click(screen.getByText('Recursos Humanos'));
    expect(screen.getByText(/Planillas/i)).toBeTruthy();
  });

  it('NotificacionesBell filtra notificaciones por módulo permitido y sucursales permitidas', () => {
    mockBranchState.sucursalActiva = 1;
    mockBranchState.sucursalesPermitidas = [1];
    mockBranchState.puedeVerTodas = false;

    const iniciales = [
      {
        id: 'n-carga-sucre',
        tipo: 'solicitud_carga',
        categoria: 'CARGA',
        titulo: 'Carga Sucre Permitida',
        idSucursal: 1,
        leida: false,
        creadoEn: Date.now(),
      },
      {
        id: 'n-carga-potosi',
        tipo: 'solicitud_carga',
        categoria: 'CARGA',
        titulo: 'Carga Potosí Bloqueada',
        idSucursal: 2,
        leida: false,
        creadoEn: Date.now(),
      },
      {
        id: 'n-rrhh-sucre',
        tipo: 'planilla',
        categoria: 'RRHH',
        titulo: 'Planilla RRHH Bloqueada para Supervisor',
        idSucursal: 1,
        leida: false,
        creadoEn: Date.now(),
      },
    ];
    localStorage.setItem('blanquita_notificaciones_v2', JSON.stringify(iniciales));

    render(<NotificacionesBell idRol={5} esAdmin={false} />);
    const bellBtn = screen.getByLabelText(/Notificaciones/i);
    fireEvent.click(bellBtn);

    expect(screen.getByText('Carga Sucre Permitida')).toBeTruthy();
    expect(screen.queryByText('Carga Potosí Bloqueada')).toBeNull();
    expect(screen.queryByText('Planilla RRHH Bloqueada para Supervisor')).toBeNull();
  });

  it('guardarPermisosUsuarioEnCliente persiste usuarios nuevos en localStorage y ModalPermisosUsuario oculta botones CRUD', () => {
    const permisosCustom = {
      contabilidad: { ver: true, crear: true, editar: true, eliminar: true, aprobar: true, partes: { caja: true } },
    };
    guardarPermisosUsuarioEnCliente(999, permisosCustom, true);
    const recuperado = obtenerUsuarioConPermisosGuardados({ IdUsuario: 999, IdRol: 5 });
    expect(recuperado.personalizado).toBe(true);
    expect(recuperado.permisosPersonalizados?.contabilidad?.partes?.caja).toBe(true);

    render(
      <ModalPermisosUsuario
        abierto={true}
        onCerrar={vi.fn()}
        onGuardar={vi.fn()}
        usuario={{
          id: 999,
          nombre: 'Usuario Prueba',
          usuario: 'user_999',
          idRol: 5,
          idSucursal: 1,
          puedeVerTodas: false,
          sucursalesPermitidas: [1],
          personalizado: true,
          permisosPersonalizados: permisosCustom,
        }}
      />
    );

    expect(screen.queryByText('Lectura / Ver')).toBeNull();
    expect(screen.queryByText('Aprobar / Cerrar')).toBeNull();
    expect(screen.getByText('Sucre (Central)')).toBeTruthy();
  });
});
