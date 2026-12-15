import { manejarErrorBackend } from "@/utils/validators";
import { invalidarCache } from "@/lib/api-cache";

function prepararOpciones(file) {
  if (file instanceof File) {
    const formData = new FormData();
    formData.append("archivo", file);
    return {
      method: "POST",
      body: formData,
    };
  } else if (file instanceof FormData) {
    return {
      method: "POST",
      body: file,
    };
  }
  return {
    method: "POST",
  };
}

export async function ImportarFlujoCaja(file = null) {
  const res = await fetch("/api/contabilidad/importar/flujo-caja", prepararOpciones(file));
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}

export async function ImportarNotasVenta(file = null) {
  const res = await fetch("/api/contabilidad/importar/notas-venta", prepararOpciones(file));
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/cxc");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}

export async function ImportarCuentasCobrar(file = null) {
  const res = await fetch("/api/contabilidad/importar/cuentas-cobrar", prepararOpciones(file));
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/cxc");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}

export async function ImportarProveedores(file = null) {
  const res = await fetch("/api/contabilidad/importar/proveedores", prepararOpciones(file));
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/cxp");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}

export async function ImportarTodasLasTablas() {
  const res = await fetch("/api/contabilidad/importar/todas", {
    method: "POST",
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  invalidarCache("/api/cxc");
  invalidarCache("/api/cxp");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}

export async function DescargarPlantillaContable(tipo) {
  const res = await fetch(`/api/contabilidad/importar/plantilla/${encodeURIComponent(tipo)}`, {
    method: "GET",
    credentials: "include",
  });
  if (!res.ok) await manejarErrorBackend(res);
  const blob = await res.blob();
  const disp = res.headers.get("content-disposition") || "";
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : `plantilla_demo_${tipo}.xlsx`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}

export async function ValidarExcelContable(tipo, file) {
  const formData = new FormData();
  formData.append("archivo", file);
  const res = await fetch(`/api/contabilidad/importar/validar/${encodeURIComponent(tipo)}`, {
    method: "POST",
    credentials: "include",
    body: formData,
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function RevalidarFilasContables(tipo, filas) {
  const res = await fetch(`/api/contabilidad/importar/revalidar/${encodeURIComponent(tipo)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filas }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  return await res.json();
}

export async function ConfirmarFilasContables(tipo, filas) {
  const res = await fetch(`/api/contabilidad/importar/confirmar/${encodeURIComponent(tipo)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filas }),
  });
  if (!res.ok) await manejarErrorBackend(res);
  invalidarCache("/api/tesoreria");
  invalidarCache("/api/cxc");
  invalidarCache("/api/cxp");
  invalidarCache("/api/reportes/contabilidad");
  return await res.json();
}
