import { fetchConCache } from "@/lib/api-cache";
import { ProveedorForm } from "../../models/Proveedor/Proveedor";
import { manejarErrorBackend } from "@/utils/validators";

export async function ObtenerProveedoresForm() {
  const response = await fetchConCache("/api/proveedor/formulario", {}, 45000);

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  const data = await response.json();

  return data.map(ProveedorForm);
}