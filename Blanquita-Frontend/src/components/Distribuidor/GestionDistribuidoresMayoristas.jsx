import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Factory,
  UploadCloud,
  MapPin,
  Check,
  Plus,
  Minus,
  Package,
  ClipboardList,
  RefreshCw,
  Search,
  RotateCcw,
  Wallet,
} from "lucide-react";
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
  SelectField,
  FileUploadField,
} from "@/components/common";
import { SkeletonTable } from "@/components/common/LoadingStates";
import AvisoAccesoCorporativo from "@/components/common/AvisoAccesoCorporativo";
import {
  ObtenerPortalDistribuidores,
  CrearPedidoDistribuidor,
  AjustarPedidoKevin,
  SubirBoletaPago,
  AprobarDespachoKevin,
  RegistrarPagoPedidoDistribuidor,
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

  // Filtros de bandeja de despachos externos
  const [busquedaPedido, setBusquedaPedido] = useState("");
  const [filtroDistribuidor, setFiltroDistribuidor] = useState("TODOS");
  const [filtroEstadoPedido, setFiltroEstadoPedido] = useState("TODOS");
  const [filtroTipoPago, setFiltroTipoPago] = useState("TODOS");
  const [filtroFechaDesde, setFiltroFechaDesde] = useState("");
  const [filtroFechaHasta, setFiltroFechaHasta] = useState("");

  const pedidosFiltrados = useMemo(() => {
    const q = busquedaPedido.trim().toLowerCase();
    return (pedidos || []).filter((ped) => {
      if (filtroDistribuidor !== "TODOS" && String(ped.distribuidor_id) !== String(filtroDistribuidor)) {
        return false;
      }
      if (filtroEstadoPedido !== "TODOS" && ped.estado !== filtroEstadoPedido) {
        return false;
      }
      const tipoPago = String(ped.tipo_pago || "CONTADO").toUpperCase();
      if (filtroTipoPago !== "TODOS" && tipoPago !== filtroTipoPago) {
        return false;
      }
      const fechaPed = String(ped.fecha_pedido || ped.created_at || "").slice(0, 10);
      if (filtroFechaDesde && fechaPed && fechaPed < filtroFechaDesde) return false;
      if (filtroFechaHasta && fechaPed && fechaPed > filtroFechaHasta) return false;
      if (q) {
        const matchCod = String(ped.codigo_pedido || "").toLowerCase().includes(q);
        const matchDist = String(ped.nombre_distribuidor || "").toLowerCase().includes(q);
        const matchCiudad = String(ped.ciudad || "").toLowerCase().includes(q);
        if (!matchCod && !matchDist && !matchCiudad) return false;
      }
      return true;
    });
  }, [pedidos, busquedaPedido, filtroDistribuidor, filtroEstadoPedido, filtroTipoPago, filtroFechaDesde, filtroFechaHasta]);

  const paginacionPedidos = usePaginacion(pedidosFiltrados, 10);
  const paginacionCatalogo = usePaginacion(catalogo, 10);

  // Formulario nuevo pedido (Al Contado o Por Cuotas)
  const [distribuidorId, setDistribuidorId] = useState("");
  const [tipoPagoNuevo, setTipoPagoNuevo] = useState("CONTADO");
  const [numeroCuotasNuevo, setNumeroCuotasNuevo] = useState(2);
  const [carrito, setCarrito] = useState({});
  const [observacionDist, setObservacionDist] = useState("");
  const [enviandoPedido, setEnviandoPedido] = useState(false);

  // Modal Registrar Pago / Cuota (impacta Caja)
  const [modalPago, setModalPago] = useState(null);
  const [formPago, setFormPago] = useState({
    monto: "",
    metodo_pago: "QR / Transferencia",
    numero_referencia: "",
    observacion: "",
  });
  const [registrandoPago, setRegistrandoPago] = useState(false);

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
        tipo_pago: tipoPagoNuevo,
        numero_cuotas: tipoPagoNuevo === "CUOTAS" ? Math.max(2, Number(numeroCuotasNuevo) || 2) : 1,
        observacion_distribuidor: observacionDist,
        detalles: items,
      });
      toast.success("Despacho externo registrado correctamente.");
      setCarrito({});
      setObservacionDist("");
      setTipoPagoNuevo("CONTADO");
      setNumeroCuotasNuevo(2);
      setTabActiva("pedidos");
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "No se pudo crear el pedido. Intenta nuevamente.");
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

  const handleSubirBoleta = async (fileOrEvent) => {
    const file = fileOrEvent?.target ? fileOrEvent.target.files?.[0] : fileOrEvent;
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
      toast.success("Despacho externo autorizado.");
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "No se pudo autorizar el despacho. Intenta nuevamente.");
    }
  };

  const abrirModalPago = (ped) => {
    const total = Number(ped.monto_total || 0);
    const pagado = Number(ped.monto_pagado || 0);
    const saldo = Number(ped.saldo_pendiente ?? Math.max(total - pagado, 0));
    const cuotas = Math.max(1, Number(ped.numero_cuotas || 1));
    const sugerido =
      String(ped.tipo_pago || "CONTADO").toUpperCase() === "CUOTAS" && cuotas > 1
        ? Math.min(saldo, Number((total / cuotas).toFixed(2)))
        : saldo;
    setModalPago(ped);
    setFormPago({
      monto: sugerido > 0 ? String(sugerido) : "",
      metodo_pago: "QR / Transferencia",
      numero_referencia: "",
      observacion: "",
    });
  };

  const handleRegistrarPago = async (e) => {
    e.preventDefault();
    if (!modalPago) return;
    const montoNum = Number(formPago.monto);
    if (!montoNum || montoNum <= 0) {
      toast.error("Ingresa un monto de pago mayor a 0.");
      return;
    }
    try {
      setRegistrandoPago(true);
      await RegistrarPagoPedidoDistribuidor(modalPago.id, {
        monto: montoNum,
        metodo_pago: formPago.metodo_pago,
        numero_referencia: formPago.numero_referencia.trim() || null,
        observacion: formPago.observacion.trim() || null,
      });
      toast.success("Pago registrado en Caja correctamente.");
      setModalPago(null);
      cargarDatos(true);
    } catch (err) {
      toast.error(err.message || "No se pudo registrar el pago. Intenta nuevamente.");
    } finally {
      setRegistrandoPago(false);
    }
  };

  const tabs = [
    { id: "pedidos", label: "Bandeja de Pedidos", icon: ClipboardList, count: pedidos.length },
    { id: "nuevo_pedido", label: "Crear Pedido", icon: Plus },
    { id: "catalogo", label: "Stock en Planta", icon: Package, count: catalogo.length },
  ];

  return (
    <div className="w-full space-y-4">
      <PageHeader
        icon={Factory}
        title="Despachos Externos y Distribuidores"
        subtitle="Despachos mayoristas a departamentos sin sucursal propia, con pago al contado o por cuotas."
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
        <SkeletonTable rows={5} cols={6} />
      ) : tabActiva === "pedidos" ? (
        <div className="space-y-3">
          {/* Barra de filtros por distribuidor, estado, tipo de pago y fecha */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <Input
                value={busquedaPedido}
                onChange={(e) => setBusquedaPedido(e.target.value)}
                placeholder="Buscar código, distribuidor o departamento..."
                className="pl-8 h-8 text-xs"
              />
            </div>
            <select
              value={filtroDistribuidor}
              onChange={(e) => setFiltroDistribuidor(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los Distribuidores</option>
              {distribuidores.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre_comercial} ({d.ciudad})
                </option>
              ))}
            </select>
            <select
              value={filtroEstadoPedido}
              onChange={(e) => setFiltroEstadoPedido(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Todos los Estados</option>
              <option value="PENDIENTE_REVISION">Pendiente Revisión</option>
              <option value="PROFORMA_AJUSTADA">Proforma Ajustada</option>
              <option value="COMPROBANTE_SUBIDO">Comprobante Subido</option>
              <option value="DESPACHADO">Despachado</option>
            </select>
            <select
              value={filtroTipoPago}
              onChange={(e) => setFiltroTipoPago(e.target.value)}
              className="h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="TODOS">Tipo Pago: Todos</option>
              <option value="CONTADO">Al Contado</option>
              <option value="CUOTAS">Por Cuotas</option>
            </select>
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={filtroFechaDesde}
                onChange={(e) => setFiltroFechaDesde(e.target.value)}
                title="Fecha desde"
                className="h-8 flex-1 min-w-0 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-900 dark:text-slate-100"
              />
              <input
                type="date"
                value={filtroFechaHasta}
                onChange={(e) => setFiltroFechaHasta(e.target.value)}
                title="Fecha hasta"
                className="h-8 flex-1 min-w-0 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-900 dark:text-slate-100"
              />
              {(busquedaPedido || filtroDistribuidor !== "TODOS" || filtroEstadoPedido !== "TODOS" || filtroTipoPago !== "TODOS" || filtroFechaDesde || filtroFechaHasta) && (
                <button
                  type="button"
                  onClick={() => {
                    setBusquedaPedido("");
                    setFiltroDistribuidor("TODOS");
                    setFiltroEstadoPedido("TODOS");
                    setFiltroTipoPago("TODOS");
                    setFiltroFechaDesde("");
                    setFiltroFechaHasta("");
                  }}
                  className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  title="Limpiar filtros"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {pedidosFiltrados.length === 0 ? (
            <SectionCard>
              <div className="py-10 text-center text-xs text-slate-600 dark:text-slate-400">
                No hay despachos externos registrados para los filtros seleccionados.
              </div>
            </SectionCard>
          ) : (
            paginacionPedidos.itemsPaginados.map((ped, idx) => {
              const montoTotal = Number(ped.monto_total || 0);
              const montoPagado = Number(ped.monto_pagado || 0);
              const saldoPendiente = Number(ped.saldo_pendiente ?? Math.max(montoTotal - montoPagado, 0));
              const tipoPago = String(ped.tipo_pago || "CONTADO").toUpperCase();
              const numCuotas = Number(ped.numero_cuotas || 1);
              return (
              <SectionCard key={`ped-${ped.id || idx}`} className="space-y-3">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm font-mono">
                        {ped.codigo_pedido}
                      </span>
                      <StatusBadge estado={ped.estado} />
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                        tipoPago === "CUOTAS"
                          ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                          : "bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800"
                      }`}>
                        {tipoPago === "CUOTAS" ? `Por Cuotas (${numCuotas})` : "Al Contado"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>
                        {ped.nombre_distribuidor} ({ped.ciudad}) • {new Date(ped.fecha_pedido).toLocaleDateString()}
                      </span>
                    </p>
                  </div>
                  <div className="text-left sm:text-right space-y-0.5">
                    <span className="text-xs text-slate-600 dark:text-slate-400 block">Monto Total</span>
                    <p className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      Bs. {montoTotal.toFixed(2)}
                    </p>
                    <div className="text-[11px] font-mono tabular-nums flex items-center sm:justify-end gap-2">
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Pagado: Bs. {montoPagado.toFixed(2)}
                      </span>
                      <span className={saldoPendiente > 0.01 ? "text-amber-700 dark:text-amber-400 font-semibold" : "text-slate-500"}>
                        Saldo: Bs. {saldoPendiente.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-700 rounded p-3 bg-slate-50 dark:bg-slate-800/70 divide-y divide-slate-200 dark:divide-slate-700 text-xs">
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
                      className="text-xs text-[#157A9E] dark:text-[#38BDF8] hover:underline font-medium self-center px-1"
                    >
                      Ver Boleta
                    </a>
                  )}
                  {saldoPendiente > 0.01 && ped.estado !== "ANULADO" && ped.estado !== "RECHAZADO" && (
                    <ActionButton
                      size="sm"
                      variant="brand"
                      icono={Wallet}
                      onClick={() => abrirModalPago(ped)}
                    >
                      Registrar Pago / Cuota
                    </ActionButton>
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
              );
            })
          )}
          {pedidosFiltrados.length > 0 && <PaginacionTabla {...paginacionPedidos} />}
        </div>
      ) : tabActiva === "nuevo_pedido" ? (
        <SectionCard>
          <form onSubmit={handleCrearPedido} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <SelectField
                  etiqueta="Distribuidor Destino (Otro Departamento)"
                  required
                  value={distribuidorId}
                  onValueChange={setDistribuidorId}
                  opciones={distribuidores.map((d) => ({
                    value: d.id,
                    label: `${d.nombre_comercial} (${d.ciudad}) - Contacto: ${d.contacto_nombre}`,
                  }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                    Modalidad de Pago
                  </label>
                  <select
                    value={tipoPagoNuevo}
                    onChange={(e) => setTipoPagoNuevo(e.target.value)}
                    className="w-full h-9 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="CONTADO">Al Contado</option>
                    <option value="CUOTAS">Por Cuotas</option>
                  </select>
                </div>
                {tipoPagoNuevo === "CUOTAS" && (
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                      N° de Cuotas
                    </label>
                    <Input
                      type="number"
                      min="2"
                      max="12"
                      value={numeroCuotasNuevo}
                      onChange={(e) => setNumeroCuotasNuevo(e.target.value)}
                      className="h-9 text-xs font-mono text-center"
                    />
                  </div>
                )}
              </div>
            </div>

            <div>
              <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase mb-2">
                Catálogo Mayorista y Stock en Planta (Planta Sucre)
              </h2>
              <div className="border border-slate-200 dark:border-slate-700 rounded overflow-hidden text-xs">
                <div className="overflow-x-auto">
                  <div className="min-w-[460px] divide-y divide-slate-100 dark:divide-slate-800">
                    <div className="bg-slate-50 dark:bg-slate-800 p-2.5 font-semibold grid grid-cols-12 text-slate-700 dark:text-slate-200 uppercase text-xs">
                      <span className="col-span-6">Producto</span>
                      <span className="col-span-3 text-center">Stock Disponible</span>
                      <span className="col-span-3 text-center">Cantidad Solicitada</span>
                    </div>
                    {catalogo.map((c) => (
                      <div
                        key={c.presentacion_id}
                        className="p-2.5 grid grid-cols-12 items-center hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors duration-150"
                      >
                        <div className="col-span-6">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{c.producto_nombre}</p>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {c.codigo_presentacion} • {c.tipo_contenedor}
                          </p>
                        </div>
                        <span className="col-span-3 text-center font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                          {c.stock_disponible} paq.
                        </span>
                        <div className="col-span-3 flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              handleCantidadCarrito(
                                c.presentacion_id,
                                Math.max(0, Number(carrito[c.presentacion_id] || 0) - 1)
                              )
                            }
                            className="h-8 w-8 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 cursor-pointer shrink-0"
                            title="Disminuir cantidad"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <Input
                            type="number"
                            min="0"
                            max={c.stock_disponible}
                            value={carrito[c.presentacion_id] || ""}
                            onChange={(e) => handleCantidadCarrito(c.presentacion_id, e.target.value)}
                            placeholder="0"
                            className="w-20 text-center text-xs h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleCantidadCarrito(
                                c.presentacion_id,
                                Math.min(Number(c.stock_disponible || 999999), Number(carrito[c.presentacion_id] || 0) + 1)
                              )
                            }
                            className="h-8 w-8 inline-flex items-center justify-center rounded border bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 cursor-pointer shrink-0"
                            title="Aumentar cantidad"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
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
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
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
                className="p-3.5 bg-slate-50/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded"
              >
                <p className="font-medium text-slate-900 dark:text-slate-100 text-xs">{c.producto_nombre}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{c.tipo_contenedor}</p>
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
        <DialogContent className="w-full sm:max-w-2xl rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Ajustar Proforma de Pedido
            </DialogTitle>
          </DialogHeader>
          {modalAjuste && (
            <div className="space-y-3 pt-2 text-xs">
              <div className="divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded p-2.5 bg-slate-50 dark:bg-slate-800/70">
                {modalAjuste.detalles.map((d) => (
                  <div key={d.id} className="py-2 flex justify-between items-center gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{d.nombre_producto}</span>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <span className="text-slate-600 dark:text-slate-400 text-xs">
                        Sol: {d.cantidad_solicitada}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCantidadesAjustadas((prev) => ({
                            ...prev,
                            [d.id]: Math.max(0, Number(prev[d.id] ?? d.cantidad_solicitada) - 1),
                          }))
                        }
                        className="h-7 w-7 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 cursor-pointer shrink-0"
                        title="Disminuir cantidad"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <Input
                        type="number"
                        min="0"
                        value={cantidadesAjustadas[d.id] ?? d.cantidad_solicitada}
                        onChange={(e) =>
                          setCantidadesAjustadas({
                            ...cantidadesAjustadas,
                            [d.id]: e.target.value,
                          })
                        }
                        className="w-20 text-center text-xs h-7 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCantidadesAjustadas((prev) => ({
                            ...prev,
                            [d.id]: Number(prev[d.id] ?? d.cantidad_solicitada) + 1,
                          }))
                        }
                        className="h-7 w-7 inline-flex items-center justify-center rounded border bg-sky-50 text-sky-700 border-sky-300 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800 cursor-pointer shrink-0"
                        title="Aumentar cantidad"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <Input
                placeholder="Observación de ajuste para el distribuidor"
                value={obsSupervision}
                onChange={(e) => setObsSupervision(e.target.value)}
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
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

      {/* Modal Registrar Pago / Cuota (Impacta directo en Caja) */}
      <Dialog open={!!modalPago} onOpenChange={() => !registrandoPago && setModalPago(null)}>
        <DialogContent className="w-full sm:max-w-md rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#1C96C5]" />
              <span>Registrar Pago / Cuota</span>
            </DialogTitle>
          </DialogHeader>
          {modalPago && (
            <form onSubmit={handleRegistrarPago} className="space-y-3 pt-2 text-xs">
              <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  {modalPago.codigo_pedido} — {modalPago.nombre_distribuidor}
                </div>
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-slate-600 dark:text-slate-400">
                    Total: Bs. {Number(modalPago.monto_total || 0).toFixed(2)}
                  </span>
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    Saldo pendiente: Bs. {Number(modalPago.saldo_pendiente ?? Math.max(Number(modalPago.monto_total || 0) - Number(modalPago.monto_pagado || 0), 0)).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Monto a Registrar (Bs) *
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={formPago.monto}
                    onChange={(e) => setFormPago((p) => ({ ...p, monto: e.target.value }))}
                    className="h-8 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Método de Pago
                  </label>
                  <select
                    value={formPago.metodo_pago}
                    onChange={(e) => setFormPago((p) => ({ ...p, metodo_pago: e.target.value }))}
                    className="w-full h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="QR / Transferencia">QR / Transferencia</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Depósito Bancario">Depósito Bancario</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  N° Referencia / Comprobante
                </label>
                <Input
                  value={formPago.numero_referencia}
                  onChange={(e) => setFormPago((p) => ({ ...p, numero_referencia: e.target.value }))}
                  placeholder="Ej. TRF-982341 / Boleta Banco Unión"
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Observación
                </label>
                <Input
                  value={formPago.observacion}
                  onChange={(e) => setFormPago((p) => ({ ...p, observacion: e.target.value }))}
                  placeholder="Ej. Cuota 1 de 2, depósito confirmado"
                  className="h-8 text-xs"
                />
              </div>

              <p className="text-[11px] text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded p-2">
                Este ingreso se registrará automáticamente en el módulo de Caja con trazabilidad del despacho externo.
              </p>

              <ActionButton
                type="submit"
                variant="brand"
                cargando={registrandoPago}
                className="w-full justify-center h-8"
              >
                {registrandoPago ? "Registrando Pago..." : "Confirmar Pago en Caja"}
              </ActionButton>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Subir Boleta */}
      <Dialog open={!!modalBoleta} onOpenChange={() => !subiendoBoleta && setModalBoleta(null)}>
        <DialogContent className="w-full sm:max-w-md rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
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
            <FileUploadField
              etiqueta="Comprobante de depósito"
              accept="image/*,.pdf"
              disabled={subiendoBoleta}
              placeholder="Haz clic o arrastra la imagen o PDF de la boleta"
              onSeleccionar={handleSubirBoleta}
            />
            {subiendoBoleta && (
              <p className="text-xs text-[#157A9E] dark:text-[#38BDF8] font-medium">
                Subiendo comprobante...
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
