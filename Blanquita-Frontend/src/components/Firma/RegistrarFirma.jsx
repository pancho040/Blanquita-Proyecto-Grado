import React, { useState, useEffect, useRef } from "react";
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
  PenTool,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Lock,
  KeyRound,
  FileCheck
} from "lucide-react";
import {
  obtenerMiFirma,
  registrarMiFirma,
  obtenerMfaEstado
} from "@/services/Firma/firmaService";

export default function RegistrarFirma({ usuario }) {
  const canvasRef = useRef(null);
  const [dibujando, setDibujando] = useState(false);
  const [tieneTrazo, setTieneTrazo] = useState(false);
  const [archivoSubido, setArchivoSubido] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [infoFirma, setInfoFirma] = useState(null);

  // Modal Step-Up AAL2 (si el usuario requiere MFA o actualiza)
  const [modalStepUp, setModalStepUp] = useState(false);
  const [mfaRequeridoAviso, setMfaRequeridoAviso] = useState(false);
  const [contrasena, setContrasena] = useState("");
  const [codigoTotp, setCodigoTotp] = useState("");
  const [stepUpTicket, setStepUpTicket] = useState(null);

  const rutaSeguridadMfa =
    usuario?.IdRol === 4 || (typeof window !== "undefined" && window.location.pathname.startsWith("/contador"))
      ? "/contador/seguridad/mfa"
      : "/seguridad/mfa";

  useEffect(() => {
    cargarEstadoFirma();
    return () => {
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, []);

  async function cargarEstadoFirma() {
    try {
      setCargando(true);
      const data = await obtenerMiFirma();
      setInfoFirma(data);
    } catch (err) {
      toast.error(err.message || "Error al consultar estado de firma");
    } finally {
      setCargando(false);
    }
  }

  // --- Canvas Handlers ---
  function iniciarDibujo(e) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX || (e.touches && e.touches[0].clientX)) - rect.left;
    const y = (e.clientY || (e.touches && e.touches[0].clientY)) - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1e293b"; // Slate 800
    setDibujando(true);
  }

  function dibujar(e) {
    if (!dibujando) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX || (e.touches && e.touches[0].clientX)) - rect.left;
    const y = (e.clientY || (e.touches && e.touches[0].clientY)) - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
    setTieneTrazo(true);
  }

  function finalizarDibujo() {
    setDibujando(false);
  }

  function limpiarCanvas() {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setTieneTrazo(false);
    setArchivoSubido(null);
    setPreviewUrl(null);
  }

  function handleFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg"].includes(file.type)) {
      toast.error("Formato inválido. Solo se admiten archivos PNG o JPEG.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("El archivo excede el tamaño máximo permitido de 2 MB.");
      return;
    }

    setArchivoSubido(file);
    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setTieneTrazo(true);
  }

  async function obtenerBlobFirma() {
    if (archivoSubido) {
      return archivoSubido;
    }
    const canvas = canvasRef.current;
    if (!canvas || !tieneTrazo) return null;

    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        resolve(blob);
      }, "image/png");
    });
  }

  async function handleSolicitarGuardar() {
    const blob = await obtenerBlobFirma();
    if (!blob) {
      toast.error("Por favor dibuja o sube una imagen de firma primero.");
      return;
    }

    // Si ya tiene firma previa o su rol requiere MFA para registrar
    if (infoFirma?.requiere_mfa || infoFirma?.tiene_firma) {
      try {
        const estadoMfa = await obtenerMfaEstado();
        if (!estadoMfa?.activo) {
          setMfaRequeridoAviso(true);
          toast.error("Primero configura tu autenticador en Seguridad MFA.");
          return;
        }
        setMfaRequeridoAviso(false);
      } catch (err) {
        toast.error(err.message || "No se pudo verificar el estado MFA.");
        return;
      }
      setModalStepUp(true);
      return;
    }

    await ejecutarGuardado(blob, null);
  }

  async function ejecutarGuardado(blob, ticket) {
    try {
      setGuardando(true);
      const file = new File([blob], "firma_personal.png", { type: "image/png" });
      const resp = await registrarMiFirma({ file, ticket });
      toast.success(resp.mensaje || "Firma personal registrada exitosamente");
      limpiarCanvas();
      setModalStepUp(false);
      setContrasena("");
      setCodigoTotp("");
      await cargarEstadoFirma();
    } catch (err) {
      toast.error(err.message || "Error al registrar la firma");
    } finally {
      setGuardando(false);
    }
  }

  async function handleConfirmarStepUp() {
    if (!contrasena) {
      toast.error("Ingresa tu contraseña para confirmar.");
      return;
    }
    if (infoFirma?.requiere_mfa && !codigoTotp) {
      toast.error("Ingresa el código TOTP de 6 dígitos.");
      return;
    }

    try {
      setGuardando(true);
      // Solicitar elevación AAL2 al backend
      const res = await fetch("/api/firma/step-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          correo: usuario?.Correo || undefined,
          contrasena,
          codigo_totp: codigoTotp || undefined
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const codigo = typeof err.detail === "object" && err.detail ? err.detail.codigo : null;
        if (codigo === "MFA_REQUERIDO") {
          setModalStepUp(false);
          setMfaRequeridoAviso(true);
        }
        const msgError = typeof err.detail === "object" && err.detail
          ? (err.detail.mensaje || err.detail.detail || err.detail.msg || err.detail.message || err.detail.codigo)
          : (err.detail || "Fallo en la re-autenticación");
        throw new Error(msgError);
      }
      const data = await res.json();
      const ticket = data.ticket;
      setStepUpTicket(ticket);

      const blob = await obtenerBlobFirma();
      if (blob) {
        await ejecutarGuardado(blob, ticket);
      }
    } catch (err) {
      toast.error(err.message || "Error al validar credenciales");
      setGuardando(false);
    }
  }

  if (cargando) {
    return (
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {mfaRequeridoAviso && (
        <Card className="border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800">
          <CardContent className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Primero configura tu autenticador en Seguridad MFA
                </p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  Para registrar o actualizar tu firma manuscrita necesitas tener un factor TOTP activo.
                </p>
              </div>
            </div>
            <a
              href={rutaSeguridadMfa}
              className="inline-flex items-center justify-center rounded-md bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 shrink-0"
            >
              <ShieldCheck className="w-4 h-4 mr-1.5" />
              Ir a Seguridad MFA
            </a>
          </CardContent>
        </Card>
      )}

      {/* Firma Actual Si Existe */}
      {infoFirma?.tiene_firma && (
        <Card className="border border-slate-200 dark:border-slate-800 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2 text-slate-800 dark:text-slate-200">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              Firma Manuscrita Registrada
            </CardTitle>
            <CardDescription>
              Esta estampa visual se insertará en los documentos PDF que firmes electrónicamente
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row items-center gap-6">
            <div className="p-4 bg-slate-50 dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg max-w-sm w-full flex justify-center items-center">
              <img
                src={infoFirma.url_firma}
                alt="Firma actual"
                className="max-h-28 object-contain"
              />
            </div>
            <div className="space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <p>
                <span className="font-semibold text-slate-700 dark:text-slate-300">Hash SHA-256:</span>{" "}
                <code className="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded text-[11px] font-mono break-all">
                  {infoFirma.sha256}
                </code>
              </p>
              <p>
                <span className="font-semibold text-slate-700 dark:text-slate-300">Dimensiones:</span> {infoFirma.ancho} x {infoFirma.alto} px
              </p>
              <p>
                <span className="font-semibold text-slate-700 dark:text-slate-300">Registrada el:</span>{" "}
                {new Date(infoFirma.fecha_creacion).toLocaleString("es-BO")}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Captura / Actualización de Firma */}
      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2 text-slate-800 dark:text-slate-200">
            <PenTool className="w-5 h-5 text-indigo-600" />
            {infoFirma?.tiene_firma ? "Actualizar Firma Manuscrita" : "Registrar Nueva Firma"}
          </CardTitle>
          <CardDescription>
            Puedes trazar tu firma manuscrita en el panel o subir una imagen escaneada en formato PNG o JPEG.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Contenedor Canvas */}
          <div className="relative border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-950 overflow-hidden flex justify-center items-center">
            {previewUrl ? (
              <div className="p-6 flex flex-col items-center">
                <img src={previewUrl} alt="Vista previa de firma" className="max-h-48 object-contain" />
                <span className="text-xs text-slate-500 dark:text-slate-400 mt-2">Imagen subida: {archivoSubido?.name}</span>
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                width={700}
                height={260}
                className="w-full h-56 touch-none cursor-crosshair"
                onMouseDown={iniciarDibujo}
                onMouseMove={dibujar}
                onMouseUp={finalizarDibujo}
                onMouseLeave={finalizarDibujo}
                onTouchStart={iniciarDibujo}
                onTouchMove={dibujar}
                onTouchEnd={finalizarDibujo}
              />
            )}

            {!tieneTrazo && !previewUrl && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-slate-400 dark:text-slate-500 select-none">
                <PenTool className="w-8 h-8 mb-2 opacity-50" />
                <span className="text-sm font-medium">Firma aquí con el ratón o lápiz óptico</span>
                <span className="text-xs opacity-75">Mantén presionado para trazar</span>
              </div>
            )}
          </div>

          {/* Barra de herramientas */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={limpiarCanvas}
                disabled={!tieneTrazo || guardando}
              >
                <RotateCcw className="w-4 h-4 mr-1" />
                Limpiar
              </Button>

              <label className="cursor-pointer">
                <input
                  type="file"
                  accept="image/png, image/jpeg"
                  className="hidden"
                  onChange={handleFileUpload}
                  disabled={guardando}
                />
                <span className="inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <Upload className="w-4 h-4 mr-1" />
                  Subir Imagen
                </span>
              </label>
            </div>

            <Button
              type="button"
              onClick={handleSolicitarGuardar}
              disabled={!tieneTrazo || guardando}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <FileCheck className="w-4 h-4 mr-1" />
              {guardando ? "Procesando..." : infoFirma?.tiene_firma ? "Actualizar Firma" : "Registrar Firma"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Modal Re-autenticación Step-Up AAL2 */}
      <Dialog open={modalStepUp} onOpenChange={setModalStepUp}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-indigo-600" />
              Re-autenticación Requerida (Step-Up AAL2)
            </DialogTitle>
            <DialogDescription>
              Para registrar o modificar tu firma manuscrita, debes confirmar tu identidad con tu contraseña
              {infoFirma?.requiere_mfa ? " y tu código MFA TOTP." : "."}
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
                value={contrasena}
                onChange={(e) => setContrasena(e.target.value)}
              />
            </div>

            {infoFirma?.requiere_mfa && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Código de Autenticación TOTP (6 dígitos)
                </label>
                <Input
                  type="text"
                  maxLength={6}
                  placeholder="000000"
                  value={codigoTotp}
                  onChange={(e) => setCodigoTotp(e.target.value.replace(/\D/g, ""))}
                  className="font-mono text-center tracking-widest text-lg"
                />
              </div>
            )}
          </div>

          <DialogFooter className="flex gap-2 justify-end">
            <Button
              variant="outline"
              onClick={() => setModalStepUp(false)}
              disabled={guardando}
            >
              Cancelar
            </Button>
            <Button
              onClick={handleConfirmarStepUp}
              disabled={guardando || !contrasena}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {guardando ? "Validando..." : "Confirmar y Guardar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
