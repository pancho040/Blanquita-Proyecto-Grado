import { createContext, useContext, useState, useEffect } from "react";
import { Alert } from "react-native";
import { AuthApi } from "../api/authApi";
import { SecureStorage } from "../services/secureStorage";
import { biometricAuthService } from "../services/biometricAuthService";
import { LocalDB } from "../database/localDb";
import { SyncQueue } from "../database/syncQueue";
import { setSesionExpiradaListener, setTokenRenovadoListener, setTokenEnMemoria } from "../api/client";
import { useNetwork } from "./NetworkContext";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [tokens, setTokens] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [errorAuth, setErrorAuth] = useState(null);
  const [sesionExpirada, setSesionExpirada] = useState(false);
  const [biometriaDisponible, setBiometriaDisponible] = useState(false);
  const [biometriaHabilitada, setBiometriaHabilitada] = useState(false);
  const [hayCredencialesBiometricas, setHayCredencialesBiometricas] = useState(false);
  const { isOnline } = useNetwork();

  // Escuchar eventos de sesión expirada y token renovado emitidos por client.js
  useEffect(() => {
    setSesionExpiradaListener(() => {
      console.log("[AuthContext] Sesión expirada detectada. Manteniendo datos locales y pausando sync.");
      setSesionExpirada(true);
    });
    setTokenRenovadoListener((nuevoAccessToken, nuevoRefreshToken) => {
      console.log("[AuthContext] Token renovado en background. Actualizando estado.");
      setTokens({
        AccessToken: nuevoAccessToken,
        RefreshToken: nuevoRefreshToken,
      });
      setSesionExpirada(false);
    });
    return () => {
      setSesionExpiradaListener(null);
      setTokenRenovadoListener(null);
    };
  }, []);

  // Cargar sesión persistida al iniciar la app
  useEffect(() => {
    async function restaurarSesion() {
      try {
        const sesionGuardada = await LocalDB.obtenerSesion();
        const tokenSeguro = await SecureStorage.obtenerToken();
        const refreshSeguro = await SecureStorage.obtenerRefreshToken();

        // Consultar disponibilidad y estado de biometría / bloqueo del dispositivo
        try {
          const [disp, activo, tieneCreds] = await Promise.all([
            biometricAuthService.verificarDisponibilidad(),
            biometricAuthService.estaIngresoRapidoActivo(),
            biometricAuthService.tieneCredencialesGuardadas(),
          ]);
          setBiometriaDisponible(Boolean(disp?.disponible));
          setBiometriaHabilitada(Boolean(activo));
          setHayCredencialesBiometricas(Boolean(tieneCreds));
        } catch (_bioErr) {}

        if (sesionGuardada && sesionGuardada.usuario) {
          setUsuario(sesionGuardada.usuario);
          setTokens(
            tokenSeguro || refreshSeguro
              ? {
                  AccessToken: tokenSeguro || null,
                  RefreshToken: refreshSeguro || null,
                }
              : null
          );
          if (tokenSeguro) {
            setTokenEnMemoria(tokenSeguro);
          }
        }
      } catch (e) {
        console.error("[AuthContext] Error restaurando sesión:", e);
      } finally {
        setCargando(false);
      }
    }
    restaurarSesion();
  }, []);

  /**
   * Iniciar Sesión para Chofer (HU-27, HU-35)
   * Si hay red: valida contra FastAPI /api/movil/v1/auth/login.
   * Si está offline: valida credenciales contra la última sesión local guardada.
   */
  const iniciarSesion = async (ci, clave) => {
    setErrorAuth(null);
    setCargando(true);

    try {
      if (isOnline) {
        // 1. Login centralizado con FastAPI
        const respLogin = await AuthApi.login(ci, clave);
        // respLogin: { access_token, refresh_token, token_type, expires_in, usuario }
        const tokenPayload = {
          AccessToken: respLogin.access_token,
          RefreshToken: respLogin.refresh_token,
        };

        const usuarioPerfil = {
          IdUsuario: respLogin.usuario.id_usuario,
          NombreCompleto: `${respLogin.usuario.nombre} ${respLogin.usuario.apellido}`.trim(),
          nombre: respLogin.usuario.nombre,
          apellido: respLogin.usuario.apellido,
          Ci: respLogin.usuario.ci,
          IdRol: respLogin.usuario.id_rol,
          RolNombre: respLogin.usuario.nombre_rol,
          SucursalesPermitidas: respLogin.usuario.sucursales_permitidas,
          PuedeVerTodas: respLogin.usuario.puede_ver_todas,
          SucursalDefecto: respLogin.usuario.sucursal_defecto,
        };

        // Guardar tokens y verificador offline (salted SHA-256) de forma segura y encriptada
        setTokenEnMemoria(respLogin.access_token);
        await SecureStorage.guardarToken(respLogin.access_token);
        await SecureStorage.guardarRefreshToken(respLogin.refresh_token);
        await SecureStorage.guardarVerificadorOffline(ci.trim(), clave);

        // Guardar solo perfil del usuario en local para acceso offline (tokens exclusivamente en SecureStorage)
        await LocalDB.guardarSesion(usuarioPerfil);

        setUsuario(usuarioPerfil);
        setTokens(tokenPayload);
        setSesionExpirada(false);

        // Ofrecer o actualizar acceso rápido con huella / bloqueo del dispositivo
        try {
          const dispBio = await biometricAuthService.verificarDisponibilidad();
          setBiometriaDisponible(Boolean(dispBio?.disponible));
          const activoBio = await biometricAuthService.estaIngresoRapidoActivo();
          if (activoBio) {
            await biometricAuthService.activarIngresoRapido(ci.trim(), clave);
            setBiometriaHabilitada(true);
            setHayCredencialesBiometricas(true);
          } else if (dispBio?.disponible) {
            const yaPreguntado = await SecureStorage.fueBiometriaPreguntada?.(ci.trim());
            if (!yaPreguntado) {
              Alert.alert(
                "Acceso rápido con huella o bloqueo",
                "¿Deseas activar el ingreso rápido con tu huella digital, Face ID o el bloqueo de pantalla de este celular?",
                [
                  {
                    text: "Ahora no",
                    style: "cancel",
                    onPress: () => {
                      SecureStorage.marcarBiometriaPreguntada?.(ci.trim()).catch(() => {});
                    },
                  },
                  {
                    text: "Activar",
                    onPress: async () => {
                      await biometricAuthService.activarIngresoRapido(ci.trim(), clave);
                      setBiometriaHabilitada(true);
                      setHayCredencialesBiometricas(true);
                    },
                  },
                ]
              );
            }
          }
        } catch (_bioErr) {}

        return { exito: true, usuario: usuarioPerfil };
      } else {
        // 2. Login Offline (HU-27: CA-27.1 y CA-27.2) — exige verificación criptográfica de CI + clave
        const sesionPrevia = await LocalDB.obtenerSesion();
        const tokenSeguro = await SecureStorage.obtenerToken();
        const refreshSeguro = await SecureStorage.obtenerRefreshToken();
        const claveValida = await SecureStorage.verificarCredencialesOffline(ci.trim(), clave);
        if (
          sesionPrevia &&
          sesionPrevia.usuario &&
          sesionPrevia.usuario.Ci === ci.trim() &&
          claveValida &&
          (tokenSeguro || refreshSeguro)
        ) {
          setUsuario(sesionPrevia.usuario);
          setTokens({ AccessToken: tokenSeguro || null, RefreshToken: refreshSeguro || null });
          if (tokenSeguro) setTokenEnMemoria(tokenSeguro);
          setSesionExpirada(false);
          return { exito: true, usuario: sesionPrevia.usuario, offline: true };
        } else {
          throw new Error(
            "Sin conexión a internet. Credenciales inválidas o sin sesión previa verificada en este dispositivo."
          );
        }
      }
    } catch (error) {
      const msg = error.friendlyMessage || error.message || "Credenciales incorrectas.";
      setErrorAuth(msg);
      return { exito: false, error: msg };
    } finally {
      setCargando(false);
    }
  };

  // Cerrar Sesión Seguro (Punto 6 - Protección de Dinero con Desglose y Excepción de 4xx)
  // Requisito Subagente B: La cola de operaciones está ligada al id del usuario y NO se borra al cerrar sesión.
  const cerrarSesion = async (forzar = false) => {
    try {
      const usuarioId = usuario?.IdUsuario || usuario?.id_usuario;
      const pendientesTotales = await SyncQueue.contarPendientes(usuarioId);
      const resumen = await SyncQueue.obtenerResumenDineroPendiente(usuarioId);

      // Si hay cobros/dinero reintentables pendientes o pendientes de enviar y no se ha confirmado forzar:
      if ((resumen?.bloqueoRequerido || pendientesTotales > 0) && !forzar) {
        return {
          bloqueado: true,
          requiereConfirmacion: true,
          cantidad: pendientesTotales,
          cantidadReintentables: resumen?.cantidadReintentables || pendientesTotales,
          montoTotal: resumen?.totalDineroBs || 0,
          desgloseReintentables: resumen?.reintentables || [],
          desgloseNoReintentables: resumen?.noReintentables4xx || [],
          mensaje: (resumen?.totalDineroBs > 0)
            ? `Tienes ${pendientesTotales} operación(es) pendiente(s) de enviar (incluye cobros por Bs. ${resumen.totalDineroBs.toFixed(2)}). Si cierras sesión, quedarán guardadas de forma segura en el teléfono para tu usuario y se enviarán al volver a iniciar sesión con tu cuenta. Te sugerimos sincronizar primero.`
            : `Tienes ${pendientesTotales} operación(es) pendiente(s) de enviar al servidor. Si cierras sesión, quedarán guardadas de forma segura en el teléfono para tu usuario y se enviarán al volver a iniciar sesión. Te sugerimos sincronizar primero.`,
        };
      }

      // Los errores 4xx no reintentables NO bloquean el logout
      setTokenEnMemoria(null);
      await AuthApi.logout().catch(() => {});
      await SecureStorage.limpiarTokens();
      await LocalDB.eliminarSesion();
      // NO se borra la cola de sincronización (está ligada al usuario y protegida offline)
      setUsuario(null);
      setTokens(null);
      setSesionExpirada(false);
      return {
        exito: true,
        pendientesPreservados: pendientesTotales,
        advertenciaPendientes: pendientesTotales > 0
          ? `Quedan ${pendientesTotales} operaciones guardadas en el teléfono, pendientes de enviar.`
          : null,
        advertencia4xx: resumen?.cantidadNoReintentables4xx > 0
          ? `Hay ${resumen.cantidadNoReintentables4xx} operaciones con error de validación 4xx archivadas.`
          : null,
      };
    } catch (e) {
      console.error("[AuthContext] Error al cerrar sesión:", e);
      return { exito: false, error: e.message };
    }
  };

  /**
   * Cierre de sesión asistido con modal/alerta de confirmación segura (Subagente A).
   * Advierte con precisión cuántas operaciones y dinero faltan transmitir,
   * garantizando que quedan resguardadas en el dispositivo para este chofer.
   */
  const cerrarSesionConConfirmacion = async (onExito = null) => {
    try {
      const usuarioId = usuario?.IdUsuario || usuario?.id_usuario;
      const pendientesTotales = await SyncQueue.contarPendientes(usuarioId);
      const resumen = await SyncQueue.obtenerResumenDineroPendiente(usuarioId);

      const ejecutarLogout = async () => {
        const res = await cerrarSesion(true);
        if (res.exito && onExito) {
          onExito();
        }
      };

      if (pendientesTotales > 0) {
        const detalleMonto = resumen?.totalDineroBs > 0
          ? ` por un total de Bs. ${resumen.totalDineroBs.toFixed(2)}`
          : "";
        Alert.alert(
          "Operaciones Pendientes de Enviar",
          `Faltan ${pendientesTotales} operación(es)${detalleMonto} por enviar al servidor.\n\nQuedarán guardadas de forma segura en el teléfono para tu usuario, pero te sugerimos sincronizar antes de cerrar sesión.\n\n¿Deseas cerrar sesión de todas formas?`,
          [
            { text: "Cancelar", style: "cancel" },
            {
              text: "Cerrar sesión",
              style: "destructive",
              onPress: ejecutarLogout,
            },
          ]
        );
      } else {
        Alert.alert(
          "Cerrar Sesión",
          "¿Estás seguro de que deseas cerrar sesión?",
          [
            { text: "Cancelar", style: "cancel" },
            {
              text: "Cerrar sesión",
              style: "destructive",
              onPress: ejecutarLogout,
            },
          ]
        );
      }
    } catch (e) {
      console.error("[AuthContext] Error en confirmación de cierre de sesión:", e);
      Alert.alert("Error", "No se pudo procesar el cierre de sesión.");
    }
  };

  const activarBiometria = async (ci = null, clave = null) => {
    const disp = await biometricAuthService.verificarDisponibilidad();
    setBiometriaDisponible(Boolean(disp?.disponible));
    if (!disp?.disponible) {
      return {
        exito: false,
        error: "Configura primero huella, Face ID o un bloqueo de pantalla en tu celular.",
      };
    }
    const verif = await biometricAuthService.autenticarOperacion(
      "Confirma tu identidad para activar el ingreso rápido"
    );
    if (!verif.exito) {
      return { exito: false, error: verif.error || "No se pudo confirmar tu identidad." };
    }
    await biometricAuthService.activarIngresoRapido(ci, clave);
    const tieneCreds = await biometricAuthService.tieneCredencialesGuardadas();
    setBiometriaHabilitada(true);
    setHayCredencialesBiometricas(Boolean(tieneCreds));
    return { exito: true };
  };

  const desactivarBiometria = async () => {
    await biometricAuthService.desactivarIngresoRapido();
    setBiometriaHabilitada(false);
    setHayCredencialesBiometricas(false);
    return { exito: true };
  };

  const iniciarSesionConBiometria = async () => {
    setErrorAuth(null);
    const verif = await biometricAuthService.autenticarOperacion(
      "Ingresar a Blanquita Choferes"
    );
    if (!verif.exito) {
      if (!verif.cancelado && verif.error) {
        setErrorAuth(verif.error);
      }
      return { success: false, exito: false, message: verif.error, cancelado: verif.cancelado };
    }

    const creds = await biometricAuthService.obtenerCredencialesGuardadas();
    if (!creds || !creds.ci || !creds.clave) {
      const msg = "Inicia sesión una vez con tu CI y contraseña para activar el acceso rápido.";
      setErrorAuth(msg);
      return { success: false, exito: false, message: msg };
    }

    const res = await iniciarSesion(creds.ci, creds.clave);
    return {
      success: res.exito,
      exito: res.exito,
      message: res.error,
      user: res.usuario,
    };
  };

  const loginWrapper = async (ci, clave) => {
    const res = await iniciarSesion(ci, clave);
    return {
      success: res.exito,
      message: res.error,
      user: res.usuario,
    };
  };

  return (
    <AuthContext.Provider
      value={{
        usuario,
        user: usuario,
        tokens,
        token: tokens?.AccessToken || tokens?.access_token,
        cargando,
        loading: cargando,
        errorAuth,
        error: errorAuth,
        sesionExpirada,
        estaAutenticado: Boolean(usuario),
        isAuthenticated: Boolean(usuario),
        biometriaDisponible,
        biometriaHabilitada,
        hayCredencialesBiometricas,
        activarBiometria,
        desactivarBiometria,
        iniciarSesionConBiometria,
        iniciarSesion,
        login: loginWrapper,
        cerrarSesion,
        logout: cerrarSesion,
        cerrarSesionConConfirmacion,
        logoutConConfirmacion: cerrarSesionConConfirmacion,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth debe usarse dentro de un AuthProvider");
  }
  return context;
}
