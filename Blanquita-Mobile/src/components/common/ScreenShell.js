import React from "react";
import { View, StyleSheet, KeyboardAvoidingView, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useThemeColors } from "../../context/ThemeContext";
import { Header } from "./Header";
import { OfflineBanner } from "./OfflineBanner";

/**
 * Contenedor canónico de pantalla para Blanquita-Mobile (DESIGN.md).
 * Integra SafeAreaView (react-native-safe-area-context), KeyboardAvoidingView opcional,
 * Header institucional, OfflineBanner y fondo dinámico Claro/Oscuro.
 */
export const ScreenShell = ({
  children,
  title,
  titulo,
  subtitle,
  subtitulo,
  headerProps = {},
  showHeader = true,
  showOfflineBanner = true,
  keyboardAvoiding = false,
  edges = ["top", "left", "right"],
  style,
  contentStyle,
}) => {
  const colors = useThemeColors();
  const safeBody = (
    <View style={[styles.body, contentStyle]}>
      {children}
    </View>
  );

  return (
    <SafeAreaView
      edges={edges}
      style={[styles.safeArea, { backgroundColor: colors.background }, style]}
    >
      {showHeader && (
        <Header
          title={title}
          titulo={titulo}
          subtitle={subtitle}
          subtitulo={subtitulo}
          {...headerProps}
        />
      )}
      {showOfflineBanner && <OfflineBanner />}
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
        >
          {safeBody}
        </KeyboardAvoidingView>
      ) : (
        safeBody
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  body: {
    flex: 1,
  },
});

export default ScreenShell;
