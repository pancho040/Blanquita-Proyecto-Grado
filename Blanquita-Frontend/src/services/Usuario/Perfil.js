import { fetchConCache } from "@/lib/api-cache";
import { PerfilResponse, PerfilUpdateRequest } from "../../models/Usuario/Perfil";
import { manejarErrorBackend } from "@/utils/validators";

export async function obtenerPerfil() {
  const response = await fetchConCache("/api/Usuario/ver", {}, 45000);

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return PerfilResponse(await response.json());
}

export async function editarPerfil(datos) {
  const response = await fetch("/api/Usuario/editar", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(PerfilUpdateRequest(datos))
  });

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return PerfilResponse(await response.json());
}
