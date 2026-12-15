import React, { useState, useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Users, UserCheck, ArrowRight, CheckSquare, Square } from "lucide-react";
import BuscadorSelect from "../Common/BuscadorSelect";
import { ReasignarParadasPendientes } from "@/services/Logistica/RutaService";

export default function ModalReasignarParadas({
  abierto,
  onOpenChange,
  asignacion = null,
  repartidores = [],
  alCompletar = null
}) {
  const [choferDestinoId, setChoferDestinoId] = useState("");
  const [paradasSeleccionadas, setParadasSeleccionadas] = useState([]);
  const [guardando, setGuardando] = useState(false);

  // Filtrar paradas pendientes (que no hayan sido entregadas)
  const paradasPendientes = useMemo(() => {
    if (!asignacion) return [];
    const lista = asignacion.Paradas || asignacion.PuntosVenta || [];
    return lista.filter((p) => {
      const estado = (p.Estado || p.estado || "").toUpperCase();
      return estado !== "ENTREGADO" && estado !== "COBRADO" && !p.Entregado && !p.Cobrado;
    });
  }, [asignacion]);

  // Inicializar selección con todas las pendientes y limpiar estado al cerrar o cambiar ruta
  React.useEffect(() => {
    if (!abierto) {
      setChoferDestinoId("");
      setParadasSeleccionadas([]);
      return;
    }
    setChoferDestinoId("");
    if (paradasPendientes.length > 0) {
      setParadasSeleccionadas(paradasPendientes.map((p) => p.IdPuntoVenta || p.id_punto_venta));
    } else {
      setParadasSeleccionadas([]);
    }
  }, [abierto, asignacion?.IdAsignacionRuta, paradasPendientes]);

  const opcionesRepartidoresDestino = useMemo(() => {
    const choferOrigenId = asignacion?.IdUsuarioRepartidor;
    return (repartidores || [])
      .filter((r) => String(r.IdUsuario) !== String(choferOrigenId))
      .map((r) => ({
        value: String(r.IdUsuario),
        label: r.NombreCompleto,
        sublabel: `CI: ${r.Ci || "-"} ${r.Celular ? `• Tel: ${r.Celular}` : ""}`,
        icon: <UserCheck className="h-4 w-4" />
      }));
  }, [repartidores, asignacion]);

  const toggleParada = (idPv) => {
    setParadasSeleccionadas((prev) =>
      prev.includes(idPv) ? prev.filter((id) => id !== idPv) : [...prev, idPv]
    );
  };

  const toggleTodas = () => {
    if (paradasSeleccionadas.length === paradasPendientes.length) {
      setParadasSeleccionadas([]);
    } else {
      setParadasSeleccionadas(paradasPendientes.map((p) => p.IdPuntoVenta || p.id_punto_venta));
    }
  };

  const handleReasignar = async () => {
    if (!choferDestinoId) {
      toast.error("Selecciona el chofer de destino");
      return;
    }
    if (paradasSeleccionadas.length === 0) {
      toast.error("Selecciona al menos una parada pendiente");
      return;
    }

    try {
      setGuardando(true);
      await ReasignarParadasPendientes(
        asignacion.IdAsignacionRuta,
        Number(choferDestinoId),
        paradasSeleccionadas
      );
      toast.success(
        `Se reasignaron ${paradasSeleccionadas.length} paradas pendientes al nuevo chofer correctamente`
      );
      if (alCompletar) alCompletar();
      onOpenChange(false);
    } catch (err) {
      toast.error(err.message || "Error al reasignar paradas");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader className="border-b border-[var(--border-default)] pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-[var(--radius-control)] bg-[var(--brand-soft)] text-[var(--brand-text)] shrink-0">
                <Users className="h-5 w-5 shrink-0" />
              </div>
              <div className="min-w-0">
                <DialogTitle>
                  Reasignar Paradas Pendientes a Otro Chofer
                </DialogTitle>
                <p className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] mt-0.5 truncate">
                  Ruta: <span className="font-semibold text-[var(--text-primary)]">{asignacion?.NombreRuta || "Ruta actual"}</span> • Chofer: <span className="text-[var(--text-primary)]">{asignacion?.NombreRepartidor || "Asignado"}</span>
                </p>
              </div>
            </div>

            <Badge variant="outline" className="border-[var(--status-warning-border)] text-[var(--status-warning-text)] bg-[var(--status-warning-bg)] text-[length:var(--fs-badge)] px-2.5 py-1 font-semibold shrink-0">
              {paradasPendientes.length} pendientes
            </Badge>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          {/* Tarjeta de origen */}
          <div className="p-3 bg-[var(--surface-subtle)] rounded-[var(--radius-card)] border border-[var(--border-default)] flex items-center justify-between gap-3">
            <div>
              <span className="text-[length:var(--fs-helper)] text-[var(--text-muted)] font-semibold block uppercase tracking-wider">Ruta y Chofer Origen</span>
              <span className="font-bold text-[var(--text-primary)] text-[length:var(--fs-label)]">
                {asignacion?.NombreRuta || "Ruta actual"}
              </span>
              <span className="text-[var(--text-secondary)] block text-[length:var(--fs-helper)] mt-0.5">
                Chofer actual: <strong className="text-[var(--text-primary)]">{asignacion?.NombreRepartidor}</strong>
              </span>
            </div>
            <Badge variant="outline" className="border-[var(--status-warning-border)] text-[var(--status-warning-text)] bg-[var(--status-warning-bg)] text-[length:var(--fs-badge)]">
              {paradasPendientes.length} paradas sin entregar
            </Badge>
          </div>

          {/* Selección de Chofer Destino */}
          <div className="space-y-1.5">
            <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-[var(--brand)] shrink-0" />
              <span>Chofer Destino Receptor:</span>
            </label>
            <BuscadorSelect
              opciones={opcionesRepartidoresDestino}
              value={choferDestinoId}
              onChange={setChoferDestinoId}
              placeholder="Seleccionar chofer que recibirá las paradas..."
            />
          </div>

          {/* Lista de paradas a reasignar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)]">Paradas Pendientes a Transferir:</span>
              <button
                type="button"
                onClick={toggleTodas}
                className="text-[length:var(--fs-helper)] text-[var(--brand-text)] hover:underline font-medium cursor-pointer"
              >
                {paradasSeleccionadas.length === paradasPendientes.length
                  ? "Deseleccionar todas"
                  : "Seleccionar todas"}
              </button>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 border border-[var(--border-default)] rounded-[var(--radius-card)] p-2 bg-[var(--surface-card)]">
              {paradasPendientes.length === 0 ? (
                <div className="py-6 text-center text-[length:var(--fs-helper)] text-[var(--text-muted)]">
                  No hay paradas pendientes para transferir en esta ruta.
                </div>
              ) : (
                paradasPendientes.map((parada, idx) => {
                  const idPv = parada.IdPuntoVenta || parada.id_punto_venta;
                  const seleccionado = paradasSeleccionadas.includes(idPv);

                  return (
                    <div
                      key={idPv || idx}
                      onClick={() => toggleParada(idPv)}
                      className={`flex items-center gap-2.5 p-2.5 rounded-[var(--radius-control)] cursor-pointer transition-all border ${
                        seleccionado
                          ? "bg-[var(--brand-soft)] border-[var(--brand-border)] text-[var(--text-primary)]"
                          : "bg-[var(--surface-card)] border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      {seleccionado ? (
                        <CheckSquare className="h-4 w-4 text-[var(--brand)] shrink-0" />
                      ) : (
                        <Square className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold truncate text-[length:var(--fs-label)] text-[var(--text-primary)]">
                          {parada.NombreCliente || parada.RazonSocial || `Parada #${idx + 1}`}
                        </div>
                        <div className="text-[length:var(--fs-helper)] text-[var(--text-muted)] truncate">
                          {parada.Direccion || "Sin dirección"}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleReasignar}
            disabled={guardando || paradasSeleccionadas.length === 0 || !choferDestinoId}
            className="bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-[var(--brand-foreground)] font-semibold gap-1.5"
          >
            <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            <span>{guardando ? "Reasignando..." : `Reasignar (${paradasSeleccionadas.length})`}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
