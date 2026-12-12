import { useEffect } from "react";
import { notificarError } from "@/utils/validators";

/**
 * Captura errores no controlados del navegador (promesas rechazadas o excepciones JS)
 * y muestra un aviso claro al usuario sin exponer mensajes tecnicos.
 */
export default function GlobalErrorGuard() {
  useEffect(() => {
    let ultimoToast = 0;

    const avisarConLimite = (err) => {
      const ahora = Date.now();
      if (ahora - ultimoToast < 3500) return;
      ultimoToast = ahora;
      notificarError(err, "completar");
    };

    const esErrorIgnorable = (err) => {
      if (!err) return true;
      if (err?.name === "AbortError") return true;
      const msg = String(err?.message || err || "");
      return /hydration|react\.dev\/link|resizeobserver|script error/i.test(msg);
    };

    const onUnhandledRejection = (event) => {
      const reason = event?.reason;
      if (esErrorIgnorable(reason)) return;
      console.error("[Error no controlado]", reason);
      avisarConLimite(reason);
    };

    const onError = (event) => {
      const err = event?.error || event?.message;
      if (esErrorIgnorable(err)) return;
      console.error("[Error JS]", err);
      avisarConLimite(err);
    };

    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("error", onError);
    return () => {
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("error", onError);
    };
  }, []);

  return null;
}
