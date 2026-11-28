import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, FileText, CheckCircle2, Truck, UserCheck, Package, Building2, Loader2 } from "lucide-react";
import { ObtenerSolicitudCarga, ListarSolicitudesCarga } from "@/services/Logistica/RutaService";
import { ObtenerInventarioChofer } from "@/services/Logistica/InventarioComercialService";

export default function ModalActaDespachoCarga({
  abierto,
  onCerrar,
  asignacion = null,
  solicitud = null,
  itemsManuales = null,
  usuario = null,
}) {
  if (!abierto) return null;

  const [cargando, setCargando] = useState(false);
  const [datosCarga, setDatosCarga] = useState(null);

  const idAsig =
    asignacion?.IdAsignacionRuta ||
    solicitud?.id_asignacion ||
    solicitud?.id_asignacion_ruta ||
    solicitud?.IdAsignacionRuta;

  const choferNombre =
    asignacion?.NombreRepartidor ||
    asignacion?.Chofer ||
    solicitud?.nombre_chofer ||
    solicitud?.chofer_nombre ||
    "Conductor Asignado";

  const rutaNombre =
    asignacion?.NombreRuta ||
    solicitud?.nombre_ruta ||
    asignacion?.Ruta ||
    "Ruta Comercial";

  const sucursalNombre =
    asignacion?.NombreSucursal ||
    solicitud?.nombre_sucursal ||
    (asignacion?.IdSucursal === 2 ? "Potosí" : "Sucre");

  const fechaDespacho =
    asignacion?.FechaAsignacion ||
    solicitud?.fecha_solicitud ||
    new Date().toLocaleDateString("es-BO");

  useEffect(() => {
    async function cargarDetalles() {
      if (itemsManuales && itemsManuales.length > 0) {
        setDatosCarga(itemsManuales);
        return;
      }

      setCargando(true);
      try {
        let itemsEncontrados = [];

        // 1. Si tenemos id_solicitud directa
        const idSol = solicitud?.id_solicitud || solicitud?.IdSolicitud;
        if (idSol) {
          const res = await ObtenerSolicitudCarga(idSol).catch(() => null);
          if (res?.detalles?.length > 0 || res?.items?.length > 0) {
            itemsEncontrados = res.detalles || res.items || [];
          }
        }

        // 2. Si no, buscar por idAsignacion
        if (itemsEncontrados.length === 0 && idAsig) {
          const resLista = await ListarSolicitudesCarga(idAsig).catch(() => []);
          const primera = Array.isArray(resLista) ? resLista[0] : resLista?.items?.[0];
          if (primera?.items_solicitados?.length > 0 || primera?.detalles?.length > 0) {
            itemsEncontrados = primera.items_solicitados || primera.detalles || [];
          }
        }

        // 3. Fallback: consultar inventario del chofer para la carga actual
        const idChofer = asignacion?.IdUsuarioRepartidor || solicitud?.id_chofer;
        if (itemsEncontrados.length === 0 && idChofer) {
          const inv = await ObtenerInventarioChofer(idChofer).catch(() => []);
          if (Array.isArray(inv) && inv.length > 0) {
            itemsEncontrados = inv
              .filter((stk) => Number(stk.cantidad_cargada ?? stk.cantidad_actual ?? stk.cantidad ?? 0) > 0)
              .map((stk) => ({
                nombre_producto: stk.nombre_producto || stk.producto || `Presentación #${stk.presentacion_id}`,
                stock_adicional_solicitado: Number(stk.cantidad_cargada ?? stk.cantidad ?? 0),
                stock_adicional_aprobado: Number(stk.cantidad_cargada ?? stk.cantidad ?? 0),
                unidad: stk.unidad || "Paquetes",
              }));
          }
        }

        setDatosCarga(itemsEncontrados);
      } catch {
        setDatosCarga([]);
      } finally {
        setCargando(false);
      }
    }

    if (abierto) {
      cargarDetalles();
    }
  }, [abierto, idAsig, solicitud, itemsManuales, asignacion]);

  const handleImprimir = () => {
    window.print();
  };

  const listaFinal = datosCarga || [];
  const totalEntregado = listaFinal.reduce((acc, it) => {
    const cant = Number(
      it.stock_adicional_aprobado ??
      it.cantidad_aprobada ??
      it.stock_adicional_solicitado ??
      it.cantidad ??
      0
    );
    return acc + cant;
  }, 0);

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[95vh] overflow-y-auto p-5 sm:p-7 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700">
        <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-row items-center justify-between print:hidden">
          <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#1C96C5]" />
            <span>Acta Oficial de Despacho y Entrega de Mercadería</span>
          </DialogTitle>
          <Button
            type="button"
            onClick={handleImprimir}
            className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 h-8 text-xs font-semibold px-3.5 rounded shadow-none"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Imprimir Acta</span>
          </Button>
        </DialogHeader>

        {cargando ? (
          <div className="py-20 flex flex-col justify-center items-center gap-2">
            <Loader2 className="h-7 w-7 animate-spin text-[#1C96C5]" />
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">Generando acta de despacho...</p>
          </div>
        ) : (
          <div className="space-y-4 pt-1 print:p-0">
            {/* MEMBRETE CORPORATIVO */}
            <div className="border-b-2 border-slate-900 dark:border-slate-700 pb-3 flex justify-between items-start gap-4">
              <div>
                <h2 className="text-base font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
                  Empresa de Papel Blanquita (Shema Asociados S.R.L.)
                </h2>
                <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase">
                  División de Logística, Almacén Central y Despacho • Sucre y Potosí, Bolivia
                </p>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Parque Industrial de Sucre • Tel: (4) 64-51234 • NIT: 1024589028
                </p>
              </div>

              <div className="text-right">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
                  ACTA DE DESPACHO N°
                </span>
                <span className="text-base font-mono font-black text-[#157A9E] dark:text-[#38BDF8]">
                  DSP-{String(idAsig || 1).padStart(5, "0")}
                </span>
                <p className="text-xs font-mono text-slate-700 dark:text-slate-300 mt-0.5">
                  Fecha: {fechaDespacho}
                </p>
              </div>
            </div>

            {/* DATOS DE LA OPERACIÓN Y CUSTODIA */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div>
                <strong className="text-slate-600 dark:text-slate-400 block font-medium uppercase text-[10px]">Sucursal / Almacén:</strong>
                <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{sucursalNombre}</span>
              </div>
              <div>
                <strong className="text-slate-600 dark:text-slate-400 block font-medium uppercase text-[10px]">Ruta Asignada:</strong>
                <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{rutaNombre}</span>
              </div>
              <div>
                <strong className="text-slate-600 dark:text-slate-400 block font-medium uppercase text-[10px]">Vendedor / Chofer:</strong>
                <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{choferNombre}</span>
              </div>
              <div>
                <strong className="text-slate-600 dark:text-slate-400 block font-medium uppercase text-[10px]">Encargada de Despacho:</strong>
                <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {usuario?.nombre || usuario?.NombreCompleto || "Encargada de Almacén"}
                </span>
              </div>
            </div>

            {/* TABLA DE PRODUCTOS ENTREGADOS */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Desglose de Productos Físicos Entregados en Camión
                </h4>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                  {listaFinal.length} {listaFinal.length === 1 ? "ítem" : "ítems"} registrados
                </span>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">#</th>
                        <th className="py-2 px-3">Presentación / Producto</th>
                        <th className="py-2 px-3 text-center">Unidad</th>
                        <th className="py-2 px-3 text-center font-bold">Cantidad Entregada</th>
                        <th className="py-2 px-3">Observaciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {listaFinal.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-600 dark:text-slate-400 italic">
                            No se encontraron líneas de carga registradas en este despacho.
                          </td>
                        </tr>
                      ) : (
                        listaFinal.map((it, idx) => {
                          const cantAprob = Number(
                            it.stock_adicional_aprobado ??
                            it.cantidad_aprobada ??
                            it.stock_adicional_solicitado ??
                            it.cantidad ??
                            0
                          );
                          const prodNombre =
                            it.NombreProducto ||
                            it.nombre_producto ||
                            it.producto ||
                            it.Presentacion ||
                            `Presentación #${it.id_presentacion || it.presentacion_id || idx + 1}`;
                          const unidad = it.TipoContenedor || it.unidad || "Paquetes";

                          return (
                            <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors duration-150">
                              <td className="py-2 px-3 text-center font-mono text-slate-600 dark:text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                                {prodNombre}
                              </td>
                              <td className="py-2 px-3 text-center text-slate-600 dark:text-slate-400">
                                {unidad}
                              </td>
                              <td className="py-2 px-3 text-center font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-sm">
                                {cantAprob}
                              </td>
                              <td className="py-2 px-3 text-slate-600 dark:text-slate-400 text-[11px]">
                                {it.observacion || "Carga física completa"}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 font-bold">
                      <tr>
                        <td colSpan={3} className="py-2 px-3 text-right uppercase text-[11px] text-slate-600 dark:text-slate-400">
                          Total Paquetes / Bultos Despachados:
                        </td>
                        <td className="py-2 px-3 text-center font-mono tabular-nums text-sm text-[#157A9E] dark:text-[#38BDF8]">
                          {totalEntregado}
                        </td>
                        <td className="py-2 px-3"></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>

            {/* CLÁUSULA FORMAL DE CUSTODIA Y CONFORMIDAD */}
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed">
              <strong className="text-slate-800 dark:text-slate-200">CONSTANCIA DE ENTREGA Y RECEPCIÓN:</strong> Por medio de la presente acta, la encargada de almacén entrega físicamente la mercadería indicada y el vendedor/transportista certifica haber contado y verificado a entera conformidad cada una de las presentaciones y cantidades señaladas, asumiendo la custodia física, comercial y financiera del stock desde el momento de la firma para su distribución oficial.
            </div>

            {/* SECCIÓN FORMAL DE DOBLE FIRMA */}
            <div className="pt-8 grid grid-cols-1 sm:grid-cols-2 gap-10 text-center text-xs text-slate-600 dark:text-slate-400">
              <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">ENTREGUÉ CONFORME</p>
                <p className="font-medium text-slate-700 dark:text-slate-300 mt-1">
                  {usuario?.nombre || usuario?.NombreCompleto || "Encargada de Almacén"}
                </p>
                <p className="text-[10px] text-slate-600 dark:text-slate-400">Despacho / Almacén Central Papelera Blanquita</p>
              </div>

              <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
                <p className="font-bold text-slate-900 dark:text-slate-100 text-sm">RECIBÍ CONFORME</p>
                <p className="font-medium text-slate-700 dark:text-slate-300 mt-1">{choferNombre}</p>
                <p className="text-[10px] text-slate-600 dark:text-slate-400">Vendedor / Transportista - Verificación Física</p>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 print:hidden">
          <Button type="button" variant="outline" onClick={onCerrar} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
            Cerrar
          </Button>
          <Button
            type="button"
            onClick={handleImprimir}
            className="h-8 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-semibold px-4"
          >
            Imprimir Acta de Despacho
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
