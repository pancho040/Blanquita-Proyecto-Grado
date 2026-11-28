import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const Badge = ({
  text,
  texto,
  variant = "neutral",
  variante,
  icon: IconComponent = null,
  isNumeric = false,
  style = {},
  textStyle = {},
}) => {
  const colors = useThemeColors();
  const label = text || texto || "";
  const rawVariant = variant || variante || "neutral";
  const v = String(rawVariant).trim().toUpperCase();

  const getColores = () => {
    switch (v) {
      case "SUCCESS":
      case "ENTREGADO":
      case "ENTREGADA":
      case "PAGADO":
      case "APROBADO":
      case "RENDIDO":
      case "COMPLETADO":
      case "COMPLETADA":
      case "SINCRONIZADO":
      case "ONLINE":
        return {
          bg: colors.successLight,
          text: colors.success,
          border: colors.successBorder,
        };
      case "DANGER":
      case "ERROR":
      case "NO_ENTREGADO":
      case "RECHAZADO":
      case "ANULADO":
      case "CANCELADO":
      case "VENCIDO":
      case "FALTANTE":
      case "REQUIERE_CORRECCION":
      case "OFFLINE":
        return {
          bg: colors.dangerLight,
          text: colors.danger,
          border: colors.dangerBorder,
        };
      case "WARNING":
      case "PENDIENTE":
      case "PENDIENTE_APROBACION":
      case "EN_RUTA":
      case "EN_TRANSITO":
      case "OBSERVADO":
      case "PARCIAL":
      case "CREDITO":
        return {
          bg: colors.warningLight,
          text: colors.warning,
          border: colors.warningBorder,
        };
      case "PRIMARY":
      case "INFO":
      case "EN_CAMINO":
      case "EN_CURSO":
      case "BANDEO":
      case "FIRMADO":
      case "HISTORIAL":
      case "ACTIVO":
        return {
          bg: colors.infoLight,
          text: colors.info,
          border: colors.infoBorder,
        };
      default:
        return {
          bg: colors.surfaceSubtle,
          text: colors.textSecondary,
          border: colors.border,
        };
    }
  };

  const c = getColores();

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: c.bg, borderColor: c.border },
        style,
      ]}
    >
      {IconComponent && (
        <IconComponent size={12} color={c.text} style={styles.icon} />
      )}
      <Text
        style={[
          styles.text,
          { color: c.text },
          isNumeric && styles.tabularText,
          textStyle,
        ]}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4, // DESIGN.md: Máximo 4px
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  icon: {
    marginRight: 4,
  },
  text: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.1,
  },
  tabularText: {
    fontVariant: ["tabular-nums"],
  },
});

export default Badge;
