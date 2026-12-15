import React, { useState, useEffect } from "react";
import PageHeader from "@/components/common/PageHeader";
import BranchFilter from "@/components/common/BranchFilter";
import TabPills from "@/components/common/TabPills";
import { usePaginaSucursal } from "@/hooks/usePaginaSucursal";
import { Boxes, Truck, Tag } from "lucide-react";
import GestionInventarioComercial from "@/components/Logistica/InventarioComercial/GestionInventarioComercial";
import InventarioCamionTab from "@/components/Logistica/Reparto/InventarioCamionTab";
import TablaPrecios from "@/components/Logistica/Precios/TablaPrecios";

const TODOS_LOS_TABS = [
  { id: "almacen", label: "Stock en Galpón / Almacén", icon: Boxes },
  { id: "camiones", label: "Stock a Bordo de Camiones", icon: Truck },
  { id: "precios", label: "Lista Oficial de Precios", icon: Tag },
];

export default function HubInventarioPrecios({
  usuario = null,
  vistaInicial = "almacen",
  title = "Inventario & Precios",
  subtitle = "Gestión unificada de existencias en galpón, inventario a bordo de camiones y tarifas vigentes.",
  tabsPermitidos = ["almacen", "camiones", "precios"],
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

  const tabsVisibles = TODOS_LOS_TABS.filter((t) => tabsPermitidos.includes(t.id));
  const tabInicialValida = tabsPermitidos.includes(vistaInicial)
    ? vistaInicial
    : tabsVisibles[0]?.id || "almacen";

  const [vistaActiva, setVistaActiva] = useState(tabInicialValida);

  useEffect(() => {
    if (!tabsPermitidos.includes(vistaActiva)) {
      setVistaActiva(tabInicialValida);
    }
  }, [tabsPermitidos, tabInicialValida, vistaActiva]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      if (tabParam && tabsPermitidos.includes(tabParam)) {
        setVistaActiva(tabParam);
      }
    }
  }, [tabsPermitidos]);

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

      {tabsVisibles.length > 1 && (
        <TabPills
          tabs={tabsVisibles}
          tabActiva={vistaActiva}
          alCambiarTab={setVistaActiva}
        />
      )}

      {vistaActiva === "almacen" && tabsPermitidos.includes("almacen") && (
        <GestionInventarioComercial usuario={usuario} ocultarHeader={true} />
      )}

      {vistaActiva === "camiones" && tabsPermitidos.includes("camiones") && (
        <InventarioCamionTab usuario={usuario} sucursalProp={sucursal} />
      )}

      {vistaActiva === "precios" && tabsPermitidos.includes("precios") && (
        <TablaPrecios usuario={usuario} ocultarHeader={true} />
      )}
    </div>
  );
}
