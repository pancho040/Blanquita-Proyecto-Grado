import React from "react";
import HubInventarioPrecios from "@/components/Logistica/InventarioComercial/HubInventarioPrecios";

export default function GestionInventarioPreciosLogistica({ usuario = null, vistaInicial = "almacen" }) {
  return (
    <HubInventarioPrecios
      usuario={usuario}
      vistaInicial={vistaInicial}
      title="Control de Stock & Precios"
      subtitle="Gestión unificada de existencias en galpón, inventario a bordo de camiones y tarifas vigentes para distribución."
    />
  );
}
