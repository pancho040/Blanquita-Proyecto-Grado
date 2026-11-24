export const LoginRequest = (ci, clave) => ({
  Ci: ci,
  Clave: clave
});

export const RefreshRequest = (refreshToken) => ({
  RefreshToken: refreshToken
});

export const LoginResponse = (data) => ({
  AccessToken: data.AccessToken,
  RefreshToken: data.RefreshToken,
  TokenType: data.TokenType
});

export const RefreshResponse = (data) => ({
  AccessToken: data.AccessToken,
  RefreshToken: data.RefreshToken,
  TokenType: data.TokenType
});

export const LogoutResponse = (data) => ({
  Revocado: data.Revocado
});

export const SesionUsuario = (payload) => {
  const metadata = payload.app_metadata ?? {};

  return {
    IdUsuario: metadata.IdUsuario !== undefined && metadata.IdUsuario !== null ? Number(metadata.IdUsuario) : null,
    IdRol: metadata.IdRol !== undefined && metadata.IdRol !== null ? Number(metadata.IdRol) : null,
    IdEstadoUsuario: metadata.IdEstadoUsuario !== undefined && metadata.IdEstadoUsuario !== null ? Number(metadata.IdEstadoUsuario) : null,
    IsAdmin: Boolean(metadata.IsAdmin),
    IdSucursal: metadata.IdSucursal ?? null,
    AuthUserId: payload.sub ?? null,
    Correo: payload.email ?? null
  };
};