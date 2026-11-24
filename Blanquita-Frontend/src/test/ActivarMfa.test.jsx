import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ActivarMfa from '@/components/Seguridad/ActivarMfa';
import * as firmaService from '@/services/Firma/firmaService';
import QRCode from 'qrcode';

vi.mock('@/services/Firma/firmaService', () => ({
  obtenerMfaEstado: vi.fn(),
  iniciarInscripcionMfa: vi.fn(),
  confirmarInscripcionMfa: vi.fn(),
  desactivarMfa: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: {
    toCanvas: vi.fn((canvas, uri, opts, cb) => {
      if (cb) cb(null);
    }),
  },
}));

describe('ActivarMfa Component', () => {
  const usuarioMock = {
    IdUsuario: 3,
    PrimerNombre: 'Osvaldo',
    ApellidoPaterno: 'Gerente',
    Correo: 'gerencia@blanquita.com',
    Ci: '1234567',
    IdRol: 3,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('inicia flujo de enrolamiento y renderiza QR localmente', async () => {
    firmaService.obtenerMfaEstado.mockResolvedValue({
      activo: false,
      factores: [],
    });
    firmaService.iniciarInscripcionMfa.mockResolvedValue({
      id: 'factor_123',
      totp: {
        secret: 'JBSWY3DPEHPK3PXP',
        uri: 'otpauth://totp/ERP%20Blanquita:gerencia@blanquita.com?secret=JBSWY3DPEHPK3PXP&issuer=Papelera%20Blanquita',
      },
    });

    render(<ActivarMfa usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Autenticación de Dos Factores \(MFA TOTP\)/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Configurar Autenticador/i })).toBeTruthy();
    });

    const btnConfig = screen.getByRole('button', { name: /Configurar Autenticador/i });
    fireEvent.click(btnConfig);

    await waitFor(() => {
      expect(screen.getByText(/Paso a Paso: Vincula tu Autenticador/i)).toBeTruthy();
      expect(screen.getByDisplayValue('JBSWY3DPEHPK3PXP')).toBeTruthy();
    });

    // Validar que QRCode.toCanvas fue invocado localmente
    expect(QRCode.toCanvas).toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('valida formato de código de 6 dígitos antes de permitir activación', async () => {
    firmaService.obtenerMfaEstado.mockResolvedValue({
      activo: false,
      factores: [],
    });
    firmaService.iniciarInscripcionMfa.mockResolvedValue({
      id: 'factor_123',
      totp: {
        secret: 'JBSWY3DPEHPK3PXP',
      },
    });

    render(<ActivarMfa usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Configurar Autenticador/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Configurar Autenticador/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('000000')).toBeTruthy();
    });

    const inputCodigo = screen.getByPlaceholderText('000000');
    const btnActivar = screen.getByRole('button', { name: 'Activar' });

    // Código incompleto (3 dígitos): botón deshabilitado
    fireEvent.change(inputCodigo, { target: { value: '123' } });
    expect(btnActivar.disabled).toBe(true);

    // Código de 6 dígitos: botón habilitado
    fireEvent.change(inputCodigo, { target: { value: '123456' } });
    expect(btnActivar.disabled).toBe(false);
  });
});
