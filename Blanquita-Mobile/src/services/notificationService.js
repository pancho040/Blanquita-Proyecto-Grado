/**
 * Servicio de Notificaciones Nativas y Push (Expo Notifications)
 * Maneja solicitud de permisos, canal Android de alta prioridad ("blanquita-operaciones"),
 * disparo inmediato de notificaciones locales nativas y registro del token en FastAPI.
 */

import { Platform } from "react-native";
import apiClient from "../api/client";

export const CANAL_NOTIFICACIONES_ANDROID = "blanquita-operaciones";

let Notifications = null;
try {
  Notifications = require("expo-notifications");
} catch (_e) {
  Notifications = null;
}

// Configuración de comportamiento de notificación en primer plano (foreground)
try {
  if (Notifications?.setNotificationHandler) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  }
} catch (_err) {
  // Entorno sin soporte nativo de notificaciones
}

let canalInicializado = false;
let permisoConcedidoCache = null;

async function asegurarCanalAndroid() {
  if (canalInicializado || Platform.OS !== "android" || !Notifications?.setNotificationChannelAsync) {
    return;
  }
  try {
    await Notifications.setNotificationChannelAsync(CANAL_NOTIFICACIONES_ANDROID, {
      name: "Operaciones y Aprobaciones Blanquita",
      description: "Avisos de rutas, cargas aprobadas, entregas y cobros validados desde Web.",
      importance: Notifications.AndroidImportance?.MAX ?? 5,
      vibrationPattern: [0, 250, 200, 250],
      lightColor: "#1C96C5",
      sound: "default",
      enableVibrate: true,
      showBadge: true,
    });
    canalInicializado = true;
  } catch (_err) {}
}

export const NotificationService = {
  /**
   * Solicita permisos de notificación de manera segura y crea el canal Android de alta prioridad.
   */
  async inicializarNotificacionesNativas() {
    if (!Notifications) return false;
    try {
      await asegurarCanalAndroid();

      const { status: existingStatus } = (await Notifications.getPermissionsAsync?.()) || {};
      let finalStatus = existingStatus;

      if (existingStatus !== "granted" && Notifications.requestPermissionsAsync) {
        const { status } = (await Notifications.requestPermissionsAsync()) || {};
        finalStatus = status;
      }

      permisoConcedidoCache = finalStatus === "granted";
      return permisoConcedidoCache;
    } catch (_e) {
      return false;
    }
  },

  /**
   * Dispara una notificación nativa inmediata en el sistema operativo (Android / iOS).
   */
  async mostrarNotificacionNativa({ titulo, mensaje, data = {} } = {}) {
    if (!Notifications?.scheduleNotificationAsync) return false;
    try {
      if (permisoConcedidoCache !== true) {
        const ok = await this.inicializarNotificacionesNativas();
        if (!ok) return false;
      } else {
        await asegurarCanalAndroid();
      }

      const titleClean = String(titulo || "Blanquita Choferes").trim();
      const bodyClean = String(mensaje || "Tienes una nueva actualización operativa.").trim();

      await Notifications.scheduleNotificationAsync({
        content: {
          title: titleClean,
          body: bodyClean,
          data: data || {},
          sound: true,
          priority: Notifications.AndroidNotificationPriority?.HIGH ?? "high",
          ...(Platform.OS === "android" ? { channelId: CANAL_NOTIFICACIONES_ANDROID } : {}),
        },
        trigger: null,
      });
      return true;
    } catch (_err) {
      return false;
    }
  },

  /**
   * Solicita permisos de notificación al sistema operativo y obtiene el ExponentPushToken.
   */
  async registrarTokenDispositivo() {
    if (!Notifications) return null;
    try {
      const permisoOk = await this.inicializarNotificacionesNativas();
      if (!permisoOk) {
        return null;
      }

      let tokenData = null;
      try {
        if (Notifications.getExpoPushTokenAsync) {
          tokenData = await Notifications.getExpoPushTokenAsync();
        }
      } catch (_tokenErr) {
        // Sin projectId de EAS o emulador sin Google Play Services: las notificaciones locales siguen activas
      }

      const pushToken = tokenData?.data || null;
      if (!pushToken) {
        return null;
      }

      await apiClient.post("/api/movil/v1/dispositivos/registro", {
        token_push: pushToken,
        plataforma: Platform.OS,
        version_app: "1.0.0",
      });

      return pushToken;
    } catch (_e) {
      return null;
    }
  },

  /**
   * Configura escuchadores de notificaciones entrantes y respuestas al tocarlas.
   */
  configurarEscuchadores(onNotificationReceived, onNotificationResponse) {
    if (!Notifications?.addNotificationReceivedListener) {
      return () => {};
    }

    const subReceived = Notifications.addNotificationReceivedListener((notification) => {
      if (onNotificationReceived) {
        onNotificationReceived(notification);
      }
    });

    const subResponse = Notifications.addNotificationResponseReceivedListener((response) => {
      if (onNotificationResponse) {
        onNotificationResponse(response);
      }
    });

    return () => {
      subReceived?.remove?.();
      subResponse?.remove?.();
    };
  },
};

export const mostrarNotificacionNativa = NotificationService.mostrarNotificacionNativa.bind(
  NotificationService
);

export default NotificationService;
