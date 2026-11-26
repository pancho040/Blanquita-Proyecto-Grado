import React from "react";
import { ShieldAlert, Building2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AvisoAccesoCorporativo({ modulo = "este módulo", usuario = null }) {
  const sucursalDesc = usuario?.IdSucursal ? `Sede #${usuario.IdSucursal}` : "Sede Local Asignada";

  return (
    <div className="flex flex-col items-center justify-center p-8 my-8 max-w-2xl mx-auto bg-amber-50/50 dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/60 rounded-xl shadow-sm text-center">
      <div className="w-14 h-14 bg-amber-100 dark:bg-amber-950/60 rounded-full flex items-center justify-center mb-4 text-amber-700 dark:text-amber-400">
        <ShieldAlert className="w-8 h-8" />
      </div>
      <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 mb-2">
        Módulo Restringido a Gestión Corporativa Central
      </h2>
      <p className="text-slate-600 dark:text-slate-300 text-sm mb-4 leading-relaxed">
        El acceso a <strong className="text-slate-800 dark:text-slate-100">{modulo}</strong> consolida operaciones a nivel nacional
        (Tesorería, Cuentas Bancarias y CxP Centralizadas) y requiere alcance <strong>multisede</strong> autorizado.
      </p>
      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-amber-100/70 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/50 text-xs font-medium mb-6">
        <Building2 className="w-4 h-4" />
        <span>Tu asignación actual: {sucursalDesc} (Mono-sede)</span>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 max-w-md">
        Si tu rol contable requiere operar fondos o proveedores a nivel corporativo, solicita al Administrador
        la asignación de permiso multisede en el módulo de Usuarios y Roles.
      </p>
      <div className="flex gap-3">
        <Button
          variant="outline"
          onClick={() => window.history.back()}
          className="flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver atrás
        </Button>
        <Button
          variant="default"
          onClick={() => (window.location.href = "/contabilidad/inicio")}
        >
          Ir a Inicio Contable
        </Button>
      </div>
    </div>
  );
}
