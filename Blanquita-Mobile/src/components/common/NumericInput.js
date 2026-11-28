import React from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const NumericInput = ({
  label,
  value,
  onChangeText,
  placeholder = "0.00",
  moneda = "Bs",
  editable = true,
  error,
}) => {
  const colors = useThemeColors();

  return (
    <View style={styles.container}>
      {label && <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>}
      <View
        style={[
          styles.inputWrapper,
          {
            backgroundColor: editable ? colors.inputBg : colors.surfaceSubtle,
            borderColor: error ? colors.danger : colors.borderStrong,
          },
          error && { backgroundColor: colors.dangerLight },
        ]}
      >
        {moneda && <Text style={[styles.moneda, { color: colors.textSecondary }]}>{moneda}</Text>}
        <TextInput
          style={[styles.input, { color: colors.text }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          keyboardType="numeric"
          editable={editable}
        />
      </View>
      {error && <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 4,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 4,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  moneda: {
    fontSize: 15,
    fontWeight: "700",
    marginRight: 6,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontVariant: ["tabular-nums"],
    paddingVertical: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
});

export default NumericInput;
