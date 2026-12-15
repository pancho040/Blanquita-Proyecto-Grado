import React, { useState, useEffect } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

/**
 * Selector numérico incremental accesible (DESIGN.md).
 * Garantiza targets táctiles >= 44x44pt, botón "-" en rojo visible,
 * entrada numérica directa editable por teclado respetando min/max,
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
  const [textoInput, setTextoInput] = useState(String(numericValue));

  useEffect(() => {
    setTextoInput(String(numericValue));
  }, [numericValue]);

  const ajustar = (delta) => {
    if (disabled || !onChange) return;
    const next = Math.max(min, Math.min(max, numericValue + delta));
    setTextoInput(String(next));
    if (next !== numericValue) {
      onChange(next);
    }
  };

  const handleChangeText = (rawText) => {
    if (disabled || !onChange) return;
    const soloDigitos = String(rawText || "").replace(/[^0-9]/g, "");
    setTextoInput(soloDigitos);

    if (soloDigitos === "") {
      const clampedEmpty = Math.max(min, 0);
      if (clampedEmpty !== numericValue) {
        onChange(clampedEmpty);
      }
      return;
    }

    const parsed = parseInt(soloDigitos, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(min, Math.min(max, parsed));
    if (clamped !== parsed) {
      setTextoInput(String(clamped));
    }
    if (clamped !== numericValue) {
      onChange(clamped);
    }
  };

  const handleBlur = () => {
    setTextoInput(String(numericValue));
  };

  const canDec = !disabled && numericValue > min;
  const canInc = !disabled && numericValue < max;

  const renderBtn = ({ label, delta, enabled, isPrimary = false, isDanger = false, a11yLabel }) => {
    let bgColor = colors.surface;
    let borderColor = colors.borderStrong;
    let txtColor = colors.text;

    if (!enabled) {
      bgColor = isDanger ? (colors.isDark ? "#2A1215" : "#FEF2F2") : colors.surfaceSubtle;
      borderColor = isDanger ? (colors.isDark ? "#7F1D1D" : "#FECACA") : colors.border;
      txtColor = isDanger ? (colors.isDark ? "#991B1B" : "#F87171") : colors.textMuted;
    } else if (isDanger) {
      bgColor = colors.isDark ? "#450A0A" : "#FEE2E2";
      borderColor = colors.isDark ? "#EF4444" : "#DC2626";
      txtColor = colors.isDark ? "#FCA5A5" : "#DC2626";
    } else if (isPrimary) {
      bgColor = colors.isDark ? colors.primary : colors.primaryDark;
      borderColor = colors.isDark ? colors.primary : colors.primaryDark;
      txtColor = "#FFFFFF";
    }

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
            opacity: enabled ? 1 : 0.6,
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
          isDanger: true,
          a11yLabel: `Disminuir ${accessibilityPrefix} en ${fastStep}`,
        })}

      {renderBtn({
        label: decLabel,
        delta: -step,
        enabled: canDec,
        isDanger: true,
        a11yLabel: `Disminuir ${accessibilityPrefix} en ${step}`,
      })}

      <View
        style={[
          styles.valueBox,
          {
            backgroundColor: colors.inputBg,
            borderColor: numericValue > 0 ? colors.borderFocus : colors.borderStrong,
          },
        ]}
        accessibilityLabel={`${accessibilityPrefix}: ${numericValue}${unitLabel ? ` ${unitLabel}` : ""}`}
      >
        <TextInput
          style={[
            styles.valueInput,
            { color: numericValue > 0 ? colors.primaryText : colors.text },
          ]}
          value={textoInput}
          onChangeText={handleChangeText}
          onBlur={handleBlur}
          editable={!disabled}
          keyboardType="numeric"
          selectTextOnFocus
          returnKeyType="done"
          accessibilityLabel={`Editar ${accessibilityPrefix}`}
        />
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
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  valueBox: {
    minWidth: 56,
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  valueInput: {
    minWidth: 44,
    paddingVertical: 2,
    paddingHorizontal: 2,
    textAlign: "center",
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  unitText: {
    fontSize: 10,
    fontWeight: "600",
    marginTop: 0,
  },
});

export default QuantityStepper;
