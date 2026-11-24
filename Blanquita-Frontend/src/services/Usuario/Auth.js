import {
  LoginRequest,
  RefreshRequest,
  LoginResponse,
  RefreshResponse,
  LogoutResponse
} from "../../models/Usuario/Auth";
import { manejarErrorBackend } from "@/utils/validators";

const BACKEND_URL = import.meta.env.BACKEND_URL;

function armarHeaders(ip, baseHeaders = {}) {
  const headers = { ...baseHeaders };
  const proxySecret =
    (typeof process !== "undefined" && process.env?.INTERNAL_PROXY_SECRET) ||
    import.meta.env.INTERNAL_PROXY_SECRET ||
    "";
  if (ip) {
    headers["X-Client-IP"] = ip;
    headers["X-Forwarded-For"] = ip;
  }
  if (proxySecret) {
    headers["X-Internal-Proxy-Secret"] = proxySecret;
  }
  return headers;
}

export async function login(ci, clave, ip, userAgent) {
  const headers = armarHeaders(ip, { "Content-Type": "application/json" });
  if (userAgent) headers["X-Client-User-Agent"] = userAgent;

  const response = await fetch(`${BACKEND_URL}/auth/login`, {
    method: "POST",
    headers,
    body: JSON.stringify(LoginRequest(ci, clave))
  });

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return LoginResponse(await response.json());
}

export async function refresh(refreshTokenCrudo, ip = null) {
  const headers = armarHeaders(ip, { "Content-Type": "application/json" });
  const response = await fetch(`${BACKEND_URL}/auth/refresh`, {
    method: "POST",
    headers,
    body: JSON.stringify(RefreshRequest(refreshTokenCrudo))
  });

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return RefreshResponse(await response.json());
}

export async function logout(accessToken, ip = null) {
  const baseHeaders = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  const headers = armarHeaders(ip, baseHeaders);
  const response = await fetch(`${BACKEND_URL}/auth/logout`, {
    method: "POST",
    headers
  });

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return LogoutResponse(await response.json());
}

export async function logoutTodos(accessToken, ip = null) {
  const headers = armarHeaders(ip, { Authorization: `Bearer ${accessToken}` });
  const response = await fetch(`${BACKEND_URL}/auth/logout-todos`, {
    method: "POST",
    headers
  });

  if (!response.ok) {
    await manejarErrorBackend(response);
  }

  return LogoutResponse(await response.json());
}