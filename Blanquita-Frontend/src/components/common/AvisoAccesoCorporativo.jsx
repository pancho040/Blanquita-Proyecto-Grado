import React from "react";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AvisoAccesoCorporativo({ modulo = "este módulo" }) {
  return (
    <div className="flex flex-col items-center justify-center p-6 my-8 max-w-md mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-center">
      <div className="w-10 h-10 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded flex items-center justify-center mb-3 text-amber-700 dark:text-amber-400">
        <ShieldAlert className="w-5 h-5" />
      </div>
      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1.5">
        Acceso restringido
      </h2>
      <p className="text-slate-600 dark:text-slate-400 text-xs mb-5 leading-relaxed">
        El acceso a <strong className="text-slate-800 dark:text-slate-200">{modulo}</strong> requiere alcance multisede autorizado.
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.history.back()}
        className="flex items-center gap-1.5 h-8 text-xs"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Volver
      </Button>
    </div>
  );
}
