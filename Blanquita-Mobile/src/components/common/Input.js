import React from "react";
import { View, Text, TextInput, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const Input = ({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  keyboardType = "default",
  autoCapitalize = "none",
  editable = true,
  error = null,
  icon: IconComponent = null,
  multiline = false,
  numberOfLines = 1,
  isNumeric = false,
  style = {},
  inputStyle = {},
}) => {
  const colors = useThemeColors();

  return (
    <View style={[styles.container, style]}>
      {label && <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>}
      <View
        style={[
          styles.inputWrapper,
          {
            backgroundColor: editable ? colors.inputBg : colors.surfaceSubtle,
            borderColor: error ? colors.danger : colors.borderStrong,
          },
          !editable && styles.disabledWrapper,
          error && { backgroundColor: colors.dangerLight },
        ]}
      >
        {IconComponent && (
          <View style={styles.iconContainer}>
            <IconComponent size={18} color={error ? colors.danger : colors.textMuted} />
          </View>
        )}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={secureTextEntry}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          editable={editable}
          multiline={multiline}
          numberOfLines={numberOfLines}
          style={[
            styles.input,
            { color: colors.text },
            multiline && { minHeight: numberOfLines * 24, height: undefined, paddingVertical: 10, textAlignVertical: "top" },
            isNumeric && styles.numericText,
            inputStyle,
          ]}
        />
      </View>
      {error ? <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    marginBottom: 6,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1, // DESIGN.md: 1px sólido
    borderRadius: 4, // DESIGN.md: Máximo 4px
    paddingHorizontal: 12,
    minHeight: 48,
  },
  disabledWrapper: {
    opacity: 0.7,
  },
  iconContainer: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    height: 48,
    fontSize: 15,
  },
  numericText: {
    fontVariant: ["tabular-nums"],
  },
  errorText: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
});

export default Input;
