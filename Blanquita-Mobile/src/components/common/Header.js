import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Image, Alert, ActivityIndicator } from "react-native";
import { Wifi, WifiOff, RefreshCw, User, ChevronLeft, LogOut, Sun, Moon } from "lucide-react-native";
import { useTheme } from "../../context/ThemeContext";
import { useNetwork } from "../../context/NetworkContext";
import { useAuth } from "../../context/AuthContext";
import { useNavigation } from "@react-navigation/native";

export const Header = ({
  title,
  titulo,
  subtitle,
  subtitulo,
  onPerfilPress,
  showBackButton = false,
  onBackPress = null,
  showSyncButton = false,
  showActualizarButton = undefined,
  showLogoutButton = false,
  showThemeToggle = false,
  onActualizarPress = null,
  onLogoutPress = null,
  showLogo = undefined,
  rightElement = null,
}) => {
  const navigation = useNavigation();
  const { isDark, colors, toggleTema } = useTheme();
  const {
    isOnline,
    syncInProgress,
    forzarSincronizacion,
    actualizandoDatos,
    refrescarDatosServidor,
  } = useNetwork();
  const { token, estaAutenticado, cerrarSesionConConfirmacion } = useAuth();

  const textoTitulo = title || titulo || "Blanquita";
  const textoSubtitulo = subtitle || subtitulo;
  const effectiveShowLogo = showLogo !== undefined ? showLogo : !showBackButton;
  const effectiveShowActualizar =
    showActualizarButton !== undefined ? showActualizarButton : !showBackButton;

  const handleBack = () => {
    if (onBackPress) {
      onBackPress();
    } else if (navigation?.canGoBack && navigation.canGoBack()) {
      navigation.goBack();
    } else if (navigation?.goBack) {
      navigation.goBack();
    }
  };

  const handleSync = async () => {
    if (forzarSincronizacion) {
      await forzarSincronizacion(token);
    }
  };

  const handleActualizar = async () => {
    if (onActualizarPress) {
      await onActualizarPress();
      return;
    }
    if (!isOnline) {
      Alert.alert(
        "Sin Conexión",
        "No hay conexión a internet para actualizar datos desde el servidor central."
      );
      return;
    }
    const res = await refrescarDatosServidor();
    if (res && res.exito) {
      Alert.alert("Actualizado", "Datos actualizados correctamente desde el servidor central.");
    } else {
      Alert.alert("Aviso", res?.error || res?.mensaje || "No se pudo actualizar en este momento.");
    }
  };

  const handleLogout = () => {
    if (onLogoutPress) {
      onLogoutPress();
    } else if (cerrarSesionConConfirmacion) {
      cerrarSesionConConfirmacion();
    }
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.leftSection}>
        {showBackButton && (
          <TouchableOpacity
            onPress={handleBack}
            style={styles.backBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Volver"
            accessibilityRole="button"
          >
            <ChevronLeft size={22} color={colors.text} />
          </TouchableOpacity>
        )}

        {effectiveShowLogo && (
          <Image
            source={require("../../../assets/LogoBlanquita.webp")}
            style={[
              styles.logo,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
              },
            ]}
            resizeMode="contain"
          />
        )}

        <View style={styles.infoCol}>
          <Text style={[styles.titulo, { color: colors.text }]} numberOfLines={1}>
            {textoTitulo}
          </Text>
          {textoSubtitulo ? (
            <Text style={[styles.subtitulo, { color: colors.primaryText }]} numberOfLines={1}>
              {textoSubtitulo}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.actionsRow}>
        {rightElement}

        {showThemeToggle && (
          <TouchableOpacity
            onPress={toggleTema}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            style={[
              styles.actionIconBtn,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}
            accessibilityLabel={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
            accessibilityRole="button"
          >
            {isDark ? (
              <Sun size={16} color={colors.warning} />
            ) : (
              <Moon size={16} color={colors.textSecondary} />
            )}
          </TouchableOpacity>
        )}

        {effectiveShowActualizar && estaAutenticado && (
          <TouchableOpacity
            onPress={handleActualizar}
            activeOpacity={0.7}
            disabled={actualizandoDatos || syncInProgress}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            style={[
              styles.actionIconBtn,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: "transparent",
              },
            ]}
            accessibilityLabel="Actualizar datos del servidor"
            accessibilityRole="button"
          >
            {actualizandoDatos ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <RefreshCw size={16} color={colors.textSecondary} />
            )}
          </TouchableOpacity>
        )}

        {showSyncButton && (
          <TouchableOpacity
            onPress={handleSync}
            activeOpacity={0.7}
            disabled={syncInProgress}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={isOnline ? "Estado en línea, sincronizar" : "Estado sin conexión"}
            style={[
              styles.syncBadge,
              {
                backgroundColor: isOnline ? colors.successLight : colors.dangerLight,
                borderColor: isOnline ? colors.successBorder : colors.dangerBorder,
              },
            ]}
          >
            {isOnline ? (
              <Wifi size={13} color={colors.success} />
            ) : (
              <WifiOff size={13} color={colors.danger} />
            )}
            <Text
              style={[
                styles.syncText,
                { color: isOnline ? colors.success : colors.danger },
              ]}
            >
              {syncInProgress ? "..." : isOnline ? "Online" : "Offline"}
            </Text>
          </TouchableOpacity>
        )}

        {showLogoutButton && estaAutenticado && (
          <TouchableOpacity
            onPress={handleLogout}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            style={[
              styles.actionIconBtn,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
            accessibilityLabel="Cerrar sesión"
            accessibilityRole="button"
          >
            <LogOut size={16} color={colors.danger} />
          </TouchableOpacity>
        )}

        {onPerfilPress && (
          <TouchableOpacity
            style={[
              styles.perfilBtn,
              { backgroundColor: colors.isDark ? colors.primary : colors.primaryDark },
            ]}
            onPress={onPerfilPress}
            activeOpacity={0.7}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
            accessibilityLabel="Perfil de usuario"
            accessibilityRole="button"
          >
            <User size={16} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    elevation: 0,
    shadowOpacity: 0,
  },
  leftSection: {
    flex: 1,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 8,
  },
  backBtn: {
    marginRight: 6,
    minWidth: 36,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  logo: {
    width: 28,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    marginRight: 10,
    flexShrink: 0,
  },
  infoCol: {
    flex: 1,
    flexShrink: 1,
    minWidth: 0,
  },
  titulo: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  subtitulo: {
    fontSize: 11.5,
    fontWeight: "700",
    marginTop: 1,
    flexShrink: 1,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  actionIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  syncBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    minHeight: 32,
    borderRadius: 4,
    borderWidth: 1,
    gap: 4,
  },
  syncText: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  perfilBtn: {
    width: 36,
    height: 36,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
});

export default Header;
