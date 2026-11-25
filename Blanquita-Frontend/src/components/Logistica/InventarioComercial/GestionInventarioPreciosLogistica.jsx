import React, { useState, useEffect } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import TabPills from "@/components/common/TabPills";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { Boxes, Truck, Tag } from "lucide-react";
import GestionInventarioComercial from "@/components/Logistica/InventarioComercial/GestionInventarioComercial";
import InventarioCamionTab from "@/components/Logistica/Reparto/InventarioCamionTab";
import TablaPrecios from "@/components/Logistica/Precios/TablaPrecios";

export default function GestionInventarioPreciosLogistica({ usuario = null, vistaInicial = "almacen" }) {
  const {
    sucursal,
    setSucursal,
    sucursalesPermitidas,
    esMultisede,
  } = usePaginaSucursal({
    usuario,
    permiteTodas: false,
  });

  const [vistaActiva, setVistaActiva] = useState(vistaInicial);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam && ["almacen", "camiones", "precios"].includes(tabParam)) {
        setVistaActiva(tabParam);
      }
    }
  }, []);

  return (
    <div className="w-full space-y-4">
      {/* Encabezado Unificado del Hub */}
      <PageHeader
        title="Control de Stock & Precios"
        subtitle="Gestión unificada de existencias en galpón, inventario a bordo de camiones y tarifas vigentes para distribución."
        branchFilter={
          <BranchFilter
            sucursal={sucursal}
            onChange={setSucursal}
            sucursales={sucursalesPermitidas}
            esMultisede={esMultisede}
            permiteTodas={false}
          />
        }
      />

      {/* Selector de Pestañas Estandarizado */}
      <TabPills
        tabs={[
          { id: "almacen", label: "Stock en Galpón / Almacén", icon: Boxes },
          { id: "camiones", label: "Stock a Bordo de Camiones", icon: Truck },
          { id: "precios", label: "Lista Oficial de Precios", icon: Tag },
        ]}
        tabActiva={vistaActiva}
        alCambiarTab={setVistaActiva}
      />

      {/* Contenido de la Pestaña Activa */}
      {vistaActiva === "almacen" && (
        <GestionInventarioComercial usuario={usuario} ocultarHeader={true} />
      )}

      {vistaActiva === "camiones" && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-2xs">
          <InventarioCamionTab usuario={usuario} />
        </div>
      )}

      {vistaActiva === "precios" && (
        <TablaPrecios usuario={usuario} ocultarHeader={true} />
      )}
    </div>
  );
}
