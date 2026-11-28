import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const EmptyState = ({
  titulo = "Sin registros disponibles",
  mensaje = "No hay datos para mostrar en este momento.",
  textoBoton,
  onPressBoton,
  icon: IconComponent = null,
  style,
}) => {
  const colors = useThemeColors();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      {IconComponent && (
        <View
          style={[
            styles.iconBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <IconComponent size={28} color={colors.textMuted} />
        </View>
      )}
      <Text style={[styles.title, { color: colors.text }]}>{titulo}</Text>
      <Text style={[styles.message, { color: colors.textMuted }]}>{mensaje}</Text>
      {textoBoton && onPressBoton && (
        <TouchableOpacity
          style={[
            styles.button,
            { backgroundColor: colors.isDark ? colors.primary : colors.primaryDark },
          ]}
          onPress={onPressBoton}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={textoBoton}
        >
          <Text style={styles.buttonText}>{textoBoton}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 4,
    marginVertical: 12,
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 6,
  },
  message: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  button: {
    marginTop: 16,
    borderRadius: 4,
    minHeight: 48,
    paddingHorizontal: 20,
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
});

export default EmptyState;
