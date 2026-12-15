import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Receipt,
  PlusCircle,
  CheckCircle2,
  FileText,
  Building,
  Printer,
  Eye,
  Trash2,
  Loader2,
  Search,
  X,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ObtenerSolicitudesCajaChica,
  CrearSolicitudCajaChica,
  RendirGastoCajaChica,
  ImprimirValeCajaChica,
  SubirComprobanteCajaChica,
} from "@/services/Contabilidad/tesoreriaService";
import { ObtenerEmpleados } from "@/services/RRHH/RRHHService";
import { usePaginacion } from "@/hooks/usePaginacion";
import {
  PaginacionTabla,
  PageHeader,
  BranchFilter,
  StatusBadge,
  SelectField,
  FileUploadField,
} from "@/components/common";
import { SkeletonRows } from "@/components/common/LoadingStates";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";

export default function GestionCajaChicaOperativa({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursales,
    sucursalesPermitidas,
    esMultisede,
    nombreSucursalActual,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [solicitudes, setSolicitudes] = useState([]);
  const [empleados, setEmpleados] = useState([]);
  const [cargando, setCargando] = useState(false);

  // Filtros
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [filtroEmpleado, setFiltroEmpleado] = useState("TODOS");
  const [filtroBusqueda, setFiltroBusqueda] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  // Modales
  const [modalNuevaOpen, setModalNuevaOpen] = useState(false);
  const [modalRendirOpen, setModalRendirOpen] = useState(false);
  const [modalImprimirOpen, setModalImprimirOpen] = useState(false);

  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);
  const [datosImpresion, setDatosImpresion] = useState(null);

  const sucursalEfectivaNum =
    sucursal !== "todas" && sucursal
      ? Number(sucursal)
      : usuario?.IdSucursal
        ? Number(usuario.IdSucursal)
        : 1;

  // Formulario Nuevo Vale (nace directamente Entregado / En curso)
  const [formNueva, setFormNueva] = useState({
    id_usuario_solicitante: "",
    solicitante: "",
    departamento: "General",
    monto_solicitado: "",
    justificacion: "",
    IdSucursal: sucursalEfectivaNum,
  });
  const [guardandoNuevo, setGuardandoNuevo] = useState(false);

  // Formulario Rendición Directa
  const [itemsRendicion, setItemsRendicion] = useState([
    { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" },
  ]);
  const [archivoComprobante, setArchivoComprobante] = useState(null);
  const [subiendoComprobante, setSubiendoComprobante] = useState(false);
  const [comprobanteSubido, setComprobanteSubido] = useState(null);
  const [respaldoDoc, setRespaldoDoc] = useState("");
  const [guardandoRendicion, setGuardandoRendicion] = useState(false);

  useEffect(() => {
    setFormNueva((prev) => ({
      ...prev,
      IdSucursal: sucursalEfectivaNum,
    }));
  }, [sucursalEfectivaNum]);

  const cargarEmpleados = useCallback(async () => {
    try {
      const sid = sucursal !== "todas" && sucursal ? Number(sucursal) : null;
      const res = await ObtenerEmpleados("", "", true, sid);
      const lista = Array.isArray(res) ? res : res?.items || [];
      setEmpleados(lista);
    } catch {
      setEmpleados([]);
    }
  }, [sucursal]);

  const cargarDatos = useCallback(async () => {
    try {
      setCargando(true);
      const data = await ObtenerSolicitudesCajaChica({
        estado: filtroEstado === "TODOS" ? null : filtroEstado,
        idUsuarioSolicitante: filtroEmpleado !== "TODOS" ? Number(filtroEmpleado) : null,
        busqueda: filtroBusqueda.trim(),
        fechaDesde: fechaDesde || null,
        fechaHasta: fechaHasta || null,
        limit: 150,
        idSucursal: sucursal,
      });
      setSolicitudes(Array.isArray(data) ? data : data?.items || []);
    } catch {
      toast.error("No se pudieron cargar los vales de caja chica. Intenta nuevamente o contacta a soporte.");
    } finally {
      setCargando(false);
    }
  }, [filtroEstado, filtroEmpleado, filtroBusqueda, fechaDesde, fechaHasta, sucursal]);

  useEffect(() => {
    cargarEmpleados();
  }, [cargarEmpleados]);

  useEffect(() => {
    const timer = setTimeout(() => {
      cargarDatos();
    }, 220);
    return () => clearTimeout(timer);
  }, [cargarDatos]);

  const opcionesEmpleados = useMemo(() => {
    return (empleados || []).map((emp) => {
      const idEmp = emp.IdUsuario ?? emp.id;
      const nombre =
        emp.NombreCompleto ||
        [emp.PrimerNombre, emp.SegundoNombre, emp.ApellidoPaterno, emp.ApellidoMaterno]
          .filter(Boolean)
          .join(" ") ||
        `Empleado #${idEmp}`;
      const cargoArea = [emp.Cargo || emp.NombreRol, emp.Area || emp.Departamento]
        .filter(Boolean)
        .join(" / ");
      return {
        value: String(idEmp),
        label: cargoArea ? `${nombre} — ${cargoArea}` : nombre,
        nombre,
        departamento: emp.Area || emp.Departamento || emp.Cargo || emp.NombreRol || "General",
      };
    });
  }, [empleados]);

  // Filtro de respaldo en cliente para consistencia instantánea
  const solicitudesFiltradas = useMemo(() => {
    const q = filtroBusqueda.toLowerCase().trim();
    return (solicitudes || []).filter((sol) => {
      const est = String(sol.Estado || "ENTREGADO").toUpperCase();
      if (est === "RECHAZADO" || est === "RECHAZADA") return false;
      if (filtroEstado !== "TODOS") {
        if (filtroEstado === "ENTREGADO") {
          if (est !== "ENTREGADO" && est !== "PENDIENTE") return false;
        } else if (filtroEstado === "RENDIDO") {
          if (est !== "RENDIDO" && est !== "RENDIDA" && est !== "APROBADO" && est !== "APROBADA") return false;
        }
      }
      if (filtroEmpleado !== "TODOS") {
        const idSolEmp = sol.id_usuario_solicitante ?? sol.IdUsuarioSolicitante;
        if (idSolEmp != null && String(idSolEmp) !== String(filtroEmpleado)) return false;
      }
      if (fechaDesde || fechaHasta) {
        const f = sol.FechaSolicitud ? String(sol.FechaSolicitud).slice(0, 10) : "";
        if (fechaDesde && f && f < fechaDesde) return false;
        if (fechaHasta && f && f > fechaHasta) return false;
      }
      if (q) {
        const campos = [
          sol.CodigoSolicitud,
          sol.NombreSolicitante,
          sol.solicitante,
          sol.DestinoJustificacion,
          sol.justificacion,
          sol.DepartamentoSolicitante,
          sol.CargoSolicitante,
        ];
        if (!campos.some((c) => c && String(c).toLowerCase().includes(q))) return false;
      }
      return true;
    });
  }, [solicitudes, filtroEstado, filtroEmpleado, filtroBusqueda, fechaDesde, fechaHasta]);

  const paginacionSolicitudes = usePaginacion(solicitudesFiltradas, 10);

  const hayFiltrosActivos = Boolean(
    filtroBusqueda.trim() || filtroEstado !== "TODOS" || filtroEmpleado !== "TODOS" || fechaDesde || fechaHasta
  );

  const limpiarFiltros = () => {
    setFiltroBusqueda("");
    setFiltroEstado("TODOS");
    setFiltroEmpleado("TODOS");
    setFechaDesde("");
    setFechaHasta("");
  };

  // 1. Crear Vale (nace directamente Entregado / En curso)
  const handleCrearSolicitud = async (e) => {
    e.preventDefault();
    if (!formNueva.id_usuario_solicitante) {
      toast.error("Selecciona un empleado registrado como solicitante.");
      return;
    }
    const monto = parseFloat(formNueva.monto_solicitado);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingresa un monto válido mayor a 0.");
      return;
    }
    if (!formNueva.justificacion.trim()) {
      toast.error("Ingresa la justificación del gasto.");
      return;
    }

    try {
      setGuardandoNuevo(true);
      await CrearSolicitudCajaChica({
        id_usuario_solicitante: Number(formNueva.id_usuario_solicitante),
        solicitante: formNueva.solicitante.trim(),
        departamento: formNueva.departamento.trim() || "General",
        monto_solicitado: monto,
        monto_entregado: monto,
        justificacion: formNueva.justificacion.trim(),
        IdSucursal: parseInt(formNueva.IdSucursal, 10) || sucursalEfectivaNum,
      });
      toast.success("Vale de Caja Chica emitido en estado Entregado / En curso.");
      setModalNuevaOpen(false);
      setFormNueva({
        id_usuario_solicitante: "",
        solicitante: "",
        departamento: "General",
        monto_solicitado: "",
        justificacion: "",
        IdSucursal: sucursalEfectivaNum,
      });
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo crear el vale. Intenta nuevamente o contacta a soporte.");
    } finally {
      setGuardandoNuevo(false);
    }
  };

  // 2. Rendición Directa del Vale -> marca RENDIDO e impacta Caja
  const agregarItemRendicion = () => {
    setItemsRendicion((prev) => [
      ...prev,
      { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" },
    ]);
  };

  const eliminarItemRendicion = (index) => {
    if (itemsRendicion.length > 1) {
      setItemsRendicion(itemsRendicion.filter((_, i) => i !== index));
    } else {
      setItemsRendicion([{ Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }]);
    }
  };

  const calcularTotalGastoReal = () => {
    return itemsRendicion.reduce((sum, item) => sum + (parseFloat(item.Monto) || 0), 0);
  };

  const calcularReintegro = () => {
    const entregado = parseFloat(
      solicitudSeleccionada?.MontoEntregado || solicitudSeleccionada?.MontoSolicitado || 0
    );
    return entregado - calcularTotalGastoReal();
  };

  const handleRendirGasto = async (e) => {
    e.preventDefault();
    if (!solicitudSeleccionada) return;

    const filasValidas = itemsRendicion.filter(
      (it) => (it.Concepto && it.Concepto.trim()) || (it.Monto !== "" && !isNaN(parseFloat(it.Monto)))
    );

    if (filasValidas.length === 0) {
      toast.error("Ingresa al menos un ítem de gasto con concepto y monto válido.");
      return;
    }

    for (let i = 0; i < filasValidas.length; i++) {
      const it = filasValidas[i];
      if (!it.Concepto || !it.Concepto.trim()) {
        toast.error(`La fila #${i + 1} requiere un concepto descriptivo.`);
        return;
      }
      const montoNum = parseFloat(it.Monto);
      if (isNaN(montoNum) || montoNum <= 0) {
        toast.error(`La fila #${i + 1} (${it.Concepto}) requiere un monto mayor a 0.`);
        return;
      }
    }

    const totalGasto = filasValidas.reduce((sum, item) => sum + (parseFloat(item.Monto) || 0), 0);
    if (totalGasto <= 0) {
      toast.error("El monto total gastado debe ser mayor a 0.");
      return;
    }

    const idSol = solicitudSeleccionada?.IdSolicitudCajaChica || solicitudSeleccionada?.id;

    let idComprobanteFinal = comprobanteSubido?.IdComprobante || null;
    let respaldoDocFinal = respaldoDoc;

    if (!idComprobanteFinal && archivoComprobante) {
      try {
        setSubiendoComprobante(true);
        toast.loading("Subiendo comprobante...", { id: "upload-comp" });
        const resSubida = await SubirComprobanteCajaChica(archivoComprobante, idSol);
        idComprobanteFinal = resSubida.IdComprobante;
        setComprobanteSubido(resSubida);
        respaldoDocFinal = archivoComprobante.name;
        toast.success("Comprobante cargado correctamente.", { id: "upload-comp" });
      } catch {
        toast.error("No se pudo subir el comprobante. Intenta nuevamente.", { id: "upload-comp" });
        setSubiendoComprobante(false);
        return;
      } finally {
        setSubiendoComprobante(false);
      }
    }

    try {
      setGuardandoRendicion(true);
      const montoEntregado = parseFloat(
        solicitudSeleccionada?.MontoEntregado || solicitudSeleccionada?.MontoSolicitado || 0
      );
      const cambioReintegro = Math.round((montoEntregado - totalGasto) * 100) / 100;

      const payload = {
        Items: filasValidas.map((it) => ({
          Concepto: it.Concepto.trim(),
          NroFactura: it.NroFactura?.trim() || null,
          Proveedor: it.Proveedor?.trim() || null,
          Monto: parseFloat(it.Monto) || 0,
        })),
        MontoGastoReal: totalGasto,
        MontoReintegro: cambioReintegro,
        IdComprobanteArchivo: idComprobanteFinal,
        RespaldoDoc:
          respaldoDocFinal ||
          archivoComprobante?.name ||
          "Rendición directa de vale de caja chica",
      };
      await RendirGastoCajaChica(idSol, payload);
      toast.success("Vale rendido correctamente. Se registró el egreso trazable en Caja.");
      setModalRendirOpen(false);
      setItemsRendicion([{ Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }]);
      setArchivoComprobante(null);
      setComprobanteSubido(null);
      setRespaldoDoc("");
      await cargarDatos();
    } catch (err) {
      toast.error(err?.message || "No se pudo rendir el vale. Intenta nuevamente o contacta a soporte.");
    } finally {
      setGuardandoRendicion(false);
    }
  };

  // 3. Imprimir Vale Formal
  const handleImprimirVale = async (sol) => {
    try {
      const idSol = sol.IdSolicitudCajaChica || sol.id;
      const res = await ImprimirValeCajaChica(idSol);
      setDatosImpresion(res || sol);
      setModalImprimirOpen(true);
    } catch {
      // Fallback imprimible con los datos actuales del vale
      setDatosImpresion(sol);
      setModalImprimirOpen(true);
    }
  };

  const abrirModalRendir = (sol) => {
    setSolicitudSeleccionada(sol);
    setItemsRendicion([
      {
        Concepto: sol.DestinoJustificacion || sol.justificacion || "",
        NroFactura: "",
        Proveedor: "",
        Monto: String(sol.MontoEntregado || sol.MontoSolicitado || ""),
      },
    ]);
    setArchivoComprobante(null);
    setComprobanteSubido(null);
    setRespaldoDoc("");
    setModalRendirOpen(true);
  };

  return (
    <div className="w-full space-y-4">
      {/* Encabezado */}
      <PageHeader
        title="Caja Chica"
        icono={Receipt}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas || sucursales}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      >
        <Button
          type="button"
          variant="brand"
          onClick={() => setModalNuevaOpen(true)}
          className="text-xs font-medium gap-1.5 h-8 px-3 rounded shadow-none"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Nuevo Vale de Caja Chica
        </Button>
      </PageHeader>

      {/* Barra Completa de Filtros */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-center">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <Input
              placeholder="Buscar código, solicitante o detalle..."
              value={filtroBusqueda}
              onChange={(e) => setFiltroBusqueda(e.target.value)}
              className="pl-8 h-8 text-xs rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <select
            aria-label="Filtrar por empleado solicitante"
            value={filtroEmpleado}
            onChange={(e) => setFiltroEmpleado(e.target.value)}
            className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
          >
            <option value="TODOS">Todos los empleados</option>
            {opcionesEmpleados.map((op) => (
              <option key={op.value} value={op.value}>
                {op.nombre}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por estado"
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value)}
            className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200 focus:border-[#1C96C5] focus:outline-none"
          >
            <option value="TODOS">Todos los estados</option>
            <option value="ENTREGADO">Entregado / En curso</option>
            <option value="RENDIDO">Rendido</option>
          </select>

          <input
            type="date"
            aria-label="Fecha desde"
            value={fechaDesde}
            onChange={(e) => setFechaDesde(e.target.value)}
            className="h-8 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-slate-700 dark:text-slate-200"
            title="Fecha desde"
          />

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Fecha hasta"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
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
                className="h-8 w-8 p-0 shrink-0 rounded border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Tabla de Vales */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 text-center">Código / Fecha</th>
                <th className="px-3 py-2">Empleado Solicitante</th>
                <th className="px-3 py-2">Justificación / Respaldo</th>
                <th className="px-3 py-2 text-right">Entregado</th>
                <th className="px-3 py-2 text-right">Gasto Real</th>
                <th className="px-3 py-2 text-right">Cambio / Reintegro</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                <SkeletonRows rows={5} cols={8} />
              ) : solicitudesFiltradas.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                    No se encontraron vales de caja chica con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                paginacionSolicitudes.itemsPaginados.map((sol, idx) => {
                  const idSol = sol.IdSolicitudCajaChica || sol.id || idx;
                  const estadoRaw = String(sol.Estado || "ENTREGADO").toUpperCase();
                  const estaEnCurso = estadoRaw === "ENTREGADO" || estadoRaw === "PENDIENTE";
                  const montoEntregado = Number(sol.MontoEntregado || sol.MontoSolicitado || 0);
                  const montoGasto = sol.MontoGastoReal != null ? Number(sol.MontoGastoReal) : null;
                  const montoReintegro =
                    sol.MontoReintegro != null
                      ? Number(sol.MontoReintegro)
                      : montoGasto != null
                        ? montoEntregado - montoGasto
                        : null;

                  return (
                    <tr key={`sol-${idSol}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="px-3 py-2 text-xs text-center font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {sol.CodigoSolicitud || `VALE-${idSol}`}
                        <span className="block font-normal text-[11px] text-slate-500 dark:text-slate-400">
                          {sol.FechaSolicitud ? String(sol.FechaSolicitud).split("T")[0] : "-"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {sol.NombreSolicitante || sol.solicitante}
                        </div>
                        {(sol.DepartamentoSolicitante || sol.CargoSolicitante) && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {sol.DepartamentoSolicitante || sol.CargoSolicitante}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 max-w-xs">
                        <span className="block truncate" title={sol.DestinoJustificacion || sol.justificacion}>
                          {sol.DestinoJustificacion || sol.justificacion}
                        </span>
                        {sol.UrlComprobante && (
                          <a
                            href={sol.UrlComprobante}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 mt-0.5 text-[11px] text-[#0369A1] dark:text-[#38BDF8] hover:underline font-semibold"
                            title="Ver comprobante digital"
                          >
                            <FileText className="h-3 w-3" /> Ver Comprobante
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-[#B45309] dark:text-[#FBBF24]">
                        Bs. {montoEntregado.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                        {montoGasto != null ? `Bs. ${montoGasto.toFixed(2)}` : "-"}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-[#15803D] dark:text-[#4ADE80]">
                        {montoReintegro != null ? `Bs. ${montoReintegro.toFixed(2)}` : "-"}
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <StatusBadge
                          estado={estaEnCurso ? "ENTREGADO" : "RENDIDO"}
                          label={estaEnCurso ? "Entregado / En curso" : "Rendido"}
                          variant={estaEnCurso ? "info" : "success"}
                        />
                      </td>
                      <td className="px-3 py-2 text-xs text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {estaEnCurso && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => abrirModalRendir(sol)}
                              className="h-7 px-2.5 text-[11px] font-medium bg-[#15803D] hover:bg-green-800 text-white rounded border-0"
                            >
                              Rendir Vale
                            </Button>
                          )}

                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleImprimirVale(sol)}
                            className="h-7 px-2 text-[11px] font-medium gap-1 rounded border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Printer className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                            Imprimir
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {solicitudesFiltradas.length > 0 && <PaginacionTabla {...paginacionSolicitudes} />}
      </div>

      {/* MODAL NUEVO VALE (SELECTOR DE EMPLEADO REGISTRADO, NACE ENTREGADO / EN CURSO) */}
      <Dialog open={modalNuevaOpen} onOpenChange={setModalNuevaOpen}>
        <DialogContent size="sm">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-[var(--brand)]" />
              Nuevo Vale de Caja Chica
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearSolicitud} className="space-y-3.5">
            <div className="p-2.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px] text-sky-900 dark:text-sky-200 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8] shrink-0" />
              <span>
                El vale se registra directamente en estado <strong>Entregado / En curso</strong> y podrá rendirse desde la lista con impacto automático en Caja.
              </span>
            </div>

            <SelectField
              etiqueta="Empleado Solicitante"
              required
              buscable={true}
              placeholder="Selecciona un empleado registrado..."
              placeholderBusqueda="Buscar empleado por nombre o cargo..."
              value={formNueva.id_usuario_solicitante}
              onValueChange={(val) => {
                const emp = opcionesEmpleados.find((op) => op.value === String(val));
                setFormNueva((prev) => ({
                  ...prev,
                  id_usuario_solicitante: val,
                  solicitante: emp?.nombre || "",
                  departamento: emp?.departamento || "General",
                }));
              }}
              opciones={opcionesEmpleados.map((op) => ({
                value: op.value,
                label: op.label,
              }))}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                  Cargo / Área:
                </label>
                <Input
                  value={formNueva.departamento}
                  onChange={(e) => setFormNueva({ ...formNueva, departamento: e.target.value })}
                  placeholder="Área o departamento"
                  className="text-[length:var(--fs-control)] h-[var(--control-height)] rounded-[var(--radius-control)] border-[var(--border-input)]"
                />
              </div>

              <div>
                <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                  Monto Entregado (Bs) *:
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.10"
                  placeholder="0.00"
                  value={formNueva.monto_solicitado}
                  onChange={(e) => setFormNueva({ ...formNueva, monto_solicitado: e.target.value })}
                  required
                  className="text-[length:var(--fs-control)] h-[var(--control-height)] font-mono tabular-nums text-right font-bold rounded-[var(--radius-control)] border-[var(--border-input)]"
                />
              </div>
            </div>

            <div>
              {esMultisede ? (
                <SelectField
                  etiqueta="Sucursal:"
                  buscable={false}
                  value={String(formNueva.IdSucursal)}
                  onValueChange={(val) => setFormNueva({ ...formNueva, IdSucursal: Number(val) })}
                  selectClassName="h-[var(--control-height)] text-[length:var(--fs-control)]"
                  opciones={(sucursalesPermitidas || sucursales || [])
                    .filter((s) => s.id !== "todas")
                    .map((s) => ({ value: String(s.id), label: s.nombre }))}
                />
              ) : (
                <>
                  <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                    Sucursal:
                  </label>
                  <div className="flex items-center gap-1.5 h-[var(--control-height)] px-2.5 rounded-[var(--radius-control)] border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-primary)] text-[length:var(--fs-control)] font-semibold">
                    <Building size={13} className="text-[var(--brand)]" />
                    <span>{nombreSucursalActual}</span>
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Justificación del Gasto *:
              </label>
              <Input
                placeholder="Ej. Compra menor de repuestos, pasajes, material de escritorio..."
                value={formNueva.justificacion}
                onChange={(e) => setFormNueva({ ...formNueva, justificacion: e.target.value })}
                required
                className="text-[length:var(--fs-control)] h-[var(--control-height)] rounded-[var(--radius-control)] border-[var(--border-input)]"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalNuevaOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="brand" disabled={guardandoNuevo} className="font-medium">
                {guardandoNuevo ? "Registrando..." : "Emitir Vale Entregado"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL RENDICIÓN DIRECTA DE VALE */}
      <Dialog open={modalRendirOpen} onOpenChange={setModalRendirOpen}>
        <DialogContent size="md">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[var(--status-success-text)]" />
              Rendir Vale de Caja Chica
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRendirGasto} className="space-y-4">
            <div className="bg-[var(--surface-subtle)] border border-[var(--border-default)] p-2.5 rounded-[var(--radius-card)] flex flex-wrap justify-between items-center gap-2">
              <div>
                <span className="text-[var(--text-secondary)] block font-semibold text-[length:var(--fs-helper)] uppercase">
                  VALE / EMPLEADO:
                </span>
                <span className="font-mono font-bold text-[var(--text-primary)]">
                  {solicitudSeleccionada?.CodigoSolicitud || `VALE-${solicitudSeleccionada?.IdSolicitudCajaChica}`}
                </span>
                <span className="text-xs text-[var(--text-secondary)] ml-2">
                  {solicitudSeleccionada?.NombreSolicitante || solicitudSeleccionada?.solicitante}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[var(--text-secondary)] block font-semibold text-[length:var(--fs-helper)] uppercase">
                  MONTO ENTREGADO:
                </span>
                <span className="font-mono tabular-nums font-bold text-[var(--status-info-text)] text-[length:var(--fs-label)]">
                  Bs.{" "}
                  {Number(
                    solicitudSeleccionada?.MontoEntregado || solicitudSeleccionada?.MontoSolicitado || 0
                  ).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Desglose de Facturas y Recibos */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-[var(--text-primary)] uppercase tracking-wider text-[length:var(--fs-helper)]">
                  Desglose de Gasto Real:
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={agregarItemRendicion}
                  className="h-7 px-2 text-[length:var(--fs-helper)] font-medium border-[var(--border-input)] rounded-[var(--radius-control)] gap-1"
                >
                  <PlusCircle className="h-3 w-3" />
                  Agregar Fila
                </Button>
              </div>

              <div className="grid grid-cols-12 gap-1.5 px-2 text-[length:var(--fs-helper)] font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                <span className="col-span-4">Concepto *</span>
                <span className="col-span-2">N° Factura</span>
                <span className="col-span-3">Proveedor</span>
                <span className="col-span-2 text-right">Monto Bs. *</span>
                <span className="col-span-1 text-center">Quitar</span>
              </div>

              {itemsRendicion.map((it, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-1.5 items-center bg-[var(--surface-subtle)] border border-[var(--border-default)] p-1.5 rounded-[var(--radius-control)]"
                >
                  <div className="col-span-4">
                    <Input
                      placeholder="Concepto del gasto"
                      value={it.Concepto}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].Concepto = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-[length:var(--fs-control)] h-7 rounded-[var(--radius-control)] border-[var(--border-input)]"
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      placeholder="N° Factura"
                      value={it.NroFactura}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].NroFactura = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-[length:var(--fs-control)] h-7 rounded-[var(--radius-control)] border-[var(--border-input)] font-mono"
                    />
                  </div>
                  <div className="col-span-3">
                    <Input
                      placeholder="Proveedor"
                      value={it.Proveedor}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].Proveedor = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-[length:var(--fs-control)] h-7 rounded-[var(--radius-control)] border-[var(--border-input)]"
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0.00"
                      value={it.Monto}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].Monto = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-[length:var(--fs-control)] h-7 font-mono tabular-nums text-right font-bold rounded-[var(--radius-control)] border-[var(--border-input)]"
                    />
                  </div>
                  <div className="col-span-1 flex justify-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => eliminarItemRendicion(idx)}
                      title="Eliminar esta fila de gasto"
                      className="h-7 w-7 p-0 text-[var(--text-muted)] hover:text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] rounded-[var(--radius-control)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Subida Comprobante Digital */}
            <div className="space-y-1.5 pt-2 border-t border-[var(--border-default)]">
              {!comprobanteSubido ? (
                <div className="space-y-1">
                  <FileUploadField
                    etiqueta="Comprobante Digital / Foto de Respaldo"
                    ayuda="Máx. 5 MB (JPG, PNG, WEBP, PDF)"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    archivo={archivoComprobante}
                    disabled={subiendoComprobante}
                    placeholder="Selecciona o arrastra la foto o PDF del comprobante"
                    onSeleccionar={async (file) => {
                      if (!file) {
                        setArchivoComprobante(null);
                        return;
                      }
                      const MAX_SIZE = 5 * 1024 * 1024;
                      if (file.size > MAX_SIZE) {
                        toast.error("El archivo supera el límite de 5 MB. Selecciona un archivo más liviano.");
                        setArchivoComprobante(null);
                        return;
                      }
                      setArchivoComprobante(file);
                      try {
                        setSubiendoComprobante(true);
                        toast.loading("Subiendo comprobante...", { id: "upload-comp" });
                        const idSol = solicitudSeleccionada?.IdSolicitudCajaChica || solicitudSeleccionada?.id;
                        const resSubida = await SubirComprobanteCajaChica(file, idSol);
                        setComprobanteSubido(resSubida);
                        toast.success("Comprobante cargado correctamente.", { id: "upload-comp" });
                      } catch {
                        toast.error("No se pudo subir el comprobante. Intenta nuevamente.", { id: "upload-comp" });
                      } finally {
                        setSubiendoComprobante(false);
                      }
                    }}
                  />
                  {subiendoComprobante && (
                    <div className="flex items-center gap-2 text-[length:var(--fs-helper)] text-[var(--status-info-text)] font-medium py-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Subiendo comprobante...</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-2.5 bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-[var(--radius-card)] flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)] shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-[length:var(--fs-label)] text-[var(--text-primary)] truncate max-w-[240px]">
                          {comprobanteSubido.NombreOriginal}
                        </span>
                        <StatusBadge estado="VERIFICADO" variant="success" label="Digitalizado" showDot={false} />
                      </div>
                      <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] font-mono block">
                        {((comprobanteSubido.TamanoBytes || 0) / 1024).toFixed(1)} KB • Respaldo adjunto
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {comprobanteSubido.UrlArchivo && (
                      <a
                        href={comprobanteSubido.UrlArchivo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--radius-control)] text-[length:var(--fs-control)] font-semibold bg-[var(--surface-card)] border border-[var(--border-input)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                        title="Ver comprobante en pestaña nueva"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Ver
                      </a>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setComprobanteSubido(null);
                        setArchivoComprobante(null);
                      }}
                      className="h-7 px-2 text-[length:var(--fs-control)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] rounded-[var(--radius-control)]"
                    >
                      Cambiar
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Cálculo Automático de Cambio / Reintegro a Caja */}
            <div className="p-2.5 bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-[var(--radius-card)] space-y-1 text-[length:var(--fs-label)]">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Total Gasto Real (Egreso en Caja):</span>
                <span className="font-bold font-mono tabular-nums text-[var(--status-info-text)]">
                  Bs. {calcularTotalGastoReal().toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--border-default)] pt-1 font-bold">
                <span className="text-[var(--text-primary)]">
                  {calcularReintegro() >= 0 ? "Cambio / Reintegro a Caja:" : "Diferencia a Reembolsar:"}
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    calcularReintegro() >= 0
                      ? "text-[var(--status-success-text)]"
                      : "text-[var(--status-danger-text)]"
                  }`}
                >
                  Bs. {calcularReintegro().toFixed(2)}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalRendirOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={subiendoComprobante || guardandoRendicion}
                className="bg-[#15803D] hover:bg-green-800 text-white font-medium border-0 gap-1.5"
              >
                {subiendoComprobante || guardandoRendicion ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Procesando...
                  </>
                ) : (
                  "Confirmar Rendición y Registrar en Caja"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL IMPRESIÓN FORMAL VALE DE CAJA CHICA */}
      <Dialog open={modalImprimirOpen} onOpenChange={setModalImprimirOpen}>
        <DialogContent size="md" className="print:border-none print:p-0">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3 print:hidden">
            <DialogTitle>Vale Oficial de Caja Chica - Comprobante de Egreso</DialogTitle>
          </DialogHeader>

          {datosImpresion && (
            <div className="p-4 border border-[var(--border-strong)] rounded-[var(--radius-card)] text-[length:var(--fs-body)] space-y-3 print:border-none print:p-2">
              <div className="text-center border-b border-[var(--text-primary)] print:border-slate-900 pb-2">
                <h3 className="font-bold text-sm uppercase text-[var(--text-primary)]">
                  PAPELERA BLANQUITA
                </h3>
                <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] font-mono">
                  VALE DE CAJA CHICA N° {datosImpresion.CodigoSolicitud || `VALE-${datosImpresion.IdSolicitudCajaChica}`}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-2 text-[length:var(--fs-helper)]">
                <div>
                  <span className="text-[var(--text-secondary)]">Solicitante:</span>{" "}
                  <span className="font-bold text-[var(--text-primary)]">
                    {datosImpresion.NombreSolicitante || datosImpresion.solicitante}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)]">Área / Cargo:</span>{" "}
                  <span className="font-medium text-[var(--text-primary)]">
                    {datosImpresion.DepartamentoSolicitante || datosImpresion.CargoSolicitante || "General"}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)]">Monto Entregado:</span>{" "}
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    Bs. {Number(datosImpresion.MontoEntregado || datosImpresion.MontoSolicitado || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)]">Gasto Real Asentado:</span>{" "}
                  <span className="font-bold font-mono tabular-nums text-[var(--status-info-text)]">
                    Bs. {Number(datosImpresion.MontoGastoReal || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)]">Cambio / Reintegro a Caja:</span>{" "}
                  <span className="font-bold font-mono tabular-nums text-[var(--status-success-text)]">
                    Bs. {Number(datosImpresion.MontoReintegro || 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)]">Estado:</span>{" "}
                  <span className="font-bold text-[var(--text-primary)]">
                    {datosImpresion.Estado || "RENDIDO"}
                  </span>
                </div>
              </div>

              <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4 sm:gap-2 text-center text-[length:var(--fs-helper)]">
                <div className="border-t border-[var(--border-strong)] pt-1 text-[var(--text-secondary)]">
                  Firma Solicitante
                </div>
                <div className="border-t border-[var(--border-strong)] pt-1 text-[var(--text-secondary)]">
                  Firma Contabilidad
                </div>
                <div className="border-t border-[var(--border-strong)] pt-1 font-bold text-[var(--text-primary)]">
                  V° B° Gerencia
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="print:hidden">
            <Button type="button" variant="brand" onClick={() => window.print()} className="font-medium gap-1.5">
              <Printer className="h-3.5 w-3.5" /> Imprimir Documento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
