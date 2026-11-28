import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from "react-native";
import { CloudOff, RefreshCw, Lock } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { useNetwork } from "../../context/NetworkContext";
import { useAuth } from "../../context/AuthContext";
import { setServerWakingUpListener } from "../../api/client";

export const OfflineBanner = () => {
  const colors = useThemeColors();
  const { isOnline, pendientes, sincronizando, syncInProgress, sincronizarAhora } = useNetwork();
  const { sesionExpirada } = useAuth();
  const cargando = sincronizando || syncInProgress;
  const [despertandoServidor, setDespertandoServidor] = useState(false);
  const [mensajeServidor, setMensajeServidor] = useState("");

  useEffect(() => {
    setServerWakingUpListener((activo, mensaje = "") => {
      setDespertandoServidor(activo);
      setMensajeServidor(mensaje || "Despertando servidor central...");
    });
    return () => setServerWakingUpListener(null);
  }, []);

  // Fondos de barra de estado con contraste AA garantizado con texto blanco (#FFFFFF)
  const bgExpirada = "#B45309";
  const bgWakingUp = colors.isDark ? "#0369A1" : colors.info;
  const bgOffline = colors.isDark ? "#991B1B" : colors.danger;
  const bgPending = "#B45309";

  // 1. Prioridad: Sesión expirada
  if (sesionExpirada) {
    return (
      <View style={[styles.banner, { backgroundColor: bgExpirada }]}>
        <View style={styles.contentRow}>
          <Lock size={16} color="#FFFFFF" />
          <Text style={styles.texto}>
            Inicia sesión para sincronizar (tus datos están seguros)
          </Text>
        </View>
      </View>
    );
  }

  // 2. Prioridad: Notificación de arranque en frío de Render
  if (despertandoServidor) {
    return (
      <View style={[styles.banner, { backgroundColor: bgWakingUp }]}>
        <View style={styles.contentRow}>
          <ActivityIndicator size="small" color="#FFFFFF" />
          <Text style={styles.texto}>
            {mensajeServidor || "Despertando servidor central... Por favor espere (~50s)"}
          </Text>
        </View>
      </View>
    );
  }

  // 3. Si está online y no hay pendientes, no mostrar nada
  if (isOnline && (!pendientes || pendientes === 0)) return null;

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: isOnline ? bgPending : bgOffline },
      ]}
    >
      <View style={styles.contentRow}>
        {!isOnline ? (
          <CloudOff size={16} color="#FFFFFF" />
        ) : (
          <RefreshCw size={16} color="#FFFFFF" />
        )}
        <Text style={styles.texto}>
          {!isOnline
            ? `Modo Fuera de Línea - Guardado en el teléfono, pendiente de enviar (${pendientes || 0})`
            : `${pendientes} guardado(s) en el teléfono, pendiente de enviar`}
        </Text>
      </View>

      {isOnline && pendientes > 0 && (
        <TouchableOpacity
          onPress={sincronizarAhora}
          disabled={cargando}
          style={styles.btnSync}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Sincronizar operaciones pendientes"
        >
          <Text style={styles.btnSyncTexto}>
            {cargando ? "Subiendo..." : "Sincronizar"}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  contentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  texto: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
    flexShrink: 1,
  },
  btnSync: {
    backgroundColor: "rgba(255,255,255,0.22)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 32,
    justifyContent: "center",
    borderRadius: 4,
    marginLeft: 8,
  },
  btnSyncTexto: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
});

export default OfflineBanner;
