/**
 * Servicio de Almacenamiento Seguro para Tokens JWT y Credenciales (Fase 1.1 - Punto C7)
 * Utiliza expo-secure-store en Android/iOS.
 * Prohíbe estrictamente el fallback a AsyncStorage cuando __DEV__ === false.
 */

import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

const KEY_ACCESS_TOKEN = "blanquita_secure_access_token";
const KEY_REFRESH_TOKEN = "blanquita_secure_refresh_token";
const KEY_DEVICE_ID = "blanquita_secure_device_id";
const KEY_OFFLINE_VERIFIER = "blanquita_secure_offline_verifier";
const KEY_BIOMETRIC_ENABLED = "blanquita_secure_biometric_enabled";
const KEY_BIOMETRIC_CREDS = "blanquita_secure_biometric_creds";
const KEY_BIOMETRIC_PROMPTED = "blanquita_secure_biometric_prompted";

function sha256Hex(str) {
  const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
  const maxWord = Math.pow(2, 32);
  let result = "";
  const words = [];
  const ascii = unescape(encodeURIComponent(String(str)));
  const asciiBitLength = ascii.length * 8;
  const hash = [];
  const k = [];
  let primeCounter = 0;
  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
    }
  }
  const padded = ascii + "\x80";
  let paddedFull = padded;
  while ((paddedFull.length % 64) - 56) paddedFull += "\x00";
  for (let i = 0; i < paddedFull.length; i++) {
    const j = paddedFull.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength | 0;
  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15], w2 = w[i - 2];
      const a = hash[0], e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? "0" : "") + b.toString(16);
    }
  }
  return result;
}

function generarUUIDv4() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const isDev = typeof __DEV__ !== "undefined" ? __DEV__ : false;
const isSecureStoreAvailable = Platform.OS === "android" || Platform.OS === "ios";

function assertSecureStoreAvailability(operation) {
  if (!isSecureStoreAvailable && !isDev) {
    throw new Error(
      `[SecureStorage] Error de seguridad crítico en ${operation}: ` +
      `expo-secure-store no está disponible y el entorno no es desarrollo. ` +
      `Prohibido usar almacenamiento no encriptado en producción.`
    );
  }
}

export const SecureStorage = {
  async guardarToken(token) {
    if (!token) return;
    assertSecureStoreAvailability("guardarToken");

    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_ACCESS_TOKEN, token);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_ACCESS_TOKEN, token);
      }
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al persistir access token en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo SecureStore, usando AsyncStorage:", e.message);
      await AsyncStorage.setItem(KEY_ACCESS_TOKEN, token);
    }
  },

  async obtenerToken() {
    assertSecureStoreAvailability("obtenerToken");

    try {
      if (isSecureStoreAvailable) {
        const token = await SecureStore.getItemAsync(KEY_ACCESS_TOKEN);
        if (token) return token;
      }
      if (isDev) {
        return await AsyncStorage.getItem(KEY_ACCESS_TOKEN);
      }
      return null;
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al recuperar access token en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo SecureStore, leyendo de AsyncStorage:", e.message);
      return await AsyncStorage.getItem(KEY_ACCESS_TOKEN);
    }
  },

  async guardarRefreshToken(token) {
    if (!token) return;
    assertSecureStoreAvailability("guardarRefreshToken");

    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_REFRESH_TOKEN, token);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_REFRESH_TOKEN, token);
      }
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al persistir refresh token en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo SecureStore, usando AsyncStorage:", e.message);
      await AsyncStorage.setItem(KEY_REFRESH_TOKEN, token);
    }
  },

  async obtenerRefreshToken() {
    assertSecureStoreAvailability("obtenerRefreshToken");

    try {
      if (isSecureStoreAvailable) {
        const token = await SecureStore.getItemAsync(KEY_REFRESH_TOKEN);
        if (token) return token;
      }
      if (isDev) {
        return await AsyncStorage.getItem(KEY_REFRESH_TOKEN);
      }
      return null;
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al recuperar refresh token en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo SecureStore, leyendo de AsyncStorage:", e.message);
      return await AsyncStorage.getItem(KEY_REFRESH_TOKEN);
    }
  },

  async limpiarTokens() {
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.deleteItemAsync(KEY_ACCESS_TOKEN).catch(() => {});
        await SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN).catch(() => {});
      }
      if (isDev) {
        await AsyncStorage.removeItem(KEY_ACCESS_TOKEN).catch(() => {});
        await AsyncStorage.removeItem(KEY_REFRESH_TOKEN).catch(() => {});
      }
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al limpiar tokens en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo al limpiar tokens:", e.message);
    }
  },

  /**
   * Obtiene o genera el UUID persistente del dispositivo emisor (RFC 4122).
   * Persistido en expo-secure-store. Prohibido persistir en AsyncStorage en producción.
   * Evidencia forense de contexto del dispositivo, no prueba criptográfica de hardware.
   */
  async obtenerODesarrollarIdDispositivo() {
    assertSecureStoreAvailability("obtenerODesarrollarIdDispositivo");
    try {
      if (isSecureStoreAvailable) {
        let id = await SecureStore.getItemAsync(KEY_DEVICE_ID);
        if (!id) {
          id = generarUUIDv4();
          await SecureStore.setItemAsync(KEY_DEVICE_ID, id);
        }
        return id;
      }
      if (isDev) {
        let id = await AsyncStorage.getItem(KEY_DEVICE_ID);
        if (!id) {
          id = generarUUIDv4();
          await AsyncStorage.setItem(KEY_DEVICE_ID, id);
        }
        return id;
      }
      return null;
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al obtener/generar IdDispositivo en producción: ${e.message}`);
      }
      console.warn("[SecureStorage DEV] Fallo SecureStore para IdDispositivo, fallback AsyncStorage:", e.message);
      let id = await AsyncStorage.getItem(KEY_DEVICE_ID);
      if (!id) {
        id = generarUUIDv4();
        await AsyncStorage.setItem(KEY_DEVICE_ID, id);
      }
      return id;
    }
  },

  async guardarVerificadorOffline(ci, clave) {
    if (!ci || !clave) return;
    assertSecureStoreAvailability("guardarVerificadorOffline");
    const salt = `${generarUUIDv4()}:${generarUUIDv4()}`;
    let digest = sha256Hex(`${salt}:${String(ci).trim()}:${String(clave)}`);
    for (let i = 0; i < 64; i++) {
      digest = sha256Hex(`${salt}:${digest}`);
    }
    const payload = JSON.stringify({ ci: String(ci).trim(), salt, hash: digest });
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_OFFLINE_VERIFIER, payload);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_OFFLINE_VERIFIER, payload);
      }
    } catch (e) {
      if (!isDev) {
        throw new Error(`[SecureStorage] Fallo crítico al persistir verificador offline: ${e.message}`);
      }
      await AsyncStorage.setItem(KEY_OFFLINE_VERIFIER, payload);
    }
  },

  async verificarCredencialesOffline(ci, clave) {
    if (!ci || !clave) return false;
    assertSecureStoreAvailability("verificarCredencialesOffline");
    let raw = null;
    try {
      if (isSecureStoreAvailable) {
        raw = await SecureStore.getItemAsync(KEY_OFFLINE_VERIFIER);
      } else if (isDev) {
        raw = await AsyncStorage.getItem(KEY_OFFLINE_VERIFIER);
      }
    } catch (_e) {
      return false;
    }
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.ci !== String(ci).trim() || !parsed.salt || !parsed.hash) {
        return false;
      }
      let digest = sha256Hex(`${parsed.salt}:${String(ci).trim()}:${String(clave)}`);
      for (let i = 0; i < 64; i++) {
        digest = sha256Hex(`${parsed.salt}:${digest}`);
      }
      return digest === parsed.hash;
    } catch (_e) {
      return false;
    }
  },

  async guardarPreferenciaBiometria(habilitada) {
    const val = habilitada ? "1" : "0";
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_BIOMETRIC_ENABLED, val);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_BIOMETRIC_ENABLED, val);
      }
    } catch (_e) {
      if (isDev) {
        await AsyncStorage.setItem(KEY_BIOMETRIC_ENABLED, val).catch(() => {});
      }
    }
  },

  async obtenerPreferenciaBiometria() {
    try {
      let val = null;
      if (isSecureStoreAvailable) {
        val = await SecureStore.getItemAsync(KEY_BIOMETRIC_ENABLED);
      } else if (isDev) {
        val = await AsyncStorage.getItem(KEY_BIOMETRIC_ENABLED);
      }
      return val === "1";
    } catch (_e) {
      return false;
    }
  },

  async marcarBiometriaPreguntada(ci) {
    const val = String(ci || "1").trim();
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_BIOMETRIC_PROMPTED, val);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_BIOMETRIC_PROMPTED, val);
      }
    } catch (_e) {}
  },

  async fueBiometriaPreguntada(ci) {
    try {
      let val = null;
      if (isSecureStoreAvailable) {
        val = await SecureStore.getItemAsync(KEY_BIOMETRIC_PROMPTED);
      } else if (isDev) {
        val = await AsyncStorage.getItem(KEY_BIOMETRIC_PROMPTED);
      }
      if (!val) return false;
      return ci ? val === String(ci).trim() : true;
    } catch (_e) {
      return false;
    }
  },

  async guardarCredencialesBiometricas(ci, clave) {
    if (!ci || !clave) return;
    const payload = JSON.stringify({ ci: String(ci).trim(), clave: String(clave) });
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.setItemAsync(KEY_BIOMETRIC_CREDS, payload);
        return;
      }
      if (isDev) {
        await AsyncStorage.setItem(KEY_BIOMETRIC_CREDS, payload);
      }
    } catch (_e) {
      if (isDev) {
        await AsyncStorage.setItem(KEY_BIOMETRIC_CREDS, payload).catch(() => {});
      }
    }
  },

  async obtenerCredencialesBiometricas() {
    try {
      let raw = null;
      if (isSecureStoreAvailable) {
        raw = await SecureStore.getItemAsync(KEY_BIOMETRIC_CREDS);
      } else if (isDev) {
        raw = await AsyncStorage.getItem(KEY_BIOMETRIC_CREDS);
      }
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.ci && parsed.clave) {
        return parsed;
      }
      return null;
    } catch (_e) {
      return null;
    }
  },

  async limpiarCredencialesBiometricas() {
    try {
      if (isSecureStoreAvailable) {
        await SecureStore.deleteItemAsync(KEY_BIOMETRIC_CREDS).catch(() => {});
      }
      if (isDev) {
        await AsyncStorage.removeItem(KEY_BIOMETRIC_CREDS).catch(() => {});
      }
    } catch (_e) {}
  },
};

export const obtenerODesarrollarIdDispositivo = SecureStorage.obtenerODesarrollarIdDispositivo;

export default SecureStorage;
