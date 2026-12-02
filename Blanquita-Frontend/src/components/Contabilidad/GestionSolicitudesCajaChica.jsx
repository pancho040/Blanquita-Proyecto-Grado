import React, { useState, useEffect } from "react";
import {
  Receipt,
  PlusCircle,
  CheckCircle2,
  XCircle,
  FileCheck,
  Search,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  PageHeader,
  KpiCard,
  KpiGrid,
  StatusBadge,
  SelectField,
  PaginacionTabla,
  FiltroEstadoPills,
} from "@/components/common";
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
  ObtenerSolicitudesCajaChica,
  ObtenerCajaChicaKpis,
  CrearSolicitudCajaChica,
  AprobarSolicitudCajaChica,
  RechazarSolicitudCajaChica,
  DescargarSolicitudCajaChica,
} from "@/services/Contabilidad/tesoreriaService";
import { invalidateContabilidad } from "@/lib/cacheService";

export default function GestionSolicitudesCajaChica() {
  const [solicitudes, setSolicitudes] = useState([]);
  const [cargando, setCargando] = useState(true);

  // KPIs de servidor
  const [kpis, setKpis] = useState({
    Total: 0,
    Pendientes: 0,
    Aprobadas: 0,
    Rendidas: 0,
    Rechazadas: 0,
    MontoTotalSolicitado: 0,
  });

  // Filtros y paginación
  const [filtroEstado, setFiltroEstado] = useState("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const [limite, setLimite] = useState(15);
  const [totalRegistros, setTotalRegistros] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);

  // Modales
  const [modalNuevaOpen, setModalNuevaOpen] = useState(false);
  const [modalAprobarOpen, setModalAprobarOpen] = useState(false);
  const [modalRechazarOpen, setModalRechazarOpen] = useState(false);
  const [modalRendirOpen, setModalRendirOpen] = useState(false);
  const [modalValeOpen, setModalValeOpen] = useState(false);
  const [solicitudSeleccionada, setSolicitudSeleccionada] = useState(null);

  // Formulario Nueva Solicitud
  const [formNueva, setFormNueva] = useState({
    solicitante: "",
    departamento: "Producción",
    monto_solicitado: "",
    justificacion: "",
  });
  const [guardandoNueva, setGuardandoNueva] = useState(false);

  // Formulario Rendición
  const [formRendir, setFormRendir] = useState({
    monto_gastado: "",
    detalle_descargo: "",
  });
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [guardandoAccion, setGuardandoAccion] = useState(false);

  useEffect(() => {
    cargarSolicitudes();
  }, [pagina, filtroEstado]);

  // Debounce búsqueda
  useEffect(() => {
    const timer = setTimeout(() => {
      cargarSolicitudes();
    }, 350);
    return () => clearTimeout(timer);
  }, [busqueda]);

  const cargarSolicitudes = async () => {
    try {
      setCargando(true);
      const [kpisRes, data] = await Promise.all([
        ObtenerCajaChicaKpis().catch(() => null),
        ObtenerSolicitudesCajaChica({
          page: pagina,
          limit: limite,
          estado: filtroEstado !== "TODOS" ? filtroEstado : null,
          busqueda: busqueda.trim(),
        }),
      ]);

      if (kpisRes) setKpis(kpisRes);

      const items = Array.isArray(data) ? data : (data?.items || []);
      setSolicitudes(items);
      setTotalRegistros(data?.total != null ? data.total : items.length);
      setTotalPaginas(data?.total_paginas || 1);
    } catch (err) {
      toast.error("Error al cargar solicitudes: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  const handleCrearSolicitud = async (e) => {
    e.preventDefault();
    const monto = parseFloat(formNueva.monto_solicitado);
    if (isNaN(monto) || monto <= 0) {
      toast.error("Ingrese un monto válido mayor a 0");
      return;
    }
    if (!formNueva.solicitante.trim() || !formNueva.justificacion.trim()) {
      toast.error("Complete los campos requeridos");
      return;
    }

    try {
      setGuardandoNueva(true);
      await CrearSolicitudCajaChica({
        solicitante: formNueva.solicitante.trim(),
        departamento: formNueva.departamento,
        monto_solicitado: monto,
        justificacion: formNueva.justificacion.trim(),
      });
      toast.success("¡Solicitud de Caja Chica creada exitosamente!");
      invalidateContabilidad();
      setModalNuevaOpen(false);
      setFormNueva({
        solicitante: "",
        departamento: "Producción",
        monto_solicitado: "",
        justificacion: "",
      });
      await cargarSolicitudes();
    } catch (err) {
      toast.error(err.message || "Error al crear solicitud");
    } finally {
      setGuardandoNueva(false);
    }
  };

  const handleAprobar = async () => {
    if (!solicitudSeleccionada) return;
    try {
      setGuardandoAccion(true);
      await AprobarSolicitudCajaChica(solicitudSeleccionada.IdSolicitud, {
        monto_aprobado: solicitudSeleccionada.MontoSolicitado,
      });
      toast.success("Solicitud aprobada y fondo desembolsado");
      invalidateContabilidad();
      setModalAprobarOpen(false);
      await cargarSolicitudes();
    } catch (err) {
      toast.error(err.message || "Error al aprobar solicitud");
    } finally {
      setGuardandoAccion(false);
    }
  };

  const handleRechazar = async () => {
    if (!solicitudSeleccionada || !motivoRechazo.trim()) {
      toast.error("Debe ingresar un motivo de rechazo");
      return;
    }
    try {
      setGuardandoAccion(true);
      await RechazarSolicitudCajaChica(solicitudSeleccionada.IdSolicitud, {
        motivo_rechazo: motivoRechazo.trim(),
      });
      toast.success("Solicitud rechazada");
      invalidateContabilidad();
      setModalRechazarOpen(false);
      setMotivoRechazo("");
      await cargarSolicitudes();
    } catch (err) {
      toast.error(err.message || "Error al rechazar");
    } finally {
      setGuardandoAccion(false);
    }
  };

  const handleRendir = async (e) => {
    e.preventDefault();
    if (!solicitudSeleccionada) return;
    const gastado = parseFloat(formRendir.monto_gastado);
    if (isNaN(gastado) || gastado < 0) {
      toast.error("Ingrese el monto gastado real");
      return;
    }

    try {
      setGuardandoAccion(true);
      await DescargarSolicitudCajaChica(solicitudSeleccionada.IdSolicitud, {
        monto_gastado: gastado,
        detalle_descargo: formRendir.detalle_descargo.trim() || "Descargo con facturas y recibos",
      });
      toast.success("¡Descargo y rendición de caja chica asentada!");
      invalidateContabilidad();
      setModalRendirOpen(false);
      setFormRendir({ monto_gastado: "", detalle_descargo: "" });
      await cargarSolicitudes();
    } catch (err) {
      toast.error(err.message || "Error al rendir solicitud");
    } finally {
      setGuardandoAccion(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Solicitudes de Caja Chica (Vales SC)"
        subtitulo="Solicitudes de gastos menores, autorizaciones y rendición de descargos"
        icono={Receipt}
        mostrarFiltro={false}
      >
        <Button
          type="button"
          variant="brand"
          onClick={() => setModalNuevaOpen(true)}
          className="flex items-center gap-1.5 font-medium"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Nueva Solicitud
        </Button>
      </PageHeader>

      {/* Tarjetas Resumen desde el Servidor */}
      <KpiGrid columnas={4}>
        <KpiCard titulo="Pendientes" valor={kpis.Pendientes || 0} variant="amber" />
        <KpiCard titulo="Aprobadas / En Curso" valor={kpis.Aprobadas || 0} variant="brand" />
        <KpiCard titulo="Rendidas / Cerradas" valor={kpis.Rendidas || 0} variant="emerald" />
        <KpiCard titulo="Rechazadas" valor={kpis.Rechazadas || 0} variant="red" />
      </KpiGrid>

      {/* Tabla con Filtros */}
      <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative flex-1 sm:w-80">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <Input
              placeholder="Buscar por N° SC, solicitante, departamento..."
              value={busqueda}
              onChange={(e) => {
                setBusqueda(e.target.value);
                setPagina(1);
              }}
              className="pl-8 h-8 bg-white dark:bg-slate-900 text-xs rounded border-slate-300 dark:border-slate-700"
            />
          </div>

          <FiltroEstadoPills
            opciones={[
              { id: "TODOS", label: "Todos" },
              { id: "Pendiente", label: "Pendiente" },
              { id: "Aprobada", label: "Aprobada" },
              { id: "Rendida", label: "Rendida" },
              { id: "Rechazada", label: "Rechazada" },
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
                <th className="px-3 py-2 text-center">N° Solicitud</th>
                <th className="px-3 py-2 text-center">Fecha</th>
                <th className="px-3 py-2">Solicitante / Dpto.</th>
                <th className="px-3 py-2">Justificación / Motivo</th>
                <th className="px-3 py-2 text-right">Monto Solicitado</th>
                <th className="px-3 py-2 text-right">Gastado Real</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cargando ? (
                <tr>
                  <td colSpan="8" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                    Cargando solicitudes de caja chica...
                  </td>
                </tr>
              ) : solicitudes.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                    No se encontraron solicitudes con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                solicitudes.map((s) => (
                  <tr key={s.IdSolicitud} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                    <td className="px-3 py-2 text-xs text-center font-mono font-bold text-[#157A9E] dark:text-[#38BDF8]">
                      {s.NumeroSolicitud}
                    </td>
                    <td className="px-3 py-2 text-xs text-center font-mono text-slate-600 dark:text-slate-400">
                      {s.FechaSolicitud
                        ? new Date(s.FechaSolicitud).toLocaleDateString("es-BO")
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">{s.Solicitante}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400">{s.Departamento || "General"}</div>
                    </td>
                    <td className="px-3 py-2 text-xs max-w-xs text-slate-600 dark:text-slate-400 truncate" title={s.Justificacion}>
                      {s.Justificacion}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      Bs. {Number(s.MontoSolicitado || 0).toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                      {s.MontoGastado != null ? `Bs. ${Number(s.MontoGastado).toFixed(2)}` : "-"}
                    </td>
                    <td className="px-3 py-2 text-xs text-center">
                      <StatusBadge
                        estado={s.Estado}
                        variant={
                          s.Estado === "Pendiente"
                            ? "warning"
                            : s.Estado === "Aprobada"
                              ? "info"
                              : s.Estado === "Rendida"
                                ? "success"
                                : "danger"
                        }
                      />
                    </td>
                    <td className="px-3 py-2 text-xs text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {/* Ver Vale */}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setSolicitudSeleccionada(s);
                            setModalValeOpen(true);
                          }}
                          className="h-7 px-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded"
                          title="Ver Vale de Retiro"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </Button>

                        {/* Acciones por Estado */}
                        {s.Estado === "Pendiente" && (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSolicitudSeleccionada(s);
                                setModalAprobarOpen(true);
                              }}
                              className="h-7 px-2 text-[#0369A1] dark:text-[#38BDF8] border-[#BAE6FD] dark:border-[#075985] hover:bg-[#F0F9FF] dark:hover:bg-[#082F49] text-xs rounded"
                            >
                              Aprobar
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setSolicitudSeleccionada(s);
                                setModalRechazarOpen(true);
                              }}
                              className="h-7 px-2 text-[#B91C1C] dark:text-[#F87171] hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A] text-xs rounded"
                            >
                              Rechazar
                            </Button>
                          </>
                        )}

                        {s.Estado === "Aprobada" && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSolicitudSeleccionada(s);
                              setFormRendir({
                                monto_gastado: (s.MontoSolicitado || "").toString(),
                                detalle_descargo: "",
                              });
                              setModalRendirOpen(true);
                            }}
                            className="h-7 px-2 text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534] hover:bg-[#F0FDF4] dark:hover:bg-[#052E16] text-xs flex items-center gap-1 rounded"
                          >
                            <FileCheck className="h-3.5 w-3.5" />
                            Rendir Cuentas
                          </Button>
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
          indiceInicio={solicitudes.length > 0 ? (pagina - 1) * limite + 1 : 0}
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

      {/* MODAL NUEVA SOLICITUD */}
      {modalNuevaOpen && (
      <Dialog open={modalNuevaOpen} onOpenChange={setModalNuevaOpen}>
        <DialogContent size="md">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[var(--brand)]" />
              Nueva Solicitud de Caja Chica (SC)
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCrearSolicitud} className="space-y-4">
            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Nombre del Solicitante *
              </label>
              <Input
                required
                value={formNueva.solicitante}
                onChange={(e) => setFormNueva({ ...formNueva, solicitante: e.target.value })}
                placeholder="Ej: Miguel Ángel Rojas (Mecánico)"
                className="h-[var(--control-height)] text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                etiqueta="Departamento / Área"
                required
                value={formNueva.departamento}
                onValueChange={(val) => setFormNueva({ ...formNueva, departamento: val })}
                selectClassName="h-[var(--control-height)] text-[length:var(--fs-control)]"
                opciones={[
                  { value: "Producción", label: "Producción" },
                  { value: "Mantenimiento", label: "Mantenimiento" },
                  { value: "Logística", label: "Logística / Choferes" },
                  { value: "Administración", label: "Administración" },
                  { value: "Ventas", label: "Ventas" },
                ]}
              />

              <div>
                <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                  Monto Solicitado (Bs.) *
                </label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.10"
                  required
                  value={formNueva.monto_solicitado}
                  onChange={(e) => setFormNueva({ ...formNueva, monto_solicitado: e.target.value })}
                  placeholder="0.00"
                  className="h-[var(--control-height)] font-mono tabular-nums text-right font-bold text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
                />
              </div>
            </div>

            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Motivo / Justificación del Gasto *
              </label>
              <Textarea
                rows={3}
                required
                value={formNueva.justificacion}
                onChange={(e) => setFormNueva({ ...formNueva, justificacion: e.target.value })}
                placeholder="Detalle los insumos, repuestos, almuerzos de personal o compras menores a realizar..."
                className="text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalNuevaOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={guardandoNueva}
                className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] font-medium border-0"
              >
                {guardandoNueva ? "Guardando..." : "Generar Vale SC"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL APROBAR */}
      {modalAprobarOpen && (
      <Dialog open={modalAprobarOpen} onOpenChange={setModalAprobarOpen}>
        <DialogContent size="sm">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--status-success-text)]" />
              Aprobar Vale {solicitudSeleccionada?.NumeroSolicitud}
            </DialogTitle>
          </DialogHeader>
          <div className="text-[length:var(--fs-body)] text-[var(--text-secondary)]">
            <p>
              ¿Confirma la entrega de <strong className="font-mono tabular-nums text-[var(--text-primary)]">Bs. {Number(solicitudSeleccionada?.MontoSolicitado || 0).toFixed(2)}</strong> en efectivo a <strong className="text-[var(--text-primary)]">{solicitudSeleccionada?.Solicitante}</strong>?
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalAprobarOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleAprobar}
              disabled={guardandoAccion}
              className="bg-[var(--status-success-solid)] hover:bg-[var(--status-success-solid-hover)] text-white font-medium border-0"
            >
              {guardandoAccion ? "Aprobando..." : "Confirmar y Desembolsar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL RECHAZAR */}
      {modalRechazarOpen && (
      <Dialog open={modalRechazarOpen} onOpenChange={setModalRechazarOpen}>
        <DialogContent size="sm">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <XCircle className="h-4 w-4 text-[var(--status-danger-text)]" />
              Rechazar Solicitud
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block">
              Motivo del Rechazo *
            </label>
            <Textarea
              rows={2}
              required
              value={motivoRechazo}
              onChange={(e) => setMotivoRechazo(e.target.value)}
              placeholder="Indique el motivo por el cual no procede..."
              className="text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalRechazarOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleRechazar}
              disabled={guardandoAccion}
              className="bg-[var(--status-danger-solid)] hover:bg-[var(--status-danger-solid-hover)] text-white font-medium border-0"
            >
              {guardandoAccion ? "Rechazando..." : "Confirmar Rechazo"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL RENDIR / DESCARGO */}
      {modalRendirOpen && (
      <Dialog open={modalRendirOpen} onOpenChange={setModalRendirOpen}>
        <DialogContent size="md">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3">
            <DialogTitle className="flex items-center gap-2">
              <FileCheck className="h-4 w-4 text-[var(--status-success-text)]" />
              Rendición de Cuentas: {solicitudSeleccionada?.NumeroSolicitud}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRendir} className="space-y-4">
            <div className="p-3 bg-[var(--surface-subtle)] rounded-[var(--radius-card)] border border-[var(--border-default)] text-[length:var(--fs-label)] grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><strong className="text-[var(--text-primary)]">Solicitante:</strong> <span className="text-[var(--text-secondary)]">{solicitudSeleccionada?.Solicitante}</span></div>
              <div><strong className="text-[var(--text-primary)]">Monto Entregado:</strong> <span className="font-mono tabular-nums text-[var(--text-primary)]">Bs. {Number(solicitudSeleccionada?.MontoSolicitado || 0).toFixed(2)}</span></div>
            </div>

            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Monto Gastado Real (Bs.) *
              </label>
              <Input
                type="number"
                step="0.01"
                min="0"
                required
                value={formRendir.monto_gastado}
                onChange={(e) => setFormRendir({ ...formRendir, monto_gastado: e.target.value })}
                className="h-[var(--control-height)] font-mono tabular-nums text-right font-bold text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
              />
              {solicitudSeleccionada && (
                <div className="text-[length:var(--fs-helper)] mt-1 font-medium font-mono">
                  {parseFloat(formRendir.monto_gastado || 0) < Number(solicitudSeleccionada.MontoSolicitado || 0) ? (
                    <span className="text-[var(--status-success-text)]">
                      Vuelto a devolver en caja: Bs.{" "}
                      {(Number(solicitudSeleccionada.MontoSolicitado || 0) - parseFloat(formRendir.monto_gastado || 0)).toFixed(2)}
                    </span>
                  ) : parseFloat(formRendir.monto_gastado || 0) > Number(solicitudSeleccionada.MontoSolicitado || 0) ? (
                    <span className="text-[var(--status-warning-text)]">
                      Saldo a favor del solicitante: Bs.{" "}
                      {(parseFloat(formRendir.monto_gastado || 0) - Number(solicitudSeleccionada.MontoSolicitado || 0)).toFixed(2)}
                    </span>
                  ) : (
                    <span className="text-[var(--text-secondary)]">Gasto exacto sin vuelto</span>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Detalle de Descargo y Números de Factura / Recibo
              </label>
              <Textarea
                rows={3}
                value={formRendir.detalle_descargo}
                onChange={(e) => setFormRendir({ ...formRendir, detalle_descargo: e.target.value })}
                placeholder="Ej: Factura N° 1245 Ferretería Sucre por tornillos y arandelas; Recibo N° 45 por almuerzos..."
                className="text-[length:var(--fs-control)] rounded-[var(--radius-control)] border-[var(--border-input)]"
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalRendirOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={guardandoAccion}
                className="bg-[var(--status-success-solid)] hover:bg-[var(--status-success-solid-hover)] text-white font-medium border-0"
              >
                {guardandoAccion ? "Registrando..." : "Asentar Rendición"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL VISTA VALE DE CAJA CHICA (FORMATO OFICIAL BLANQUITA) */}
      {modalValeOpen && (
      <Dialog open={modalValeOpen} onOpenChange={setModalValeOpen}>
        <DialogContent size="md" className="print:border-none print:p-0">
          <DialogHeader className="border-b border-[var(--border-default)] pb-3 print:hidden">
            <DialogTitle className="flex items-center gap-2">
              <Printer className="h-4 w-4 text-[var(--brand)]" />
              Vale de Retiro de Caja Chica
            </DialogTitle>
          </DialogHeader>

          {solicitudSeleccionada && (
            <div className="border border-[var(--border-strong)] rounded-[var(--radius-card)] p-4 bg-[var(--surface-card)] space-y-3 font-sans text-[length:var(--fs-body)] print:border-none print:p-2">
              {/* Encabezado Vale */}
              <div className="flex justify-between items-center border-b border-[var(--text-primary)] print:border-slate-900 pb-2">
                <div>
                  <div className="font-bold text-sm text-[var(--text-primary)] uppercase">SHEMA ASOCIADOS S.R.L.</div>
                  <div className="text-[var(--text-secondary)] text-[length:var(--fs-helper)]">Papel Blanquita - Sucre, Bolivia</div>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-sm text-[var(--brand-text)]">
                    {solicitudSeleccionada.NumeroSolicitud}
                  </div>
                  <div className="text-[var(--text-secondary)] font-mono text-[length:var(--fs-helper)]">
                    {new Date(solicitudSeleccionada.FechaSolicitud).toLocaleDateString("es-BO")}
                  </div>
                </div>
              </div>

              {/* Cuerpo Vale */}
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 py-1">
                <div>
                  <span className="text-[var(--text-secondary)] block text-[length:var(--fs-helper)] uppercase">Solicitado por:</span>
                  <span className="font-bold text-[var(--text-primary)] text-[length:var(--fs-label)]">{solicitudSeleccionada.Solicitante}</span>
                </div>
                <div>
                  <span className="text-[var(--text-secondary)] block text-[length:var(--fs-helper)] uppercase">Área:</span>
                  <span className="font-medium text-[var(--text-primary)]">{solicitudSeleccionada.Departamento}</span>
                </div>
              </div>

              <div className="bg-[var(--surface-subtle)] p-2.5 rounded-[var(--radius-card)] border border-[var(--border-default)]">
                <span className="text-[var(--text-secondary)] block text-[length:var(--fs-helper)] uppercase">Concepto / Justificación:</span>
                <p className="text-[var(--text-primary)] mt-0.5">{solicitudSeleccionada.Justificacion}</p>
              </div>

              <div className="flex justify-between items-center p-2.5 bg-[var(--status-info-bg)] rounded-[var(--radius-card)] border border-[var(--status-info-border)]">
                <span className="font-bold text-[var(--text-primary)] uppercase text-[length:var(--fs-label)]">Importe Total Entregado:</span>
                <span className="font-bold font-mono tabular-nums text-base text-[var(--status-info-text)]">
                  Bs. {Number(solicitudSeleccionada?.MontoSolicitado || 0).toFixed(2)}
                </span>
              </div>

              {/* Firmas de Autorización */}
              <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4 sm:gap-2 pt-6 text-center text-[length:var(--fs-helper)] text-[var(--text-secondary)]">
                <div className="border-t border-[var(--border-strong)] pt-1">
                  <div>Solicitante</div>
                  <div className="font-medium text-[var(--text-primary)] truncate">{solicitudSeleccionada.Solicitante}</div>
                </div>
                <div className="border-t border-[var(--border-strong)] pt-1">
                  <div>Autorizado por</div>
                  <div className="font-medium text-[var(--text-primary)]">Contabilidad / Gerencia</div>
                </div>
                <div className="border-t border-[var(--border-strong)] pt-1">
                  <div>Recibido conforme</div>
                  <div className="font-medium text-[var(--text-primary)]">Firma y C.I.</div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="print:hidden">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalValeOpen(false)}
            >
              Cerrar
            </Button>
            <Button
              type="button"
              onClick={() => {
                window.print();
              }}
              className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] flex items-center gap-1.5 font-medium border-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Imprimir Vale
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}
