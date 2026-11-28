import React from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { X } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";

/**
 * Contenedor canónico de modales para Blanquita-Mobile (DESIGN.md).
 * Radio máximo 6px, borde de 1px, botón de cierre >= 48x48 y soporte completo Claro/Oscuro.
 */
export const ModalShell = ({
  visible,
  onClose,
  title,
  titulo,
  subtitle,
  subtitulo,
  icon: IconComponent = null,
  iconColor = null,
  children,
  footer = null,
  dismissible = true,
  keyboardAvoiding = true,
  maxWidth = 440,
  cardStyle,
  animationType = "fade",
}) => {
  const colors = useThemeColors();
  const headerTitle = title || titulo || "";
  const headerSubtitle = subtitle || subtitulo || "";

  const modalCard = (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.borderStrong,
          maxWidth,
        },
        cardStyle,
      ]}
    >
      {(headerTitle || IconComponent || (dismissible && onClose)) && (
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <View style={styles.headerLeft}>
            {IconComponent && (
              <View
                style={[
                  styles.iconBadge,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <IconComponent size={18} color={iconColor || colors.primaryText} />
              </View>
            )}
            <View style={styles.headerTextCol}>
              {headerTitle ? (
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
                  {headerTitle}
                </Text>
              ) : null}
              {headerSubtitle ? (
                <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={2}>
                  {headerSubtitle}
                </Text>
              ) : null}
            </View>
          </View>

          {dismissible && onClose && (
            <TouchableOpacity
              onPress={onClose}
              style={[
                styles.closeBtn,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
            >
              <X size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.content}>{children}</View>

      {footer ? (
        <View
          style={[
            styles.footer,
            {
              borderTopColor: colors.border,
              backgroundColor: colors.surface,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );

  return (
    <Modal
      visible={Boolean(visible)}
      transparent
      animationType={animationType}
      onRequestClose={() => {
        if (dismissible && onClose) onClose();
      }}
    >
      <View style={[styles.backdrop, { backgroundColor: colors.modalBackdrop }]}>
        {keyboardAvoiding ? (
          <KeyboardAvoidingView
            style={styles.kavWrapper}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            {modalCard}
          </KeyboardAvoidingView>
        ) : (
          modalCard
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  kavWrapper: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    width: "100%",
    maxHeight: "88%",
    borderRadius: 6, // DESIGN.md: Máximo 6px para modales
    borderWidth: 1,
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingRight: 8,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.1,
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 48,
    height: 48,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  content: {
    flexShrink: 1,
  },
  footer: {
    padding: 12,
    borderTopWidth: 1,
  },
});

export default ModalShell;
