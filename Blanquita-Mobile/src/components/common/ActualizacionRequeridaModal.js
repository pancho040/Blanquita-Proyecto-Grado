import React, { useState, useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { setHardBlockListener } from "../../api/client";
import { SyncQueue } from "../../database/syncQueue";
import { SyncService } from "../../services/syncService";
import { ShieldAlert, RefreshCw, CheckCircle2 } from "lucide-react-native";
import { ModalShell } from "./ModalShell";
import { Button } from "./Button";

/**
 * Modal NO cancelable de actualización obligatoria (Punto 5 / Cierre 1.3).
 * Permite siempre sincronizar la cola local pendiente antes de instalar la nueva versión.
 */
export const ActualizacionRequeridaModal = () => {
  const colors = useThemeColors();
  const [bloqueado, setBloqueado] = useState(false);
  const [minVersion, setMinVersion] = useState("");
  const [sincronizando, setSincronizando] = useState(false);
  const [pendientes, setPendientes] = useState(0);
  const [mensajeSync, setMensajeSync] = useState(null);

  useEffect(() => {
    setHardBlockListener((required, version) => {
      setBloqueado(Boolean(required));
      if (version) setMinVersion(version);
      if (required) {
        SyncQueue.contarPendientes().then((cnt) => setPendientes(cnt));
      }
    });
  }, []);

  const handleSincronizarCola = async () => {
    setSincronizando(true);
    setMensajeSync(null);
    try {
      const resultado = await SyncService.procesarCola(true);
      const restantes = await SyncQueue.contarPendientes();
      setPendientes(restantes);
      if (resultado.exito) {
        setMensajeSync(`Cola sincronizada con éxito (${resultado.procesadas || 0} enviadas).`);
      } else {
        setMensajeSync(resultado.mensaje || "Sincronización completada parcialmente.");
      }
    } catch (_err) {
      setMensajeSync("No se pudo conectar con el servidor para sincronizar.");
    } finally {
      setSincronizando(false);
    }
  };

  if (!bloqueado) return null;

  return (
    <ModalShell
      visible={bloqueado}
      dismissible={false}
      keyboardAvoiding={false}
      cardStyle={styles.cardBody}
    >
      <View style={styles.inner}>
        <View
          style={[
            styles.iconContainer,
            {
              backgroundColor: colors.dangerLight,
              borderColor: colors.dangerBorder,
            },
          ]}
        >
          <ShieldAlert size={44} color={colors.danger} />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>ACTUALIZACIÓN REQUERIDA</Text>
        <Text style={[styles.mensaje, { color: colors.danger }]}>
          Actualización requerida. Contacte al administrador.
        </Text>
        {minVersion ? (
          <Text style={[styles.versionInfo, { color: colors.textMuted }]}>
            Versión mínima exigida por el servidor: v{minVersion}
          </Text>
        ) : null}

        <View
          style={[
            styles.avisoBloqueo,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.avisoBloqueoText, { color: colors.textSecondary }]}>
            Por motivos de seguridad y consistencia, se ha suspendido el registro de nuevas operaciones locales hasta instalar la nueva versión.
          </Text>
        </View>

        <View
          style={[
            styles.syncSection,
            {
              backgroundColor: colors.background,
              borderColor: colors.borderStrong,
            },
          ]}
        >
          <Text style={[styles.syncSectionTitle, { color: colors.text }]}>
            COLA LOCAL PENDIENTE: {pendientes} OPERACIÓN(ES)
          </Text>
          <Text style={[styles.syncSectionSub, { color: colors.textMuted }]}>
            Puedes sincronizar tus transacciones registradas para no perder información antes de actualizar:
          </Text>

          <Button
            title={sincronizando ? "SINCRONIZANDO COLA..." : "SINCRONIZAR COLA PENDIENTE"}
            icon={RefreshCw}
            loading={sincronizando}
            disabled={sincronizando}
            onPress={handleSincronizarCola}
            variant="primary"
            style={styles.fullBtn}
          />

          {mensajeSync ? (
            <View style={styles.syncFeedbackRow}>
              <CheckCircle2 size={16} color={colors.success} />
              <Text style={[styles.syncFeedbackText, { color: colors.success }]}>
                {mensajeSync}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  cardBody: {
    padding: 0,
  },
  inner: {
    padding: 20,
    alignItems: "center",
  },
  iconContainer: {
    width: 72,
    height: 72,
    borderRadius: 4,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: 0.4,
    marginBottom: 6,
    textAlign: "center",
  },
  mensaje: {
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: 8,
    lineHeight: 20,
  },
  versionInfo: {
    fontSize: 12,
    marginBottom: 12,
    textAlign: "center",
  },
  avisoBloqueo: {
    borderRadius: 4,
    padding: 12,
    borderWidth: 1,
    marginBottom: 14,
    width: "100%",
  },
  avisoBloqueoText: {
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
  },
  syncSection: {
    width: "100%",
    borderRadius: 4,
    padding: 14,
    borderWidth: 1,
    alignItems: "center",
  },
  syncSectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    marginBottom: 4,
  },
  syncSectionSub: {
    fontSize: 11.5,
    textAlign: "center",
    marginBottom: 12,
    lineHeight: 16,
  },
  fullBtn: {
    width: "100%",
  },
  syncFeedbackRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    paddingHorizontal: 8,
  },
  syncFeedbackText: {
    fontSize: 11.5,
    fontWeight: "600",
    marginLeft: 6,
    textAlign: "center",
  },
});

export default ActualizacionRequeridaModal;
