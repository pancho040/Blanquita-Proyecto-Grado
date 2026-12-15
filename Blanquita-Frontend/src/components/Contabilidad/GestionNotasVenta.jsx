import React, { useState, useEffect, useCallback, useMemo } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Truck,
  PlusCircle,
  Search,
  Eye,
  Printer,
  FileText,
  Building,
  Trash2,
  Plus,
  Minus,
  Sparkles,
  RefreshCw,
  UserCheck,
  UserPlus,
  FileSpreadsheet,
  CreditCard,
  X,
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
  ObtenerNotasVenta,
  ObtenerNotaVentaDetalle,
  CrearNotaVenta,
  ObtenerClientesCxC,
  RegistrarAbonoDirectoCxC,
} from "@/services/Contabilidad/cuentasCobrarService";
import { ObtenerRepartidores } from "@/services/Logistica/RutaService";
import { ObtenerPrecios } from "@/services/Logistica/PrecioService";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import FiltroEstadoPills from "@/components/common/FiltroEstadoPills";
import { SkeletonRow } from "@/components/common/LoadingStates";
import ModalImportarExcel from "./ModalImportarExcel";
import StatusBadge from "@/components/common/StatusBadge";
import { ImportarNotasVenta } from "@/services/Contabilidad/importacionService";
import { cache, invalidateContabilidad } from "@/lib/cacheService";

const PRODUCTOS_BASE = [
  { nombre: "MEGA 12R", precio: 120.0 },
  { nombre: "Económico", precio: 70.0 },
  { nombre: "MEGA 12R 30m", precio: 135.0 },
  { nombre: "LUX 6R", precio: 55.0 },
  { nombre: "LUX 12R", precio: 95.0 },
  { nombre: "LUX 24R", precio: 180.0 },
  { nombre: "SERV 500X6", precio: 45.0 },
];

export default function GestionNotasVenta({ usuario }) {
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

  const [notas, setNotas] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [choferes, setChoferes] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Filtros completos
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstadoPago, setFiltroEstadoPago] = useState("TODOS");
  const [filtroCliente, setFiltroCliente] = useState("TODOS");
  const [filtroChofer, setFiltroChofer] = useState("TODOS");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  // Paginación
  const [pagina, setPagina] = useState(1);
  const [limite, setLimite] = useState(10);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Modales
  const [modalNuevaOpen, setModalNuevaOpen] = useState(false);
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [modalPagoRapidoOpen, setModalPagoRapidoOpen] = useState(false);
  const [notaSeleccionada, setNotaSeleccionada] = useState(null);
  const [detalleNota, setDetalleNota] = useState(null);

  // Pago rápido sobre nota con saldo pendiente
  const [montoPagoRapido, setMontoPagoRapido] = useState("");
  const [metodoPagoRapido, setMetodoPagoRapido] = useState("Efectivo");
  const [refPagoRapido, setRefPagoRapido] = useState("");
  const [guardandoPagoRapido, setGuardandoPagoRapido] = useState(false);

  // Formulario Nueva Nota
  const valorInicialForm = useCallback(
    () => ({
      numero_nota: "",
      numero_entrega: "",
      destino: "Sucre",
      tipo_cliente: "registrado",
      id_cliente: "",
      cliente_nombre_libre: "",
      id_sucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : 1,
      numero_camion: "1",
      chofer: "",
      placa: "",
      flete_chofer: "0",
      condicion_venta: "Crédito",
      metodo_pago: "Efectivo",
      dias_credito: "15",
      observaciones: "",
      items: [
        { id: 1, presentacion: "MEGA 12R", paquetes: "1", precio_unitario: "120.00", es_bonificacion: false },
      ],
    }),
    [sucursal]
  );

  const [formNota, setFormNota] = useState(valorInicialForm);
  const [catalogoPrecios, setCatalogoPrecios] = useState([]);
  const [guardandoNota, setGuardandoNota] = useState(false);

  useEffect(() => {
    if (!modalNuevaOpen) return;
    const sid = Number(formNota.id_sucursal) || (sucursal !== "todas" ? Number(sucursal) : 1);
    ObtenerPrecios(sid)
      .then((res) => {
        const items = Array.isArray(res) ? res : res?.items || [];
        setCatalogoPrecios(items);
      })
      .catch(() => setCatalogoPrecios([]));
  }, [modalNuevaOpen, formNota.id_sucursal, sucursal]);

  const listaPresentacionesDisponibles = useMemo(() => {
    const nombres = new Set(PRODUCTOS_BASE.map((p) => p.nombre));
    (catalogoPrecios || []).forEach((cp) => {
      if (cp.CodigoPresentacion) nombres.add(cp.CodigoPresentacion);
      else if (cp.NombreProducto) nombres.add(cp.NombreProducto);
    });
    return Array.from(nombres);
  }, [catalogoPrecios]);

  const calculosNota = useMemo(() => {
    const items = formNota.items || [];
    let totalPaquetes = 0;
    let totalBonificacion = 0;
    let totalNeto = 0;
    items.forEach((it) => {
      const cant = parseInt(it.paquetes, 10) || 0;
      const pu = parseFloat(it.precio_unitario) || 0;
      if (it.es_bonificacion) totalBonificacion += cant;
      else {
        totalPaquetes += cant;
        totalNeto += cant * pu;
      }
    });
    return {
      totalPaquetes,
      totalBonificacion,
      totalNeto: Math.round(totalNeto * 100) / 100,
    };
  }, [formNota.items]);

  const agregarFilaItem = () => {
    setFormNota((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        { id: Date.now(), presentacion: "MEGA 12R", paquetes: "1", precio_unitario: "120.00", es_bonificacion: false },
      ],
    }));
  };

  const eliminarFilaItem = (id) => {
    setFormNota((prev) => {
      if (prev.items.length <= 1) {
        toast.info("Debe haber al menos un ítem en la nota.");
        return prev;
      }
      return { ...prev, items: prev.items.filter((it) => it.id !== id) };
    });
  };

  const actualizarFilaItem = (id, campo, valor) => {
    setFormNota((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id !== id) return it;
        const actualizado = { ...it, [campo]: valor };
        if (campo === "presentacion") {
          const matchCat = catalogoPrecios.find(
            (p) => (p.CodigoPresentacion || p.NombreProducto) === valor
          );
          if (matchCat && (matchCat.precio_venta ?? matchCat.PrecioUnitario) != null) {
            actualizado.precio_unitario = Number(matchCat.precio_venta ?? matchCat.PrecioUnitario).toFixed(2);
          } else {
            const matchBase = PRODUCTOS_BASE.find((p) => p.nombre === valor);
            if (matchBase) actualizado.precio_unitario = Number(matchBase.precio).toFixed(2);
          }
        }
        return actualizado;
      }),
    }));
  };

  const ajustarCantidadPaquetes = (id, delta) => {
    setFormNota((prev) => ({
      ...prev,
      items: prev.items.map((it) => {
        if (it.id !== id) return it;
        const actual = parseInt(it.paquetes, 10) || 0;
        return { ...it, paquetes: String(Math.max(0, actual + delta)) };
      }),
    }));
  };

  const cargarPresentacionesEstandar = () => {
    setFormNota((prev) => ({
      ...prev,
      items: PRODUCTOS_BASE.map((pb, idx) => ({
        id: Date.now() + idx,
        presentacion: pb.nombre,
        paquetes: "0",
        precio_unitario: Number(pb.precio).toFixed(2),
        es_bonificacion: false,
      })),
    }));
  };

  const generarNumeroNota = () => {
    const d = new Date();
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const rnd = Math.floor(100 + Math.random() * 900);
    setFormNota((prev) => ({ ...prev, numero_nota: `NV-${yy}${mm}${dd}-${rnd}` }));
  };

  const hayFiltrosActivos = Boolean(
    busqueda.trim() ||
      filtroEstadoPago !== "TODOS" ||
      filtroCliente !== "TODOS" ||
      filtroChofer !== "TODOS" ||
      fechaDesde ||
      fechaHasta
  );

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltroEstadoPago("TODOS");
    setFiltroCliente("TODOS");
    setFiltroChofer("TODOS");
    setFechaDesde("");
    setFechaHasta("");
    setPagina(1);
  };

  const cargarDatos = useCallback(async () => {
    try {
      setCargando(true);
      const sid = sucursal === "todas" ? null : sucursal;
      const cacheKeyClientes = `contabilidad:clientesCxC:${sid || "todas"}`;
      const cacheKeyChoferes = `contabilidad:choferesNV:${sid || "todas"}`;

      let clientesData = cache.get(cacheKeyClientes);
      let choferesData = cache.get(cacheKeyChoferes);

      const peticiones = [
        ObtenerNotasVenta({
          page: pagina,
          limit: limite,
          idCliente: filtroCliente !== "TODOS" ? Number(filtroCliente) : null,
          idChofer: filtroChofer !== "TODOS" ? Number(filtroChofer) : null,
          estadoPago: filtroEstadoPago !== "TODOS" ? filtroEstadoPago : null,
          fechaDesde: fechaDesde || null,
          fechaHasta: fechaHasta || null,
          busqueda: busqueda.trim(),
          idSucursal: sid,
        }),
      ];

      if (!clientesData) peticiones.push(ObtenerClientesCxC(sid).catch(() => []));
      if (!choferesData) peticiones.push(ObtenerRepartidores(sid).catch(() => []));

      const resultados = await Promise.all(peticiones);
      const notasRes = resultados[0];

      let idx = 1;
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

      const items = Array.isArray(notasRes) ? notasRes : notasRes?.items || [];
      setNotas(items);
      const total = notasRes?.total != null ? notasRes.total : items.length;
      setTotalRegistros(total);
      setTotalPaginas(notasRes?.total_paginas || Math.max(1, Math.ceil(total / limite)));
      setClientes(clientesData);
      setChoferes(choferesData);
    } catch {
      toast.error("No se pudieron cargar las notas de venta. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargando(false);
    }
  }, [pagina, limite, filtroCliente, filtroChofer, filtroEstadoPago, fechaDesde, fechaHasta, busqueda, sucursal]);

  useEffect(() => {
    if (cargandoAlcance) return;
    const timer = setTimeout(() => {
      cargarDatos();
    }, 220);
    return () => clearTimeout(timer);
  }, [cargarDatos, cargandoAlcance]);

  const verDetalle = async (nota, autoImprimir = false) => {
    setNotaSeleccionada(nota);
    try {
      const data = await ObtenerNotaVentaDetalle(nota.IdNotaVenta);
      setDetalleNota(data);
      setModalDetalleOpen(true);
      if (autoImprimir) {
        setTimeout(() => window.print(), 250);
      }
    } catch {
      toast.error("No se pudo cargar el detalle de la nota de venta.");
    }
  };

  const abrirPagoRapido = (nota) => {
    setNotaSeleccionada(nota);
    setMontoPagoRapido(String(Number(nota.SaldoPendiente || 0).toFixed(2)));
    setMetodoPagoRapido("Efectivo");
    setRefPagoRapido("");
    setModalPagoRapidoOpen(true);
  };

  const handleConfirmarPagoRapido = async (e) => {
    e.preventDefault();
    if (!notaSeleccionada) return;
    const monto = parseFloat(montoPagoRapido);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingresa un monto válido mayor a 0.");
      return;
    }
    const idCuenta = notaSeleccionada.IdCuentaCobrar || notaSeleccionada.id_cuenta_cobrar;
    if (!idCuenta) {
      toast.info("Esta nota no tiene una cuenta por cobrar activa asociada. Revisa su detalle.");
      setModalPagoRapidoOpen(false);
      verDetalle(notaSeleccionada);
      return;
    }

    try {
      setGuardandoPagoRapido(true);
      await RegistrarAbonoDirectoCxC({
        id_cuenta_cobrar: Number(idCuenta),
        monto_abono: monto,
        metodo_pago: metodoPagoRapido,
        numero_referencia: refPagoRapido.trim() || null,
        observaciones: `Pago registrado desde Nota de Venta ${notaSeleccionada.NumeroNota}`,
      });
      toast.success("Pago registrado correctamente con impacto en Caja.");
      invalidateContabilidad();
      setModalPagoRapidoOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo registrar el pago. Intenta nuevamente.");
    } finally {
      setGuardandoPagoRapido(false);
    }
  };

  const handleCrearNota = async (e) => {
    e.preventDefault();
    if (!formNota.numero_nota.trim()) {
      toast.error("Ingresa el número de nota de venta.");
      return;
    }

    let idCli = null;
    let clienteLibre = null;
    if (formNota.tipo_cliente === "registrado") {
      idCli = parseInt(formNota.id_cliente, 10);
      if (isNaN(idCli) || !idCli) {
        toast.error("Selecciona un cliente registrado.");
        return;
      }
    } else {
      clienteLibre = formNota.cliente_nombre_libre.trim();
      if (!clienteLibre) {
        toast.error("Ingresa el nombre del cliente ocasional.");
        return;
      }
    }

    const sidEmision = Number(formNota.id_sucursal) || (sucursal !== "todas" ? Number(sucursal) : 1);
    const detalles = (formNota.items || [])
      .filter((it) => (parseInt(it.paquetes, 10) || 0) > 0)
      .map((it) => {
        const cant = parseInt(it.paquetes, 10) || 0;
        const pu = it.es_bonificacion ? 0 : parseFloat(it.precio_unitario) || 0;
        return {
          presentacion: it.presentacion.trim() || "Papel",
          paquetes_entregados: cant,
          precio_unitario: pu,
          subtotal: it.es_bonificacion ? 0 : cant * pu,
          es_bonificacion_bandeo: Boolean(it.es_bonificacion),
        };
      });

    if (detalles.length === 0) {
      toast.error("Ingresa al menos un producto con cantidad mayor a 0.");
      return;
    }

    const subtotal = calculosNota.totalNeto;
    const obsArray = [];
    if (formNota.numero_entrega.trim()) obsArray.push(`N° Entrega: ${formNota.numero_entrega.trim()}`);
    if (formNota.destino.trim()) obsArray.push(`Destino: ${formNota.destino.trim()}`);
    if (formNota.observaciones.trim()) obsArray.push(formNota.observaciones.trim());

    try {
      setGuardandoNota(true);
      await CrearNotaVenta({
        id_cliente: idCli,
        cliente_nombre_libre: clienteLibre,
        id_sucursal: sidEmision,
        numero_nota: formNota.numero_nota.trim(),
        numero_entrega: formNota.numero_entrega.trim() || null,
        destino_departamento: formNota.destino.trim() || "Sucre",
        numero_camion: formNota.numero_camion.trim() || null,
        chofer: formNota.chofer.trim() || null,
        placa: formNota.placa.trim() || null,
        flete_chofer: parseFloat(formNota.flete_chofer) || 0,
        bonificacion_paquetes: calculosNota.totalBonificacion,
        condicion_venta: formNota.condicion_venta,
        metodo_pago: formNota.condicion_venta === "Contado" ? formNota.metodo_pago : "Credito",
        dias_credito: formNota.condicion_venta === "Crédito" ? parseInt(formNota.dias_credito, 10) || 15 : 0,
        subtotal,
        total_neto: subtotal,
        monto_efectivo: formNota.condicion_venta === "Contado" && formNota.metodo_pago === "Efectivo" ? subtotal : 0,
        monto_qr: formNota.condicion_venta === "Contado" && formNota.metodo_pago === "QR / Transferencia" ? subtotal : 0,
        monto_credito: formNota.condicion_venta === "Crédito" ? subtotal : 0,
        observaciones: obsArray.join(" | ") || null,
        detalles,
      });

      toast.success("Nota de venta registrada correctamente.");
      invalidateContabilidad();
      setModalNuevaOpen(false);
      setFormNota(valorInicialForm());
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo guardar la nota de venta. Intenta nuevamente.");
    } finally {
      setGuardandoNota(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Notas de Venta"
        icono={FileText}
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
          className="h-8 rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 text-xs font-medium"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D] dark:text-emerald-400" />
          <span>Importar Excel</span>
        </Button>
        <Button
          type="button"
          variant="brand"
          onClick={() => {
            setFormNota((prev) => ({
              ...prev,
              id_sucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : prev.id_sucursal || 1,
            }));
            setModalNuevaOpen(true);
          }}
          className="h-8 rounded flex items-center gap-1.5 text-xs font-medium shadow-none"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          <span>Nueva Nota</span>
        </Button>
      </PageHeader>

      {/* Tarjetas Resumen compactas */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Total Notas
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1.5">
            {totalRegistros}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Pagadas
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#15803D] dark:text-emerald-400 mt-1.5">
            {(notas || []).filter((n) => n.EstadoPago === "Pagado").length}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Parciales
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0369A1] dark:text-sky-300 mt-1.5">
            {(notas || []).filter((n) => n.EstadoPago === "Parcial").length}
          </div>
        </div>
        <div className="bg-[#FFFBEB] dark:bg-amber-950/40 p-3.5 rounded border border-[#FDE68A] dark:border-amber-800">
          <span className="text-[11px] font-semibold text-[#B45309] dark:text-amber-300 uppercase tracking-wider">
            Pendientes
          </span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#B45309] dark:text-amber-300 mt-1.5">
            {(notas || []).filter((n) => n.EstadoPago === "Pendiente").length}
          </div>
        </div>
      </div>

      {/* Tabla + Barra Completa de Filtros */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-400 dark:text-slate-500" />
              <Input
                placeholder="Buscar N° nota, cliente, chofer o placa..."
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
                { id: "Pagado", label: "Pagado" },
                { id: "Parcial", label: "Parcial" },
                { id: "Pendiente", label: "Pendiente" },
                { id: "Anulado", label: "Anulado" },
              ]}
              valorSeleccionado={filtroEstadoPago}
              alSeleccionar={(val) => {
                setFiltroEstadoPago(val);
                setPagina(1);
              }}
            />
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
              <option value="TODOS">Todos los choferes / vendedores</option>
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
                <th className="px-3 py-2">N° Nota</th>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Chofer / Vendedor</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Cobrado / Saldo</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <SkeletonRow key={idx} cols={8} rowIdx={idx} />
                ))
              ) : notas.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-500 dark:text-slate-400">
                    No se encontraron notas de venta con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                notas.map((n, idx) => {
                  const total = Number(n.TotalNeto || 0);
                  const saldo = Number(n.SaldoPendiente ?? 0);
                  const cobrado = Math.max(0, total - saldo);
                  const estado = n.EstadoPago || (saldo <= 0 ? "Pagado" : cobrado > 0 ? "Parcial" : "Pendiente");

                  return (
                    <tr
                      key={n.IdNotaVenta || n.NumeroNota || `nota-${idx}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <td className="px-3 py-2 text-xs font-mono font-semibold text-[#157A9E] dark:text-[#38BDF8] whitespace-nowrap">
                        {n.NumeroNota}
                      </td>
                      <td className="px-3 py-2 text-xs font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {n.FechaEmision ? new Date(n.FechaEmision).toLocaleDateString("es-BO") : "-"}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {n.RazonSocial || n.NombreComercial}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {n.Ciudad || "Sucre"}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {n.Chofer || "Venta Directa"}
                        </div>
                        {n.Placa && (
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {n.Placa}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        Bs. {total.toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="text-[#15803D] dark:text-[#4ADE80] font-semibold">
                          Bs. {cobrado.toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                        </div>
                        <div
                          className={`text-[11px] ${
                            saldo > 0
                              ? "text-[#B91C1C] dark:text-[#F87171] font-semibold"
                              : "text-slate-400"
                          }`}
                        >
                          Saldo: Bs. {saldo.toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <StatusBadge
                          estado={estado}
                          variant={
                            estado === "Pagado"
                              ? "success"
                              : estado === "Parcial"
                                ? "info"
                                : estado === "Anulado"
                                  ? "danger"
                                  : "warning"
                          }
                          label={estado}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => verDetalle(n, false)}
                            className="h-7 px-2 text-[11px] gap-1 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Ver Detalle"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#1C96C5]" />
                            <span>Detalle</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => verDetalle(n, true)}
                            className="h-7 w-7 p-0 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Imprimir Comprobante"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </Button>
                          {saldo > 0 && estado !== "Anulado" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => abrirPagoRapido(n)}
                              className="h-7 px-2 text-[11px] gap-1 text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534] bg-[#F0FDF4] dark:bg-[#052E16]"
                              title="Registrar o ver pagos"
                            >
                              <CreditCard className="h-3 w-3" />
                              <span>Pagos</span>
                            </Button>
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
          indiceInicio={notas.length > 0 ? (pagina - 1) * limite + 1 : 0}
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

      {/* MODAL PAGO RÁPIDO DESDE NOTA DE VENTA */}
      <Dialog open={modalPagoRapidoOpen} onOpenChange={setModalPagoRapidoOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#15803D]" />
              Registrar Pago — {notaSeleccionada?.NumeroNota}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleConfirmarPagoRapido} className="space-y-3 pt-2 text-xs">
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex justify-between">
              <span className="text-slate-600 dark:text-slate-400">Saldo pendiente:</span>
              <span className="font-mono font-bold text-[#B91C1C] dark:text-[#F87171]">
                Bs. {Number(notaSeleccionada?.SaldoPendiente || 0).toFixed(2)}
              </span>
            </div>
            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Monto a Cobrar (Bs.) *
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.10"
                required
                value={montoPagoRapido}
                onChange={(e) => setMontoPagoRapido(e.target.value)}
                className="h-8 font-mono text-right font-bold text-xs"
              />
            </div>
            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Método de Pago
              </label>
              <select
                value={metodoPagoRapido}
                onChange={(e) => setMetodoPagoRapido(e.target.value)}
                className="w-full h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-900 dark:text-slate-100"
              >
                <option value="Efectivo">Efectivo</option>
                <option value="QR / Transferencia">QR / Transferencia</option>
              </select>
            </div>
            <div>
              <label className="font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Referencia / Comprobante
              </label>
              <Input
                value={refPagoRapido}
                onChange={(e) => setRefPagoRapido(e.target.value)}
                placeholder="Opcional en efectivo, recomendado en QR"
                className="h-8 text-xs font-mono"
              />
            </div>
            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalPagoRapidoOpen(false)} className="h-8 text-xs">
                Cancelar
              </Button>
              <Button type="submit" disabled={guardandoPagoRapido} className="h-8 text-xs bg-[#15803D] hover:bg-green-800 text-white border-0">
                {guardandoPagoRapido ? "Registrando..." : "Confirmar Pago"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL REGISTRAR NOTA (CON BOTÓN - ROJO Y CANTIDADES EDITABLES POR TECLADO) */}
      {modalNuevaOpen && (
        <Dialog open={modalNuevaOpen} onOpenChange={setModalNuevaOpen}>
          <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
                <Truck className="h-4 w-4 text-[#1C96C5]" />
                Nueva Nota de Venta
              </DialogTitle>
            </DialogHeader>

            <form onSubmit={handleCrearNota} className="space-y-3.5 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Sucursal *
                  </label>
                  {esMultisede ? (
                    <select
                      required
                      value={formNota.id_sucursal || 1}
                      onChange={(e) => setFormNota({ ...formNota, id_sucursal: Number(e.target.value) })}
                      className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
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
                    <div className="flex items-center gap-1.5 h-8 px-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold">
                      <Building size={13} className="text-[#1C96C5]" />
                      <span>{nombreSucursalActual}</span>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      N° Nota *
                    </label>
                    <button
                      type="button"
                      onClick={generarNumeroNota}
                      className="text-[11px] text-[#1C96C5] hover:underline flex items-center gap-1 font-medium"
                    >
                      <Sparkles className="w-3 h-3" /> Auto
                    </button>
                  </div>
                  <Input
                    required
                    value={formNota.numero_nota}
                    onChange={(e) => setFormNota({ ...formNota, numero_nota: e.target.value })}
                    placeholder="NV-2612-001"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    N° Entrega
                  </label>
                  <Input
                    value={formNota.numero_entrega}
                    onChange={(e) => setFormNota({ ...formNota, numero_entrega: e.target.value })}
                    placeholder="Opcional"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Ciudad
                  </label>
                  <select
                    value={formNota.destino}
                    onChange={(e) => setFormNota({ ...formNota, destino: e.target.value })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <option value="Sucre">Sucre</option>
                    <option value="Potosí">Potosí</option>
                    <option value="Tarija">Tarija</option>
                    <option value="Cochabamba">Cochabamba</option>
                    <option value="Oruro">Oruro</option>
                    <option value="La Paz">La Paz</option>
                    <option value="Santa Cruz">Santa Cruz</option>
                  </select>
                </div>
              </div>

              {/* Cliente */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                    Cliente
                  </span>
                  <div className="flex rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setFormNota({ ...formNota, tipo_cliente: "registrado" })}
                      className={`h-6 px-2.5 rounded text-[11px] flex items-center gap-1.5 ${
                        formNota.tipo_cliente === "registrado"
                          ? "bg-[#1C96C5] text-white font-medium"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      <UserCheck className="w-3 h-3" /> Registrado
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormNota({ ...formNota, tipo_cliente: "ocasional" })}
                      className={`h-6 px-2.5 rounded text-[11px] flex items-center gap-1.5 ${
                        formNota.tipo_cliente === "ocasional"
                          ? "bg-[#1C96C5] text-white font-medium"
                          : "text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      <UserPlus className="w-3 h-3" /> Ocasional
                    </button>
                  </div>
                </div>

                {formNota.tipo_cliente === "registrado" ? (
                  <select
                    required
                    value={formNota.id_cliente}
                    onChange={(e) => {
                      const id = e.target.value;
                      const cli = clientes.find((c) => String(c.IdCliente) === id);
                      setFormNota({
                        ...formNota,
                        id_cliente: id,
                        destino: cli?.Ciudad || formNota.destino,
                      });
                    }}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Seleccione Cliente...</option>
                    {(clientes || []).map((c) => (
                      <option key={c.IdCliente} value={c.IdCliente}>
                        {c.RazonSocial || c.NombreComercial} ({c.Ciudad || "Sucre"})
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    required
                    value={formNota.cliente_nombre_libre}
                    onChange={(e) => setFormNota({ ...formNota, cliente_nombre_libre: e.target.value })}
                    placeholder="Nombre o razón social del cliente"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                  />
                )}
              </div>

              {/* Condición & Transporte */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Condición</label>
                  <select
                    value={formNota.condicion_venta}
                    onChange={(e) => setFormNota({ ...formNota, condicion_venta: e.target.value })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                  >
                    <option value="Contado">Contado</option>
                    <option value="Crédito">Crédito</option>
                  </select>
                </div>

                {formNota.condicion_venta === "Contado" ? (
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Método de Pago</label>
                    <select
                      value={formNota.metodo_pago}
                      onChange={(e) => setFormNota({ ...formNota, metodo_pago: e.target.value })}
                      className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
                    >
                      <option value="Efectivo">Efectivo</option>
                      <option value="QR / Transferencia">QR / Transferencia</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Días de Crédito</label>
                    <Input
                      type="number"
                      min="1"
                      max="180"
                      value={formNota.dias_credito}
                      onChange={(e) => setFormNota({ ...formNota, dias_credito: e.target.value })}
                      className="text-xs h-8 font-mono text-right"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Chofer / Vendedor</label>
                  <Input
                    value={formNota.chofer}
                    onChange={(e) => setFormNota({ ...formNota, chofer: e.target.value })}
                    placeholder="Nombre del chofer"
                    className="text-xs h-8"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-slate-600 dark:text-slate-400 block mb-1">Placa</label>
                  <Input
                    value={formNota.placa}
                    onChange={(e) => setFormNota({ ...formNota, placa: e.target.value })}
                    placeholder="3021-XRT"
                    className="text-xs h-8 font-mono"
                  />
                </div>
              </div>

              {/* Tabla dinámica de productos con botón - ROJO y cantidad editable por teclado */}
              <div className="border border-slate-200 dark:border-slate-800 rounded p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Productos a Despachar
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={cargarPresentacionesEstandar}
                      className="h-7 text-[11px] px-2.5 rounded gap-1"
                    >
                      <RefreshCw className="w-3 h-3 text-[#1C96C5]" />
                      <span>Cargar Estándar</span>
                    </Button>
                    <Button
                      type="button"
                      onClick={agregarFilaItem}
                      className="h-7 text-[11px] px-2.5 rounded bg-[#15803D] hover:bg-green-800 text-white border-0 gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Agregar Fila</span>
                    </Button>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Presentación</th>
                        <th className="px-3 py-2 text-center w-40">Cantidad</th>
                        <th className="px-3 py-2 text-right w-28">P. Unit (Bs.)</th>
                        <th className="px-3 py-2 text-center w-20">Bonif.</th>
                        <th className="px-3 py-2 text-right w-28">Subtotal</th>
                        <th className="px-3 py-2 text-center w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {formNota.items.map((it) => {
                        const cant = parseInt(it.paquetes, 10) || 0;
                        const pu = parseFloat(it.precio_unitario) || 0;
                        const sub = it.es_bonificacion ? 0 : cant * pu;
                        return (
                          <tr key={it.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/70">
                            <td className="px-3 py-2">
                              <select
                                value={it.presentacion}
                                onChange={(e) => actualizarFilaItem(it.id, "presentacion", e.target.value)}
                                className="w-full text-xs h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-medium text-slate-800 dark:text-slate-200"
                              >
                                {listaPresentacionesDisponibles.map((nom) => (
                                  <option key={nom} value={nom}>
                                    {nom}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => ajustarCantidadPaquetes(it.id, -1)}
                                  aria-label="Disminuir cantidad"
                                  className="h-7 w-7 inline-flex items-center justify-center rounded border bg-red-50 text-red-700 border-red-300 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800 shrink-0 transition-colors"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <Input
                                  type="number"
                                  min="0"
                                  inputMode="numeric"
                                  value={it.paquetes}
                                  onChange={(e) => actualizarFilaItem(it.id, "paquetes", e.target.value)}
                                  className="text-xs h-7 w-16 rounded border-slate-300 dark:border-slate-700 font-mono text-center font-bold px-1"
                                />
                                <button
                                  type="button"
                                  onClick={() => ajustarCantidadPaquetes(it.id, 1)}
                                  aria-label="Aumentar cantidad"
                                  className="h-7 w-7 inline-flex items-center justify-center rounded border bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800 shrink-0 transition-colors"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                disabled={it.es_bonificacion}
                                value={it.es_bonificacion ? "0.00" : it.precio_unitario}
                                onChange={(e) => actualizarFilaItem(it.id, "precio_unitario", e.target.value)}
                                className="text-xs h-7 rounded border-slate-300 dark:border-slate-700 font-mono text-right"
                              />
                            </td>
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={it.es_bonificacion}
                                onChange={(e) => actualizarFilaItem(it.id, "es_bonificacion", e.target.checked)}
                                className="rounded text-[#1C96C5] w-3.5 h-3.5"
                              />
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                              Bs. {sub.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => eliminarFilaItem(it.id)}
                                className="text-slate-400 hover:text-red-600 p-1 rounded"
                                title="Eliminar fila"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 p-2.5 flex justify-between items-center text-xs">
                  <span className="text-slate-600 dark:text-slate-400">
                    Total Paquetes: <strong className="font-mono text-slate-900 dark:text-slate-100">{calculosNota.totalPaquetes}</strong>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-base text-[#157A9E] dark:text-[#38BDF8]">
                    Total: Bs. {calculosNota.totalNeto.toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Observaciones
                </label>
                <Textarea
                  rows={2}
                  value={formNota.observaciones}
                  onChange={(e) => setFormNota({ ...formNota, observaciones: e.target.value })}
                  placeholder="Observaciones del despacho..."
                  className="text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>

              <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setModalNuevaOpen(false)} className="h-8 rounded text-xs">
                  Cancelar
                </Button>
                <Button type="submit" variant="brand" disabled={guardandoNota} className="h-8 rounded text-xs font-medium">
                  {guardandoNota ? "Guardando..." : "Emitir Nota de Venta"}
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
        titulo="Importar Notas de Venta"
        tipoImportacion="notas-venta"
        descripcion="Sube tu archivo Excel o procesa el control oficial predeterminado para registrar notas de venta."
        archivoPredeterminadoNombre="5_CONTROL NOTAS DE VENTA AGOSTO_2026.XLSX"
        onImportar={ImportarNotasVenta}
        onCompletado={async () => {
          await cargarDatos();
        }}
      />

      {/* MODAL DETALLE IMPRIMIBLE DE LA NOTA */}
      {modalDetalleOpen && (
        <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
          <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
            <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-row items-center justify-between print:hidden">
              <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
                <FileText className="h-4 w-4 text-[#1C96C5]" />
                <span>Nota de Venta: {detalleNota?.NumeroNota || notaSeleccionada?.NumeroNota}</span>
              </DialogTitle>
              <Button
                type="button"
                variant="brand"
                onClick={() => window.print()}
                className="gap-1.5 h-8 text-xs font-medium px-3 rounded"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Imprimir Comprobante</span>
              </Button>
            </DialogHeader>

            {detalleNota && (
              <div className="space-y-4 print:p-0 pt-1">
                <div className="border-b-2 border-slate-900 dark:border-slate-700 pb-3 flex justify-between items-start">
                  <div>
                    <h1 className="text-base font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
                      Empresa de Papel Blanquita (Shema Asociados S.R.L.)
                    </h1>
                    <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase">
                      División Comercial y Despacho • Sucre, Bolivia
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] font-semibold uppercase text-slate-500 block">NOTA N°</span>
                    <span className="text-base font-mono font-bold text-[#157A9E] dark:text-[#38BDF8]">
                      {detalleNota.NumeroNota || "NV-000"}
                    </span>
                    <span className="text-xs font-mono text-slate-700 dark:text-slate-300 block">
                      {detalleNota.FechaVenta ? new Date(detalleNota.FechaVenta).toLocaleDateString("es-BO") : "-"}
                    </span>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <strong className="text-slate-500 block uppercase text-[10px]">Cliente:</strong>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleNota.Cliente?.RazonSocial}</span>
                  </div>
                  <div>
                    <strong className="text-slate-500 block uppercase text-[10px]">Ciudad:</strong>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleNota.Cliente?.Ciudad || "Sucre"}</span>
                  </div>
                  <div>
                    <strong className="text-slate-500 block uppercase text-[10px]">Chofer / Vendedor:</strong>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleNota.Chofer || "Venta Directa"}</span>
                  </div>
                  <div>
                    <strong className="text-slate-500 block uppercase text-[10px]">Condición:</strong>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{detalleNota.CondicionVenta}</span>
                  </div>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider">
                      <tr>
                        <th className="px-3 py-2">Presentación</th>
                        <th className="px-3 py-2 text-center">Cantidad</th>
                        <th className="px-3 py-2 text-right">Precio Unitario</th>
                        <th className="px-3 py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {!detalleNota.Detalles || detalleNota.Detalles.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-400">
                            Sin ítems detallados.
                          </td>
                        </tr>
                      ) : (
                        detalleNota.Detalles.map((d, idx) => (
                          <tr key={d.IdDetalleNota || d.IdDetalleNotaVenta || idx}>
                            <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                              {d.Presentacion || d.NombreProducto || "Producto"}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-bold">
                              {d.PaquetesEntregados ?? d.Cantidad ?? 1}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">
                              Bs. {Number(d.PrecioUnitario || 0).toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                              Bs. {Number(d.Subtotal || 0).toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-between items-center p-3 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Total Neto:</span>
                  <span className="font-mono tabular-nums font-bold text-base text-[#157A9E] dark:text-[#38BDF8]">
                    Bs. {Number(detalleNota.TotalNeto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            )}

            <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 print:hidden">
              <Button variant="outline" onClick={() => setModalDetalleOpen(false)} className="h-8 rounded text-xs">
                Cerrar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
