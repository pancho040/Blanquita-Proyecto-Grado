import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import SelectField from "@/components/common/SelectField";
import {
  ROLES_CONFIG,
  MODULOS_SISTEMA,
  obtenerPermisosEfectivosUsuario,
  guardarPermisosUsuarioEnCliente,
} from "@/constants/RolesPermisos";
import {
  Sliders,
  Save,
  RotateCcw,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";

export default function ModalPermisosUsuario({
  abierto,
  onCerrar,
  usuario,
  onGuardar,
}) {
  const [rolSeleccionado, setRolSeleccionado] = useState(3);
  const [sucursalSeleccionada, setSucursalSeleccionada] = useState(null);
  const [sucursalesPermitidasSel, setSucursalesPermitidasSel] = useState([]);
  const [puedeVerTodasSel, setPuedeVerTodasSel] = useState(false);
  const [personalizado, setPersonalizado] = useState(false);
  const [permisos, setPermisos] = useState({});
  const [modulosExpandidos, setModulosExpandidos] = useState({});
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (usuario) {
      setRolSeleccionado(usuario.idRol || 3);
      const sucsInit = Array.isArray(usuario.sucursalesPermitidas) && usuario.sucursalesPermitidas.length > 0
        ? usuario.sucursalesPermitidas.map(Number)
        : (usuario.idSucursal ? [Number(usuario.idSucursal)] : [1, 2]);
      const verTodasInit = Boolean(usuario.puedeVerTodas) || (usuario.idSucursal == null && !Array.isArray(usuario.sucursalesPermitidas));
      setPuedeVerTodasSel(verTodasInit);
      setSucursalesPermitidasSel(sucsInit);
      setSucursalSeleccionada(verTodasInit ? null : sucsInit[0]);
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
          crear: nuevoTotal,
          editar: nuevoTotal,
          eliminar: nuevoTotal,
          aprobar: nuevoTotal,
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
          crear: algunaActiva,
          editar: algunaActiva,
          eliminar: algunaActiva,
          aprobar: algunaActiva,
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
      const sucsFinales = puedeVerTodasSel ? [1, 2] : (sucursalesPermitidasSel.length > 0 ? sucursalesPermitidasSel : [1]);
      const datosActualizados = {
        ...usuario,
        idRol: rolSeleccionado,
        idSucursal: puedeVerTodasSel ? null : sucsFinales[0],
        puedeVerTodas: puedeVerTodasSel,
        sucursalesPermitidas: sucsFinales,
        personalizado,
        permisosPersonalizados: personalizado ? permisos : null,
      };

      // Si existe el usuario en la base de datos, sincronizar sucursal territorial y permisos en BD
      if (usuario.id) {
        const params = new URLSearchParams();
        if (!puedeVerTodasSel) {
          params.append("id_sucursal", String(sucsFinales[0]));
          sucsFinales.forEach((s) => params.append("sucursales_ids", String(s)));
          params.append("puede_ver_todas", "false");
        } else {
          params.append("puede_ver_todas", "true");
        }
        const [resSucursal, resPermisos] = await Promise.all([
          fetch(`/api/Usuario/${usuario.id}/sucursal?${params.toString()}`, { method: "PUT" }),
          fetch(`/api/Usuario/${usuario.id}/permisos`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              personalizado,
              permisos: personalizado ? permisos : {},
            }),
          }),
        ]);

        if (!resSucursal.ok || !resPermisos.ok) {
          const resFallida = !resSucursal.ok ? resSucursal : resPermisos;
          const errData = await resFallida.json().catch(() => null);
          const msg =
            (typeof errData?.detail === "string" && errData.detail) ||
            errData?.message ||
            "No se pudieron guardar los permisos o sucursales en el servidor";
          toast.error(msg);
          return;
        }
      }

      // Sincronizar en localStorage y Cookie para SSR y vistas
      guardarPermisosUsuarioEnCliente(usuario.id, permisos, personalizado);

      await onGuardar(datosActualizados);
      toast.success("Rol y permisos granulares actualizados exitosamente", {
        description: `Usuario: ${usuario.nombre} (${personalizado ? "Personalizado" : "Estándar"})`,
      });
      onCerrar();
    } catch (err) {
      toast.error(err?.message || "Error al guardar permisos del usuario");
    } finally {
      setGuardando(false);
    }
  };

  if (!abierto || !usuario) return null;

  const rolActualCfg = ROLES_CONFIG.find((r) => r.id === rolSeleccionado);

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent size="lg">
        <DialogHeader className="border-b border-[var(--border-default)] pb-3">
          <DialogTitle>
            Permisos — {usuario?.nombre || "Usuario"}
          </DialogTitle>
          <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)]">
            @{usuario.usuario} · {personalizado ? "Permisos personalizados" : "Heredado de rol"}
          </p>
        </DialogHeader>

        <div className="space-y-4">
          {/* SELECCIÓN DE ROL Y SUCURSAL */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-3.5 border-b border-[var(--border-subtle)]">
            <div>
              <SelectField
                etiqueta="Rol Base del Usuario"
                value={rolSeleccionado}
                onValueChange={(val) => handleCambiarRol(Number(val))}
                selectClassName="h-[var(--control-height)]"
                opciones={ROLES_CONFIG.map((r) => ({ value: r.id, label: r.nombre }))}
              />
              {rolActualCfg?.descripcion && (
                <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-1">
                  {rolActualCfg.descripcion}
                </p>
              )}
            </div>

            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Sucursales Asignadas
              </label>
              <div className="rounded-[var(--radius-control)] border border-[var(--border-input)] bg-[var(--surface-card)] px-2.5 py-2 space-y-1.5 text-[length:var(--fs-label)] text-[var(--text-primary)]">
                <label className="flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={puedeVerTodasSel}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPuedeVerTodasSel(checked);
                      if (checked) {
                        setSucursalesPermitidasSel([1, 2]);
                        setSucursalSeleccionada(null);
                      } else {
                        setSucursalesPermitidasSel([1]);
                        setSucursalSeleccionada(1);
                      }
                    }}
                    className="rounded border-[var(--border-input)] text-[var(--brand)] focus:ring-[var(--brand)]"
                  />
                  Todas las Sedes (Multisede)
                </label>
                {!puedeVerTodasSel && (
                  <div className="flex items-center gap-4 pt-1 border-t border-[var(--border-subtle)]">
                    {[
                      { id: 1, nombre: "Sucre (Central)" },
                      { id: 2, nombre: "Potosí (Sucursal)" },
                    ].map((suc) => {
                      const marcada = sucursalesPermitidasSel.includes(suc.id);
                      return (
                        <label key={suc.id} className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={marcada}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? Array.from(new Set([...sucursalesPermitidasSel, suc.id]))
                                : sucursalesPermitidasSel.filter((id) => id !== suc.id);
                              const seguras = next.length > 0 ? next : [suc.id];
                              setSucursalesPermitidasSel(seguras);
                              setSucursalSeleccionada(seguras[0]);
                            }}
                            className="rounded border-[var(--border-input)] text-[var(--brand)] focus:ring-[var(--brand)]"
                          />
                          <span>{suc.nombre}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-1">
                {puedeVerTodasSel
                  ? "Acceso territorial global."
                  : `Operará en: ${sucursalesPermitidasSel.map((id) => (id === 2 ? "Potosí" : "Sucre")).join(", ")}.`}
              </p>
            </div>

            {/* MODO PERSONALIZADO */}
            <div className="md:col-span-2 pt-2.5 border-t border-[var(--border-default)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="chkPersonalizado"
                    checked={personalizado}
                    onChange={handleTogglePersonalizado}
                    className="h-4 w-4 rounded border-[var(--border-input)] text-[var(--brand)] focus:ring-[var(--brand)] cursor-pointer"
                  />
                  <label
                    htmlFor="chkPersonalizado"
                    className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] cursor-pointer select-none"
                  >
                    Personalizar permisos por función individual
                  </label>
                </div>
                {personalizado && (
                  <button
                    type="button"
                    onClick={handleRestablecerDefecto}
                    className="text-[length:var(--fs-helper)] text-[var(--brand-text)] hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    <span>Restablecer por defecto</span>
                  </button>
                )}
              </div>
              <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-1 pl-6">
                Permite autorizar al usuario a funciones específicas de otros módulos (por ejemplo: habilitar 2 funciones de Contabilidad y todas las de Logística).
              </p>
            </div>
          </div>

          {/* LISTA DE MÓDULOS Y SUBMÓDULOS / PARTES */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h4 className="text-[length:var(--fs-label)] font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                <Sliders size={13} className="text-[var(--brand)]" />
                <span>Módulos y Funciones del Sistema</span>
              </h4>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] font-medium">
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
                    className="border border-[var(--border-default)] rounded-[var(--radius-card)] overflow-hidden bg-[var(--surface-card)]"
                  >
                    {/* Encabezado del Módulo */}
                    <div
                      onClick={() => alternarExpansionModulo(mod.id)}
                      className="p-3.5 bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors flex items-center justify-between gap-3 border-b border-[var(--border-subtle)]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          {estaExpandido ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[length:var(--fs-section-title)] font-bold text-[var(--text-primary)]">{mod.nombre}</span>
                            <span className="text-[length:var(--fs-helper)] font-medium text-[var(--text-secondary)]">
                              ({partesHabilitadas} de {partesTotal} funciones activas)
                            </span>
                          </div>
                          <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5">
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
                            className="h-4 w-4 rounded border-[var(--border-input)] text-[var(--brand)] focus:ring-[var(--brand)] disabled:opacity-50 cursor-pointer"
                          />
                          <span className={`text-[length:var(--fs-label)] font-semibold ${accesoTotal ? "text-[var(--status-success-text)]" : "text-[var(--text-secondary)]"}`}>
                            Todo el Módulo
                          </span>
                        </label>
                      </div>
                    </div>

                    {/* Contenido Expandible: Submódulos */}
                    {estaExpandido && (
                      <div className="p-4 space-y-3.5 bg-[var(--surface-card)]">
                        {/* LISTA INDIVIDUAL DE FUNCIONES */}
                        <div>
                          <div className="text-[length:var(--fs-helper)] font-bold uppercase tracking-wider text-[var(--text-secondary)] mb-2.5">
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
                                  className={`flex items-start gap-3 p-3 rounded-[var(--radius-card)] border text-[length:var(--fs-label)] transition-colors select-none ${
                                    habilitada
                                      ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--text-primary)]"
                                      : "border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                                  } ${personalizado ? "cursor-pointer" : "cursor-default"}`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!personalizado}
                                    checked={habilitada}
                                    onChange={() => handleToggleParte(mod.id, parte.id)}
                                    className="mt-0.5 h-4 w-4 rounded border-[var(--border-input)] text-[var(--brand)] focus:ring-[var(--brand)] disabled:opacity-50 cursor-pointer"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-semibold text-[var(--text-primary)] text-[length:var(--fs-label)]">
                                      {parte.nombre}
                                    </div>
                                    <p className="text-[length:var(--fs-helper)] text-[var(--text-muted)] mt-0.5 leading-relaxed">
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

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onCerrar}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={guardando}
            size="sm"
            onClick={handleGuardar}
            className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] gap-1.5 font-semibold cursor-pointer border border-transparent shadow-none"
          >
            <Save size={14} />
            <span>{guardando ? "Guardando..." : "Guardar Permisos"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
