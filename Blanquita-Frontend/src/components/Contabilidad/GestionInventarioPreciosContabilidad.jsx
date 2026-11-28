import React from "react";
import HubInventarioPrecios from "@/components/Logistica/InventarioComercial/HubInventarioPrecios";

export default function GestionInventarioPreciosContabilidad({ usuario = null, vistaInicial = "almacen" }) {
  return (
    <HubInventarioPrecios
      usuario={usuario}
      vistaInicial={vistaInicial}
      title="Inventario & Precios"
      subtitle="Auditoría patrimonial de stock en galpón, existencias móviles en camiones y control de precios de venta."
    />
  );
}
