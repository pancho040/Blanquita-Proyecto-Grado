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
    cargando: cargandoAlcance,
    esMultisede
  } = usePaginaSucursal({
    usuario,
    permiteTodas: true,
  });

  return (
    <div className="w-full space-y-4">
      <PageHeader
        title="Stock en Camión de Repartidores"
        subtitle="Auditoría de inventario físico a bordo por vehículo y chofer asignado para venta y cobranza móvil."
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
        <InventarioCamionTab usuario={usuario} />
      </div>
    </div>
  );
}
