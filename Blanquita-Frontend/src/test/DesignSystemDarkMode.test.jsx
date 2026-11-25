import React from "react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import InicioSupervisor from "@/components/Logistica/InicioSupervisor";
import SideBar from "@/components/layout/SideBar";
import NavBar from "@/components/layout/NavBar";
import Login from "@/components/Usuario/Login";
import PerfilUnificado from "@/components/Usuario/PerfilUnificado";
import GestionRoles from "@/components/Admin/Roles/GestionRoles";
import GestionBancos from "@/components/Contabilidad/GestionBancos";
import GestionImportacion from "@/components/Contabilidad/GestionImportacion";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  PageHeader,
  BranchFilter,
  BarraFiltros,
  FilterSelect,
  FilterDateInput,
  TabPills,
  KpiCard,
  SectionCard,
  ActionButton,
  RefreshButton,
  StatusBadge,
} from "@/components/common";
import LogisticaKpiCard from "@/components/Logistica/Common/KpiCard";
import { Landmark, Radio, Route } from "lucide-react";

vi.mock("@/stores/branchStore", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useBranch: () => ({
      esMultisede: true,
      puedeVerTodas: true,
      sucursalActiva: "1",
      sucursalesPermitidas: [
        { id: 1, nombre: "Sucursal Central Sucre" },
        { id: 2, nombre: "Sucursal Potosí" },
      ],
      cambiarSucursal: vi.fn(),
    }),
  };
});

describe("Design System unificado y soporte de Modo Oscuro", () => {
  beforeEach(() => {
    document.documentElement.classList.add("dark");
  });

  it("Logistica/Common/KpiCard está unificado con common/KpiCard y tiene clases dark:", () => {
    expect(LogisticaKpiCard).toBe(KpiCard);
    const { container } = render(
      <KpiCard titulo="Total Caja" valor="Bs. 1,250.00" variant="sky" subtexto="Al cierre" />
    );
    expect(container.firstChild.className).toContain("dark:bg-slate-900");
    expect(screen.getByText("Total Caja")).toBeTruthy();
  });

  it("PageHeader y BranchFilter aceptan props sucursal/onChange y tienen clases dark:", async () => {
    const onChange = vi.fn();
    const { container } = render(
      <PageHeader
        titulo="Rastreo en Vivo"
        subtitulo="Telemetría"
        icono={Landmark}
        branchFilter={
          <BranchFilter
            sucursal="1"
            onChange={onChange}
            esMultisede={true}
            sucursales={[
              { id: 1, nombre: "Sucursal Central Sucre" },
              { id: 2, nombre: "Sucursal Potosí" },
            ]}
          />
        }
      >
        <RefreshButton onClick={vi.fn()} />
        <ActionButton variant="brand">Acción</ActionButton>
      </PageHeader>
    );
    expect(container.querySelector("header").className).toContain("dark:border-slate-800");
    const select = await screen.findByLabelText("Seleccionar sucursal");
    fireEvent.change(select, { target: { value: "2" } });
    expect(onChange).toHaveBeenCalledWith("2");
  });

  it("TabPills variant='bar' renderiza barra segmentada estandarizada con dark:", () => {
    const alCambiarTab = vi.fn();
    const { container } = render(
      <TabPills
        variant="bar"
        tabActiva="vivo"
        alCambiarTab={alCambiarTab}
        tabs={[
          { id: "vivo", label: "En vivo", icon: Radio, dot: true },
          { id: "planificacion", label: "Planificación", icon: Route },
        ]}
        rightContent={<span>Vista: Telemetría</span>}
      />
    );
    expect(container.firstChild.className).toContain("dark:bg-slate-900");
    fireEvent.click(screen.getByText("Planificación"));
    expect(alCambiarTab).toHaveBeenCalledWith("planificacion");
  });

  it("BarraFiltros, FilterSelect, FilterDateInput, SectionCard y StatusBadge soportan dark:", () => {
    const { container } = render(
      <SectionCard titulo="Resumen" subtitulo="Detalle">
        <BarraFiltros
          busqueda=""
          alCambiarBusqueda={vi.fn()}
          filtros={
            <>
              <FilterSelect
                value="1"
                onChange={vi.fn()}
                options={[{ value: "1", label: "Sucre" }]}
              />
              <FilterDateInput value="2026-11-25" onChange={vi.fn()} />
            </>
          }
        />
        <StatusBadge estado="APROBADO" />
      </SectionCard>
    );
    expect(container.querySelector("section").className).toContain("dark:bg-slate-900");
    expect(screen.getByText("APROBADO").parentElement.className).toContain("dark:bg-emerald-950/60");
  });

  it("SSR renderToString de InicioSupervisor, SideBar, NavBar, Login y pantallas refactorizadas funciona sin Element type is invalid", () => {
    const usuario = { IdUsuario: 1, IdRol: 5, IsAdmin: false, PrimerNombre: "Test", ApellidoPaterno: "User" };
    const usuarioPlantaCustom = {
      ...usuario,
      personalizado: true,
      permisosPersonalizados: {
        logistica: { ver: true, partes: { inicio: true } },
        produccion: { accesoTotal: true, ver: true, partes: { "bobina-papel/inventario": true } },
      },
    };
    expect(() => renderToString(<Login />)).not.toThrow();
    expect(() => renderToString(<SideBar idRol={5} esAdmin={false} usuario={usuarioPlantaCustom} rutaInicial="/encargado/bobina-papel/inventario" gruposIniciales={{ "Planta & Producción": true }} />)).not.toThrow();
    expect(() => renderToString(<NavBar idRol={5} esAdmin={false} usuario={usuarioPlantaCustom} rutaInicial="/encargado/bobina-papel/inventario" />)).not.toThrow();
    expect(() => renderToString(<SideBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/supervisor/inicio" />)).not.toThrow();
    expect(() => renderToString(<NavBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/supervisor/inicio" />)).not.toThrow();
    expect(() => renderToString(<InicioSupervisor usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<PerfilUnificado usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionRoles usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionBancos usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionImportacion usuario={usuario} />)).not.toThrow();
  });
});
