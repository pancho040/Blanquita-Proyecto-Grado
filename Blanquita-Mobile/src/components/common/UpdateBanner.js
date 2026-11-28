import React, { useState, useEffect } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { setSoftUpdateListener } from "../../api/client";
import { Info, X } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";

/**
 * Banner no bloqueante de versión sugerida (Punto 5 / Cierre 1.3).
 */
export const UpdateBanner = () => {
  const colors = useThemeColors();
  const [visible, setVisible] = useState(false);
  const [sugeridaVersion, setSugeridaVersion] = useState("");

  useEffect(() => {
    setSoftUpdateListener((version) => {
      if (version) {
        setSugeridaVersion(version);
        setVisible(true);
      }
    });
  }, []);

  if (!visible) return null;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.isDark ? "#075985" : colors.primaryDark,
          borderBottomColor: colors.primary,
        },
      ]}
    >
      <View style={styles.leftIcon}>
        <Info size={18} color="#FFFFFF" />
      </View>
      <View style={styles.content}>
        <Text style={styles.title}>
          NUEVA VERSIÓN DISPONIBLE {sugeridaVersion ? `(v${sugeridaVersion})` : ""}
        </Text>
        <Text style={styles.message}>
          Hay una actualización lista. Puedes continuar trabajando y actualizar al terminar tu turno.
        </Text>
      </View>
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={() => setVisible(false)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel="Cerrar aviso"
      >
        <X size={18} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
  },
  leftIcon: {
    marginRight: 10,
  },
  content: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.4,
  },
  message: {
    fontSize: 11,
    color: "#F0F9FF",
    marginTop: 2,
    lineHeight: 15,
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
});

export default UpdateBanner;
