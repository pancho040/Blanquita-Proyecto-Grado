import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";

const CLASES_ACCION =
  "h-9 gap-2 bg-[#1C96C5] hover:bg-[#157A9E] text-white font-semibold rounded border border-transparent";

export default function Header({
  titulo,
  subtitulo,
  volver = false,
  accion = null,
  contador = null,
  children = null,
}) {
  const IconoAccion = accion?.icono;

  const manejarVolver = () => {
    if (window.history.length > 1) window.history.back();
    else if (typeof volver === "string") window.location.href = volver;
  };

  const textoContador =
    typeof contador === "string"
      ? contador
      : contador
        ? `${contador.valor} ${contador.valor === 1 ? contador.singular : contador.plural}`
        : null;

  let botonAccion = null;
  if (accion) {
    const contenido = (
      <>
        {IconoAccion && <IconoAccion size={16} strokeWidth={2} />}
        {accion.texto}
      </>
    );
    botonAccion = accion.href ? (
      <a
        href={accion.href}
        className={`inline-flex shrink-0 items-center justify-center text-xs whitespace-nowrap transition-colors duration-150 select-none px-3.5 ${CLASES_ACCION}`}
      >
        {contenido}
      </a>
    ) : (
      <Button onClick={accion.onClick} variant="brand" className={CLASES_ACCION}>
        {contenido}
      </Button>
    );
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 border-t-2 border-t-[#1C96C5] px-5 py-3.5 text-slate-900 dark:text-slate-100 sm:px-7">
      <div className="flex items-center gap-3">
        {volver && (
          <Button
            variant="outline"
            onClick={manejarVolver}
            aria-label="Volver"
            className="h-9 w-9 shrink-0 rounded p-0"
          >
            <ArrowLeft size={18} strokeWidth={2} />
          </Button>
        )}

        <div className="flex flex-col gap-0.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#157A9E] dark:text-[#38BDF8]">
            {titulo}
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-slate-100">{subtitulo}</div>
        </div>
      </div>

      {(children || botonAccion || textoContador) && (
        <div className="flex flex-col items-center gap-2.5 sm:flex-row sm:justify-end">
          {children}

          {textoContador && (
            <div className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 font-mono tabular-nums">
              {textoContador}
            </div>
          )}

          {botonAccion}
        </div>
      )}
    </header>
  );
}
