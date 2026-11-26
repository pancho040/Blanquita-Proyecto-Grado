import React, { useState } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { Clock, ShieldCheck, Truck, CheckCircle2 } from "lucide-react";
import CierreTurnoChoferComponent from "@/components/Logistica/Reparto/CierreTurnoChofer";

export default function GestionCierreRuta({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    cargando: cargandoAlcance,
    nombreSucursalActual,
    esMultisede
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  const [cierreCompletado, setCierreCompletado] = useState(false);

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title="Cierre y Rendición de Rutas"
        subtitle="Liquidación financiera de jornadas de reparto, arqueo de valores, verificación de mermas y recepción de saldo."
        branchFilter={
          <BranchFilter
            sucursalSeleccionada={sucursal}
            alCambiarSucursal={setSucursal}
            sucursalesPermitidas={sucursalesPermitidas}
            esMultisede={esMultisede}
          />
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-sm">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3 mb-5">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-emerald-600 flex items-center justify-center font-bold">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Liquidación Contable de Repartidores
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Seleccione el repartidor para conciliar el stock entregado vs devuelto y registrar los importes recaudados.
              </p>
            </div>
          </div>
        </div>

        <CierreTurnoChoferComponent
          usuario={usuario}
          alCompletar={() => {
            setCierreCompletado(true);
          }}
        />
      </div>
    </div>
  );
}
