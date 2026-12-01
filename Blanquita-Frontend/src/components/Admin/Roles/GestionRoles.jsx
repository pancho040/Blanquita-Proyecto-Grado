import React, { useState, useMemo, useEffect } from "react";
import {
  ShieldCheck,
  Users,
  Search,
  Filter,
  Sliders,
  CheckCircle2,
  XCircle,
  Plus,
  RefreshCw,
  Building,
  Lock,
  FileSpreadsheet,
  Settings,
  MapPin,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ROLES_CONFIG,
  MODULOS_SISTEMA,
  ACCIONES_PERMISO,
  USUARIOS_INICIALES,
  obtenerUsuarioConPermisosGuardados,
} from "@/constants/RolesPermisos";
import ModalPermisosUsuario from "./ModalPermisosUsuario";
import PageHeader from "@/components/common/PageHeader";
import TabPills from "@/components/common/TabPills";
import BarraFiltros, { FilterSelect } from "@/components/common/BarraFiltros";
import StatusBadge from "@/components/common/StatusBadge";
import SelectField from "@/components/common/SelectField";
import PaginacionTabla from "@/components/common/PaginacionTabla";
import { usePaginacion } from "@/hooks/usePaginacion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { toast } from "sonner";

const CLAVE_STORAGE_USERS = "blanquita_roles_usuarios";
const CLAVE_STORAGE_ROLES = "blanquita_roles_config";

export default function GestionRoles({ usuario: usuarioActual }) {
  const [tabActiva, setTabActiva] = useState("usuarios"); // "usuarios" | "matriz"
  const [busqueda, setBusqueda] = useState("");
  const [filtroRol, setFiltroRol] = useState("todos");
  const [filtroTipoPersonal, setFiltroTipoPersonal] = useState("todos");
  const [filtroEstado, setFiltroEstado] = useState("todos");
  const [filtroSucursal, setFiltroSucursal] = useState("todos");
  const [modalCrearAbierto, setModalCrearAbierto] = useState(false);
  const [creandoUsuario, setCreandoUsuario] = useState(false);
  const [nuevoUsuario, setNuevoUsuario] = useState({
    nombre: "",
    usuario: "",
    ci: "",
    correo: "",
    celular: "",
    idRol: 5,
    idSucursal: 1,
    esAsegurado: true,
    clave: "Blanquita123!"
  });

  // Estado de roles y usuarios con persistencia local
  const [roles, setRoles] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const guardado = window.localStorage.getItem(CLAVE_STORAGE_ROLES);
        if (guardado) return JSON.parse(guardado);
      } catch {
        /* noop */
      }
    }
    return ROLES_CONFIG;
  });

  const [usuarios, setUsuarios] = useState(() => {
    if (typeof window !== "undefined") {
      try {
        const guardado = window.localStorage.getItem(CLAVE_STORAGE_USERS);
        if (guardado) return JSON.parse(guardado);
      } catch {
        /* noop */
      }
    }
    return USUARIOS_INICIALES;
  });

  const [usuarioEditar, setUsuarioEditar] = useState(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [modalPinAbierto, setModalPinAbierto] = useState(false);
  const [usuarioPin, setUsuarioPin] = useState(null);
  const [pinValor, setPinValor] = useState("");
  const [pinConfirmar, setPinConfirmar] = useState("");
  const [guardandoPin, setGuardandoPin] = useState(false);

  useEffect(() => {
    async function sincronizarUsuarios() {
      try {
        const res = await fetch("/api/Usuario/listar");
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setUsuarios((prev) => {
              const mapa = new Map(prev.map((u) => [Number(u.id || u.IdUsuario), u]));
              data.forEach((u) => {
                const uid = Number(u.IdUsuario || u.id);
                const prevUser = mapa.get(uid);
                const guardado = obtenerUsuarioConPermisosGuardados({
                  id: uid,
                  IdUsuario: uid,
                  IdRol: Number(u.IdRol),
                  IdSucursal: u.IdSucursal,
                });
                const tieneEnBd = u.personalizado !== undefined;
                const esPersonalizado = tieneEnBd
                  ? Boolean(u.personalizado)
                  : Boolean(guardado?.personalizado ?? prevUser?.personalizado ?? false);
                const permsPers = esPersonalizado
                  ? (u.permisos_personalizados ?? guardado?.permisosPersonalizados ?? prevUser?.permisosPersonalizados ?? null)
                  : null;
                const puedeVerTodas =
                  u.puede_ver_todas !== undefined
                    ? Boolean(u.puede_ver_todas)
                    : Boolean(prevUser?.puedeVerTodas ?? (u.IdSucursal == null));
                const sucursalesPermitidas =
                  Array.isArray(u.sucursales_permitidas) && u.sucursales_permitidas.length > 0
                    ? u.sucursales_permitidas.map(Number)
                    : (Array.isArray(prevUser?.sucursalesPermitidas) && prevUser.sucursalesPermitidas.length > 0
                        ? prevUser.sucursalesPermitidas.map(Number)
                        : (u.IdSucursal ? [Number(u.IdSucursal)] : [1, 2]));

                const esAsegurado =
                  u.es_asegurado !== undefined
                    ? Boolean(u.es_asegurado)
                    : (prevUser?.esAsegurado !== undefined ? Boolean(prevUser.esAsegurado) : true);

                mapa.set(uid, {
                  id: uid,
                  nombre: u.NombreCompleto || `${u.PrimerNombre} ${u.ApellidoPaterno}`,
                  usuario: u.Ci ? `chofer_${u.Ci}` : `user_${uid}`,
                  correo: u.CorreoElectronico || `${u.Ci || uid}@papelblanquita.invalid`,
                  ci: u.Ci,
                  celular: u.Celular || "",
                  idRol: Number(u.IdRol),
                  idSucursal: puedeVerTodas ? null : (u.IdSucursal ?? sucursalesPermitidas[0] ?? null),
                  puedeVerTodas,
                  sucursalesPermitidas,
                  esAsegurado,
                  tipoPersonal: esAsegurado ? "INTERNO" : "EXTERNO",
                  area: u.area || prevUser?.area || "General",
                  cargo: u.cargo || prevUser?.cargo || "",
                  activo: Boolean(u.Activo),
                  personalizado: esPersonalizado,
                  permisosPersonalizados: permsPers,
                });
              });
              return Array.from(mapa.values());
            });
          }
        }
      } catch {}
    }
    sincronizarUsuarios();
  }, []);

  // Guardar en storage cuando cambian
  useEffect(() => {
    try {
      window.localStorage.setItem(CLAVE_STORAGE_USERS, JSON.stringify(usuarios));
    } catch {
      /* noop */
    }
  }, [usuarios]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CLAVE_STORAGE_ROLES, JSON.stringify(roles));
    } catch {
      /* noop */
    }
  }, [roles]);

  // Filtrado de usuarios
  const usuariosFiltrados = useMemo(() => {
    return usuarios.filter((u) => {
      const coincideBusqueda =
        u.nombre.toLowerCase().includes(busqueda.toLowerCase()) ||
        u.usuario.toLowerCase().includes(busqueda.toLowerCase()) ||
        u.correo.toLowerCase().includes(busqueda.toLowerCase());

      const coincideRol =
        filtroRol === "todos" || u.idRol === Number(filtroRol);

      const esAseg = u.esAsegurado !== false;
      const coincideTipoPersonal =
        filtroTipoPersonal === "todos" ||
        (filtroTipoPersonal === "interno" && esAseg) ||
        (filtroTipoPersonal === "externo" && !esAseg);

      const coincideEstado =
        filtroEstado === "todos" ||
        (filtroEstado === "activos" && u.activo) ||
        (filtroEstado === "inactivos" && !u.activo);

      const coincideSucursal =
        filtroSucursal === "todos" ||
        (filtroSucursal === "1" && u.idSucursal === 1) ||
        (filtroSucursal === "2" && u.idSucursal === 2) ||
        (filtroSucursal === "multisede" && (u.idSucursal === null || u.idSucursal === "todas"));

      return coincideBusqueda && coincideRol && coincideTipoPersonal && coincideEstado && coincideSucursal;
    });
  }, [usuarios, busqueda, filtroRol, filtroTipoPersonal, filtroEstado, filtroSucursal]);

  const {
    paginaActual,
    totalPaginas,
    pageSize,
    totalItems,
    itemsPaginados: usuariosPaginados,
    indiceInicio,
    indiceFin,
    puedeRetroceder,
    puedeAvanzar,
    cambiarPagina,
    cambiarPageSize,
  } = usePaginacion(usuariosFiltrados, 10);

  useEffect(() => {
    cambiarPagina(1);
  }, [busqueda, filtroRol, filtroTipoPersonal, filtroEstado, filtroSucursal, cambiarPagina]);

  const handleCrearUsuario = async (e) => {
    e.preventDefault();
    if (!nuevoUsuario.nombre.trim() || !nuevoUsuario.usuario.trim()) {
      toast.error("Nombre completo y usuario son obligatorios");
      return;
    }

    try {
      setCreandoUsuario(true);
      const nuevoId = Math.max(...usuarios.map((u) => u.id || 0), 0) + 1;
      const sid = nuevoUsuario.idSucursal === "todas" ? null : Number(nuevoUsuario.idSucursal);

      const usuarioCreado = {
        id: nuevoId,
        nombre: nuevoUsuario.nombre.trim(),
        usuario: nuevoUsuario.usuario.trim().toLowerCase(),
        correo: nuevoUsuario.correo.trim() || `${nuevoUsuario.usuario.trim()}@blanquita.bo`,
        ci: nuevoUsuario.ci.trim() || String(Math.floor(1000000 + Math.random() * 9000000)),
        celular: nuevoUsuario.celular.trim() || "70000000",
        idRol: Number(nuevoUsuario.idRol),
        idSucursal: sid,
        esAsegurado: Boolean(nuevoUsuario.esAsegurado),
        tipoPersonal: nuevoUsuario.esAsegurado ? "INTERNO" : "EXTERNO",
        activo: true,
        personalizado: false,
        permisosPersonalizados: null,
      };

      try {
        const resCrear = await fetch("/api/Usuario/crear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            IdRol: Number(nuevoUsuario.idRol),
            Ci: usuarioCreado.ci,
            PrimerNombre: nuevoUsuario.nombre.split(" ")[0] || "Usuario",
            ApellidoPaterno: nuevoUsuario.nombre.split(" ")[1] || "Blanquita",
            Celular: usuarioCreado.celular,
            Clave: nuevoUsuario.clave || "Blanquita123!",
            IdSucursal: sid,
            IsAdmin: Number(nuevoUsuario.idRol) === 3,
          }),
        });
        if (resCrear.ok) {
          const creadoData = await resCrear.json().catch(() => null);
          const idCreado = creadoData?.IdUsuario || creadoData?.id;
          if (idCreado) {
            usuarioCreado.id = Number(idCreado);
            await fetch(`/api/rrhh/empleados/${idCreado}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                EsAsegurado: Boolean(nuevoUsuario.esAsegurado),
                IdSucursal: sid,
              }),
            }).catch(() => {});
          }
        }
      } catch {
        /* Fallback local */
      }

      setUsuarios((prev) => [usuarioCreado, ...prev]);
      const sedeTexto = sid === 2 ? "Sucursal Potosí" : sid === 1 ? "Sucursal Central Sucre" : "Multisede General";
      toast.success(`Usuario ${usuarioCreado.nombre} creado exitosamente para ${sedeTexto}`);
      setModalCrearAbierto(false);
      setNuevoUsuario({
        nombre: "",
        usuario: "",
        ci: "",
        correo: "",
        celular: "",
        idRol: 5,
        idSucursal: 1,
        esAsegurado: true,
        clave: "Blanquita123!",
      });
    } catch (err) {
      toast.error("Error al registrar colaborador: " + err.message);
    } finally {
      setCreandoUsuario(false);
    }
  };

  const handleAbrirEditar = (u) => {
    setUsuarioEditar(u);
    setModalAbierto(true);
  };

  const handleAbrirModalPin = (u) => {
    setUsuarioPin(u);
    setPinValor("");
    setPinConfirmar("");
    setModalPinAbierto(true);
  };

  const handleGuardarPin = async (e) => {
    e.preventDefault();
    if (!usuarioPin) return;
    const pinLimpio = pinValor.trim();
    if (!/^\d{4,6}$/.test(pinLimpio)) {
      toast.error("El PIN debe tener entre 4 y 6 dígitos numéricos.");
      return;
    }
    if (pinLimpio !== pinConfirmar.trim()) {
      toast.error("La confirmación del PIN no coincide.");
      return;
    }

    try {
      setGuardandoPin(true);
      const res = await fetch("/api/firma/pin/restablecer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_usuario: Number(usuarioPin.id),
          pin: pinLimpio,
          motivo: `Restablecimiento de PIN para repartidor ${usuarioPin.nombre} (CI ${usuarioPin.ci})`
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Error al actualizar PIN en el servidor");
      }

      toast.success(`PIN de firma móvil actualizado para ${usuarioPin.nombre}`);
      setModalPinAbierto(false);
    } catch (err) {
      toast.error("No se pudo configurar el PIN: " + err.message);
    } finally {
      setGuardandoPin(false);
    }
  };

  const handleGuardarUsuario = (usuarioActualizado) => {
    setUsuarios((prev) =>
      prev.map((u) => (u.id === usuarioActualizado.id ? usuarioActualizado : u))
    );
  };

  const handleToggleEstadoUsuario = (id) => {
    setUsuarios((prev) =>
      prev.map((u) => {
        if (u.id === id) {
          const nuevo = !u.activo;
          toast.info(`Usuario ${u.nombre} marcado como ${nuevo ? "Activo" : "Inactivo"}`);
          return { ...u, activo: nuevo };
        }
        return u;
      })
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        titulo="Gestión de Usuarios y Roles"
        subtitulo="Administración de cuentas, niveles de acceso y asignación operativa por sucursal."
        icono={ShieldCheck}
        mostrarFiltro={false}
      >
        {tabActiva === "usuarios" && (
          <Button
            type="button"
            variant="brand"
            onClick={() => setModalCrearAbierto(true)}
            className="gap-1.5 font-semibold"
          >
            <Plus size={14} />
            <span>Nuevo Colaborador</span>
          </Button>
        )}
      </PageHeader>

      <TabPills
        variant="bar"
        tabActiva={tabActiva}
        alCambiarTab={setTabActiva}
        tabs={[
          { id: "usuarios", label: "Usuarios", count: usuarios.length },
          { id: "matriz", label: "Matriz de Permisos", count: roles.length },
        ]}
      />

      {/* VISTA 1: TABLA DE USUARIOS Y ASIGNACIÓN DE ROLES */}
      {tabActiva === "usuarios" && (
        <div className="space-y-3">
          <BarraFiltros
            busqueda={busqueda}
            alCambiarBusqueda={setBusqueda}
            placeholderBusqueda="Buscar por nombre, usuario o email..."
            filtros={
              <>
                <FilterSelect
                  value={filtroRol}
                  onChange={setFiltroRol}
                  options={[
                    { value: "todos", label: "Todos los Roles del Sistema" },
                    ...roles.map((r) => ({ value: String(r.id), label: r.nombre })),
                  ]}
                />
                <FilterSelect
                  value={filtroTipoPersonal}
                  onChange={setFiltroTipoPersonal}
                  options={[
                    { value: "todos", label: "Tipo: Interno y Externo" },
                    { value: "interno", label: "Personal Interno (Asegurado)" },
                    { value: "externo", label: "Personal Externo" },
                  ]}
                />
                <FilterSelect
                  value={filtroSucursal}
                  onChange={setFiltroSucursal}
                  options={[
                    { value: "todos", label: "Todas las Sucursales" },
                    { value: "1", label: "Sucursal Central Sucre" },
                    { value: "2", label: "Sucursal Potosí" },
                    { value: "multisede", label: "Multisede / Corporativo" },
                  ]}
                />
                <FilterSelect
                  value={filtroEstado}
                  onChange={setFiltroEstado}
                  options={[
                    { value: "todos", label: "Todos los Estados" },
                    { value: "activos", label: "Sólo Usuarios Activos" },
                    { value: "inactivos", label: "Sólo Usuarios Inactivos" },
                  ]}
                />
              </>
            }
          />

          {/* TABLA DE USUARIOS */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold uppercase tracking-wider sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">Usuario / Colaborador</th>
                    <th className="py-2.5 px-3">Tipo Personal</th>
                    <th className="py-2.5 px-3">Rol Asignado</th>
                    <th className="py-2.5 px-3">Sucursal Asignada</th>
                    <th className="py-2.5 px-3">Permisos</th>
                    <th className="py-2.5 px-3">Estado</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {usuariosFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-600 dark:text-slate-400">
                        No se encontraron usuarios con los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    usuariosPaginados.map((u) => {
                      const rolInfo = roles.find((r) => r.id === u.idRol);
                      const esInterno = u.esAsegurado !== false;

                      return (
                        <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                          <td className="py-2.5 px-3">
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-slate-100 text-xs">
                                {u.nombre}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400 font-mono">
                                @{u.usuario} • {u.correo}
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-3">
                            {esInterno ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#075985]">
                                Interno (Asegurado)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-[#FFFBEB] dark:bg-[#451A03] text-[#B45309] dark:text-[#FBBF24] border border-[#FDE68A] dark:border-[#92400E]">
                                Externo
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                                rolInfo?.badgeColor || "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                              }`}
                            >
                              {rolInfo?.nombre || "Sin Rol"}
                            </span>
                          </td>

                          <td className="py-2.5 px-3">
                            {u.idSucursal === 1 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                                <MapPin size={11} />
                                Sucre (Central)
                              </span>
                            ) : u.idSucursal === 2 ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                <MapPin size={11} />
                                Potosí
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                                <Building size={11} />
                                Multisede / Todas
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            {u.personalizado ? (
                              <span className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/70 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded text-[11px] font-medium">
                                Personalizado
                              </span>
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400 text-[11px]">
                                Estándar
                              </span>
                            )}
                          </td>

                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => handleToggleEstadoUsuario(u.id)}
                              className="cursor-pointer"
                              title="Haga clic para alternar estado"
                            >
                              <StatusBadge estado={u.activo ? "ACTIVO" : "INACTIVO"} />
                            </button>
                          </td>

                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {Number(u.idRol) === 6 && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleAbrirModalPin(u)}
                                  className="gap-1 h-7 text-xs font-medium rounded text-emerald-700 dark:text-emerald-300 hover:text-emerald-800 dark:hover:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 cursor-pointer"
                                  title="Configurar o Restablecer PIN de firma móvil"
                                >
                                  <Lock size={12} />
                                  <span>PIN Móvil</span>
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleAbrirEditar(u)}
                                className="gap-1.5 h-7 text-xs font-medium rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Sliders size={12} />
                                <span>Permisos</span>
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
            <PaginacionTabla
              paginaActual={paginaActual}
              totalPaginas={totalPaginas}
              totalItems={totalItems}
              pageSize={pageSize}
              indiceInicio={indiceInicio}
              indiceFin={indiceFin}
              puedeRetroceder={puedeRetroceder}
              puedeAvanzar={puedeAvanzar}
              cambiarPagina={cambiarPagina}
              cambiarPageSize={cambiarPageSize}
            />
          </div>
        </div>
      )}

      {/* VISTA 2: PLANTILLAS DE ROLES Y MATRIZ POR DEFECTO */}
      {tabActiva === "matriz" && (
        <div className="space-y-5">

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {roles.map((r) => {
              // Contar cuántos usuarios tienen este rol
              const countUsuarios = usuarios.filter((u) => u.idRol === r.id).length;

              return (
                <div
                  key={r.id}
                  className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 p-3.5 flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${r.badgeColor}`}
                      >
                        {r.nombre}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {countUsuarios} {countUsuarios === 1 ? "usuario" : "usuarios"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      {r.descripcion}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    <span>Módulos habilitados:</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">
                      {
                        Object.values(r.permisosPorDefecto).filter((mod) =>
                          Object.values(mod).some(Boolean)
                        ).length
                      }{" "}
                      de {MODULOS_SISTEMA.length}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* TABLA COMPARATIVA DE PERMISOS POR ROL */}
          <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 mb-1 flex items-center gap-1.5">
              <Lock size={15} className="text-[#1C96C5]" />
              <span>Matriz Comparativa de Permisos por Rol</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Cada nuevo usuario asignado a un rol hereda automáticamente estos permisos. Los cambios son escalables sin necesidad de crear páginas independientes.
            </p>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 uppercase font-semibold">
                  <tr>
                    <th className="py-2 px-3">Módulo</th>
                    {roles.map((r) => (
                      <th key={r.id} className="py-2 px-3 text-center">
                        {r.nombre}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {MODULOS_SISTEMA.map((mod) => (
                    <tr key={mod.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {mod.nombre}
                      </td>
                      {roles.map((r) => {
                        const perm = r.permisosPorDefecto[mod.id] || {};
                        const tieneLectura = perm.ver;
                        const tieneEscritura = perm.crear || perm.editar;
                        const tieneAprobacion = perm.aprobar;

                        return (
                          <td key={r.id} className="py-2 px-3 text-center">
                            {tieneLectura ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                                <CheckCircle2 size={11} />
                                {tieneAprobacion ? "Total" : tieneEscritura ? "Edición" : "Lectura"}
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-600 font-mono">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE EDICIÓN DE PERMISOS POR USUARIO */}
      {usuarioEditar && (
        <ModalPermisosUsuario
          abierto={modalAbierto}
          onCerrar={() => {
            setModalAbierto(false);
            setUsuarioEditar(null);
          }}
          usuario={usuarioEditar}
          onGuardar={handleGuardarUsuario}
        />
      )}

      {/* MODAL DE REGISTRO DE NUEVO COLABORADOR */}
      <Dialog open={modalCrearAbierto} onOpenChange={setModalCrearAbierto}>
        <DialogContent className="max-w-xl rounded border border-slate-200 dark:border-slate-800 p-5">
          <DialogHeader className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <DialogTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Users size={16} className="text-[#1C96C5]" />
              <span>Registrar Nuevo Colaborador</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCrearUsuario} className="space-y-3.5 pt-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nombre Completo *
                </label>
                <Input
                  required
                  placeholder="Ej. Juan Pérez López"
                  value={nuevoUsuario.nombre}
                  onChange={(e) =>
                    setNuevoUsuario({ ...nuevoUsuario, nombre: e.target.value })
                  }
                  className="h-8 text-xs rounded"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nombre de Usuario *
                </label>
                <Input
                  required
                  placeholder="Ej. jperez"
                  value={nuevoUsuario.usuario}
                  onChange={(e) =>
                    setNuevoUsuario({ ...nuevoUsuario, usuario: e.target.value })
                  }
                  className="h-8 text-xs rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cédula de Identidad (CI)
                </label>
                <Input
                  placeholder="Ej. 1029384"
                  value={nuevoUsuario.ci}
                  onChange={(e) =>
                    setNuevoUsuario({ ...nuevoUsuario, ci: e.target.value })
                  }
                  className="h-8 text-xs rounded font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Teléfono / Celular
                </label>
                <Input
                  placeholder="Ej. 75012345"
                  value={nuevoUsuario.celular}
                  onChange={(e) =>
                    setNuevoUsuario({ ...nuevoUsuario, celular: e.target.value })
                  }
                  className="h-8 text-xs rounded font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Contraseña Inicial
                </label>
                <Input
                  type="password"
                  placeholder="Blanquita123!"
                  value={nuevoUsuario.clave}
                  onChange={(e) =>
                    setNuevoUsuario({ ...nuevoUsuario, clave: e.target.value })
                  }
                  className="h-8 text-xs rounded"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Correo Electrónico
              </label>
              <Input
                type="email"
                placeholder="jperez@blanquita.bo"
                value={nuevoUsuario.correo}
                onChange={(e) =>
                  setNuevoUsuario({ ...nuevoUsuario, correo: e.target.value })
                }
                className="h-8 text-xs rounded"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <SelectField
                etiqueta="Rol en el Sistema *"
                value={nuevoUsuario.idRol}
                onValueChange={(val) =>
                  setNuevoUsuario({
                    ...nuevoUsuario,
                    idRol: Number(val),
                  })
                }
                selectClassName="h-8"
                opciones={roles.map((r) => ({ value: r.id, label: r.nombre }))}
              />

              <SelectField
                etiqueta="Tipo de Personal *"
                value={nuevoUsuario.esAsegurado ? "interno" : "externo"}
                onValueChange={(val) =>
                  setNuevoUsuario({
                    ...nuevoUsuario,
                    esAsegurado: val === "interno",
                  })
                }
                selectClassName="h-8"
                opciones={[
                  { value: "interno", label: "Personal Interno (Asegurado · AFP 12.71%)" },
                  { value: "externo", label: "Personal Externo (Sin retención AFP)" },
                ]}
              />

              <SelectField
                etiqueta="Sucursal de Operación *"
                value={nuevoUsuario.idSucursal}
                onValueChange={(val) =>
                  setNuevoUsuario({
                    ...nuevoUsuario,
                    idSucursal: val === "todas" ? "todas" : Number(val),
                  })
                }
                selectClassName="h-8"
                opciones={[
                  { value: 1, label: "Sucursal Central Sucre" },
                  { value: 2, label: "Sucursal Potosí" },
                  { value: "todas", label: "Multisede / General (Todas las Sedes)" },
                ]}
              />
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Ámbito de Visibilidad y Operación:
              </p>
              <p>
                • Si asignas una sede fija (Sucre o Potosí), el colaborador sólo
                podrá operar y ver información de su respectiva sucursal sin selector de cambio.
              </p>
              <p>
                • Si seleccionas <strong>Multisede / General</strong>, el usuario podrá alternar
                entre sucursales y consultar reportes consolidados.
              </p>
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalCrearAbierto(false)}
                className="text-xs h-8 rounded"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={creandoUsuario}
                size="sm"
                className="bg-[#1C96C5] hover:bg-[#157A9E] text-white text-xs h-8 font-semibold rounded gap-1.5 cursor-pointer border border-transparent shadow-none"
              >
                {creandoUsuario ? (
                  <span>Registrando...</span>
                ) : (
                  <>
                    <Plus size={13} />
                    <span>Guardar Colaborador</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL CONFIGURAR / RESTABLECER PIN MÓVIL */}
      <Dialog open={modalPinAbierto} onOpenChange={setModalPinAbierto}>
        <DialogContent className="sm:max-w-md p-4">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Lock size={16} className="text-emerald-600" />
              Configurar PIN Móvil - {usuarioPin?.nombre}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleGuardarPin} className="space-y-3.5 mt-2">
            <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded p-2.5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <p><strong>Repartidor:</strong> {usuarioPin?.nombre} ({usuarioPin?.usuario})</p>
              <p><strong>Cédula de Identidad:</strong> {usuarioPin?.ci || "S/CI"}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                El PIN debe constar exactamente de <strong>4 a 6 dígitos numéricos</strong> y se almacena con hash Argon2id para autenticación y firma en ruta.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Nuevo PIN (4 a 6 dígitos)</label>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="Ej. 1234 o 789100"
                value={pinValor}
                onChange={(e) => setPinValor(e.target.value.replace(/\D/g, ""))}
                className="h-8 text-xs font-mono tracking-widest text-center"
                autoFocus
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Confirmar PIN</label>
              <Input
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="Repetir PIN"
                value={pinConfirmar}
                onChange={(e) => setPinConfirmar(e.target.value.replace(/\D/g, ""))}
                className="h-8 text-xs font-mono tracking-widest text-center"
                required
              />
            </div>

            <DialogFooter className="gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalPinAbierto(false)}
                className="text-xs h-8 rounded"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={guardandoPin}
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 font-semibold rounded gap-1.5 cursor-pointer"
              >
                {guardandoPin ? (
                  <span>Guardando PIN...</span>
                ) : (
                  <>
                    <Lock size={13} />
                    <span>Establecer PIN</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
