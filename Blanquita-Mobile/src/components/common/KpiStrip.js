import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

/**
 * Franja canónica de indicadores KPI para pantallas operativas (DESIGN.md).
 * Radio 4px, borde sólido 1px, números tabulares y tokens dinámicos Claro/Oscuro.
 */
export const KpiStrip = ({ items = [], style }) => {
  const colors = useThemeColors();

  const resolveTone = (tone) => {
    switch (tone) {
      case "primary":
        return {
          bg: colors.primaryLight,
          border: colors.primaryBorder,
          value: colors.primaryText,
          icon: colors.primaryText,
        };
      case "success":
        return {
          bg: colors.successLight,
          border: colors.successBorder,
          value: colors.success,
          icon: colors.success,
        };
      case "warning":
        return {
          bg: colors.warningLight,
          border: colors.warningBorder,
          value: colors.warning,
          icon: colors.warning,
        };
      case "danger":
        return {
          bg: colors.dangerLight,
          border: colors.dangerBorder,
          value: colors.danger,
          icon: colors.danger,
        };
      case "info":
        return {
          bg: colors.infoLight,
          border: colors.infoBorder,
          value: colors.info,
          icon: colors.info,
        };
      default:
        return {
          bg: colors.surface,
          border: colors.border,
          value: colors.text,
          icon: colors.textSecondary,
        };
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <View style={[styles.row, style]}>
      {items.map((item, idx) => {
        const toneColors = resolveTone(item.tone);
        const IconComp = item.icon || null;
        return (
          <View
            key={item.key || item.label || String(idx)}
            style={[
              styles.tile,
              {
                backgroundColor: toneColors.bg,
                borderColor: toneColors.border,
              },
            ]}
          >
            <View style={styles.labelRow}>
              {IconComp && <IconComp size={13} color={toneColors.icon} />}
              <Text style={[styles.label, { color: colors.textMuted }]} numberOfLines={1}>
                {item.label}
              </Text>
            </View>
            <Text style={[styles.value, { color: toneColors.value }]} numberOfLines={1}>
              {item.value}
            </Text>
            {item.subtitle ? (
              <Text style={[styles.subtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.subtitle}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 8,
  },
  tile: {
    flex: 1,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minWidth: 0,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
  },
  label: {
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  value: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  subtitle: {
    fontSize: 10,
    marginTop: 2,
    fontWeight: "500",
  },
});

export default KpiStrip;
