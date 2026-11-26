import { useState } from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet, Alert, Platform, Modal, SafeAreaView } from "react-native";
import { Camera, Upload, FileText, Trash2, RefreshCw, X, Check, Maximize2 } from "lucide-react-native";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { Colors } from "../../constants/Colors";

export const PhotoCapture = ({
  titulo = "Foto de Respaldo / Comprobante QR",
  label = null,
  obligatorio = false,
  required = false,
  fotoUri = null,
  photoUri = null,
  onFotoCapturada,
  onPhotoTaken,
  onPhotoRemoved,
}) => {
  const [cargando, setCargando] = useState(false);
  const [nombreArchivo, setNombreArchivo] = useState(null);
  const [pendientePreview, setPendientePreview] = useState(null);
  const [modalZoomVisible, setModalZoomVisible] = useState(false);
  const currentUri = photoUri || fotoUri;
  const isRequired = obligatorio || required;
  const labelTitulo = label || titulo;

  const handleCallbackFoto = (uri, nombre = null) => {
    setNombreArchivo(nombre);
    if (onPhotoTaken) onPhotoTaken(uri);
    if (onFotoCapturada) onFotoCapturada(uri);
  };

  const abrirPrevisualizacion = (uri, nombre = null) => {
    if (!uri) return;
    setPendientePreview({ uri, nombre });
  };

  const confirmarPrevisualizacion = () => {
    if (!pendientePreview) return;
    handleCallbackFoto(pendientePreview.uri, pendientePreview.nombre);
    setPendientePreview(null);
  };

  const handleRemoverFoto = () => {
    setNombreArchivo(null);
    if (onPhotoRemoved) {
      onPhotoRemoved();
    } else {
      handleCallbackFoto(null, null);
    }
  };

  const abrirCamara = async () => {
    try {
      setCargando(true);
      if (Platform.OS !== "web") {
        const permiso = await ImagePicker.requestCameraPermissionsAsync();
        if (!permiso.granted) {
          Alert.alert(
            "Permiso de Cámara Requerido",
            "Habilita el permiso de cámara en la configuración de tu teléfono para tomar la foto del comprobante."
          );
          return;
        }
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.75,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        abrirPrevisualizacion(asset.uri, asset.fileName || "Foto de cámara");
      }
    } catch (err) {
      const msg = String(err?.message || err || "");
      const faltaModuloNativo = msg.includes("AppDirectories") || msg.includes("ExponentImagePicker");
      console.warn("[PhotoCapture] Error cámara:", msg);
      Alert.alert(
        "Cámara no disponible en esta compilación",
        faltaModuloNativo
          ? "El cliente móvil instalado necesita recompilarse con expo-file-system para usar la cámara nativa. Mientras tanto, usa 'Archivo o PDF' para adjuntar el comprobante."
          : `No se pudo abrir la cámara (${msg}). Puedes usar 'Archivo o PDF' para adjuntar el comprobante.`,
        [
          { text: "Cancelar", style: "cancel" },
          { text: "Subir Archivo / PDF", onPress: abrirSelectorArchivo },
        ]
      );
    } finally {
      setCargando(false);
    }
  };

  const abrirGaleria = async () => {
    try {
      setCargando(true);
      if (Platform.OS !== "web") {
        const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permiso.granted) {
          Alert.alert(
            "Permiso de Galería Requerido",
            "Habilita el acceso a tus fotos para seleccionar el comprobante."
          );
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.75,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        abrirPrevisualizacion(asset.uri, asset.fileName || "Imagen de galería");
      }
    } catch (err) {
      const msg = String(err?.message || err || "");
      const faltaModuloNativo = msg.includes("AppDirectories") || msg.includes("ExponentImagePicker");
      console.warn("[PhotoCapture] Error galería:", msg);
      Alert.alert(
        "Galería nativa no disponible",
        faltaModuloNativo
          ? "El cliente móvil instalado necesita recompilarse con expo-file-system para usar la galería nativa. Usa 'Archivo o PDF' para adjuntar directamente sin abrir doble selector."
          : `No se pudo seleccionar la imagen (${msg}).`,
        [
          { text: "Cancelar", style: "cancel" },
          { text: "Abrir Archivo / PDF", onPress: abrirSelectorArchivo },
        ]
      );
    } finally {
      setCargando(false);
    }
  };

  const abrirSelectorArchivo = async () => {
    try {
      setCargando(true);
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/*", "application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        abrirPrevisualizacion(asset.uri, asset.name || "Comprobante adjunto");
      }
    } catch (err) {
      Alert.alert("Error", "No se pudo seleccionar el archivo del dispositivo.");
    } finally {
      setCargando(false);
    }
  };

  const elegirMetodoSubida = () => {
    if (Platform.OS === "web") {
      abrirSelectorArchivo();
      return;
    }
    Alert.alert("Adjuntar Comprobante", "Elige desde dónde deseas subir el comprobante:", [
      { text: "Archivo o PDF (Recomendado)", onPress: abrirSelectorArchivo },
      { text: "Galería de Fotos", onPress: abrirGaleria },
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  const esPdf = Boolean(
    currentUri &&
      (String(currentUri).toLowerCase().includes(".pdf") ||
        String(nombreArchivo || "").toLowerCase().endsWith(".pdf"))
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>{labelTitulo}</Text>
        {isRequired && (
          <View style={styles.badgeObligatorio}>
            <Text style={styles.badgeText}>OBLIGATORIO</Text>
          </View>
        )}
      </View>

      {currentUri ? (
        <View style={styles.previewContainer}>
          {esPdf ? (
            <View style={styles.pdfPreviewBox}>
              <FileText size={32} color={Colors.primaryDark} />
              <Text style={styles.pdfPreviewText} numberOfLines={2}>
                {nombreArchivo || "Comprobante PDF adjunto"}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.previewImageWrapper}
              onPress={() => setModalZoomVisible(true)}
              activeOpacity={0.9}
            >
              <Image source={{ uri: currentUri }} style={styles.previewImage} resizeMode="contain" />
              <View style={styles.zoomHintBadge}>
                <Maximize2 size={12} color="#FFFFFF" />
                <Text style={styles.zoomHintText}>Toca para ampliar</Text>
              </View>
            </TouchableOpacity>
          )}
          <View style={styles.accionesPreview}>
            <TouchableOpacity
              style={styles.btnAccionMini}
              onPress={abrirCamara}
              activeOpacity={0.8}
              disabled={cargando}
            >
              <Camera size={14} color="#0F172A" />
              <Text style={styles.btnAccionMiniTexto}>Tomar otra</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.btnAccionMini}
              onPress={elegirMetodoSubida}
              activeOpacity={0.8}
              disabled={cargando}
            >
              <RefreshCw size={14} color="#0F172A" />
              <Text style={styles.btnAccionMiniTexto}>Subir archivo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.btnAccionMini, styles.btnEliminar]}
              onPress={handleRemoverFoto}
              activeOpacity={0.8}
            >
              <Trash2 size={14} color={Colors.danger} />
              <Text style={[styles.btnAccionMiniTexto, { color: Colors.danger }]}>Eliminar</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.botonesGrid}>
          <TouchableOpacity
            style={[styles.btnCaptura, isRequired && styles.btnCapturaObligatoria]}
            onPress={abrirCamara}
            activeOpacity={0.8}
            disabled={cargando}
          >
            <Camera size={24} color={isRequired ? Colors.primaryDark : Colors.textMuted} />
            <Text style={styles.btnText}>
              {cargando ? "Abriendo..." : "Tomar Foto"}
            </Text>
            <Text style={styles.subtext}>Usar cámara</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnCaptura, styles.btnSubirArchivo]}
            onPress={elegirMetodoSubida}
            activeOpacity={0.8}
            disabled={cargando}
          >
            <Upload size={24} color={Colors.primaryText} />
            <Text style={styles.btnText}>Subir Archivo</Text>
            <Text style={styles.subtext}>Galería o PDF</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Modal de previsualización estilo WhatsApp (antes de confirmar o al ampliar) */}
      <Modal
        visible={Boolean(pendientePreview) || modalZoomVisible}
        transparent={false}
        animationType="fade"
        onRequestClose={() => {
          setPendientePreview(null);
          setModalZoomVisible(false);
        }}
      >
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalHeader}>
            <TouchableOpacity
              style={styles.modalCloseBtn}
              onPress={() => {
                setPendientePreview(null);
                setModalZoomVisible(false);
              }}
            >
              <X size={22} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {pendientePreview ? "Vista previa del comprobante" : "Comprobante adjunto"}
              </Text>
              <Text style={styles.modalSubtitle} numberOfLines={1}>
                {pendientePreview?.nombre || nombreArchivo || "Imagen"}
              </Text>
            </View>
          </View>

          <View style={styles.modalBody}>
            {(() => {
              const uriModal = pendientePreview?.uri || currentUri;
              const nomModal = pendientePreview?.nombre || nombreArchivo || "";
              const esPdfModal = Boolean(
                uriModal &&
                  (String(uriModal).toLowerCase().includes(".pdf") ||
                    String(nomModal).toLowerCase().endsWith(".pdf"))
              );
              if (esPdfModal) {
                return (
                  <View style={styles.modalPdfBox}>
                    <FileText size={54} color="#38BDF8" />
                    <Text style={styles.modalPdfTitle}>{nomModal || "Comprobante PDF"}</Text>
                    <Text style={styles.modalPdfSub}>Archivo PDF listo para adjuntar</Text>
                  </View>
                );
              }
              return uriModal ? (
                <Image source={{ uri: uriModal }} style={styles.modalFullImage} resizeMode="contain" />
              ) : null;
            })()}
          </View>

          <View style={styles.modalFooter}>
            {pendientePreview ? (
              <>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setPendientePreview(null)}
                  activeOpacity={0.85}
                >
                  <X size={18} color="#FFFFFF" />
                  <Text style={styles.modalBtnText}>Cambiar</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.modalConfirmBtn}
                  onPress={confirmarPrevisualizacion}
                  activeOpacity={0.85}
                >
                  <Check size={18} color="#FFFFFF" />
                  <Text style={styles.modalBtnText}>Usar comprobante</Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={() => setModalZoomVisible(false)}
                activeOpacity={0.85}
              >
                <Check size={18} color="#FFFFFF" />
                <Text style={styles.modalBtnText}>Listo</Text>
              </TouchableOpacity>
            )}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: Colors.textSecondary,
  },
  badgeObligatorio: {
    backgroundColor: Colors.dangerLight,
    borderColor: Colors.dangerBorder,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: Colors.danger,
  },
  botonesGrid: {
    flexDirection: "row",
    gap: 10,
  },
  btnCaptura: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 6,
    minHeight: 88,
    justifyContent: "center",
    alignItems: "center",
    padding: 10,
  },
  btnCapturaObligatoria: {
    borderColor: Colors.primaryDark,
    backgroundColor: "#F0F9FF",
  },
  btnSubirArchivo: {
    borderColor: Colors.borderStrong,
    backgroundColor: "#F8FAFC",
  },
  btnText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: Colors.text,
    marginTop: 6,
    textAlign: "center",
  },
  subtext: {
    fontSize: 10.5,
    color: Colors.textMuted,
    marginTop: 2,
    textAlign: "center",
  },
  previewContainer: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: "#FFFFFF",
    overflow: "hidden",
    padding: 8,
    alignItems: "center",
  },
  previewImageWrapper: {
    width: "100%",
    position: "relative",
  },
  previewImage: {
    width: "100%",
    height: 160,
    borderRadius: 4,
    backgroundColor: "#F8FAFC",
  },
  zoomHintBadge: {
    position: "absolute",
    right: 8,
    bottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  zoomHintText: {
    color: "#FFFFFF",
    fontSize: 10.5,
    fontWeight: "700",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "#0B1120",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#1E293B",
  },
  modalCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "800",
  },
  modalSubtitle: {
    color: "#94A3B8",
    fontSize: 12,
    marginTop: 2,
  },
  modalBody: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 12,
  },
  modalFullImage: {
    width: "100%",
    height: "100%",
  },
  modalPdfBox: {
    backgroundColor: "#1E293B",
    borderRadius: 14,
    padding: 28,
    alignItems: "center",
    gap: 10,
    maxWidth: "85%",
  },
  modalPdfTitle: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  modalPdfSub: {
    color: "#94A3B8",
    fontSize: 12.5,
  },
  modalFooter: {
    flexDirection: "row",
    gap: 12,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: "#1E293B",
    backgroundColor: "#0F172A",
  },
  modalCancelBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#334155",
    paddingVertical: 13,
    borderRadius: 10,
  },
  modalConfirmBtn: {
    flex: 1.4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#10B981",
    paddingVertical: 13,
    borderRadius: 10,
  },
  modalBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  pdfPreviewBox: {
    width: "100%",
    height: 100,
    borderRadius: 4,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
  },
  pdfPreviewText: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.text,
    textAlign: "center",
  },
  accionesPreview: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    width: "100%",
    justifyContent: "flex-end",
  },
  btnAccionMini: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
  },
  btnEliminar: {
    borderColor: Colors.dangerBorder,
    backgroundColor: Colors.dangerLight,
  },
  btnAccionMiniTexto: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0F172A",
  },
});

export default PhotoCapture;
