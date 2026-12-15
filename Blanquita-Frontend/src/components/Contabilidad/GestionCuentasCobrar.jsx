import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  PageHeader,
  BranchFilter,
  PaginacionTabla,
  FiltroEstadoPills,
  StatusBadge,
  SkeletonRow,
  SkeletonMetrics,
  FileUploadField,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  HandCoins,
  Plus,
  PlusCircle,
  Search,
  AlertTriangle,
  Building,
  Eye,
  FileText,
  ArrowDownLeft,
  ShieldAlert,
  MessageSquare,
  Printer,
  FileSpreadsheet,
  Ban,
  Calendar,
  X,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ObtenerCuentasCobrar,
  ObtenerCuentaCobrarDetalle,
  CrearCuentaCobrar,
  RegistrarAbonoDirectoCxC,
  ObtenerPlanPagosCxC,
  GenerarPlanPagosCxC,
  ObtenerCarteraResumen,
  ObtenerClientesCxC,
} from "@/services/Contabilidad/cuentasCobrarService";
import {
  ObtenerCuentasBancarias,
  SubirComprobanteCajaChica,
} from "@/services/Contabilidad/tesoreriaService";
import { ObtenerRepartidores } from "@/services/Logistica/RutaService";
import ModalImportarExcel from "./ModalImportarExcel";
import ModalCuentasBancarias from "./ModalCuentasBancarias";
import { ImportarCuentasCobrar } from "@/services/Contabilidad/importacionService";
import { cache, invalidateContabilidad } from "@/lib/cacheService";

export default function GestionCuentasCobrar({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    sucursales,
    nombreSucursalActual,
    esMultisede,
    cargando: cargandoAlcance,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [cuentas, setCuentas] = useState([]);
  const [resumen, setResumen] = useState(null);
  const [clientes, setClientes] = useState([]);
  const [choferes, setChoferes] = useState([]);
  const [bancos, setBancos] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Filtros completos
  const [busqueda, setBusqueda] = useState("");
  const [filtroCliente, setFiltroCliente] = useState("TODOS");
  const [filtroChofer, setFiltroChofer] = useState("TODOS");
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [filtroSoloVencidas, setFiltroSoloVencidas] = useState(false);

  // Paginación
  const [pagina, setPagina] = useState(1);
  const [limite, setLimite] = useState(10);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Modales
  const [modalCrearOpen, setModalCrearOpen] = useState(false);
  const [modalAbonoOpen, setModalAbonoOpen] = useState(false);
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [modalBancosOpen, setModalBancosOpen] = useState(false);
  const [cuentaSeleccionada, setCuentaSeleccionada] = useState(null);
  const [detalleCuenta, setDetalleCuenta] = useState(null);

  // Plan de Pagos (Cuotas) en modal de detalle
  const [planPagos, setPlanPagos] = useState([]);
  const [cargandoPlan, setCargandoPlan] = useState(false);
  const [cuotasGenerar, setCuotasGenerar] = useState("3");
  const [plazoGenerar, setPlazoGenerar] = useState("30");
  const [generandoPlan, setGenerandoPlan] = useState(false);

  // Formulario Crear Cuenta Manual
  const [guardandoCrear, setGuardandoCrear] = useState(false);
  const [formCrear, setFormCrear] = useState({
    id_cliente: "",
    IdSucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : 1,
    destino: "Sucre",
    celular: "",
    numero_nota: "",
    numero_entrega: "",
    monto_total: "",
    fecha_emision: new Date().toISOString().split("T")[0],
    fecha_vencimiento: "",
    observaciones: "",
  });

  // Formulario Abono Directo (Contador / Gerente)
  const [formAbono, setFormAbono] = useState({
    id_cuenta_cobrar: "",
    monto_abono: "",
    metodo_pago: "Efectivo",
    id_cuenta_bancaria: "",
    numero_deposito: "",
    depositante: "",
    observaciones: "",
  });
  const [archivoComprobanteAbono, setArchivoComprobanteAbono] = useState(null);
  const [comprobanteAbonoSubido, setComprobanteAbonoSubido] = useState(null);
  const [subiendoComprobanteAbono, setSubiendoComprobanteAbono] = useState(false);
  const [guardandoAbono, setGuardandoAbono] = useState(false);

  const hayFiltrosActivos = Boolean(
    busqueda.trim() ||
      filtroCliente !== "TODOS" ||
      filtroChofer !== "TODOS" ||
      filtroEstado !== "TODOS" ||
      fechaDesde ||
      fechaHasta ||
      filtroSoloVencidas
  );

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltroCliente("TODOS");
    setFiltroChofer("TODOS");
    setFiltroEstado("TODOS");
    setFechaDesde("");
    setFechaHasta("");
    setFiltroSoloVencidas(false);
    setPagina(1);
  };

  const cargarDatos = useCallback(async () => {
    try {
      setCargando(true);
      const sid = sucursal === "todas" ? null : sucursal;
      const cacheKeyClientes = `contabilidad:clientesCxC:${sid || "todas"}`;
      const cacheKeyChoferes = `contabilidad:choferesCxC:${sid || "todas"}`;

      let clientesData = cache.get(cacheKeyClientes);
      let choferesData = cache.get(cacheKeyChoferes);
      let bancosData = cache.get("contabilidad:cuentasBancarias");

      const soloVenc = filtroSoloVencidas || filtroEstado === "Vencida";
      const estadoParam =
        filtroEstado !== "TODOS" && filtroEstado !== "Vencida" ? filtroEstado : null;

      const peticiones = [
        ObtenerCuentasCobrar({
          page: pagina,
          limit: limite,
          idCliente: filtroCliente !== "TODOS" ? Number(filtroCliente) : null,
          idChofer: filtroChofer !== "TODOS" ? Number(filtroChofer) : null,
          estado: estadoParam,
          fechaDesde: fechaDesde || null,
          fechaHasta: fechaHasta || null,
          busqueda: busqueda.trim(),
          soloVencidas: soloVenc,
          idSucursal: sid,
        }),
        ObtenerCarteraResumen(sid).catch(() => null),
      ];

      if (!clientesData) peticiones.push(ObtenerClientesCxC(sid).catch(() => []));
      if (!choferesData) peticiones.push(ObtenerRepartidores(sid).catch(() => []));
      if (!bancosData) peticiones.push(ObtenerCuentasBancarias().catch(() => []));

      const resultados = await Promise.all(peticiones);
      const cuentasRes = resultados[0];
      const resumenRes = resultados[1];

      let idx = 2;
      if (!clientesData) {
        const cRes = resultados[idx++];
        clientesData = Array.isArray(cRes) ? cRes : cRes?.items || [];
        cache.set(cacheKeyClientes, clientesData, 300);
      }
      if (!choferesData) {
        const chRes = resultados[idx++];
        choferesData = Array.isArray(chRes) ? chRes : chRes?.items || [];
        cache.set(cacheKeyChoferes, choferesData, 300);
      }
      if (!bancosData) {
        const bRes = resultados[idx++];
        bancosData = Array.isArray(bRes) ? bRes : bRes?.items || [];
        cache.set("contabilidad:cuentasBancarias", bancosData, 300);
      }

      const items = Array.isArray(cuentasRes) ? cuentasRes : cuentasRes?.items || [];
      setCuentas(items);
      const total = cuentasRes?.total != null ? cuentasRes.total : items.length;
      setTotalRegistros(total);
      setTotalPaginas(cuentasRes?.total_paginas || Math.max(1, Math.ceil(total / limite)));

      setResumen(resumenRes);
      setClientes(clientesData);
      setChoferes(choferesData);
      setBancos(bancosData);
    } catch {
      toast.error("No se pudieron cargar las cuentas por cobrar. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargando(false);
    }
  }, [
    pagina,
    limite,
    filtroCliente,
    filtroChofer,
    filtroEstado,
    fechaDesde,
    fechaHasta,
    filtroSoloVencidas,
    busqueda,
    sucursal,
  ]);

  useEffect(() => {
    if (cargandoAlcance) return;
    const timer = setTimeout(() => {
      cargarDatos();
    }, 220);
    return () => clearTimeout(timer);
  }, [cargandoAlcance, cargarDatos]);

  const cuentasAMostrar = useMemo(() => {
    const lista = Array.isArray(cuentas) ? cuentas : [];
    const filtrada = lista.filter((c) => {
      if (filtroEstado === "Vencida") {
        const mora = Number(c.DiasMora || 0);
        if (mora <= 0 || Number(c.SaldoPendiente || 0) <= 0) return false;
      }
      return true;
    });
    if (filtrada.length > limite && totalRegistros <= filtrada.length) {
      const inicio = (pagina - 1) * limite;
      return filtrada.slice(inicio, inicio + limite);
    }
    return filtrada;
  }, [cuentas, filtroEstado, pagina, limite, totalRegistros]);

  const cargarPlanPagos = async (idCuenta) => {
    try {
      setCargandoPlan(true);
      const res = await ObtenerPlanPagosCxC(idCuenta);
      setPlanPagos(Array.isArray(res) ? res : res?.cuotas || res?.items || []);
    } catch {
      setPlanPagos([]);
    } finally {
      setCargandoPlan(false);
    }
  };

  const abrirDetalle = async (cuenta) => {
    setCuentaSeleccionada(cuenta);
    setPlanPagos([]);
    try {
      const [det] = await Promise.all([
        ObtenerCuentaCobrarDetalle(cuenta.IdCuentaCobrar),
        cargarPlanPagos(cuenta.IdCuentaCobrar),
      ]);
      setDetalleCuenta(det);
      setModalDetalleOpen(true);
    } catch {
      toast.error("No se pudo cargar el detalle de la cuenta. Intenta nuevamente.");
    }
  };

  const handleGenerarPlanPagos = async () => {
    if (!cuentaSeleccionada) return;
    const numCuotas = parseInt(cuotasGenerar, 10);
    const plazo = parseInt(plazoGenerar, 10);
    if (isNaN(numCuotas) || numCuotas < 1 || numCuotas > 24) {
      toast.error("Ingresa un número de cuotas válido (entre 1 y 24).");
      return;
    }
    if (isNaN(plazo) || plazo < 1 || plazo > 365) {
      toast.error("Ingresa un plazo en días válido.");
      return;
    }
    try {
      setGenerandoPlan(true);
      await GenerarPlanPagosCxC(cuentaSeleccionada.IdCuentaCobrar, {
        numero_cuotas: numCuotas,
        cuotas: numCuotas,
        plazo_dias: plazo,
      });
      toast.success("Plan de pagos actualizado correctamente.");
      await cargarPlanPagos(cuentaSeleccionada.IdCuentaCobrar);
    } catch (err) {
      toast.error(err?.message || "No se pudo generar el plan de pagos. Intenta nuevamente.");
    } finally {
      setGenerandoPlan(false);
    }
  };

  const handleCrearCuenta = async (e) => {
    e.preventDefault();
    if (!formCrear.id_cliente || !formCrear.monto_total) {
      toast.error("Selecciona un cliente e ingresa el monto.");
      return;
    }
    try {
      setGuardandoCrear(true);
      const sidNum = Number(
        formCrear.IdSucursal || (sucursal !== "todas" ? sucursal : usuario?.IdSucursal || 1)
      );
      await CrearCuentaCobrar({
        id_cliente: Number(formCrear.id_cliente),
        id_sucursal: sidNum,
        IdSucursal: sidNum,
        monto_total: Number(formCrear.monto_total),
        numero_nota: formCrear.numero_nota || undefined,
        numero_entrega: formCrear.numero_entrega || undefined,
        fecha_emision: formCrear.fecha_emision,
        fecha_vencimiento: formCrear.fecha_vencimiento || undefined,
        observaciones: `Destino: ${formCrear.destino} | Cel: ${formCrear.celular} | ${formCrear.observaciones}`.trim(),
      });
      toast.success("Cuenta por cobrar registrada correctamente.");
      setModalCrearOpen(false);
      setFormCrear({
        id_cliente: "",
        IdSucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : 1,
        destino: "Sucre",
        celular: "",
        numero_nota: "",
        numero_entrega: "",
        monto_total: "",
        fecha_emision: new Date().toISOString().split("T")[0],
        fecha_vencimiento: "",
        observaciones: "",
      });
      invalidateContabilidad();
      cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo registrar la cuenta. Intenta nuevamente.");
    } finally {
      setGuardandoCrear(false);
    }
  };

  const abrirModalAbono = (cuenta = null) => {
    setArchivoComprobanteAbono(null);
    setComprobanteAbonoSubido(null);
    if (cuenta) {
      setCuentaSeleccionada(cuenta);
      setFormAbono({
        id_cuenta_cobrar: cuenta.IdCuentaCobrar.toString(),
        monto_abono: String(cuenta.SaldoPendiente ?? ""),
        metodo_pago: "Efectivo",
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_deposito: "",
        depositante: cuenta.RazonSocial || cuenta.NombreComercial || "",
        observaciones: "",
      });
    } else {
      setCuentaSeleccionada(null);
      setFormAbono({
        id_cuenta_cobrar: "",
        monto_abono: "",
        metodo_pago: "Efectivo",
        id_cuenta_bancaria: bancos[0]?.IdCuentaBancaria?.toString() || "",
        numero_deposito: "",
        depositante: "",
        observaciones: "",
      });
    }
    setModalAbonoOpen(true);
  };

  const handleRegistrarAbonoDirecto = async (e) => {
    e.preventDefault();
    const idCuenta = parseInt(formAbono.id_cuenta_cobrar, 10);
    const monto = parseFloat(formAbono.monto_abono);

    if (isNaN(idCuenta)) {
      toast.error("Selecciona una cuenta por cobrar.");
      return;
    }
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingresa un monto de abono válido mayor a 0.");
      return;
    }

    const esQR = formAbono.metodo_pago === "QR / Transferencia";
    if (esQR && !comprobanteAbonoSubido?.IdComprobante && !formAbono.numero_deposito.trim()) {
      toast.error("Para pagos QR / Transferencia adjunta el comprobante o ingresa el N° de referencia.");
      return;
    }

    try {
      setGuardandoAbono(true);
      await RegistrarAbonoDirectoCxC({
        id_cuenta_cobrar: idCuenta,
        monto_abono: monto,
        metodo_pago: formAbono.metodo_pago,
        id_cuenta_bancaria: esQR && formAbono.id_cuenta_bancaria ? parseInt(formAbono.id_cuenta_bancaria, 10) : null,
        numero_deposito: formAbono.numero_deposito.trim() || null,
        numero_referencia: formAbono.numero_deposito.trim() || null,
        depositante: formAbono.depositante.trim() || null,
        id_comprobante_archivo: comprobanteAbonoSubido?.IdComprobante || null,
        observaciones: formAbono.observaciones.trim() || null,
      });

      toast.success("Abono directo registrado correctamente con trazabilidad en Caja.");
      invalidateContabilidad();
      setModalAbonoOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo registrar el abono. Intenta nuevamente o contacta a soporte.");
    } finally {
      setGuardandoAbono(false);
    }
  };

  const enviarRecordatorioMora = (cuenta) => {
    const nombre = cuenta.RazonSocial || cuenta.NombreComercial || "Cliente";
    const saldo = Number(cuenta.SaldoPendiente || 0).toFixed(2);
    const nota = cuenta.NumeroNota || `NV-${cuenta.IdNotaVenta || cuenta.IdCuentaCobrar}`;
    const dias = cuenta.DiasMora || 0;
    const telefono = cuenta.Telefono || "";

    const mensaje = encodeURIComponent(
      `Estimado cliente *${nombre}*,\n\nLe saludamos cordialmente de parte de *Empresa de Papel Blanquita (Shema Asociados S.R.L.)*.\n\nLe recordamos de manera atenta que mantiene un saldo pendiente de *Bs. ${saldo}* correspondiente a la Nota de Venta *${nota}* (${dias} días de vencimiento).\n\nAgradecemos su gentil colaboración para regularizar este compromiso a la brevedad.\n\n_Departamento de Créditos y Cobranzas - Papelera Blanquita_`
    );

    const url = telefono
      ? `https://wa.me/591${telefono.replace(/\D/g, "")}?text=${mensaje}`
      : `https://wa.me/?text=${mensaje}`;

    window.open(url, "_blank");
    if (cuenta.IdCliente) {
      fetch(`/api/contabilidad/cxc/clientes/${cuenta.IdCliente}/recordatorio-mora`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          detalle: `Recordatorio de mora enviado a ${nombre} por saldo de Bs. ${saldo} (Nota ${nota}, ${dias} días).`,
        }),
      }).catch(() => {});
    }
    toast.success(`Recordatorio de mora preparado para ${nombre}.`);
  };

  const clientesBloqueados30d = useMemo(
    () =>
      (cuentas || []).filter(
        (c) =>
          Number(c.SaldoPendiente || 0) > 0 &&
          (Number(c.DiasMora || 0) > 30 || Boolean(c.BloqueadoPorMora))
      ).length,
    [cuentas]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cuentas por Cobrar"
        icono={HandCoins}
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
        <Button
          type="button"
          variant="outline"
          onClick={() => setModalImportarOpen(true)}
          className="h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 text-xs font-medium"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D] dark:text-[#4ADE80]" />
          <span>Importar Excel</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setModalCrearOpen(true)}
          className="h-8 rounded flex items-center gap-1.5 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
        >
          <PlusCircle className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
          <span>Nueva Cuenta</span>
        </Button>
        <Button
          type="button"
          variant="brand"
          onClick={() => abrirModalAbono()}
          className="h-8 rounded flex items-center gap-1.5 text-xs font-medium shadow-none"
        >
          <ArrowDownLeft className="h-3.5 w-3.5" />
          <span>Registrar Abono Directo</span>
        </Button>
      </PageHeader>

      {/* Alerta visual global si hay clientes bloqueados > 30 días de mora */}
      {clientesBloqueados30d > 0 && (
        <div className="bg-[#FEF2F2] dark:bg-red-950/60 border border-[#FCA5A5] dark:border-red-800 rounded p-3 flex items-center justify-between gap-3 text-xs text-[#991B1B] dark:text-red-200">
          <div className="flex items-center gap-2">
            <Ban className="h-4 w-4 text-[#B91C1C] dark:text-red-400 shrink-0" />
            <span>
              <strong>Alerta de Bloqueo Comercial:</strong> Existen <strong>{clientesBloqueados30d}</strong> cuenta(s) que superan los <strong>30 días de mora</strong>. Estos clientes quedan bloqueados para futuras ventas hasta regularizar su saldo.
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFiltroSoloVencidas(true);
              setPagina(1);
            }}
            className="h-7 text-[11px] border-red-300 dark:border-red-700 text-red-700 dark:text-red-200 shrink-0"
          >
            Ver vencidas
          </Button>
        </div>
      )}

      {/* Tarjetas Resumen de Cartera */}
      {cargando && !resumen ? (
        <SkeletonMetrics count={4} columnsClass="grid-cols-1 sm:grid-cols-2 md:grid-cols-4" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Total Cartera
            </span>
            <div className="mt-2">
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Bs. {(resumen?.TotalPorCobrar || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </div>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
                {resumen?.TotalCuentasActivas || 0} créditos pendientes
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Cartera al Día
            </span>
            <div className="mt-2">
              <div className="text-xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                Bs. {(resumen?.CarteraVigente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </div>
              <span className="text-[11px] text-[#15803D] dark:text-[#4ADE80] font-medium mt-0.5 block">
                Dentro de plazo normal
              </span>
            </div>
          </div>

          <div className="bg-[#FEF2F2] dark:bg-[#450A0A] p-3.5 rounded border border-[#FCA5A5] dark:border-[#991B1B] flex flex-col justify-between">
            <span className="text-[11px] font-semibold text-[#B91C1C] dark:text-[#F87171] uppercase tracking-wider flex items-center gap-1">
              <ShieldAlert className="h-3.5 w-3.5" /> Mora &gt; 30 Días (Bloqueo)
            </span>
            <div className="mt-2">
              <div className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                Bs. {(resumen?.CarteraVencida || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </div>
              <span className="text-[11px] text-[#B91C1C] dark:text-[#F87171] font-medium mt-0.5 block">
                {resumen?.ClientesEnMora || clientesBloqueados30d} clientes en mora / bloqueados
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 rounded flex flex-col justify-between">
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              Recuperado
            </span>
            <div className="mt-2">
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                Bs. {(resumen?.TotalAbonado || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
              </div>
              <span className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 block">
                Abonos verificados
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tabla de Cuentas por Cobrar */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Barra Completa de Filtros */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-500 dark:text-slate-400" />
              <Input
                placeholder="Buscar cliente, ciudad o nota de venta..."
                value={busqueda}
                onChange={(e) => {
                  setBusqueda(e.target.value);
                  setPagina(1);
                }}
                className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFiltroSoloVencidas(!filtroSoloVencidas);
                  setPagina(1);
                }}
                className={`h-8 px-2.5 text-xs font-medium rounded border transition-colors flex items-center gap-1.5 ${
                  filtroSoloVencidas
                    ? "bg-[#B91C1C] text-white border-[#B91C1C]"
                    : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Solo vencidas
              </button>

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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-center">
            <select
              aria-label="Filtrar por cliente"
              value={filtroCliente}
              onChange={(e) => {
                setFiltroCliente(e.target.value);
                setPagina(1);
              }}
              className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            >
              <option value="TODOS">Todos los clientes</option>
              {clientes.map((c) => (
                <option key={c.IdCliente} value={String(c.IdCliente)}>
                  {c.RazonSocial || c.NombreComercial || `Cliente #${c.IdCliente}`}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por chofer"
              value={filtroChofer}
              onChange={(e) => {
                setFiltroChofer(e.target.value);
                setPagina(1);
              }}
              className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            >
              <option value="TODOS">Todos los choferes</option>
              {choferes.map((ch) => {
                const idCh = ch.IdUsuario ?? ch.id;
                const nombre =
                  ch.NombreCompleto ||
                  [ch.PrimerNombre, ch.ApellidoPaterno].filter(Boolean).join(" ") ||
                  `Chofer #${idCh}`;
                return (
                  <option key={idCh} value={String(idCh)}>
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
              title="Fecha desde"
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
                title="Fecha hasta"
              />
              {hayFiltrosActivos && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={limpiarFiltros}
                  title="Limpiar filtros"
                  className="h-8 w-8 p-0 shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Tabla */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2">Cliente / Razón Social</th>
                <th className="px-3 py-2">Ciudad</th>
                <th className="px-3 py-2">Nota de Venta</th>
                <th className="px-3 py-2">Fecha Emisión</th>
                <th className="px-3 py-2 text-center">Días Mora</th>
                <th className="px-3 py-2 text-right">Monto Original</th>
                <th className="px-3 py-2 text-right">Saldo Pendiente</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <SkeletonRow key={idx} cols={9} rowIdx={idx} />
                ))
              ) : cuentasAMostrar.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-8 text-center text-slate-600 dark:text-slate-400">
                    No se encontraron cuentas con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                cuentasAMostrar.map((c) => {
                  const diasMora = Number(c.DiasMora || 0);
                  const saldo = Number(c.SaldoPendiente || 0);
                  const bloqueado30d = saldo > 0 && (diasMora > 30 || Boolean(c.BloqueadoPorMora));
                  const moraAlerta = saldo > 0 && diasMora > 15 && !bloqueado30d;

                  return (
                    <tr
                      key={c.IdCuentaCobrar}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors ${
                        bloqueado30d ? "bg-red-50/40 dark:bg-red-950/20" : ""
                      }`}
                    >
                      <td className="px-3 py-2 text-xs">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                            {c.RazonSocial || c.NombreComercial}
                          </span>
                          {bloqueado30d && (
                            <span
                              title="Cliente con más de 30 días de mora: bloqueado para futuras ventas"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#FEF2F2] dark:bg-red-950 text-[#B91C1C] dark:text-red-300 border border-[#FCA5A5] dark:border-red-800"
                            >
                              <Ban className="h-2.5 w-2.5" /> Bloqueado (&gt;30d)
                            </span>
                          )}
                        </div>
                        {c.NIT_CI && (
                          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                            NIT: {c.NIT_CI}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 font-medium">
                        {c.Ciudad || "Sucre"}
                      </td>
                      <td className="px-3 py-2 text-xs font-mono font-medium text-[#157A9E] dark:text-[#38BDF8]">
                        {c.NumeroNota || `NV-${c.IdNotaVenta || c.IdCuentaCobrar}`}
                      </td>
                      <td className="px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-400">
                        {c.FechaEmision ? new Date(c.FechaEmision).toLocaleDateString("es-BO") : "-"}
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        {c.Estado === "Pagada" || saldo <= 0 ? (
                          <span className="text-[11px] text-[#15803D] dark:text-[#4ADE80] font-medium">
                            Al día
                          </span>
                        ) : bloqueado30d ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#FCA5A5] dark:border-[#991B1B] bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] font-mono font-bold text-[11px]">
                            <Ban className="h-3 w-3" /> {diasMora} d
                          </span>
                        ) : moraAlerta ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#FDE68A] dark:border-[#92400E] bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] font-mono font-bold text-[11px]">
                            <AlertTriangle className="h-3 w-3" /> {diasMora} d
                          </span>
                        ) : diasMora > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                            {diasMora} d
                          </span>
                        ) : (
                          <span className="text-[11px] font-mono text-slate-600 dark:text-slate-400">0 d</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        Bs. {Number(c.MontoTotal || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        <span className={saldo > 0 ? "text-[#B91C1C] dark:text-[#F87171]" : "text-[#15803D] dark:text-[#4ADE80]"}>
                          Bs. {saldo.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <StatusBadge
                          estado={bloqueado30d ? "BLOQUEADO" : c.Estado}
                          variant={
                            c.Estado === "Pagada" || saldo <= 0
                              ? "success"
                              : bloqueado30d
                                ? "danger"
                                : c.Estado === "Parcial"
                                  ? "info"
                                  : "warning"
                          }
                          label={bloqueado30d ? "Mora > 30d" : c.Estado}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => abrirDetalle(c)}
                            className="h-7 w-7 p-0 rounded text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Ver estado de cuenta y plan de pagos"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          {saldo > 0 && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => enviarRecordatorioMora(c)}
                                className="h-7 px-2 text-[11px] rounded text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16] hover:bg-[#DCFCE7] dark:hover:bg-emerald-950 flex items-center gap-1 font-medium"
                                title="Enviar recordatorio de mora"
                              >
                                <MessageSquare className="h-3 w-3" />
                                Recordar
                              </Button>

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => abrirModalAbono(c)}
                                className="h-7 px-2 text-[11px] rounded text-[#0369A1] dark:text-[#38BDF8] border-[#BAE6FD] dark:border-[#075985] bg-[#F0F9FF] dark:bg-[#082F49] hover:bg-[#E0F2FE] dark:hover:bg-sky-950 flex items-center gap-1 font-medium"
                              >
                                <PlusCircle className="h-3 w-3" />
                                Abonar
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginacionTabla
          paginaActual={pagina}
          totalPaginas={totalPaginas}
          totalItems={totalRegistros}
          pageSize={limite}
          indiceInicio={totalRegistros > 0 ? (pagina - 1) * limite + 1 : 0}
          indiceFin={Math.min(pagina * limite, totalRegistros)}
          puedeRetroceder={pagina > 1}
          puedeAvanzar={pagina < totalPaginas}
          cambiarPagina={(p) => setPagina(Number(p))}
          cambiarPageSize={(nuevo) => {
            setLimite(Number(nuevo));
            setPagina(1);
          }}
        />
      </div>

      {/* MODAL NUEVA CUENTA POR COBRAR */}
      {modalCrearOpen && (
        <Dialog open={modalCrearOpen} onOpenChange={setModalCrearOpen}>
          <DialogContent className="w-full sm:max-w-2xl p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
                <PlusCircle className="h-4 w-4 text-[#1C96C5]" />
                Registrar Cuenta por Cobrar
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleCrearCuenta} className="space-y-3.5">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Sucursal de Imputación *
                </label>
                {esMultisede ? (
                  <select
                    required
                    value={formCrear.IdSucursal || 1}
                    onChange={(e) => setFormCrear({ ...formCrear, IdSucursal: Number(e.target.value) })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300"
                  >
                    {(sucursalesPermitidas || sucursales || [])
                      .filter((s) => s.id !== "todas")
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nombre || `Sucursal ${s.id}`}
                        </option>
                      ))}
                  </select>
                ) : (
                  <div className="flex items-center gap-1.5 h-8 px-2.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-semibold">
                    <Building size={13} className="text-[#1C96C5]" />
                    <span>{nombreSucursalActual || "Sucursal Asignada"}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Cliente *
                  </label>
                  <select
                    required
                    value={formCrear.id_cliente}
                    onChange={(e) => {
                      const id = e.target.value;
                      const cli = clientes.find((c) => String(c.IdCliente) === id);
                      setFormCrear({
                        ...formCrear,
                        id_cliente: id,
                        celular: cli?.Telefono || formCrear.celular,
                        destino: cli?.Ciudad || formCrear.destino,
                      });
                    }}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300"
                  >
                    <option value="">Seleccione Cliente...</option>
                    {clientes.map((c) => (
                      <option key={c.IdCliente} value={c.IdCliente}>
                        {c.RazonSocial || c.NombreComercial} ({c.Ciudad || "Sin ciudad"})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Destino / Ciudad *
                  </label>
                  <select
                    value={formCrear.destino}
                    onChange={(e) => setFormCrear({ ...formCrear, destino: e.target.value })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300"
                  >
                    <option value="Sucre">Sucre</option>
                    <option value="Potosí">Potosí</option>
                    <option value="Tarija">Tarija</option>
                    <option value="Cochabamba">Cochabamba</option>
                    <option value="Oruro">Oruro</option>
                    <option value="La Paz">La Paz</option>
                    <option value="El Alto">El Alto</option>
                    <option value="Santa Cruz">Santa Cruz</option>
                    <option value="Uyuni">Uyuni</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    N° Nota de Venta
                  </label>
                  <Input
                    value={formCrear.numero_nota}
                    onChange={(e) => setFormCrear({ ...formCrear, numero_nota: e.target.value })}
                    placeholder="Ej: NV-1045"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Monto Total (Bs.) *
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.10"
                    required
                    value={formCrear.monto_total}
                    onChange={(e) => setFormCrear({ ...formCrear, monto_total: e.target.value })}
                    placeholder="0.00"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono text-right"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Fecha Emisión
                  </label>
                  <Input
                    type="date"
                    value={formCrear.fecha_emision}
                    onChange={(e) => setFormCrear({ ...formCrear, fecha_emision: e.target.value })}
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Fecha Vencimiento
                  </label>
                  <Input
                    type="date"
                    value={formCrear.fecha_vencimiento}
                    onChange={(e) => setFormCrear({ ...formCrear, fecha_vencimiento: e.target.value })}
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones
                </label>
                <Textarea
                  rows={2}
                  value={formCrear.observaciones}
                  onChange={(e) => setFormCrear({ ...formCrear, observaciones: e.target.value })}
                  placeholder="Acuerdo comercial, condiciones de pago..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalCrearOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" variant="brand" disabled={guardandoCrear} className="h-8 rounded text-xs font-medium">
                  {guardandoCrear ? "Registrando..." : "Guardar Cuenta"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL REGISTRAR ABONO DIRECTO (CONTADOR / GERENTE) */}
      {modalAbonoOpen && (
        <Dialog open={modalAbonoOpen} onOpenChange={setModalAbonoOpen}>
          <DialogContent className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
                <ArrowDownLeft className="h-4 w-4 text-[#1C96C5]" />
                Registrar Abono Directo (Con Trazabilidad en Caja)
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleRegistrarAbonoDirecto} className="space-y-3.5">
              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Cuenta / Cliente a Abonar *
                </label>
                <select
                  required
                  value={formAbono.id_cuenta_cobrar}
                  onChange={(e) => {
                    const id = e.target.value;
                    const c = cuentas.find((x) => String(x.IdCuentaCobrar) === id);
                    setFormAbono({
                      ...formAbono,
                      id_cuenta_cobrar: id,
                      monto_abono: c ? String(c.SaldoPendiente) : formAbono.monto_abono,
                      depositante: c ? c.RazonSocial || c.NombreComercial : formAbono.depositante,
                    });
                  }}
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300"
                >
                  <option value="">Seleccionar cliente...</option>
                  {cuentas
                    .filter((c) => Number(c.SaldoPendiente || 0) > 0)
                    .map((c) => (
                      <option key={c.IdCuentaCobrar} value={c.IdCuentaCobrar}>
                        {c.RazonSocial || c.NombreComercial} ({c.Ciudad || "Bolivia"}) - Saldo: Bs.{" "}
                        {Number(c.SaldoPendiente || 0).toFixed(2)} [{c.NumeroNota || `ID-${c.IdCuentaCobrar}`}]
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Monto del Abono (Bs.) *
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0.10"
                    required
                    value={formAbono.monto_abono}
                    onChange={(e) => setFormAbono({ ...formAbono, monto_abono: e.target.value })}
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
                      onClick={() => setFormAbono({ ...formAbono, metodo_pago: "Efectivo" })}
                      className={`flex-1 text-xs font-semibold rounded transition-colors ${
                        formAbono.metodo_pago === "Efectivo"
                          ? "bg-[#15803D] text-white"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      Efectivo
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormAbono({ ...formAbono, metodo_pago: "QR / Transferencia" })}
                      className={`flex-1 text-xs font-semibold rounded transition-colors ${
                        formAbono.metodo_pago === "QR / Transferencia"
                          ? "bg-[#1C96C5] text-white"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      QR / Transferencia
                    </button>
                  </div>
                </div>
              </div>

              {formAbono.metodo_pago === "QR / Transferencia" && (
                <div className="p-3 rounded bg-sky-50/70 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                        Cuenta Bancaria Destino
                      </label>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={formAbono.id_cuenta_bancaria}
                          onChange={(e) => setFormAbono({ ...formAbono, id_cuenta_bancaria: e.target.value })}
                          className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-300"
                        >
                          <option value="">Seleccione Banco...</option>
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

                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                        N° Referencia / Comprobante *
                      </label>
                      <Input
                        value={formAbono.numero_deposito}
                        onChange={(e) => setFormAbono({ ...formAbono, numero_deposito: e.target.value })}
                        placeholder="Ej: TRF-48921"
                        className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                      />
                    </div>
                  </div>

                  {!comprobanteAbonoSubido ? (
                    <FileUploadField
                      etiqueta="Imagen de Comprobante QR / Transferencia"
                      ayuda="JPG, PNG, WEBP o PDF (máx. 5 MB)"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      archivo={archivoComprobanteAbono}
                      disabled={subiendoComprobanteAbono}
                      onSeleccionar={async (file) => {
                        if (!file) {
                          setArchivoComprobanteAbono(null);
                          return;
                        }
                        setArchivoComprobanteAbono(file);
                        try {
                          setSubiendoComprobanteAbono(true);
                          const res = await SubirComprobanteCajaChica(file, Number(formAbono.id_cuenta_cobrar) || null);
                          setComprobanteAbonoSubido(res);
                          toast.success("Comprobante cargado correctamente.");
                        } catch {
                          toast.error("No se pudo cargar el comprobante. Intenta nuevamente.");
                        } finally {
                          setSubiendoComprobanteAbono(false);
                        }
                      }}
                    />
                  ) : (
                    <div className="flex items-center justify-between p-2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs">
                      <span className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-200 font-medium truncate">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        {comprobanteAbonoSubido.NombreOriginal || "Comprobante adjunto"}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setComprobanteAbonoSubido(null);
                          setArchivoComprobanteAbono(null);
                        }}
                        className="h-6 text-[11px] text-red-600 dark:text-red-300"
                      >
                        Quitar
                      </Button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Depositante / Quien Paga
                  </label>
                  <Input
                    value={formAbono.depositante}
                    onChange={(e) => setFormAbono({ ...formAbono, depositante: e.target.value })}
                    placeholder="Nombre del cliente o representante"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
                {formAbono.metodo_pago === "Efectivo" && (
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                      N° Recibo (Opcional)
                    </label>
                    <Input
                      value={formAbono.numero_deposito}
                      onChange={(e) => setFormAbono({ ...formAbono, numero_deposito: e.target.value })}
                      placeholder="Ej: REC-0092"
                      className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones
                </label>
                <Textarea
                  rows={2}
                  value={formAbono.observaciones}
                  onChange={(e) => setFormAbono({ ...formAbono, observaciones: e.target.value })}
                  placeholder="Abono directo registrado por Contabilidad / Gerencia..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="p-2.5 rounded bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-200">
                Este abono actualizará el saldo de la cuenta y se registrará automáticamente como ingreso trazable en el Libro Diario de Caja.
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalAbonoOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" variant="brand" disabled={guardandoAbono || subiendoComprobanteAbono} className="h-8 rounded text-xs font-medium">
                  {guardandoAbono ? "Registrando..." : "Confirmar Abono Directo"}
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
        titulo="Importar Cuentas por Cobrar"
        tipoImportacion="cuentas-cobrar"
        descripcion="Sube tu archivo Excel o procesa la cartera oficial predeterminada para actualizar saldos de clientes y abonos."
        archivoPredeterminadoNombre="3_CUENTAS POR COBRAR GESTION 2025-2026.xlsx"
        onImportar={ImportarCuentasCobrar}
        onCompletado={async () => {
          await cargarDatos();
        }}
      />

      {/* MODAL ESTADO DE CUENTA + PLAN DE PAGOS (CUOTAS) + HISTORIAL DE ABONOS */}
      {modalDetalleOpen && (
        <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
          <DialogContent className="w-full sm:max-w-4xl max-h-[88vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
                <FileText className="h-4 w-4 text-[#1C96C5]" />
                Estado de Cuenta: {detalleCuenta?.Cliente?.RazonSocial || cuentaSeleccionada?.RazonSocial}
              </DialogTitle>
            </DialogHeader>

            {detalleCuenta && (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded text-xs">
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">
                      Monto Total Nota:
                    </span>
                    <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 text-sm">
                      Bs. {Number(detalleCuenta.MontoTotal || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">
                      Total Abonado:
                    </span>
                    <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80] text-sm">
                      Bs.{" "}
                      {Number((detalleCuenta.MontoTotal || 0) - (detalleCuenta.SaldoPendiente || 0)).toLocaleString(
                        "es-BO",
                        { minimumFractionDigits: 2 }
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-600 dark:text-slate-400 block uppercase text-[11px] font-medium">
                      Saldo Deudor:
                    </span>
                    <span className="font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171] text-sm">
                      Bs. {Number(detalleCuenta.SaldoPendiente || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* PLAN DE PAGOS (CUOTAS) */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-[#1C96C5]" />
                      Plan de Pagos (Cuotas)
                    </h4>

                    {Number(detalleCuenta.SaldoPendiente || 0) > 0 && (
                      <div className="flex items-center gap-1.5 print:hidden">
                        <Input
                          type="number"
                          min="1"
                          max="24"
                          value={cuotasGenerar}
                          onChange={(e) => setCuotasGenerar(e.target.value)}
                          className="h-7 w-16 text-xs font-mono text-center"
                          title="Número de cuotas"
                          aria-label="Número de cuotas"
                        />
                        <span className="text-[11px] text-slate-500">cuotas /</span>
                        <Input
                          type="number"
                          min="1"
                          max="365"
                          value={plazoGenerar}
                          onChange={(e) => setPlazoGenerar(e.target.value)}
                          className="h-7 w-16 text-xs font-mono text-center"
                          title="Plazo total en días"
                          aria-label="Plazo en días"
                        />
                        <span className="text-[11px] text-slate-500">días</span>
                        <Button
                          type="button"
                          variant="brand"
                          size="sm"
                          disabled={generandoPlan}
                          onClick={handleGenerarPlanPagos}
                          className="h-7 px-2.5 text-[11px]"
                        >
                          {generandoPlan ? "Generando..." : "Generar Plan"}
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2 text-center">N° Cuota</th>
                            <th className="px-3 py-2">Fecha Programada</th>
                            <th className="px-3 py-2 text-right">Monto Sugerido</th>
                            <th className="px-3 py-2 text-right">Monto Pagado</th>
                            <th className="px-3 py-2 text-center">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {cargandoPlan ? (
                            <tr>
                              <td colSpan="5" className="py-4 text-center text-slate-500">
                                <span className="inline-flex items-center gap-1.5">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando cuotas...
                                </span>
                              </td>
                            </tr>
                          ) : planPagos.length === 0 ? (
                            <tr>
                              <td colSpan="5" className="py-4 text-center text-slate-500 dark:text-slate-400">
                                No hay plan de cuotas generado para esta cuenta.
                              </td>
                            </tr>
                          ) : (
                            planPagos.map((cuota, idx) => {
                              const num = cuota.NumeroCuota ?? cuota.numero_cuota ?? idx + 1;
                              const fechaProg = cuota.FechaProgramada ?? cuota.fecha_programada;
                              const montoSug = Number(cuota.MontoSugerido ?? cuota.monto_sugerido ?? 0);
                              const montoPag = Number(cuota.MontoPagado ?? cuota.monto_pagado ?? 0);
                              const pagada = Boolean(cuota.Pagada ?? cuota.pagada);
                              return (
                                <tr key={`cuota-${cuota.IdPlanPago || idx}`}>
                                  <td className="px-3 py-2 text-center font-mono font-bold text-slate-900 dark:text-slate-100">
                                    Cuota #{num}
                                  </td>
                                  <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                                    {fechaProg ? new Date(fechaProg).toLocaleDateString("es-BO") : "-"}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                    Bs. {montoSug.toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                                    Bs. {montoPag.toFixed(2)}
                                  </td>
                                  <td className="px-3 py-2 text-center">
                                    <StatusBadge
                                      estado={pagada ? "PAGADA" : "PENDIENTE"}
                                      label={pagada ? "Pagada" : "Pendiente"}
                                      variant={pagada ? "success" : "warning"}
                                    />
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Historial de Abonos */}
                <div>
                  <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                    Historial de Abonos Registrados
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          <tr>
                            <th className="px-3 py-2">Fecha</th>
                            <th className="px-3 py-2">N° Referencia</th>
                            <th className="px-3 py-2">Método / Banco</th>
                            <th className="px-3 py-2">Depositante</th>
                            <th className="px-3 py-2 text-right">Monto (Bs.)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {detalleCuenta.Abonos && detalleCuenta.Abonos.length > 0 ? (
                            detalleCuenta.Abonos.map((ab) => (
                              <tr key={ab.IdAbono} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                                <td className="px-3 py-2 text-xs font-mono">
                                  {ab.FechaAbono ? new Date(ab.FechaAbono).toLocaleDateString("es-BO") : "-"}
                                </td>
                                <td className="px-3 py-2 text-xs font-mono font-medium text-slate-800 dark:text-slate-200">
                                  {ab.NumeroDeposito || ab.NumeroReferencia || "-"}
                                </td>
                                <td className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                                  {ab.NombreBanco || ab.MetodoPago || "Efectivo"}
                                </td>
                                <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                                  {ab.Depositante || "-"}
                                </td>
                                <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-[#15803D] dark:text-[#4ADE80]">
                                  Bs. {Number(ab.MontoAbono || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan="5" className="py-6 text-center text-slate-600 dark:text-slate-400">
                                No se registran abonos aún para esta cuenta.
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

            <DialogFooter className="flex justify-between items-center w-full pt-3 border-t border-slate-200 dark:border-slate-800 print:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="h-8 rounded gap-1.5 text-xs"
              >
                <Printer className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                <span>Imprimir Estado de Cuenta</span>
              </Button>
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
