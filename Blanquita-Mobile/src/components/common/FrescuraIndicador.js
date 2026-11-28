import React, { useState, useEffect } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { formatearFrescura } from "../../utils/frescuraHelper";
import { Clock, AlertTriangle, RefreshCw } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const FrescuraIndicador = ({ ultimaSincronizacion, onActualizar, cargando = false }) => {
  const colors = useThemeColors();
  const [frescura, setFrescura] = useState(() => formatearFrescura(ultimaSincronizacion));

  useEffect(() => {
    setFrescura(formatearFrescura(ultimaSincronizacion));
    const timer = setInterval(() => {
      setFrescura(formatearFrescura(ultimaSincronizacion));
    }, 30000);

    return () => clearInterval(timer);
  }, [ultimaSincronizacion]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.tiempoFila}>
        <Clock size={12} color={colors.textMuted} />
        <Text style={[styles.tiempoTexto, { color: colors.textMuted }]}>{frescura.texto}</Text>
      </View>

      {frescura.desactualizado && (
        <TouchableOpacity
          style={[
            styles.avisoDesactualizado,
            {
              backgroundColor: colors.warningLight,
              borderColor: colors.warningBorder,
            },
          ]}
          onPress={onActualizar}
          disabled={cargando}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Actualizar datos desactualizados"
        >
          <View style={styles.avisoContenido}>
            <AlertTriangle size={14} color={colors.warning} />
            <Text style={[styles.avisoTexto, { color: colors.warning }]}>
              {frescura.mensajeAdvertencia}
            </Text>
          </View>
          <RefreshCw
            size={13}
            color={colors.warning}
            style={cargando ? styles.rotando : null}
          />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tiempoFila: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  tiempoTexto: {
    fontSize: 11,
    fontWeight: "500",
  },
  avisoDesactualizado: {
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  avisoContenido: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flex: 1,
  },
  avisoTexto: {
    fontSize: 11,
    fontWeight: "700",
    flex: 1,
  },
  rotando: {
    opacity: 0.5,
  },
});

export default FrescuraIndicador;
