import React from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { AlertTriangle, LogOut, X } from "lucide-react-native";
import { ModalShell } from "./ModalShell";
import { Button } from "./Button";

/**
 * Modal de Advertencia y Confirmación Explícita de Cierre de Sesión (Punto 6).
 * Se activa si el chofer intenta cerrar sesión con dinero en cola.
 */
export const ConfirmarLogoutConDineroModal = ({
  visible,
  resumenBloqueo,
  onCancelar,
  onConfirmarForzar,
}) => {
  const colors = useThemeColors();
  if (!visible || !resumenBloqueo) return null;

  const {
    cantidad,
    montoTotal,
    desgloseReintentables = [],
    desgloseNoReintentables = [],
  } = resumenBloqueo;

  return (
    <ModalShell
      visible={visible}
      onClose={onCancelar}
      title="DINERO SIN SINCRONIZAR"
      icon={AlertTriangle}
      iconColor={colors.warning}
      keyboardAvoiding={false}
      maxWidth={420}
    >
      <ScrollView
        style={styles.modalScroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
      >
        <Text style={[styles.sub, { color: colors.textSecondary }]}>
          Tienes <Text style={[styles.bold, { color: colors.text }]}>{cantidad} cobro(s)</Text> en cola por un total de:
        </Text>
        <Text style={[styles.montoPrincipal, { color: colors.primaryText }]}>
          Bs. {Number(montoTotal || 0).toFixed(2)}
        </Text>

        <View
          style={[
            styles.desgloseContenedor,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
          ]}
        >
          {desgloseReintentables.map((item, idx) => (
            <View
              key={item.id || String(idx)}
              style={[styles.itemRow, { borderBottomColor: colors.border }]}
            >
              <View style={styles.itemInfoCol}>
                <Text style={[styles.itemCliente, { color: colors.text }]} numberOfLines={1}>
                  {item.cliente}
                </Text>
                <Text style={[styles.itemTipo, { color: colors.textMuted }]}>{item.tipo}</Text>
              </View>
              <Text style={[styles.itemMonto, { color: colors.text }]}>
                Bs. {Number(item.monto || 0).toFixed(2)}
              </Text>
            </View>
          ))}

          {desgloseNoReintentables.length > 0 ? (
            <View style={styles.noReintentablesBox}>
              <Text style={[styles.noReintentablesTitle, { color: colors.warning }]}>
                Validaciones del servidor ({desgloseNoReintentables.length}):
              </Text>
              <Text style={[styles.noReintentablesSub, { color: colors.textMuted }]}>
                No bloquean el cierre ya que son observaciones permanentes.
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={[styles.advertencia, { color: colors.danger }]}>
          Si sales ahora, los cobros no sincronizados podrían perderse si se borran los datos del dispositivo.
        </Text>

        <View style={styles.actionsContainer}>
          <Button
            title="CANCELAR Y SINCRONIZAR"
            icon={X}
            onPress={onCancelar}
            variant="primary"
            accessibilityLabel="Cancelar y sincronizar dinero"
          />
          <Button
            title="CERRAR SESIÓN DE TODOS MODOS"
            icon={LogOut}
            onPress={onConfirmarForzar}
            variant="danger"
            accessibilityLabel="Cerrar sesión de todos modos"
          />
        </View>
      </ScrollView>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  modalScroll: {
    maxHeight: "100%",
  },
  scrollContent: {
    padding: 18,
    alignItems: "center",
  },
  sub: {
    fontSize: 13,
    textAlign: "center",
    lineHeight: 18,
  },
  bold: {
    fontWeight: "700",
  },
  montoPrincipal: {
    fontSize: 22,
    fontWeight: "900",
    marginVertical: 8,
    fontVariant: ["tabular-nums"],
  },
  desgloseContenedor: {
    width: "100%",
    maxHeight: 150,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  itemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  itemInfoCol: {
    flex: 1,
    flexShrink: 1,
    paddingRight: 8,
  },
  itemCliente: {
    fontSize: 12,
    fontWeight: "700",
  },
  itemTipo: {
    fontSize: 10.5,
    marginTop: 1,
  },
  itemMonto: {
    fontSize: 12.5,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  noReintentablesBox: {
    paddingVertical: 8,
  },
  noReintentablesTitle: {
    fontSize: 11,
    fontWeight: "700",
  },
  noReintentablesSub: {
    fontSize: 10.5,
    marginTop: 1,
  },
  advertencia: {
    fontSize: 11.5,
    textAlign: "center",
    lineHeight: 16,
    marginBottom: 14,
    fontWeight: "600",
  },
  actionsContainer: {
    width: "100%",
    gap: 8,
  },
});

export default ConfirmarLogoutConDineroModal;
