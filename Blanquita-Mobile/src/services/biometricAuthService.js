/**
 * Servicio de Autenticación Biométrica y Bloqueo de Pantalla del Dispositivo.
 * Utiliza expo-local-authentication con soporte para huella digital, Face ID,
 * patrón, PIN o contraseña configurada en el dispositivo (disableDeviceFallback: false).
 */

import { SecureStorage } from "./secureStorage";

let LocalAuthentication = null;
try {
  LocalAuthentication = require("expo-local-authentication");
} catch (_e) {
  LocalAuthentication = null;
}

export const biometricAuthService = {
  /**
   * Verifica si el dispositivo tiene biometría o bloqueo de pantalla configurado.
   */
  async verificarDisponibilidad() {
    if (!LocalAuthentication) {
      return {
        disponible: false,
        tieneHardware: false,
        tieneBiometria: false,
        tieneBloqueoDispositivo: false,
        nivelSeguridad: 0,
      };
    }

    try {
      const tieneHardware = Boolean(await LocalAuthentication.hasHardwareAsync?.());
      const tieneBiometria = Boolean(await LocalAuthentication.isEnrolledAsync?.());
      let nivelSeguridad = 0;
      if (typeof LocalAuthentication.getEnrolledLevelAsync === "function") {
        nivelSeguridad = Number((await LocalAuthentication.getEnrolledLevelAsync()) || 0);
      }
      // SecurityLevel: NONE = 0, SECRET = 1 (PIN/Patrón/Clave), BIOMETRIC_WEAK = 2, BIOMETRIC_STRONG = 3
      const tieneBloqueoDispositivo = tieneBiometria || nivelSeguridad > 0;
      const disponible = tieneBloqueoDispositivo;

      return {
        disponible,
        tieneHardware,
        tieneBiometria,
        tieneBloqueoDispositivo,
        nivelSeguridad,
      };
    } catch (_err) {
      return {
        disponible: false,
        tieneHardware: false,
        tieneBiometria: false,
        tieneBloqueoDispositivo: false,
        nivelSeguridad: 0,
      };
    }
  },

  /**
   * Solicita verificación con huella, Face ID o bloqueo de pantalla del celular.
   * Nunca bloquea el fallback al bloqueo del dispositivo (disableDeviceFallback: false).
   */
  async autenticarOperacion(
    promptMessage = "Confirma tu identidad con huella o bloqueo del dispositivo"
  ) {
    const estado = await this.verificarDisponibilidad();
    if (!estado.disponible || !LocalAuthentication?.authenticateAsync) {
      return {
        exito: false,
        noDisponible: true,
        error: "Este dispositivo no tiene huella ni bloqueo de pantalla configurado.",
      };
    }

    try {
      const resultado = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: "Cancelar",
        fallbackLabel: "Usar bloqueo del dispositivo",
        disableDeviceFallback: false,
      });

      if (resultado?.success) {
        return {
          exito: true,
          noDisponible: false,
          error: null,
        };
      }

      const cancelado =
        resultado?.error === "user_cancel" ||
        resultado?.error === "system_cancel" ||
        resultado?.error === "app_cancel";

      return {
        exito: false,
        noDisponible: false,
        cancelado,
        error: cancelado
          ? "Verificación cancelada."
          : "No se pudo verificar tu identidad. Intenta nuevamente.",
      };
    } catch (_err) {
      return {
        exito: false,
        noDisponible: false,
        error: "No se pudo iniciar la verificación del dispositivo. Intenta nuevamente.",
      };
    }
  },

  async estaIngresoRapidoActivo() {
    const pref = await SecureStorage.obtenerPreferenciaBiometria?.();
    return Boolean(pref);
  },

  async tieneCredencialesGuardadas() {
    const creds = await SecureStorage.obtenerCredencialesBiometricas?.();
    return Boolean(creds && creds.ci && creds.clave);
  },

  async activarIngresoRapido(ci, clave) {
    if (ci && clave) {
      await SecureStorage.guardarCredencialesBiometricas?.(ci, clave);
    }
    await SecureStorage.guardarPreferenciaBiometria?.(true);
    if (ci) {
      await SecureStorage.marcarBiometriaPreguntada?.(ci);
    }
  },

  async desactivarIngresoRapido() {
    await SecureStorage.guardarPreferenciaBiometria?.(false);
    await SecureStorage.limpiarCredencialesBiometricas?.();
  },

  async obtenerCredencialesGuardadas() {
    return (await SecureStorage.obtenerCredencialesBiometricas?.()) || null;
  },
};

export default biometricAuthService;
