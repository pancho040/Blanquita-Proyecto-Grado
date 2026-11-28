import React from "react";
import { View, Text, ActivityIndicator, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const LoadingState = ({ mensaje = "Cargando...", style }) => {
  const colors = useThemeColors();

  return (
    <View style={[styles.container, style]}>
      <ActivityIndicator size="large" color={colors.primaryText} />
      <Text style={[styles.text, { color: colors.textSecondary }]}>{mensaje}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: "600",
  },
});

export default LoadingState;
