import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell
} from "@/components/ui/table";
import {
  FileText,
  Filter,
  Download,
  Archive,
  CheckCircle2,
  Clock,
  XCircle,
  PlusCircle,
  Eye,
  PenTool,
  RotateCcw,
  Search
} from "lucide-react";
import {
  obtenerDocumentos,
  crearDocumento,
  obtenerTiposReporte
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
  const puedeCrear = !soloPendientesMiFirma && ([1, 2, 3, 4, 5].includes(usuario?.IdRol) || usuario?.IsAdmin) && tiposDisponibles.length > 0;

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
        limit: 50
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
          fecha_fin: nuevoFechaFin
        },
        id_sucursal: parseInt(nuevoSucursal, 10)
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
        return <Badge className="bg-emerald-600 text-white hover:bg-emerald-700">FIRMADO</Badge>;
      case "EN_PROCESO":
        return <Badge className="bg-blue-600 text-white hover:bg-blue-700">EN PROCESO</Badge>;
      case "RECHAZADO":
        return <Badge className="bg-red-600 text-white hover:bg-red-700">RECHAZADO</Badge>;
      default:
        return <Badge variant="secondary">PENDIENTE</Badge>;
    }
  }

  function renderFirmantes(slots = []) {
    if (!slots || slots.length === 0) return <span className="text-xs text-slate-400 dark:text-slate-500">—</span>;

    const tieneNegativa = slots.some((s) => s.estado === "RECHAZADO" || s.motivo_negativa || s.tipo_evento === "NEGATIVA");

    return (
      <div className="flex items-center gap-1.5 flex-wrap">
        {slots.map((slot, idx) => {
          const firmado = slot.estado === "FIRMADO";
          const rechazado = slot.estado === "RECHAZADO" || slot.tipo_evento === "NEGATIVA";
          const inicial = (slot.clave_slot || slot.nombre_rol || "F")[0];

          return (
            <div
              key={idx}
              title={`${slot.clave_slot}: ${slot.estado || "PENDIENTE"}${slot.motivo_negativa ? ` (Negativa: ${slot.motivo_negativa})` : ""}`}
              className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold border ${
                firmado
                  ? "bg-emerald-100 text-emerald-800 border-emerald-400 dark:bg-emerald-950 dark:text-emerald-300"
                  : rechazado
                  ? "bg-amber-100 text-amber-800 border-amber-400 dark:bg-amber-950 dark:text-amber-300"
                  : "bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              {inicial}
            </div>
          );
        })}
        {tieneNegativa && (
          <Badge className="bg-amber-100 text-amber-800 border-amber-400 text-[10px] px-1.5 py-0 font-medium">
            NEGATIVA
          </Badge>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabecera y Filtros */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileText className="w-6 h-6 text-indigo-600" />
            {soloPendientesMiFirma
              ? "Pendientes de mi Firma"
              : modulo
              ? `Documentos Firmables — ${modulo}`
              : "Bandeja de Documentos Oficiales"}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {soloPendientesMiFirma
              ? "Documentos de todos los módulos que requieren tu firma electrónica"
              : "Generación, flujo de firmas electrónicas, descargas y auditoría forense"}
          </p>
        </div>

        {puedeCrear && (
          <Button
            onClick={() => setModalNuevo(true)}
            className="bg-indigo-600 hover:bg-indigo-700 text-white self-start md:self-auto"
          >
            <PlusCircle className="w-4 h-4 mr-1.5" />
            Nuevo Documento
          </Button>
        )}
      </div>

      {/* Métricas de Control de Entregas para Contabilidad */}
      {controlEntregas && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card className="p-3 border-l-4 border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/20">
            <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
              Entregas sin Documento
            </p>
            <p className="text-xl font-bold text-amber-900 dark:text-amber-100">
              {controlEntregas.total_sin_documento ?? 0}
            </p>
            <p className="text-[11px] text-amber-700/80">Notas de entrega pendientes de emisión</p>
          </Card>

          <Card className="p-3 border-l-4 border-l-rose-500 bg-rose-50/40 dark:bg-rose-950/20">
            <p className="text-xs font-medium text-rose-800 dark:text-rose-300">
              Con Negativa de Cliente
            </p>
            <p className="text-xl font-bold text-rose-900 dark:text-rose-100">
              {controlEntregas.total_con_negativa ?? 0}
            </p>
            <p className="text-[11px] text-rose-700/80">Receptores que rechazaron firma digital</p>
          </Card>

          <Card className="p-3 border-l-4 border-l-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20">
            <p className="text-xs font-medium text-indigo-800 dark:text-indigo-300">
              Pendientes G2 (Contabilidad)
            </p>
            <p className="text-xl font-bold text-indigo-900 dark:text-indigo-100">
              {controlEntregas.total_g2_pendientes ?? 0}
            </p>
            <p className="text-[11px] text-indigo-700/80">Listos para liquidación contable final</p>
          </Card>
        </div>
      )}

      {/* Barra de Filtros */}
      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSoloPendientes((v) => !v)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              soloPendientes
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            Pendientes de mi firma
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${soloPendientes ? "bg-white/20 text-white" : "bg-indigo-100 text-indigo-700"}`}>
              {documentos.filter((d) => (d.slots || []).some((s) => s.puede_firmar_usuario && s.estado !== "FIRMADO")).length}
            </span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Tipo de Reporte
            </label>
            <select
              value={tipoReporte}
              onChange={(e) => setTipoReporte(e.target.value)}
              className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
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
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Estado de Firma
            </label>
            <select
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
              className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
            >
              <option value="">Todos los estados</option>
              <option value="PENDIENTE">PENDIENTE</option>
              <option value="EN_PROCESO">EN PROCESO</option>
              <option value="FIRMADO">FIRMADO</option>
              <option value="RECHAZADO">RECHAZADO</option>
            </select>
          </div>

          {esAdminOGerente && (
            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                Sucursal
              </label>
              <select
                value={sucursal}
                onChange={(e) => setSucursal(e.target.value)}
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="">Todas las sucursales</option>
                <option value="1">Sucre (Planta)</option>
                <option value="2">Potosí (Comercial)</option>
              </select>
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Desde
            </label>
            <Input
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="text-xs h-8"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block mb-1">
              Hasta
            </label>
            <Input
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="text-xs h-8"
            />
          </div>
        </div>
      </Card>

      {/* Tabla de Documentos */}
      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50 dark:bg-slate-900/50">
              <TableHead className="font-semibold text-xs">Código</TableHead>
              <TableHead className="font-semibold text-xs">Tipo</TableHead>
              <TableHead className="font-semibold text-xs">Fecha Emisión</TableHead>
              <TableHead className="font-semibold text-xs">Sucursal</TableHead>
              <TableHead className="font-semibold text-xs">Estado</TableHead>
              <TableHead className="font-semibold text-xs">Firmantes</TableHead>
              <TableHead className="text-right font-semibold text-xs">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cargando ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-10 text-slate-500 dark:text-slate-400">
                  <div className="flex justify-center items-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary" />
                    Cargando bandeja de documentos...
                  </div>
                </TableCell>
              </TableRow>
            ) : documentos.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-12 text-slate-400 dark:text-slate-500">
                  No se encontraron documentos firmables con los filtros seleccionados.
                </TableCell>
              </TableRow>
            ) : (
              documentos.map((doc) => {
                const leTocaFirmar = doc.slot_pendiente_usuario;
                return (
                  <TableRow key={doc.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/50">
                    <TableCell className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
                      {doc.codigo_verificacion || `#${doc.id}`}
                    </TableCell>
                    <TableCell className="text-xs font-medium">
                      {doc.tipo_reporte}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500 dark:text-slate-400">
                      {doc.fecha_creacion ? new Date(doc.fecha_creacion).toLocaleDateString("es-BO") : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-600 dark:text-slate-400">
                      {doc.id_sucursal === 1 ? "Sucre" : doc.id_sucursal === 2 ? "Potosí" : "General"}
                    </TableCell>
                    <TableCell>{renderChipEstado(doc.estado)}</TableCell>
                    <TableCell>{renderFirmantes(doc.slots)}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {leTocaFirmar && (
                          <a
                            href={obtenerRutaVisorDocumento({ id: doc.id, tipoReporte: doc.tipo_reporte, modulo, usuario })}
                            className="inline-flex items-center justify-center rounded bg-indigo-600 hover:bg-indigo-700 text-white h-7 px-2.5 text-xs font-medium"
                          >
                            <PenTool className="w-3.5 h-3.5 mr-1" />
                            Firmar
                          </a>
                        )}

                        <a
                          href={obtenerRutaVisorDocumento({ id: doc.id, tipoReporte: doc.tipo_reporte, modulo, usuario })}
                          title="Ver Detalle y Visor PDF"
                          className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </a>

                        <a
                          href={`/api/documentos-firmables/${doc.id}/descargar`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Descargar PDF"
                          className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>

                        {esAdminOGerente && (
                          <a
                            href={`/api/documentos-firmables/${doc.id}/evidencia?formato=zip`}
                            title="Descargar Paquete de Evidencia Forense (ZIP)"
                            className="inline-flex items-center justify-center rounded h-7 px-2 text-xs text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/30"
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
      </Card>

      {/* Modal Crear Nuevo Documento */}
      <Dialog open={modalNuevo} onOpenChange={setModalNuevo}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCrearDocumento}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-indigo-600" />
                Generar Nuevo Documento Firmable
              </DialogTitle>
              <DialogDescription>
                Emite un reporte oficial e inicia la cadena de firmas autorizadas.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tipo de Reporte
                </label>
                <select
                  value={nuevoTipo}
                  onChange={(e) => setNuevoTipo(e.target.value)}
                  className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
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
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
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

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Sucursal
                </label>
                <select
                  value={nuevoSucursal}
                  onChange={(e) => setNuevoSucursal(e.target.value)}
                  className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="1">Planta Sucre</option>
                  <option value="2">Distribuidora Potosí</option>
                </select>
              </div>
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
              <Button
                type="submit"
                disabled={creando}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {creando ? "Generando..." : "Emitir y Comenzar Flujo"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
