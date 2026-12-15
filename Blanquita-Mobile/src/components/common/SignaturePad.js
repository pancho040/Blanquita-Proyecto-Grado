import React, { useState, useRef, useMemo, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  PanResponder,
  Modal,
  Dimensions,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { PenTool, RotateCcw, Check, X, Maximize2 } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";

const IS_DEV_MODE = typeof __DEV__ !== "undefined" && Boolean(__DEV__);

let ScreenOrientation = null;
try {
  ScreenOrientation = require("expo-screen-orientation");
} catch (_e) {
  ScreenOrientation = null;
}

async function bloquearHorizontalSeguro() {
  try {
    if (ScreenOrientation?.lockAsync && ScreenOrientation?.OrientationLock?.LANDSCAPE_RIGHT) {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT);
    }
  } catch (_err) {
    // Emulador/web o dispositivo sin soporte de rotación forzada
  }
}

async function restaurarVerticalSeguro() {
  try {
    if (ScreenOrientation?.lockAsync && ScreenOrientation?.OrientationLock?.PORTRAIT_UP) {
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    }
  } catch (_err) {
    // Degradación silenciosa
  }
}

export const SignaturePad = ({
  titulo = "Firma Digital Táctil",
  title = null,
  obligatoria = true,
  height = 140,
  onFirmaGuardada,
  onSign,
  onDrawingChange,
}) => {
  const colors = useThemeColors();
  const labelTitulo = title || titulo;
  const callbackFirma = onSign || onFirmaGuardada;

  const [paths, setPaths] = useState([]);
  const [currentPath, setCurrentPath] = useState(null);
  const [firmado, setFirmado] = useState(false);
  const [errorValidacion, setErrorValidacion] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);

  const initialWin = Dimensions.get("window");
  const [canvasDims, setCanvasDims] = useState({
    width: Math.max(initialWin.width, initialWin.height) - 32,
    height: Math.min(initialWin.width, initialWin.height) - 110,
  });

  const currentPathRef = useRef([]);

  useEffect(() => {
    return () => {
      if (modalVisible) {
        restaurarVerticalSeguro();
      }
    };
  }, [modalVisible]);

  const abrirModalFirma = async () => {
    setErrorValidacion(null);
    setModalVisible(true);
    if (onDrawingChange) onDrawingChange(true);
    await bloquearHorizontalSeguro();
  };

  const cerrarModalFirma = async () => {
    setModalVisible(false);
    if (onDrawingChange) onDrawingChange(false);
    await restaurarVerticalSeguro();
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (evt) => {
          setErrorValidacion(null);
          const { locationX, locationY } = evt.nativeEvent;
          const x = Math.round(locationX);
          const y = Math.round(locationY);
          const startPt = `M${x},${y}`;
          currentPathRef.current = [startPt];
          setCurrentPath(startPt);
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          const x = Math.round(locationX);
          const y = Math.round(locationY);
          const newPt = `L${x},${y}`;
          currentPathRef.current.push(newPt);
          setCurrentPath(currentPathRef.current.join(" "));
        },
        onPanResponderRelease: () => {
          if (currentPathRef.current && currentPathRef.current.length > 1) {
            const finalPath = currentPathRef.current.join(" ");
            setPaths((prev) => [...prev, finalPath]);
          }
          currentPathRef.current = [];
          setCurrentPath(null);
        },
        onPanResponderTerminate: () => {
          currentPathRef.current = [];
          setCurrentPath(null);
        },
      }),
    []
  );

  const handleLimpiarFirma = () => {
    setPaths([]);
    setCurrentPath(null);
    currentPathRef.current = [];
    setFirmado(false);
    setErrorValidacion(null);
    if (callbackFirma) {
      callbackFirma(null);
    }
  };

  const handleConfirmarFirma = async () => {
    if (paths.length === 0 && !currentPath) {
      setErrorValidacion("Debe dibujar su firma en el recuadro antes de confirmar.");
      return;
    }

    const allPaths = [...paths];
    if (currentPath) {
      allPaths.push(currentPath);
    }

    const w = Math.max(300, Math.round(canvasDims.width || 600));
    const h = Math.max(150, Math.round(canvasDims.height || 260));

    const pathElements = allPaths
      .map(
        (p) =>
          `<path d="${p}" fill="none" stroke="#0F172A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
      )
      .join("");

    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${pathElements}</svg>`;
    const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;

    setPaths(allPaths);
    setCurrentPath(null);
    setFirmado(true);
    setErrorValidacion(null);
    if (callbackFirma) {
      callbackFirma(dataUri);
    }
    await cerrarModalFirma();
  };

  // Solo disponible en modo desarrollo (__DEV__) para pruebas en emulador
  const handleSimularTrazo = async () => {
    const w = Math.max(300, Math.round(canvasDims.width || 600));
    const h = Math.max(150, Math.round(canvasDims.height || 240));
    const dummyPath = `M40,${Math.round(h * 0.55)} Q${Math.round(w * 0.3)},${Math.round(h * 0.2)} ${Math.round(w * 0.55)},${Math.round(h * 0.55)} T${Math.round(w * 0.85)},${Math.round(h * 0.48)}`;
    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${dummyPath}" fill="none" stroke="#0F172A" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
    setPaths([dummyPath]);
    setFirmado(true);
    setErrorValidacion(null);
    if (callbackFirma) {
      callbackFirma(dataUri);
    }
    if (modalVisible) {
      await cerrarModalFirma();
    }
  };

  const previewViewBox = `0 0 ${Math.max(300, Math.round(canvasDims.width || 600))} ${Math.max(150, Math.round(canvasDims.height || 240))}`;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{labelTitulo}</Text>
        {obligatoria && (
          <View
            style={[
              styles.badgeObligatorio,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <Text style={[styles.badgeText, { color: colors.danger }]}>OBLIGATORIA</Text>
          </View>
        )}
      </View>

      {/* Tarjeta táctil de vista previa: al tocar abre pantalla completa horizontal */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={abrirModalFirma}
        accessibilityRole="button"
        accessibilityLabel={firmado ? `Editar ${labelTitulo}` : `Abrir pantalla horizontal para ${labelTitulo}`}
        style={[
          styles.canvasBox,
          {
            height,
            borderColor: errorValidacion
              ? colors.danger
              : firmado
              ? colors.success
              : colors.borderStrong,
            backgroundColor: firmado ? "#F0FDF4" : "#FFFFFF",
          },
        ]}
      >
        {paths.length > 0 ? (
          <Svg
            height="100%"
            width="100%"
            viewBox={previewViewBox}
            preserveAspectRatio="xMidYMid meet"
            style={StyleSheet.absoluteFill}
          >
            {paths.map((p, idx) => (
              <Path
                key={idx}
                d={p}
                fill="none"
                stroke="#0F172A"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </Svg>
        ) : (
          <View style={styles.placeholderContainer} pointerEvents="none">
            <View style={styles.placeholderIconRow}>
              <PenTool size={16} color="#0E6E92" />
              <Text style={styles.canvasPlaceholder}>
                Toca aquí para firmar en pantalla completa horizontal
              </Text>
            </View>
            <View style={styles.firmaLineaGuia} />
          </View>
        )}

        {firmado ? (
          <View style={styles.badgeFirmadoFlotante} pointerEvents="none">
            <Text style={styles.firmaTexto}>Firma Registrada</Text>
          </View>
        ) : (
          <View style={styles.expandHintBadge} pointerEvents="none">
            <Maximize2 size={12} color="#0E6E92" />
            <Text style={styles.expandHintText}>Horizontal</Text>
          </View>
        )}
      </TouchableOpacity>

      {errorValidacion && !modalVisible && (
        <Text style={[styles.errorText, { color: colors.danger }]}>{errorValidacion}</Text>
      )}

      <View style={styles.actionsRow}>
        {!firmado ? (
          <>
            {IS_DEV_MODE && (
              <TouchableOpacity
                style={styles.btnSimularDev}
                onPress={handleSimularTrazo}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Simular trazo de firma en desarrollo"
              >
                <Text style={[styles.btnSimularTexto, { color: colors.textMuted }]}>
                  Trazo Rápido
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[
                styles.btnConfirmar,
                {
                  backgroundColor: colors.isDark ? colors.primary : colors.primaryDark,
                },
              ]}
              onPress={abrirModalFirma}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Firmar ${labelTitulo}`}
            >
              <PenTool size={14} color="#FFFFFF" />
              <Text style={styles.btnConfirmarTexto}>ABRIR PANTALLA PARA FIRMAR</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity
              style={[
                styles.btnLimpiar,
                {
                  borderColor: colors.danger,
                  backgroundColor: colors.dangerLight,
                },
              ]}
              onPress={handleLimpiarFirma}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Limpiar firma"
            >
              <Text style={[styles.btnLimpiarTexto, { color: colors.danger }]}>
                LIMPIAR
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.btnConfirmar,
                {
                  backgroundColor: colors.isDark ? colors.primary : colors.primaryDark,
                },
              ]}
              onPress={abrirModalFirma}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Volver a firmar"
            >
              <PenTool size={14} color="#FFFFFF" />
              <Text style={styles.btnConfirmarTexto}>VOLVER A FIRMAR</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* MODAL PANTALLA COMPLETA HORIZONTAL (LANDSCAPE) */}
      <Modal
        visible={modalVisible}
        animationType="fade"
        supportedOrientations={["landscape", "landscape-left", "landscape-right", "portrait"]}
        onRequestClose={cerrarModalFirma}
        statusBarTranslucent
      >
        <View style={styles.fullscreenOverlay}>
          {/* Barra superior compacta */}
          <View style={styles.fullscreenHeader}>
            <View style={styles.fullscreenTitleRow}>
              <PenTool size={18} color="#FFFFFF" />
              <Text style={styles.fullscreenTitle} numberOfLines={1}>
                {labelTitulo}
              </Text>
              <Text style={styles.fullscreenHint}>Firme sobre el área blanca</Text>
            </View>

            <View style={styles.fullscreenActions}>
              {IS_DEV_MODE && (
                <TouchableOpacity
                  style={styles.fsBtnSecondary}
                  onPress={handleSimularTrazo}
                  activeOpacity={0.75}
                >
                  <Text style={styles.fsBtnSecondaryText}>Simular</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.fsBtnClear}
                onPress={handleLimpiarFirma}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Limpiar firma"
              >
                <RotateCcw size={15} color="#DC2626" />
                <Text style={styles.fsBtnClearText}>Limpiar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.fsBtnConfirm}
                onPress={handleConfirmarFirma}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Confirmar firma"
              >
                <Check size={16} color="#FFFFFF" />
                <Text style={styles.fsBtnConfirmText}>Confirmar Firma</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.fsBtnClose}
                onPress={cerrarModalFirma}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Cerrar pantalla de firma"
              >
                <X size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          {errorValidacion ? (
            <View style={styles.fsErrorBar}>
              <Text style={styles.fsErrorText}>{errorValidacion}</Text>
            </View>
          ) : null}

          {/* Área táctil ocupando casi el 100% de la pantalla horizontal */}
          <View
            style={styles.fullscreenCanvas}
            onLayout={(e) => {
              const { width: cw, height: ch } = e.nativeEvent.layout;
              if (cw > 0 && ch > 0) {
                setCanvasDims({ width: cw, height: ch });
              }
            }}
            {...panResponder.panHandlers}
          >
            <Svg height="100%" width="100%" style={StyleSheet.absoluteFill}>
              {paths.map((p, idx) => (
                <Path
                  key={idx}
                  d={p}
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {currentPath && (
                <Path
                  d={currentPath}
                  fill="none"
                  stroke="#1C96C5"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </Svg>

            {paths.length === 0 && !currentPath && (
              <View style={styles.fsGuideContainer} pointerEvents="none">
                <Text style={styles.fsGuideText}>Dibuje su firma aquí</Text>
                <View style={styles.fsGuideLine} />
              </View>
            )}
          </View>
        </View>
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
  },
  badgeObligatorio: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: "800",
  },
  canvasBox: {
    width: "100%",
    borderWidth: 1.5,
    borderRadius: 4,
    overflow: "hidden",
    position: "relative",
    justifyContent: "center",
  },
  placeholderContainer: {
    position: "absolute",
    bottom: 24,
    left: 20,
    right: 20,
    alignItems: "center",
  },
  placeholderIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  canvasPlaceholder: {
    color: "#334155",
    fontSize: 12.5,
    fontWeight: "600",
  },
  firmaLineaGuia: {
    width: "100%",
    height: 1,
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
    borderStyle: "dashed",
  },
  expandHintBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F0F9FF",
    borderColor: "#BAE6FD",
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  expandHintText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#0E6E92",
  },
  badgeFirmadoFlotante: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "#F0FDF4",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#15803D",
  },
  firmaTexto: {
    fontSize: 12,
    fontWeight: "800",
    color: "#15803D",
  },
  errorText: {
    fontSize: 11.5,
    marginTop: 4,
    fontWeight: "600",
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    marginTop: 8,
  },
  btnLimpiar: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  btnLimpiarTexto: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  btnConfirmar: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 4,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  btnConfirmarTexto: {
    fontSize: 11.5,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  btnSimularDev: {
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  btnSimularTexto: {
    fontSize: 11,
    fontWeight: "600",
  },
  fullscreenOverlay: {
    flex: 1,
    backgroundColor: "#0F172A",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  fullscreenHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
    gap: 10,
  },
  fullscreenTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  fullscreenTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
  },
  fullscreenHint: {
    color: "#CBD5E1",
    fontSize: 12,
  },
  fullscreenActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  fsBtnSecondary: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 4,
    backgroundColor: "#334155",
    alignItems: "center",
    justifyContent: "center",
  },
  fsBtnSecondaryText: {
    color: "#F8FAFC",
    fontSize: 12,
    fontWeight: "700",
  },
  fsBtnClear: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 4,
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#DC2626",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fsBtnClearText: {
    color: "#DC2626",
    fontSize: 12.5,
    fontWeight: "800",
  },
  fsBtnConfirm: {
    minHeight: 42,
    paddingHorizontal: 16,
    borderRadius: 4,
    backgroundColor: "#15803D",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fsBtnConfirmText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "800",
  },
  fsBtnClose: {
    width: 42,
    height: 42,
    borderRadius: 4,
    backgroundColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
  },
  fsErrorBar: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
  },
  fsErrorText: {
    color: "#B91C1C",
    fontSize: 12,
    fontWeight: "700",
  },
  fullscreenCanvas: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#1C96C5",
    overflow: "hidden",
    position: "relative",
  },
  fsGuideContainer: {
    position: "absolute",
    bottom: 42,
    left: 48,
    right: 48,
    alignItems: "center",
  },
  fsGuideText: {
    color: "#64748B",
    fontSize: 14,
    fontWeight: "600",
    marginBottom: 8,
  },
  fsGuideLine: {
    width: "100%",
    height: 1,
    borderBottomWidth: 1.5,
    borderBottomColor: "#CBD5E1",
    borderStyle: "dashed",
  },
});

export default SignaturePad;
