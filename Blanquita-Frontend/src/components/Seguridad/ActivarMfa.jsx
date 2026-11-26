import React, { useState, useEffect, useRef } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import {
  ShieldCheck,
  ShieldAlert,
  Smartphone,
  Copy,
  Check,
  KeyRound,
  Download,
  AlertTriangle,
  Lock,
  RotateCw
} from "lucide-react";
import {
  obtenerMfaEstado,
  iniciarInscripcionMfa,
  confirmarInscripcionMfa,
  desactivarMfa,
  restablecerMfa
} from "@/services/Firma/firmaService";

export default function ActivarMfa({ usuario }) {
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
  const [modoModalMfa, setModoModalMfa] = useState("desactivar"); // "desactivar" | "restablecer"
  const [desactivarPass, setDesactivarPass] = useState("");
  const [desactivarTotp, setDesactivarTotp] = useState("");
  const [desactivando, setDesactivando] = useState(false);

  const canvasQrRef = useRef(null);

  useEffect(() => {
    cargarEstado();
  }, []);

  useEffect(() => {
    if (otpauthUri && canvasQrRef.current) {
      QRCode.toCanvas(canvasQrRef.current, otpauthUri, {
        width: 220,
        margin: 2,
        color: {
          dark: "#0f172a",
          light: "#ffffff"
        }
      }, (err) => {
        if (err) console.error("Error renderizando QR:", err);
      });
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
      const uri = data.totp?.uri || data.uri || `otpauth://totp/ERP%20Blanquita:${encodeURIComponent(usuario?.Correo || "usuario")}?secret=${secret}&issuer=Papelera%20Blanquita`;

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
        const uri = data.totp?.uri || data.uri || `otpauth://totp/ERP%20Blanquita:${encodeURIComponent(usuario?.Correo || "usuario")}?secret=${secret}&issuer=Papelera%20Blanquita`;
        setModalDesactivar(false);
        setDesactivarPass("");
        setDesactivarTotp("");
        setFactorId(id);
        setTotpSecret(secret);
        setOtpauthUri(uri);
        setEnrolando(true);
        setCodigoConfirmacion("");
        toast.info("Factor anterior eliminado. Escanea el nuevo código QR y confirma un código.");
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
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Tarjeta de Estado MFA */}
      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <div className="space-y-1">
            <CardTitle className="text-lg flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-indigo-600" />
              Autenticación de Dos Factores (MFA TOTP)
            </CardTitle>
            <CardDescription>
              Protección obligatoria de identidad para operaciones de firma digital y roles administrativos
            </CardDescription>
          </div>
          <Badge
            variant={estadoMfa.activo ? "default" : "secondary"}
            className={
              estadoMfa.estado === "NO_VERIFICABLE"
                ? "bg-amber-100 dark:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300"
                : estadoMfa.activo
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
            }
          >
            {estadoMfa.estado === "NO_VERIFICABLE"
              ? "No verificable"
              : estadoMfa.activo
                ? "Activo (AAL2)"
                : "Inactivo"}
          </Badge>
        </CardHeader>

        <CardContent className="space-y-4 pt-2">
          {estadoMfa.estado === "NO_VERIFICABLE" ? (
            <div className="flex items-center justify-between gap-3 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg text-sm text-amber-800 dark:text-amber-300">
              <div className="flex items-center gap-3">
                <ShieldAlert className="w-5 h-5 flex-shrink-0 text-amber-600" />
                <span>No se pudo verificar el estado de tu autenticador en este momento. Reintenta en unos segundos.</span>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={cargarEstado}>Reintentar</Button>
            </div>
          ) : estadoMfa.activo ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg text-sm text-emerald-800 dark:text-emerald-300">
                <ShieldCheck className="w-5 h-5 flex-shrink-0 text-emerald-600" />
                <span>
                  Tu cuenta está protegida con una aplicación de autenticación (Google Authenticator, Microsoft Authenticator o 1Password).
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Se te solicitará un código de 6 dígitos cada vez que firmes reportes oficiales o autorices rendiciones.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-3 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg text-sm text-amber-800 dark:text-amber-300">
                <ShieldAlert className="w-5 h-5 flex-shrink-0 text-amber-600" />
                <span>
                  El segundo factor no está configurado. Es obligatorio para Gerentes y Contadores para estampar firmas.
                </span>
              </div>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          {estadoMfa.activo ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setModoModalMfa("restablecer");
                  setModalDesactivar(true);
                }}
              >
                <RotateCw className="w-4 h-4 mr-2" />
                Restablecer autenticador
              </Button>
              <Button
                variant="outline"
                className="text-red-600 border-red-200 hover:bg-red-50 dark:bg-rose-950/70 dark:border-red-900 dark:hover:bg-red-950"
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
              <Button
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
                onClick={handleIniciarEnrolamiento}
              >
                Configurar Autenticador
              </Button>
            )
          )}
        </CardFooter>
      </Card>

      {/* Flujo de Activación Activo */}
      {enrolando && (
        <Card className="border border-indigo-200 dark:border-indigo-900 shadow-md">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2 text-indigo-700 dark:text-indigo-400">
              <KeyRound className="w-5 h-5" />
              Paso a Paso: Vincula tu Autenticador
            </CardTitle>
            <CardDescription>
              Escanea el código QR desde tu aplicación móvil o ingresa la clave secreta manualmente.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-col md:flex-row items-center gap-6 justify-center">
              {/* QR Renderizado Localmente en Canvas */}
              <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 rounded-xl shadow-sm flex flex-col items-center">
                <canvas ref={canvasQrRef} className="rounded" />
                <span className="text-[11px] text-slate-500 mt-2 font-medium">Renderizado en tu navegador (Sin servicios externos)</span>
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
                      className="font-mono text-sm bg-slate-50 dark:bg-slate-900 select-all"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={copiarClaveManual}
                      title="Copiar clave"
                    >
                      {copiado ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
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
                      className="font-mono text-center tracking-widest text-lg font-bold"
                    />
                    <Button
                      onClick={handleConfirmarCodigo}
                      disabled={confirmando || codigoConfirmacion.length !== 6}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white min-w-28"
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
              variant="ghost"
              size="sm"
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
            <DialogTitle className="flex items-center gap-2 text-emerald-600">
              <ShieldCheck className="w-6 h-6" />
              ¡Autenticación de Dos Factores Activada!
            </DialogTitle>
            <DialogDescription className="text-slate-600 dark:text-slate-400">
              Tu factor TOTP ha sido verificado y vinculado criptográficamente a tu cuenta en el ERP.
            </DialogDescription>
          </DialogHeader>

          <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div className="text-xs text-blue-900 dark:text-blue-300 space-y-1">
              <p className="font-semibold">Política de Recuperación y Reseteo:</p>
              <p>
                Supabase Auth TOTP no utiliza códigos estáticos de recuperación. Si pierdes o extravías tu dispositivo autenticador, el restablecimiento de MFA se gestiona formalmente ante Gerencia General (AAL2) mediante el procedimiento administrativo auditado.
              </p>
            </div>
          </div>

          <DialogFooter className="flex justify-end items-center">
            <Button
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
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
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <Lock className="w-5 h-5" />
              {modoModalMfa === "restablecer"
                ? "Restablecer Autenticador MFA"
                : "Desactivar Autenticación de Dos Factores"}
            </DialogTitle>
            <DialogDescription>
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
                className="font-mono text-center tracking-widest text-lg font-bold"
              />
            </div>
          </div>

          <DialogFooter className="flex gap-2 justify-end">
            <Button
              variant="outline"
              onClick={() => setModalDesactivar(false)}
              disabled={desactivando}
            >
              Cancelar
            </Button>
            <Button
              variant={modoModalMfa === "restablecer" ? "default" : "destructive"}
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
