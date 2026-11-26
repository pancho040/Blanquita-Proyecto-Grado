import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ThemeToggle from '@/components/layout/ThemeToggle';
import NavBar from '@/components/layout/NavBar';
import SideBar from '@/components/layout/SideBar';
import PerfilUnificado from '@/components/Usuario/PerfilUnificado';

vi.mock('@/lib/logout-client', () => ({ cerrarSesion: vi.fn() }));
vi.mock('@/stores/branchStore', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useBranch: () => ({
      sucursalActiva: 1,
      sucursalesPermitidas: [1],
      puedeVerTodas: false,
      cambiarSucursal: vi.fn(),
    }),
  };
});
vi.mock('@/components/common/NotificacionesBell', () => ({ default: () => <div data-testid="notif-bell" /> }));
vi.mock('@/components/common/ToastLiveContainer', () => ({ default: () => null }));
vi.mock('@/components/Logistica/Reparto/HostModalAprobarCarga', () => ({ default: () => null }));
vi.mock('@/components/Usuario/Perfil', () => ({ default: () => <div>DatosMock</div> }));
vi.mock('@/components/Firma/RegistrarFirma', () => ({ default: () => <div>FirmaMock</div> }));
vi.mock('@/components/Seguridad/ActivarMfa', () => ({ default: () => <div>MfaMock</div> }));

describe('Bloque 3: Topbar, Sidebar, ThemeToggle y PerfilUnificado', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.removeAttribute('data-theme');
  });

  it('ThemeToggle alterna clase .dark, data-theme y localStorage con try/catch', () => {
    render(<ThemeToggle />);
    const btn = screen.getByRole('button');
    fireEvent.click(btn);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('blanquita_tema')).toBe('dark');

    fireEvent.click(btn);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('NavBar omite rol/nombre y muestra reloj America/La_Paz, campana, tema y salir', () => {
    const usuario = { PrimerNombre: 'Marcos', ApellidoPaterno: 'Condori', IdRol: 4, IsAdmin: false };
    render(<NavBar idRol={4} esAdmin={false} usuario={usuario} rutaInicial="/contabilidad/inicio" />);
    expect(screen.queryByText(/Contabilidad & Finanzas/i)).toBeNull();
    expect(screen.queryByText('Marcos Condori')).toBeNull();
    const reloj = screen.getByTestId('reloj-bolivia');
    expect(reloj.textContent).toMatch(/\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/);
    expect(screen.getByTestId('notif-bell')).toBeTruthy();
    expect(screen.getByLabelText(/Cerrar sesión/i)).toBeTruthy();
  });

  it('SideBar muestra el nombre del usuario sin rol apuntando a /perfil', () => {
    const usuario = { PrimerNombre: 'Lucia', ApellidoPaterno: 'Vargas', IdRol: 4, IsAdmin: false };
    render(<SideBar usuario={usuario} idRol={4} esAdmin={false} rutaInicial="/contabilidad/inicio" abiertoInicial={true} />);
    const linkPerfil = screen.getByTestId('sidebar-perfil-link');
    expect(linkPerfil.getAttribute('href')).toBe('/perfil');
    expect(linkPerfil.textContent).toContain('Lucia Vargas');
    expect(linkPerfil.textContent).not.toContain('Contador');
  });

  it('SideBar agrupa siempre opciones de Logística y Contabilidad dentro de su módulo correspondiente', () => {
    const supervisor = { PrimerNombre: 'Marco', ApellidoPaterno: 'Lopez', IdRol: 5, IsAdmin: false };
    render(<SideBar usuario={supervisor} idRol={5} esAdmin={false} rutaInicial="/logistica/inicio" abiertoInicial={true} />);
    expect(screen.getByText('Logística')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Perfil$/i })).toBeNull();
  });

  it('PerfilUnificado renderiza los 5 tabs y permite navegar entre ellos', () => {
    const usuario = { PrimerNombre: 'Lucia', ApellidoPaterno: 'Vargas', IdRol: 4 };
    render(<PerfilUnificado usuario={usuario} />);
    expect(screen.getByRole('tab', { name: /Datos/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Mi firma/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Seguridad/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Contraseña/i })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Preferencias/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Mi firma/i }));
    expect(screen.getByText('FirmaMock')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: /Seguridad/i }));
    expect(screen.getByText('MfaMock')).toBeTruthy();
  });
});
