import React, { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { StatusBadge, EstadoVacio } from "@/components/common";
import {
  FileText,
  ShieldCheck,
  CheckCircle2,
  Clock,
  XCircle,
  Copy,
  Check,
  Download,
  Archive,
  Lock,
  PenTool,
  Info,
} from "lucide-react";
import {
  obtenerDocumentoDetalle,
  obtenerConsentimiento,
  emitirTicketFirma,
  firmarDocumento,
  rechazarDocumento,
  obtenerMfaEstado,
} from "@/services/Firma/firmaService";

function formatearFechaBolivia(fechaIso) {
  if (!fechaIso) return "—";
  const d = new Date(fechaIso);
  if (Number.isNaN(d.getTime())) return String(fechaIso);
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(partes.map((p) => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute}`;
}

export default function FirmarDocumento({ idDocumento, usuario }) {
  const [doc, setDoc] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [consentimientoTexto, setConsentimientoTexto] = useState("");
  const [consentimientoVersion, setConsentimientoVersion] = useState("1.0");
  const [aceptoConsentimiento, setAceptoConsentimiento] = useState(false);
  const [copiadoHash, setCopiadoHash] = useState(false);

  // Flujo de Firma y Step-Up
  const [modalFirma, setModalFirma] = useState(false);
  const [ticketData, setTicketData] = useState(null);
  const [tiempoRestante, setTiempoRestante] = useState(0);
  const [contrasena, setContrasena] = useState("");
  const [totpDigits, setTotpDigits] = useState(["", "", "", "", "", ""]);
  const [firmando, setFirmando] = useState(false);

  // Flujo de Rechazo
  const [modalRechazo, setModalRechazo] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [rechazando, setRechazando] = useState(false);

  const totpInputsRef = useRef([]);

  useEffect(() => {
    cargarDetalle();
    cargarTextoConsentimiento();
  }, [idDocumento]);

  useEffect(() => {
    let interval = null;
    if (tiempoRestante > 0) {
      interval = setInterval(() => {
        setTiempoRestante((prev) => {
          if (prev <= 1) {
            clearInterval(interval);
            toast.warning("El ticket de firma ha expirado. Por favor solicita uno nuevo.");
            setModalFirma(false);
            setTicketData(null);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [tiempoRestante]);

  async function cargarDetalle() {
    try {
      setCargando(true);
      const data = await obtenerDocumentoDetalle(idDocumento);
      setDoc(data);
    } catch (err) {
      toast.error(err.message || "Error al cargar documento");
    } finally {
      setCargando(false);
    }
  }

  async function cargarTextoConsentimiento() {
    try {
      const data = await obtenerConsentimiento("USUARIO");
      setConsentimientoTexto(data.texto || "");
      setConsentimientoVersion(data.version || "1.0");
    } catch (e) {
      console.warn("Fallo cargando consentimiento:", e);
    }
  }

  function copiarHash(hash) {
    if (!hash) return;
    navigator.clipboard.writeText(hash);
    setCopiadoHash(true);
    toast.success("Hash SHA-256 copiado al portapapeles");
    setTimeout(() => setCopiadoHash(false), 2000);
  }

  // --- Handlers TOTP 6 Casillas ---
  function handleTotpChange(index, value) {
    const char = value.replace(/\D/g, "").slice(-1);
    const nuevos = [...totpDigits];
    nuevos[index] = char;
    setTotpDigits(nuevos);

    if (char && index < 5) {
      totpInputsRef.current[index + 1]?.focus();
    }
  }

  function handleTotpKeyDown(index, e) {
    if (e.key === "Backspace" && !totpDigits[index] && index > 0) {
      totpInputsRef.current[index - 1]?.focus();
    }
  }

  function handleTotpPaste(e) {
    e.preventDefault();
    const pasteData = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasteData) {
      const nuevos = [...totpDigits];
      for (let i = 0; i < 6; i++) {
        nuevos[i] = pasteData[i] || "";
      }
      setTotpDigits(nuevos);
      const focusIndex = Math.min(pasteData.length, 5);
      totpInputsRef.current[focusIndex]?.focus();
    }
  }

  // --- Abrir Modal de Step-Up ---
  async function handleIniciarFirma() {
    if (!aceptoConsentimiento) {
      toast.error("Debes aceptar el consentimiento de firma para continuar.");
      return;
    }

    const miSlot = doc?.slots?.find((s) => s.puede_firmar_usuario && s.estado !== "FIRMADO");
    if (!miSlot) {
      toast.error("No estás autorizado para firmar este documento o aún no es tu turno.");
      return;
    }

    if (miSlot.requiere_mfa && typeof obtenerMfaEstado === "function") {
      try {
        const est = await obtenerMfaEstado();
        if (est?.estado === "INACTIVO" || est?.activo === false) {
          toast.error("Primero configura tu autenticador en Mi perfil → Seguridad");
          return;
        }
      } catch {
        // Si falla la consulta previa, el step-up validará MFA en servidor
      }
    }

    setTicketData({ clave_slot: miSlot.clave_slot });
    setTiempoRestante(180);
    setContrasena("");
    setTotpDigits(["", "", "", "", "", ""]);
    setModalFirma(true);
  }

  async function handleConfirmarFirma(e) {
    e.preventDefault();
    if (!contrasena) {
      toast.error("Ingresa tu contraseña para confirmar.");
      return;
    }

    const miSlot = doc?.slots?.find((s) => s.puede_firmar_usuario && s.estado !== "FIRMADO");
    const totpCode = totpDigits.join("");
    const requiereTotp = miSlot?.requiere_mfa || [3, 4].includes(usuario?.IdRol);

    if (requiereTotp && totpCode.length !== 6) {
      toast.error("Ingresa el código TOTP completo de 6 dígitos.");
      return;
    }

    try {
      setFirmando(true);
      const stepUpData = await emitirTicketFirma(doc.id, miSlot.clave_slot, {
        sha256_esperado: doc.sha256_actual || doc.sha256_contenido,
        contrasena,
        codigo_totp: totpCode || undefined,
        correo: usuario?.Correo || usuario?.correo,
      });
      const payload = {
        ticket: stepUpData?.ticket || ticketData?.ticket,
        clave_slot: miSlot.clave_slot,
        hash_contenido_visto: doc.sha256_contenido || doc.sha256_actual,
        version_consentimiento: consentimientoVersion,
      };

      const res = await firmarDocumento(doc.id, payload);
      toast.success(res.mensaje || "Documento firmado exitosamente");
      setModalFirma(false);
      setAceptoConsentimiento(false);
      await cargarDetalle();
    } catch (err) {
      const msg = err.message || "";
      if (err.status === 429 || msg.includes("BLOQUEADO") || msg.includes("bloqueado")) {
        toast.error("Operación bloqueada temporalmente por exceso de intentos.");
      } else if (err.status === 401 || msg.includes("TICKET_EXPIRADO") || msg.includes("expirado")) {
        toast.error("Ticket de firma expirado. Solicita un nuevo ticket.");
      } else if (
        msg.includes("DOCUMENTO_MODIFICADO") ||
        msg.includes("VERSION_CAMBIADA") ||
        msg.includes("modificado")
      ) {
        toast.error("El documento ha cambiado o fue modificado.");
      } else if (msg.includes("MFA_NO_CONFIGURADO")) {
        toast.error("MFA no configurado. Debes configurar tu segundo factor.");
      } else if (err.status === 403 || msg.includes("SIN_PERMISO") || msg.includes("permiso")) {
        toast.error("No tienes permiso para firmar este documento.");
      } else if (err.status === 409) {
        toast.error("Conflicto al procesar la firma del documento.");
      } else {
        toast.error(msg || "Error al estampar la firma electrónica");
      }
    } finally {
      setContrasena("");
      setTotpDigits(["", "", "", "", "", ""]);
      setFirmando(false);
    }
  }

  async function handleConfirmarRechazo(e) {
    e.preventDefault();
    if (motivoRechazo.trim().length < 10) {
      toast.error("El motivo de rechazo debe contener al menos 10 caracteres explicativos.");
      return;
    }

    const miSlot = doc?.slots?.find((s) => s.puede_firmar_usuario);
    if (!miSlot) {
      toast.error("No tienes permisos para rechazar este documento.");
      return;
    }

    try {
      setRechazando(true);
      await rechazarDocumento(doc.id, {
        clave_slot: miSlot.clave_slot,
        motivo: motivoRechazo.trim(),
      });
      toast.success("Documento rechazado formalmente.");
      setModalRechazo(false);
      setMotivoRechazo("");
      await cargarDetalle();
    } catch (err) {
      toast.error(err.message || "Error al rechazar el documento");
    } finally {
      setRechazando(false);
    }
  }

  if (cargando) {
    return (
      <div className="flex justify-center items-center py-24">
        <div className="animate-spin rounded-full h-8 w-8 border-2 border-[#1C96C5] border-t-transparent" />
      </div>
    );
  }

  if (!doc) {
    return (
      <EstadoVacio
        titulo="Documento no encontrado"
        descripcion="El documento no existe o no tienes autorización para visualizarlo."
      />
    );
  }

  const miSlot = doc?.slots?.find((s) => s.puede_firmar_usuario && s.estado !== "FIRMADO");
  const puedeRechazar = Boolean(miSlot) && doc.estado !== "FIRMADO" && doc.estado !== "RECHAZADO";
  const esAdminOGerente = usuario?.IsAdmin || [3, 4].includes(usuario?.IdRol);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Columna Izquierda: Visor PDF */}
      <div className="lg:col-span-8 space-y-4">
        <Card className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden flex flex-col h-[750px] bg-white dark:bg-slate-900">
          <CardHeader className="py-3 px-4 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-5 h-5 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
              <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                Visor Oficial de Reporte ({doc.tipo_reporte} v{doc.version_actual || 1})
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={`/api/documentos-firmables/${doc.id}/descargar`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="w-3.5 h-3.5 mr-1" />
                Descargar PDF
              </a>
              {esAdminOGerente && (
                <a
                  href={`/api/documentos-firmables/${doc.id}/evidencia?formato=zip`}
                  className="inline-flex items-center justify-center rounded border border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] px-2.5 py-1 text-xs font-medium text-[#157A9E] dark:text-[#38BDF8] hover:bg-sky-100 dark:hover:bg-sky-900/60 transition-colors"
                >
                  <Archive className="w-3.5 h-3.5 mr-1" />
                  Paquete Evidencia (ZIP)
                </a>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0 flex-1 bg-slate-100 dark:bg-slate-950">
            <iframe
              src={`/api/documentos-firmables/${doc.id}/descargar#toolbar=1&navpanes=0`}
              title="Documento PDF"
              className="w-full h-full border-0"
            />
          </CardContent>
        </Card>
      </div>

      {/* Columna Derecha: Panel de Metadatos y Firma */}
      <div className="lg:col-span-4 space-y-5">
        {/* Metadatos Generales */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base text-slate-900 dark:text-slate-100 font-semibold">
                Expediente Digital
              </CardTitle>
              <StatusBadge
                estado={doc.estado}
                variant={
                  doc.estado === "FIRMADO"
                    ? "success"
                    : doc.estado === "RECHAZADO"
                    ? "danger"
                    : "info"
                }
              />
            </div>
            <CardDescription className="font-mono text-xs text-slate-600 dark:text-slate-400">
              Cód: {doc.codigo_verificacion || `#${doc.id}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-600 dark:text-slate-400">Tipo de Documento:</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {doc.tipo_reporte}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-600 dark:text-slate-400">Fecha de Creación:</span>
              <span className="font-medium font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatearFechaBolivia(doc.fecha_creacion)}
              </span>
            </div>
            <div className="flex justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-600 dark:text-slate-400">Sucursal Territorial:</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {doc.id_sucursal === 1 ? "Planta Sucre" : "Comercial Potosí"}
              </span>
            </div>

            {/* Hash SHA-256 del PDF */}
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Hash SHA-256 (v{doc.version_actual || 1}):
                </span>
                <button
                  type="button"
                  onClick={() => copiarHash(doc.sha256_actual || doc.sha256_contenido)}
                  className="text-[#157A9E] hover:text-[#1C96C5] dark:text-[#38BDF8] flex items-center gap-1 cursor-pointer"
                  title="Copiar Hash"
                >
                  {copiadoHash ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p
                className="font-mono text-[11px] p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded break-all select-all text-slate-700 dark:text-slate-200 cursor-pointer"
                onClick={() => copiarHash(doc.sha256_actual || doc.sha256_contenido)}
                title="Haz clic para copiar"
              >
                {doc.sha256_actual || doc.sha256_contenido || "Calculando..."}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Cadena de Slots y Firmantes */}
        <Card className="border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Secuencia de Firmas Obligatorias
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {doc.slots?.map((slot, idx) => {
              const estadoSlot = slot.estado || (slot.firmado ? "FIRMADO" : "PENDIENTE");
              const firmado = estadoSlot === "FIRMADO";
              const rechazado = estadoSlot === "RECHAZADO";
              const tituloSlot = slot.etiqueta || slot.clave_slot || slot.clave || "Firmante";
              const firmanteNombre = slot.firmado_por || slot.firmante?.NombreFirmante;
              const fechaFirma = slot.firmado_en || slot.firmante?.FirmadoEn;

              return (
                <div
                  key={idx}
                  className={`p-3 rounded border text-xs flex items-start gap-3 ${
                    firmado
                      ? "bg-[#F0FDF4] border-[#86EFAC] dark:bg-[#052E16]/50 dark:border-[#166534]"
                      : rechazado
                      ? "bg-[#FEF2F2] border-[#FCA5A5] dark:bg-[#450A0A]/50 dark:border-[#991B1B]"
                      : "bg-slate-50 border-slate-200 dark:bg-slate-800/70 dark:border-slate-700"
                  }`}
                >
                  <div className="mt-0.5">
                    {firmado ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : rechazado ? (
                      <XCircle className="w-4 h-4 text-red-600 dark:text-rose-400" />
                    ) : (
                      <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {idx + 1}. {tituloSlot}
                      </span>
                      <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400">
                        {estadoSlot}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Rol: {slot.nombre_rol || "Sin rol"}
                    </p>
                    {firmado && firmanteNombre && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Firmado por: {firmanteNombre}
                      </p>
                    )}
                    {fechaFirma && (
                      <p className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        Fecha: {formatearFechaBolivia(fechaFirma)}
                      </p>
                    )}
                    {!firmado && !rechazado && (
                      <p className="text-[10px] text-amber-800 dark:text-amber-300">
                        Debe firmar:{" "}
                        {slot.candidatos_pendientes?.length
                          ? slot.candidatos_pendientes.join(", ")
                          : slot.nombre_rol || "Usuario del rol asignado"}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Panel de Acción de Firma (Si le toca al usuario actual) */}
        {miSlot && (
          <Card className="border border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49]/40 rounded">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold text-[#157A9E] dark:text-[#38BDF8] flex items-center gap-2">
                <PenTool className="w-4 h-4 text-[#1C96C5] dark:text-[#38BDF8]" />
                Tu Turno de Firmar ({miSlot.clave_slot})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Checkbox de Consentimiento Obligatorio */}
              <div className="p-3 bg-white dark:bg-slate-900 rounded border border-[#BAE6FD] dark:border-[#075985] space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aceptoConsentimiento}
                    onChange={(e) => setAceptoConsentimiento(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-[#1C96C5] focus:ring-[#1C96C5] cursor-pointer"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed select-none">
                    {consentimientoTexto ||
                      `He leído y estoy de acuerdo con el contenido íntegro de este documento (Hash: ${doc.sha256_contenido}) y acepto firmarlo electrónicamente con plena validez jurídica.`}
                  </span>
                </label>
                <div className="text-[10px] text-slate-600 dark:text-slate-400 pl-6">
                  Versión del consentimiento: v{consentimientoVersion}
                </div>
              </div>

              {/* Botón de Firma y Rechazo */}
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="brand"
                  onClick={handleIniciarFirma}
                  disabled={!aceptoConsentimiento || firmando}
                  className="w-full font-medium"
                >
                  <PenTool className="w-4 h-4 mr-1.5" />
                  {firmando ? "Preparando..." : "Firmar Documento"}
                </Button>

                {puedeRechazar && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setModalRechazo(true)}
                    className="w-full text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]/70 text-xs h-8"
                  >
                    Rechazar Documento
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {!miSlot && doc.estado !== "FIRMADO" && doc.estado !== "ANULADO" && doc.estado !== "RECHAZADO" && (
          <Card className="border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 rounded">
            <CardContent className="p-4 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2">
              <Info className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
              <span>
                No estás autorizado para firmar este documento o aún hay firmas previas pendientes en la secuencia.
              </span>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Modal Re-autenticación Step-Up AAL2 al Firmar */}
      <Dialog open={modalFirma} onOpenChange={setModalFirma}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmarFirma}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#1C96C5] dark:text-[#38BDF8]" />
                Confirmación de Identidad de Firma
              </DialogTitle>
              <DialogDescription>
                Se estampará tu firma criptográfica PAdES en el slot <b>{miSlot?.clave_slot}</b>.
              </DialogDescription>
            </DialogHeader>

            {/* Cuenta Regresiva de Ticket */}
            {tiempoRestante > 0 && (
              <div className="my-2 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded flex items-center justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                  Tiempo restante del ticket:
                </span>
                <span className="font-mono font-bold tabular-nums text-[#157A9E] dark:text-[#38BDF8]">
                  {Math.floor(tiempoRestante / 60)}:
                  {(tiempoRestante % 60).toString().padStart(2, "0")}
                </span>
              </div>
            )}

            <div className="space-y-4 py-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Contraseña de Usuario
                </label>
                <Input
                  type="password"
                  required
                  placeholder="Tu contraseña actual"
                  value={contrasena}
                  onChange={(e) => setContrasena(e.target.value)}
                  autoComplete="off"
                />
              </div>

              {/* Input TOTP 6 Casillas con Auto-focus y Pegado Automático */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Código de Autenticación TOTP (6 dígitos)
                </label>
                <div className="flex gap-2 justify-center" onPaste={handleTotpPaste}>
                  {totpDigits.map((digito, idx) => (
                    <input
                      key={idx}
                      ref={(el) => (totpInputsRef.current[idx] = el)}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={1}
                      autoComplete="off"
                      value={digito}
                      onChange={(e) => handleTotpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleTotpKeyDown(idx, e)}
                      className="w-11 h-12 text-center text-xl font-bold font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] outline-none"
                    />
                  ))}
                </div>
              </div>
            </div>

            <DialogFooter className="flex gap-2 justify-end pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalFirma(false)}
                disabled={firmando}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="brand" disabled={firmando || !contrasena}>
                {firmando ? "Estampando Criptográficamente..." : "Confirmar y Firmar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Rechazo Formal */}
      <Dialog open={modalRechazo} onOpenChange={setModalRechazo}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmarRechazo}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[#B91C1C] dark:text-[#F87171]">
                <XCircle className="w-5 h-5" />
                Rechazar Documento Oficial
              </DialogTitle>
              <DialogDescription>
                Esta acción detendrá el flujo de firmas e invalidará el expediente con fines de auditoría.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2 py-3">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Motivo del Rechazo (Mínimo 10 caracteres)
              </label>
              <Textarea
                required
                rows={4}
                placeholder="Explica la discrepancia numérica o causa formal del rechazo..."
                value={motivoRechazo}
                onChange={(e) => setMotivoRechazo(e.target.value)}
              />
              <span className="text-[10px] text-slate-600 dark:text-slate-400 block text-right font-mono tabular-nums">
                {motivoRechazo.trim().length} / 10 caracteres mínimos
              </span>
            </div>

            <DialogFooter className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalRechazo(false)}
                disabled={rechazando}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={rechazando || motivoRechazo.trim().length < 10}
              >
                {rechazando ? "Procesando..." : "Confirmar Rechazo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
