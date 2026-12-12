import React from "react";
import { View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity } from "react-native";
import { Settings, Sun, Moon, User, Wifi, WifiOff, LogOut, ShieldCheck } from "lucide-react-native";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { useNetwork } from "../../context/NetworkContext";
import { ScreenShell } from "../../components/common/ScreenShell";
import { Card } from "../../components/common/Card";
import { Button } from "../../components/common/Button";

export const AjustesScreen = () => {
  const { isDark, colors, toggleTema } = useTheme();
  const { user, cerrarSesionConConfirmacion } = useAuth() || {};
  const { isOnline, pendientes } = useNetwork() || {};

  const nombreUsuario =
    user?.nombre ||
    user?.NombreCompleto ||
    [user?.PrimerNombre, user?.ApellidoPaterno].filter(Boolean).join(" ") ||
    "Repartidor";

  const ciUsuario = user?.ci || user?.Ci || "—";

  return (
    <ScreenShell
      title="Ajustes"
      subtitle="Preferencias de la aplicación"
      showLogo={false}
      showThemeToggle={false}
      showLogout={false}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Perfil / Sesión */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <User size={16} color={colors.primaryText} />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Cuenta activa</Text>
          </View>

          <View style={[styles.row, { borderBottomColor: colors.border }]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Usuario</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{nombreUsuario}</Text>
          </View>
          <View style={[styles.row, { borderBottomColor: colors.border }]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Carnet de Identidad</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{ciUsuario}</Text>
          </View>
          <View style={[styles.row, styles.rowLast]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Rol</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>Agente de Reparto</Text>
          </View>
        </Card>

        {/* Apariencia */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            {isDark ? (
              <Moon size={16} color={colors.primaryText} />
            ) : (
              <Sun size={16} color={colors.primaryText} />
            )}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Apariencia</Text>
          </View>

          <TouchableOpacity
            style={[styles.row, styles.rowLast]}
            activeOpacity={0.75}
            onPress={toggleTema}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[styles.rowValue, { color: colors.text }]}>Modo oscuro</Text>
              <Text style={[styles.rowHint, { color: colors.textMuted }]}>
                Reduce el brillo de pantalla en jornadas con poca luz
              </Text>
            </View>
            <Switch
              value={Boolean(isDark)}
              onValueChange={toggleTema}
              trackColor={{ false: colors.borderStrong, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </TouchableOpacity>
        </Card>

        {/* Estado de red y respaldo automático */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            {isOnline ? (
              <Wifi size={16} color={colors.success} />
            ) : (
              <WifiOff size={16} color={colors.danger} />
            )}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Conexión y respaldo</Text>
          </View>

          <View style={[styles.row, { borderBottomColor: colors.border }]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Estado de red</Text>
            <Text
              style={[
                styles.rowValue,
                { color: isOnline ? colors.success : colors.danger },
              ]}
            >
              {isOnline ? "En línea" : "Sin conexión"}
            </Text>
          </View>

          <View style={[styles.row, styles.rowLast]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Respaldo automático</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>
              {pendientes > 0 ? `${pendientes} en espera de envío` : "Al día"}
            </Text>
          </View>
        </Card>

        {/* Información */}
        <Card style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <ShieldCheck size={16} color={colors.primaryText} />
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Aplicación</Text>
          </View>
          <View style={[styles.row, styles.rowLast]}>
            <Text style={[styles.rowLabel, { color: colors.textMuted }]}>Sistema</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>Papelera Blanquita · Reparto</Text>
          </View>
        </Card>

        {cerrarSesionConConfirmacion && (
          <Button
            title="Cerrar sesión"
            icon={LogOut}
            variant="danger"
            size="large"
            onPress={cerrarSesionConConfirmacion}
            style={styles.logoutBtn}
          />
        )}
      </ScrollView>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  sectionCard: {
    padding: 14,
    marginBottom: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  rowLast: {
    borderBottomWidth: 0,
    paddingBottom: 2,
  },
  rowLabel: {
    fontSize: 13,
    fontWeight: "500",
  },
  rowValue: {
    fontSize: 13,
    fontWeight: "600",
  },
  rowHint: {
    fontSize: 11.5,
    marginTop: 2,
  },
  logoutBtn: {
    marginTop: 6,
  },
});

export default AjustesScreen;
