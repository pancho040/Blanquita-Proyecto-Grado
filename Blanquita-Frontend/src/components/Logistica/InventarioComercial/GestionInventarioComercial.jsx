import React, { useState, useEffect, useCallback } from "react";
import {
  PageHeader,
  BranchFilter,
  KpiCard,
  PaginacionTabla,
  SelectField,
} from "@/components/common";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Truck,
  Calendar,
  Printer,
  RefreshCw,
  Search
} from "lucide-react";
import { toast } from "sonner";
import {
  ObtenerInventarioSucursal,
  ObtenerReporteInventarioValorizado,
  CargarChofer
} from "@/services/Logistica/InventarioComercialService";
import { usePaginacion } from "@/hooks/usePaginacion";

export default function GestionInventarioComercial({ usuario = null, ocultarHeader = false }) {
  const { sucursal, setSucursal, sucursalesPermitidas, esMultisede, cargando: cargandoAlcance, listoParaConsultar } = usePaginaSucursal({
    usuario,
    permiteTodas: false,
  });

  const [pestaña, setPestaña] = useState("inventario"); // 'inventario' | 'reporte'
  const [itemsInventario, setItemsInventario] = useState([]);
  const [reporteValorizado, setReporteValorizado] = useState(null);
  const [fechaCorte, setFechaCorte] = useState(() => new Date().toISOString().split("T")[0]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState("");

  // Modal de Carga a Chofer
  const [modalCargaAbierto, setModalCargaAbierto] = useState(false);
  const [formCarga, setFormCarga] = useState({
    chofer_id: "",
    presentacion_id: "",
    cantidad: ""
  });
  const [guardandoCarga, setGuardandoCarga] = useState(false);

  const cargarDatos = useCallback(async () => {
    const sidNum = (sucursal && sucursal !== "todas") ? Number(sucursal) : null;
    if (!sidNum) {
      setItemsInventario([]);
      setReporteValorizado(null);
      setCargando(false);
      return;
    }
    setCargando(true);
    try {
      if (pestaña === "inventario") {
        const data = await ObtenerInventarioSucursal(sidNum);
        setItemsInventario(data || []);
      } else {
        const data = await ObtenerReporteInventarioValorizado(sidNum, fechaCorte);
        setReporteValorizado(data);
      }
    } catch (err) {
      toast.error(err.message || "Error al cargar inventario comercial.");
    } finally {
      setCargando(false);
    }
  }, [sucursal, pestaña, fechaCorte]);

  useEffect(() => {
    if (listoParaConsultar && sucursal) {
      cargarDatos();
    }
  }, [listoParaConsultar, sucursal, pestaña, fechaCorte, cargarDatos]);

  const handleCargarChofer = async (e) => {
    e.preventDefault();
    if (!formCarga.chofer_id || !formCarga.presentacion_id || !formCarga.cantidad) {
      toast.error("Por favor complete todos los campos de la carga.");
      return;
    }
    const cantNum = Number(formCarga.cantidad);
    if (cantNum <= 0) {
      toast.error("La cantidad debe ser mayor a 0.");
      return;
    }

    setGuardandoCarga(true);
    try {
      await CargarChofer({
        chofer_id: Number(formCarga.chofer_id),
        sucursal_id: Number(sucursal),
        items: [{ presentacion_id: Number(formCarga.presentacion_id), cantidad: cantNum }]
      });
      toast.success("Mercadería cargada exitosamente al camión del chofer.");
      setModalCargaAbierto(false);
      setFormCarga({ chofer_id: "", presentacion_id: "", cantidad: "" });
      cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al cargar mercadería al chofer.");
    } finally {
      setGuardandoCarga(false);
    }
  };

  const itemsFiltrados = itemsInventario.filter((item) => {
    const texto = `${item.nombre_producto} ${item.codigo_presentacion} ${item.tipo_contenedor}`.toLowerCase();
    return texto.includes(busqueda.toLowerCase());
  });

  const paginacion = usePaginacion(itemsFiltrados, 10);
  const totalValorSucursal = itemsInventario.reduce((acc, curr) => acc + (Number(curr.valor_total_disponible) || 0), 0);

  return (
    <div className="space-y-4">
      {/* Cabecera Principal */}
      {!ocultarHeader && (
        <PageHeader
          title="Inventario Comercial de Sucursal"
          branchFilter={
            <BranchFilter
              sucursal={sucursal}
              onChange={setSucursal}
              sucursales={sucursalesPermitidas}
              esMultisede={esMultisede}
              permiteTodas={false}
            />
          }
        >
          <button
            type="button"
            onClick={() => setModalCargaAbierto(true)}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-semibold rounded transition-colors duration-150 cursor-pointer"
          >
            <Truck size={15} />
            Cargar Camión a Chofer
          </button>
          <button
            type="button"
            onClick={() => cargarDatos()}
            className="p-1.5 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded border border-slate-200 dark:border-slate-700 transition-colors duration-150 cursor-pointer"
            title="Refrescar datos"
            aria-label="Refrescar datos"
          >
            <RefreshCw size={15} className={cargando ? "animate-spin" : ""} />
          </button>
        </PageHeader>
      )}

      {/* Tabs de Navegación */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-1">
        <button
          type="button"
          onClick={() => setPestaña("inventario")}
          className={`pb-2.5 px-3 text-xs font-semibold transition-colors duration-150 border-b-2 cursor-pointer ${
            pestaña === "inventario"
              ? "border-[#1C96C5] text-[#157A9E] dark:text-[#38BDF8]"
              : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          }`}
        >
          Stock Físico Disponible
        </button>
        <button
          type="button"
          onClick={() => setPestaña("reporte")}
          className={`pb-2.5 px-3 text-xs font-semibold transition-colors duration-150 border-b-2 cursor-pointer ${
            pestaña === "reporte"
              ? "border-[#1C96C5] text-[#157A9E] dark:text-[#38BDF8]"
              : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          }`}
        >
          Reporte Valorizado de Inventario
        </button>
      </div>

      {/* VISTA 1: INVENTARIO FÍSICO DISPONIBLE */}
      {pestaña === "inventario" && (
        <div className="space-y-4">
          {/* Métricas Rápidas */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <KpiCard
              titulo="Presentaciones Registradas"
              valor={itemsInventario.length}
              variant="default"
            />
            <KpiCard
              titulo="Total Bultos Disponibles"
              valor={itemsInventario.reduce((acc, c) => acc + (Number(c.cantidad_disponible) || 0), 0)}
              variant="sky"
            />
            <KpiCard
              titulo="Valor Monetario Total"
              valor={`Bs. ${totalValorSucursal.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              variant="emerald"
            />
          </div>

          {/* Buscador */}
          <div className="relative">
            <Search className="absolute left-2.5 top-2 text-slate-500 dark:text-slate-400 w-3.5 h-3.5" />
            <input
              type="text"
              placeholder="Buscar por producto, empaque (Jaba/Plancha) o código..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full h-8 pl-8 pr-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
            />
          </div>

          {/* Tabla de Stock */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2">Código</th>
                    <th className="px-3 py-2">Producto</th>
                    <th className="px-3 py-2">Empaque</th>
                    <th className="px-3 py-2 text-right">Disponible</th>
                    <th className="px-3 py-2 text-right">Reservado</th>
                    <th className="px-3 py-2 text-right">Precio Unitario</th>
                    <th className="px-3 py-2 text-right">Valor Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                  {cargando ? (
                    <tr>
                      <td colSpan="7" className="py-12 text-center text-slate-600 dark:text-slate-400">
                        Cargando existencias comerciales...
                      </td>
                    </tr>
                  ) : itemsFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="py-12 text-center text-slate-600 dark:text-slate-400">
                        No hay existencias registradas en esta sucursal.
                      </td>
                    </tr>
                  ) : (
                    paginacion.itemsPaginados.map((it, idx) => (
                      <tr key={`${it.id}-${it.presentacion_id || idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150">
                        <td className="px-3 py-2 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">{it.codigo_presentacion}</td>
                        <td className="px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100">{it.nombre_producto}</td>
                        <td className="px-3 py-2 text-xs">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium text-[11px] text-slate-700 dark:text-slate-300">
                            {it.tipo_contenedor}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {Number(it.cantidad_disponible).toFixed(0)}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {Number(it.cantidad_reservada).toFixed(0)}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          Bs. {Number(it.precio_unitario_vigente).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                          Bs. {Number(it.valor_total_disponible).toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {itemsFiltrados.length > 0 && <PaginacionTabla {...paginacion} />}
          </div>
        </div>
      )}

      {/* VISTA 2: REPORTE VALORIZADO FORMAL */}
      {pestaña === "reporte" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2 flex-wrap">
              <Calendar size={15} className="text-slate-600 dark:text-slate-400" />
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">Fecha de Corte Histórica:</label>
              <input
                type="date"
                value={fechaCorte}
                onChange={(e) => setFechaCorte(e.target.value)}
                className="h-8 px-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#1C96C5]"
              />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-semibold rounded transition-colors duration-150 cursor-pointer"
            >
              <Printer size={14} />
              Imprimir Reporte Paisaje
            </button>
          </div>

          {reporteValorizado && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-5 print:p-0 print:border-none">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-3 mb-3 flex flex-col sm:flex-row justify-between items-start gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Papelera Blanquita S.R.L.</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Reporte Oficial de Inventario Valorizado - {reporteValorizado.sucursal_nombre}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Corte: {new Date(reporteValorizado.fecha_corte).toLocaleDateString("es-BO")}
                  </p>
                </div>
                <div className="sm:text-right">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Valor Total Inventario</span>
                  <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    Bs. {Number(reporteValorizado.valor_total_inventario).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Código</th>
                      <th className="px-3 py-2">Producto</th>
                      <th className="px-3 py-2">Empaque</th>
                      <th className="px-3 py-2 text-right">Existencia Física</th>
                      <th className="px-3 py-2 text-right">Precio Unitario</th>
                      <th className="px-3 py-2 text-right">Subtotal Bs.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                    {reporteValorizado.items.map((it, idx) => (
                      <tr key={`rep-val-${it.presentacion_id || it.codigo_presentacion || idx}-${idx}`}>
                        <td className="px-3 py-2 text-xs font-mono font-medium">{it.codigo_presentacion}</td>
                        <td className="px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100">{it.nombre_producto}</td>
                        <td className="px-3 py-2 text-xs">{it.tipo_contenedor}</td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">{Number(it.cantidad_disponible).toFixed(0)}</td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">Bs. {Number(it.precio_unitario).toFixed(2)}</td>
                        <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          Bs. {Number(it.subtotal_valorizado).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pie de firmas para impresión */}
              <div className="hidden print:grid grid-cols-2 gap-8 mt-12 pt-6 border-t border-slate-300 dark:border-slate-700 text-center text-xs text-slate-700 dark:text-slate-300">
                <div>
                  <div className="border-t border-slate-400 w-48 mx-auto mb-1"></div>
                  <span>Responsable de Almacén / Sucursal</span>
                </div>
                <div>
                  <div className="border-t border-slate-400 w-48 mx-auto mb-1"></div>
                  <span>V°B° Don Osvaldo / Contabilidad</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL DE CARGA A CHOFER */}
      <Dialog open={modalCargaAbierto} onOpenChange={(open) => !guardandoCarga && setModalCargaAbierto(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Truck size={18} className="text-[#1C96C5] dark:text-[#38BDF8]" />
              Cargar Camión de Chofer
            </DialogTitle>
            <DialogDescription>
              Descuenta stock de la sucursal activa y carga al inventario del repartidor con el precio oficial vigente.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCargarChofer} className="space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">ID de Chofer / Repartidor:</label>
              <input
                type="number"
                placeholder="Ej. 1"
                required
                value={formCarga.chofer_id}
                onChange={(e) => setFormCarga({ ...formCarga, chofer_id: e.target.value })}
                className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5]"
              />
            </div>

            <SelectField
              etiqueta="Presentación a Despachar"
              required
              placeholder="Seleccione presentación..."
              value={formCarga.presentacion_id}
              onValueChange={(val) => setFormCarga({ ...formCarga, presentacion_id: val })}
              opciones={itemsInventario.map((it) => ({
                value: it.presentacion_id,
                label: `${it.nombre_producto} (${it.codigo_presentacion} - ${it.tipo_contenedor}) - Disp: ${Number(it.cantidad_disponible).toFixed(0)}`,
              }))}
            />

            <div>
              <label className="text-xs font-semibold text-slate-800 dark:text-slate-200 block mb-1">Cantidad de Bultos a Cargar:</label>
              <input
                type="number"
                min="1"
                placeholder="Ej. 25"
                required
                value={formCarga.cantidad}
                onChange={(e) => setFormCarga({ ...formCarga, cantidad: e.target.value })}
                className="w-full h-9 px-3 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:border-[#1C96C5] focus:ring-1 focus:ring-[#1C96C5] font-mono tabular-nums"
              />
            </div>

            <DialogFooter className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalCargaAbierto(false)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors duration-150 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoCarga}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#1C96C5] hover:bg-[#157A9E] rounded transition-colors duration-150 cursor-pointer disabled:opacity-50"
              >
                {guardandoCarga ? "Cargando..." : "Confirmar Carga"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
