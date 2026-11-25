import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import FirmarDocumento from '@/components/Firma/FirmarDocumento';
import * as firmaService from '@/services/Firma/firmaService';
import { toast } from 'sonner';

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('@/services/Firma/firmaService', () => ({
  obtenerDocumentoDetalle: vi.fn(),
  obtenerConsentimiento: vi.fn(),
  emitirTicketFirma: vi.fn(),
  firmarDocumento: vi.fn(),
  rechazarDocumento: vi.fn(),
  obtenerMfaEstado: vi.fn().mockResolvedValue({ estado: 'ACTIVO', activo: true }),
}));

describe('FirmarDocumento Component', () => {
  const usuarioMock = {
    IdUsuario: 7,
    PrimerNombre: 'Carlos',
    ApellidoPaterno: 'Mamani',
    Ci: '7654321',
    IdRol: 4, // Rol Contador
  };

  const docMock = {
    id: 101,
    codigo_verificacion: 'DOC-101-ABC',
    tipo_reporte: 'FLUJO_CAJA',
    version_actual: 1,
    estado: 'EN_PROCESO',
    sha256_contenido: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    id_sucursal: 1,
    slots: [
      {
        clave_slot: 'CONTABILIDAD',
        nombre_rol: 'Contador General',
        estado: 'PENDIENTE',
        puede_firmar_usuario: true,
        requiere_mfa: true,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('mantiene el botón firmar deshabilitado hasta aceptar el consentimiento', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({
      version: '1.0',
      texto: 'He leído y acepto el contenido íntegro.',
    });

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy();
    });

    const btnFirmar = screen.getByRole('button', { name: /Firmar Documento/i });
    expect(btnFirmar.disabled).toBe(true);

    const checkbox = screen.getByRole('checkbox');
    expect(checkbox.checked).toBe(false);

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(btnFirmar.disabled).toBe(false);
  });

  it('abre modal step-up y no almacena credenciales en localStorage ni sessionStorage', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({
      version: '1.0',
      texto: 'He leído y acepto el contenido íntegro.',
    });
    firmaService.emitirTicketFirma.mockResolvedValue({
      ticket: 'ticket_temporal_123',
      expira_en: new Date(Date.now() + 180000).toISOString(),
    });

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy();
    });

    const checkbox = screen.getByRole('checkbox');
    fireEvent.click(checkbox);

    const btnFirmar = screen.getByRole('button', { name: /Firmar Documento/i });
    fireEvent.click(btnFirmar);

    await waitFor(() => {
      expect(screen.getByText(/Confirmación de Identidad de Firma/i)).toBeTruthy();
      expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy();
    });

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('limpia contraseña y TOTP tras completar la firma exitosamente', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({
      version: '1.0',
      texto: 'He leído y acepto el contenido íntegro.',
    });
    firmaService.emitirTicketFirma.mockResolvedValue({
      ticket: 'ticket_temporal_123',
      expira_en: new Date(Date.now() + 180000).toISOString(),
    });
    firmaService.firmarDocumento.mockResolvedValue({ mensaje: 'Documento firmado exitosamente' });

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy();
    });

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });

    // Ingresar 6 dígitos TOTP simulando paste
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, {
      clipboardData: {
        getData: () => '123456',
      },
    });

    const btnConfirmar = screen.getByRole('button', { name: /Confirmar y Firmar/i });
    fireEvent.click(btnConfirmar);

    await waitFor(() => {
      expect(firmaService.firmarDocumento).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith('Documento firmado exitosamente');
    });

    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('limpia contraseña y TOTP tras fallo y maneja código BLOQUEADO (429)', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('Operación bloqueada');
    err.status = 429;
    err.message = 'BLOQUEADO';
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'WrongPass' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '999999' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Operación bloqueada temporalmente por exceso de intentos.');
    });

    // Validar que inputPassword quedó reseteado a vacío
    expect(inputPassword.value).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('maneja error TICKET_EXPIRADO (401)', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('TICKET_EXPIRADO');
    err.status = 401;
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '111111' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Ticket de firma expirado. Solicita un nuevo ticket.');
    });
    expect(inputPassword.value).toBe('');
  });

  it('maneja error DOCUMENTO_MODIFICADO / VERSION_CAMBIADA (409)', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('DOCUMENTO_MODIFICADO');
    err.status = 409;
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '111111' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('El documento ha cambiado o fue modificado.');
    });
    expect(inputPassword.value).toBe('');
  });

  it('maneja error MFA_NO_CONFIGURADO', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('MFA_NO_CONFIGURADO: Usuario no tiene factor TOTP activo');
    err.status = 400;
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '111111' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('MFA no configurado. Debes configurar tu segundo factor.');
    });
    expect(inputPassword.value).toBe('');
  });

  it('maneja conflicto general (409)', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('Conflicto con estado actual');
    err.status = 409;
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '111111' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Conflicto al procesar la firma del documento.');
    });
    expect(inputPassword.value).toBe('');
  });

  it('maneja error SIN_PERMISO (403)', async () => {
    firmaService.obtenerDocumentoDetalle.mockResolvedValue(docMock);
    firmaService.obtenerConsentimiento.mockResolvedValue({ version: '1.0', texto: 'Acepto' });
    firmaService.emitirTicketFirma.mockResolvedValue({ ticket: 'ticket_temp' });
    const err = new Error('SIN_PERMISO');
    err.status = 403;
    firmaService.firmarDocumento.mockRejectedValue(err);

    render(<FirmarDocumento idDocumento={101} usuario={usuarioMock} />);
    await waitFor(() => expect(screen.getByText(/Tu Turno de Firmar/i)).toBeTruthy());

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Firmar Documento/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Tu contraseña actual/i)).toBeTruthy());

    const inputPassword = screen.getByPlaceholderText(/Tu contraseña actual/i);
    fireEvent.change(inputPassword, { target: { value: 'Secret123!' } });
    const totpContainer = inputPassword.closest('form').querySelector('div[class*="justify-center"]');
    fireEvent.paste(totpContainer, { clipboardData: { getData: () => '111111' } });

    fireEvent.click(screen.getByRole('button', { name: /Confirmar y Firmar/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('No tienes permiso para firmar este documento.');
    });
    expect(inputPassword.value).toBe('');
  });
});
