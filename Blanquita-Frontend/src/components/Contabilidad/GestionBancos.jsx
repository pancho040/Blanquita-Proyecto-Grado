import React, { useState, useEffect } from "react";
import {
  Landmark,
  PlusCircle,
  Building2,
  Edit,
  DollarSign,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PageHeader,
  KpiCard,
  KpiGrid,
  SelectField,
  PaginacionTabla,
} from "@/components/common";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ObtenerCuentasBancarias,
  CrearCuentaBancaria,
  ActualizarCuentaBancaria,
  ObtenerMovimientosCaja,
} from "@/services/Contabilidad/tesoreriaService";
import { cache, invalidateContabilidad } from "@/lib/cacheService";
import { esUsuarioGeneral } from "@/lib/sucursalContext";
import AvisoAccesoCorporativo from "@/components/common/AvisoAccesoCorporativo";

export default function GestionBancos({ usuario }) {
  const esMulti = esUsuarioGeneral(usuario) || Boolean(usuario?.IsAdmin || usuario?.is_admin);

  const [bancos, setBancos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [bancoSeleccionado, setBancoSeleccionado] = useState(null);
  const [movimientosBanco, setMovimientosBanco] = useState([]);
  const [cargandoMovs, setCargandoMovs] = useState(false);

  // Paginación de movimientos de la cuenta
  const [paginaMovs, setPaginaMovs] = useState(1);
  const [limiteMovs, setLimiteMovs] = useState(25);
  const [totalMovs, setTotalMovs] = useState(0);
  const [totalPaginasMovs, setTotalPaginasMovs] = useState(1);

  // Modales
  const [modalNuevoOpen, setModalNuevoOpen] = useState(false);
  const [modalEditarOpen, setModalEditarOpen] = useState(false);

  // Formulario
  const [formBanco, setFormBanco] = useState({
    nombre_banco: "",
    numero_cuenta: "",
    tipo_cuenta: "Corriente",
    tipo_moneda: "BOB",
    titular: "Shema Asociados S.R.L.",
    saldo_actual: "0",
  });
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!esMulti) {
      setCargando(false);
      return;
    }
    cargarBancos();
  }, [esMulti]);

  if (!esMulti) {
    return <AvisoAccesoCorporativo modulo="Tesorería y Gestión de Cuentas Bancarias" usuario={usuario} />;
  }

  const cargarBancos = async (forzar = false) => {
    try {
      if (!forzar) {
        const cached = cache.get("contabilidad:cuentasBancarias");
        if (cached) {
          setBancos(cached);
          setCargando(false);
          if (cached.length > 0 && !bancoSeleccionado) {
            seleccionarBanco(cached[0], 1);
          }
          return;
        }
      }

      setCargando(true);
      const data = await ObtenerCuentasBancarias(false);
      const lista = Array.isArray(data) ? data : (data?.items || []);
      setBancos(lista);
      cache.set("contabilidad:cuentasBancarias", lista, 300);

      if (lista.length > 0 && !bancoSeleccionado) {
        seleccionarBanco(lista[0], 1);
      }
    } catch (err) {
      toast.error("Error al cargar cuentas bancarias: " + err.message);
    } finally {
      setCargando(false);
    }
  };

  const seleccionarBanco = async (banco, pag = 1) => {
    setBancoSeleccionado(banco);
    try {
      setCargandoMovs(true);
      const res = await ObtenerMovimientosCaja({
        idCuentaBancaria: banco.IdCuentaBancaria,
        page: pag,
        limit: limiteMovs,
      });
      const items = Array.isArray(res) ? res : (res?.items || []);
      setMovimientosBanco(items);
      setTotalMovs(res?.total != null ? res.total : items.length);
      setTotalPaginasMovs(res?.total_paginas || 1);
      setPaginaMovs(pag);
    } catch (err) {
      toast.error("Error al cargar movimientos del banco: " + err.message);
    } finally {
      setCargandoMovs(false);
    }
  };

  const handleCrearBanco = async (e) => {
    e.preventDefault();
    if (!formBanco.nombre_banco.trim() || !formBanco.numero_cuenta.trim()) {
      toast.error("Complete el nombre del banco y número de cuenta");
      return;
    }

    try {
      setGuardando(true);
      await CrearCuentaBancaria({
        nombre_banco: formBanco.nombre_banco.trim(),
        numero_cuenta: formBanco.numero_cuenta.trim(),
        tipo_cuenta: formBanco.tipo_cuenta,
        tipo_moneda: formBanco.tipo_moneda,
        titular: formBanco.titular.trim() || "Shema Asociados S.R.L.",
        saldo_actual: parseFloat(formBanco.saldo_actual) || 0,
      });

      toast.success("¡Cuenta bancaria registrada exitosamente!");
      invalidateContabilidad();
      setModalNuevoOpen(false);
      setFormBanco({
        nombre_banco: "",
        numero_cuenta: "",
        tipo_cuenta: "Corriente",
        tipo_moneda: "BOB",
        titular: "Shema Asociados S.R.L.",
        saldo_actual: "0",
      });
      await cargarBancos(true);
    } catch (err) {
      toast.error(err.message || "Error al crear cuenta bancaria");
    } finally {
      setGuardando(false);
    }
  };

  const handleEditarBanco = async (e) => {
    e.preventDefault();
    if (!bancoSeleccionado) return;

    try {
      setGuardando(true);
      await ActualizarCuentaBancaria(bancoSeleccionado.IdCuentaBancaria, {
        nombre_banco: formBanco.nombre_banco.trim(),
        numero_cuenta: formBanco.numero_cuenta.trim(),
        tipo_cuenta: formBanco.tipo_cuenta,
        tipo_moneda: formBanco.tipo_moneda,
        titular: formBanco.titular.trim(),
        saldo_actual: parseFloat(formBanco.saldo_actual) || 0,
      });

      toast.success("Cuenta bancaria actualizada");
      invalidateContabilidad();
      setModalEditarOpen(false);
      await cargarBancos(true);
    } catch (err) {
      toast.error(err.message || "Error al actualizar");
    } finally {
      setGuardando(false);
    }
  };

  const abrirEditar = (b) => {
    setFormBanco({
      nombre_banco: b.NombreBanco,
      numero_cuenta: b.NumeroCuenta,
      tipo_cuenta: b.TipoCuenta || "Corriente",
      tipo_moneda: b.TipoMoneda || "BOB",
      titular: b.Titular || "Shema Asociados S.R.L.",
      saldo_actual: b.SaldoActual.toString(),
    });
    setModalEditarOpen(true);
  };

  // Calcular saldo total en BOB y USD
  const totalBOB = bancos
    .filter((b) => b.TipoMoneda === "BOB")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  const totalUSD = bancos
    .filter((b) => b.TipoMoneda === "USD")
    .reduce((acc, b) => acc + (parseFloat(b.SaldoActual) || 0), 0);

  return (
    <div className="w-full space-y-4">
      <PageHeader
        titulo="Cuentas Bancarias y Conciliación"
        subtitulo="Control de saldos, cuentas corrientes y movimientos bancarios de Papelera Blanquita"
        icono={Landmark}
        mostrarFiltro={false}
      >
        <Button
          type="button"
          variant="brand"
          onClick={() => setModalNuevoOpen(true)}
          className="flex items-center gap-1.5 font-medium"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Nueva Cuenta
        </Button>
      </PageHeader>

      {/* Resumen de Fondos */}
      <KpiGrid columnas={3}>
        <KpiCard
          titulo="Disponibilidad en Bolivianos (BOB)"
          valor={cargando ? "---" : `Bs. ${totalBOB.toLocaleString("es-BO", { minimumFractionDigits: 2 })}`}
          icon={Landmark}
          variant="brand"
          subtexto="Consolidado en cuentas nacionales"
        />
        <KpiCard
          titulo="Disponibilidad en Dólares (USD)"
          valor={cargando ? "---" : `$us. ${totalUSD.toLocaleString("es-BO", { minimumFractionDigits: 2 })}`}
          icon={DollarSign}
          variant="emerald"
          subtexto="Cuentas en moneda extranjera"
        />
        <KpiCard
          titulo="Total Cuentas Activas"
          valor={`${(bancos || []).filter((b) => b?.Activo).length} de ${(bancos || []).length}`}
          icon={Building2}
          variant="default"
          subtexto="Banco Unión, BNB, BMSC y operativas"
        />
      </KpiGrid>

      {/* Grid de Tarjetas Bancarias */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(bancos || []).map((b) => {
          const esUnion = b.NombreBanco.toLowerCase().includes("unión") || b.NombreBanco.toLowerCase().includes("union");
          const esBnb = b.NombreBanco.toLowerCase().includes("bnb");
          const esSeleccionado = bancoSeleccionado?.IdCuentaBancaria === b.IdCuentaBancaria;

          return (
            <div
              key={b.IdCuentaBancaria}
              onClick={() => seleccionarBanco(b, 1)}
              className={`cursor-pointer rounded p-4 transition-colors relative border ${
                esSeleccionado
                  ? "border-[#1C96C5] bg-[#F0F9FF] dark:bg-[#082F49] dark:border-[#38BDF8]"
                  : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900"
              }`}
            >
              {/* Encabezado Tarjeta */}
              <div className="flex justify-between items-start">
                <div className="flex items-center gap-2">
                  <Building2
                    className={`h-4 w-4 ${
                      esUnion
                        ? "text-[#157A9E] dark:text-[#38BDF8]"
                        : esBnb
                          ? "text-[#15803D] dark:text-[#4ADE80]"
                          : "text-[#1C96C5] dark:text-[#38BDF8]"
                    }`}
                  />
                  <div>
                    <h3 className="font-bold text-xs text-slate-900 dark:text-slate-100">{b.NombreBanco}</h3>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">{b.TipoCuenta}</span>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-bold border ${
                    b.TipoMoneda === "USD"
                      ? "bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]"
                      : "bg-[#F0F9FF] dark:bg-[#082F49] text-[#0369A1] dark:text-[#38BDF8] border-[#BAE6FD] dark:border-[#075985]"
                  }`}
                >
                  {b.TipoMoneda}
                </span>
              </div>

              {/* Número de Cuenta y Titular */}
              <div className="mt-3 text-xs font-mono font-medium text-slate-800 dark:text-slate-200 tracking-wide">
                {b.NumeroCuenta}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">{b.Titular}</div>

              {/* Saldo y Acción */}
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex justify-between items-end">
                <div>
                  <span className="text-[10px] uppercase font-semibold text-slate-600 dark:text-slate-400 block">Saldo Actual</span>
                  <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {b.TipoMoneda === "USD" ? "$us. " : "Bs. "}
                    {Number(b.SaldoActual || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                  </span>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    abrirEditar(b);
                  }}
                  className="h-7 w-7 p-0 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded"
                  title="Editar cuenta"
                >
                  <Edit className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Historial de Movimientos de la Cuenta Seleccionada */}
      {bancoSeleccionado && (
        <div className="bg-white dark:bg-slate-900 rounded border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex justify-between items-center">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              <h2 className="font-bold text-xs text-slate-900 dark:text-slate-100">
                Movimientos: {bancoSeleccionado.NombreBanco} ({bancoSeleccionado.NumeroCuenta})
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
              Total {totalMovs} transacciones
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 text-xs uppercase font-semibold tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 text-center">Fecha</th>
                  <th className="py-2 px-3">N° Comprobante</th>
                  <th className="py-2 px-3">Categoría</th>
                  <th className="py-2 px-3">Beneficiario / Glosa</th>
                  <th className="py-2 px-3 text-center">Tipo</th>
                  <th className="py-2 px-3 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cargandoMovs ? (
                  <tr>
                    <td colSpan="6" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                      Cargando movimientos bancarios...
                    </td>
                  </tr>
                ) : movimientosBanco.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-6 text-center text-xs text-slate-600 dark:text-slate-400 font-mono">
                      No se registran movimientos asociados a esta cuenta bancaria.
                    </td>
                  </tr>
                ) : (
                  movimientosBanco.map((m) => (
                    <tr key={m.IdMovimiento} className="hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors">
                      <td className="py-2 px-3 text-center font-mono text-slate-600 dark:text-slate-400">
                        {m.FechaMovimiento ? new Date(m.FechaMovimiento).toLocaleDateString("es-BO") : "-"}
                      </td>
                      <td className="py-2 px-3 font-mono font-medium text-slate-800 dark:text-slate-200">
                        {m.NumeroComprobante || `MOV-${m.IdMovimiento}`}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">
                        {m.NombreCategoria || "General"}
                      </td>
                      <td className="py-2 px-3 max-w-xs truncate text-slate-600 dark:text-slate-400" title={m.Glosa}>
                        {m.Beneficiario ? <strong className="text-slate-800 dark:text-slate-200">{m.Beneficiario} - </strong> : null}
                        {m.Glosa}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                            m.Tipo === "Ingreso"
                              ? "bg-[#F0FDF4] dark:bg-[#052E16] text-[#15803D] dark:text-[#4ADE80] border-[#86EFAC] dark:border-[#166534]"
                              : "bg-[#FEF2F2] dark:bg-[#450A0A] text-[#B91C1C] dark:text-[#F87171] border-[#FCA5A5] dark:border-[#991B1B]"
                          }`}
                        >
                          {m.Tipo === "Ingreso" ? "+ Ingreso" : "- Egreso"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                        <span className={m.Tipo === "Ingreso" ? "text-[#15803D] dark:text-[#4ADE80]" : "text-[#B91C1C] dark:text-[#F87171]"}>
                          Bs. {Number(m.Monto || 0).toLocaleString("es-BO", { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Paginación Estandarizada de Movimientos */}
          <PaginacionTabla
            paginaActual={paginaMovs}
            totalPaginas={totalPaginasMovs}
            totalItems={totalMovs}
            pageSize={limiteMovs}
            indiceInicio={movimientosBanco.length > 0 ? (paginaMovs - 1) * limiteMovs + 1 : 0}
            indiceFin={Math.min(paginaMovs * limiteMovs, totalMovs)}
            puedeRetroceder={paginaMovs > 1}
            puedeAvanzar={paginaMovs < totalPaginasMovs}
            cambiarPagina={(p) => seleccionarBanco(bancoSeleccionado, p)}
            cambiarPageSize={(nuevo) => {
              setLimiteMovs(nuevo);
              seleccionarBanco(bancoSeleccionado, 1);
            }}
            opcionesPageSize={[10, 25, 50, 100]}
          />
        </div>
      )}

      {/* MODAL NUEVA CUENTA */}
      {modalNuevoOpen && (
      <Dialog open={modalNuevoOpen} onOpenChange={setModalNuevoOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Landmark className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Registrar Cuenta Bancaria
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCrearBanco} className="space-y-3 pt-2">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Entidad Financiera / Banco *
              </label>
              <Input
                required
                value={formBanco.nombre_banco}
                onChange={(e) => setFormBanco({ ...formBanco, nombre_banco: e.target.value })}
                placeholder="Ej: Banco Unión S.A."
                className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  N° de Cuenta *
                </label>
                <Input
                  required
                  value={formBanco.numero_cuenta}
                  onChange={(e) => setFormBanco({ ...formBanco, numero_cuenta: e.target.value })}
                  placeholder="Ej: 1000003429182"
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>

              <SelectField
                etiqueta="Moneda"
                required
                value={formBanco.tipo_moneda}
                onValueChange={(val) => setFormBanco({ ...formBanco, tipo_moneda: val })}
                selectClassName="h-8"
                opciones={[
                  { value: "BOB", label: "Bolivianos (Bs)" },
                  { value: "USD", label: "Dólares ($)" },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SelectField
                etiqueta="Tipo de Cuenta"
                value={formBanco.tipo_cuenta}
                onValueChange={(val) => setFormBanco({ ...formBanco, tipo_cuenta: val })}
                selectClassName="h-8"
                opciones={[
                  { value: "Corriente", label: "Corriente" },
                  { value: "Ahorro", label: "Ahorro" },
                  { value: "Efectivo", label: "Efectivo" },
                ]}
              />

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Saldo Inicial
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={formBanco.saldo_actual}
                  onChange={(e) => setFormBanco({ ...formBanco, saldo_actual: e.target.value })}
                  placeholder="0.00"
                  className="h-8 font-mono tabular-nums text-right text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Titular de la Cuenta
              </label>
              <Input
                value={formBanco.titular}
                onChange={(e) => setFormBanco({ ...formBanco, titular: e.target.value })}
                placeholder="Shema Asociados S.R.L."
                className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalNuevoOpen(false)}
                className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={guardando}
                className="h-8 px-3 rounded text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium border-0"
              >
                {guardando ? "Guardando..." : "Guardar Cuenta"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}

      {/* MODAL EDITAR CUENTA */}
      {modalEditarOpen && (
      <Dialog open={modalEditarOpen} onOpenChange={setModalEditarOpen}>
        <DialogContent className="w-full sm:max-w-2xl p-5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
          <DialogHeader className="pb-2 border-b border-slate-200 dark:border-slate-800">
            <DialogTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Edit className="h-4 w-4 text-[#1C96C5] dark:text-[#38BDF8]" />
              Actualizar Cuenta Bancaria
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleEditarBanco} className="space-y-3 pt-2">
            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Entidad Financiera *
              </label>
              <Input
                required
                value={formBanco.nombre_banco}
                onChange={(e) => setFormBanco({ ...formBanco, nombre_banco: e.target.value })}
                className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  N° de Cuenta *
                </label>
                <Input
                  required
                  value={formBanco.numero_cuenta}
                  onChange={(e) => setFormBanco({ ...formBanco, numero_cuenta: e.target.value })}
                  className="h-8 text-xs rounded border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  Saldo Actual
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={formBanco.saldo_actual}
                  onChange={(e) => setFormBanco({ ...formBanco, saldo_actual: e.target.value })}
                  className="h-8 font-mono tabular-nums text-right text-xs rounded border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                Titular
              </label>
              <Input
                value={formBanco.titular}
                onChange={(e) => setFormBanco({ ...formBanco, titular: e.target.value })}
                className="h-8 text-xs rounded border-slate-300 dark:border-slate-700"
              />
            </div>

            <DialogFooter className="gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalEditarOpen(false)}
                className="h-8 px-3 rounded text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={guardando}
                className="h-8 px-3 rounded text-xs bg-[#1C96C5] hover:bg-[#157A9E] text-white font-medium border-0"
              >
                {guardando ? "Actualizando..." : "Guardar Cambios"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}

