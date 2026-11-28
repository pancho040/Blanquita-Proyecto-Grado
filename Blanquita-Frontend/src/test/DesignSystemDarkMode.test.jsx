import React from "react";
import fs from "node:fs";
import path from "node:path";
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
import { Badge } from "@/components/ui/badge";
import { useTheme } from "@/stores/themeStore";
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
  DataTable,
  SelectField,
  ConfirmDialog,
  FileUploadField,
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

function listarArchivosRecursivo(dir) {
  const resultados = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      resultados.push(...listarArchivosRecursivo(full));
    } else if (/\.(jsx?|tsx?)$/.test(entry.name)) {
      resultados.push(full);
    }
  }
  return resultados;
}

describe("Design System unificado y soporte de Modo Oscuro", () => {
  beforeEach(() => {
    localStorage.clear();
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

  it("ui/badge soporta modo oscuro WCAG AA en todas sus variantes sin outline blanco-sobre-blanco ni ghost roto", () => {
    const variantes = [
      "default",
      "secondary",
      "destructive",
      "outline",
      "success",
      "warning",
      "info",
      "brand",
      "ghost",
      "link",
    ];
    const { getByText } = render(
      <div>
        {variantes.map((v) => (
          <Badge key={v} variant={v}>
            badge-{v}
          </Badge>
        ))}
      </div>
    );

    const outlineCls = getByText("badge-outline").className;
    expect(outlineCls).toContain("dark:bg-slate-900");
    expect(outlineCls).toContain("dark:border-slate-700");
    expect(outlineCls).toContain("dark:text-slate-100");

    const ghostCls = getByText("badge-ghost").className;
    expect(ghostCls).toContain("dark:hover:bg-slate-800");
    expect(ghostCls).not.toMatch(/hover:bg-\S+\s+dark:bg-/);

    expect(getByText("badge-destructive").className).toContain("dark:bg-[#450A0A]");
    expect(getByText("badge-success").className).toContain("dark:bg-[#052E16]");
    expect(getByText("badge-warning").className).toContain("dark:bg-[#451A03]");
    expect(getByText("badge-info").className).toContain("dark:bg-[#082F49]");
    expect(getByText("badge-brand").className).toContain("dark:text-[#38BDF8]");
  });

  it("StatusBadge normaliza todas las variantes de estados del backend", () => {
    const casos = [
      ["PAGADA", "success"],
      ["APROBADA", "success"],
      ["RENDIDA", "success"],
      ["ACTIVA", "success"],
      ["ENTREGADA", "success"],
      ["OBSERVADA", "warning"],
      ["EN_TRANSITO", "warning"],
      ["EN_CAMINO", "warning"],
      ["PENDIENTE_APROBACION", "warning"],
      ["PARCIAL", "warning"],
      ["RECHAZADA", "danger"],
      ["CANCELADO", "danger"],
      ["ANULADA", "danger"],
      ["VENCIDO", "danger"],
      ["VENCIDA", "danger"],
      ["FIRMADO", "info"],
      ["FIRMADA", "info"],
    ];

    const { getByText } = render(
      <div>
        {casos.map(([estado]) => (
          <StatusBadge key={estado} estado={estado} />
        ))}
      </div>
    );

    for (const [estado, esperado] of casos) {
      const badgeEl = getByText(estado).closest("[data-variant]");
      expect(badgeEl.getAttribute("data-variant")).toBe(esperado);
    }
  });

  it("DataTable renderiza filas, alineación tabular, carga dark, vacío, error y paginación", () => {
    const onRetry = vi.fn();
    const columnas = [
      { key: "codigo", header: "Código", align: "center" },
      { key: "cliente", header: "Cliente" },
      { key: "monto", header: "Total", numeric: true },
    ];
    const datos = [{ id: 1, codigo: "NV-101", cliente: "Comercial Sucre", monto: "Bs. 450.00" }];

    const { rerender, container } = render(
      <DataTable
        columnas={columnas}
        datos={datos}
        paginacion={{
          paginaActual: 1,
          totalPaginas: 2,
          totalItems: 15,
          pageSize: 10,
          indiceInicio: 1,
          indiceFin: 10,
          puedeRetroceder: false,
          puedeAvanzar: true,
          cambiarPagina: vi.fn(),
          cambiarPageSize: vi.fn(),
        }}
      />
    );
    expect(screen.getByText("Comercial Sucre")).toBeTruthy();
    expect(screen.getByText("Bs. 450.00").className).toContain("tabular-nums");
    expect(screen.getByLabelText("Registros por página")).toBeTruthy();

    rerender(<DataTable columnas={columnas} datos={[]} cargando={true} />);
    expect(container.firstChild.className).toContain("dark:bg-slate-900");

    rerender(<DataTable columnas={columnas} datos={[]} error="Error de red" onReintentar={onRetry} />);
    fireEvent.click(screen.getByText("Reintentar"));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<DataTable columnas={columnas} datos={[]} vacioTitulo="Sin registros" />);
    expect(screen.getByText("Sin registros")).toBeTruthy();
  });

  it("SelectField, ConfirmDialog y FileUploadField funcionan correctamente con soporte dark:", () => {
    const onValueChange = vi.fn();
    const onConfirmar = vi.fn();
    const onCerrar = vi.fn();
    const onSeleccionar = vi.fn();

    render(
      <div>
        <SelectField
          etiqueta="Sucursal"
          value="1"
          onValueChange={onValueChange}
          opciones={[
            { value: "1", label: "Sucre" },
            { value: "2", label: "Potosí" },
          ]}
        />
        <ConfirmDialog
          abierto={true}
          titulo="Anular comprobante"
          mensaje="Esta acción es irreversible."
          textoConfirmar="Sí, anular"
          onConfirmar={onConfirmar}
          onCerrar={onCerrar}
        />
        <FileUploadField
          etiqueta="Comprobante PDF"
          accept=".pdf"
          onSeleccionar={onSeleccionar}
        />
      </div>
    );

    const select = screen.getByLabelText("Sucursal");
    expect(select.className).toContain("dark:bg-slate-900");
    fireEvent.change(select, { target: { value: "2" } });
    expect(onValueChange).toHaveBeenCalledWith("2", expect.anything());

    expect(screen.getByText("Anular comprobante")).toBeTruthy();
    fireEvent.click(screen.getByText("Sí, anular"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);

    const fileInput = screen.getByLabelText(/Comprobante PDF/i);
    const archivoPrueba = new File(["contenido"], "boleta.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [archivoPrueba] } });
    expect(onSeleccionar).toHaveBeenCalledWith(archivoPrueba);
  });

  it("themeStore sincroniza reactivamente múltiples consumidores bajo blanquita_tema", () => {
    function ConsumidorA() {
      const { tema, esOscuro, cambiarTema } = useTheme();
      return (
        <div>
          <span data-testid="tema-a">{`${tema}:${esOscuro}`}</span>
          <button type="button" onClick={() => cambiarTema("dark")}>
            Poner Oscuro
          </button>
          <button type="button" onClick={() => cambiarTema("light")}>
            Poner Claro
          </button>
        </div>
      );
    }
    function ConsumidorB() {
      const { tema, esOscuro } = useTheme();
      return <span data-testid="tema-b">{`${tema}:${esOscuro}`}</span>;
    }

    render(
      <>
        <ConsumidorA />
        <ConsumidorB />
      </>
    );

    fireEvent.click(screen.getByText("Poner Oscuro"));
    expect(screen.getByTestId("tema-a").textContent).toBe("dark:true");
    expect(screen.getByTestId("tema-b").textContent).toBe("dark:true");
    expect(localStorage.getItem("blanquita_tema")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    fireEvent.click(screen.getByText("Poner Claro"));
    expect(screen.getByTestId("tema-a").textContent).toBe("light:false");
    expect(screen.getByTestId("tema-b").textContent).toBe("light:false");
    expect(localStorage.getItem("blanquita_tema")).toBe("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("NavBar no renderiza <h1> para dejar PageHeader como único encabezado semántico", () => {
    const usuario = { IdUsuario: 1, IdRol: 5, IsAdmin: false, PrimerNombre: "Test", ApellidoPaterno: "User" };
    const { container } = render(
      <NavBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/logistica/inicio" />
    );
    expect(container.querySelector("h1")).toBeNull();
  });

  it("No existen imports rotos 'from \"cn\"' en ui/ ni patrones 'hover:bg-* dark:bg-*' en componentes compartidos", () => {
    const baseDir = path.resolve(process.cwd(), "src/components");
    const uiFiles = listarArchivosRecursivo(path.join(baseDir, "ui"));
    for (const file of uiFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Import roto de cn en ${file}`).not.toMatch(/from\s+["']cn["']/);
    }

    const sharedFiles = [
      ...uiFiles,
      ...listarArchivosRecursivo(path.join(baseDir, "common")),
      ...listarArchivosRecursivo(path.join(baseDir, "layout")),
    ];
    for (const file of sharedFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content, `Patrón roto hover:bg-* dark:bg-* en ${file}`).not.toMatch(
        /hover:bg-[a-z0-9-/\[\]#]+\s+dark:bg-/
      );
    }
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
    expect(() =>
      renderToString(
        <SideBar
          idRol={5}
          esAdmin={false}
          usuario={usuarioPlantaCustom}
          rutaInicial="/encargado/bobina-papel/inventario"
          gruposIniciales={{ "Planta & Producción": true }}
        />
      )
    ).not.toThrow();
    expect(() =>
      renderToString(
        <NavBar idRol={5} esAdmin={false} usuario={usuarioPlantaCustom} rutaInicial="/encargado/bobina-papel/inventario" />
      )
    ).not.toThrow();
    expect(() => renderToString(<SideBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/logistica/inicio" />)).not.toThrow();
    expect(() => renderToString(<NavBar idRol={5} esAdmin={false} usuario={usuario} rutaInicial="/logistica/inicio" />)).not.toThrow();
    expect(() => renderToString(<InicioSupervisor usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<PerfilUnificado usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionRoles usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionBancos usuario={usuario} />)).not.toThrow();
    expect(() => renderToString(<GestionImportacion usuario={usuario} />)).not.toThrow();
  });
});
