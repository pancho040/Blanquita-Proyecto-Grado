import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ROLES_CONFIG,
  MODULOS_SISTEMA,
  ACCIONES_PERMISO,
  obtenerPermisosEfectivosUsuario,
  guardarPermisosUsuarioEnCliente,
} from "@/constants/RolesPermisos";
import {
  ShieldCheck,
  User,
  Sliders,
  CheckCircle2,
  AlertCircle,
  Save,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  Layers,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

export default function ModalPermisosUsuario({
  abierto,
  onCerrar,
  usuario,
  onGuardar,
}) {
  if (!abierto || !usuario) return null;

  const [rolSeleccionado, setRolSeleccionado] = useState(3);
  const [sucursalSeleccionada, setSucursalSeleccionada] = useState(null);
  const [personalizado, setPersonalizado] = useState(false);
  const [permisos, setPermisos] = useState({});
  const [modulosExpandidos, setModulosExpandidos] = useState({});
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (usuario) {
      setRolSeleccionado(usuario.idRol || 3);
      setSucursalSeleccionada(usuario.idSucursal !== undefined ? usuario.idSucursal : null);
      setPersonalizado(Boolean(usuario.personalizado));

      // Cargar permisos efectivos iniciales
      const efectivos = obtenerPermisosEfectivosUsuario(usuario);
      setPermisos(JSON.parse(JSON.stringify(efectivos)));

      // Expandir por defecto el módulo del rol
      const modPorRol = {
        4: "contabilidad",
        5: "logistica",
        2: "produccion",
        1: "produccion",
        3: "administracion",
      };
      const inicialExpandido = modPorRol[usuario.idRol] || "logistica";
      setModulosExpandidos({ [inicialExpandido]: true });
    }
  }, [usuario, abierto]);

  // Al cambiar de rol base en el select
  const handleCambiarRol = (nuevoRolId) => {
    setRolSeleccionado(nuevoRolId);
    if (!personalizado) {
      const simulado = { ...usuario, idRol: nuevoRolId, personalizado: false };
      const nuevos = obtenerPermisosEfectivosUsuario(simulado);
      setPermisos(nuevos);
    }
  };

  const handleTogglePersonalizado = (e) => {
    const val = e.target.checked;
    setPersonalizado(val);
    if (!val) {
      // Revertir a permisos estándar del rol
      const simulado = { ...usuario, idRol: rolSeleccionado, personalizado: false };
      const reset = obtenerPermisosEfectivosUsuario(simulado);
      setPermisos(reset);
    }
  };

  const alternarExpansionModulo = (moduloId) => {
    setModulosExpandidos((prev) => ({
      ...prev,
      [moduloId]: !prev[moduloId],
    }));
  };

  // Toggle acceso total al módulo
  const handleToggleModuloTotal = (moduloId, e) => {
    e.stopPropagation();
    if (!personalizado) return;

    setPermisos((prev) => {
      const actual = prev[moduloId] || { partes: {} };
      const nuevoTotal = !actual.accesoTotal;
      const modDef = MODULOS_SISTEMA.find((m) => m.id === moduloId);

      const nuevasPartes = { ...(actual.partes || {}) };
      if (modDef?.partes) {
        modDef.partes.forEach((p) => {
          nuevasPartes[p.id] = nuevoTotal;
        });
      }

      return {
        ...prev,
        [moduloId]: {
          ...actual,
          accesoTotal: nuevoTotal,
          ver: nuevoTotal,
          partes: nuevasPartes,
        },
      };
    });
  };

  // Toggle parte/submódulo individual
  const handleToggleParte = (moduloId, parteId) => {
    if (!personalizado) return;

    setPermisos((prev) => {
      const actualMod = prev[moduloId] || { partes: {} };
      const actualPartes = actualMod.partes || {};
      const nuevoValor = !actualPartes[parteId];

      const modDef = MODULOS_SISTEMA.find((m) => m.id === moduloId);
      const partesActualizadas = {
        ...actualPartes,
        [parteId]: nuevoValor,
      };

      // Si todas las partes quedaron activas, marcar accesoTotal = true
      const totalPartes = modDef?.partes?.length || 0;
      const activas = Object.values(partesActualizadas).filter(Boolean).length;
      const todasActivas = totalPartes > 0 && activas === totalPartes;
      const algunaActiva = activas > 0;

      return {
        ...prev,
        [moduloId]: {
          ...actualMod,
          accesoTotal: todasActivas,
          ver: algunaActiva,
          partes: partesActualizadas,
        },
      };
    });
  };

  // Toggle acción CRUD
  const handleToggleAccion = (moduloId, accionId) => {
    if (!personalizado) return;
    setPermisos((prev) => {
      const actual = prev[moduloId] || {};
      return {
        ...prev,
        [moduloId]: {
          ...actual,
          [accionId]: !actual[accionId],
        },
      };
    });
  };

  const handleRestablecerDefecto = () => {
    const simulado = { ...usuario, idRol: rolSeleccionado, personalizado: false };
    const reset = obtenerPermisosEfectivosUsuario(simulado);
    setPermisos(reset);
    setPersonalizado(false);
    toast.info("Se han restaurado los permisos por defecto del rol.");
  };

  const handleGuardar = async () => {
    setGuardando(true);
    try {
      const datosActualizados = {
        ...usuario,
        idRol: rolSeleccionado,
        idSucursal: sucursalSeleccionada,
        personalizado,
        permisosPersonalizados: personalizado ? permisos : null,
      };

      // Sincronizar en localStorage y Cookie para SSR y vistas
      guardarPermisosUsuarioEnCliente(usuario.id, permisos, personalizado);

      // Si existe el usuario en la base de datos, sincronizar sucursal territorial
      if (usuario.id) {
        try {
          const esTodas = sucursalSeleccionada === null || sucursalSeleccionada === "todas";
          const params = new URLSearchParams();
          if (!esTodas && sucursalSeleccionada) {
            params.append("id_sucursal", String(sucursalSeleccionada));
            params.append("puede_ver_todas", "false");
          } else {
            params.append("puede_ver_todas", "true");
          }
          await fetch(`/api/Usuario/${usuario.id}/sucursal?${params.toString()}`, { method: "PUT" });
        } catch {
          /* Fallback local */
        }
      }

      await onGuardar(datosActualizados);
      toast.success("Rol y permisos granulares actualizados exitosamente", {
        description: `Usuario: ${usuario.nombre} (${personalizado ? "Personalizado" : "Estándar"})`,
      });
      onCerrar();
    } catch {
      toast.error("Error al guardar permisos del usuario");
    } finally {
      setGuardando(false);
    }
  };

  const rolActualCfg = ROLES_CONFIG.find((r) => r.id === rolSeleccionado);

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent className="w-full sm:max-w-4xl lg:max-w-5xl max-h-[92vh] overflow-y-auto p-6 rounded-xl border border-slate-200 shadow-xl">
        <DialogHeader className="border-b border-slate-100 pb-3">
          <div className="flex items-center justify-between pr-10">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg border border-sky-200 bg-sky-50 text-[#1C96C5] flex items-center justify-center font-bold">
                <ShieldCheck size={20} />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-slate-900">
                  Configuración Granular de Roles y Accesos
                </DialogTitle>
                <p className="text-xs text-slate-500">
                  <strong className="text-slate-800 font-semibold">{usuario.nombre}</strong> (@{usuario.usuario})
                </p>
              </div>
            </div>
            <div className="flex items-center pr-2">
              {personalizado ? (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 shadow-2xs">
                  Permisos Dinámicos
                </span>
              ) : (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold border border-emerald-300 bg-emerald-50 text-emerald-800 shadow-2xs">
                  Heredado de Rol
                </span>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-3">
          {/* SELECCIÓN DE ROL Y SUCURSAL */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Rol Base del Usuario
              </label>
              <select
                value={rolSeleccionado}
                onChange={(e) => handleCambiarRol(Number(e.target.value))}
                className="w-full h-8 rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:ring-1 focus:ring-[#1C96C5] focus:border-[#1C96C5]"
              >
                {ROLES_CONFIG.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {rolActualCfg?.descripcion}
              </p>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Sucursal Asignada
              </label>
              <select
                value={sucursalSeleccionada === null || sucursalSeleccionada === "todas" ? "todas" : String(sucursalSeleccionada)}
                onChange={(e) => setSucursalSeleccionada(e.target.value === "todas" ? null : Number(e.target.value))}
                className="w-full h-8 rounded border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none focus:ring-1 focus:ring-[#1C96C5] focus:border-[#1C96C5]"
              >
                <option value="todas">Todas las Sedes (Multisede)</option>
                <option value="1">Sucre (Central)</option>
                <option value="2">Potosí (Sucursal)</option>
              </select>
              <p className="text-[11px] text-slate-500 mt-1">
                {sucursalSeleccionada === null || sucursalSeleccionada === "todas"
                  ? "Acceso territorial global."
                  : `Operará exclusivamente en ${sucursalSeleccionada === 2 ? "Potosí" : "Sucre"}.`}
              </p>
            </div>

            {/* MODO PERSONALIZADO */}
            <div className="md:col-span-2 pt-2.5 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="chkPersonalizado"
                    checked={personalizado}
                    onChange={handleTogglePersonalizado}
                    className="h-4 w-4 rounded border-slate-300 text-[#1C96C5] focus:ring-[#1C96C5] cursor-pointer"
                  />
                  <label
                    htmlFor="chkPersonalizado"
                    className="text-xs font-semibold text-slate-800 cursor-pointer select-none"
                  >
                    Personalizar permisos por función individual
                  </label>
                </div>
                {personalizado && (
                  <button
                    type="button"
                    onClick={handleRestablecerDefecto}
                    className="text-[11px] text-[#1C96C5] hover:text-[#157A9E] flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Restablecer por defecto</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-1 pl-6">
                Permite autorizar al usuario a funciones específicas de otros módulos (por ejemplo: habilitar 2 funciones de Contabilidad y todas las de Logística).
              </p>
            </div>
          </div>

          {/* LISTA DE MÓDULOS Y SUBMÓDULOS / PARTES */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Sliders size={13} className="text-[#1C96C5]" />
                <span>Módulos y Funciones del Sistema</span>
              </h4>
              <span className="text-[11px] text-slate-500 font-medium">
                {personalizado ? "Modo Dinámico Activado" : "Solo Lectura (Heredado de Rol)"}
              </span>
            </div>

            <div className="space-y-2.5">
              {MODULOS_SISTEMA.map((mod) => {
                const confMod = permisos[mod.id] || { partes: {} };
                const estaExpandido = Boolean(modulosExpandidos[mod.id]);
                const accesoTotal = Boolean(confMod.accesoTotal);
                const partesTotal = mod.partes?.length || 0;
                const partesHabilitadas = mod.partes
                  ? mod.partes.filter((p) => confMod.partes?.[p.id] !== false && (confMod.partes?.[p.id] === true || accesoTotal)).length
                  : 0;

                return (
                  <div
                    key={mod.id}
                    className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs"
                  >
                    {/* Encabezado del Módulo */}
                    <div
                      onClick={() => alternarExpansionModulo(mod.id)}
                      className="p-3.5 bg-slate-50/70 hover:bg-slate-100/60 cursor-pointer transition-colors flex items-center justify-between gap-3 border-b border-slate-100"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          className="text-slate-400 hover:text-slate-700"
                        >
                          {estaExpandido ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{mod.nombre}</span>
                            <span className="text-xs font-medium text-slate-500">
                              ({partesHabilitadas} de {partesTotal} funciones activas)
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {mod.descripcion}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {/* Switch Acceso Total al Módulo */}
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={!personalizado}
                            checked={accesoTotal}
                            onChange={(e) => handleToggleModuloTotal(mod.id, e)}
                            className="h-4 w-4 rounded border-slate-300 text-[#1C96C5] focus:ring-[#1C96C5] disabled:opacity-50 cursor-pointer"
                          />
                          <span className={`text-xs font-semibold ${accesoTotal ? "text-emerald-700" : "text-slate-600"}`}>
                            Todo el Módulo
                          </span>
                        </label>
                      </div>
                    </div>

                    {/* Contenido Expandible: Submódulos y Acciones */}
                    {estaExpandido && (
                      <div className="p-4 space-y-3.5 bg-white">
                        {/* ACCIONES CRUD DEL MÓDULO */}
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-150">
                          <span className="text-xs font-semibold text-slate-700">
                            Acciones autorizadas en este módulo:
                          </span>
                          <div className="flex items-center gap-1.5">
                            {ACCIONES_PERMISO.map((act) => {
                              const activo = Boolean(confMod[act.id]);
                              return (
                                <button
                                  key={act.id}
                                  type="button"
                                  disabled={!personalizado}
                                  onClick={() => handleToggleAccion(mod.id, act.id)}
                                  className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                                    activo
                                      ? "bg-[#1C96C5] text-white border-[#1C96C5]"
                                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                  } ${!personalizado ? "opacity-75 cursor-default" : "cursor-pointer"}`}
                                >
                                  {act.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* LISTA INDIVIDUAL DE FUNCIONES */}
                        <div>
                          <div className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2.5">
                            Funciones y Vistas Disponibles
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {mod.partes?.map((parte) => {
                              const habilitada = confMod.partes?.[parte.id] !== undefined
                                ? Boolean(confMod.partes[parte.id])
                                : accesoTotal;

                              return (
                                <label
                                  key={parte.id}
                                  className={`flex items-start gap-3 p-3 rounded-lg border text-xs transition-colors select-none ${
                                    habilitada
                                      ? "border-[#BAE6FD] bg-[#F0F9FF]/70 text-slate-900"
                                      : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                  } ${personalizado ? "cursor-pointer" : "cursor-default"}`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!personalizado}
                                    checked={habilitada}
                                    onChange={() => handleToggleParte(mod.id, parte.id)}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1C96C5] focus:ring-[#1C96C5] disabled:opacity-50 cursor-pointer"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-slate-800 text-xs">
                                      {parte.nombre}
                                    </div>
                                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                      {parte.descripcion}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-3 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onCerrar} className="h-8 text-xs rounded">
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={guardando}
            size="sm"
            onClick={handleGuardar}
            className="bg-[#1C96C5] hover:bg-[#157A9E] text-white gap-1.5 h-8 text-xs font-semibold rounded cursor-pointer border border-transparent shadow-none"
          >
            <Save size={14} />
            <span>{guardando ? "Guardando..." : "Guardar Permisos"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
