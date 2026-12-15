import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/common";
import { SkeletonModal } from "@/components/common/LoadingStates";
import { toast } from "sonner";
import { 
  ObtenerRepartidores, 
  CrearRepartidor, 
  CambiarEstadoRepartidor 
} from "@/services/Logistica/RutaService";
import { useBranch } from "@/stores/branchStore";
import { 
  Users, 
  UserPlus, 
  Phone, 
  ShieldCheck, 
  Loader2, 
  CheckCircle, 
  XCircle, 
  Truck,
  IdCard
} from "lucide-react";

const CHOFER_INICIAL = {
  Ci: "",
  PrimerNombre: "",
  SegundoNombre: "",
  ApellidoPaterno: "",
  ApellidoMaterno: "",
  Celular: "",
  Clave: ""
};

export default function GestionChoferesModal({ abierto, onCerrar, onActualizado, sucursal = null }) {
  const { sucursalActiva } = useBranch();
  const sucursalEfectiva = sucursal ?? sucursalActiva;
  const sidFiltro =
    sucursalEfectiva && sucursalEfectiva !== "todas"
      ? Number(sucursalEfectiva) || null
      : null;

  const [repartidores, setRepartidores] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mostrandoFormulario, setMostrandoFormulario] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [nuevoChofer, setNuevoChofer] = useState(CHOFER_INICIAL);

  const cargarChoferes = async () => {
    try {
      setLoading(true);
      const data = await ObtenerRepartidores(sidFiltro);
      setRepartidores(data);
    } catch (err) {
      toast.error(err.message || "Error al cargar conductores");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setNuevoChofer(CHOFER_INICIAL);
    setMostrandoFormulario(false);
    if (abierto) {
      cargarChoferes();
    }
  }, [abierto, sidFiltro]);

  if (!abierto) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setNuevoChofer(prev => ({ ...prev, [name]: value }));
  };

  const handleCrear = async (e) => {
    e.preventDefault();
    if (!nuevoChofer.Ci.trim() || !nuevoChofer.PrimerNombre.trim() || !nuevoChofer.ApellidoPaterno.trim()) {
      toast.error("CI, Primer Nombre y Apellido Paterno son obligatorios");
      return;
    }

    try {
      setGuardando(true);
      await CrearRepartidor(nuevoChofer);
      toast.success(`Chofer ${nuevoChofer.PrimerNombre} ${nuevoChofer.ApellidoPaterno} registrado con éxito`);
      setNuevoChofer(CHOFER_INICIAL);
      setMostrandoFormulario(false);
      await cargarChoferes();
      if (onActualizado) onActualizado();
    } catch (err) {
      toast.error(err.message || "Error al registrar chofer");
    } finally {
      setGuardando(false);
    }
  };

  const handleToggleEstado = async (chofer) => {
    const nuevoEstado = chofer.IdEstadoUsuario === 1 ? 2 : 1;
    try {
      await CambiarEstadoRepartidor(chofer.IdUsuario, nuevoEstado);
      toast.success(`Estado de ${chofer.NombreCompleto} actualizado`);
      cargarChoferes();
      if (onActualizado) onActualizado();
    } catch (err) {
      toast.error(err.message || "Error al cambiar estado");
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl max-h-[92vh] overflow-y-auto p-6 sm:p-8">
        <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <DialogTitle className="text-xl font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <Users className="h-6 w-6 text-[#1C96C5]" />
              <span>Conductores</span>
            </DialogTitle>
          </div>

          <Button
            type="button"
            onClick={() => {
              if (mostrandoFormulario) setNuevoChofer(CHOFER_INICIAL);
              setMostrandoFormulario(!mostrandoFormulario);
            }}
            className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 h-9 text-xs font-semibold px-3"
          >
            <UserPlus className="h-4 w-4" />
            <span>{mostrandoFormulario ? "Ver Lista" : "Nuevo Conductor"}</span>
          </Button>
        </DialogHeader>

        {/* FORMULARIO PARA REGISTRAR NUEVO CHOFER */}
        {mostrandoFormulario ? (
          <form onSubmit={handleCrear} className="space-y-4 pt-2 animate-in fade-in-50 duration-150">
            <div className="p-4 rounded bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
                <IdCard className="h-4 w-4 text-[#1C96C5]" />
                <span>Datos del Conductor</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Carnet de Identidad (CI) *</Label>
                  <Input
                    name="Ci"
                    value={nuevoChofer.Ci}
                    onChange={handleChange}
                    placeholder="Ej. 7891004"
                    required
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Primer Nombre *</Label>
                  <Input
                    name="PrimerNombre"
                    value={nuevoChofer.PrimerNombre}
                    onChange={handleChange}
                    placeholder="Ej. Roberto"
                    required
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Segundo Nombre</Label>
                  <Input
                    name="SegundoNombre"
                    value={nuevoChofer.SegundoNombre}
                    onChange={handleChange}
                    placeholder="Ej. Carlos"
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Apellido Paterno *</Label>
                  <Input
                    name="ApellidoPaterno"
                    value={nuevoChofer.ApellidoPaterno}
                    onChange={handleChange}
                    placeholder="Ej. Mendoza"
                    required
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Apellido Materno</Label>
                  <Input
                    name="ApellidoMaterno"
                    value={nuevoChofer.ApellidoMaterno}
                    onChange={handleChange}
                    placeholder="Ej. Flores"
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Celular WhatsApp</Label>
                  <Input
                    name="Celular"
                    value={nuevoChofer.Celular}
                    onChange={handleChange}
                    placeholder="Ej. 71239845"
                    className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm"
                  />
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Contraseña de Acceso al Sistema</Label>
                <Input
                  name="Clave"
                  type="password"
                  value={nuevoChofer.Clave}
                  onChange={handleChange}
                  placeholder="Mínimo 8 caracteres"
                  className="mt-1 bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-sm max-w-xs"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Clave inicial con la que el chofer ingresará a su módulo de entregas.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm" 
                  onClick={() => {
                    setNuevoChofer(CHOFER_INICIAL);
                    setMostrandoFormulario(false);
                  }}
                >
                  Cancelar
                </Button>
                <Button 
                  type="submit" 
                  size="sm" 
                  className="bg-[#1C96C5] hover:bg-[#157A9E] text-white px-6 font-semibold"
                  disabled={guardando}
                >
                  {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirmar y Guardar Chofer
                </Button>
              </div>
            </div>
          </form>
        ) : (
          /* LISTA DE CHOFERES */
          <div className="space-y-4 pt-2">
            {loading ? (
              <SkeletonModal rows={4} showSummary={false} />
            ) : repartidores.length === 0 ? (
              <div className="text-center py-16 border border-dashed border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-800/60">
                <Users className="h-10 w-10 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No hay choferes registrados</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 mb-4">
                  Registra el primer conductor de la empresa con el botón superior.
                </p>
                <Button 
                  type="button"
                  size="sm" 
                  onClick={() => setMostrandoFormulario(true)} 
                  className="bg-[#1C96C5] hover:bg-[#157A9E] text-white"
                >
                  Registrar Primer Chofer
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Nombre del Conductor</th>
                      <th className="px-3 py-2">CI</th>
                      <th className="px-3 py-2">Contacto Móvil</th>
                      <th className="px-3 py-2 text-center">Despachos Asignados</th>
                      <th className="px-3 py-2 text-center">Estado</th>
                      <th className="px-3 py-2 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {repartidores.map((c) => (
                      <tr key={c.IdUsuario} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors duration-150">
                        <td className="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {c.NombreCompleto}
                        </td>
                        <td className="px-3 py-2 text-xs font-mono text-slate-700 dark:text-slate-300">
                          {c.Ci}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
                          {c.Celular ? (
                            <a
                              href={`https://wa.me/591${c.Celular.replace(/[^0-9]/g, "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                            >
                              <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              <span>{c.Celular}</span>
                            </a>
                          ) : (
                            <span className="text-xs text-slate-600 dark:text-slate-400 italic">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-center text-xs">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-[11px]">
                            {c.TotalAsignaciones || 0}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-center">
                          <StatusBadge
                            estado={c.IdEstadoUsuario === 1 ? "ACTIVO" : "INACTIVO"}
                            label={c.IdEstadoUsuario === 1 ? "Activo" : "Inactivo"}
                          />
                        </td>
                        <td className="px-3 py-2 text-xs text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleToggleEstado(c)}
                            className="h-8 px-2.5 text-xs text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600"
                          >
                            {c.IdEstadoUsuario === 1 ? "Desactivar" : "Activar"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="pt-3 border-t border-slate-100 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onCerrar}>
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}