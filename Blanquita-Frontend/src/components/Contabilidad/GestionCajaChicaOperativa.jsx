import React, { useState, useEffect } from "react";
import {
  Receipt,
  PlusCircle,
  CheckCircle2,
  XCircle,
  FileText,
  Building,
  Printer,
  Coins,
  Lock,
  Unlock,
  Eye,
  ShieldCheck,
  Trash2,
  Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ObtenerSolicitudesCajaChica,
  CrearSolicitudCajaChica,
  EntregarFondosCajaChica,
  RendirGastoCajaChica,
  ResolverAprobacionGerencial,
  ImprimirValeCajaChica,
  ListarPendientesGerencia,
  SubirComprobanteCajaChica
} from "@/services/Contabilidad/tesoreriaService";
import { usePaginacion } from "@/hooks/usePaginacion";
import {
  PaginacionTabla,
  PageHeader,
  BranchFilter,
  StatusBadge,
  SelectField,
  FileUploadField,
  EstadoVacio,
} from "@/components/common";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";

export default function GestionCajaChicaOperativa({ usuario, modo = "operativo" }) {
  // modo: "operativo" (Kevin) | "gerencial" (Don Osvaldo)
  const {
    sucursal,
    setSucursal,
    sucursales,
    cargando: cargandoSucursal,
    esMultisede,
    nombreSucursalActual,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: modo === "gerencial",
  });

  const [vista, setVista] = useState(modo === "gerencial" ? "gerencial" : "solicitudes");
  const [solicitudes, setSolicitudes] = useState([]);
  const [pendientesGerencia, setPendientesGerencia] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [filtroEstado, setFiltroEstado] = useState("TODOS");

  // Paginación
  const paginacionSolicitudes = usePaginacion(solicitudes, 10);
  const paginacionGerencia = usePaginacion(pendientesGerencia, 6);

  // Modales
  const [modalNuevaOpen, setModalNuevaOpen] = useState(false);
  const [modalEntregaOpen, setModalEntregaOpen] = useState(false);
  const [modalRendirOpen, setModalRendirOpen] = useState(false);
  const [modalGerenciaOpen, setModalGerenciaOpen] = useState(false);
  const [modalImprimirOpen, setModalImprimirOpen] = useState(false);

  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);
  const [datosImpresion, setDatosImpresion] = useState(null);

  const sucursalEfectivaNum = sucursal !== "todas" && sucursal ? Number(sucursal) : (usuario?.IdSucursal ? Number(usuario.IdSucursal) : 1);

  // Formulario Solicitud (Kevin)
  const [formNueva, setFormNueva] = useState({
    solicitante: usuario?.NombreCompleto || "Kevin Poveda",
    departamento: "Contabilidad",
    monto_solicitado: "",
    justificacion: "",
    IdSucursal: sucursalEfectivaNum
  });

  // Formulario Entrega de Fondos
  const [formEntrega, setFormEntrega] = useState({
    monto_entregado: "",
    entregado_por: "Administración Central"
  });

  // Formulario Rendición de Cuentas (Kevin)
  const [itemsRendicion, setItemsRendicion] = useState([
    { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }
  ]);
  const [archivoComprobante, setArchivoComprobante] = useState(null);
  const [subiendoComprobante, setSubiendoComprobante] = useState(false);
  const [comprobanteSubido, setComprobanteSubido] = useState(null);
  const [respaldoDoc, setRespaldoDoc] = useState("");

  // Formulario Aprobación Don Osvaldo
  const [observacionGerencia, setObservacionGerencia] = useState("");
  const [resolviendoGerencia, setResolviendoGerencia] = useState(false);

  useEffect(() => {
    cargarDatos();
  }, [vista, filtroEstado, sucursal]);

  const cargarDatos = async () => {
    try {
      setCargando(true);
      if (vista === "gerencial") {
        const data = await ListarPendientesGerencia(sucursal);
        setPendientesGerencia(Array.isArray(data) ? data : (data.items || []));
      } else {
        const data = await ObtenerSolicitudesCajaChica({
          estado: filtroEstado === "TODOS" ? null : filtroEstado,
          limit: 50,
          idSucursal: sucursal,
        });
        setSolicitudes(Array.isArray(data) ? data : (data.items || []));
      }
    } catch (err) {
      toast.error("Error al cargar vales de caja chica: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  // 1. Crear Solicitud
  const handleCrearSolicitud = async (e) => {
    e.preventDefault();
    const monto = parseFloat(formNueva.monto_solicitado);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto solicitado válido");
      return;
    }
    try {
      await CrearSolicitudCajaChica({
        solicitante: formNueva.solicitante,
        departamento: formNueva.departamento,
        monto_solicitado: monto,
        justificacion: formNueva.justificacion,
        IdSucursal: parseInt(formNueva.IdSucursal)
      });
      toast.success("¡Solicitud de Vale de Caja Chica creada exitosamente!");
      setModalNuevaOpen(false);
      setFormNueva({
        solicitante: usuario?.NombreCompleto || "Kevin Poveda",
        departamento: "Contabilidad",
        monto_solicitado: "",
        justificacion: "",
        IdSucursal: sucursalEfectivaNum
      });
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al crear la solicitud");
    }
  };

  // 2. Entregar Fondos
  const handleEntregarFondos = async (e) => {
    e.preventDefault();
    if (!solicitudSeleccionada) return;
    const monto = parseFloat(formEntrega.monto_entregado);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto entregado válido");
      return;
    }
    try {
      const idSol = solicitudSeleccionada?.IdSolicitudCajaChica || solicitudSeleccionada?.id;
      await EntregarFondosCajaChica(idSol, {
        monto_entregado: monto,
        entregado_por: formEntrega.entregado_por
      });
      toast.success("¡Fondos entregados en efectivo exitosamente!");
      setModalEntregaOpen(false);
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al entregar fondos");
    }
  };

  // 3. Rendición de Cuentas (Kevin)
  const agregarItemRendicion = () => {
    setItemsRendicion([
      ...itemsRendicion,
      { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }
    ]);
  };

  const eliminarItemRendicion = (index) => {
    if (itemsRendicion.length > 1) {
      setItemsRendicion(itemsRendicion.filter((_, i) => i !== index));
    } else {
      // Si solo queda una fila, se limpia para permitir reutilizarla
      setItemsRendicion([
        { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }
      ]);
    }
  };

  const calcularTotalGastoReal = () => {
    return itemsRendicion.reduce((sum, item) => sum + (parseFloat(item.Monto) || 0), 0);
  };

  const calcularReintegro = () => {
    const entregado = parseFloat(solicitudSeleccionada?.MontoEntregado || solicitudSeleccionada?.MontoSolicitado || 0);
    const gastado = calcularTotalGastoReal();
    return entregado - gastado;
  };

  const handleRendirGasto = async (e) => {
    e.preventDefault();
    if (!solicitudSeleccionada) return;

    // Filtrar filas válidas ignorando filas completamente vacías
    const filasValidas = itemsRendicion.filter(
      (it) => (it.Concepto && it.Concepto.trim()) || (it.Monto !== "" && !isNaN(parseFloat(it.Monto)))
    );

    if (filasValidas.length === 0) {
      toast.error("Debe ingresar al menos un ítem de gasto con concepto y monto válido");
      return;
    }

    // Validar que las filas con datos tengan concepto y monto positivo
    for (let i = 0; i < filasValidas.length; i++) {
      const it = filasValidas[i];
      if (!it.Concepto || !it.Concepto.trim()) {
        toast.error(`La fila #${i + 1} requiere un concepto descriptivo`);
        return;
      }
      const montoNum = parseFloat(it.Monto);
      if (isNaN(montoNum) || montoNum <= 0) {
        toast.error(`La fila #${i + 1} (${it.Concepto}) requiere un monto mayor a 0`);
        return;
      }
    }

    const totalGasto = filasValidas.reduce((sum, item) => sum + (parseFloat(item.Monto) || 0), 0);
    if (totalGasto <= 0) {
      toast.error("El monto total gastado debe ser mayor a 0");
      return;
    }

    const idSol = solicitudSeleccionada?.IdSolicitudCajaChica || solicitudSeleccionada?.id;

    // Verificación y subida de comprobante
    let idComprobanteFinal = comprobanteSubido?.IdComprobante;
    let respaldoDocFinal = respaldoDoc;

    if (!idComprobanteFinal && archivoComprobante) {
      try {
        setSubiendoComprobante(true);
        toast.loading("Subiendo comprobante...", { id: "upload-comp" });
        const resSubida = await SubirComprobanteCajaChica(archivoComprobante, idSol);
        idComprobanteFinal = resSubida.IdComprobante;
        setComprobanteSubido(resSubida);
        respaldoDocFinal = archivoComprobante.name;
        toast.success("¡Comprobante subido exitosamente!", { id: "upload-comp" });
      } catch (errUpload) {
        toast.error("Error al subir comprobante: " + (errUpload.message || errUpload), { id: "upload-comp" });
        setSubiendoComprobante(false);
        return;
      } finally {
        setSubiendoComprobante(false);
      }
    }

    if (!idComprobanteFinal) {
      toast.error("La fotografía o archivo del comprobante/factura de respaldo es obligatoria para rendir caja chica");
      return;
    }

    try {
      const payload = {
        Items: filasValidas.map((it) => ({
          Concepto: it.Concepto.trim(),
          NroFactura: it.NroFactura?.trim() || null,
          Proveedor: it.Proveedor?.trim() || null,
          Monto: parseFloat(it.Monto) || 0
        })),
        IdComprobanteArchivo: idComprobanteFinal,
        RespaldoDoc: respaldoDocFinal || archivoComprobante?.name || "Comprobantes y facturas rendidas por solicitante"
      };
      await RendirGastoCajaChica(idSol, payload);
      toast.success("¡Rendición de cuentas asentada exitosamente!");
      setModalRendirOpen(false);
      setItemsRendicion([{ Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }]);
      setArchivoComprobante(null);
      setComprobanteSubido(null);
      setRespaldoDoc("");
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al rendir caja chica");
    }
  };

  // 4. Aprobación Gerencial (Don Osvaldo)
  const handleResolverGerencia = async (aprobado) => {
    if (!solicitudSeleccionada) return;
    try {
      setResolviendoGerencia(true);
      const idSol = solicitudSeleccionada?.IdSolicitudCajaChica || solicitudSeleccionada?.id;
      await ResolverAprobacionGerencial(idSol, {
        Aprobado: aprobado,
        Observaciones: observacionGerencia || (aprobado ? "Aprobado por Gerencia" : "Rechazado")
      });
      toast.success(
        aprobado
          ? "¡Vale de Caja Chica APROBADO! Egreso contable generado en caja."
          : "Vale de Caja Chica RECHAZADO por Gerencia."
      );
      setModalGerenciaOpen(false);
      setObservacionGerencia("");
      await cargarDatos();
    } catch (err) {
      toast.error(err.message || "Error al resolver aprobación");
    } finally {
      setResolviendoGerencia(false);
    }
  };

  // 5. Imprimir Vale Formal (Bloqueo si AprobacionGerencia != 'APROBADO')
  const handleImprimirVale = async (sol) => {
    const estadoGerencia = sol.AprobacionGerencia || "PENDIENTE";
    if (estadoGerencia !== "APROBADO") {
      toast.error(
        "ACCESO DENEGADO (403): La impresión formal requiere la aprobación y firma previa de Gerencia."
      );
      return;
    }

    try {
      const idSol = sol.IdSolicitudCajaChica || sol.id;
      const res = await ImprimirValeCajaChica(idSol);
      setDatosImpresion(res);
      setModalImprimirOpen(true);
    } catch (err) {
      toast.error(err.message || "Error al verificar impresión del vale");
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Encabezado */}
      <PageHeader
        title="Caja Chica"
        icon={Receipt}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {esMultisede && (
              <BranchFilter
                sucursal={sucursal}
                setSucursal={setSucursal}
                sucursales={sucursales}
                cargando={cargandoSucursal}
                permiteTodas={modo === "gerencial"}
              />
            )}
            <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium">
              <button
                type="button"
                onClick={() => setVista("solicitudes")}
                className={`px-3 py-1 rounded transition-colors ${
                  vista === "solicitudes"
                    ? "bg-[#1C96C5] text-white font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                Bandeja Operativa
              </button>
              <button
                type="button"
                onClick={() => setVista("gerencial")}
                className={`px-3 py-1 rounded transition-colors flex items-center gap-1.5 ${
                  vista === "gerencial"
                    ? "bg-[#1C96C5] text-white font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Aprobación de Gerencia
              </button>
            </div>
          </div>
        }
      />

      {/* ========================================================================= */}
      {/* VISTA OPERATIVA (KEVIN) */}
      {/* ========================================================================= */}
      {vista === "solicitudes" && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white dark:bg-slate-900 p-3 rounded border border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">Filtrar Estado:</span>
              <SelectField
                value={filtroEstado}
                onValueChange={setFiltroEstado}
                selectClassName="h-8 text-xs w-auto min-w-[140px]"
                opciones={[
                  { value: "TODOS", label: "Todos" },
                  { value: "PENDIENTE", label: "Pendiente" },
                  { value: "ENTREGADO", label: "Entregado" },
                  { value: "RENDIDO", label: "Rendido" },
                  { value: "APROBADO", label: "Aprobado" },
                  { value: "RECHAZADO", label: "Rechazado" },
                ]}
              />
            </div>

            <Button
              type="button"
              onClick={() => setModalNuevaOpen(true)}
              className="bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs font-medium gap-1.5 h-8 px-3 rounded border-0"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Nuevo Vale de Caja Chica
            </Button>
          </div>

          {/* Tabla de Vales */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-center">Código</th>
                    <th className="px-3 py-2">Solicitante</th>
                    <th className="px-3 py-2">Justificación</th>
                    <th className="px-3 py-2 text-right">Solicitado</th>
                    <th className="px-3 py-2 text-right">Entregado</th>
                    <th className="px-3 py-2 text-right">Gasto</th>
                    <th className="px-3 py-2 text-right">Reintegro</th>
                    <th className="px-3 py-2 text-center">Estado</th>
                    <th className="px-3 py-2 text-center">Gerencia</th>
                    <th className="px-3 py-2 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cargando ? (
                    <tr>
                      <td colSpan="10" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                        Cargando vales de caja chica...
                      </td>
                    </tr>
                  ) : solicitudes.length === 0 ? (
                    <tr>
                      <td colSpan="10" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                        No se encontraron vales con los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    paginacionSolicitudes.itemsPaginados.map((sol, idx) => {
                      const idSol = sol.IdSolicitudCajaChica || sol.id || idx;
                      const estado = sol.Estado || "PENDIENTE";
                      const estadoGerencia = sol.AprobacionGerencia || "PENDIENTE";

                      return (
                        <tr key={`sol-${idSol}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="px-3 py-2 text-xs text-center font-mono font-medium text-slate-900 dark:text-slate-100">
                            {sol.CodigoSolicitud || `VALE-${idSol}`}
                            <span className="block font-normal text-[11px] text-slate-600 dark:text-slate-400">
                              {sol.FechaSolicitud ? sol.FechaSolicitud.split("T")[0] : "-"}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {sol.NombreSolicitante || sol.solicitante}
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
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                            Bs. {Number(sol.MontoSolicitado || 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-[#B45309] dark:text-[#FBBF24]">
                            {sol.MontoEntregado ? `Bs. ${Number(sol.MontoEntregado).toFixed(2)}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-[#0369A1] dark:text-[#38BDF8]">
                            {sol.MontoGastoReal ? `Bs. ${Number(sol.MontoGastoReal).toFixed(2)}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-[#15803D] dark:text-[#4ADE80]">
                            {sol.MontoReintegro ? `Bs. ${Number(sol.MontoReintegro).toFixed(2)}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <StatusBadge
                              estado={estado}
                              variant={
                                estado === "PENDIENTE"
                                  ? "warning"
                                  : estado === "ENTREGADO"
                                    ? "info"
                                    : estado === "RECHAZADO"
                                      ? "danger"
                                      : "success"
                              }
                            />
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            {estadoGerencia === "APROBADO" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]">
                                <Unlock className="h-3 w-3" /> Aprobado
                              </span>
                            ) : estadoGerencia === "RECHAZADO" ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B]">
                                <XCircle className="h-3 w-3" /> Rechazado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                                <Lock className="h-3 w-3 text-[#B45309] dark:text-[#FBBF24]" /> Pendiente
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* 1. Paso Entregar Fondos (si está PENDIENTE) */}
                              {estado === "PENDIENTE" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setSolicitudSeleccionada(sol);
                                    setFormEntrega({
                                      monto_entregado: sol.MontoSolicitado || "",
                                      entregado_por: "Administración Central"
                                    });
                                    setModalEntregaOpen(true);
                                  }}
                                  className="h-7 px-2 text-[11px] font-medium bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded"
                                >
                                  Entregar Fondos
                                </Button>
                              )}

                              {/* 2. Paso Rendir Cuentas (si está ENTREGADO) */}
                              {estado === "ENTREGADO" && (
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => {
                                    setSolicitudSeleccionada(sol);
                                    setItemsRendicion([
                                      { Concepto: "", NroFactura: "", Proveedor: "", Monto: "" }
                                    ]);
                                    setArchivoComprobante(null);
                                    setComprobanteSubido(null);
                                    setRespaldoDoc("");
                                    setModalRendirOpen(true);
                                  }}
                                  className="h-7 px-2 text-[11px] font-medium bg-[#15803D] hover:bg-green-800 text-white rounded border-0"
                                >
                                  Rendir Cuentas
                                </Button>
                              )}

                              {/* 3. Imprimir Vale (candado si no aprobado) */}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => handleImprimirVale(sol)}
                                className={`h-7 px-2 text-[11px] font-medium gap-1 rounded ${
                                  estadoGerencia === "APROBADO"
                                    ? "text-[#157A9E] dark:text-[#38BDF8] hover:text-[#1C96C5]"
                                    : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                }`}
                              >
                                {estadoGerencia === "APROBADO" ? (
                                  <Printer className="h-3.5 w-3.5" />
                                ) : (
                                  <Lock className="h-3.5 w-3.5 text-[#B45309] dark:text-[#FBBF24]" />
                                )}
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
            {solicitudes.length > 0 && <PaginacionTabla {...paginacionSolicitudes} />}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VISTA GERENCIAL */}
      {/* ========================================================================= */}
      {vista === "gerencial" && (
        <div className="space-y-3">
          <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded border border-slate-200 dark:border-slate-800 flex justify-between items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-1.5 bg-slate-100 dark:bg-slate-800 text-[#1C96C5] dark:text-[#38BDF8] border border-slate-200 dark:border-slate-700 rounded">
                <ShieldCheck className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-bold text-xs text-slate-900 dark:text-slate-100">
                  Bandeja de Autorización Gerencial
                </h2>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Vales rendidos pendientes de revisión y firma gerencial para su registro contable en caja.
                </p>
              </div>
            </div>
            <StatusBadge
              estado="PENDIENTE"
              variant="warning"
              label={`${pendientesGerencia.length} pendiente${pendientesGerencia.length === 1 ? "" : "s"}`}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {cargando ? (
              <div className="col-span-full p-8 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                Cargando bandeja de gerencia...
              </div>
            ) : pendientesGerencia.length === 0 ? (
              <div className="col-span-full">
                <EstadoVacio
                  icono={ShieldCheck}
                  titulo="Sin vales pendientes"
                  descripcion="No hay vales de caja chica pendientes de aprobación gerencial."
                />
              </div>
            ) : (
              paginacionGerencia.itemsPaginados.map((sol, idx) => (
                <div
                  key={`ger-${sol.IdSolicitudCajaChica || idx}`}
                  className="bg-white dark:bg-slate-900 p-4 rounded border border-slate-200 dark:border-slate-800 space-y-3 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="flex justify-between items-start border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div>
                      <span className="font-mono font-bold text-[#157A9E] dark:text-[#38BDF8] block text-xs">
                        {sol.CodigoSolicitud}
                      </span>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium mt-0.5">
                        Solicitado por: <span className="text-slate-900 dark:text-slate-100">{sol.NombreSolicitante}</span> ({sol.DepartamentoSolicitante})
                      </p>
                    </div>
                    <StatusBadge estado="RENDIDO" variant="info" label="RENDICIÓN PRESENTADA" />
                  </div>

                  <div className="text-xs space-y-1">
                    <p className="text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">Justificación inicial:</span>{" "}
                      {sol.DestinoJustificacion}
                    </p>
                    <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                      <span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200">Respaldo documental:</span>{" "}
                        {sol.RespaldoDoc || "Facturas y recibos adjuntos"}
                      </span>
                      {sol.UrlComprobante && (
                        <a
                          href={sol.UrlComprobante}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] hover:bg-sky-100 dark:hover:bg-[#075985] border border-[#BAE6FD] dark:border-[#075985] shrink-0 transition-colors"
                          title="Abrir comprobante digital"
                        >
                          <Eye className="h-3 w-3" /> Ver Comprobante
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Cifras comparativas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded border border-slate-200 dark:border-slate-800 text-center text-xs">
                    <div>
                      <span className="text-[10px] text-slate-600 dark:text-slate-400 block uppercase font-medium">ENTREGADO</span>
                      <span className="font-bold font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        Bs. {Number(sol.MontoEntregado || 0).toFixed(2)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#0369A1] dark:text-[#38BDF8] block uppercase font-medium">GASTADO REAL</span>
                      <span className="font-bold font-mono tabular-nums text-[#0369A1] dark:text-[#38BDF8]">
                        Bs. {Number(sol.MontoGastoReal || 0).toFixed(2)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-[#15803D] dark:text-[#4ADE80] block uppercase font-medium">REINTEGRO</span>
                      <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                        Bs. {Number(sol.MontoReintegro || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>

                  {/* Botones de Acción de Don Osvaldo */}
                  <div className="flex gap-2 pt-1">
                    <Button
                      type="button"
                      onClick={() => {
                        setSolicitudSeleccionada(sol);
                        setModalGerenciaOpen(true);
                      }}
                      className="flex-1 bg-[#15803D] hover:bg-green-800 text-white text-xs font-medium h-8 gap-1 rounded border-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Aprobar Egreso (Bs. {Number(sol.MontoGastoReal || 0).toFixed(2)})
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSolicitudSeleccionada(sol);
                        setObservacionGerencia("Rechazado por inconsistencia en comprobantes");
                        handleResolverGerencia(false);
                      }}
                      className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A] h-8 px-3 rounded"
                    >
                      Rechazar
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          {pendientesGerencia.length > 0 && <PaginacionTabla {...paginacionGerencia} />}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL NUEVA SOLICITUD (KEVIN) */}
      {/* ========================================================================= */}
      <Dialog open={modalNuevaOpen} onOpenChange={setModalNuevaOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Solicitud de Vale de Caja Chica
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearSolicitud} className="space-y-3 text-xs pt-2">
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Solicitante:</label>
              <Input
                value={formNueva.solicitante}
                onChange={(e) => setFormNueva({ ...formNueva, solicitante: e.target.value })}
                required
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Monto Solicitado (Bs):</label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={formNueva.monto_solicitado}
                  onChange={(e) => setFormNueva({ ...formNueva, monto_solicitado: e.target.value })}
                  required
                  className="text-xs h-8 font-mono tabular-nums text-right font-bold rounded border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                {esMultisede ? (
                  <SelectField
                    etiqueta="Sucursal:"
                    value={formNueva.IdSucursal}
                    onValueChange={(val) => setFormNueva({ ...formNueva, IdSucursal: Number(val) })}
                    selectClassName="h-8 text-xs"
                    opciones={(sucursales || [])
                      .filter((s) => s.id !== "todas")
                      .map((s) => ({ value: s.id, label: s.nombre }))}
                  />
                ) : (
                  <>
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Sucursal:</label>
                    <div className="flex items-center gap-1.5 h-8 px-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 text-xs font-semibold">
                      <Building size={13} className="text-[#1C96C5] dark:text-[#38BDF8]" />
                      <span>{nombreSucursalActual}</span>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Justificación del Gasto:</label>
              <Input
                placeholder="Ej. Compra menor de repuestos para rebobinadora..."
                value={formNueva.justificacion}
                onChange={(e) => setFormNueva({ ...formNueva, justificacion: e.target.value })}
                required
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalNuevaOpen(false)}
                className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancelar
              </Button>
              <Button type="submit" className="h-8 px-3 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium text-xs border-0">
                Crear Solicitud
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL ENTREGAR FONDOS */}
      {/* ========================================================================= */}
      <Dialog open={modalEntregaOpen} onOpenChange={setModalEntregaOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Coins className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Entrega de Fondos en Efectivo
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleEntregarFondos} className="space-y-3 text-xs pt-2">
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Monto Entregado (Bs):</label>
              <Input
                type="number"
                step="0.01"
                value={formEntrega.monto_entregado}
                onChange={(e) => setFormEntrega({ ...formEntrega, monto_entregado: e.target.value })}
                required
                className="text-xs h-8 font-mono tabular-nums text-right font-bold rounded border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">Entregado Por:</label>
              <Input
                value={formEntrega.entregado_por}
                onChange={(e) => setFormEntrega({ ...formEntrega, entregado_por: e.target.value })}
                required
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>
            <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalEntregaOpen(false)}
                className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancelar
              </Button>
              <Button type="submit" className="h-8 px-3 rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium text-xs border-0">
                Confirmar Entrega
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL RENDICIÓN DE CUENTAS */}
      {/* ========================================================================= */}
      <Dialog open={modalRendirOpen} onOpenChange={setModalRendirOpen}>
        <DialogContent className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" />
              Rendición de Cuentas &amp; Facturas
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRendirGasto} className="space-y-3 text-xs pt-2">
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-2.5 rounded flex justify-between items-center">
              <div>
                <span className="text-slate-600 dark:text-slate-400 block font-semibold text-[10px] uppercase">VALE:</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{solicitudSeleccionada?.CodigoSolicitud}</span>
              </div>
              <div className="text-right">
                <span className="text-slate-600 dark:text-slate-400 block font-semibold text-[10px] uppercase">FONDOS ENTREGADOS:</span>
                <span className="font-mono tabular-nums font-bold text-[#0369A1] dark:text-[#38BDF8] text-xs">
                  Bs. {Number(solicitudSeleccionada?.MontoEntregado || 0).toFixed(2)}
                </span>
              </div>
            </div>

            {/* Desglose de Facturas y Recibos */}
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider text-[11px]">
                  Desglose de Gastos Realizados:
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={agregarItemRendicion}
                  className="h-6 px-2 text-[10px] font-medium border-slate-300 dark:border-slate-700 rounded gap-1"
                >
                  <PlusCircle className="h-3 w-3" />
                  + Agregar Fila
                </Button>
              </div>

              {/* Encabezados de columnas */}
              <div className="grid grid-cols-12 gap-1.5 px-2 text-[10px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                <span className="col-span-4">Concepto *</span>
                <span className="col-span-2">N° Factura / Rec.</span>
                <span className="col-span-3">Proveedor</span>
                <span className="col-span-2 text-right">Monto Bs. *</span>
                <span className="col-span-1 text-center">Quitar</span>
              </div>

              {itemsRendicion.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-1.5 rounded">
                  <div className="col-span-4">
                    <Input
                      placeholder="Concepto del gasto"
                      value={it.Concepto}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].Concepto = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-xs h-7 rounded border-slate-300 dark:border-slate-700"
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
                      className="text-xs h-7 rounded border-slate-300 dark:border-slate-700 font-mono"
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
                      className="text-xs h-7 rounded border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={it.Monto}
                      onChange={(e) => {
                        const nuevo = [...itemsRendicion];
                        nuevo[idx].Monto = e.target.value;
                        setItemsRendicion(nuevo);
                      }}
                      className="text-xs h-7 font-mono tabular-nums text-right font-bold rounded border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="col-span-1 flex justify-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => eliminarItemRendicion(idx)}
                      title="Eliminar esta fila de gasto"
                      className="h-7 w-7 p-0 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-rose-950/70 rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            {/* Subida Comprobante Digital */}
            <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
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
                        toast.error(`El archivo supera el límite de 5 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB). Por favor seleccione un archivo más liviano.`);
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
                        toast.success("¡Comprobante subido exitosamente!", { id: "upload-comp" });
                      } catch (err) {
                        toast.error("Error al subir comprobante: " + (err.message || err), { id: "upload-comp" });
                      } finally {
                        setSubiendoComprobante(false);
                      }
                    }}
                  />
                  {subiendoComprobante && (
                    <div className="flex items-center gap-2 text-xs text-[#0369A1] dark:text-[#38BDF8] font-medium py-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Subiendo comprobante...</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-2.5 bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] rounded flex justify-between items-center gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80] shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-xs text-slate-800 dark:text-slate-100 truncate max-w-[240px]">
                          {comprobanteSubido.NombreOriginal}
                        </span>
                        <StatusBadge estado="VERIFICADO" variant="success" label="Digitalizado" showDot={false} />
                      </div>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 font-mono block">
                        {(comprobanteSubido.TamanoBytes / 1024).toFixed(1)} KB • Respaldo verificado
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={comprobanteSubido.UrlArchivo}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title="Ver comprobante en pestaña nueva"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Ver
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setComprobanteSubido(null);
                        setArchivoComprobante(null);
                      }}
                      className="h-7 px-2 text-xs text-[#B91C1C] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-rose-950/70 rounded"
                      title="Cambiar comprobante"
                    >
                      Cambiar
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Cómputo Automático de Reintegro */}
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Total Gastado Real:</span>
                <span className="font-bold font-mono tabular-nums text-[#0369A1] dark:text-[#38BDF8]">Bs. {calcularTotalGastoReal().toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-1 font-bold">
                <span className="text-slate-800 dark:text-slate-200">Reintegro en Efectivo a Caja:</span>
                <span className={`font-mono tabular-nums ${calcularReintegro() >= 0 ? "text-[#15803D] dark:text-[#4ADE80]" : "text-[#B91C1C] dark:text-[#F87171]"}`}>
                  Bs. {calcularReintegro().toFixed(2)}
                </span>
              </div>
            </div>

            <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalRendirOpen(false)}
                className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={subiendoComprobante}
                className="h-8 px-3 rounded bg-[#15803D] hover:bg-green-800 text-white font-medium text-xs border-0 gap-1.5"
              >
                {subiendoComprobante ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Subiendo comprobante...
                  </>
                ) : (
                  "Enviar Rendición a Gerencia"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL RESOLUCIÓN GERENCIAL */}
      {/* ========================================================================= */}
      <Dialog open={modalGerenciaOpen} onOpenChange={setModalGerenciaOpen}>
        <DialogContent className="w-full sm:max-w-md p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Aprobación de Gerencia
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 text-xs pt-2">
            <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                Al confirmar la aprobación gerencial:
              </p>
              <ul className="list-disc pl-4 text-slate-600 dark:text-slate-400 space-y-0.5 mt-1 text-[11px]">
                <li>Se registra automáticamente el egreso contable en el Libro de Caja por el monto real de Bs. {Number(solicitudSeleccionada?.MontoGastoReal || 0).toFixed(2)}.</li>
                <li>Se autoriza y desbloquea la emisión física e impresión formal del vale.</li>
              </ul>
            </div>

            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Observaciones de Gerencia (Opcional):
              </label>
              <Input
                placeholder="Aprobado y verificado conforme por Gerencia General"
                value={observacionGerencia}
                onChange={(e) => setObservacionGerencia(e.target.value)}
                className="text-xs h-8 rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                onClick={() => handleResolverGerencia(true)}
                disabled={resolviendoGerencia}
                className="flex-1 bg-[#15803D] hover:bg-green-800 text-white font-medium text-xs h-8 rounded border-0"
              >
                {resolviendoGerencia ? "Registrando Asiento..." : "Firmar y Aprobar Egreso"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleResolverGerencia(false)}
                disabled={resolviendoGerencia}
                className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A] h-8 px-3 rounded"
              >
                Rechazar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL IMPRESIÓN FORMAL VALE DE CAJA CHICA */}
      {/* ========================================================================= */}
      <Dialog open={modalImprimirOpen} onOpenChange={setModalImprimirOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 bg-white dark:bg-slate-900 rounded-md border border-slate-300 dark:border-slate-700 print:border-none print:p-0">
          <DialogHeader className="border-b border-slate-200 dark:border-slate-800 pb-2 flex justify-between items-center print:hidden">
            <DialogTitle className="text-xs font-bold text-slate-900 dark:text-slate-100">
              Vale Oficial de Caja Chica - Comprobante de Egreso
            </DialogTitle>
          </DialogHeader>

          {datosImpresion && (
            <div className="p-4 border border-slate-300 dark:border-slate-700 rounded text-xs space-y-3 print:border-none print:p-2">
              <div className="text-center border-b border-slate-900 dark:border-slate-200 print:border-slate-900 pb-2">
                <h3 className="font-bold text-sm uppercase text-slate-900 dark:text-slate-100">PAPELERA BLANQUITA</h3>
                <p className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">VALE DE EGRESO CAJA CHICA N° {datosImpresion.CodigoSolicitud}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-2 text-[11px]">
                <div><span className="text-slate-600 dark:text-slate-400">Solicitante:</span> <span className="font-bold text-slate-900 dark:text-slate-100">{datosImpresion.NombreSolicitante}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400">Departamento:</span> <span className="font-medium text-slate-800 dark:text-slate-200">{datosImpresion.DepartamentoSolicitante}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400">Monto Entregado:</span> <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">Bs. {Number(datosImpresion.MontoEntregado || 0).toFixed(2)}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400">Gasto Real Asentado:</span> <span className="font-bold font-mono tabular-nums text-[#0369A1] dark:text-[#38BDF8]">Bs. {Number(datosImpresion.MontoGastoReal || 0).toFixed(2)}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400">Reintegro a Caja:</span> <span className="font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">Bs. {Number(datosImpresion.MontoReintegro || 0).toFixed(2)}</span></div>
                <div><span className="text-slate-600 dark:text-slate-400">Aprobado por:</span> <span className="font-bold text-slate-900 dark:text-slate-100">GERENCIA GENERAL</span></div>
              </div>

              <div className="pt-6 grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4 sm:gap-2 text-center text-[10px]">
                <div className="border-t border-slate-400 dark:border-slate-600 pt-1 text-slate-700 dark:text-slate-300">Firma Solicitante</div>
                <div className="border-t border-slate-400 dark:border-slate-600 pt-1 text-slate-700 dark:text-slate-300">Firma Tesorería</div>
                <div className="border-t border-slate-400 dark:border-slate-600 pt-1 font-bold text-slate-900 dark:text-slate-100">Firma Gerencia</div>
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 print:hidden">
            <Button type="button" onClick={() => window.print()} className="bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs h-8 px-3 rounded font-medium border-0">
              <Printer className="h-3.5 w-3.5 mr-1" /> Imprimir Documento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
