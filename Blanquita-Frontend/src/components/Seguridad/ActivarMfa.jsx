import React, { useState, useEffect, useRef } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { PageHeader, StatusBadge } from "@/components/common";
import {
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  Copy,
  Check,
  KeyRound,
  Lock,
  RotateCw,
} from "lucide-react";
import {
  obtenerMfaEstado,
  iniciarInscripcionMfa,
  confirmarInscripcionMfa,
  desactivarMfa,
  restablecerMfa,
} from "@/services/Firma/firmaService";

export default function ActivarMfa({ usuario, embebido = false }) {
  const [estadoMfa, setEstadoMfa] = useState({ activo: false, factores: [] });
  const [cargando, setCargando] = useState(true);

  // Flujo Enrolamiento
  const [enrolando, setEnrolando] = useState(false);
  const [factorId, setFactorId] = useState(null);
  const [totpSecret, setTotpSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [codigoConfirmacion, setCodigoConfirmacion] = useState("");
  const [confirmando, setConfirmando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  // Modal Activación Exitosa
  const [mostrarExitoMfa, setMostrarExitoMfa] = useState(false);

  // Modal Desactivación / Restablecimiento
  const [modalDesactivar, setModalDesactivar] = useState(false);
  const [modoModalMfa, setModoModalMfa] = useState("desactivar");
  const [desactivarPass, setDesactivarPass] = useState("");
  const [desactivarTotp, setDesactivarTotp] = useState("");
  const [desactivando, setDesactivando] = useState(false);

  const canvasQrRef = useRef(null);

  useEffect(() => {
    cargarEstado();
  }, []);

  useEffect(() => {
    if (otpauthUri && canvasQrRef.current) {
      QRCode.toCanvas(
        canvasQrRef.current,
        otpauthUri,
        {
          width: 220,
          margin: 2,
          color: {
            dark: "#0f172a",
            light: "#ffffff",
          },
        },
        (err) => {
          if (err) console.error("Error renderizando QR:", err);
        }
      );
    }
  }, [otpauthUri]);

  async function cargarEstado() {
    try {
      setCargando(true);
      const data = await obtenerMfaEstado();
      setEstadoMfa(data);
    } catch (err) {
      toast.error(err.message || "Error al verificar estado de MFA");
    } finally {
      setCargando(false);
    }
  }

  async function handleIniciarEnrolamiento() {
    try {
      setCargando(true);
      const data = await iniciarInscripcionMfa();
      const id = data.id || data.factor_id;
      const secret = data.totp?.secret || data.secret;
      const uri =
        data.totp?.uri ||
        data.uri ||
        `otpauth://totp/ERP%20Blanquita:${encodeURIComponent(
          usuario?.Correo || "usuario"
        )}?secret=${secret}&issuer=Papelera%20Blanquita`;

      setFactorId(id);
      setTotpSecret(secret);
      setOtpauthUri(uri);
      setEnrolando(true);
      setCodigoConfirmacion("");
    } catch (err) {
      toast.error(err.message || "No se pudo iniciar la configuración de MFA");
    } finally {
      setCargando(false);
    }
  }

  async function handleConfirmarCodigo() {
    if (codigoConfirmacion.length !== 6) {
      toast.error("El código debe contener exactamente 6 dígitos numéricos.");
      return;
    }

    try {
      setConfirmando(true);
      await confirmarInscripcionMfa(factorId, codigoConfirmacion);

      setMostrarExitoMfa(true);
      setEnrolando(false);
      setCodigoConfirmacion("");
      toast.success("MFA TOTP activado exitosamente.");
      await cargarEstado();
    } catch (err) {
      toast.error(err.message || "Código incorrecto o expirado");
    } finally {
      setConfirmando(false);
    }
  }

  async function handleDesactivarMfa() {
    if (!desactivarPass) {
      toast.error("Ingresa tu contraseña actual.");
      return;
    }
    if (desactivarTotp.length !== 6) {
      toast.error("Ingresa el código TOTP actual de 6 dígitos.");
      return;
    }

    try {
      setDesactivando(true);
      if (modoModalMfa === "restablecer") {
        const data = await restablecerMfa(desactivarPass, desactivarTotp);
        const id = data.id || data.factor_id;
        const secret = data.totp?.secret || data.secret;
        const uri =
          data.totp?.uri ||
          data.uri ||
          `otpauth://totp/ERP%20Blanquita:${encodeURIComponent(
            usuario?.Correo || "usuario"
          )}?secret=${secret}&issuer=Papelera%20Blanquita`;
        setModalDesactivar(false);
        setDesactivarPass("");
        setDesactivarTotp("");
        setFactorId(id);
        setTotpSecret(secret);
        setOtpauthUri(uri);
        setEnrolando(true);
        setCodigoConfirmacion("");
        toast.info(
          "Factor anterior eliminado. Escanea el nuevo código QR y confirma un código."
        );
      } else {
        await desactivarMfa(desactivarPass, desactivarTotp);
        toast.success("Autenticación de dos factores desactivada correctamente.");
        setModalDesactivar(false);
        setDesactivarPass("");
        setDesactivarTotp("");
        await cargarEstado();
      }
    } catch (err) {
      toast.error(err.message || "Error al procesar solicitud MFA");
    } finally {
      setDesactivando(false);
    }
  }

  function copiarClaveManual() {
    if (!totpSecret) return;
    navigator.clipboard.writeText(totpSecret);
    setCopiado(true);
    toast.success("Clave secreta copiada al portapapeles");
    setTimeout(() => setCopiado(false), 2000);
  }

  if (cargando && !enrolando) {
    return (
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#1C96C5] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {!embebido && (
        <PageHeader
          titulo="Autenticación de Dos Factores (MFA)"
          icono={Smartphone}
          mostrarFiltro={false}
        />
      )}

      {/* Tarjeta de Estado MFA */}
      <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
          <div className="space-y-1">
            <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Smartphone className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Autenticación de Dos Factores (MFA TOTP)
            </CardTitle>
            <CardDescription className="text-xs text-slate-600 dark:text-slate-400">
              Protección obligatoria de identidad para operaciones de firma digital y roles administrativos
            </CardDescription>
          </div>
          <StatusBadge
            estado={
              estadoMfa.estado === "NO_VERIFICABLE"
                ? "ALERTA"
                : estadoMfa.activo
                ? "ACTIVO"
                : "INACTIVO"
            }
            variant={
              estadoMfa.estado === "NO_VERIFICABLE"
                ? "warning"
                : estadoMfa.activo
                ? "success"
                : "neutral"
            }
            label={
              estadoMfa.estado === "NO_VERIFICABLE"
                ? "No verificable"
                : estadoMfa.activo
                ? "Activo (AAL2)"
                : "Inactivo"
            }
          />
        </CardHeader>

        <CardContent className="space-y-4 pt-2">
          {estadoMfa.estado === "NO_VERIFICABLE" ? (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#FFFBEB] dark:bg-[#451A03]/50 border border-[#FDE68A] dark:border-[#92400E] rounded text-xs text-[#B45309] dark:text-[#FBBF24]">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  No se pudo verificar el estado de tu autenticador en este momento. Reintenta en unos segundos.
                </span>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={cargarEstado} className="h-8 text-xs">
                Reintentar
              </Button>
            </div>
          ) : estadoMfa.activo ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 p-3 bg-[#F0FDF4] dark:bg-[#052E16]/50 border border-[#86EFAC] dark:border-[#166534] rounded text-xs text-[#15803D] dark:text-[#4ADE80]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  Tu cuenta está protegida con una aplicación de autenticación (Google Authenticator, Microsoft Authenticator o 1Password).
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Se te solicitará un código de 6 dígitos cada vez que firmes reportes oficiales o autorices rendiciones.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 p-3 bg-[#FFFBEB] dark:bg-[#451A03]/50 border border-[#FDE68A] dark:border-[#92400E] rounded text-xs text-[#B45309] dark:text-[#FBBF24]">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  El segundo factor no está configurado. Es obligatorio para Gerentes y Contadores para estampar firmas.
                </span>
              </div>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-wrap justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          {estadoMfa.activo ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => {
                  setModoModalMfa("restablecer");
                  setModalDesactivar(true);
                }}
              >
                <RotateCw className="w-3.5 h-3.5 mr-1.5" />
                Restablecer autenticador
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]/70"
                onClick={() => {
                  setModoModalMfa("desactivar");
                  setModalDesactivar(true);
                }}
              >
                Desactivar MFA
              </Button>
            </>
          ) : estadoMfa.estado === "NO_VERIFICABLE" ? null : (
            !enrolando && (
              <Button type="button" size="sm" variant="brand" className="h-8 text-xs font-semibold" onClick={handleIniciarEnrolamiento}>
                Configurar Autenticador
              </Button>
            )
          )}
        </CardFooter>
      </Card>

      {/* Flujo de Activación Activo */}
      {enrolando && (
        <Card className="border border-[#BAE6FD] dark:border-[#075985] rounded bg-white dark:bg-slate-900">
          <CardHeader>
            <CardTitle className="text-sm sm:text-base font-bold flex items-center gap-2 text-[#157A9E] dark:text-[#38BDF8]">
              <KeyRound className="w-4 h-4" />
              Paso a Paso: Vincula tu Autenticador
            </CardTitle>
            <CardDescription className="text-xs text-slate-600 dark:text-slate-400">
              Escanea el código QR desde tu aplicación móvil o ingresa la clave secreta manualmente.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-col md:flex-row items-center gap-6 justify-center">
              {/* QR Renderizado Localmente en Canvas (superficie blanca para escaneo fiable) */}
              <div className="p-3 bg-white border border-slate-200 dark:border-slate-700 rounded flex flex-col items-center">
                <canvas ref={canvasQrRef} className="rounded" />
                <span className="text-[11px] text-slate-600 mt-2 font-medium">
                  Renderizado en tu navegador (Sin servicios externos)
                </span>
              </div>

              {/* Clave Manual */}
              <div className="space-y-3 flex-1 w-full max-w-sm">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    O escribe esta clave secreta:
                  </span>
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={totpSecret}
                      className="h-8 font-mono text-xs bg-slate-50 dark:bg-slate-800 select-all"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={copiarClaveManual}
                      title="Copiar clave"
                      className="h-8 w-8 shrink-0"
                    >
                      {copiado ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                    Ingresa el código de 6 dígitos que muestra tu app:
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      maxLength={6}
                      placeholder="000000"
                      value={codigoConfirmacion}
                      onChange={(e) => setCodigoConfirmacion(e.target.value.replace(/\D/g, ""))}
                      className="h-8 font-mono text-center tracking-widest text-sm font-bold"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="brand"
                      onClick={handleConfirmarCodigo}
                      disabled={confirmando || codigoConfirmacion.length !== 6}
                      className="h-8 text-xs font-semibold min-w-28"
                    >
                      {confirmando ? "Verificando..." : "Activar"}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex justify-start border-t border-slate-100 dark:border-slate-800 pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setEnrolando(false)}
            >
              Cancelar activación
            </Button>
          </CardFooter>
        </Card>
      )}

      {/* Diálogo Informativo de Activación Exitosa y Política de Recuperación */}
      <Dialog open={mostrarExitoMfa} onOpenChange={setMostrarExitoMfa}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#15803D] dark:text-[#4ADE80]">
              <ShieldCheck className="w-5 h-5" />
              ¡Autenticación de Dos Factores Activada!
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 dark:text-slate-400">
              Tu factor TOTP ha sido verificado y vinculado criptográficamente a tu cuenta en el ERP.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 bg-[#F0F9FF] dark:bg-[#082F49] border border-[#BAE6FD] dark:border-[#075985] rounded flex items-start gap-3">
            <ShieldAlert className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0 mt-0.5" />
            <div className="text-xs text-slate-800 dark:text-slate-200 space-y-1">
              <p className="font-semibold text-[#157A9E] dark:text-[#38BDF8]">
                Política de Recuperación y Reseteo:
              </p>
              <p>
                Supabase Auth TOTP no utiliza códigos estáticos de recuperación. Si pierdes o extravías tu dispositivo autenticador, el restablecimiento de MFA se gestiona formalmente ante Gerencia General (AAL2) mediante el procedimiento administrativo auditado.
              </p>
            </div>
          </div>

          <DialogFooter className="flex justify-end items-center">
            <Button
              type="button"
              size="sm"
              variant="brand"
              className="h-8 text-xs font-semibold"
              onClick={() => setMostrarExitoMfa(false)}
            >
              Entendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Desactivar MFA */}
      <Dialog open={modalDesactivar} onOpenChange={setModalDesactivar}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#B91C1C] dark:text-[#F87171]">
              <Lock className="w-4 h-4" />
              {modoModalMfa === "restablecer"
                ? "Restablecer Autenticador MFA"
                : "Desactivar Autenticación de Dos Factores"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {modoModalMfa === "restablecer"
                ? "Ingresa tu contraseña actual y el código de tu autenticador actual para generar un nuevo código QR."
                : "Para confirmar la desactivación, ingresa tu contraseña actual y el código de tu autenticador."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Contraseña Actual
              </label>
              <Input
                type="password"
                placeholder="Ingresa tu contraseña"
                value={desactivarPass}
                onChange={(e) => setDesactivarPass(e.target.value)}
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Código TOTP Actual (6 dígitos)
              </label>
              <Input
                type="text"
                maxLength={6}
                placeholder="000000"
                value={desactivarTotp}
                onChange={(e) => setDesactivarTotp(e.target.value.replace(/\D/g, ""))}
                className="h-8 font-mono text-center tracking-widest text-sm font-bold"
              />
            </div>
          </div>

          <DialogFooter className="flex gap-2 justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => setModalDesactivar(false)}
              disabled={desactivando}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              size="sm"
              variant={modoModalMfa === "restablecer" ? "brand" : "destructive"}
              className="h-8 text-xs font-semibold"
              onClick={handleDesactivarMfa}
              disabled={desactivando || !desactivarPass || desactivarTotp.length !== 6}
            >
              {desactivando
                ? "Procesando..."
                : modoModalMfa === "restablecer"
                ? "Confirmar Restablecimiento"
                : "Confirmar Desactivación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
