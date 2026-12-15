import React from "react";
import HubInventarioPrecios from "@/components/Logistica/InventarioComercial/HubInventarioPrecios";

export default function GestionInventarioPreciosContabilidad({ usuario = null, vistaInicial = "camiones" }) {
  const tabInicial = vistaInicial === "precios" ? "precios" : "camiones";
  return (
    <HubInventarioPrecios
      usuario={usuario}
      vistaInicial={tabInicial}
      title="Camiones y Precios"
      subtitle="Existencias a bordo de camiones de reparto y lista oficial de precios por sucursal."
      tabsPermitidos={["camiones", "precios"]}
    />
  );
}
