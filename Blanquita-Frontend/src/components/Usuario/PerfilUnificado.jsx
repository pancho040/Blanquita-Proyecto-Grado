import React, { useState } from "react";
import { UserRound, PenTool, ShieldCheck, KeyRound, SunMoon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import Perfil from "@/components/Usuario/Perfil";
import RegistrarFirma from "@/components/Firma/RegistrarFirma";
import ActivarMfa from "@/components/Seguridad/ActivarMfa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { guardarYAplicarTema, obtenerTemaGuardado } from "@/lib/theme";
import { manejarErrorBackend } from "@/utils/validators";

const TABS = [
  { id: "datos", label: "Datos", icono: UserRound },
  { id: "mi-firma", label: "Mi firma", icono: PenTool },
  { id: "seguridad", label: "Seguridad", icono: ShieldCheck },
  { id: "contrasena", label: "Contraseña", icono: KeyRound },
  { id: "preferencias", label: "Preferencias", icono: SunMoon },
];

export default function PerfilUnificado({ usuario, tabInicial = "datos" }) {
  const tabValida = TABS.some((t) => t.id === tabInicial) ? tabInicial : "datos";
  const [tab, setTab] = useState(tabValida);

  // Cambio de contraseña
  const [passActual, setPassActual] = useState("");
  const [passNueva, setPassNueva] = useState("");
  const [passConfirmar, setPassConfirmar] = useState("");
  const [cambiandoPass, setCambiandoPass] = useState(false);

  // Preferencias tema
  const [temaSeleccionado, setTemaSeleccionado] = useState(() => obtenerTemaGuardado() || "system");

  async function handleCambiarContrasena(e) {
    e.preventDefault();
    if (!passActual || !passNueva) {
      toast.error("Completa tu contraseña actual y la nueva.");
      return;
    }
    if (passNueva.length < 8) {
      toast.error("La nueva contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (passNueva !== passConfirmar) {
      toast.error("La confirmación de contraseña no coincide.");
      return;
    }
    try {
      setCambiandoPass(true);
      const res = await fetch("/api/auth/cambiar-contrasena", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contrasena_actual: passActual,
          contrasena_nueva: passNueva,
        }),
      });
      if (!res.ok) await manejarErrorBackend(res);
      toast.success("Contraseña actualizada exitosamente.");
      setPassActual("");
      setPassNueva("");
      setPassConfirmar("");
    } catch (err) {
      toast.error(err.message || "No se pudo cambiar la contraseña");
    } finally {
      setCambiandoPass(false);
    }
  }

  function seleccionarTema(opcion) {
    setTemaSeleccionado(opcion);
    guardarYAplicarTema(opcion);
    toast.success("Preferencia de tema guardada.");
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Mi Perfil</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Gestiona tus datos personales, firma electrónica, autenticador MFA y preferencias.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2" role="tablist">
        {TABS.map((t) => {
          const Icono = t.icono;
          const activo = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activo}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                activo
                  ? "bg-sky-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <Icono className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "datos" && <Perfil usuario={usuario} />}
      {tab === "mi-firma" && <RegistrarFirma usuario={usuario} />}
      {tab === "seguridad" && <ActivarMfa usuario={usuario} />}

      {tab === "contrasena" && (
        <Card className="max-w-lg border border-slate-200 dark:border-slate-800">
          <CardHeader>
            <CardTitle className="text-base">Cambiar contraseña</CardTitle>
            <CardDescription>Ingresa tu contraseña actual para establecer una nueva.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCambiarContrasena} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Contraseña actual</label>
                <Input type="password" value={passActual} onChange={(e) => setPassActual(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nueva contraseña</label>
                <Input type="password" value={passNueva} onChange={(e) => setPassNueva(e.target.value)} required minLength={8} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Confirmar nueva contraseña</label>
                <Input type="password" value={passConfirmar} onChange={(e) => setPassConfirmar(e.target.value)} required minLength={8} />
              </div>
              <Button type="submit" disabled={cambiandoPass} className="bg-sky-600 hover:bg-sky-700 text-white">
                {cambiandoPass && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Actualizar contraseña
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "preferencias" && (
        <Card className="max-w-lg border border-slate-200 dark:border-slate-800">
          <CardHeader>
            <CardTitle className="text-base">Preferencias de apariencia</CardTitle>
            <CardDescription>Elige el tema visual para este navegador.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {[
              { id: "light", label: "Claro" },
              { id: "dark", label: "Oscuro" },
              { id: "system", label: "Sistema" },
            ].map((op) => (
              <Button
                key={op.id}
                type="button"
                variant={temaSeleccionado === op.id ? "default" : "outline"}
                onClick={() => seleccionarTema(op.id)}
              >
                {op.label}
              </Button>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
