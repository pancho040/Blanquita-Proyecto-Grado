import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  PageHeader,
  StatusBadge,
  KpiCard,
  KpiGrid,
  SelectField,
  EstadoVacio,
} from "@/components/common";
import {
  FileText,
  Download,
  Archive,
  PlusCircle,
  Eye,
  PenTool,
  AlertTriangle,
  FileWarning,
  Clock,
} from "lucide-react";
import {
  obtenerDocumentos,
  crearDocumento,
  obtenerTiposReporte,
} from "@/services/Firma/firmaService";
import { obtenerRutaVisorDocumento } from "@/lib/documentosRutas";

export default function BandejaDocumentos({ usuario, modulo = null, soloPendientesMiFirma = false }) {
  const [documentos, setDocumentos] = useState([]);
  const [tiposDisponibles, setTiposDisponibles] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [controlEntregas, setControlEntregas] = useState(null);

  // Filtros
  const [soloPendientes, setSoloPendientes] = useState(Boolean(soloPendientesMiFirma));
  const [tipoReporte, setTipoReporte] = useState("");
  const [estado, setEstado] = useState("");
  const [sucursal, setSucursal] = useState("");
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");

  // Modal Nuevo Documento
  const [modalNuevo, setModalNuevo] = useState(false);
  const [nuevoTipo, setNuevoTipo] = useState("FLUJO_CAJA");
  const [nuevoFechaInicio, setNuevoFechaInicio] = useState(
    new Date(Date.now() - 7 * 86400000).toISOString().split("T")[0]
  );
  const [nuevoFechaFin, setNuevoFechaFin] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [nuevoSucursal, setNuevoSucursal] = useState("1");
  const [creando, setCreando] = useState(false);

  const esAdminOGerente = usuario?.IsAdmin || [3, 4].includes(usuario?.IdRol);
  const puedeCrear =
    !soloPendientesMiFirma &&
    ([1, 2, 3, 4, 5].includes(usuario?.IdRol) || usuario?.IsAdmin) &&
    tiposDisponibles.length > 0;

  useEffect(() => {
    obtenerTiposReporte(modulo)
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setTiposDisponibles(data);
          setNuevoTipo(data[0].tipo);
        } else {
          setTiposDisponibles([]);
        }
      })
      .catch((err) => {
        console.error("Error al cargar tipos de reporte:", err);
      });
  }, [modulo]);

  useEffect(() => {
    if (esAdminOGerente && !soloPendientesMiFirma && (!modulo || modulo === "Contabilidad")) {
      fetch("/api/documentos-firmables/control-entregas")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setControlEntregas(d))
        .catch(() => {});
    }
  }, [esAdminOGerente, soloPendientesMiFirma, modulo]);

  useEffect(() => {
    cargarDocumentos();
  }, [tipoReporte, estado, sucursal, fechaDesde, fechaHasta, modulo, soloPendientes]);

  async function cargarDocumentos() {
    try {
      setCargando(true);
      const data = await obtenerDocumentos({
        modulo: modulo || undefined,
        solo_pendientes_mi_firma: soloPendientes || undefined,
        tipo_reporte: tipoReporte || undefined,
        estado: estado || undefined,
        sucursal: sucursal || undefined,
        fecha_desde: fechaDesde || undefined,
        fecha_hasta: fechaHasta || undefined,
        limit: 50,
      });
      setDocumentos(Array.isArray(data) ? data : data.documentos || []);
    } catch (err) {
      toast.error(err.message || "Error al cargar documentos");
    } finally {
      setCargando(false);
    }
  }

  async function handleCrearDocumento(e) {
    e.preventDefault();
    try {
      setCreando(true);
      const payload = {
        tipo_reporte: nuevoTipo,
        parametros: {
          fecha_inicio: nuevoFechaInicio,
          fecha_fin: nuevoFechaFin,
        },
        id_sucursal: parseInt(nuevoSucursal, 10),
      };

      const resp = await crearDocumento(payload);
      toast.success(resp.mensaje || "Documento generado exitosamente");
      setModalNuevo(false);
      await cargarDocumentos();
    } catch (err) {
      toast.error(err.message || "Error al generar documento");
    } finally {
      setCreando(false);
    }
  }

  function renderChipEstado(est) {
    switch (est) {
      case "FIRMADO":
        return <StatusBadge estado="FIRMADO" variant="success" label="FIRMADO" />;
      case "EN_PROCESO":
        return <StatusBadge estado="EN_PROCESO" variant="info" label="EN PROCESO" />;
      case "RECHAZADO":
        return <StatusBadge estado="RECHAZADO" variant="danger" label="RECHAZADO" />;
      default:
        return <StatusBadge estado={est || "PENDIENTE"} variant="neutral" label="PENDIENTE" />;
    }
  }

  function renderFirmantes(slots = []) {
    if (!slots || slots.length === 0) {
      return <span className="text-xs text-slate-600 dark:text-slate-400">—</span>;
    }

    const tieneNegativa = slots.some(
      (s) => s.estado === "RECHAZADO" || s.motivo_negativa || s.tipo_evento === "NEGATIVA"
    );

    return (
      <div className="flex items-center gap-1.5 flex-wrap">
        {slots.map((slot, idx) => {
          const firmado = slot.estado === "FIRMADO";
          const rechazado = slot.estado === "RECHAZADO" || slot.tipo_evento === "NEGATIVA";
          const inicial = (slot.clave_slot || slot.nombre_rol || "F")[0];

          return (
            <div
              key={idx}
              title={`${slot.clave_slot}: ${slot.estado || "PENDIENTE"}${
                slot.motivo_negativa ? ` (Negativa: ${slot.motivo_negativa})` : ""
              }`}
              className={`w-7 h-7 rounded flex items-center justify-center text-[10px] font-bold border ${
                firmado
                  ? "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                  : rechazado
                  ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                  : "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
              }`}
            >
              {inicial}
            </div>
          );
        })}
        {tieneNegativa && <StatusBadge estado="OBSERVADO" variant="warning" label="NEGATIVA" />}
      </div>
    );
  }

  const pendientesCount = documentos.filter((d) =>
    (d.slots || []).some((s) => s.puede_firmar_usuario && s.estado !== "FIRMADO")
  ).length;

  return (
    <div className="space-y-4">
      <PageHeader
        titulo={
          soloPendientesMiFirma
            ? "Pendientes de mi Firma"
            : modulo
            ? `Documentos Firmables — ${modulo}`
            : "Bandeja de Documentos Oficiales"
        }
        subtitulo={
          soloPendientesMiFirma
            ? "Documentos de todos los módulos que requieren tu firma electrónica"
            : "Generación, flujo de firmas electrónicas, descargas y auditoría forense"
        }
        icono={FileText}
        mostrarFiltro={false}
      >
        {puedeCrear && (
          <Button
            type="button"
            variant="brand"
            onClick={() => setModalNuevo(true)}
            className="font-semibold"
          >
            <PlusCircle className="w-3.5 h-3.5 mr-1.5" />
            Nuevo Documento
          </Button>
        )}
      </PageHeader>

      {/* Métricas de Control de Entregas para Contabilidad */}
      {controlEntregas && (
        <KpiGrid columnas={3}>
          <KpiCard
            titulo="Entregas sin Documento"
            valor={controlEntregas.total_sin_documento ?? 0}
            icon={FileWarning}
            variant="amber"
            subtexto="Notas de entrega pendientes de emisión"
          />
          <KpiCard
            titulo="Con Negativa de Cliente"
            valor={controlEntregas.total_con_negativa ?? 0}
            icon={AlertTriangle}
            variant="red"
            subtexto="Receptores que rechazaron firma digital"
          />
          <KpiCard
            titulo="Pendientes G2 (Contabilidad)"
            valor={controlEntregas.total_g2_pendientes ?? 0}
            icon={Clock}
            variant="brand"
            subtexto="Listos para liquidación contable final"
          />
        </KpiGrid>
      )}

      {/* Barra de Filtros */}
      <Card className="border border-slate-200 dark:border-slate-800 rounded p-4 space-y-3 bg-white dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSoloPendientes((v) => !v)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded text-xs font-semibold border transition-colors duration-150 cursor-pointer ${
              soloPendientes
                ? "bg-[#1C96C5] hover:bg-[#157A9E] text-white border-[#1C96C5]"
                : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Pendientes de mi firma
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono tabular-nums ${
                soloPendientes
                  ? "bg-white/20 text-white"
                  : "bg-[#F0F9FF] dark:bg-[#082F49] text-[#157A9E] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#075985]"
              }`}
            >
              {pendientesCount}
            </span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <SelectField
            etiqueta="Tipo de Reporte"
            value={tipoReporte}
            onValueChange={setTipoReporte}
          >
            <option value="">Todos los tipos</option>
            {tiposDisponibles.length > 0 ? (
              tiposDisponibles.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.tipo} - {t.descripcion || t.modulo}
                </option>
              ))
            ) : (
              <>
                <option value="FLUJO_CAJA">Flujo de Caja</option>
                <option value="CIERRE_RUTA">Cierre de Ruta</option>
                <option value="PLANILLA">Planilla de Sueldos</option>
                <option value="REPORTE_RRHH">Reporte de RRHH</option>
                <option value="VENTA_ENTREGA">Venta y Entrega en Ruta</option>
                <option value="SALIDA_CARGA">Salida de Carga</option>
                <option value="COBRO">Cobro en Ruta</option>
              </>
            )}
          </SelectField>

          <SelectField
            etiqueta="Estado de Firma"
            value={estado}
            onValueChange={setEstado}
            opciones={[
              { value: "", label: "Todos los estados" },
              { value: "PENDIENTE", label: "PENDIENTE" },
              { value: "EN_PROCESO", label: "EN PROCESO" },
              { value: "FIRMADO", label: "FIRMADO" },
              { value: "RECHAZADO", label: "RECHAZADO" },
            ]}
          />

          {esAdminOGerente && (
            <SelectField
              etiqueta="Sucursal"
              value={sucursal}
              onValueChange={setSucursal}
              opciones={[
                { value: "", label: "Todas las sucursales" },
                { value: "1", label: "Sucre (Planta)" },
                { value: "2", label: "Potosí (Comercial)" },
              ]}
            />
          )}

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Desde
            </label>
            <Input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="text-xs h-9"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hasta
            </label>
            <Input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="text-xs h-9"
            />
          </div>
        </div>
      </Card>

      {/* Tabla de Documentos */}
      <Card className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Código
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Tipo
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Fecha Emisión
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Sucursal
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Estado
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Firmantes
                </TableHead>
                <TableHead className="text-right font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Acciones
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cargando ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="text-center py-10 text-slate-600 dark:text-slate-400"
                  >
                    <div className="flex justify-center items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-[#1C96C5] border-t-transparent" />
                      Cargando bandeja de documentos...
                    </div>
                  </TableCell>
                </TableRow>
              ) : documentos.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="p-0">
                    <EstadoVacio
                      titulo="Sin documentos firmables"
                      descripcion="No se encontraron documentos firmables con los filtros seleccionados."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                documentos.map((doc) => {
                  const leTocaFirmar = doc.slot_pendiente_usuario;
                  return (
                    <TableRow
                      key={doc.id}
                      className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <TableCell className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                        {doc.codigo_verificacion || `#${doc.id}`}
                      </TableCell>
                      <TableCell className="text-xs font-medium text-slate-800 dark:text-slate-200">
                        {doc.tipo_reporte}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                        {doc.fecha_creacion
                          ? new Date(doc.fecha_creacion).toLocaleDateString("es-BO")
                          : "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 dark:text-slate-400">
                        {doc.id_sucursal === 1
                          ? "Sucre"
                          : doc.id_sucursal === 2
                          ? "Potosí"
                          : "General"}
                      </TableCell>
                      <TableCell>{renderChipEstado(doc.estado)}</TableCell>
                      <TableCell>{renderFirmantes(doc.slots)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {leTocaFirmar && (
                            <a
                              href={obtenerRutaVisorDocumento({
                                id: doc.id,
                                tipoReporte: doc.tipo_reporte,
                                modulo,
                                usuario,
                              })}
                              className="inline-flex items-center justify-center rounded bg-[#1C96C5] hover:bg-[#157A9E] text-white h-7 px-2.5 text-xs font-medium transition-colors"
                            >
                              <PenTool className="w-3.5 h-3.5 mr-1" />
                              Firmar
                            </a>
                          )}

                          <a
                            href={obtenerRutaVisorDocumento({
                              id: doc.id,
                              tipoReporte: doc.tipo_reporte,
                              modulo,
                              usuario,
                            })}
                            title="Ver Detalle y Visor PDF"
                            className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </a>

                          <a
                            href={`/api/documentos-firmables/${doc.id}/descargar`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Descargar PDF"
                            className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>

                          {esAdminOGerente && (
                            <a
                              href={`/api/documentos-firmables/${doc.id}/evidencia?formato=zip`}
                              title="Descargar Paquete de Evidencia Forense (ZIP)"
                              className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-[#157A9E] hover:text-[#1C96C5] dark:text-[#38BDF8] hover:bg-sky-50 dark:hover:bg-sky-950/60 transition-colors"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Modal Crear Nuevo Documento */}
      <Dialog open={modalNuevo} onOpenChange={setModalNuevo}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCrearDocumento}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-[#1C96C5] dark:text-[#38BDF8]" />
                Generar Nuevo Documento Firmable
              </DialogTitle>
              <DialogDescription>
                Emite un reporte oficial e inicia la cadena de firmas autorizadas.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <SelectField
                etiqueta="Tipo de Reporte"
                value={nuevoTipo}
                onValueChange={setNuevoTipo}
              >
                {tiposDisponibles.length > 0 ? (
                  tiposDisponibles.map((t) => (
                    <option key={t.tipo} value={t.tipo}>
                      {t.tipo} — {t.descripcion || t.modulo}
                    </option>
                  ))
                ) : (
                  <>
                    <option value="FLUJO_CAJA">Flujo de Caja Oficial</option>
                    <option value="CIERRE_RUTA">Cierre de Ruta de Reparto</option>
                    <option value="PLANILLA">Planilla Mensual de Sueldos</option>
                    <option value="REPORTE_RRHH">Reporte de Asistencia y Personal</option>
                  </>
                )}
              </SelectField>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Fecha Inicio
                  </label>
                  <Input
                    type="date"
                    required
                    value={nuevoFechaInicio}
                    onChange={(e) => setNuevoFechaInicio(e.target.value)}
                    className="text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Fecha Fin
                  </label>
                  <Input
                    type="date"
                    required
                    value={nuevoFechaFin}
                    onChange={(e) => setNuevoFechaFin(e.target.value)}
                    className="text-xs"
                  />
                </div>
              </div>

              <SelectField
                etiqueta="Sucursal"
                value={nuevoSucursal}
                onValueChange={setNuevoSucursal}
                opciones={[
                  { value: "1", label: "Planta Sucre" },
                  { value: "2", label: "Distribuidora Potosí" },
                ]}
              />
            </div>

            <DialogFooter className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalNuevo(false)}
                disabled={creando}
              >
                Cancelar
              </Button>
              <Button type="submit" variant="brand" disabled={creando}>
                {creando ? "Generando..." : "Emitir y Comenzar Flujo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
