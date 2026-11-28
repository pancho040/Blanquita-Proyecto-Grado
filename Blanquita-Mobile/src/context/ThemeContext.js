import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from "react";
import * as RN from "react-native";
import { Colors, DarkColors, getThemeColors } from "../constants/Colors";

export const THEME_STORAGE_KEY = "@blanquita_tema";

// Carga segura de AsyncStorage para compatibilidad con tests aislados en Node
let AsyncStorage = null;
try {
  const mod = require("@react-native-async-storage/async-storage");
  AsyncStorage = mod?.default || mod;
} catch (_err) {
  AsyncStorage = null;
}

// Carga segura de temas base de React Navigation v7 (incluye fonts requeridos)
let NavDefaultTheme = {
  dark: false,
  fonts: {
    regular: { fontFamily: "System", fontWeight: "400" },
    medium: { fontFamily: "System", fontWeight: "500" },
    bold: { fontFamily: "System", fontWeight: "700" },
    heavy: { fontFamily: "System", fontWeight: "800" },
  },
};
let NavDarkTheme = {
  ...NavDefaultTheme,
  dark: true,
};
try {
  const navMod = require("@react-navigation/native");
  if (navMod?.DefaultTheme) NavDefaultTheme = navMod.DefaultTheme;
  if (navMod?.DarkTheme) NavDarkTheme = navMod.DarkTheme;
} catch (_err) {
  // Fallback seguro en entornos de prueba
}

const useSafeColorScheme =
  typeof RN.useColorScheme === "function" ? RN.useColorScheme : () => "light";

export function buildNavigationTheme(isDark, palette = getThemeColors(isDark)) {
  const base = isDark ? NavDarkTheme : NavDefaultTheme;
  return {
    ...base,
    dark: Boolean(isDark),
    colors: {
      ...(base.colors || {}),
      primary: palette.primary,
      background: palette.background,
      card: palette.surface,
      text: palette.text,
      border: palette.border,
      notification: palette.accent,
    },
  };
}

const defaultContextValue = {
  tema: "system",
  isDark: false,
  colors: Colors,
  setTema: () => {},
  toggleTema: () => {},
  navigationTheme: buildNavigationTheme(false, Colors),
};

const ThemeContext = createContext(defaultContextValue);

export const ThemeProvider = ({ children, initialTema = "system" }) => {
  const systemScheme = useSafeColorScheme();
  const [tema, setTemaState] = useState(initialTema);

  useEffect(() => {
    let mounted = true;
    const cargarTema = async () => {
      try {
        if (!AsyncStorage || typeof AsyncStorage.getItem !== "function") return;
        const guardado = await AsyncStorage.getItem(THEME_STORAGE_KEY);
        if (mounted && (guardado === "light" || guardado === "dark" || guardado === "system")) {
          setTemaState(guardado);
        }
      } catch (_err) {
        // Ignorar fallos de lectura en arranque
      }
    };
    cargarTema();
    return () => {
      mounted = false;
    };
  }, []);

  const isDark = useMemo(() => {
    if (tema === "dark") return true;
    if (tema === "light") return false;
    return systemScheme === "dark";
  }, [tema, systemScheme]);

  const colors = useMemo(() => (isDark ? DarkColors : Colors), [isDark]);

  const setTema = useCallback(async (nuevoTema) => {
    if (nuevoTema !== "light" && nuevoTema !== "dark" && nuevoTema !== "system") {
      return;
    }
    setTemaState(nuevoTema);
    try {
      if (AsyncStorage && typeof AsyncStorage.setItem === "function") {
        await AsyncStorage.setItem(THEME_STORAGE_KEY, nuevoTema);
      }
    } catch (_err) {
      // Ignorar error de persistencia
    }
  }, []);

  const toggleTema = useCallback(() => {
    const siguiente = isDark ? "light" : "dark";
    setTema(siguiente);
  }, [isDark, setTema]);

  const navigationTheme = useMemo(
    () => buildNavigationTheme(isDark, colors),
    [isDark, colors]
  );

  const value = useMemo(
    () => ({
      tema,
      isDark,
      colors,
      setTema,
      toggleTema,
      navigationTheme,
    }),
    [tema, isDark, colors, setTema, toggleTema, navigationTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => {
  const ctx = useContext(ThemeContext);
  return ctx || defaultContextValue;
};

export const useThemeColors = () => {
  const ctx = useContext(ThemeContext);
  return (ctx && ctx.colors) || Colors;
};

export default ThemeContext;
