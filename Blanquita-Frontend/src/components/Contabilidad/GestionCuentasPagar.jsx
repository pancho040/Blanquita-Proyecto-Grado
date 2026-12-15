import React, { useState, useEffect, useCallback } from "react";
import {
  Layers,
  Plus,
  PlusCircle,
  Search,
  CreditCard,
  Eye,
  CornerDownLeft,
  FileSpreadsheet,
  X,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  PageHeader,
  BranchFilter,
  PaginacionTabla,
  FiltroEstadoPills,
  StatusBadge,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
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
import { ObtenerEmpleados } from "@/services/RRHH/RRHHService";
import ModalImportarExcel from "./ModalImportarExcel";
import ModalCuentasBancarias from "./ModalCuentasBancarias";
import { ImportarProveedores } from "@/services/Contabilidad/importacionService";
import { cache, invalidateContabilidad } from "@/lib/cacheService";
import { esUsuarioGeneral } from "@/lib/sucursalContext";
import AvisoAccesoCorporativo from "@/components/common/AvisoAccesoCorporativo";

export default function GestionCuentasPagar({ usuario }) {
  const esMulti = esUsuarioGeneral(usuario) || Boolean(usuario?.IsAdmin || usuario?.is_admin);
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    sucursales,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [cuentas, setCuentas] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [usuariosFiltro, setUsuariosFiltro] = useState([]);
  const [bancos, setBancos] = useState([]);
  const [cargando, setCargando] = useState(true);

  const [kpis, setKpis] = useState({
    TotalDeuda: 0,
    TotalCuentas: 0,
    FacturasPendientes: 0,
    FacturasVencidas: 0,
    ProveedoresConDeuda: 0,
    TotalProveedores: 0,
  });

  // Filtros completos
  const [busqueda, setBusqueda] = useState("");
  const [filtroProveedor, setFiltroProveedor] = useState("TODOS");
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [filtroUsuario, setFiltroUsuario] = useState("TODOS");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  // Paginación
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

  // Formulario Factura
  const [formFactura, setFormFactura] = useState({
    id_proveedor: "",
    numero_factura: "",
    concepto: "",
    monto_total: "",
    fecha_emision: new Date().toISOString().split("T")[0],
    fecha_vencimiento: "",
    dias_credito: "30",
    observaciones: "",
    descripcion_insumo: "Bobinas de Papel Kraft",
    cantidad: "1",
    unidad_medida: "Tn",
    costo_unitario: "",
  });
  const [guardandoFactura, setGuardandoFactura] = useState(false);

  // Formulario Pago (Pago Total Al Contado vs Pago por Cuota / Parcial)
  const [modalidadPago, setModalidadPago] = useState("TOTAL"); // "TOTAL" | "PARCIAL"
  const [formPago, setFormPago] = useState({
    id_cuenta_pagar: "",
    monto_pago: "",
    id_cuenta_bancaria: "",
    numero_cheque_transferencia: "",
    metodo_pago: "Efectivo",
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

  const hayFiltrosActivos = Boolean(
    busqueda.trim() ||
      filtroProveedor !== "TODOS" ||
      filtroEstado !== "TODOS" ||
      filtroUsuario !== "TODOS" ||
      fechaDesde ||
      fechaHasta
  );

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltroProveedor("TODOS");
    setFiltroEstado("TODOS");
    setFiltroUsuario("TODOS");
    setFechaDesde("");
    setFechaHasta("");
    setPagina(1);
  };

  const cargarDatos = useCallback(async () => {
    if (!esMulti) {
      setCargando(false);
      return;
    }
    try {
      setCargando(true);
      const sid = sucursal && sucursal !== "todas" ? Number(sucursal) : null;

      let provsData = cache.get("contabilidad:proveedoresCxP");
      let bancosData = cache.get("contabilidad:cuentasBancarias");
      let usuariosData = cache.get("contabilidad:usuariosCxP");

      const peticiones = [
        ObtenerKpisCxP().catch(() => null),
        ObtenerCuentasPagar({
          page: pagina,
          limit: limite,
          idProveedor: filtroProveedor !== "TODOS" ? Number(filtroProveedor) : null,
          estado: filtroEstado !== "TODOS" && filtroEstado !== "Vencida" ? filtroEstado : null,
          soloVencidas: filtroEstado === "Vencida",
          idUsuario: filtroUsuario !== "TODOS" ? Number(filtroUsuario) : null,
          fechaDesde: fechaDesde || null,
          fechaHasta: fechaHasta || null,
          idSucursal: sid,
          busqueda: busqueda.trim(),
        }),
      ];

      if (!provsData) peticiones.push(ObtenerProveedoresContabilidad().catch(() => []));
      if (!bancosData) peticiones.push(ObtenerCuentasBancarias().catch(() => []));
      if (!usuariosData) peticiones.push(ObtenerEmpleados("", "", true, null).catch(() => []));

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
      if (!usuariosData) {
        const uRes = resultados[idx++];
        usuariosData = Array.isArray(uRes) ? uRes : uRes?.items || [];
        cache.set("contabilidad:usuariosCxP", usuariosData, 300);
      }

      if (kpisRes) setKpis(kpisRes);

      const items = Array.isArray(cuentasRes) ? cuentasRes : cuentasRes?.items || [];
      setCuentas(items);
      setTotalRegistros(cuentasRes?.total != null ? cuentasRes.total : items.length);
      setTotalPaginas(cuentasRes?.total_paginas || 1);

      setProveedores(provsData);
      setBancos(bancosData);
      setUsuariosFiltro(usuariosData);
    } catch {
      toast.error("No se pudieron cargar las cuentas por pagar. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargando(false);
    }
  }, [esMulti, pagina, limite, filtroProveedor, filtroEstado, filtroUsuario, fechaDesde, fechaHasta, sucursal, busqueda]);

  useEffect(() => {
    const timer = setTimeout(() => {
      cargarDatos();
    }, 220);
    return () => clearTimeout(timer);
  }, [cargarDatos]);

  if (!esMulti) {
    return <AvisoAccesoCorporativo modulo="Cuentas por Pagar (CxP Proveedores)" usuario={usuario} />;
  }

  const verDetalle = async (c) => {
    setCuentaSeleccionada(c);
    try {
      const det = await ObtenerCuentaPagarDetalle(c.IdCuentaPagar);
      setDetalleCuenta(det);
      setModalDetalleOpen(true);
    } catch {
      toast.error("No se pudo cargar el detalle de la factura.");
    }
  };

  const abrirModalPago = (c = null) => {
    setModalidadPago("TOTAL");
    if (c) {
      setCuentaSeleccionada(c);
      setFormPago({
        id_cuenta_pagar: c.IdCuentaPagar.toString(),
        monto_pago: Number(c.SaldoPendiente || 0).toFixed(2),
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_cheque_transferencia: "",
        metodo_pago: "Efectivo",
        observaciones: "",
      });
    } else {
      setCuentaSeleccionada(null);
      setFormPago({
        id_cuenta_pagar: "",
        monto_pago: "",
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_cheque_transferencia: "",
        metodo_pago: "Efectivo",
        observaciones: "",
      });
    }
    setModalPagoOpen(true);
  };

  const cambiarModalidadPago = (modo) => {
    setModalidadPago(modo);
    const cta =
      cuentas.find((x) => String(x.IdCuentaPagar) === String(formPago.id_cuenta_pagar)) ||
      cuentaSeleccionada;
    if (modo === "TOTAL" && cta) {
      setFormPago((prev) => ({
        ...prev,
        monto_pago: Number(cta.SaldoPendiente || 0).toFixed(2),
      }));
    } else if (modo === "PARCIAL") {
      setFormPago((prev) => ({ ...prev, monto_pago: "" }));
    }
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
      toast.error("Selecciona un proveedor.");
      return;
    }
    if (!formFactura.numero_factura.trim() || isNaN(monto) || monto <= 0) {
      toast.error("Completa el número de factura y un monto válido.");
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

      toast.success("Factura y cuenta por pagar registradas correctamente.");
      invalidateContabilidad();
      setModalFacturaOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo guardar la factura. Intenta nuevamente.");
    } finally {
      setGuardandoFactura(false);
    }
  };

  const handleRegistrarPago = async (e) => {
    e.preventDefault();
    const idCta = parseInt(formPago.id_cuenta_pagar, 10);
    const monto = parseFloat(formPago.monto_pago);

    if (isNaN(idCta) || isNaN(monto) || monto <= 0) {
      toast.error("Selecciona una cuenta e ingresa un monto válido mayor a 0.");
      return;
    }
    const esQR = formPago.metodo_pago === "QR / Transferencia";
    if (esQR && !formPago.id_cuenta_bancaria) {
      toast.error("Selecciona la cuenta bancaria emisora para pagos por QR / Transferencia.");
      return;
    }

    try {
      setGuardandoPago(true);
      await RegistrarPagoCxP({
        id_cuenta_pagar: idCta,
        monto_pago: monto,
        tipo_pago: modalidadPago === "TOTAL" ? "CONTADO" : "CUOTA",
        es_pago_total: modalidadPago === "TOTAL",
        id_cuenta_bancaria: esQR && formPago.id_cuenta_bancaria ? parseInt(formPago.id_cuenta_bancaria, 10) : null,
        numero_cheque_transferencia: formPago.numero_cheque_transferencia.trim() || null,
        metodo_pago: formPago.metodo_pago,
        observaciones:
          formPago.observaciones.trim() ||
          (modalidadPago === "TOTAL" ? "Cancelación total al contado" : "Pago parcial / cuota"),
      });

      toast.success("Pago a proveedor registrado correctamente como egreso en Caja.");
      invalidateContabilidad();
      setModalPagoOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo registrar el pago. Intenta nuevamente.");
    } finally {
      setGuardandoPago(false);
    }
  };

  const handleRegistrarDevolucion = async (e) => {
    e.preventDefault();
    const idCta = parseInt(formDev.id_cuenta_pagar, 10);
    const monto = parseFloat(formDev.monto_compensado);

    if (isNaN(idCta) || isNaN(monto) || monto <= 0) {
      toast.error("Ingresa un monto de compensación válido.");
      return;
    }
    if (!formDev.motivo.trim()) {
      toast.error("Indica el motivo de la devolución.");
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

      toast.success("Devolución y reducción de saldo procesada correctamente.");
      invalidateContabilidad();
      setModalDevolucionOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo registrar la devolución. Intenta nuevamente.");
    } finally {
      setGuardandoDev(false);
    }
  };

  const totalDeudaProveedores = kpis.TotalDeuda || 0;
  const facturasVencidas = kpis.FacturasVencidas || 0;
  const totalProveedores = kpis.TotalProveedores || proveedores.length;
  const cuentaActivaPago =
    cuentas.find((x) => String(x.IdCuentaPagar) === String(formPago.id_cuenta_pagar)) ||
    cuentaSeleccionada;

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Cuentas por Pagar"
        icono={Layers}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={(val) => {
              setSucursal(val);
              setPagina(1);
            }}
            sucursales={sucursalesPermitidas || sucursales}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setModalImportarOpen(true)}
            className="flex items-center gap-1.5 font-medium"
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
          <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
            Insumos y materias primas
          </span>
        </div>

        <div className="bg-[#FEF2F2] dark:bg-[#450A0A] p-3.5 rounded border border-[#FCA5A5] dark:border-[#991B1B] flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-[#B91C1C] dark:text-[#F87171] uppercase tracking-wider">
            Facturas Vencidas
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171] mt-2">
            {facturasVencidas} facturas
          </div>
          <span className="text-[11px] text-[#B91C1C] dark:text-[#F87171] font-medium mt-0.5 block">
            Cancelación prioritaria requerida
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
            Proveedores Activos
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {totalProveedores} empresas
          </div>
          <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
            Cartera de proveedores
          </span>
        </div>
      </div>

      {/* Tabla + Barra Completa de Filtros */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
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
                { id: "Vencida", label: "Vencida" },
              ]}
              valorSeleccionado={filtroEstado}
              alSeleccionar={(val) => {
                setFiltroEstado(val);
                setPagina(1);
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
            <select
              aria-label="Filtrar por proveedor"
              value={filtroProveedor}
              onChange={(e) => {
                setFiltroProveedor(e.target.value);
                setPagina(1);
              }}
              className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            >
              <option value="TODOS">Todos los proveedores</option>
              {proveedores.map((p) => (
                <option key={p.IdProveedor} value={String(p.IdProveedor)}>
                  {p.NombreEmpresa || p.NombreProveedor}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por usuario"
              value={filtroUsuario}
              onChange={(e) => {
                setFiltroUsuario(e.target.value);
                setPagina(1);
              }}
              className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            >
              <option value="TODOS">Todos los usuarios</option>
              {usuariosFiltro.map((u) => {
                const idU = u.IdUsuario ?? u.id;
                const nombre =
                  u.NombreCompleto ||
                  [u.PrimerNombre, u.ApellidoPaterno].filter(Boolean).join(" ") ||
                  `Usuario #${idU}`;
                return (
                  <option key={idU} value={String(idU)}>
                    {nombre}
                  </option>
                );
              })}
            </select>

            <input
              type="date"
              aria-label="Fecha desde"
              value={fechaDesde}
              onChange={(e) => {
                setFechaDesde(e.target.value);
                setPagina(1);
              }}
              className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            />

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Fecha hasta"
                value={fechaHasta}
                onChange={(e) => {
                  setFechaHasta(e.target.value);
                  setPagina(1);
                }}
                className="h-8 w-full min-w-0 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
              />
              {hayFiltrosActivos && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={limpiarFiltros}
                  className="h-8 w-8 p-0 shrink-0"
                  title="Limpiar filtros"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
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
                      <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                        {c.NombreProveedor}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">
                        {c.Ciudad || "Bolivia"}
                      </div>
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
                      Bs. {Number(c.MontoTotal != null ? c.MontoTotal : c.PrecioFacturado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      <span className={Number(c.SaldoPendiente || 0) > 0 ? "text-[#B91C1C] dark:text-[#F87171]" : "text-[#15803D] dark:text-[#4ADE80]"}>
                        Bs. {Number(c.SaldoPendiente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-center">
                      <StatusBadge
                        estado={c.Estado}
                        variant={c.Estado === "Pagada" ? "success" : c.Estado === "Parcial" ? "info" : "warning"}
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
                          className="h-7 w-7 p-0 rounded text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                              className="h-7 px-2 text-[11px] rounded text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16] hover:bg-[#DCFCE7] font-medium"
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
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                >
                  <option value="">Seleccione Proveedor...</option>
                  {proveedores.map((p) => (
                    <option key={p.IdProveedor} value={p.IdProveedor}>
                      {p.NombreEmpresa || p.NombreProveedor} ({p.Rubro || "Insumos"})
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
                    className="font-mono tabular-nums text-right font-bold text-sm h-8"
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
                    className="text-xs h-8 font-mono"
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
                    className="text-xs h-8 font-mono"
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
                    className="text-xs h-8 font-mono text-right"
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
                  className="text-xs h-8"
                />
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalFacturaOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" variant="brand" disabled={guardandoFactura} className="h-8 rounded text-xs font-medium">
                  {guardandoFactura ? "Guardando..." : "Registrar Cuenta"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL PAGO A PROVEEDOR: PAGO TOTAL (AL CONTADO) VS PAGO POR CUOTA / PARCIAL */}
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
                    const c = cuentas.find((x) => String(x.IdCuentaPagar) === id);
                    setCuentaSeleccionada(c || null);
                    setFormPago({
                      ...formPago,
                      id_cuenta_pagar: id,
                      monto_pago:
                        modalidadPago === "TOTAL" && c
                          ? Number(c.SaldoPendiente || 0).toFixed(2)
                          : formPago.monto_pago,
                    });
                  }}
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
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

              {/* Selector Claro: Pago Total (Al Contado) vs Pago por Cuota / Parcial */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                  Modalidad de Pago *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => cambiarModalidadPago("TOTAL")}
                    className={`p-2.5 rounded border text-left transition-colors ${
                      modalidadPago === "TOTAL"
                        ? "bg-emerald-50 dark:bg-emerald-950/60 border-[#15803D] dark:border-emerald-600 text-emerald-900 dark:text-emerald-200"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div className="font-bold text-xs">Pago Total (Al Contado)</div>
                    <div className="text-[11px] opacity-80">
                      Cancela el saldo completo{cuentaActivaPago ? ` (Bs. ${Number(cuentaActivaPago.SaldoPendiente || 0).toFixed(2)})` : ""} de una vez
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => cambiarModalidadPago("PARCIAL")}
                    className={`p-2.5 rounded border text-left transition-colors ${
                      modalidadPago === "PARCIAL"
                        ? "bg-sky-50 dark:bg-sky-950/60 border-[#1C96C5] dark:border-sky-600 text-sky-900 dark:text-sky-200"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <div className="font-bold text-xs">Pago por Cuota / Parcial</div>
                    <div className="text-[11px] opacity-80">
                      Abona una cuota o monto parcial al saldo pendiente
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Monto a Pagar (Bs.) *
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.10"
                    required
                    readOnly={modalidadPago === "TOTAL" && Boolean(cuentaActivaPago)}
                    value={formPago.monto_pago}
                    onChange={(e) => setFormPago({ ...formPago, monto_pago: e.target.value })}
                    placeholder="0.00"
                    className="font-mono tabular-nums text-right font-bold text-sm h-8 rounded border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Método de Pago *
                  </label>
                  <div className="flex rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 h-8">
                    <button
                      type="button"
                      onClick={() => setFormPago({ ...formPago, metodo_pago: "Efectivo" })}
                      className={`flex-1 text-xs font-semibold rounded transition-colors ${
                        formPago.metodo_pago === "Efectivo"
                          ? "bg-[#15803D] text-white"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      Efectivo
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormPago({ ...formPago, metodo_pago: "QR / Transferencia" })}
                      className={`flex-1 text-xs font-semibold rounded transition-colors ${
                        formPago.metodo_pago === "QR / Transferencia"
                          ? "bg-[#1C96C5] text-white"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      QR / Transferencia
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {formPago.metodo_pago === "QR / Transferencia" && (
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                      Cuenta Bancaria Emisora *
                    </label>
                    <div className="flex items-center gap-1.5">
                      <select
                        required
                        value={formPago.id_cuenta_bancaria}
                        onChange={(e) => setFormPago({ ...formPago, id_cuenta_bancaria: e.target.value })}
                        className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                      >
                        <option value="">Seleccione Cuenta...</option>
                        {bancos.map((b) => (
                          <option key={b.IdCuentaBancaria} value={b.IdCuentaBancaria}>
                            {b.NombreBanco} ({b.TipoMoneda || b.Moneda || "BOB"})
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
                )}

                <div className={formPago.metodo_pago === "Efectivo" ? "sm:col-span-2" : ""}>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    N° Comprobante / Referencia
                  </label>
                  <Input
                    value={formPago.numero_cheque_transferencia}
                    onChange={(e) => setFormPago({ ...formPago, numero_cheque_transferencia: e.target.value })}
                    placeholder="Ej: TRF-9120 o Recibo 405"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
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
                  placeholder="Detalle de cancelación, cuota o comprobante..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              {/* Indicación explícita de impacto automático en Caja */}
              <div className="p-2.5 rounded bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-900 dark:text-sky-200 flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
                <span>
                  Al confirmar, este pago se registrará automáticamente como <strong>egreso trazable en Caja</strong> (origen CxP).
                </span>
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalPagoOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" disabled={guardandoPago} className="h-8 rounded bg-[#15803D] hover:bg-[#166534] text-white text-xs font-medium border-0">
                  {guardandoPago ? "Registrando..." : "Confirmar Pago"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL REGISTRAR DEVOLUCIÓN */}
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
                <div><strong>Proveedor:</strong> {cuentaSeleccionada?.NombreProveedor}</div>
                <div><strong>Factura:</strong> <span className="font-mono">{cuentaSeleccionada?.NumeroFactura}</span></div>
                <div><strong>Saldo Pendiente:</strong> <span className="font-mono font-bold text-[#B91C1C]">Bs. {Number(cuentaSeleccionada?.SaldoPendiente || 0).toFixed(2)}</span></div>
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
                    className="font-mono tabular-nums text-right font-bold text-sm h-8"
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
                    className="text-xs h-8 font-mono"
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
                  placeholder="Motivo de compensación..."
                  className="text-xs"
                />
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalDevolucionOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" disabled={guardandoDev} className="h-8 rounded bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-medium border-0">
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
        tipoImportacion="proveedores"
        descripcion="Sube tu archivo Excel o procesa el archivo oficial predeterminado para registrar compras a proveedores y pagos."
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
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Proveedor:</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleCuenta.Proveedor?.NombreEmpresa}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">NIT:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">{detalleCuenta.Proveedor?.NIT || "-"}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Concepto:</span>
                    <span className="text-slate-800 dark:text-slate-200">{detalleCuenta.Concepto}</span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Monto Total:</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      Bs. {Number(detalleCuenta.MontoTotal || detalleCuenta.PrecioFacturado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Saldo Pendiente:</span>
                    <span className="font-mono tabular-nums font-bold text-[#B91C1C] dark:text-[#F87171]">
                      Bs. {Number(detalleCuenta.SaldoPendiente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">Estado:</span>
                    <StatusBadge
                      estado={detalleCuenta.Estado}
                      variant={detalleCuenta.Estado === "Pagada" ? "success" : detalleCuenta.Estado === "Parcial" ? "info" : "warning"}
                      label={detalleCuenta.Estado}
                    />
                  </div>
                </div>

                <div>
                  <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                    Historial de Pagos Realizados
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider">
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
                              <tr key={p.IdPago}>
                                <td className="px-3 py-2 font-mono">
                                  {new Date(p.FechaPago).toLocaleDateString("es-BO")}
                                </td>
                                <td className="px-3 py-2 font-mono font-medium">
                                  {p.NumeroChequeTransferencia || "-"}
                                </td>
                                <td className="px-3 py-2">{p.MetodoPago}</td>
                                <td className="px-3 py-2 text-right font-mono font-bold text-[#15803D] dark:text-[#4ADE80]">
                                  Bs. {Number(p.MontoPago || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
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
              <Button type="button" variant="outline" onClick={() => setModalDetalleOpen(false)} className="h-8 rounded text-xs">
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
