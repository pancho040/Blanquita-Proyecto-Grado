import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const ErrorState = ({
  titulo = "Ocurrió un problema",
  mensaje = "No se pudieron obtener los datos. Verifique su conexión.",
  onReintentar,
  textoBoton = "REINTENTAR",
  style,
}) => {
  const colors = useThemeColors();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.dangerLight,
          borderColor: colors.dangerBorder,
        },
        style,
      ]}
    >
      <Text style={[styles.title, { color: colors.danger }]}>{titulo}</Text>
      <Text style={[styles.message, { color: colors.textSecondary }]}>{mensaje}</Text>
      {onReintentar && (
        <TouchableOpacity
          style={[
            styles.button,
            { backgroundColor: colors.isDark ? "#B91C1C" : colors.danger },
          ]}
          onPress={onReintentar}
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
    padding: 20,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: "center",
    marginVertical: 12,
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 4,
    textAlign: "center",
  },
  message: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  button: {
    marginTop: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 4,
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
});

export default ErrorState;
