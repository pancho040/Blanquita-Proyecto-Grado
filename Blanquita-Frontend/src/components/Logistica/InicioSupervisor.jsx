import React, { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Truck,
  Users,
  Route,
  Tag,
  MapPin,
  RefreshCw,
  Clock,
  Radio,
  CheckCircle2,
  AlertCircle,
  Calendar,
  ChevronRight,
  TrendingUp,
  Package,
  CircleDollarSign,
  Navigation
} from "lucide-react";
import { Button } from "@/components/ui/button";
import StatusBadge from "@/components/common/StatusBadge";
import { SkeletonBlock, SkeletonList } from "@/components/common/LoadingStates";
import { toast } from "sonner";

import {
  ObtenerInicioLogisticaResumen,
} from "@/services/Logistica/RutaService";
import AlertaSolicitudesCargaBanner from "./Reparto/AlertaSolicitudesCargaBanner";

export default function InicioSupervisor({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede,
    cargando: cargandoAlcance,
    listoParaConsultar,
    errorAlcance,
    reintentar
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [fechaActual, setFechaActual] = useState("");

  const [asignaciones, setAsignaciones] = useState([]);
  const [repartidores, setRepartidores] = useState([]);
  const [zonas, setZonas] = useState([]);
  const [rutas, setRutas] = useState([]);
  const [clientesCount, setClientesCount] = useState(0);

  const cargarLogistica = useCallback(async (forzar = false) => {
    if (forzar) {
      setRefrescando(true);
    } else {
      setCargando(true);
    }

    try {
      const hoyStr = new Date().toISOString().split("T")[0];
      const sid = (!sucursal || sucursal === "todas") ? null : sucursal;

      const data = await ObtenerInicioLogisticaResumen(hoyStr, sid, { forceRefresh: forzar });

      setAsignaciones(Array.isArray(data?.asignaciones) ? data.asignaciones : []);
      setRepartidores(Array.isArray(data?.repartidores) ? data.repartidores : []);
      setZonas(Array.isArray(data?.zonas) ? data.zonas : []);
      setRutas(Array.isArray(data?.rutas) ? data.rutas : []);
      setClientesCount(Number(data?.clientes_count) || 0);
    } catch (err) {
      console.error("Error al cargar dashboard logístico:", err);
      toast.error("Error al sincronizar operaciones de logística.");
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, [sucursal]);

  useEffect(() => {
    const f = new Intl.DateTimeFormat("es-BO", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date());
    setFechaActual(f.charAt(0).toUpperCase() + f.slice(1));
  }, []);

  useEffect(() => {
    if (listoParaConsultar) {
      cargarLogistica();
    }

    const handleCustomWs = (e) => {
      cargarLogistica(true);
    };
    window.addEventListener("blanquita:ws-event", handleCustomWs);

    return () => {
      window.removeEventListener("blanquita:ws-event", handleCustomWs);
    };
  }, [sucursal, listoParaConsultar, cargarLogistica]);

  const choferesEnRutaIds = new Set(
    asignaciones
      .filter((a) => {
        const est = String(a?.Estado || "").toUpperCase();
        return est === "EN RUTA" || est === "EN_RUTA";
      })
      .map((a) => a.IdUsuarioRepartidor)
      .filter(Boolean)
  );
  const repartidoresEnRuta = Math.max(
    choferesEnRutaIds.size,
    repartidores.filter((r) => r.Estado === "EN_RUTA" || r.IdEstadoRepartidor === 2).length
  );

  const totalDespachos = asignaciones.length;
  const despachosEntregados = asignaciones.filter(
    (a) => a.Estado === "ENTREGADO" || a.Completado
  ).length;

  const mapaParadasPorRuta = new Map(
    (rutas || []).map((r) => [
      r.IdRutaDistribucion || r.IdRuta,
      Number(r.TotalParadas || r.CantidadParadas || (Array.isArray(r.Paradas) ? r.Paradas.length : 0) || 0),
    ])
  );
  const totalParadasHoy = asignaciones.reduce(
    (acc, a) => acc + (Number(a.TotalParadas || 0) || mapaParadasPorRuta.get(a.IdRutaDistribucion) || 0),
    0
  );
  const paradasCompletadasHoy = asignaciones.reduce(
    (acc, a) => acc + (Number(a.ParadasCompletadas || 0) || 0),
    0
  );

  return (
    <div className="space-y-4">
      {/* 0. BANDEJA DESTACADA DE SOLICITUDES DE CARGA */}
      <AlertaSolicitudesCargaBanner sucursal={sucursal} onAprobado={() => cargarLogistica(true)} />

      {errorAlcance && (
        <div className="p-6 text-center bg-red-50/50 dark:bg-red-950/30 rounded border border-red-200 dark:border-red-800">
          <AlertCircle className="mx-auto h-8 w-8 text-red-600 dark:text-red-400 mb-2" />
          <p className="text-sm font-semibold text-red-800 dark:text-red-200">No se pudo cargar tu sede</p>
          <p className="text-xs text-red-700 dark:text-red-300 mt-1 mb-3">Ocurrió un error al verificar tu alcance territorial de sucursales.</p>
          <Button type="button" onClick={reintentar} size="sm" variant="outline" className="gap-2">
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      )}

      {/* 1. ENCABEZADO INDUSTRIAL OPERATIVO */}
      <PageHeader
        title="Inicio"
        subtitle={fechaActual}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => cargarLogistica(true)}
          disabled={refrescando || cargando}
          className="text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 h-8 font-medium rounded"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 text-slate-600 dark:text-slate-400 ${refrescando ? "animate-spin" : ""}`} />
          {refrescando ? "Sincronizando..." : "Actualizar"}
        </Button>
        <a href="/logistica/asignaciones">
          <Button type="button" size="sm" className="text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white h-8 font-medium rounded">
            <Truck className="h-3.5 w-3.5 mr-1.5" />
            Programar Despacho
          </Button>
        </a>
      </PageHeader>

      {/* 2. MATRIZ DE KPIS LOGÍSTICOS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Flota en Ruta */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Flota en Calle
            </span>
            <div className="p-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Truck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${repartidoresEnRuta} / ${repartidores.length}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>Repartidores activos</span>
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                {repartidores.length - repartidoresEnRuta} en base
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Rutas y Repartidores</span>
            <a href="/logistica/rutas?vista=vivo" className="font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
              Rastreo GPS <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Despachos del Día */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Despachos Programados
            </span>
            <div className="p-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Package className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${totalDespachos}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{despachosEntregados} entregados</span>
              <span className="text-[#157A9E] dark:text-[#38BDF8] font-medium">
                {totalDespachos - despachosEntregados} en tránsito
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Jornada de entregas</span>
            <a href="/logistica/asignaciones" className="font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
              Despachos <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Clientes Georreferenciados */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Puntos de Entrega
            </span>
            <div className="p-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${clientesCount}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{zonas.length} zonas</span>
              <span className="tabular-nums font-mono text-slate-800 dark:text-slate-200 font-medium">
                {rutas.length} rutas
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Directorio de tiendas</span>
            <a href="/logistica/clientes" className="font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
              Clientes <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>

        {/* Cobertura de Entregas en Ruta */}
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
              Paradas en Ruta Hoy
            </span>
            <div className="p-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Navigation className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 dark:text-slate-100 tabular-nums">
              {cargando ? <SkeletonBlock className="h-7 w-24" /> : `${paradasCompletadasHoy} / ${totalParadasHoy}`}
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 mt-1">
              <span>{rutas.length} rutas registradas</span>
              <span className="text-[#157A9E] dark:text-[#38BDF8] font-medium">
                {Math.max(0, totalParadasHoy - paradasCompletadasHoy)} pendientes
              </span>
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">Seguimiento en mapa</span>
            <a href="/logistica/rutas?vista=vivo" className="font-medium text-[#157A9E] dark:text-[#38BDF8] hover:underline flex items-center">
              Rutas <ChevronRight className="h-3 w-3 ml-0.5" />
            </a>
          </div>
        </div>
      </div>

      {/* 3. DOS COLUMNAS: DESPACHOS EN CURSO Y ZONAS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* COLUMNA 1 & 2: TABLA DE ASIGNACIONES DEL DÍA (2 COLS) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <Navigation className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                  Despachos y Cuadrillas en Ruta
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Seguimiento operativo de choferes y paradas de entrega
                </p>
              </div>
              <a href="/logistica/asignaciones">
                <Button type="button" variant="outline" size="sm" className="h-8 text-xs border-slate-300 dark:border-slate-700 rounded font-medium">
                  Administrar
                </Button>
              </a>
            </div>
            <div>
              {asignaciones.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <div className="p-2 rounded bg-slate-100 dark:bg-slate-800 w-fit mx-auto text-slate-600 dark:text-slate-400">
                    <Truck className="h-5 w-5" />
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">No se registran despachos activos para el día de hoy.</div>
                  <a href="/logistica/asignaciones">
                    <Button type="button" variant="link" size="sm" className="text-xs text-[#157A9E] dark:text-[#38BDF8]">
                      Crear nueva asignación de ruta
                    </Button>
                  </a>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Repartidor & Vehículo</th>
                        <th className="px-3 py-2">Ruta / Zona</th>
                        <th className="px-3 py-2 text-right">Paradas</th>
                        <th className="px-3 py-2 text-right">Cobrado</th>
                        <th className="px-3 py-2 text-center">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {asignaciones.map((asig, idx) => (
                        <tr key={asig.IdAsignacionRuta || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150">
                          <td className="px-3 py-2 text-xs">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {asig.Repartidor || asig.NombreRepartidor || "Repartidor"}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                              Placa: {asig.Placa || asig.Vehiculo || "---"}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs">
                            <div className="text-slate-800 dark:text-slate-200">
                              {asig.NombreRuta || "Ruta de reparto"}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400">
                              {asig.NombreZona || "Zona Sucre"}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {asig.TotalParadas ? `${asig.ParadasCompletadas || 0} / ${asig.TotalParadas}` : "En tránsito"}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            Bs. {parseFloat(asig.TotalCobrado || 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <StatusBadge
                              estado={asig.Estado || (asig.Completado ? "ENTREGADO" : "EN RUTA")}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* COLUMNA 3: DIRECTORIO DE ZONAS & ATRIBUTOS (1 COL) */}
        <div className="space-y-4 lg:col-span-1">
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <MapPin className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                Zonas de Distribución
              </h3>
              <a href="/logistica/rutas">
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-slate-600 dark:text-slate-400 rounded">
                  Configurar
                </Button>
              </a>
            </div>
            <div>
              {cargando ? (
                <div className="px-4 py-2">
                  <SkeletonList rows={4} />
                </div>
              ) : zonas.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-400">
                  No hay zonas configuradas.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {zonas.slice(0, 5).map((z) => (
                    <div key={z.IdZona || z.NombreZona} className="p-3 px-4 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{z.NombreZona}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">{z.Ciudad || "Sucre"} · {z.TotalRutas || 1} rutas</div>
                      </div>
                      <StatusBadge estado={z.Estado || (z.Activo === false ? "INACTIVA" : "ACTIVA")} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Accesos Rápidos del Supervisor */}
          <div className="space-y-2">
            <a
              href="/logistica/clientes"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Directorio de Clientes</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Alta y georreferenciación GPS</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>

            <a
              href="/logistica/precios"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Lista de Precios</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Tarifas mayoristas y minoristas</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>

            <a
              href="/logistica/reportes"
              className="p-3 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center justify-between group"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">Reportes de Entrega</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">Cobertura y desempeño de rutas</div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 dark:text-slate-500 group-hover:translate-x-0.5 transition-transform" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
