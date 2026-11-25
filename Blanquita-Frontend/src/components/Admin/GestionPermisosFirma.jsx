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
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import {
  ShieldAlert,
  UserCheck,
  PlusCircle,
  Trash2,
  Calendar,
  Lock,
  Search
} from "lucide-react";
import {
  obtenerPermisosFirma,
  otorgarPermisoFirma,
  revocarPermisoFirma
} from "@/services/Firma/firmaService";

export default function GestionPermisosFirma({ usuario }) {
  const [permisos, setPermisos] = useState([]);
  const [cargando, setCargando] = useState(true);

  // Modal Otorgar Permiso
  const [modalNuevo, setModalNuevo] = useState(false);
  const [idUsuarioDestino, setIdUsuarioDestino] = useState("");
  const [tipoPermiso, setTipoPermiso] = useState("DELEGAR");
  const [fechaExpira, setFechaExpira] = useState("");
  const [guardando, setGuardando] = useState(false);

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
        expira_en: fechaExpira ? new Date(fechaExpira).toISOString() : undefined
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

  async function handleRevocar(idPermiso) {
    if (!confirm("¿Estás seguro de revocar este permiso especial de firma?")) return;

    try {
      await revocarPermisoFirma(idPermiso);
      toast.success("Permiso revocado exitosamente.");
      await cargarPermisos();
    } catch (err) {
      toast.error(err.message || "Error al revocar permiso");
    }
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <UserCheck className="w-6 h-6 text-indigo-600" />
            Permisos Granulares de Firma Digital
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Control de excepciones para delegación de firma, consulta transversal y revocaciones (Solo Gerencia)
          </p>
        </div>

        <Button
          onClick={() => setModalNuevo(true)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white self-start sm:self-auto"
        >
          <PlusCircle className="w-4 h-4 mr-1.5" />
          Conceder Permiso
        </Button>
      </div>

      <Card className="border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50 dark:bg-slate-900/50">
              <TableHead className="font-semibold text-xs">ID Usuario</TableHead>
              <TableHead className="font-semibold text-xs">Permiso Otorgado</TableHead>
              <TableHead className="font-semibold text-xs">Concedido Por</TableHead>
              <TableHead className="font-semibold text-xs">Fecha Concesión</TableHead>
              <TableHead className="font-semibold text-xs">Expira En</TableHead>
              <TableHead className="font-semibold text-xs">Estado</TableHead>
              <TableHead className="text-right font-semibold text-xs">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cargando ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-10 text-slate-500 dark:text-slate-400">
                  <div className="flex justify-center items-center gap-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary" />
                    Cargando matriz de permisos...
                  </div>
                </TableCell>
              </TableRow>
            ) : permisos.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-10 text-slate-400 dark:text-slate-500">
                  No hay permisos granulares activos actualmente.
                </TableCell>
              </TableRow>
            ) : (
              permisos.map((p) => {
                const vencido = p.expira_en && new Date(p.expira_en) <= new Date();
                const activo = p.activo && !vencido;

                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs font-semibold">
                      Usuario #{p.id_usuario}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-400">
                        {p.permiso}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600 dark:text-slate-400">
                      Usuario #{p.id_usuario_otorgante || "1"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500 dark:text-slate-400">
                      {p.fecha_creacion ? new Date(p.fecha_creacion).toLocaleDateString("es-BO") : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500 dark:text-slate-400">
                      {p.expira_en ? new Date(p.expira_en).toLocaleDateString("es-BO") : "Permanente"}
                    </TableCell>
                    <TableCell>
                      {activo ? (
                        <Badge className="bg-emerald-600 text-white hover:bg-emerald-700">ACTIVO</Badge>
                      ) : (
                        <Badge variant="secondary">INACTIVO / VENCIDO</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {activo && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRevocar(p.id)}
                          className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950"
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
      </Card>

      {/* Modal Conceder Permiso */}
      <Dialog open={modalNuevo} onOpenChange={setModalNuevo}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleOtorgar}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Lock className="w-5 h-5 text-indigo-600" />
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
                  className="text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tipo de Permiso
                </label>
                <select
                  value={tipoPermiso}
                  onChange={(e) => setTipoPermiso(e.target.value)}
                  className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                >
                  <option value="DELEGAR">DELEGAR (Firma temporal en ausencia)</option>
                  <option value="VER_TODO">VER_TODO (Auditoría transversal sin restricciones)</option>
                  <option value="REVOCAR">REVOCAR (Bloqueo cautelar de firmas)</option>
                </select>
              </div>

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
                <span className="text-[10px] text-slate-400 dark:text-slate-500">Si se omite, el permiso permanecerá activo de forma indefinida hasta ser revocado.</span>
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
                disabled={guardando || !idUsuarioDestino}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {guardando ? "Concediendo..." : "Otorgar Permiso"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
