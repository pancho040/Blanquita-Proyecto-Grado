import React, { useState } from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet, Alert, Platform, Modal } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Camera, Image as ImageIcon, Trash2, X, Check, Maximize2 } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { mostrarErrorMovil } from "../../utils/errorHandler";

let ImagePicker = null;
try {
  ImagePicker = require("expo-image-picker");
} catch (_err) {
  ImagePicker = null;
}

const EXTENSIONES_IMAGEN = /\.(jpe?g|png|webp|heic|heif|bmp)$/i;

function esFormatoImagenValido(asset) {
  const mime = String(asset?.mimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  const nombre = String(asset?.fileName || asset?.uri || "");
  if (EXTENSIONES_IMAGEN.test(nombre)) return true;
  return !mime; // En algunos dispositivos Android ImagePicker omite mimeType en capturas de camara
}

export const PhotoCapture = ({
  titulo = "Foto del Comprobante",
  label = null,
  obligatorio = false,
  required = false,
  fotoUri = null,
  photoUri = null,
  onFotoCapturada,
  onPhotoTaken,
  onPhotoRemoved,
}) => {
  const colors = useThemeColors();
  const [cargando, setCargando] = useState(false);
  const [pendientePreview, setPendientePreview] = useState(null);
  const [modalZoomVisible, setModalZoomVisible] = useState(false);

  const currentUri = photoUri || fotoUri;
  const isRequired = obligatorio || required;
  const labelTitulo = label || titulo;

  const entregarFoto = (uri) => {
    if (onPhotoTaken) onPhotoTaken(uri);
    if (onFotoCapturada) onFotoCapturada(uri);
  };

  const handleRemoverFoto = () => {
    if (onPhotoRemoved) {
      onPhotoRemoved();
    } else {
      entregarFoto(null);
    }
  };

  const procesarAsset = (asset) => {
    if (!asset?.uri) return;
    if (!esFormatoImagenValido(asset)) {
      Alert.alert("Formato no permitido", "Solo se permiten archivos de imagen (JPG, PNG o WEBP).");
      return;
    }
    setPendientePreview(asset.uri);
  };

  const confirmarPrevisualizacion = () => {
    if (!pendientePreview) return;
    entregarFoto(pendientePreview);
    setPendientePreview(null);
  };

  const abrirCamara = async () => {
    try {
      if (!ImagePicker) {
        Alert.alert("Cámara no disponible", "No se pudo iniciar la cámara en este dispositivo.");
        return;
      }
      setCargando(true);
      if (Platform.OS !== "web") {
        const permiso = await ImagePicker.requestCameraPermissionsAsync();
        if (!permiso.granted) {
          Alert.alert(
            "Permiso requerido",
            "Activa el permiso de cámara en tu teléfono para tomar la foto del comprobante."
          );
          return;
        }
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        procesarAsset(result.assets[0]);
      }
    } catch (err) {
      mostrarErrorMovil(err, "cargar");
    } finally {
      setCargando(false);
    }
  };

  const abrirGaleria = async () => {
    try {
      if (!ImagePicker) {
        Alert.alert("Galería no disponible", "No se pudo abrir la galería en este dispositivo.");
        return;
      }
      setCargando(true);
      if (Platform.OS !== "web") {
        const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permiso.granted) {
          Alert.alert(
            "Permiso requerido",
            "Activa el permiso de galería en tu teléfono para elegir la imagen del comprobante."
          );
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        procesarAsset(result.assets[0]);
      }
    } catch (err) {
      mostrarErrorMovil(err, "cargar");
    } finally {
      setCargando(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{labelTitulo}</Text>
        {isRequired && (
          <View
            style={[
              styles.badgeObligatorio,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <Text style={[styles.badgeText, { color: colors.danger }]}>OBLIGATORIO</Text>
          </View>
        )}
      </View>

      {currentUri ? (
        <View
          style={[
            styles.previewCard,
            {
              borderColor: colors.border,
              backgroundColor: colors.surface,
            },
          ]}
        >
          <TouchableOpacity
            style={[styles.previewImageWrapper, { backgroundColor: colors.surfaceSubtle }]}
            onPress={() => setModalZoomVisible(true)}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel="Ampliar comprobante"
          >
            <Image
              source={{ uri: currentUri }}
              style={styles.previewImage}
              resizeMode="contain"
            />
            <View style={styles.zoomHintBadge}>
              <Maximize2 size={12} color="#FFFFFF" />
              <Text style={styles.zoomHintText}>Toca para ver completa</Text>
            </View>
          </TouchableOpacity>

          <View style={styles.accionesRow}>
            <TouchableOpacity
              style={[
                styles.btnAccion,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surfaceSubtle,
                },
              ]}
              onPress={abrirCamara}
              activeOpacity={0.8}
              disabled={cargando}
              accessibilityRole="button"
              accessibilityLabel="Tomar foto"
            >
              <Camera size={16} color={colors.text} />
              <Text style={[styles.btnAccionTexto, { color: colors.text }]}>Tomar foto</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.btnAccion,
                {
                  borderColor: colors.dangerBorder,
                  backgroundColor: colors.dangerLight,
                },
              ]}
              onPress={handleRemoverFoto}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Eliminar foto"
            >
              <Trash2 size={16} color={colors.danger} />
              <Text style={[styles.btnAccionTexto, { color: colors.danger }]}>Eliminar</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.botonesGrid}>
          <TouchableOpacity
            style={[
              styles.btnCaptura,
              {
                backgroundColor: isRequired ? colors.primaryLight : colors.surface,
                borderColor: isRequired ? colors.primaryDark : colors.borderStrong,
              },
            ]}
            onPress={abrirCamara}
            activeOpacity={0.8}
            disabled={cargando}
            accessibilityRole="button"
            accessibilityLabel="Tomar foto"
          >
            <Camera size={22} color={isRequired ? colors.primaryText : colors.textSecondary} />
            <Text style={[styles.btnText, { color: colors.text }]}>
              {cargando ? "Abriendo..." : "Tomar foto"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btnCaptura,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
              },
            ]}
            onPress={abrirGaleria}
            activeOpacity={0.8}
            disabled={cargando}
            accessibilityRole="button"
            accessibilityLabel="Elegir imagen de galería"
          >
            <ImageIcon size={22} color={colors.textSecondary} />
            <Text style={[styles.btnText, { color: colors.text }]}>Galería</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Modal de confirmación previa antes de adjuntar la imagen */}
      <Modal
        visible={Boolean(pendientePreview)}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setPendientePreview(null)}
      >
        <SafeAreaView style={styles.fullModal}>
          <View style={styles.fullModalHeader}>
            <Text style={styles.fullModalTitle}>Vista previa del comprobante</Text>
            <TouchableOpacity
              onPress={() => setPendientePreview(null)}
              style={styles.fullCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
            >
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.fullImageBox}>
            {pendientePreview ? (
              <Image
                source={{ uri: pendientePreview }}
                style={styles.fullImage}
                resizeMode="contain"
              />
            ) : null}
          </View>

          <View style={styles.fullFooter}>
            <TouchableOpacity
              style={[styles.fullBtn, styles.fullBtnSecondary]}
              onPress={() => setPendientePreview(null)}
              activeOpacity={0.8}
            >
              <Text style={styles.fullBtnSecondaryText}>Descartar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.fullBtn, { backgroundColor: colors.primary }]}
              onPress={confirmarPrevisualizacion}
              activeOpacity={0.8}
            >
              <Check size={18} color="#FFFFFF" />
              <Text style={styles.fullBtnPrimaryText}>Usar imagen</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Modal de zoom pantalla completa (X siempre a la derecha) */}
      <Modal
        visible={modalZoomVisible}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setModalZoomVisible(false)}
      >
        <SafeAreaView style={styles.fullModal}>
          <View style={styles.fullModalHeader}>
            <Text style={styles.fullModalTitle}>Comprobante adjunto</Text>
            <TouchableOpacity
              onPress={() => setModalZoomVisible(false)}
              style={styles.fullCloseBtn}
              accessibilityRole="button"
              accessibilityLabel="Cerrar"
            >
              <X size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.fullImageBox}>
            {currentUri ? (
              <Image
                source={{ uri: currentUri }}
                style={styles.fullImage}
                resizeMode="contain"
              />
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 8,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "600",
  },
  badgeObligatorio: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "700",
  },
  botonesGrid: {
    flexDirection: "row",
    gap: 10,
  },
  btnCaptura: {
    flex: 1,
    minHeight: 72,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  btnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  previewCard: {
    borderWidth: 1,
    borderRadius: 6,
    overflow: "hidden",
  },
  previewImageWrapper: {
    width: "100%",
    height: 220,
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
  zoomHintBadge: {
    position: "absolute",
    right: 10,
    bottom: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 4,
  },
  zoomHintText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
  },
  accionesRow: {
    flexDirection: "row",
    gap: 10,
    padding: 10,
  },
  btnAccion: {
    flex: 1,
    minHeight: 44,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  btnAccionTexto: {
    fontSize: 13,
    fontWeight: "600",
  },
  fullModal: {
    flex: 1,
    backgroundColor: "#020617",
  },
  fullModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  fullModalTitle: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "700",
  },
  fullCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 4,
    backgroundColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  fullImageBox: {
    flex: 1,
    padding: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  fullImage: {
    width: "100%",
    height: "100%",
  },
  fullFooter: {
    flexDirection: "row",
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
  },
  fullBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  fullBtnSecondary: {
    backgroundColor: "#1E293B",
  },
  fullBtnSecondaryText: {
    color: "#E2E8F0",
    fontSize: 14,
    fontWeight: "600",
  },
  fullBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
});

export default PhotoCapture;
