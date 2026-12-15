import React from "react";
import HubInventarioPrecios from "@/components/Logistica/InventarioComercial/HubInventarioPrecios";

export default function GestionInventarioPreciosLogistica({ usuario = null, vistaInicial = "almacen" }) {
  return (
    <HubInventarioPrecios
      usuario={usuario}
      vistaInicial={vistaInicial}
      title="Almacén"
      subtitle="Control de existencias, lotes y movimientos en galpón y almacén comercial."
      tabsPermitidos={["almacen"]}
    />
  );
}
