import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListarSolicitudesCarga } from "@/services/Logistica/RutaService";
import BandejaSolicitudCargaModal from "./BandejaSolicitudCargaModal";
import { useLogisticaEventos } from "@/services/Logistica/LogisticaSSEClient";

export default function AlertaSolicitudesCargaBanner({ sucursal = null, onAprobado = null }) {
  const [solicitudesPendientes, setSolicitudesPendientes] = useState([]);
  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);
  const [modalAbierto, setModalAbierto] = useState(false);

  const debounceTimerRef = useRef(null);
  const abortControllerRef = useRef(null);

  const consultarPendientes = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const ac = new AbortController();
    abortControllerRef.current = ac;

    try {
      const data = await ListarSolicitudesCarga(null, "PENDIENTE", { signal: ac.signal }).catch(() => []);
      if (!ac.signal.aborted) {
        const lista = Array.isArray(data) ? data : data?.items || [];
        setSolicitudesPendientes(lista);
      }
    } catch {
      if (!ac.signal.aborted) {
        setSolicitudesPendientes([]);
      }
    }
  }, []);

  const consultarPendientesDebounced = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      consultarPendientes();
    }, 250);
  }, [consultarPendientes]);

  useLogisticaEventos({
    tipos: [
      "solicitud_carga_recibida",
      "solicitud_carga_creada",
      "carga_camion_aprobada",
      "carga_camion_observada",
      "carga_camion_rechazada",
      "CARGA_APROBADA",
      "SOLICITUD_CARGA",
    ],
    onEvento: consultarPendientesDebounced,
  });

  useEffect(() => {
    consultarPendientes();

    const handleSseEvent = (e) => {
      const { tipo } = e.detail || {};
      if (tipo && (tipo.includes("carga") || tipo.includes("ruta") || tipo.includes("CARGA"))) {
        consultarPendientesDebounced();
      }
    };

    const handleCargaActualizada = (e) => {
      const { idAsignacion } = e.detail || {};
      if (idAsignacion) {
        setSolicitudesPendientes((prev) =>
          prev.filter(
            (s) =>
              Number(s.id_asignacion || s.id_asignacion_ruta || s.IdAsignacionRuta) !== Number(idAsignacion)
          )
        );
      }
      consultarPendientesDebounced();
    };

    window.addEventListener("blanquita:sse-event", handleSseEvent);
    window.addEventListener("blanquita:carga-actualizada", handleCargaActualizada);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      window.removeEventListener("blanquita:sse-event", handleSseEvent);
      window.removeEventListener("blanquita:carga-actualizada", handleCargaActualizada);
    };
  }, [consultarPendientes, consultarPendientesDebounced]);

  // Ordenar con prioridad según la sucursal activa en la página
  const solicitudesOrdenadas = useMemo(() => {
    if (!solicitudesPendientes || solicitudesPendientes.length === 0) return [];

    const idSucursalActiva =
      sucursal === "2" || sucursal === 2 ? 2 : (sucursal === "1" || sucursal === 1 ? 1 : null);

    return [...solicitudesPendientes].sort((a, b) => {
      const sucursalA = Number(a.id_sucursal || a.IdSucursal || (String(a.nombre_ruta || "").toLowerCase().includes("potos") ? 2 : 1));
      const sucursalB = Number(b.id_sucursal || b.IdSucursal || (String(b.nombre_ruta || "").toLowerCase().includes("potos") ? 2 : 1));

      if (idSucursalActiva) {
        if (sucursalA === idSucursalActiva && sucursalB !== idSucursalActiva) return -1;
        if (sucursalB === idSucursalActiva && sucursalA !== idSucursalActiva) return 1;
      }
      return 0;
    });
  }, [solicitudesPendientes, sucursal]);

  if (!solicitudesOrdenadas || solicitudesOrdenadas.length === 0) {
    return null;
  }

  const solicitudPrincipal = solicitudesOrdenadas[0];
  const nombreChofer = solicitudPrincipal.nombre_chofer || solicitudPrincipal.chofer_nombre || "Un chofer";
  const nombreRuta = solicitudPrincipal.nombre_ruta || solicitudPrincipal.ruta_nombre || `Ruta #${solicitudPrincipal.id_asignacion_ruta || "Asignada"}`;
  const totalPendientes = solicitudesOrdenadas.length;

  const sucursalPrincipal = Number(
    solicitudPrincipal.id_sucursal ||
    solicitudPrincipal.IdSucursal ||
    (String(solicitudPrincipal.nombre_ruta || "").toLowerCase().includes("potos")
      ? 2
      : String(solicitudPrincipal.nombre_ruta || "").toLowerCase().includes("tarij")
      ? 3
      : 1)
  );
  const sedeTexto = { 1: "Sucre", 2: "Potosí", 3: "Tarija" }[sucursalPrincipal] || "Sucre";

  const handleAbrirRevision = (sol) => {
    setSolicitudSeleccionada(sol);
    setModalAbierto(true);
  };

  const handleAprobadoExitoso = (idAsig) => {
    setSolicitudesPendientes((prev) =>
      prev.filter(
        (s) =>
          Number(s.id_asignacion || s.id_asignacion_ruta || s.IdAsignacionRuta) !== Number(idAsig)
      )
    );
    consultarPendientesDebounced();
    if (onAprobado) {
      onAprobado(idAsig);
    }
  };

  return (
    <>
      <div
        role="status"
        className="bg-amber-50 dark:bg-amber-950/60 border border-amber-400 dark:border-amber-500/70 rounded px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors duration-150"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="h-2.5 w-2.5 rounded-full bg-amber-500 dark:bg-amber-400 shrink-0"
            aria-hidden="true"
          />
          <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="font-semibold text-amber-950 dark:text-amber-100">
              Solicitud de carga pendiente
            </span>
            <span className="text-amber-500 dark:text-amber-400" aria-hidden="true">·</span>
            <span className="font-medium text-amber-800 dark:text-amber-200">
              {sedeTexto}
            </span>
            <span className="text-amber-500 dark:text-amber-400" aria-hidden="true">·</span>
            <span className="text-amber-900 dark:text-amber-100/90 truncate">
              <strong className="font-semibold text-amber-950 dark:text-white">{nombreChofer}</strong>
              {" — "}
              {nombreRuta}
            </span>
            {totalPendientes > 1 && (
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                (+{totalPendientes - 1} más)
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center shrink-0">
          <Button
            type="button"
            size="sm"
            onClick={() => handleAbrirRevision(solicitudPrincipal)}
            className="h-8 px-3 text-xs font-semibold bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 border-0 rounded gap-1.5 cursor-pointer"
          >
            <span>Revisar carga</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
          </Button>
        </div>
      </div>

      <BandejaSolicitudCargaModal
        abierto={modalAbierto}
        onOpenChange={setModalAbierto}
        solicitud={solicitudSeleccionada}
        alAprobar={handleAprobadoExitoso}
        alResolver={() => consultarPendientesDebounced()}
      />
    </>
  );
}
