import React from "react";
import {
  TouchableOpacity,
  Text,
  ActivityIndicator,
  StyleSheet,
  View,
} from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const Button = ({
  title,
  onPress,
  variant = "primary", // "primary" | "secondary" | "success" | "danger" | "outline"
  size = "md",          // "sm" | "md" | "lg"
  loading = false,
  disabled = false,
  icon: IconComponent = null,
  style = {},
  textStyle = {},
  accessibilityLabel,
}) => {
  const colors = useThemeColors();
  const isDisabled = Boolean(disabled || loading);

  const getBackgroundColor = () => {
    if (disabled) return colors.disabledBg;
    switch (variant) {
      case "primary":
        // AA contrast: #157A9E en claro (>= 4.5:1 con blanco) / #1C96C5 en oscuro
        return colors.isDark ? colors.primary : colors.primaryDark;
      case "secondary":
        return colors.surface;
      case "success":
        return colors.isDark ? "#15803D" : colors.success;
      case "danger":
        return colors.isDark ? "#B91C1C" : colors.danger;
      case "outline":
        return "transparent";
      default:
        return colors.isDark ? colors.primary : colors.primaryDark;
    }
  };

  const getTextColor = () => {
    if (disabled) return colors.disabledText;
    if (variant === "outline") return colors.primaryText;
    if (variant === "secondary") return colors.text;
    return "#FFFFFF";
  };

  const getBorderColor = () => {
    if (disabled) return colors.disabledBg;
    if (variant === "secondary") return colors.borderStrong;
    if (variant === "outline") return colors.isDark ? colors.primaryDark : colors.primaryDark;
    return "transparent";
  };

  const getPadding = () => {
    switch (size) {
      case "sm":
      case "small":
        return { paddingVertical: 8, paddingHorizontal: 12, minHeight: 44 };
      case "lg":
      case "large":
        return { paddingVertical: 14, paddingHorizontal: 20, minHeight: 52 };
      default:
        return { paddingVertical: 12, paddingHorizontal: 16, minHeight: 48 };
    }
  };

  const fgColor = getTextColor();

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: isDisabled, busy: Boolean(loading) }}
      style={[
        styles.base,
        getPadding(),
        { backgroundColor: getBackgroundColor() },
        (variant === "outline" || variant === "secondary") && {
          borderWidth: 1,
          borderColor: getBorderColor(),
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fgColor} size="small" />
      ) : (
        <View style={styles.contentRow}>
          {IconComponent && (
            <View style={styles.iconContainer}>
              <IconComponent
                size={size === "sm" || size === "small" ? 16 : 18}
                color={fgColor}
              />
            </View>
          )}
          <Text
            style={[
              styles.text,
              {
                color: fgColor,
                fontSize:
                  size === "sm" || size === "small"
                    ? 13
                    : size === "lg" || size === "large"
                    ? 15
                    : 14,
              },
              textStyle,
            ]}
          >
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: 4, // DESIGN.md: Máximo 4px de radio
    alignItems: "center",
    justifyContent: "center",
    elevation: 0,
    shadowOpacity: 0,
  },
  contentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  iconContainer: {
    marginRight: 8,
  },
  text: {
    fontWeight: "700",
    letterSpacing: 0.2,
  },
});

export default Button;
