import React, { useState, useEffect } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import TabPills from "@/components/common/TabPills";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { Boxes, Truck, Tag } from "lucide-react";
import GestionInventarioComercial from "@/components/Logistica/InventarioComercial/GestionInventarioComercial";
import InventarioCamionTab from "@/components/Logistica/Reparto/InventarioCamionTab";
import TablaPrecios from "@/components/Logistica/Precios/TablaPrecios";

export default function HubInventarioPrecios({
  usuario = null,
  vistaInicial = "almacen",
  title = "Inventario & Precios",
  subtitle = "Gestión unificada de existencias en galpón, inventario a bordo de camiones y tarifas vigentes.",
}) {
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
      <PageHeader
        title={title}
        subtitle={subtitle}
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

      <TabPills
        tabs={[
          { id: "almacen", label: "Stock en Galpón / Almacén", icon: Boxes },
          { id: "camiones", label: "Stock a Bordo de Camiones", icon: Truck },
          { id: "precios", label: "Lista Oficial de Precios", icon: Tag },
        ]}
        tabActiva={vistaActiva}
        alCambiarTab={setVistaActiva}
      />

      {vistaActiva === "almacen" && (
        <GestionInventarioComercial usuario={usuario} ocultarHeader={true} />
      )}

      {vistaActiva === "camiones" && (
        <InventarioCamionTab usuario={usuario} sucursalProp={sucursal} />
      )}

      {vistaActiva === "precios" && (
        <TablaPrecios usuario={usuario} ocultarHeader={true} />
      )}
    </div>
  );
}
