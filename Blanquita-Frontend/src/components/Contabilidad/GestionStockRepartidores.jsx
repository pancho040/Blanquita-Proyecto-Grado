import React from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { Truck } from "lucide-react";
import InventarioCamionTab from "@/components/Logistica/Reparto/InventarioCamionTab";

export default function GestionStockRepartidores({ usuario }) {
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
        title="Stock en Camión de Repartidores"
        icono={Truck}
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas}
            esMultisede={esMultisede}
            permiteTodas={true}
          />
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded p-4">
        <InventarioCamionTab usuario={usuario} sucursalProp={sucursal} />
      </div>
    </div>
  );
}
