import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

/**
 * Selector numérico incremental accesible (DESIGN.md).
 * Garantiza targets táctiles >= 44x44pt, etiquetas explícitas (-5, -1, +1, +5 o -/+),
 * cifras tabulares y contraste WCAG AA en modo claro y oscuro.
 */
export const QuantityStepper = ({
  value = 0,
  onChange,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  step = 1,
  fastStep = 0,
  unitLabel = "",
  disabled = false,
  accessibilityPrefix = "Cantidad",
  style,
}) => {
  const colors = useThemeColors();
  const numericValue = Number.isFinite(Number(value)) ? Number(value) : 0;

  const ajustar = (delta) => {
    if (disabled || !onChange) return;
    const next = Math.max(min, Math.min(max, numericValue + delta));
    if (next !== numericValue) {
      onChange(next);
    }
  };

  const canDec = !disabled && numericValue > min;
  const canInc = !disabled && numericValue < max;

  const renderBtn = ({ label, delta, enabled, isPrimary = false, a11yLabel }) => {
    const bgColor = !enabled
      ? colors.surfaceSubtle
      : isPrimary
      ? colors.isDark
        ? colors.primary
        : colors.primaryDark
      : colors.surface;
    const borderColor = !enabled
      ? colors.border
      : isPrimary
      ? colors.isDark
        ? colors.primary
        : colors.primaryDark
      : colors.borderStrong;
    const txtColor = !enabled
      ? colors.textMuted
      : isPrimary
      ? "#FFFFFF"
      : colors.text;

    return (
      <TouchableOpacity
        onPress={() => ajustar(delta)}
        disabled={!enabled}
        activeOpacity={0.75}
        style={[
          styles.btn,
          {
            backgroundColor: bgColor,
            borderColor,
            opacity: enabled ? 1 : 0.55,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ disabled: !enabled }}
      >
        <Text style={[styles.btnText, { color: txtColor }]}>{label}</Text>
      </TouchableOpacity>
    );
  };

  const showFast = Number(fastStep) > 0;
  const decLabel = showFast ? `-${step}` : "-";
  const incLabel = showFast ? `+${step}` : "+";

  return (
    <View style={[styles.row, style]}>
      {showFast &&
        renderBtn({
          label: `-${fastStep}`,
          delta: -fastStep,
          enabled: canDec,
          a11yLabel: `Disminuir ${accessibilityPrefix} en ${fastStep}`,
        })}

      {renderBtn({
        label: decLabel,
        delta: -step,
        enabled: canDec,
        a11yLabel: `Disminuir ${accessibilityPrefix} en ${step}`,
      })}

      <View
        style={[
          styles.valueBox,
          {
            backgroundColor: colors.inputBg,
            borderColor: numericValue > 0 ? colors.borderFocus : colors.border,
          },
        ]}
        accessibilityLabel={`${accessibilityPrefix}: ${numericValue}${unitLabel ? ` ${unitLabel}` : ""}`}
      >
        <Text
          style={[
            styles.valueText,
            { color: numericValue > 0 ? colors.primaryText : colors.text },
          ]}
        >
          {numericValue}
        </Text>
        {unitLabel ? (
          <Text style={[styles.unitText, { color: colors.textMuted }]}>{unitLabel}</Text>
        ) : null}
      </View>

      {renderBtn({
        label: incLabel,
        delta: step,
        enabled: canInc,
        isPrimary: true,
        a11yLabel: `Aumentar ${accessibilityPrefix} en ${step}`,
      })}

      {showFast &&
        renderBtn({
          label: `+${fastStep}`,
          delta: fastStep,
          enabled: canInc,
          isPrimary: true,
          a11yLabel: `Aumentar ${accessibilityPrefix} en ${fastStep}`,
        })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  btn: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  valueBox: {
    minWidth: 52,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  valueText: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  unitText: {
    fontSize: 10,
    fontWeight: "600",
    marginTop: 1,
  },
});

export default QuantityStepper;
