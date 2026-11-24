import React from "react";

/**
 * KpiGrid: Contenedor responsivo para cuadrículas de métricas KPI.
 * @param {React.ReactNode} children
 * @param {2|3|4|5} [columnas=4]
 * @param {string} [className]
 */
export default function KpiGrid({ children, columnas = 4, className = "" }) {
  const colClasses = {
    2: "grid-cols-1 sm:grid-cols-2",
    3: "grid-cols-1 sm:grid-cols-3",
    4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
    5: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5",
  };

  return (
    <div className={`grid gap-3 ${colClasses[columnas] || colClasses[4]} ${className}`}>
      {children}
    </div>
  );
}
