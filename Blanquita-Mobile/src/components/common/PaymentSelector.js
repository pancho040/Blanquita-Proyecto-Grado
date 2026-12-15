import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { validarPagoComprobante, esMetodoDigital } from "../../utils/paymentValidator";

export { validarPagoComprobante };

export const PaymentSelector = ({
  metodoSeleccionado,
  onSeleccionarMetodo,
  selectedMethod,
  onSelectMethod,
  ocultarCredito = false,
}) => {
  const colors = useThemeColors();
  const metodoActual = metodoSeleccionado || selectedMethod;
  const handlerSeleccion = onSeleccionarMetodo || onSelectMethod || (() => {});

  const metodos = [
    { id: "EFECTIVO", label: "Efectivo" },
    { id: "QR_TRANSFERENCIA", label: "QR / Transferencia", badge: "Foto Obligatoria" },
    ...(!ocultarCredito ? [{ id: "CREDITO", label: "Crédito" }] : []),
    { id: "MIXTO", label: "Mixto" },
  ];

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>Método de Pago</Text>
      <View style={styles.grid}>
        {metodos.map((m) => {
          const activo =
            metodoActual === m.id ||
            (m.id === "QR_TRANSFERENCIA" && esMetodoDigital(metodoActual));
          return (
            <TouchableOpacity
              key={m.id}
              style={[
                styles.opcion,
                {
                  backgroundColor: activo ? colors.primaryLight : colors.surface,
                  borderColor: activo ? colors.primaryDark : colors.border,
                },
              ]}
              onPress={() => handlerSeleccion(m.id)}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Método de pago ${m.label}`}
              accessibilityState={{ selected: activo }}
            >
              <Text
                style={[
                  styles.opcionTexto,
                  { color: activo ? colors.primaryText : colors.text },
                ]}
              >
                {m.label}
              </Text>
              {m.badge && (
                <View
                  style={[
                    styles.badgeWarning,
                    {
                      backgroundColor: colors.warningLight,
                      borderColor: colors.warningBorder,
                    },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: colors.warning }]}>{m.badge}</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 8,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  opcion: {
    flexBasis: "48%",
    borderWidth: 1,
    borderRadius: 4,
    paddingVertical: 12,
    paddingHorizontal: 10,
    minHeight: 52,
    justifyContent: "center",
    alignItems: "center",
  },
  opcionTexto: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  badgeWarning: {
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeText: {
    fontSize: 9.5,
    fontWeight: "700",
  },
});

export default PaymentSelector;
