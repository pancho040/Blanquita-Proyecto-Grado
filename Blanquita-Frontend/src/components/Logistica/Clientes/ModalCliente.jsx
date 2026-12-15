import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SelectField } from "@/components/common";
import { toast } from "sonner";
import { CrearCliente, ActualizarCliente, SugerirRutasPorUbicacion } from "@/services/Logistica/ClienteService";
import { 
  Loader2, 
  Store, 
  Building2, 
  MapPin,
  Route,
  Compass,
} from "lucide-react";
import MapaSelectorUbicacion from "../Common/MapaSelectorUbicacion";

const TIPOS_COMERCIO = [
  "Minimarket / Abarrotes",
  "Supermercado / Cadena",
  "Tienda de Barrio",
  "Restaurante / Sector Horeca",
  "Distribuidor Mayorista",
  "Puesto de Mercado"
];

export default function ModalCliente({ abierto, onCerrar, clienteEditar, onGuardado, sucursalActiva = null, sucursalesPermitidas = [] }) {
  const [loading, setLoading] = useState(false);
  const [tabActiva, setTabActiva] = useState("comercial"); // "comercial" | "ubicacion"
  const [sugerenciaZona, setSugerenciaZona] = useState(null);
  const [cargandoSugerencia, setCargandoSugerencia] = useState(false);

  const sucursalInicial = clienteEditar?.IdSucursal
    ? clienteEditar.IdSucursal
    : (sucursalActiva && sucursalActiva !== "todas" ? Number(sucursalActiva) : "");

  const [formData, setFormData] = useState({
    RazonSocial: "",
    NombreComercial: "",
    NitCi: "",
    Telefono: "",
    CorreoElectronico: "",
    Direccion: "",
    Latitud: -19.0345,
    Longitud: -65.2530,
    Observacion: "",
    TipoNegocio: TIPOS_COMERCIO[0],
    NombrePuntoVentaPrincipal: "Tienda Principal",
    ReferenciaUbicacion: "Cerca al Mercado Campesino",
    IdSucursal: sucursalInicial,
  });

  // Apertura instantánea: sincronizar campos sin bloqueos
  useEffect(() => {
    if (abierto) {
      setTabActiva("comercial");
      setSugerenciaZona(null);
      const sid = clienteEditar?.IdSucursal
        ? clienteEditar.IdSucursal
        : (sucursalActiva && sucursalActiva !== "todas" ? Number(sucursalActiva) : "");

      if (clienteEditar) {
        setFormData({
          RazonSocial: clienteEditar.RazonSocial || "",
          NombreComercial: clienteEditar.NombreComercial || "",
          NitCi: clienteEditar.NitCi || "",
          Telefono: clienteEditar.Telefono || "",
          CorreoElectronico: clienteEditar.CorreoElectronico || "",
          Direccion: clienteEditar.Direccion || "",
          Latitud: Number(clienteEditar.Latitud) || -19.0429,
          Longitud: Number(clienteEditar.Longitud) || -65.2554,
          Observacion: clienteEditar.Observacion || "",
          TipoNegocio: TIPOS_COMERCIO[0],
          NombrePuntoVentaPrincipal: "Tienda Principal",
          ReferenciaUbicacion: "",
          IdSucursal: sid,
        });
      } else {
        setFormData({
          RazonSocial: "",
          NombreComercial: "",
          NitCi: "",
          Telefono: "",
          CorreoElectronico: "",
          Direccion: "",
          Latitud: -19.0345,
          Longitud: -65.2530,
          Observacion: "",
          TipoNegocio: TIPOS_COMERCIO[0],
          NombrePuntoVentaPrincipal: "Tienda Principal",
          ReferenciaUbicacion: "Cerca al Mercado Campesino",
          IdSucursal: sid,
        });
      }
    }
  }, [clienteEditar, abierto, sucursalActiva]);

  // Detectar zona y sugerir rutas al cambiar coordenadas en la pestaña de ubicación
  useEffect(() => {
    if (!abierto || tabActiva !== "ubicacion") return;
    const lat = Number(formData.Latitud);
    const lng = Number(formData.Longitud);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;

    let cancelado = false;
    const timer = setTimeout(async () => {
      try {
        setCargandoSugerencia(true);
        const res = await SugerirRutasPorUbicacion(lat, lng, formData.IdSucursal || null);
        if (!cancelado) {
          setSugerenciaZona(res);
        }
      } catch {
        if (!cancelado) setSugerenciaZona(null);
      } finally {
        if (!cancelado) setCargandoSugerencia(false);
      }
    }, 350);

    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [abierto, tabActiva, formData.Latitud, formData.Longitud, formData.IdSucursal]);

  if (!abierto) return null;

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleCoordsChange = ({ lat, lng, referencia }) => {
    setFormData((prev) => ({
      ...prev,
      Latitud: lat,
      Longitud: lng,
      ReferenciaUbicacion: referencia ? referencia : prev.ReferenciaUbicacion
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.RazonSocial.trim()) {
      toast.error("La razón social es obligatoria");
      setTabActiva("comercial");
      return;
    }
    if (!formData.NitCi.trim()) {
      toast.error("El NIT o CI es obligatorio");
      setTabActiva("comercial");
      return;
    }
    if (!formData.IdSucursal) {
      toast.error("Debe seleccionar la sucursal de operación del cliente");
      setTabActiva("comercial");
      return;
    }

    try {
      setLoading(true);
      if (clienteEditar) {
        await ActualizarCliente(clienteEditar.IdCliente, {
          RazonSocial: formData.RazonSocial,
          NombreComercial: formData.NombreComercial,
          NitCi: formData.NitCi,
          Telefono: formData.Telefono,
          CorreoElectronico: formData.CorreoElectronico,
          Direccion: formData.Direccion,
          Latitud: Number(formData.Latitud) || null,
          Longitud: Number(formData.Longitud) || null,
          Observacion: formData.Observacion,
          IdSucursal: Number(formData.IdSucursal),
        });
        toast.success("Cliente actualizado exitosamente.");
      } else {
        await CrearCliente({
          ...formData,
          IdSucursal: Number(formData.IdSucursal),
          Latitud: Number(formData.Latitud) || null,
          Longitud: Number(formData.Longitud) || null,
        });
        toast.success("Cliente y punto de venta creados con éxito.");
      }
      onGuardado();
      onCerrar();
    } catch (err) {
      toast.error(err.message || "No se pudo guardar los datos del cliente. Intenta nuevamente.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onCerrar}>
      <DialogContent size="md">
        <DialogHeader className="border-b border-[var(--border-default)] pb-0">
          <DialogTitle className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[var(--brand)]" />
            <span>{clienteEditar ? "Editar Datos del Cliente" : "Registro de Nuevo Cliente"}</span>
          </DialogTitle>

          {/* Selector de Pestañas (Tabs) */}
          <div className="flex overflow-x-auto gap-1 pt-2.5">
            <button
              type="button"
              onClick={() => setTabActiva("comercial")}
              className={`px-3 py-2 text-[length:var(--fs-control)] font-semibold border-b-2 transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                tabActiva === "comercial"
                  ? "border-[var(--brand)] text-[var(--brand-text)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>1. Datos Comerciales</span>
            </button>

            <button
              type="button"
              onClick={() => setTabActiva("ubicacion")}
              className={`px-3 py-2 text-[length:var(--fs-control)] font-semibold border-b-2 transition-colors duration-150 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                tabActiva === "ubicacion"
                  ? "border-[var(--brand)] text-[var(--brand-text)]"
                  : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>2. Ubicación & Mapa</span>
            </button>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="min-h-[380px]">
          {/* TAB 1: DATOS COMERCIALES */}
          {tabActiva === "comercial" && (
            <div className="space-y-3">
              <div className="p-4 rounded-[var(--radius-card)] bg-[var(--surface-subtle)] border border-[var(--border-default)] space-y-3">
                {/* Selector de Sucursal */}
                <div>
                  <SelectField
                    id="IdSucursal"
                    name="IdSucursal"
                    etiqueta="Sucursal de Operación"
                    required
                    placeholder="-- Seleccionar sucursal --"
                    value={formData.IdSucursal || ""}
                    onValueChange={(val) => setFormData((prev) => ({ ...prev, IdSucursal: val ? Number(val) : "" }))}
                    disabled={Boolean(clienteEditar) || (sucursalActiva && sucursalActiva !== "todas")}
                    selectClassName="h-[var(--control-height)] font-medium"
                    opciones={
                      sucursalesPermitidas && sucursalesPermitidas.length > 0
                        ? sucursalesPermitidas.map((s) => ({ value: s.id, label: s.nombre }))
                        : [
                            { value: "1", label: "Sucre" },
                            { value: "2", label: "Potosí" },
                          ]
                    }
                  />
                  {!formData.IdSucursal && (!sucursalActiva || sucursalActiva === "todas") && (
                    <p className="text-[length:var(--fs-helper)] text-[var(--status-warning-text)] mt-1">
                      Requerido: seleccione la sucursal a la que pertenece territorialmente este cliente.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="RazonSocial" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Razón Social (Facturación) *
                    </Label>
                    <Input
                      id="RazonSocial"
                      name="RazonSocial"
                      value={formData.RazonSocial}
                      onChange={handleChange}
                      placeholder="Ej. Distribuidora San Francisco S.R.L."
                      required
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>

                  <div>
                    <Label htmlFor="NombreComercial" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Nombre Comercial / Rótulo de la Tienda
                    </Label>
                    <Input
                      id="NombreComercial"
                      name="NombreComercial"
                      value={formData.NombreComercial}
                      onChange={handleChange}
                      placeholder="Ej. Tienda Doña María o Minimarket Central"
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="NitCi" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      NIT o Carnet de Identidad (CI) *
                    </Label>
                    <Input
                      id="NitCi"
                      name="NitCi"
                      value={formData.NitCi}
                      onChange={handleChange}
                      placeholder="Ej. 10245678023"
                      required
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)] font-mono"
                    />
                  </div>

                  <div>
                    <Label htmlFor="Telefono" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Teléfono / Celular WhatsApp
                    </Label>
                    <Input
                      id="Telefono"
                      name="Telefono"
                      value={formData.Telefono}
                      onChange={handleChange}
                      placeholder="Ej. 71234567"
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>

                  <div>
                    <Label htmlFor="CorreoElectronico" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Correo Electrónico
                    </Label>
                    <Input
                      id="CorreoElectronico"
                      name="CorreoElectronico"
                      type="email"
                      value={formData.CorreoElectronico}
                      onChange={handleChange}
                      placeholder="cliente@ejemplo.com"
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>
                </div>

                <SelectField
                  name="TipoNegocio"
                  etiqueta="Tipo de Negocio / Canal Comercial"
                  value={formData.TipoNegocio}
                  onChange={handleChange}
                  selectClassName="h-[var(--control-height)] font-medium"
                  opciones={TIPOS_COMERCIO.map((t) => ({ value: t, label: t }))}
                />

                <div>
                  <Label htmlFor="Observacion" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                    Observaciones Comerciales y Horarios de Descarga
                  </Label>
                  <Textarea
                    id="Observacion"
                    name="Observacion"
                    value={formData.Observacion}
                    onChange={handleChange}
                    rows={2}
                    placeholder="Ej. Recibe mercadería únicamente por las mañanas de 08:00 a 11:30..."
                    className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)]"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Las condiciones de contado o crédito se definen directamente en cada venta o pedido (bloqueo automático ante mora mayor a 30 días).
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: GEORREFERENCIACIÓN & MAPA */}
          {tabActiva === "ubicacion" && (
            <div className="space-y-3">
              <div className="p-4 rounded-[var(--radius-card)] bg-[var(--surface-subtle)] border border-[var(--border-default)] space-y-3">
                <MapaSelectorUbicacion
                  lat={formData.Latitud}
                  lng={formData.Longitud}
                  onChange={handleCoordsChange}
                  altura="h-64 sm:h-72"
                  label="Selecciona la ubicación exacta de la tienda en el mapa:"
                />

                {/* Tarjeta de Zona Detectada y Rutas Sugeridas */}
                <div className="p-3 rounded border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-900 dark:text-sky-200">
                      <Compass className="h-3.5 w-3.5 text-[#1C96C5] dark:text-[#38BDF8]" />
                      <span>Detección Automática de Zona y Rutas</span>
                    </div>
                    {cargandoSugerencia && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Analizando ubicación...
                      </span>
                    )}
                  </div>
                  {sugerenciaZona ? (
                    <div className="space-y-1.5 text-xs">
                      <div className="text-slate-700 dark:text-slate-200">
                        <span className="text-slate-500 dark:text-slate-400">Zona detectada: </span>
                        <strong className="text-slate-900 dark:text-white">
                          {sugerenciaZona.zona_detectada?.NombreZona ||
                            sugerenciaZona.zona?.NombreZona ||
                            sugerenciaZona.nombre_zona ||
                            "Sin zona asignada para estas coordenadas"}
                        </strong>
                      </div>
                      {Array.isArray(sugerenciaZona.rutas_sugeridas || sugerenciaZona.rutas) &&
                      (sugerenciaZona.rutas_sugeridas || sugerenciaZona.rutas).length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {(sugerenciaZona.rutas_sugeridas || sugerenciaZona.rutas).map((r) => (
                            <span
                              key={r.IdRutaDistribucion || r.id || r.NombreRuta}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-[11px] font-medium text-sky-800 dark:text-sky-200"
                            >
                              <Route className="h-3 w-3 text-[#1C96C5]" />
                              {r.NombreRuta || r.nombre_ruta}
                              {r.DiaNombre || r.dia_nombre ? ` (${r.DiaNombre || r.dia_nombre})` : ""}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          No hay rutas activas registradas en esta zona todavía.
                        </p>
                      )}
                    </div>
                  ) : !cargandoSugerencia ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Mueve el marcador en el mapa para detectar la zona geográfica y las rutas sugeridas.
                    </p>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  <div>
                    <Label htmlFor="Direccion" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Dirección Física Completa *
                    </Label>
                    <Input
                      id="Direccion"
                      name="Direccion"
                      value={formData.Direccion}
                      onChange={handleChange}
                      placeholder="Ej. Av. Ostria Gutiérrez #820"
                      required
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>

                  <div>
                    <Label htmlFor="ReferenciaUbicacion" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Referencia de Llegada para el Repartidor
                    </Label>
                    <Input
                      id="ReferenciaUbicacion"
                      name="ReferenciaUbicacion"
                      value={formData.ReferenciaUbicacion}
                      onChange={handleChange}
                      placeholder="Ej. Portón azul al lado de la farmacia..."
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)]"
                    />
                  </div>
                </div>

                {!clienteEditar && (
                  <div className="pt-1">
                    <Label htmlFor="NombrePuntoVentaPrincipal" className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">
                      Nombre de la Tienda o Punto de Entrega Principal
                    </Label>
                    <Input
                      id="NombrePuntoVentaPrincipal"
                      name="NombrePuntoVentaPrincipal"
                      value={formData.NombrePuntoVentaPrincipal}
                      onChange={handleChange}
                      className="mt-1 bg-[var(--surface-card)] border-[var(--border-input)] rounded-[var(--radius-control)] text-[length:var(--fs-control)] h-[var(--control-height)] max-w-md"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
          </div>

          <DialogFooter className="sm:justify-between">
            <div className="flex gap-1.5">
              {tabActiva === "ubicacion" && (
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setTabActiva("comercial")}
                >
                  Anterior
                </Button>
              )}
              {tabActiva === "comercial" && (
                <Button 
                  type="button" 
                  variant="outline" 
                  size="sm" 
                  onClick={() => setTabActiva("ubicacion")}
                >
                  Siguiente
                </Button>
              )}
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onCerrar} disabled={loading}>
                Cancelar
              </Button>
              <Button 
                type="submit" 
                variant="brand"
                className="px-5 font-semibold"
                disabled={loading}
              >
                {loading && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                {clienteEditar ? "Guardar Modificaciones" : "Registrar Cliente"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
