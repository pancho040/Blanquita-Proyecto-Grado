import React, { useState, useEffect, useCallback } from "react";
import { Factory, UploadCloud, MapPin, Check, Plus, Package, ClipboardList, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  PageHeader,
  SectionCard,
  TabPills,
  ActionButton,
  StatusBadge,
  PaginacionTabla,
} from "@/components/common";
import AvisoAccesoCorporativo from "@/components/common/AvisoAccesoCorporativo";
import {
  ObtenerPortalDistribuidores,
  CrearPedidoDistribuidor,
  AjustarPedidoKevin,
  SubirBoletaPago,
  AprobarDespachoKevin,
} from "@/services/Distribuidor/distribuidorService";
import { SubirArchivoComprobante } from "@/services/Logistica/EnvioService";
import { usePaginacion } from "@/hooks/usePaginacion";
import { esUsuarioGeneral } from "@/lib/sucursalContext";
import { invalidarCache } from "@/lib/api-cache";

export default function GestionDistribuidoresMayoristas({ usuario }) {
  const esMulti = esUsuarioGeneral(usuario) || Boolean(usuario?.IsAdmin || usuario?.is_admin);
  const [tabActiva, setTabActiva] = useState("pedidos"); // 'pedidos' | 'nuevo_pedido' | 'catalogo'
  const [distribuidores, setDistribuidores] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [pedidos, setPedidos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);

  const paginacionPedidos = usePaginacion(pedidos, 8);
  const paginacionCatalogo = usePaginacion(catalogo, 9);

  // Formulario nuevo pedido
  const [distribuidorId, setDistribuidorId] = useState("");
  const [carrito, setCarrito] = useState({});
  const [observacionDist, setObservacionDist] = useState("");
  const [enviandoPedido, setEnviandoPedido] = useState(false);

  // Modal Ajuste Supervisión
  const [modalAjuste, setModalAjuste] = useState(null);
  const [cantidadesAjustadas, setCantidadesAjustadas] = useState({});
  const [obsSupervision, setObsSupervision] = useState("");
  const [guardandoAjuste, setGuardandoAjuste] = useState(false);

  // Modal Subir Boleta
  const [modalBoleta, setModalBoleta] = useState(null);
  const [subiendoBoleta, setSubiendoBoleta] = useState(false);

  const esSupervisorOAdmin = usuario?.IsAdmin || usuario?.IdRol === 1 || usuario?.IdRol === 2;

  const cargarDatos = useCallback(async (forzar = false) => {
    if (!esMulti) {
      setCargando(false);
      return;
    }
    try {
      if (forzar) {
        setRefrescando(true);
        invalidarCache("/api/distribuidores");
      } else {
        setCargando(true);
      }
      const data = await ObtenerPortalDistribuidores();
      const dists = data?.distribuidores || [];
      setDistribuidores(dists);
      setCatalogo(data?.catalogo || []);
      setPedidos(data?.pedidos || []);
      if (dists.length > 0 && !distribuidorId) {
        setDistribuidorId(dists[0].id);
      }
    } catch (err) {
      toast.error("Error al cargar módulo de distribuidores mayoristas");
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, [esMulti, distribuidorId]);

  useEffect(() => {
    cargarDatos(false);
  }, [esMulti]);

  if (!esMulti) {
    return <AvisoAccesoCorporativo modulo="Distribuidores Mayoristas" usuario={usuario} />;
  }

  const handleCantidadCarrito = (presId, cant) => {
    setCarrito({
      ...carrito,
      [presId]: Number(cant) || 0,
    });
  };

  const handleCrearPedido = async (e) => {
    e.preventDefault();
    const items = Object.entries(carrito)
      .filter(([_, cant]) => cant > 0)
      .map(([presId, cant]) => ({
        presentacion_id: Number(presId),
        cantidad_solicitada: cant,
      }));

    if (items.length === 0) {
      toast.error("Debe agregar al menos un producto al pedido");
      return;
    }

    try {
      setEnviandoPedido(true);
      await CrearPedidoDistribuidor({
        distribuidor_id: Number(distribuidorId),
        observacion_distribuidor: observacionDist,
        detalles: items,
      });
      toast.success("Pedido mayorista enviado correctamente");
      setCarrito({});
      setObservacionDist("");
      setTabActiva("pedidos");
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "Error al crear pedido");
    } finally {
      setEnviandoPedido(false);
    }
  };

  const abrirModalAjuste = (pedido) => {
    setModalAjuste(pedido);
    const cantInit = {};
    pedido.detalles.forEach((d) => {
      cantInit[d.id] = d.cantidad_aprobada ?? d.cantidad_solicitada;
    });
    setCantidadesAjustadas(cantInit);
    setObsSupervision(pedido.observacion_kevin || "");
  };

  const handleGuardarAjuste = async () => {
    try {
      setGuardandoAjuste(true);
      const itemsAjuste = Object.entries(cantidadesAjustadas).map(([detId, cant]) => ({
        detalle_id: Number(detId),
        cantidad_aprobada: Number(cant),
      }));

      await AjustarPedidoKevin(modalAjuste.id, {
        detalles_ajuste: itemsAjuste,
        observacion_kevin: obsSupervision,
      });
      toast.success("Proforma y cantidades ajustadas con éxito");
      setModalAjuste(null);
      cargarDatos(true);
    } catch (err) {
      toast.error("Error ajustando pedido: " + err.message);
    } finally {
      setGuardandoAjuste(false);
    }
  };

  const handleSubirBoleta = async (e) => {
    const file = e.target.files[0];
    if (!file || !modalBoleta) return;
    try {
      setSubiendoBoleta(true);
      const res = await SubirArchivoComprobante(file, "BoletaDistribuidor", usuario?.IdUsuario || 1);
      await SubirBoletaPago(modalBoleta.id, res.comprobante_id);
      toast.success("Boleta de depósito adjuntada con éxito");
      setModalBoleta(null);
      cargarDatos(true);
    } catch (err) {
      toast.error("Error subiendo boleta: " + err.message);
    } finally {
      setSubiendoBoleta(false);
    }
  };

  const handleAprobarDespacho = async (pedidoId) => {
    try {
      await AprobarDespachoKevin(pedidoId, { observacion: "Depósito confirmado. Despacho autorizado a transporte." });
      toast.success("Despacho mayorista autorizado");
      cargarDatos(true);
    } catch (err) {
      toast.error("Error aprobando despacho: " + err.message);
    }
  };

  const tabs = [
    { id: "pedidos", label: "Bandeja de Pedidos", icon: ClipboardList, count: pedidos.length },
    { id: "nuevo_pedido", label: "Crear Pedido", icon: Plus },
    { id: "catalogo", label: "Stock en Planta", icon: Package, count: catalogo.length },
  ];

  return (
    <div className="w-full space-y-5">
      <PageHeader
        icon={Factory}
        title="Portal de Distribuidores Externos"
        subtitle="Gestión mayorista para Oruro, Tarija, La Paz y Tupiza con validación estricta en planta"
        actions={
          <ActionButton
            variant="outline"
            size="sm"
            icono={RefreshCw}
            cargando={refrescando}
            onClick={() => cargarDatos(true)}
          >
            Actualizar
          </ActionButton>
        }
      />

      <TabPills tabs={tabs} activeTab={tabActiva} onChange={setTabActiva} />

      {cargando ? (
        <SectionCard>
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Cargando datos mayoristas...
          </div>
        </SectionCard>
      ) : tabActiva === "pedidos" ? (
        <div className="space-y-3">
          {pedidos.length === 0 ? (
            <SectionCard>
              <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No hay pedidos mayoristas registrados.
              </div>
            </SectionCard>
          ) : (
            paginacionPedidos.itemsPaginados.map((ped, idx) => (
              <SectionCard key={`ped-${ped.id || idx}`} className="space-y-3">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm font-mono">
                        {ped.codigo_pedido}
                      </span>
                      <StatusBadge status={ped.estado} />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                      <span>
                        {ped.nombre_distribuidor} ({ped.ciudad}) • {new Date(ped.fecha_pedido).toLocaleDateString()}
                      </span>
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Monto Total</span>
                    <p className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      Bs. {Number(ped.monto_total).toFixed(2)}
                    </p>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 bg-slate-50 dark:bg-slate-800/70 divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                  {ped.detalles.map((d) => (
                    <div key={d.id} className="py-1.5 flex justify-between items-center gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {d.nombre_producto || `Presentación #${d.presentacion_id}`}
                      </span>
                      <div className="flex items-center gap-4 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                        <span>Sol: {d.cantidad_solicitada}</span>
                        {d.cantidad_aprobada !== null && (
                          <span className="text-slate-900 dark:text-slate-100 font-semibold">
                            Aprob: {d.cantidad_aprobada}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Bs. {Number(d.subtotal || 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {esSupervisorOAdmin && ped.estado === "PENDIENTE_REVISION" && (
                    <ActionButton
                      size="sm"
                      variant="warning"
                      onClick={() => abrirModalAjuste(ped)}
                    >
                      Revisar y Ajustar Cantidades
                    </ActionButton>
                  )}
                  {ped.estado === "PROFORMA_AJUSTADA" && (
                    <ActionButton
                      size="sm"
                      variant="outline"
                      icono={UploadCloud}
                      onClick={() => setModalBoleta(ped)}
                    >
                      Adjuntar Boleta de Depósito
                    </ActionButton>
                  )}
                  {ped.url_comprobante && (
                    <a
                      href={ped.url_comprobante}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-[#0369A1] dark:text-[#38BDF8] hover:underline font-medium self-center px-1"
                    >
                      Ver Boleta
                    </a>
                  )}
                  {esSupervisorOAdmin && ped.estado === "COMPROBANTE_SUBIDO" && (
                    <ActionButton
                      size="sm"
                      variant="success"
                      icono={Check}
                      onClick={() => handleAprobarDespacho(ped.id)}
                    >
                      Autorizar Despacho
                    </ActionButton>
                  )}
                </div>
              </SectionCard>
            ))
          )}
          {pedidos.length > 0 && <PaginacionTabla {...paginacionPedidos} />}
        </div>
      ) : tabActiva === "nuevo_pedido" ? (
        <SectionCard>
          <form onSubmit={handleCrearPedido} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase block mb-1.5">
                Distribuidor Destino
              </label>
              <select
                value={distribuidorId}
                onChange={(e) => setDistribuidorId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                required
              >
                {distribuidores.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre_comercial} ({d.ciudad}) - Contacto: {d.contacto_nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-2">
                Catálogo Mayorista y Stock en Planta (Planta Sucre)
              </h2>
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="bg-slate-50 dark:bg-slate-800 p-2.5 font-semibold grid grid-cols-12 text-slate-700 dark:text-slate-200 uppercase text-xs">
                  <span className="col-span-6">Producto</span>
                  <span className="col-span-3 text-center">Stock Disponible</span>
                  <span className="col-span-3 text-center">Cantidad Solicitada</span>
                </div>
                {catalogo.map((c) => (
                  <div
                    key={c.presentacion_id}
                    className="p-2.5 grid grid-cols-12 items-center hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="col-span-6">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{c.producto_nombre}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {c.codigo_presentacion} • {c.tipo_contenedor}
                      </p>
                    </div>
                    <span className="col-span-3 text-center font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                      {c.stock_disponible} paq.
                    </span>
                    <div className="col-span-3 flex justify-center">
                      <Input
                        type="number"
                        min="0"
                        max={c.stock_disponible}
                        value={carrito[c.presentacion_id] || ""}
                        onChange={(e) => handleCantidadCarrito(c.presentacion_id, e.target.value)}
                        placeholder="0"
                        className="w-24 text-center text-xs h-8 rounded border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase block mb-1.5">
                Observaciones Adicionales
              </label>
              <Input
                type="text"
                placeholder="Notas opcionales de entrega o transporte..."
                value={observacionDist}
                onChange={(e) => setObservacionDist(e.target.value)}
                className="text-xs h-9 rounded-lg border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>

            <ActionButton
              type="submit"
              variant="brand"
              cargando={enviandoPedido}
              className="w-full justify-center h-9"
            >
              {enviandoPedido ? "Enviando Pedido..." : "Enviar Pedido a Revisión"}
            </ActionButton>
          </form>
        </SectionCard>
      ) : (
        <SectionCard title="Stock Físico de Planta Sucre (Solo Lectura)">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {paginacionCatalogo.itemsPaginados.map((c, idx) => (
              <div
                key={`cat-${c.presentacion_id || idx}`}
                className="p-3.5 bg-slate-50/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                <p className="font-medium text-slate-900 dark:text-slate-100 text-xs">{c.producto_nombre}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{c.tipo_contenedor}</p>
                <p className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
                  {c.stock_disponible} paq.
                </p>
              </div>
            ))}
          </div>
          {catalogo.length > 0 && (
            <div className="mt-4">
              <PaginacionTabla {...paginacionCatalogo} />
            </div>
          )}
        </SectionCard>
      )}

      {/* Modal Ajuste Supervisión */}
      <Dialog open={!!modalAjuste} onOpenChange={() => setModalAjuste(null)}>
        <DialogContent className="max-w-lg rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Ajustar Proforma de Pedido
            </DialogTitle>
          </DialogHeader>
          {modalAjuste && (
            <div className="space-y-3 pt-2 text-xs">
              <div className="divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 bg-slate-50 dark:bg-slate-800/70">
                {modalAjuste.detalles.map((d) => (
                  <div key={d.id} className="py-2 flex justify-between items-center gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{d.nombre_producto}</span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400 text-xs">
                        Sol: {d.cantidad_solicitada}
                      </span>
                      <Input
                        type="number"
                        value={cantidadesAjustadas[d.id] ?? d.cantidad_solicitada}
                        onChange={(e) =>
                          setCantidadesAjustadas({
                            ...cantidadesAjustadas,
                            [d.id]: e.target.value,
                          })
                        }
                        className="w-20 text-center text-xs h-7 rounded border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <Input
                placeholder="Observación de ajuste para el distribuidor"
                value={obsSupervision}
                onChange={(e) => setObsSupervision(e.target.value)}
                className="text-xs h-8 rounded border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
              <ActionButton
                onClick={handleGuardarAjuste}
                cargando={guardandoAjuste}
                variant="brand"
                className="w-full justify-center h-8"
              >
                {guardandoAjuste ? "Guardando..." : "Confirmar Ajuste de Proforma"}
              </ActionButton>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Subir Boleta */}
      <Dialog open={!!modalBoleta} onOpenChange={() => setModalBoleta(null)}>
        <DialogContent className="max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Adjuntar Boleta de Depósito Bancario
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 pt-2 text-xs">
            <p className="text-slate-600 dark:text-slate-300">
              Adjunte la fotografía o comprobante de transferencia a Banco Unión por el pedido{" "}
              <strong className="text-slate-900 dark:text-slate-100">{modalBoleta?.codigo_pedido}</strong>:
            </p>
            <input
              type="file"
              accept="image/*"
              onChange={handleSubirBoleta}
              disabled={subiendoBoleta}
              className="w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-sky-50 dark:bg-sky-950/70 dark:file:bg-sky-950 file:text-[#1C96C5] dark:file:text-sky-300 file:font-semibold hover:file:bg-sky-100 dark:hover:file:bg-sky-900 cursor-pointer"
            />
            {subiendoBoleta && (
              <p className="text-xs text-[#1C96C5] dark:text-sky-400 font-medium">
                Subiendo comprobante...
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
