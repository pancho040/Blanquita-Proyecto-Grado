import React, { useState, useRef, useMemo } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  PanResponder,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { useThemeColors } from "../../context/ThemeContext";

const IS_DEV_MODE = typeof __DEV__ !== "undefined" && Boolean(__DEV__);

export const SignaturePad = ({
  titulo = "Firma Digital Táctil",
  title = null,
  obligatoria = true,
  height = 150,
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

  const currentPathRef = useRef([]);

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
          if (firmado) return;
          if (onDrawingChange) onDrawingChange(true);
          setErrorValidacion(null);
          const { locationX, locationY } = evt.nativeEvent;
          const x = Math.round(locationX);
          const y = Math.round(locationY);
          const startPt = `M${x},${y}`;
          currentPathRef.current = [startPt];
          setCurrentPath(startPt);
        },
        onPanResponderMove: (evt) => {
          if (firmado) return;
          const { locationX, locationY } = evt.nativeEvent;
          const x = Math.round(locationX);
          const y = Math.round(locationY);
          const newPt = `L${x},${y}`;
          currentPathRef.current.push(newPt);
          setCurrentPath(currentPathRef.current.join(" "));
        },
        onPanResponderRelease: () => {
          if (onDrawingChange) onDrawingChange(false);
          if (firmado) return;
          if (currentPathRef.current && currentPathRef.current.length > 1) {
            const finalPath = currentPathRef.current.join(" ");
            setPaths((prev) => [...prev, finalPath]);
          }
          currentPathRef.current = [];
          setCurrentPath(null);
        },
        onPanResponderTerminate: () => {
          if (onDrawingChange) onDrawingChange(false);
          currentPathRef.current = [];
          setCurrentPath(null);
        },
      }),
    [firmado, onDrawingChange]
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

  const handleConfirmarFirma = () => {
    if (paths.length === 0 && !currentPath) {
      setErrorValidacion("Debe dibujar su firma en el recuadro antes de confirmar.");
      return;
    }

    const allPaths = [...paths];
    if (currentPath) {
      allPaths.push(currentPath);
    }

    const pathElements = allPaths
      .map(
        (p) =>
          `<path d="${p}" fill="none" stroke="#0F172A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
      )
      .join("");

    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${height}" viewBox="0 0 300 ${height}">${pathElements}</svg>`;
    const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;

    setFirmado(true);
    setErrorValidacion(null);
    if (callbackFirma) {
      callbackFirma(dataUri);
    }
  };

  // Solo disponible en modo desarrollo (__DEV__) para pruebas en emulador
  const handleSimularTrazo = () => {
    const dummyPath = `M20,${Math.round(height / 2)} Q80,${Math.round(height / 4)} 150,${Math.round(height / 2)} T280,${Math.round(height / 2)}`;
    const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="${height}" viewBox="0 0 300 ${height}"><path d="${dummyPath}" fill="none" stroke="#0F172A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const dataUri = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
    setPaths([dummyPath]);
    setFirmado(true);
    setErrorValidacion(null);
    if (callbackFirma) {
      callbackFirma(dataUri);
    }
  };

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

      {/* Lienzo blanco de papel para firma (garantiza legibilidad de tinta #0F172A en PDF/comprobantes) */}
      <View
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
        {...(!firmado ? panResponder.panHandlers : {})}
      >
        <Svg height={height} width="100%" style={StyleSheet.absoluteFill}>
          {paths.map((p, idx) => (
            <Path
              key={idx}
              d={p}
              fill="none"
              stroke="#0F172A"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {currentPath && (
            <Path
              d={currentPath}
              fill="none"
              stroke="#1C96C5"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </Svg>

        {!firmado && paths.length === 0 && !currentPath && (
          <View style={styles.placeholderContainer} pointerEvents="none">
            <Text style={styles.canvasPlaceholder}>Dibuje su firma con el dedo aquí</Text>
            <View style={styles.firmaLineaGuia} />
          </View>
        )}

        {firmado && (
          <View style={styles.badgeFirmadoFlotante} pointerEvents="none">
            <Text style={styles.firmaTexto}>Firma Registrada</Text>
          </View>
        )}
      </View>

      {errorValidacion && (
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
                styles.btnLimpiar,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surface,
                },
              ]}
              onPress={handleLimpiarFirma}
              disabled={paths.length === 0 && !currentPath}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Limpiar firma"
            >
              <Text
                style={[
                  styles.btnLimpiarTexto,
                  {
                    color:
                      paths.length === 0 && !currentPath ? colors.textMuted : colors.danger,
                  },
                ]}
              >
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
              onPress={handleConfirmarFirma}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Confirmar firma"
            >
              <Text style={styles.btnConfirmarTexto}>CONFIRMAR FIRMA</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            style={[
              styles.btnLimpiar,
              {
                borderColor: colors.borderStrong,
                backgroundColor: colors.surface,
              },
            ]}
            onPress={handleLimpiarFirma}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Volver a firmar"
          >
            <Text style={[styles.btnLimpiarTexto, { color: colors.danger }]}>
              VOLVER A FIRMAR
            </Text>
          </TouchableOpacity>
        )}
      </View>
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
  },
  placeholderContainer: {
    position: "absolute",
    bottom: 24,
    left: 20,
    right: 20,
    alignItems: "center",
  },
  canvasPlaceholder: {
    color: "#475569",
    fontSize: 12,
    fontStyle: "italic",
    marginBottom: 4,
  },
  firmaLineaGuia: {
    width: "100%",
    height: 1,
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
    borderStyle: "dashed",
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
    paddingHorizontal: 16,
    borderRadius: 4,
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
});

export default SignaturePad;
