import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  PageHeader,
  StatusBadge,
  ConfirmDialog,
  SelectField,
  EstadoVacio,
} from "@/components/common";
import { UserCheck, PlusCircle, Trash2, Lock } from "lucide-react";
import {
  obtenerPermisosFirma,
  otorgarPermisoFirma,
  revocarPermisoFirma,
} from "@/services/Firma/firmaService";

export default function GestionPermisosFirma() {
  const [permisos, setPermisos] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Modal Otorgar Permiso
  const [modalNuevo, setModalNuevo] = useState(false);
  const [idUsuarioDestino, setIdUsuarioDestino] = useState("");
  const [tipoPermiso, setTipoPermiso] = useState("DELEGAR");
  const [fechaExpira, setFechaExpira] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Confirmación Revocar Permiso
  const [permisoARevocar, setPermisoARevocar] = useState(null);
  const [revocando, setRevocando] = useState(false);

  useEffect(() => {
    cargarPermisos();
  }, []);

  async function cargarPermisos() {
    try {
      setCargando(true);
      const data = await obtenerPermisosFirma();
      setPermisos(Array.isArray(data) ? data : data.permisos || []);
    } catch (err) {
      toast.error(err.message || "Error al cargar permisos de firma");
    } finally {
      setCargando(false);
    }
  }

  async function handleOtorgar(e) {
    e.preventDefault();
    if (!idUsuarioDestino) {
      toast.error("Por favor ingresa el ID del usuario.");
      return;
    }

    try {
      setGuardando(true);
      await otorgarPermisoFirma({
        id_usuario: parseInt(idUsuarioDestino, 10),
        permiso: tipoPermiso,
        expira_en: fechaExpira ? new Date(fechaExpira).toISOString() : undefined,
      });
      toast.success("Permiso especial otorgado con éxito.");
      setModalNuevo(false);
      setIdUsuarioDestino("");
      setFechaExpira("");
      await cargarPermisos();
    } catch (err) {
      toast.error(err.message || "Error al otorgar permiso");
    } finally {
      setGuardando(false);
    }
  }

  async function ejecutarRevocar() {
    if (!permisoARevocar) return;
    try {
      setRevocando(true);
      await revocarPermisoFirma(permisoARevocar.id);
      toast.success("Permiso revocado exitosamente.");
      setPermisoARevocar(null);
      await cargarPermisos();
    } catch (err) {
      toast.error(err.message || "Error al revocar permiso");
    } finally {
      setRevocando(false);
    }
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <PageHeader
        titulo="Permisos Granulares de Firma Digital"
        subtitulo="Control de excepciones para delegación de firma, consulta transversal y revocaciones (Solo Gerencia)"
        icono={UserCheck}
        mostrarFiltro={false}
      >
        <Button
          type="button"
          variant="brand"
          onClick={() => setModalNuevo(true)}
          className="font-semibold"
        >
          <PlusCircle className="w-3.5 h-3.5 mr-1.5" />
          Conceder Permiso
        </Button>
      </PageHeader>

      <Card className="border border-slate-200 dark:border-slate-800 rounded overflow-hidden bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  ID Usuario
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Permiso Otorgado
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Concedido Por
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Fecha Concesión
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Expira En
                </TableHead>
                <TableHead className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                  Estado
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
                      Cargando matriz de permisos...
                    </div>
                  </TableCell>
                </TableRow>
              ) : permisos.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="p-0">
                    <EstadoVacio
                      titulo="Sin permisos granulares"
                      descripcion="No hay permisos granulares activos actualmente."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                permisos.map((p) => {
                  const vencido = p.expira_en && new Date(p.expira_en) <= new Date();
                  const activo = p.activo && !vencido;

                  return (
                    <TableRow
                      key={p.id}
                      className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <TableCell className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Usuario #{p.id_usuario}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="brand"
                          className="font-mono text-xs font-bold"
                        >
                          {p.permiso}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 dark:text-slate-400">
                        Usuario #{p.id_usuario_otorgante || "1"}
                      </TableCell>
                      <TableCell className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {p.fecha_creacion
                          ? new Date(p.fecha_creacion).toLocaleDateString("es-BO")
                          : "—"}
                      </TableCell>
                      <TableCell className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {p.expira_en
                          ? new Date(p.expira_en).toLocaleDateString("es-BO")
                          : "Permanente"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          estado={activo ? "ACTIVO" : "INACTIVO"}
                          variant={activo ? "success" : "neutral"}
                          label={activo ? "ACTIVO" : "INACTIVO / VENCIDO"}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        {activo && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setPermisoARevocar(p)}
                            className="h-7 text-xs text-[#B91C1C] dark:text-[#F87171] hover:text-red-800 dark:hover:text-rose-300 hover:bg-[#FEF2F2] dark:hover:bg-[#450A0A]/70 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                            Revocar
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Modal Conceder Permiso */}
      <Dialog open={modalNuevo} onOpenChange={setModalNuevo}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleOtorgar}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-[#1C96C5] dark:text-[#38BDF8]" />
                Conceder Permiso Granular de Firma
              </DialogTitle>
              <DialogDescription>
                Habilita capacidades excepcionales para usuarios específicos del ERP.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ID de Usuario
                </label>
                <Input
                  type="number"
                  required
                  placeholder="Ej: 5"
                  value={idUsuarioDestino}
                  onChange={(e) => setIdUsuarioDestino(e.target.value)}
                  className="text-xs font-mono"
                />
              </div>

              <SelectField
                etiqueta="Tipo de Permiso"
                value={tipoPermiso}
                onValueChange={setTipoPermiso}
                opciones={[
                  { value: "DELEGAR", label: "DELEGAR (Firma temporal en ausencia)" },
                  { value: "VER_TODO", label: "VER_TODO (Auditoría transversal sin restricciones)" },
                  { value: "REVOCAR", label: "REVOCAR (Bloqueo cautelar de firmas)" },
                ]}
              />

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Fecha de Expiración (Opcional)
                </label>
                <Input
                  type="date"
                  value={fechaExpira}
                  onChange={(e) => setFechaExpira(e.target.value)}
                  className="text-xs"
                />
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  Si se omite, el permiso permanecerá activo de forma indefinida hasta ser revocado.
                </span>
              </div>
            </div>

            <DialogFooter className="flex gap-2 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalNuevo(false)}
                disabled={guardando}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="brand"
                disabled={guardando || !idUsuarioDestino}
              >
                {guardando ? "Concediendo..." : "Otorgar Permiso"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ConfirmDialog para Revocar Permiso */}
      <ConfirmDialog
        abierto={Boolean(permisoARevocar)}
        onCerrar={() => setPermisoARevocar(null)}
        onConfirmar={ejecutarRevocar}
        titulo="Revocar permiso de firma"
        mensaje={
          permisoARevocar
            ? `¿Estás seguro de revocar el permiso "${permisoARevocar.permiso}" asignado al Usuario #${permisoARevocar.id_usuario}?`
            : "¿Estás seguro de revocar este permiso especial de firma?"
        }
        textoConfirmar="Sí, revocar"
        variante="danger"
        cargando={revocando}
      />
    </div>
  );
}
