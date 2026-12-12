import React, { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import ThemeToggle from '@/components/layout/ThemeToggle';
import { Eye, EyeOff, Loader2 } from 'lucide-react';

export default function Login() {
  const [ci, setCi] = useState('');
  const [clave, setClave] = useState('');
  const [mostrarClave, setMostrarClave] = useState(false);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [cargando, setCargando] = useState(false);

  const fail = (msg) => {
    setError(msg);
    setShake(true);
    setTimeout(() => setShake(false), 400);
  };

  const handleCi = (e) => {
    setCi(e.target.value.replace(/\D/g, ''));
  };

  const handleClave = (e) => {
    setClave(e.target.value.slice(0, 30));
  };

  const handleIngresar = async (e) => {
    if (e) e.preventDefault();
    if (cargando) return;

    if (!ci.trim()) return fail('Ingresa tu número de Carnet de Identidad (CI).');
    if (!clave.trim()) return fail('Ingresa tu contraseña de acceso.');

    setCargando(true);
    setError('');

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Ci: ci.trim(), Clave: clave }),
      });

      const data = await response.json();

      if (!response.ok) {
        const msgLogin = typeof data.detail === "object" && data.detail
          ? (data.detail.mensaje || data.detail.detail || data.detail.msg || data.detail.message || data.detail.codigo)
          : (data.detail || 'Credenciales de acceso no válidas.');
        fail(msgLogin);
        setClave('');
        return;
      }

      if (data.IsAdmin) {
        try {
          window.localStorage.setItem('blanquita_es_admin', 'true');
        } catch {}
      } else {
        try {
          window.localStorage.removeItem('blanquita_es_admin');
        } catch {}
      }
      window.location.href = data.rutaRedirect || '/';
    } catch (err) {
      fail('Error de comunicación con el servidor. Intenta de nuevo.');
      setClave('');
    } finally {
      setCargando(false);
    }
  };

  const handleTecla = (e) => {
    if (e.key === 'Enter') handleIngresar();
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-5 bg-[#F8FAFC] dark:bg-[#020617] text-slate-900 dark:text-slate-100 font-sans selection:bg-[#1C96C5]/20 selection:text-[#157A9E] relative">
      {/* Selector de tema claro / oscuro */}
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle />
      </div>

      {/* Contenedor Central */}
      <div className="w-full max-w-[380px] flex flex-col gap-6 relative z-10">
        {/* Identidad y Logo */}
        <div className="flex flex-col items-center text-center">
          <img
            src="/LogoBlanquita.webp"
            alt="Papelera Blanquita"
            className="h-24 w-auto object-contain mb-3"
            loading="eager"
          />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Papelera Blanquita
          </h1>
        </div>

        {/* Tarjeta de Inicio de Sesión */}
        <div className="bg-white dark:bg-[#0F172A] rounded border border-slate-200 dark:border-slate-800 p-6">
          <form onSubmit={handleIngresar} className="flex flex-col gap-4">
            {/* Alerta de Error */}
            {error && (
              <div className="p-2.5 text-xs font-medium text-[#B91C1C] dark:text-[#F87171] bg-[#FEF2F2] dark:bg-[#450A0A] rounded border border-[#FCA5A5] dark:border-[#991B1B] text-center">
                {error}
              </div>
            )}

            {/* Campo CI */}
            <div className="space-y-1.5">
              <Label
                htmlFor="ci"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Carnet de Identidad
              </Label>
              <Input
                id="ci"
                type="text"
                value={ci}
                onChange={handleCi}
                onKeyDown={handleTecla}
                inputMode="numeric"
                autoComplete="username"
                placeholder="Ej. 10000001"
                disabled={cargando}
                className="h-10 text-sm rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1E293B] focus-visible:ring-1 focus-visible:ring-[#1C96C5] focus-visible:border-[#1C96C5]"
              />
            </div>

            {/* Campo Contraseña */}
            <div className="space-y-1.5">
              <Label
                htmlFor="clave"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Contraseña
              </Label>
              <div className={`relative ${shake ? 'animate-shake' : ''}`}>
                <Input
                  id="clave"
                  type={mostrarClave ? 'text' : 'password'}
                  value={clave}
                  onChange={handleClave}
                  onKeyDown={handleTecla}
                  maxLength={30}
                  autoComplete="current-password"
                  disabled={cargando}
                  placeholder="Ingresa tu contraseña"
                  className="h-10 pr-10 text-sm rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-[#1E293B] focus-visible:ring-1 focus-visible:ring-[#1C96C5] focus-visible:border-[#1C96C5]"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setMostrarClave(!mostrarClave)}
                  aria-label={mostrarClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  {mostrarClave ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Botón Principal Azul Blanquita */}
            <Button
              type="submit"
              variant="brand"
              disabled={cargando}
              className="h-10 mt-2 w-full text-sm font-semibold rounded cursor-pointer"
            >
              {cargando ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Ingresando...</span>
                </>
              ) : (
                <span>Iniciar Sesión</span>
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
