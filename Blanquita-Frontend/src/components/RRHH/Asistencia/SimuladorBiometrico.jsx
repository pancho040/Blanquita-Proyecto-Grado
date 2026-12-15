import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Fingerprint,
  Download,
  Trash2,
  Clock,
  CheckCircle2,
  Volume2,
  VolumeX,
  Sparkles,
  ExternalLink,
  Code2,
} from "lucide-react";

const STORAGE_MARCAS_KEY = "blanquita_simulador_biometrico_marcas_v1";

const EMPLEADOS_RESPALDO = [
  { ci: "8001010", nombre: "Mateo Morales Ramos", area: "Rebobinado" },
  { ci: "8003010", nombre: "Roberto Flores Terán", area: "Servilletas" },
  { ci: "8003050", nombre: "Gabriela Salinas Rios", area: "Empaque" },
  { ci: "5660389", nombre: "Lesli Carrasco Daza", area: "Administración" },
  { ci: "8002010", nombre: "Carmen Vaca Guzmán", area: "Ventas" },
  { ci: "10369746", nombre: "Osvaldo Tellez Ugarte", area: "Gerencia" },
  { ci: "10000000", nombre: "Administrador Blanquita S.R.L.", area: "Administración" },
];

function obtenerFechaHoraBolivia(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/La_Paz",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value || "00";
    const fecha = `${get("year")}-${get("month")}-${get("day")}`;
    const hora = `${get("hour")}:${get("minute")}:${get("second")}`;
    return { fecha, hora, horaNum: Number(get("hour")) };
  } catch {
    const iso = date.toISOString();
    return { fecha: iso.slice(0, 10), hora: iso.slice(11, 19), horaNum: date.getHours() };
  }
}

function reproducirBip() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [
      [1046.5, 0, 0.1],
      [1567.98, 0.11, 0.15],
    ].forEach(([freq, offset, dur]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.08, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur);
    });
  } catch {}
}

export default function SimuladorBiometrico() {
  const [ahora, setAhora] = useState(() => obtenerFechaHoraBolivia());
  const [empleados, setEmpleados] = useState(EMPLEADOS_RESPALDO);
  const [ciSeleccionado, setCiSeleccionado] = useState(EMPLEADOS_RESPALDO[0].ci);
  const [estadoMarca, setEstadoMarca] = useState(() => (obtenerFechaHoraBolivia().horaNum < 13 ? 0 : 1));
  const [usarHoraManual, setUsarHoraManual] = useState(false);
  const [fechaCustom, setFechaCustom] = useState(() => obtenerFechaHoraBolivia().fecha);
  const [horaCustom, setHoraCustom] = useState("06:05:00");
  const [sonidoActivo, setSonidoActivo] = useState(true);
  const [escaneando, setEscaneando] = useState(false);
  const [ultimaMarca, setUltimaMarca] = useState(null);
  const [marcas, setMarcas] = useState([]);
  const [verCrudo, setVerCrudo] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    const t = setInterval(() => setAhora(obtenerFechaHoraBolivia()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(STORAGE_MARCAS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setMarcas(parsed);
      }
    } catch {}
  }, []);

  const guardarMarcas = useCallback((updater) => {
    setMarcas((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      try {
        localStorage.setItem(STORAGE_MARCAS_KEY, JSON.stringify(next.slice(0, 500)));
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    fetch("/api/rrhh/empleados", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!Array.isArray(data) || data.length === 0) return;
        const norm = data
          .filter((e) => e && (e.Ci || e.ci || e.IdUsuario))
          .map((e) => ({
            ci: String(e.Ci || e.ci || e.IdUsuario).trim(),
            nombre:
              e.NombreCompleto ||
              `${e.PrimerNombre || ""} ${e.ApellidoPaterno || ""}`.trim() ||
              `Empleado #${e.IdUsuario}`,
            area: e.AreaTrabajo || e.NombreRol || "Planta",
          }));
        if (norm.length > 0) {
          setEmpleados(norm);
          setCiSeleccionado((prev) => (norm.some((x) => x.ci === prev) ? prev : norm[0].ci));
        }
      })
      .catch(() => {});
  }, []);

  const empleadoActivo = useMemo(
    () => empleados.find((e) => e.ci === ciSeleccionado) || empleados[0],
    [empleados, ciSeleccionado]
  );

  // Formato nativo NGTeco / ZKTeco MB20 (1_attlog.dat): ID \t FechaHora \t DeviceID \t InOutState \t VerifyMode \t WorkCode
  const contenidoAttlog = useMemo(() => {
    return marcas
      .slice()
      .reverse()
      .map((m) => `${m.ci}\t${m.timestamp}\t1\t${m.inOutState}\t1\t0`)
      .join("\n");
  }, [marcas]);

  const registrarMarca = () => {
    if (!empleadoActivo || escaneando) return;
    setEscaneando(true);

    setTimeout(() => {
      const horaFinal = usarHoraManual
        ? horaCustom.length === 5
          ? `${horaCustom}:00`
          : horaCustom
        : ahora.hora;
      const fechaFinal = usarHoraManual ? fechaCustom : ahora.fecha;

      const nueva = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ci: empleadoActivo.ci,
        nombre: empleadoActivo.nombre,
        timestamp: `${fechaFinal} ${horaFinal}`,
        inOutState: estadoMarca,
        estadoLabel: estadoMarca === 0 ? "Entrada" : "Salida",
      };

      guardarMarcas((prev) => [nueva, ...prev]);
      setUltimaMarca(nueva);
      setEscaneando(false);
      if (sonidoActivo) reproducirBip();

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setUltimaMarca(null), 3500);
    }, 260);
  };

  const simularJornada = () => {
    const fechaBase = usarHoraManual ? fechaCustom : ahora.fecha;
    const muestra = empleados.slice(0, Math.min(5, empleados.length));
    const horarios = [
      { ent: "05:56:14", sal: "15:03:22" },
      { ent: "06:24:41", sal: "15:08:10" },
      { ent: "06:04:09", sal: "17:15:33" },
      { ent: "05:59:50", sal: "15:01:05" },
      { ent: "06:17:02", sal: "16:30:00" },
    ];

    const lote = [];
    muestra.forEach((emp, idx) => {
      const h = horarios[idx % horarios.length];
      lote.push({
        id: `sim-in-${Date.now()}-${idx}`,
        ci: emp.ci,
        nombre: emp.nombre,
        timestamp: `${fechaBase} ${h.ent}`,
        inOutState: 0,
        estadoLabel: "Entrada",
      });
      lote.push({
        id: `sim-out-${Date.now()}-${idx}`,
        ci: emp.ci,
        nombre: emp.nombre,
        timestamp: `${fechaBase} ${h.sal}`,
        inOutState: 1,
        estadoLabel: "Salida",
      });
    });

    lote.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    guardarMarcas((prev) => [...lote, ...prev]);
    if (sonidoActivo) reproducirBip();
  };

  const descargarDat = () => {
    if (marcas.length === 0) return;
    const blob = new Blob([contenidoAttlog], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "1_attlog.dat";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Cabecera minimalista */}
      <header className="border-b border-slate-800/80 px-5 h-14 flex items-center justify-between max-w-5xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <Fingerprint className="h-5 w-5 text-sky-400" />
          <span className="text-sm font-semibold tracking-tight text-white">
            Biométrico Virtual · NGTeco MB20
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSonidoActivo((v) => !v)}
            className="h-8 w-8 rounded border border-slate-800 hover:bg-slate-900 flex items-center justify-center text-slate-300 cursor-pointer"
            title={sonidoActivo ? "Silenciar" : "Activar sonido"}
          >
            {sonidoActivo ? <Volume2 className="h-4 w-4 text-emerald-400" /> : <VolumeX className="h-4 w-4 text-slate-500" />}
          </button>
          <a
            href="/rrhh/asistencia"
            className="h-8 px-3 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 transition-colors"
          >
            <span>Ir a Asistencia</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </header>

      {/* Cuerpo limpio en 2 columnas */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-5 py-8 grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        {/* Izquierda: Reloj Biométrico */}
        <section className="md:col-span-5 rounded-xl bg-slate-900 border border-slate-800 p-6 space-y-5">
          <div className="text-center space-y-1">
            <div className="text-4xl font-mono font-bold text-white tabular-nums tracking-tight">
              {usarHoraManual ? (horaCustom.length === 5 ? `${horaCustom}:00` : horaCustom) : ahora.hora}
            </div>
            <div className="text-xs font-mono text-slate-400 tabular-nums">
              {usarHoraManual ? fechaCustom : ahora.fecha} · Bolivia
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Empleado
              </label>
              <select
                value={ciSeleccionado}
                onChange={(e) => setCiSeleccionado(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-sky-500"
              >
                {empleados.map((e) => (
                  <option key={`${e.ci}-${e.nombre}`} value={e.ci}>
                    {e.nombre} — CI {e.ci}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEstadoMarca(0)}
                className={`h-9 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  estadoMarca === 0
                    ? "bg-emerald-600/20 border-emerald-500 text-emerald-300"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                Entrada
              </button>
              <button
                type="button"
                onClick={() => setEstadoMarca(1)}
                className={`h-9 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  estadoMarca === 1
                    ? "bg-sky-600/20 border-sky-500 text-sky-300"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                Salida
              </button>
            </div>

            <button
              type="button"
              onClick={registrarMarca}
              disabled={escaneando}
              className="w-full h-12 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
            >
              <Fingerprint className={`h-5 w-5 ${escaneando ? "animate-pulse" : ""}`} />
              <span>{escaneando ? "Verificando..." : `Marcar ${estadoMarca === 0 ? "Entrada" : "Salida"}`}</span>
            </button>

            {ultimaMarca && (
              <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {ultimaMarca.nombre} · {ultimaMarca.estadoLabel} ({ultimaMarca.timestamp.slice(11)})
                </span>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800/80 space-y-2">
            <label className="flex items-center justify-between text-xs text-slate-400 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                Hora manual
              </span>
              <input
                type="checkbox"
                checked={usarHoraManual}
                onChange={(e) => setUsarHoraManual(e.target.checked)}
                className="accent-sky-500 cursor-pointer"
              />
            </label>

            {usarHoraManual && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={fechaCustom}
                  onChange={(e) => setFechaCustom(e.target.value)}
                  className="h-8 px-2 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                />
                <input
                  type="time"
                  step="1"
                  value={horaCustom}
                  onChange={(e) => setHoraCustom(e.target.value)}
                  className="h-8 px-2 rounded bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                />
              </div>
            )}
          </div>
        </section>

        {/* Derecha: Memoria y Descarga USB */}
        <section className="md:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-white">
              Registros en memoria <span className="text-slate-400 font-mono">({marcas.length})</span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={simularJornada}
                className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Simular jornada
              </button>

              <button
                type="button"
                onClick={descargarDat}
                disabled={marcas.length === 0}
                className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Descargar 1_attlog.dat
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
            {marcas.length === 0 ? (
              <div className="py-14 px-6 text-center text-xs text-slate-500">
                Marca una entrada/salida o pulsa <span className="text-amber-300">Simular jornada</span> para generar el archivo <span className="font-mono text-slate-300">1_attlog.dat</span>.
              </div>
            ) : verCrudo ? (
              <pre className="p-4 text-xs font-mono text-emerald-300 overflow-x-auto max-h-80 leading-relaxed tabular-nums">
                {contenidoAttlog}
              </pre>
            ) : (
              <div className="max-h-80 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 text-[11px] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-3.5 py-2">CI</th>
                      <th className="px-3.5 py-2">Empleado</th>
                      <th className="px-3.5 py-2">Fecha y Hora</th>
                      <th className="px-3.5 py-2">Tipo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {marcas.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3.5 py-2 font-mono text-sky-400 tabular-nums">{m.ci}</td>
                        <td className="px-3.5 py-2 text-slate-200 truncate max-w-[170px]">{m.nombre}</td>
                        <td className="px-3.5 py-2 font-mono text-slate-300 tabular-nums">{m.timestamp}</td>
                        <td className="px-3.5 py-2">
                          <span className={m.inOutState === 0 ? "text-emerald-400 font-medium" : "text-sky-400 font-medium"}>
                            {m.estadoLabel}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {marcas.length > 0 && (
              <div className="px-3.5 py-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 bg-slate-950/50">
                <button
                  type="button"
                  onClick={() => setVerCrudo((v) => !v)}
                  className="inline-flex items-center gap-1 hover:text-slate-200 cursor-pointer"
                >
                  <Code2 className="h-3.5 w-3.5" />
                  {verCrudo ? "Ver tabla" : "Ver archivo crudo (.dat)"}
                </button>
                <button
                  type="button"
                  onClick={() => guardarMarcas([])}
                  className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Vaciar
                </button>
              </div>
            )}
          </div>

          {/* Estructura del archivo plano 1_attlog.dat */}
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <Code2 className="h-3.5 w-3.5 text-sky-400" />
                Estructura del archivo plano (1_attlog.dat)
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                6 columnas · separador TAB (\t)
              </span>
            </div>

            <div className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-[11px] font-mono text-emerald-300 overflow-x-auto whitespace-nowrap">
              {empleadoActivo?.ci || "8001010"}&#9;{usarHoraManual ? fechaCustom : ahora.fecha} {usarHoraManual ? (horaCustom.length === 5 ? `${horaCustom}:00` : horaCustom) : ahora.hora}&#9;1&#9;{estadoMarca}&#9;1&#9;0
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">1. CI / ID</span>
                <p className="text-slate-400">Código del empleado</p>
              </div>
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">2. Fecha y Hora</span>
                <p className="text-slate-400">YYYY-MM-DD HH:MM:SS</p>
              </div>
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">3. Equipo</span>
                <p className="text-slate-400">1 = Terminal NGTeco</p>
              </div>
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">4. Tipo Marca</span>
                <p className="text-slate-400">0 = Entrada · 1 = Salida</p>
              </div>
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">5. Verificación</span>
                <p className="text-slate-400">1 = Huella · 4 = Tarjeta</p>
              </div>
              <div className="rounded bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5">
                <span className="font-mono text-sky-400">6. WorkCode</span>
                <p className="text-slate-400">0 = Turno normal</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
