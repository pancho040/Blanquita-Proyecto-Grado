import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";

export const Card = ({
  children,
  title,
  icon: IconComponent = null,
  style = {},
  onPress = null,
  activeOpacity = 0.75,
}) => {
  const colors = useThemeColors();

  const cardThemeStyle = {
    backgroundColor: colors.card,
    borderColor: colors.border,
  };

  const content = (
    <>
      {(title || IconComponent) && (
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          {IconComponent && (
            <View style={styles.iconBox}>
              <IconComponent size={18} color={colors.primaryText} />
            </View>
          )}
          {title ? <Text style={[styles.title, { color: colors.text }]}>{title}</Text> : null}
        </View>
      )}
      {children}
    </>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={activeOpacity}
        accessibilityRole="button"
        style={[styles.card, cardThemeStyle, style]}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return <View style={[styles.card, cardThemeStyle, style]}>{content}</View>;
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 4, // DESIGN.md: Máximo 4px de radio
    padding: 16,
    borderWidth: 1,
    shadowOpacity: 0,
    elevation: 0,
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    borderBottomWidth: 1,
    paddingBottom: 8,
  },
  iconBox: {
    marginRight: 8,
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: -0.1,
  },
});

export default Card;
