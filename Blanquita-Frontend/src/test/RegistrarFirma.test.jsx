import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RegistrarFirma from '@/components/Firma/RegistrarFirma';
import * as firmaService from '@/services/Firma/firmaService';

vi.mock('@/services/Firma/firmaService', () => ({
  obtenerMiFirma: vi.fn(),
  registrarMiFirma: vi.fn(),
  obtenerMfaEstado: vi.fn(),
}));

describe('RegistrarFirma Component', () => {
  const usuarioMock = {
    IdUsuario: 4,
    PrimerNombre: 'Carlos',
    ApellidoPaterno: 'Contador',
    Ci: '4455667',
    IdRol: 4,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renderiza canvas y estado inicial sin firma activa', async () => {
    firmaService.obtenerMiFirma.mockResolvedValue({
      tiene_firma: false,
      estado_certificado: 'vigente',
      certificado_valido_hasta: '2027-01-01T00:00:00Z',
      requiere_mfa: true,
    });

    render(<RegistrarFirma usuario={usuarioMock} />);

    await waitFor(() => {
      // La UI de usuario final no expone el certificado corporativo interno (A5)
      expect(screen.queryByText(/Certificado Digital Corporativo/i)).toBeNull();
      expect(screen.getByText(/Registrar Nueva Firma/i)).toBeTruthy();
    });

    // El botón guardar debe estar deshabilitado inicialmente si no hay trazo
    const btnGuardar = screen.getByRole('button', { name: /Registrar Firma/i });
    expect(btnGuardar.disabled).toBe(true);
  });

  it('valida rechazo de archivo con tamaño superior a 2MB', async () => {
    firmaService.obtenerMiFirma.mockResolvedValue({
      tiene_firma: false,
      estado_certificado: 'vigente',
      requiere_mfa: false,
    });

    render(<RegistrarFirma usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Registrar Nueva Firma/i)).toBeTruthy();
    });

    const fileInput = document.querySelector('input[type="file"]');
    expect(fileInput).not.toBeNull();

    // Archivo de 3MB
    const bigFile = new File(['a'.repeat(3 * 1024 * 1024)], 'firma_enorme.png', {
      type: 'image/png',
    });

    fireEvent.change(fileInput, { target: { files: [bigFile] } });

    // No debe habilitar el botón guardar por archivo inválido
    const btnGuardar = screen.getByRole('button', { name: /Registrar Firma/i });
    expect(btnGuardar.disabled).toBe(true);
  });

  it('limpia el estado al hacer clic en Limpiar', async () => {
    firmaService.obtenerMiFirma.mockResolvedValue({
      tiene_firma: false,
      estado_certificado: 'vigente',
      requiere_mfa: false,
    });

    render(<RegistrarFirma usuario={usuarioMock} />);

    await waitFor(() => {
      expect(screen.getByText(/Registrar Nueva Firma/i)).toBeTruthy();
    });

    const fileInput = document.querySelector('input[type="file"]');
    const validFile = new File(['mock_image_bytes'], 'firma.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    // Ahora el botón limpiar está habilitado
    const btnLimpiar = screen.getByRole('button', { name: /Limpiar/i });
    expect(btnLimpiar.disabled).toBe(false);

    fireEvent.click(btnLimpiar);
    expect(btnLimpiar.disabled).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('muestra aviso de Seguridad MFA y NO abre modal step-up si MFA no está activo', async () => {
    firmaService.obtenerMiFirma.mockResolvedValue({
      tiene_firma: false,
      estado_certificado: 'vigente',
      requiere_mfa: true,
    });
    firmaService.obtenerMfaEstado.mockResolvedValue({
      activo: false,
      factores: [],
      total_factores: 0,
    });

    render(<RegistrarFirma usuario={usuarioMock} />);
    await waitFor(() => {
      expect(screen.getByText(/Registrar Nueva Firma/i)).toBeTruthy();
    });

    const fileInput = document.querySelector('input[type="file"]');
    const validFile = new File(['\x89PNG\r\n\x1a\nmock'], 'firma.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    const btnGuardar = screen.getByRole('button', { name: /Registrar Firma/i });
    fireEvent.click(btnGuardar);

    await waitFor(() => {
      expect(firmaService.obtenerMfaEstado).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Primero configura tu autenticador en Seguridad MFA/i)).toBeTruthy();
      expect(screen.queryByText(/Re-autenticación Requerida/i)).toBeNull();
    });
    const linkMfa = screen.getByRole('link', { name: /Ir a Seguridad MFA/i });
    expect(linkMfa.getAttribute('href')).toBe('/contador/seguridad/mfa');
  });

  it('abre modal step-up si MFA está activo', async () => {
    firmaService.obtenerMiFirma.mockResolvedValue({
      tiene_firma: false,
      estado_certificado: 'vigente',
      requiere_mfa: true,
    });
    firmaService.obtenerMfaEstado.mockResolvedValue({
      activo: true,
      factores: [{ id: 'f1', status: 'verified' }],
      total_factores: 1,
    });

    render(<RegistrarFirma usuario={usuarioMock} />);
    await waitFor(() => {
      expect(screen.getByText(/Registrar Nueva Firma/i)).toBeTruthy();
    });

    const fileInput = document.querySelector('input[type="file"]');
    const validFile = new File(['\x89PNG\r\n\x1a\nmock'], 'firma.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    const btnGuardar = screen.getByRole('button', { name: /Registrar Firma/i });
    fireEvent.click(btnGuardar);

    await waitFor(() => {
      expect(firmaService.obtenerMfaEstado).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Re-autenticación Requerida/i)).toBeTruthy();
    });
  });
});
