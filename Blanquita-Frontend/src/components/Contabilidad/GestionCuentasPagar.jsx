import React, { useState, useEffect } from "react";
import {
  Layers,
  Plus,
  PlusCircle,
  Search,
  CreditCard,
  Eye,
  CornerDownLeft,
  FileSpreadsheet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  PageHeader,
  PaginacionTabla,
  FiltroEstadoPills,
  StatusBadge,
} from "@/components/common";
import { SkeletonRows } from "@/components/common/LoadingStates";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ObtenerCuentasPagar,
  ObtenerKpisCxP,
  ObtenerProveedoresContabilidad,
  ObtenerCuentaPagarDetalle,
  CrearCuentaPagar,
  RegistrarPagoCxP,
  RegistrarDevolucionCxP,
} from "@/services/Contabilidad/cuentasPagarService";
import { ObtenerCuentasBancarias } from "@/services/Contabilidad/tesoreriaService";
import ModalImportarExcel from "./ModalImportarExcel";
import ModalCuentasBancarias from "./ModalCuentasBancarias";
import { ImportarProveedores } from "@/services/Contabilidad/importacionService";
import { cache, invalidateContabilidad } from "@/lib/cacheService";
import { esUsuarioGeneral } from "@/lib/sucursalContext";
import AvisoAccesoCorporativo from "@/components/common/AvisoAccesoCorporativo";

export default function GestionCuentasPagar({ usuario }) {
  const esMulti = esUsuarioGeneral(usuario) || Boolean(usuario?.IsAdmin || usuario?.is_admin);

  const [cuentas, setCuentas] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [bancos, setBancos] = useState([]);
  const [cargando, setCargando] = useState(true);

  // KPIs del servidor
  const [kpis, setKpis] = useState({
    TotalDeuda: 0,
    TotalCuentas: 0,
    FacturasPendientes: 0,
    FacturasVencidas: 0,
    ProveedoresConDeuda: 0,
    TotalProveedores: 0,
  });

  // Paginación y Filtros de Servidor
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [pagina, setPagina] = useState(1);
  const [limite, setLimite] = useState(10);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Modales
  const [modalFacturaOpen, setModalFacturaOpen] = useState(false);
  const [modalPagoOpen, setModalPagoOpen] = useState(false);
  const [modalDevolucionOpen, setModalDevolucionOpen] = useState(false);
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [modalBancosOpen, setModalBancosOpen] = useState(false);
  const [cuentaSeleccionada, setCuentaSeleccionada] = useState(null);
  const [detalleCuenta, setDetalleCuenta] = useState(null);

  // Formulario Factura / Cuenta por Pagar
  const [formFactura, setFormFactura] = useState({
    id_proveedor: "",
    numero_factura: "",
    concepto: "",
    monto_total: "",
    fecha_emision: new Date().toISOString().split("T")[0],
    fecha_vencimiento: "",
    dias_credito: "30",
    observaciones: "",
    // Insumo principal
    descripcion_insumo: "Bobinas de Papel Kraft",
    cantidad: "1",
    unidad_medida: "Tn",
    costo_unitario: "",
  });
  const [guardandoFactura, setGuardandoFactura] = useState(false);

  // Formulario Pago
  const [formPago, setFormPago] = useState({
    id_cuenta_pagar: "",
    monto_pago: "",
    id_cuenta_bancaria: "",
    numero_cheque_transferencia: "",
    metodo_pago: "Transferencia Bancaria",
    observaciones: "",
  });
  const [guardandoPago, setGuardandoPago] = useState(false);

  // Formulario Devolución
  const [formDev, setFormDev] = useState({
    id_cuenta_pagar: "",
    monto_compensado: "",
    motivo: "",
    numero_nota_credito: "",
  });
  const [guardandoDev, setGuardandoDev] = useState(false);

  useEffect(() => {
    if (!esMulti) {
      setCargando(false);
      return;
    }
    cargarDatos();
  }, [pagina, limite, filtroEstado, esMulti]);

  // Debounce para búsqueda
  useEffect(() => {
    if (!esMulti) return;
    const timer = setTimeout(() => {
      cargarDatos();
    }, 350);
    return () => clearTimeout(timer);
  }, [busqueda, esMulti]);

  if (!esMulti) {
    return <AvisoAccesoCorporativo modulo="Cuentas por Pagar (CxP Proveedores)" usuario={usuario} />;
  }

  const cargarDatos = async () => {
    try {
      setCargando(true);

      let provsData = cache.get("contabilidad:proveedoresCxP");
      let bancosData = cache.get("contabilidad:cuentasBancarias");

      const peticiones = [
        ObtenerKpisCxP().catch(() => null),
        ObtenerCuentasPagar({
          page: pagina,
          limit: limite,
          estado: filtroEstado !== "TODOS" ? filtroEstado : null,
          busqueda: busqueda.trim(),
        }),
      ];

      if (!provsData) peticiones.push(ObtenerProveedoresContabilidad().catch(() => []));
      if (!bancosData) peticiones.push(ObtenerCuentasBancarias().catch(() => []));

      const resultados = await Promise.all(peticiones);
      const kpisRes = resultados[0];
      const cuentasRes = resultados[1];

      let idx = 2;
      if (!provsData) {
        const pRes = resultados[idx++];
        provsData = Array.isArray(pRes) ? pRes : pRes?.items || [];
        cache.set("contabilidad:proveedoresCxP", provsData, 300);
      }
      if (!bancosData) {
        const bRes = resultados[idx++];
        bancosData = Array.isArray(bRes) ? bRes : bRes?.items || [];
        cache.set("contabilidad:cuentasBancarias", bancosData, 300);
      }

      if (kpisRes) setKpis(kpisRes);

      const items = Array.isArray(cuentasRes) ? cuentasRes : (cuentasRes?.items || []);
      setCuentas(items);
      setTotalRegistros(cuentasRes?.total != null ? cuentasRes.total : items.length);
      setTotalPaginas(cuentasRes?.total_paginas || 1);

      setProveedores(provsData);
      setBancos(bancosData);
    } catch (err) {
      toast.error("Error al cargar cuentas por pagar: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  const verDetalle = async (c) => {
    setCuentaSeleccionada(c);
    try {
      const det = await ObtenerCuentaPagarDetalle(c.IdCuentaPagar);
      setDetalleCuenta(det);
      setModalDetalleOpen(true);
    } catch (err) {
      toast.error("Error al cargar detalle: " + err.message);
    }
  };

  const abrirModalPago = (c = null) => {
    if (c) {
      setCuentaSeleccionada(c);
      setFormPago({
        id_cuenta_pagar: c.IdCuentaPagar.toString(),
        monto_pago: c.SaldoPendiente.toString(),
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_cheque_transferencia: "",
        metodo_pago: "Transferencia Bancaria",
        observaciones: "",
      });
    } else {
      setCuentaSeleccionada(null);
      setFormPago({
        id_cuenta_pagar: "",
        monto_pago: "",
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_cheque_transferencia: "",
        metodo_pago: "Transferencia Bancaria",
        observaciones: "",
      });
    }
    setModalPagoOpen(true);
  };

  const abrirModalDevolucion = (c) => {
    setCuentaSeleccionada(c);
    setFormDev({
      id_cuenta_pagar: c.IdCuentaPagar.toString(),
      monto_compensado: "",
      motivo: "",
      numero_nota_credito: "",
    });
    setModalDevolucionOpen(true);
  };

  const handleCrearFactura = async (e) => {
    e.preventDefault();
    const idProv = parseInt(formFactura.id_proveedor, 10);
    const monto = parseFloat(formFactura.monto_total);

    if (isNaN(idProv)) {
      toast.error("Seleccione un proveedor");
      return;
    }
    if (!formFactura.numero_factura.trim() || isNaN(monto) || monto <= 0) {
      toast.error("Complete el número de factura y un monto válido");
      return;
    }

    try {
      setGuardandoFactura(true);
      await CrearCuentaPagar({
        id_proveedor: idProv,
        numero_factura: formFactura.numero_factura.trim(),
        concepto: formFactura.concepto.trim() || "Compra de Materia Prima / Insumos",
        monto_total: monto,
        fecha_emision: formFactura.fecha_emision || null,
        fecha_vencimiento: formFactura.fecha_vencimiento || null,
        dias_credito: parseInt(formFactura.dias_credito, 10) || 30,
        observaciones: formFactura.observaciones.trim() || null,
        insumos: [
          {
            descripcion_insumo: formFactura.descripcion_insumo,
            cantidad: parseFloat(formFactura.cantidad) || 1,
            unidad_medida: formFactura.unidad_medida,
            costo_unitario: parseFloat(formFactura.costo_unitario) || monto,
            subtotal: monto,
          },
        ],
      });

      toast.success("¡Cuenta por pagar y factura registrada!");
      invalidateContabilidad();
      setModalFacturaOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al registrar factura");
    } finally {
      setGuardandoFactura(false);
    }
  };

  const handleRegistrarPago = async (e) => {
    e.preventDefault();
    const idCta = parseInt(formPago.id_cuenta_pagar, 10);
    const monto = parseFloat(formPago.monto_pago);

    if (isNaN(idCta) || isNaN(monto) || monto <= 0) {
      toast.error("Seleccione una cuenta e ingrese un monto válido");
      return;
    }

    try {
      setGuardandoPago(true);
      await RegistrarPagoCxP({
        id_cuenta_pagar: idCta,
        monto_pago: monto,
        id_cuenta_bancaria: formPago.id_cuenta_bancaria ? parseInt(formPago.id_cuenta_bancaria, 10) : null,
        numero_cheque_transferencia: formPago.numero_cheque_transferencia.trim() || null,
        metodo_pago: formPago.metodo_pago,
        observaciones: formPago.observaciones.trim() || null,
      });

      toast.success("¡Pago a proveedor registrado exitosamente!");
      invalidateContabilidad();
      setModalPagoOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al registrar pago");
    } finally {
      setGuardandoPago(false);
    }
  };

  const handleRegistrarDevolucion = async (e) => {
    e.preventDefault();
    const idCta = parseInt(formDev.id_cuenta_pagar, 10);
    const monto = parseFloat(formDev.monto_compensado);

    if (isNaN(idCta) || isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto de compensación válido");
      return;
    }
    if (!formDev.motivo.trim()) {
      toast.error("Indique el motivo de la devolución de material");
      return;
    }

    try {
      setGuardandoDev(true);
      await RegistrarDevolucionCxP({
        id_cuenta_pagar: idCta,
        monto_compensado: monto,
        motivo: formDev.motivo.trim(),
        numero_nota_credito: formDev.numero_nota_credito.trim() || null,
      });

      toast.success("¡Devolución y reducción de saldo procesada!");
      invalidateContabilidad();
      setModalDevolucionOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al registrar devolución");
    } finally {
      setGuardandoDev(false);
    }
  };

  // Totales desde KPIs del servidor
  const totalDeudaProveedores = kpis.TotalDeuda || 0;
  const facturasVencidas = kpis.FacturasVencidas || 0;
  const totalProveedores = kpis.TotalProveedores || proveedores.length;

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Cuentas por Pagar"
        icono={Layers}
        mostrarFiltro={false}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setModalImportarOpen(true)}
            className="flex items-center gap-1.5 font-medium"
            title="Importar cuentas de proveedores e insumos desde Excel"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
            <span>Importar Excel</span>
          </Button>
          <Button
            type="button"
            variant="brand"
            onClick={() => setModalFacturaOpen(true)}
            className="flex items-center gap-1.5 font-medium"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            <span>Nueva Factura</span>
          </Button>
          <Button
            type="button"
            onClick={() => abrirModalPago()}
            variant="outline"
            className="flex items-center gap-1.5 font-medium"
          >
            <CreditCard className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
            <span>Registrar Pago</span>
          </Button>
        </div>
      </PageHeader>

      {/* Tarjetas Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Total Deuda a Proveedores
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            Bs. {totalDeudaProveedores.toLocaleString("es-BO", { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">Insumos y materias primas al crédito</span>
        </div>

        <div className="bg-[#FEF2F2] dark:bg-[#450A0A] p-3.5 rounded border border-[#FCA5A5] dark:border-[#991B1B] flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-[#B91C1C] dark:text-[#F87171] uppercase tracking-wider">
            Facturas Vencidas
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171] mt-2">
            {facturasVencidas} facturas
          </div>
          <span className="text-[11px] text-[#B91C1C] dark:text-[#F87171] font-medium mt-0.5 block">Cancelación prioritaria requerida</span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Proveedores Activos
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {totalProveedores} empresas
          </div>
          <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">Vinto, Derqui, Multiflex, Colmaflex...</span>
        </div>
      </div>

      {/* Tabla de Facturas por Pagar */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative flex-1 sm:w-80 w-full">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-500 dark:text-slate-400" />
            <Input
              placeholder="Buscar proveedor, N° factura o concepto..."
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setPagina(1);
              }}
              className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
            />
          </div>

          <FiltroEstadoPills
            opciones={[
              { id: "TODOS", label: "Todos" },
              { id: "Pendiente", label: "Pendiente" },
              { id: "Parcial", label: "Parcial" },
              { id: "Pagada", label: "Pagada" },
            ]}
            valorSeleccionado={filtroEstado}
            alSeleccionar={(val) => {
              setFiltroEstado(val);
              setPagina(1);
            }}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2">Proveedor</th>
                <th className="px-3 py-2">N° Factura</th>
                <th className="px-3 py-2">Concepto / Insumo</th>
                <th className="px-3 py-2">Fecha Emisión</th>
                <th className="px-3 py-2">Vencimiento</th>
                <th className="px-3 py-2 text-right">Monto Original</th>
                <th className="px-3 py-2 text-right">Saldo Deudor</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                <SkeletonRows rows={5} cols={9} />
              ) : cuentas.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-8 text-center text-slate-600 dark:text-slate-400">
                    No se encontraron cuentas por pagar con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                cuentas.map((c) => (
                  <tr key={c.IdCuentaPagar} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                    <td className="px-3 py-2 text-xs">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">{c.NombreProveedor}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">{c.Ciudad || "Bolivia"}</div>
                    </td>
                    <td className="px-3 py-2 text-xs font-mono font-medium text-[#157A9E] dark:text-[#38BDF8]">
                      {c.NumeroFactura}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300 max-w-xs truncate" title={c.Concepto}>
                      {c.Concepto}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-400">
                      {c.FechaEmision ? new Date(c.FechaEmision).toLocaleDateString("es-BO") : "-"}
                    </td>
                    <td className="px-3 py-2 text-xs font-mono">
                      {c.FechaVencimiento ? (
                        <span className={c.EsVencida && Number(c.SaldoPendiente || 0) > 0 ? "text-[#B91C1C] dark:text-[#F87171] font-bold" : "text-slate-600 dark:text-slate-400"}>
                          {new Date(c.FechaVencimiento).toLocaleDateString("es-BO")}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      Bs. {Number(c.MontoTotal != null ? c.MontoTotal : (c.PrecioFacturado || 0)).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      <span className={Number(c.SaldoPendiente || 0) > 0 ? "text-[#B91C1C] dark:text-[#F87171]" : "text-[#15803D] dark:text-[#4ADE80]"}>
                        Bs. {Number(c.SaldoPendiente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-center">
                      <StatusBadge
                        estado={c.Estado}
                        variant={
                          c.Estado === "Pagada"
                            ? "success"
                            : c.Estado === "Parcial"
                              ? "info"
                              : "warning"
                        }
                        label={c.Estado}
                      />
                    </td>
                    <td className="px-3 py-2 text-xs text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => verDetalle(c)}
                          className="h-7 w-7 p-0 rounded text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          title="Ver detalle"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {Number(c.SaldoPendiente || 0) > 0 && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => abrirModalPago(c)}
                              className="h-7 px-2 text-[11px] rounded text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16] hover:bg-[#DCFCE7] dark:hover:bg-emerald-950 font-medium"
                              title="Pagar"
                            >
                              Pagar
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => abrirModalDevolucion(c)}
                              className="h-7 px-1.5 text-xs rounded text-[#B45309] dark:text-[#FBBF24] hover:bg-amber-50 dark:hover:bg-amber-950/70"
                              title="Compensar Devolución"
                            >
                              <CornerDownLeft className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación Estandarizada */}
        <PaginacionTabla
          paginaActual={pagina}
          totalPaginas={totalPaginas}
          totalItems={totalRegistros}
          pageSize={limite}
          indiceInicio={cuentas.length > 0 ? (pagina - 1) * limite + 1 : 0}
          indiceFin={Math.min(pagina * limite, totalRegistros)}
          puedeRetroceder={pagina > 1}
          puedeAvanzar={pagina < totalPaginas}
          cambiarPagina={(p) => setPagina(p)}
          cambiarPageSize={(nuevo) => {
            setLimite(Number(nuevo));
            setPagina(1);
          }}
        />
      </div>

      {/* MODAL REGISTRAR FACTURA PROVEEDOR */}
      {modalFacturaOpen && (
      <Dialog open={modalFacturaOpen} onOpenChange={setModalFacturaOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <PlusCircle className="h-4 w-4 text-[#1C96C5]" />
              Registrar Factura de Compra / Proveedor
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearFactura} className="space-y-3.5">
            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Proveedor de Materia Prima *
              </label>
              <select
                required
                value={formFactura.id_proveedor}
                onChange={(e) => setFormFactura({ ...formFactura, id_proveedor: e.target.value })}
                className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
              >
                <option value="">Seleccione Proveedor...</option>
                {proveedores.map((p) => (
                  <option key={p.IdProveedor} value={p.IdProveedor}>
                    {p.NombreEmpresa} ({p.Rubro || "Insumos"})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  N° Factura / Nota *
                </label>
                <Input
                  required
                  value={formFactura.numero_factura}
                  onChange={(e) => setFormFactura({ ...formFactura, numero_factura: e.target.value })}
                  placeholder="Ej: FAC-8492"
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Importe Total (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.10"
                  required
                  value={formFactura.monto_total}
                  onChange={(e) => setFormFactura({ ...formFactura, monto_total: e.target.value })}
                  placeholder="0.00"
                  className="font-mono tabular-nums text-right font-bold text-sm h-8 rounded border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Fecha Emisión
                </label>
                <Input
                  type="date"
                  value={formFactura.fecha_emision}
                  onChange={(e) => setFormFactura({ ...formFactura, fecha_emision: e.target.value })}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Fecha Vencimiento
                </label>
                <Input
                  type="date"
                  value={formFactura.fecha_vencimiento}
                  onChange={(e) => setFormFactura({ ...formFactura, fecha_vencimiento: e.target.value })}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Días Crédito
                </label>
                <Input
                  type="number"
                  value={formFactura.dias_credito}
                  onChange={(e) => setFormFactura({ ...formFactura, dias_credito: e.target.value })}
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono text-right"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Concepto / Insumo Principal
              </label>
              <Input
                value={formFactura.concepto}
                onChange={(e) => setFormFactura({ ...formFactura, concepto: e.target.value })}
                placeholder="Ej: Compra Bobina Papel Kraft 40gr"
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalFacturaOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
                Cancelar
              </Button>
              <Button type="submit" disabled={guardandoFactura} className="h-8 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium">
                {guardandoFactura ? "Guardando..." : "Registrar Cuenta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL REGISTRAR PAGO A PROVEEDOR */}
      {modalPagoOpen && (
      <Dialog open={modalPagoOpen} onOpenChange={setModalPagoOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <CreditCard className="h-4 w-4 text-[#15803D] dark:text-emerald-400" />
              Registrar Pago a Proveedor
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRegistrarPago} className="space-y-3.5">
            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Factura / Cuenta a Cancelar *
              </label>
              <select
                required
                value={formPago.id_cuenta_pagar}
                onChange={(e) => {
                  const id = e.target.value;
                  const c = cuentas.find((x) => x.IdCuentaPagar.toString() === id);
                  setFormPago({
                    ...formPago,
                    id_cuenta_pagar: id,
                    monto_pago: c ? c.SaldoPendiente.toString() : formPago.monto_pago,
                  });
                }}
                className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
              >
                <option value="">Seleccione Factura...</option>
                {cuentas
                  .filter((c) => Number(c.SaldoPendiente || 0) > 0)
                  .map((c) => (
                    <option key={c.IdCuentaPagar} value={c.IdCuentaPagar}>
                      {c.NombreProveedor} ({c.NumeroFactura}) - Saldo: Bs. {Number(c.SaldoPendiente || 0).toFixed(2)}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Monto a Pagar (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.10"
                  required
                  value={formPago.monto_pago}
                  onChange={(e) => setFormPago({ ...formPago, monto_pago: e.target.value })}
                  placeholder="0.00"
                  className="font-mono tabular-nums text-right font-bold text-sm h-8 rounded border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Banco Emisor *
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    required
                    value={formPago.id_cuenta_bancaria}
                    onChange={(e) => setFormPago({ ...formPago, id_cuenta_bancaria: e.target.value })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                  >
                    <option value="">Seleccione Cuenta...</option>
                    {bancos.map((b) => (
                      <option key={b.IdCuentaBancaria} value={b.IdCuentaBancaria}>
                        {b.NombreBanco} ({b.TipoMoneda})
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    onClick={() => setModalBancosOpen(true)}
                    title="Administrar cuentas bancarias"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  N° Cheque / Transferencia
                </label>
                <Input
                  value={formPago.numero_cheque_transferencia}
                  onChange={(e) => setFormPago({ ...formPago, numero_cheque_transferencia: e.target.value })}
                  placeholder="Ej: TRF-9120"
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Medio de Pago
                </label>
                <select
                  value={formPago.metodo_pago}
                  onChange={(e) => setFormPago({ ...formPago, metodo_pago: e.target.value })}
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                >
                  <option value="Transferencia Bancaria">Transferencia</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Efectivo">Efectivo</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Observaciones del Pago
              </label>
              <Textarea
                rows={2}
                value={formPago.observaciones}
                onChange={(e) => setFormPago({ ...formPago, observaciones: e.target.value })}
                placeholder="Cancelación según orden de compra, cheque Banco Unión..."
                className="text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalPagoOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
                Cancelar
              </Button>
              <Button type="submit" disabled={guardandoPago} className="h-8 rounded bg-[#15803D] hover:bg-[#166534] text-white text-xs font-medium">
                {guardandoPago ? "Registrando..." : "Confirmar Pago"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL REGISTRAR DEVOLUCIÓN / COMPENSACIÓN */}
      {modalDevolucionOpen && (
      <Dialog open={modalDevolucionOpen} onOpenChange={setModalDevolucionOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <CornerDownLeft className="h-4 w-4 text-[#B45309] dark:text-amber-300" />
              Devolución de Material / Compensación
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRegistrarDevolucion} className="space-y-3.5">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded text-xs space-y-1">
              <div><strong className="text-slate-700 dark:text-slate-300">Proveedor:</strong> {cuentaSeleccionada?.NombreProveedor}</div>
              <div><strong className="text-slate-700 dark:text-slate-300">Factura:</strong> <span className="font-mono">{cuentaSeleccionada?.NumeroFactura}</span></div>
              <div><strong className="text-slate-700 dark:text-slate-300">Saldo Pendiente:</strong> <span className="font-mono font-bold text-[#B91C1C]">Bs. {Number(cuentaSeleccionada?.SaldoPendiente || 0).toFixed(2)}</span></div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Monto a Descontar (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.10"
                  required
                  value={formDev.monto_compensado}
                  onChange={(e) => setFormDev({ ...formDev, monto_compensado: e.target.value })}
                  placeholder="0.00"
                  className="font-mono tabular-nums text-right font-bold text-sm h-8 rounded border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  N° Nota de Crédito
                </label>
                <Input
                  value={formDev.numero_nota_credito}
                  onChange={(e) => setFormDev({ ...formDev, numero_nota_credito: e.target.value })}
                  placeholder="Ej: NC-0045"
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Motivo de Devolución *
              </label>
              <Textarea
                rows={2}
                required
                value={formDev.motivo}
                onChange={(e) => setFormDev({ ...formDev, motivo: e.target.value })}
                placeholder="Bobina de papel húmeda en transporte, polietileno defectuoso..."
                className="text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalDevolucionOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
                Cancelar
              </Button>
              <Button type="submit" disabled={guardandoDev} className="h-8 rounded bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-medium">
                {guardandoDev ? "Procesando..." : "Aplicar Compensación"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL IMPORTAR EXCEL */}
      <ModalImportarExcel
        abierto={modalImportarOpen}
        onCerrar={() => setModalImportarOpen(false)}
        titulo="Importar Cuentas por Pagar (Proveedores)"
        descripcion="Sube tu archivo Excel o procesa el archivo oficial predeterminado para registrar compras a proveedores, pesos y pagos."
        archivoPredeterminadoNombre="CUENTAS PROVEEDOR 2025-2026.xlsx"
        onImportar={ImportarProveedores}
        onCompletado={async () => {
          await cargarDatos();
        }}
      />

      {/* MODAL DETALLE DE LA CUENTA */}
      {modalDetalleOpen && (
      <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <Eye className="h-4 w-4 text-[#1C96C5]" />
              Detalle Factura: {detalleCuenta?.NumeroFactura || cuentaSeleccionada?.NumeroFactura}
            </DialogTitle>
          </DialogHeader>

          {detalleCuenta && (
            <div className="space-y-4 pt-1">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Proveedor:</span> <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleCuenta.Proveedor?.NombreEmpresa}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">NIT:</span> <span className="font-mono text-slate-700 dark:text-slate-300">{detalleCuenta.Proveedor?.NIT || "-"}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Concepto:</span> <span className="text-slate-800 dark:text-slate-200">{detalleCuenta.Concepto}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Monto Total:</span> <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">Bs. {Number(detalleCuenta.MontoTotal || detalleCuenta.PrecioFacturado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Saldo Pendiente:</span> <span className="font-mono tabular-nums font-bold text-[#B91C1C] dark:text-[#F87171]">Bs. {Number(detalleCuenta.SaldoPendiente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Estado:</span> <StatusBadge estado={detalleCuenta.Estado} variant={detalleCuenta.Estado === "Pagada" ? "success" : detalleCuenta.Estado === "Parcial" ? "info" : "warning"} label={detalleCuenta.Estado} /></div>
              </div>

              {/* Pagos Realizados */}
              <div>
                <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                  Historial de Pagos Realizados
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2">Fecha</th>
                          <th className="px-3 py-2">N° Operación</th>
                          <th className="px-3 py-2">Medio</th>
                          <th className="px-3 py-2 text-right">Monto Pagado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {detalleCuenta.Pagos && detalleCuenta.Pagos.length > 0 ? (
                          detalleCuenta.Pagos.map((p) => (
                            <tr key={p.IdPago} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                              <td className="px-3 py-2 text-xs font-mono">{new Date(p.FechaPago).toLocaleDateString("es-BO")}</td>
                              <td className="px-3 py-2 text-xs font-mono font-medium text-slate-800 dark:text-slate-200">{p.NumeroChequeTransferencia || "-"}</td>
                              <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">{p.MetodoPago}</td>
                              <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-[#15803D] dark:text-[#4ADE80]">
                                Bs. {Number(p.MontoPago || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="4" className="py-4 text-center text-slate-600 dark:text-slate-400">
                              No se registran pagos realizados aún.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setModalDetalleOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      )}

      <ModalCuentasBancarias
        open={modalBancosOpen}
        onOpenChange={setModalBancosOpen}
        onActualizado={async () => {
          const res = await ObtenerCuentasBancarias(true).catch(() => []);
          const lista = Array.isArray(res) ? res : res?.items || [];
          setBancos(lista);
          cache.set("contabilidad:cuentasBancarias", lista, 300);
        }}
      />
    </div>
  );
}
