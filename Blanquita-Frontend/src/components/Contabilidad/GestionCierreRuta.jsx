import React from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { ShieldCheck } from "lucide-react";
import CierreTurnoChoferComponent from "@/components/Logistica/Reparto/CierreTurnoChofer";

export default function GestionCierreRuta({ usuario }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title="Cierre y Rendición de Rutas"
        subtitle="Liquidación financiera de jornadas de reparto, arqueo de valores, verificación de mermas y recepción de saldo."
        icono={ShieldCheck}
        branchFilter={
          <BranchFilter
            sucursalSeleccionada={sucursal}
            alCambiarSucursal={setSucursal}
            sucursalesPermitidas={sucursalesPermitidas}
            esMultisede={esMultisede}
          />
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded bg-[#F0FDF4] dark:bg-[#052E16] border border-[#86EFAC] dark:border-[#166534] text-[#15803D] dark:text-[#4ADE80] flex items-center justify-center shrink-0">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Liquidación Contable de Repartidores
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Seleccione el repartidor para conciliar el stock entregado vs devuelto y registrar los importes recaudados.
              </p>
            </div>
          </div>
        </div>

        <CierreTurnoChoferComponent usuario={usuario} />
      </div>
    </div>
  );
}
