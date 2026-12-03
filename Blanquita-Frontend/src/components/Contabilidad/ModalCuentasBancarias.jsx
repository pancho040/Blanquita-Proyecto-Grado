import React, { useState, useEffect } from "react";
import { Plus, Edit, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { SelectField } from "@/components/common";
import { SkeletonList } from "@/components/common/LoadingStates";
import { toast } from "sonner";
import {
  ObtenerCuentasBancarias,
  CrearCuentaBancaria,
  ActualizarCuentaBancaria,
} from "@/services/Contabilidad/tesoreriaService";
import { invalidateContabilidad } from "@/lib/cacheService";

const FORM_INICIAL = {
  nombre_banco: "",
  numero_cuenta: "",
  tipo_cuenta: "Corriente",
  tipo_moneda: "BOB",
  titular: "Shema Asociados S.R.L.",
};

/**
 * ModalCuentasBancarias - Catálogo rápido y minimalista de cuentas bancarias.
 * Permite agregar o editar cuentas desde Caja, CxC o CxP para usarlas en filtros y comboboxes
 * sin necesidad de una página separada ni saldos bancarios manuales.
 */
export default function ModalCuentasBancarias({
  open,
  onOpenChange,
  onActualizado = null,
}) {
  const [cuentas, setCuentas] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [modoForm, setModoForm] = useState(null); // null | "nuevo" | "editar"
  const [cuentaEditando, setCuentaEditando] = useState(null);
  const [form, setForm] = useState(FORM_INICIAL);

  const cargar = async () => {
    try {
      setCargando(true);
      const data = await ObtenerCuentasBancarias(false);
      setCuentas(Array.isArray(data) ? data : data?.items || []);
    } catch (err) {
      toast.error(err.message || "Error al cargar cuentas bancarias");
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (open) {
      setModoForm(null);
      setCuentaEditando(null);
      cargar();
    }
  }, [open]);

  const abrirNuevo = () => {
    setForm(FORM_INICIAL);
    setCuentaEditando(null);
    setModoForm("nuevo");
  };

  const abrirEditar = (c) => {
    setCuentaEditando(c);
    setForm({
      nombre_banco: c.NombreBanco || "",
      numero_cuenta: c.NumeroCuenta || "",
      tipo_cuenta: c.TipoCuenta || "Corriente",
      tipo_moneda: c.TipoMoneda || "BOB",
      titular: c.Titular || "Shema Asociados S.R.L.",
    });
    setModoForm("editar");
  };

  const handleGuardar = async (e) => {
    e.preventDefault();
    if (!form.nombre_banco.trim() || !form.numero_cuenta.trim()) {
      toast.error("Ingrese el banco y el número de cuenta");
      return;
    }
    try {
      setGuardando(true);
      const payload = {
        nombre_banco: form.nombre_banco.trim(),
        numero_cuenta: form.numero_cuenta.trim(),
        tipo_cuenta: form.tipo_cuenta,
        tipo_moneda: form.tipo_moneda,
        titular: form.titular.trim() || "Shema Asociados S.R.L.",
        saldo_actual: cuentaEditando ? Number(cuentaEditando.SaldoActual || 0) : 0,
      };
      if (modoForm === "editar" && cuentaEditando) {
        await ActualizarCuentaBancaria(cuentaEditando.IdCuentaBancaria, payload);
        toast.success("Cuenta actualizada");
      } else {
        await CrearCuentaBancaria(payload);
        toast.success("Cuenta registrada");
      }
      invalidateContabilidad();
      setModoForm(null);
      setCuentaEditando(null);
      await cargar();
      if (onActualizado) onActualizado();
    } catch (err) {
      toast.error(err.message || "Error al guardar cuenta");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader className="border-b border-[var(--border-default)] pb-3">
          <DialogTitle>Cuentas Bancarias</DialogTitle>
        </DialogHeader>

        {modoForm ? (
          <form onSubmit={handleGuardar} className="space-y-3">
            <div>
              <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                Banco *
              </label>
              <Input
                required
                value={form.nombre_banco}
                onChange={(e) => setForm({ ...form, nombre_banco: e.target.value })}
                placeholder="Ej: Banco Unión, BNB, BMSC"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                  N° de Cuenta *
                </label>
                <Input
                  required
                  value={form.numero_cuenta}
                  onChange={(e) => setForm({ ...form, numero_cuenta: e.target.value })}
                  placeholder="Ej: 1000003429182"
                  className="font-mono"
                />
              </div>

              <SelectField
                etiqueta="Moneda"
                required
                value={form.tipo_moneda}
                onValueChange={(val) => setForm({ ...form, tipo_moneda: val })}
                opciones={[
                  { value: "BOB", label: "Bolivianos (Bs.)" },
                  { value: "USD", label: "Dólares ($us)" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                etiqueta="Tipo de Cuenta"
                value={form.tipo_cuenta}
                onValueChange={(val) => setForm({ ...form, tipo_cuenta: val })}
                opciones={[
                  { value: "Corriente", label: "Corriente" },
                  { value: "Ahorro", label: "Ahorro" },
                ]}
              />

              <div>
                <label className="text-[length:var(--fs-label)] font-semibold text-[var(--text-primary)] block mb-1">
                  Titular
                </label>
                <Input
                  value={form.titular}
                  onChange={(e) => setForm({ ...form, titular: e.target.value })}
                  placeholder="Shema Asociados S.R.L."
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModoForm(null)}>
                Volver
              </Button>
              <Button type="submit" variant="brand" disabled={guardando}>
                {guardando ? "Guardando..." : modoForm === "editar" ? "Guardar cambios" : "Registrar cuenta"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--fs-helper)] text-[var(--text-secondary)]">
                {cuentas.length} {cuentas.length === 1 ? "cuenta registrada" : "cuentas registradas"} para filtros y pagos
              </span>
              <Button type="button" variant="brand" size="sm" onClick={abrirNuevo}>
                <Plus className="h-3.5 w-3.5" />
                Agregar cuenta
              </Button>
            </div>

            {cargando ? (
              <SkeletonList rows={3} />
            ) : cuentas.length === 0 ? (
              <div className="py-6 text-center text-[length:var(--fs-control)] text-[var(--text-secondary)] border border-dashed border-[var(--border-default)] rounded-[var(--radius-card)]">
                No hay cuentas bancarias registradas.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-default)] rounded-[var(--radius-card)] max-h-72 overflow-y-auto">
                {cuentas.map((c) => (
                  <div
                    key={c.IdCuentaBancaria}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Building2 className="h-4 w-4 text-[var(--brand-text)] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[length:var(--fs-control)] font-semibold text-[var(--text-primary)] truncate">
                          {c.NombreBanco}{" "}
                          <span className="font-mono text-[length:var(--fs-badge)] text-[var(--text-secondary)] font-normal">
                            ({c.TipoMoneda || "BOB"})
                          </span>
                        </div>
                        <div className="text-[length:var(--fs-helper)] text-[var(--text-secondary)] font-mono truncate">
                          {c.TipoCuenta || "Corriente"} · {c.NumeroCuenta} · {c.Titular || "Shema Asociados S.R.L."}
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => abrirEditar(c)}
                      title="Editar cuenta"
                    >
                      <Edit className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cerrar
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
