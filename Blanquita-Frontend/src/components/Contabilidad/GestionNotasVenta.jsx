import React, { useState, useEffect, useCallback, useMemo } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import {
  Truck,
  PlusCircle,
  Search,
  Eye,
  CheckCircle2,
  Clock,
  Calendar,
  Package,
  Layers,
  DollarSign,
  MapPin,
  Tag,
  ChevronLeft,
  ChevronRight,
  Printer,
  FileText,
  AlertCircle,
  Building,
  Trash2,
  Plus,
  Sparkles,
  RefreshCw,
  UserCheck,
  UserPlus
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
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
} from "@/services/Contabilidad/cuentasCobrarService";
import { ObtenerPrecios } from "@/services/Logistica/PrecioService";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import FiltroEstadoPills from "@/components/common/FiltroEstadoPills";
import { SkeletonRow } from "@/components/common/LoadingStates";
import ModalImportarExcel from "./ModalImportarExcel";
import StatusBadge from "@/components/common/StatusBadge";
import { ImportarNotasVenta } from "@/services/Contabilidad/importacionService";
import { FileSpreadsheet } from "lucide-react";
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
  const [cargando, setCargando] = useState(true);

  // Filtros y paginación
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstadoPago, setFiltroEstadoPago] = useState("TODOS");
  const [pagina, setPagina] = useState(1);
  const [limite, setLimite] = useState(15);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Modales
  const [modalNuevaOpen, setModalNuevaOpen] = useState(false);
  const [modalDetalleOpen, setModalDetalleOpen] = useState(false);
  const [modalImportarOpen, setModalImportarOpen] = useState(false);
  const [notaSeleccionada, setNotaSeleccionada] = useState(null);
  const [detalleNota, setDetalleNota] = useState(null);

  // Formulario Nueva Nota
  const valorInicialForm = useCallback(() => ({
    numero_nota: "",
    numero_entrega: "",
    destino: "Sucre",
    tipo_cliente: "registrado", // "registrado" | "ocasional"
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
      { id: 1, presentacion: "MEGA 12R", paquetes: "0", precio_unitario: "120.00", es_bonificacion: false }
    ],
  }), [sucursal]);

  const [formNota, setFormNota] = useState(valorInicialForm);
  const [catalogoPrecios, setCatalogoPrecios] = useState([]);
  const [guardandoNota, setGuardandoNota] = useState(false);

  // Cargar catálogo de precios oficial de la sucursal seleccionada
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

  // Lista unificada de nombres de presentaciones
  const listaPresentacionesDisponibles = useMemo(() => {
    const nombres = new Set(PRODUCTOS_BASE.map((p) => p.nombre));
    (catalogoPrecios || []).forEach((cp) => {
      if (cp.CodigoPresentacion) nombres.add(cp.CodigoPresentacion);
      else if (cp.NombreProducto) nombres.add(cp.NombreProducto);
    });
    return Array.from(nombres);
  }, [catalogoPrecios]);

  // Cálculo en tiempo real de subtotales y totales
  const calculosNota = useMemo(() => {
    const items = formNota.items || [];
    let totalPaquetes = 0;
    let totalBonificacion = 0;
    let totalNeto = 0;

    items.forEach((it) => {
      const cant = parseInt(it.paquetes, 10) || 0;
      const pu = parseFloat(it.precio_unitario) || 0;
      if (it.es_bonificacion) {
        totalBonificacion += cant;
      } else {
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

  // Manejadores de filas dinámicas
  const agregarFilaItem = () => {
    setFormNota((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          id: Date.now(),
          presentacion: "MEGA 12R",
          paquetes: "0",
          precio_unitario: "120.00",
          es_bonificacion: false,
        },
      ],
    }));
  };

  const eliminarFilaItem = (id) => {
    setFormNota((prev) => {
      if (prev.items.length <= 1) {
        toast.info("Debe haber al menos una fila de producto en la nota.");
        return prev;
      }
      return {
        ...prev,
        items: prev.items.filter((it) => it.id !== id),
      };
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
          if (matchCat && matchCat.PrecioUnitario != null) {
            actualizado.precio_unitario = Number(matchCat.PrecioUnitario).toFixed(2);
          } else {
            const matchBase = PRODUCTOS_BASE.find((p) => p.nombre === valor);
            if (matchBase) {
              actualizado.precio_unitario = Number(matchBase.precio).toFixed(2);
            }
          }
        }
        return actualizado;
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
    toast.info("Se cargaron las 7 presentaciones estándar de Papelera Blanquita.");
  };

  const generarNumeroNota = () => {
    const d = new Date();
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const rnd = Math.floor(100 + Math.random() * 900);
    setFormNota((prev) => ({ ...prev, numero_nota: `NV-${yy}${mm}${dd}-${rnd}` }));
  };

  const cargarDatos = useCallback(async () => {
    try {
      setCargando(true);
      const sid = sucursal === "todas" ? null : sucursal;
      const cacheKeyClientes = `contabilidad:clientesCxC:${sid || "todas"}`;

      let clientesData = cache.get(cacheKeyClientes);
      const peticiones = [
        ObtenerNotasVenta({
          page: pagina,
          limit: limite,
          estadoPago: filtroEstadoPago !== "TODOS" ? filtroEstadoPago : null,
          busqueda: busqueda.trim(),
          idSucursal: sid,
        }),
      ];

      if (!clientesData) {
        peticiones.push(ObtenerClientesCxC(sid).catch(() => []));
      }

      const resultados = await Promise.all(peticiones);
      const notasRes = resultados[0];

      if (!clientesData) {
        const cRes = resultados[1];
        clientesData = Array.isArray(cRes) ? cRes : cRes?.items || [];
        cache.set(cacheKeyClientes, clientesData, 300);
      }

      const items = Array.isArray(notasRes) ? notasRes : (notasRes?.items || []);
      setNotas(items);
      const total = notasRes?.total != null ? notasRes.total : items.length;
      setTotalRegistros(total);
      setTotalPaginas(notasRes?.total_paginas || Math.max(1, Math.ceil(total / limite)));

      setClientes(clientesData);
    } catch (err) {
      toast.error("Error al cargar notas de venta: " + err.message);
    } finally {
      setCargando(false);
    }
  }, [pagina, limite, filtroEstadoPago, busqueda, sucursal]);

  // Sincronización eficiente con debounce de 250 ms para búsqueda
  useEffect(() => {
    if (cargandoAlcance) return;
    const timer = setTimeout(() => {
      cargarDatos();
    }, 250);
    return () => clearTimeout(timer);
  }, [cargarDatos, cargandoAlcance]);

  const verDetalle = async (nota) => {
    setNotaSeleccionada(nota);
    try {
      const data = await ObtenerNotaVentaDetalle(nota.IdNotaVenta);
      setDetalleNota(data);
      setModalDetalleOpen(true);
    } catch (err) {
      toast.error("Error al cargar detalle: " + err.message);
    }
  };

  const handleCrearNota = async (e) => {
    e.preventDefault();
    if (!formNota.numero_nota.trim()) {
      toast.error("Ingrese el número correlativo de nota de venta");
      return;
    }

    let idCli = null;
    let clienteLibre = null;

    if (formNota.tipo_cliente === "registrado") {
      idCli = parseInt(formNota.id_cliente, 10);
      if (isNaN(idCli) || !idCli) {
        toast.error("Seleccione un cliente registrado de la lista");
        return;
      }
    } else {
      clienteLibre = formNota.cliente_nombre_libre.trim();
      if (!clienteLibre) {
        toast.error("Ingrese el nombre o razón social del cliente ocasional");
        return;
      }
    }

    const sidEmision = Number(formNota.id_sucursal) || (sucursal !== "todas" ? Number(sucursal) : 1);
    if (!sidEmision) {
      toast.error("Seleccione una sucursal específica para emitir notas de venta");
      return;
    }

    const detalles = (formNota.items || [])
      .filter((it) => (parseInt(it.paquetes, 10) || 0) > 0)
      .map((it) => {
        const cant = parseInt(it.paquetes, 10) || 0;
        const pu = it.es_bonificacion ? 0 : (parseFloat(it.precio_unitario) || 0);
        return {
          presentacion: it.presentacion.trim() || "Papel",
          paquetes_entregados: cant,
          precio_unitario: pu,
          subtotal: it.es_bonificacion ? 0 : cant * pu,
          es_bonificacion_bandeo: Boolean(it.es_bonificacion),
        };
      });

    if (detalles.length === 0) {
      toast.error("Debe ingresar al menos una presentación con paquetes despachados (> 0)");
      return;
    }

    const subtotal = calculosNota.totalNeto;

    const obsArray = [];
    if (formNota.numero_entrega.trim()) obsArray.push(`N° Entrega: ${formNota.numero_entrega.trim()}`);
    if (formNota.destino.trim()) obsArray.push(`Destino: ${formNota.destino.trim()}`);
    if (formNota.observaciones.trim()) obsArray.push(formNota.observaciones.trim());
    const obsCompleta = obsArray.join(" | ");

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
        dias_credito: formNota.condicion_venta === "Crédito" ? (parseInt(formNota.dias_credito, 10) || 15) : 0,
        subtotal,
        total_neto: subtotal,
        monto_efectivo: formNota.condicion_venta === "Contado" && formNota.metodo_pago === "Efectivo" ? subtotal : 0,
        monto_qr: formNota.condicion_venta === "Contado" && formNota.metodo_pago === "QR" ? subtotal : 0,
        monto_credito: formNota.condicion_venta === "Crédito" ? subtotal : 0,
        observaciones: obsCompleta || null,
        detalles,
      });

      toast.success("¡Nota de venta y despacho registrado exitosamente!");
      invalidateContabilidad();
      setModalNuevaOpen(false);
      setFormNota(valorInicialForm());
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al crear nota de venta");
    } finally {
      setGuardandoNota(false);
    }
  };

  const esModoTodas = sucursal === "todas";

  return (
    <div className="space-y-4">
      {/* Encabezado Operativo */}
      <PageHeader
        title="Notas de Venta y Despachos"
        subtitle="Control de despachos en camión, fletes de chofer, notas de venta y entregas comerciales."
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
          onClick={() => setModalImportarOpen(true)}
          className="h-8 rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 flex items-center gap-1.5 text-xs font-medium"
          title="Importar control de notas de venta y despachos en camión desde Excel"
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-[#15803D]" />
          <span>Importar Excel</span>
        </Button>
        <Button
          onClick={() => {
            setFormNota((prev) => ({
              ...prev,
              id_sucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : (prev.id_sucursal || 1),
            }));
            setModalNuevaOpen(true);
          }}
          className="h-8 rounded flex items-center gap-1.5 text-xs font-medium shadow-none bg-[#1C96C5] hover:bg-[#157A9E] text-white transition-colors"
          title="Registrar nueva nota de venta"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          <span>Nueva Nota</span>
        </Button>
      </PageHeader>

      {/* Alerta informativa en modo Todas */}
      {esModoTodas && (
        <div className="bg-sky-50 dark:bg-sky-950/70 border border-sky-200 text-sky-800 dark:text-sky-300 text-xs px-3.5 py-2.5 rounded flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-sky-600 shrink-0" />
            <span>
              Visualizando notas de venta consolidadas de todas las sedes (Sucre y Potosí). Puedes emitir una nueva nota pulsando <strong>"Nueva Nota"</strong> y seleccionando la sucursal de emisión.
            </span>
          </div>
          <Button
            size="sm"
            onClick={() => {
              setFormNota((prev) => ({
                ...prev,
                id_sucursal: 1,
              }));
              setModalNuevaOpen(true);
            }}
            className="h-7 text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white shrink-0"
          >
            <PlusCircle className="h-3 w-3 mr-1" />
            Nueva Nota
          </Button>
        </div>
      )}

      {/* Tarjetas Resumen */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Total Despachos</span>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">{totalRegistros}</div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 block">Registros consolidados</span>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Contado</span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#15803D] mt-2">
            {(notas || []).filter((n) => n.CondicionVenta === "Contado").length}
          </div>
          <span className="text-[11px] text-[#15803D] font-medium mt-0.5 block">Cobro inmediato</span>
        </div>
        <div className="bg-white dark:bg-slate-900 p-3.5 rounded border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">Crédito</span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#0369A1] mt-2">
            {(notas || []).filter((n) => n.CondicionVenta === "Crédito").length}
          </div>
          <span className="text-[11px] text-[#0369A1] font-medium mt-0.5 block">Plazo de 15 días</span>
        </div>
        <div className="bg-[#FFFBEB] p-3.5 rounded border border-[#FDE68A] flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-[#B45309] uppercase tracking-wider">Por Cobrar</span>
          <div className="text-xl font-bold font-mono tabular-nums text-[#B45309] mt-2">
            {(notas || []).filter((n) => n.EstadoPago === "Pendiente" || n.EstadoPago === "Parcial").length}
          </div>
          <span className="text-[11px] text-[#B45309] font-medium mt-0.5 block">En seguimiento CxC</span>
        </div>
      </div>

      {/* Tabla */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative flex-1 sm:w-80 w-full">
            <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-400 dark:text-slate-500" />
            <Input
              placeholder="Buscar por N° nota, cliente, chofer o placa..."
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setPagina(1);
              }}
              className="pl-8 h-8 rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-full"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
            <FiltroEstadoPills
              opciones={[
                { id: "TODOS", label: "Todos" },
                { id: "Pagado", label: "Pagado" },
                { id: "Parcial", label: "Parcial" },
                { id: "Pendiente", label: "Pendiente" },
              ]}
              valorSeleccionado={filtroEstadoPago}
              alSeleccionar={(val) => {
                setFiltroEstadoPago(val);
                setPagina(1);
              }}
            />

            <Button
              onClick={() => {
                setFormNota((prev) => ({
                  ...prev,
                  id_sucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : (prev.id_sucursal || 1),
                }));
                setModalNuevaOpen(true);
              }}
              className="h-8 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white flex items-center gap-1.5 text-xs font-semibold px-3 shrink-0"
              title="Registrar nueva nota de venta"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>+ Nueva Nota</span>
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2.5 px-3">N° Nota</th>
                <th className="py-2.5 px-3">Fecha</th>
                <th className="py-2.5 px-3">Cliente / Destino</th>
                <th className="py-2.5 px-3">Camión / Chofer</th>
                <th className="py-2.5 px-3 text-center">Condición</th>
                <th className="py-2.5 px-3 text-right">Flete Chofer</th>
                <th className="py-2.5 px-3 text-right">Total Neto</th>
                <th className="py-2.5 px-3 text-center">Estado Pago</th>
                <th className="py-2.5 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <SkeletonRow key={idx} cols={9} rowIdx={idx} />
                ))
              ) : notas.length === 0 ? (
                <tr>
                  <td colSpan="9" className="py-10 text-center text-slate-500 dark:text-slate-400">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No se encontraron notas de venta con los filtros seleccionados.</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">Puedes registrar una nueva nota de venta manual o cambiar de sucursal.</p>
                    <Button
                      onClick={() => {
                        setFormNota((prev) => ({
                          ...prev,
                          id_sucursal: sucursal !== "todas" && sucursal ? Number(sucursal) : (prev.id_sucursal || 1),
                        }));
                        setModalNuevaOpen(true);
                      }}
                      className="mt-3 h-8 bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-semibold px-4 rounded inline-flex items-center"
                    >
                      <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                      Crear Nueva Nota de Venta
                    </Button>
                  </td>
                </tr>
              ) : (
                notas.map((n, idx) => (
                  <tr key={n.IdNotaVenta || n.NumeroNota || `nota-${idx}`} className="hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 transition-colors">
                    <td className="py-2 px-3 font-mono font-medium text-[#1C96C5]">
                      {n.NumeroNota}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-500 dark:text-slate-400">
                      {n.FechaEmision ? new Date(n.FechaEmision).toLocaleDateString("es-BO") : "-"}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                        {n.RazonSocial || n.NombreComercial}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500">{n.Ciudad || "Sucre"}</div>
                    </td>
                    <td className="py-2 px-3 text-xs">
                      {n.Chofer ? (
                        <>
                          <div className="font-medium text-slate-800 dark:text-slate-200">{n.Chofer}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            Camión #{n.NumeroCamion || "1"} {n.Placa ? `(${n.Placa})` : ""}
                          </div>
                        </>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Entrega Local</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded border text-[11px] font-medium ${
                          n.CondicionVenta === "Contado"
                            ? "border-[#86EFAC] bg-[#F0FDF4] text-[#15803D]"
                            : "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]"
                        }`}
                      >
                        {n.CondicionVenta}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {Number(n.FleteChofer || 0) > 0 ? `Bs. ${Number(n.FleteChofer).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      Bs. {Number(n.TotalNeto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <StatusBadge
                        status={
                          n.EstadoPago === "Pagado"
                            ? "aprobado"
                            : n.EstadoPago === "Parcial"
                            ? "info"
                            : "pendiente"
                        }
                        label={n.EstadoPago}
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => verDetalle(n)}
                        className="h-7 w-7 p-0 rounded text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-800"
                        title="Ver detalle del despacho"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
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
          indiceInicio={notas.length > 0 ? (pagina - 1) * limite + 1 : 0}
          indiceFin={Math.min(pagina * limite, totalRegistros)}
          puedeRetroceder={pagina > 1}
          puedeAvanzar={pagina < totalPaginas}
          cambiarPagina={(p) => setPagina(p)}
          cambiarPageSize={(nuevo) => {
            setLimite(nuevo);
            setPagina(1);
          }}
          opcionesPageSize={[10, 15, 25, 50]}
        />
      </div>

      {/* MODAL REGISTRAR NOTA */}
      {modalNuevaOpen && (
      <Dialog open={modalNuevaOpen} onOpenChange={setModalNuevaOpen}>
        <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <Truck className="h-4 w-4 text-[#1C96C5]" />
              Registrar Nota de Venta y Despacho Manual
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearNota} className="space-y-3.5 pt-1">
            {/* Selector de Sucursal para Multisede */}
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Sucursal de Emisión *
              </label>
              {esMultisede ? (
                <select
                  required
                  value={formNota.id_sucursal || 1}
                  onChange={(e) => setFormNota({ ...formNota, id_sucursal: Number(e.target.value) })}
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                >
                  {(sucursales || sucursalesPermitidas || []).filter((s) => s.id !== "todas").map((s) => (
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
              {sucursal === "todas" && (
                <span className="text-[10px] text-[#B45309] font-medium block mt-1">
                  Nota: El filtro general está en consolidado. Indique expresamente a qué sede pertenece este despacho.
                </span>
              )}
            </div>

            {/* Datos Generales de la Nota */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    N° Nota de Venta *
                  </label>
                  <button
                    type="button"
                    onClick={generarNumeroNota}
                    className="text-[11px] text-[#1C96C5] hover:underline flex items-center gap-1 font-medium"
                    title="Auto-generar sugerencia de número correlativo"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Auto-generar</span>
                  </button>
                </div>
                <Input
                  required
                  value={formNota.numero_nota}
                  onChange={(e) => setFormNota({ ...formNota, numero_nota: e.target.value })}
                  placeholder="Ej: NV-2611-001"
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono font-medium"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  N° Nota de Entrega (Opcional)
                </label>
                <Input
                  value={formNota.numero_entrega}
                  onChange={(e) => setFormNota({ ...formNota, numero_entrega: e.target.value })}
                  placeholder="Ej: NE-308"
                  className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                  Destino / Ciudad
                </label>
                <select
                  value={formNota.destino}
                  onChange={(e) => setFormNota({ ...formNota, destino: e.target.value })}
                  className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                >
                  <option value="Sucre">Sucre</option>
                  <option value="Potosí">Potosí</option>
                  <option value="Cochabamba">Cochabamba</option>
                  <option value="Tarija">Tarija</option>
                  <option value="Oruro">Oruro</option>
                  <option value="La Paz">La Paz</option>
                  <option value="El Alto">El Alto</option>
                  <option value="Santa Cruz">Santa Cruz</option>
                  <option value="Uyuni">Uyuni</option>
                </select>
              </div>
            </div>

            {/* SECCIÓN CLIENTE: REGISTRADO VS OCASIONAL */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block">
                  Cliente de la Venta
                </span>
                <div className="flex rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium text-slate-600 dark:text-slate-400 self-start">
                  <button
                    type="button"
                    onClick={() => setFormNota({ ...formNota, tipo_cliente: "registrado" })}
                    className={`h-6 px-2.5 rounded text-[11px] flex items-center gap-1.5 transition-colors ${
                      formNota.tipo_cliente === "registrado"
                        ? "bg-[#1C96C5] text-white font-medium"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
                    }`}
                  >
                    <UserCheck className="w-3 h-3" />
                    <span>Cartera Registrada (CxC)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormNota({ ...formNota, tipo_cliente: "ocasional" })}
                    className={`h-6 px-2.5 rounded text-[11px] flex items-center gap-1.5 transition-colors ${
                      formNota.tipo_cliente === "ocasional"
                        ? "bg-[#1C96C5] text-white font-medium"
                        : "text-slate-600 hover:text-slate-900 dark:text-slate-100"
                    }`}
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Cliente Ocasional / Mostrador</span>
                  </button>
                </div>
              </div>

              {formNota.tipo_cliente === "registrado" ? (
                <div>
                  <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Seleccione Cliente Registrado *
                  </label>
                  <select
                    required
                    value={formNota.id_cliente}
                    onChange={(e) => {
                      const id = e.target.value;
                      const cli = clientes.find((c) => c.IdCliente.toString() === id);
                      setFormNota({
                        ...formNota,
                        id_cliente: id,
                        destino: cli?.Ciudad || formNota.destino,
                      });
                    }}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                  >
                    <option value="">Seleccione Cliente...</option>
                    {(clientes || []).map((c) => (
                      <option key={c.IdCliente} value={c.IdCliente}>
                        {c.RazonSocial || c.NombreComercial} ({c.Ciudad})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="text-[11px] font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Nombre o Razón Social del Cliente Ocasional *
                  </label>
                  <Input
                    required
                    value={formNota.cliente_nombre_libre}
                    onChange={(e) => setFormNota({ ...formNota, cliente_nombre_libre: e.target.value })}
                    placeholder="Ej: Tienda Don Pepe / Venta de Mostrador"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-medium"
                  />
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 block">
                    No requiere registro previo en base de datos.
                  </span>
                </div>
              )}
            </div>

            {/* CONDICIONES DE VENTA Y PAGO */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-2.5">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider block">
                Condición Comercial & Pago
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Condición de Venta</label>
                  <select
                    value={formNota.condicion_venta}
                    onChange={(e) => setFormNota({ ...formNota, condicion_venta: e.target.value })}
                    className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                  >
                    <option value="Contado">Contado (Cobro Inmediato)</option>
                    <option value="Crédito">Crédito (A Plazo)</option>
                  </select>
                </div>

                {formNota.condicion_venta === "Contado" ? (
                  <div>
                    <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Método de Pago</label>
                    <select
                      value={formNota.metodo_pago}
                      onChange={(e) => setFormNota({ ...formNota, metodo_pago: e.target.value })}
                      className="w-full text-xs h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-[#1C96C5]"
                    >
                      <option value="Efectivo">Efectivo</option>
                      <option value="QR">Código QR</option>
                      <option value="Transferencia">Transferencia Bancaria</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Días de Crédito</label>
                    <Input
                      type="number"
                      min="1"
                      max="180"
                      value={formNota.dias_credito}
                      onChange={(e) => setFormNota({ ...formNota, dias_credito: e.target.value })}
                      className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono text-right"
                    />
                  </div>
                )}

                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Flete Chofer (Bs.)</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formNota.flete_chofer}
                    onChange={(e) => setFormNota({ ...formNota, flete_chofer: e.target.value })}
                    placeholder="0.00"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono text-right"
                  />
                </div>
              </div>

              {/* Transporte y Despacho */}
              <div className="grid grid-cols-3 gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">N° Camión</label>
                  <Input
                    value={formNota.numero_camion}
                    onChange={(e) => setFormNota({ ...formNota, numero_camion: e.target.value })}
                    placeholder="Camión 1"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Chofer</label>
                  <Input
                    value={formNota.chofer}
                    onChange={(e) => setFormNota({ ...formNota, chofer: e.target.value })}
                    placeholder="Ej: Roberto Flores"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Placa Camión</label>
                  <Input
                    value={formNota.placa}
                    onChange={(e) => setFormNota({ ...formNota, placa: e.target.value })}
                    placeholder="Ej: 3021-XRT"
                    className="text-xs h-8 rounded border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>
            </div>

            {/* TABLA DINÁMICA DE PRODUCTOS */}
            <div className="border border-slate-200 dark:border-slate-800 rounded p-3 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                    Ítems y Productos a Despachar
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Agrega, edita presentaciones, ajusta precios unitarios o marca bonificaciones sin cargo.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={cargarPresentacionesEstandar}
                    className="h-7 text-[11px] px-2.5 rounded border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3 text-[#1C96C5]" />
                    <span>Cargar Estándar (7)</span>
                  </Button>
                  <Button
                    type="button"
                    onClick={agregarFilaItem}
                    className="h-7 text-[11px] px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    <span>+ Agregar Fila</span>
                  </Button>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3">Presentación / Producto</th>
                      <th className="py-2 px-2 text-center w-28">Cant. Paq.</th>
                      <th className="py-2 px-2 text-right w-28">P. Unit (Bs.)</th>
                      <th className="py-2 px-2 text-center w-20">Bonif.</th>
                      <th className="py-2 px-3 text-right w-28">Subtotal</th>
                      <th className="py-2 px-2 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {formNota.items.map((it) => {
                      const cant = parseInt(it.paquetes, 10) || 0;
                      const pu = parseFloat(it.precio_unitario) || 0;
                      const sub = it.es_bonificacion ? 0 : cant * pu;
                      return (
                        <tr key={it.id} className="hover:bg-slate-50/50 dark:bg-slate-800/70 dark:hover:bg-slate-800/70">
                          <td className="py-1.5 px-3">
                            <select
                              value={it.presentacion}
                              onChange={(e) => actualizarFilaItem(it.id, "presentacion", e.target.value)}
                              className="w-full text-xs h-7 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#1C96C5]"
                            >
                              {listaPresentacionesDisponibles.map((nom) => (
                                <option key={nom} value={nom}>
                                  {nom}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-1.5 px-2">
                            <Input
                              type="number"
                              min="0"
                              value={it.paquetes}
                              onChange={(e) => actualizarFilaItem(it.id, "paquetes", e.target.value)}
                              className="text-xs h-7 rounded border-slate-300 dark:border-slate-700 font-mono text-center"
                            />
                          </td>
                          <td className="py-1.5 px-2">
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
                          <td className="py-1.5 px-2 text-center">
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={it.es_bonificacion}
                                onChange={(e) => actualizarFilaItem(it.id, "es_bonificacion", e.target.checked)}
                                className="rounded text-[#1C96C5] focus:ring-[#1C96C5] w-3.5 h-3.5"
                              />
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">Gratis</span>
                            </label>
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            Bs. {sub.toFixed(2)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => eliminarFilaItem(it.id)}
                              className="text-slate-400 dark:text-slate-500 hover:text-red-600 p-1 rounded transition-colors"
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

              {/* Resumen de Totales en Tiempo Real */}
              <div className="bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col sm:flex-row justify-between items-center text-xs gap-2">
                <div className="flex items-center gap-4 text-slate-600 dark:text-slate-400">
                  <span>
                    Total Paquetes: <strong className="text-slate-900 dark:text-slate-100 font-mono">{calculosNota.totalPaquetes}</strong>
                  </span>
                  {calculosNota.totalBonificacion > 0 && (
                    <span className="text-emerald-700">
                      Bonificación: <strong className="font-mono">{calculosNota.totalBonificacion} paq.</strong>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">Total Neto Operación:</span>
                  <span className="font-mono tabular-nums font-bold text-base text-[#1C96C5]">
                    Bs. {calculosNota.totalNeto.toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Observaciones del Despacho
              </label>
              <Textarea
                rows={2}
                value={formNota.observaciones}
                onChange={(e) => setFormNota({ ...formNota, observaciones: e.target.value })}
                placeholder="Ruta Sucre-Santa Cruz, entrega directa en almacén..."
                className="text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setModalNuevaOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
                Cancelar
              </Button>
              <Button type="submit" disabled={guardandoNota} className="h-8 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium">
                {guardandoNota ? "Guardando..." : "Confirmar y Emitir Nota de Venta"}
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
        titulo="Importar Notas de Venta (Camiones y Despachos)"
        descripcion="Sube tu archivo Excel o procesa el control oficial predeterminado para registrar despachos en camión, fletes y paquetes entregados."
        archivoPredeterminadoNombre="5_CONTROL NOTAS DE VENTA AGOSTO_2026.XLSX"
        onImportar={ImportarNotasVenta}
        onCompletado={async () => {
          await cargarDatos();
        }}
      />

      {/* MODAL DETALLE DE LA NOTA */}
      {modalDetalleOpen && (
      <Dialog open={modalDetalleOpen} onOpenChange={setModalDetalleOpen}>
        <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-3 flex flex-row items-center justify-between print:hidden">
            <DialogTitle className="flex items-center gap-2 text-slate-900 dark:text-slate-100 text-base font-semibold">
              <FileText className="h-4 w-4 text-[#1C96C5]" />
              <span>Nota Oficial de Venta & Despacho: {detalleNota?.NumeroNota || notaSeleccionada?.NumeroNota}</span>
            </DialogTitle>
            <Button
              type="button"
              onClick={() => window.print()}
              className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 h-8 text-xs font-medium px-3 rounded"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Imprimir Nota / Recibo</span>
            </Button>
          </DialogHeader>

          {detalleNota && (
            <div className="space-y-4 print:p-0 pt-1">
              {/* MEMBRETE CORPORATIVO FORMAL */}
              <div className="border-b-2 border-slate-900 pb-3 flex justify-between items-start">
                <div>
                  <h1 className="text-base font-bold uppercase tracking-wider text-slate-900 dark:text-slate-100">
                    Empresa de Papel Blanquita (Shema Asociados S.R.L.)
                  </h1>
                  <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400 uppercase">
                    División Comercial, Despacho y Facturación • Sucre, Bolivia
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Calle Regimiento Charcas N° 37 • Tel: (4) 64-51234 • NIT: 1024589028
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                    NOTA DE VENTA N°
                  </span>
                  <span className="text-base font-mono font-bold text-[#1C96C5]">
                    {detalleNota.NumeroNota || "NV-000"}
                  </span>
                  <span className="text-xs font-mono text-slate-700 dark:text-slate-300 block mt-0.5">
                    Fecha: {detalleNota.FechaVenta ? new Date(detalleNota.FechaVenta).toLocaleDateString("es-BO") : new Date().toLocaleDateString("es-BO")}
                  </span>
                </div>
              </div>

              {/* DATOS DE LA OPERACIÓN Y CLIENTE */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Cliente / Razón Social:</strong>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{detalleNota.Cliente?.RazonSocial}</span>
                </div>
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Destino / Ciudad:</strong>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{detalleNota.Cliente?.Ciudad || "Sucre"}</span>
                </div>
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Transportista / Chofer:</strong>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{detalleNota.Chofer || "No asignado"}</span>
                </div>
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Placa Camión:</strong>
                  <span className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 block">{detalleNota.Placa || "-"}</span>
                </div>
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Condición de Venta:</strong>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5 block">{detalleNota.CondicionVenta}</span>
                </div>
                <div>
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Flete de Chofer:</strong>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5 block">Bs. {Number(detalleNota.FleteChofer || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="sm:col-span-2">
                  <strong className="text-slate-500 dark:text-slate-400 block font-medium uppercase text-[10px]">Observaciones:</strong>
                  <span className="text-slate-700 dark:text-slate-300 mt-0.5 block">{detalleNota.Observacion || "Despacho regular conforme a pedido."}</span>
                </div>
              </div>

              {/* TABLA DE ÍTEMS */}
              <div>
                <h4 className="font-semibold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  Ítems y Productos Despachados
                </h4>
                <div className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase font-semibold text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3">Presentación / Producto</th>
                        <th className="py-2 px-3 text-center">Cantidad Paquetes</th>
                        <th className="py-2 px-3 text-right">Precio Unitario</th>
                        <th className="py-2 px-3 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(!detalleNota.Detalles || detalleNota.Detalles.length === 0) ? (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-400 dark:text-slate-500">
                            No se encontraron ítems detallados para esta nota de venta.
                          </td>
                        </tr>
                      ) : (
                        detalleNota.Detalles.map((d, idx) => (
                          <tr key={d.IdDetalleNotaVenta || d.IdDetalleNota || d.id || `det-${idx}`} className="hover:bg-slate-50 dark:bg-slate-800/70 dark:hover:bg-slate-800">
                            <td className="py-2 px-3 font-semibold text-slate-900 dark:text-slate-100">
                              {d.Presentacion || d.NombreProducto || d.presentacion || d.nombre_producto || "Producto"}
                              {d.EsBonificacionBandeo && (
                                <span className="ml-2 inline-flex px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 font-semibold">
                                  Bandeo Promocional
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-center font-mono tabular-nums font-bold">
                              {d.PaquetesEntregados ?? d.Cantidad ?? d.paquetes_entregados ?? d.cantidad ?? 1}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums">
                              Bs. {Number(d.PrecioUnitario || d.precio_unitario || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                              Bs. {Number(d.Subtotal || d.subtotal || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* TOTALES */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center p-3 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-xs gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Total Importe Neto de la Operación:</span>
                <span className="font-mono tabular-nums font-bold text-base text-[#1C96C5]">
                  Bs. {Number(detalleNota.TotalNeto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              {/* SECCIÓN FORMAL DE FIRMAS IMPRIMIBLE */}
              <div className="pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-8 text-center text-xs text-slate-600 dark:text-slate-400">
                <div className="border-t border-slate-400 pt-1.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">Entregado Conforme</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Firma Transportista / Despacho</p>
                </div>
                <div className="border-t border-slate-400 pt-1.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">Recibido Conforme</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">Firma y Sello del Cliente</p>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 print:hidden">
            <Button variant="outline" onClick={() => setModalDetalleOpen(false)} className="h-8 rounded text-xs border-slate-300 dark:border-slate-700">
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}
