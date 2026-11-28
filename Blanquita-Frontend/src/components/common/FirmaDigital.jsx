import React, { useRef, useState, useEffect } from "react";
import { Eraser, Check, PenTool, ShieldCheck } from "lucide-react";

export default function FirmaDigital({
  onGuardar,
  bloqueado = false,
  firmaExistenteUrl = null,
  etiqueta = "Firma del Cliente Receptor",
}) {
  const canvasRef = useRef(null);
  const [dibujando, setDibujando] = useState(false);
  const [tieneFirma, setTieneFirma] = useState(false);
  const [guardado, setGuardado] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0F172A";
  }, []);

  const obtenerCoordenadas = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    if (e.touches && e.touches[0]) {
      return {
        x: (e.touches[0].clientX - rect.left) * scaleX,
        y: (e.touches[0].clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const iniciarTrazo = (e) => {
    if (bloqueado) return;
    e.preventDefault();
    const { x, y } = obtenerCoordenadas(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDibujando(true);
    setTieneFirma(true);
    setGuardado(false);
  };

  const dibujarTrazo = (e) => {
    if (!dibujando || bloqueado) return;
    e.preventDefault();
    const { x, y } = obtenerCoordenadas(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finalizarTrazo = (e) => {
    if (bloqueado) return;
    e.preventDefault();
    setDibujando(false);
  };

  const limpiarCanvas = () => {
    if (bloqueado) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setTieneFirma(false);
    setGuardado(false);
    if (onGuardar) onGuardar(null, null);
  };

  const confirmarFirma = () => {
    if (!tieneFirma || bloqueado) return;
    const canvas = canvasRef.current;
    const firmaBase64 = canvas.toDataURL("image/png");
    const metadata = {
      fechaHora: new Date().toISOString(),
      ancho: canvas.width,
      alto: canvas.height,
    };
    setGuardado(true);
    if (onGuardar) {
      onGuardar(firmaBase64, metadata);
    }
  };

  if (firmaExistenteUrl) {
    return (
      <div className="border border-slate-200 dark:border-slate-800 rounded p-4 bg-slate-50 dark:bg-slate-800/60 flex flex-col items-center">
        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          {etiqueta} (Registrada)
        </span>
        <img
          src={firmaExistenteUrl}
          alt="Firma registrada"
          className="max-h-36 max-w-full object-contain bg-white rounded border border-slate-200 dark:border-slate-700 p-2"
        />
      </div>
    );
  }

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded p-4 bg-white dark:bg-slate-900">
      <div className="flex items-center justify-between mb-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
          {etiqueta}
        </label>
        {guardado && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D] dark:text-[#4ADE80] bg-[#F0FDF4] dark:bg-[#052E16] px-2 py-0.5 rounded border border-[#86EFAC] dark:border-[#166534]">
            <Check className="w-3 h-3" /> Firma fijada
          </span>
        )}
      </div>

      {/* Superficie blanca fija para trazo legible con tinta oscura */}
      <div className="relative border border-dashed border-slate-300 dark:border-slate-600 rounded bg-white overflow-hidden touch-none">
        <canvas
          ref={canvasRef}
          width={460}
          height={180}
          className="w-full h-36 cursor-crosshair bg-transparent"
          onMouseDown={iniciarTrazo}
          onMouseMove={dibujarTrazo}
          onMouseUp={finalizarTrazo}
          onMouseLeave={finalizarTrazo}
          onTouchStart={iniciarTrazo}
          onTouchMove={dibujarTrazo}
          onTouchEnd={finalizarTrazo}
        />
        {!tieneFirma && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-500 text-xs font-medium">
            Firme aquí con el dedo o puntero
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 mt-3">
        <button
          type="button"
          onClick={limpiarCanvas}
          disabled={bloqueado || !tieneFirma}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Eraser className="w-3.5 h-3.5" />
          Limpiar
        </button>
        <button
          type="button"
          onClick={confirmarFirma}
          disabled={bloqueado || !tieneFirma || guardado}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1C96C5] hover:bg-[#157A9E] rounded transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Check className="w-3.5 h-3.5" />
          {guardado ? "Confirmada" : "Aceptar Firma"}
        </button>
      </div>
    </div>
  );
}
