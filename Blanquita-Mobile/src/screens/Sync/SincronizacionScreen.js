import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
  RefreshControl,
} from "react-native";
import { useTheme } from "../../context/ThemeContext";
import { useNetwork } from "../../context/NetworkContext";
import { useAuth } from "../../context/AuthContext";
import { SyncQueue } from "../../database/syncQueue";
import { LocalDB } from "../../database/localDb";
import { ScreenShell } from "../../components/common/ScreenShell";
import { Card } from "../../components/common/Card";
import { Button } from "../../components/common/Button";
import { Badge } from "../../components/common/Badge";
import { EmptyState } from "../../components/common/EmptyState";
import {
  Wifi,
  WifiOff,
  RotateCw,
  Database,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Lock,
  User,
  LogOut,
  Sun,
  Moon,
} from "lucide-react-native";

export const SincronizacionScreen = () => {
  const { isDark, colors, toggleTema } = useTheme();
  const { isOnline, connectionType, forzarSincronizacion, syncInProgress, pendientes } = useNetwork();
  const { usuario, sesionExpirada, cerrarSesion, cerrarSesionConConfirmacion } = useAuth();

  const [itemsCola, setItemsCola] = useState([]);
  const [cargandoCola, setCargandoCola] = useState(false);
  const [ultimaSync, setUltimaSync] = useState(null);

  const handleCerrarSesion = async () => {
    if (cerrarSesionConConfirmacion) {
      await cerrarSesionConConfirmacion();
    } else {
      const usuarioId = usuario?.IdUsuario || usuario?.id_usuario;
      const cant = await SyncQueue.contarPendientes(usuarioId);
      const resumen = await SyncQueue.obtenerResumenDineroPendiente(usuarioId);

      const proceder = async () => {
        await cerrarSesion(true);
      };

      if (cant > 0) {
        const dineroTexto =
          resumen?.totalDineroBs > 0
            ? ` por Bs. ${resumen.totalDineroBs.toFixed(2)}`
            : "";
        Alert.alert(
          "Operaciones Pendientes de Enviar",
          `Faltan ${cant} operación(es)${dineroTexto} por enviar al servidor.\n\nQuedarán guardadas de forma segura en el teléfono para tu usuario, pero te sugerimos sincronizar antes de cerrar sesión.\n\n¿Deseas cerrar sesión de todas formas?`,
          [
            { text: "Cancelar", style: "cancel" },
            { text: "Cerrar sesión", style: "destructive", onPress: proceder },
          ]
        );
      } else {
        Alert.alert(
          "Cerrar Sesión",
          "¿Estás seguro de que deseas cerrar sesión?",
          [
            { text: "Cancelar", style: "cancel" },
            { text: "Cerrar sesión", style: "destructive", onPress: proceder },
          ]
        );
      }
    }
  };

  const cargarCola = useCallback(async () => {
    setCargandoCola(true);
    try {
      const usuarioId = usuario?.IdUsuario || usuario?.id_usuario;
      const items = await SyncQueue.obtenerPendientes(usuarioId);
      setItemsCola(items || []);
      const ultima = await LocalDB.obtenerUltimaSincronizacion();
      setUltimaSync(ultima);
    } catch (_err) {
      setItemsCola([]);
    } finally {
      setCargandoCola(false);
    }
  }, [usuario]);

  useEffect(() => {
    cargarCola();
  }, [cargarCola, pendientes, syncInProgress]);

  const handleSincronizar = async () => {
    if (!isOnline) {
      Alert.alert(
        "Sin Conexión",
        "El teléfono no tiene acceso a internet actualmente. Las operaciones están resguardadas en la memoria local cifrada y se enviarán automáticamente al retomar señal."
      );
      return;
    }

    if (sesionExpirada) {
      Alert.alert(
        "Sesión Expirada",
        "Debes volver a ingresar tus credenciales para reanudar el envío. Tus datos están guardados seguros en el teléfono."
      );
      return;
    }

    const resultado = await forzarSincronizacion();
    await cargarCola();

    if (resultado.procesadas > 0) {
      Alert.alert(
        "Sincronización Exitosa",
        `Se enviaron con éxito ${resultado.procesadas} operaciones al servidor central.`
      );
    } else if (resultado.fallidas > 0) {
      Alert.alert(
        "Aviso de Transmisión",
        `${resultado.fallidas} operaciones presentaron fallas y se mantendrán guardadas en el teléfono para reintento.`
      );
    } else if (resultado.omitidas4xx > 0) {
      Alert.alert(
        "Observación de Validación",
        `Hay ${resultado.omitidas4xx} operación(es) con error de validación 4xx. Revisa el motivo e intenta corregirla.`
      );
    } else {
      Alert.alert("Al Día", "Todas las operaciones ya fueron transmitidas.");
    }
  };

  const handleReintentarItem = async (idOperacion) => {
    await SyncQueue.resetearErrorOperacion(idOperacion);
    await cargarCola();
    if (isOnline && !sesionExpirada) {
      await forzarSincronizacion();
      await cargarCola();
    }
  };

  const formatearTipoOperacion = (tipo) => {
    switch (tipo) {
      case "ENTREGA":
      case "ENTREGA_PEDIDO":
        return "Entrega de Mercadería";
      case "ENTREGA_CON_COBRO":
        return "Entrega y Cobro Unificado";
      case "COBRO":
      case "REGISTRO_COBRO":
        return "Cobro de Saldo / Deuda";
      case "ALTA_CLIENTE":
      case "NUEVO_CLIENTE":
        return "Alta de Cliente en Ruta";
      case "NO_ENTREGA":
        return "Constancia de No Entrega";
      case "PING_GPS":
      case "TELEMETRIA_PING":
        return "Posición Satelital GPS";
      case "CIERRE_RUTA":
        return "Arqueo y Cierre de Jornada";
      default:
        return tipo;
    }
  };

  const formatearHora = (isoStr) => {
    if (!isoStr) return "--:--";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return "--:--";
      return d.toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "--:--";
    }
  };

  const formatearFechaHora = (isoStr) => {
    if (!isoStr) return "Sin registro reciente";
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return "Sin registro reciente";
      return `${d.toLocaleDateString("es-BO")} ${d.toLocaleTimeString("es-BO", {
        hour: "2-digit",
        minute: "2-digit",
      })}`;
    } catch {
      return "Sin registro reciente";
    }
  };

  return (
    <ScreenShell
      title="Conexión y Sincronización"
      subtitle={isOnline ? "En línea" : "Sin conexión"}
      showOfflineBanner={false}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={cargandoCola}
            onRefresh={cargarCola}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {sesionExpirada && (
          <View style={styles.bannerSesionExpirada}>
            <Lock size={18} color="#FFFFFF" />
            <View style={styles.bannerSesionTexto}>
              <Text style={styles.bannerSesionTitulo}>Sesión Pausada</Text>
              <Text style={styles.bannerSesionSub}>
                Inicia sesión para sincronizar (tus datos están seguros en el teléfono).
              </Text>
            </View>
          </View>
        )}

        {/* Almacén Local y Sincronización (acción principal arriba) */}
        <Card title="Almacén Local de Operaciones" icon={Database} style={styles.cardSection}>
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusIconBox,
                {
                  backgroundColor: isOnline ? colors.successLight : colors.dangerLight,
                  borderColor: isOnline ? colors.successBorder : colors.dangerBorder,
                },
              ]}
            >
              {isOnline ? (
                <Wifi size={20} color={colors.success} />
              ) : (
                <WifiOff size={20} color={colors.danger} />
              )}
            </View>
            <View style={styles.statusInfo}>
              <Text style={[styles.statusTitle, { color: colors.text }]}>
                {itemsCola.length === 0
                  ? "Todo sincronizado"
                  : `${itemsCola.length} operación(es) por enviar`}
              </Text>
              <Text style={[styles.statusSub, { color: colors.textSecondary }]}>
                {isOnline
                  ? `${String(connectionType || "Red").toUpperCase()} · Último envío: ${formatearFechaHora(ultimaSync)}`
                  : "Guardado en el teléfono hasta recuperar señal"}
              </Text>
            </View>
          </View>

          {itemsCola.length > 0 && (
            <View style={styles.syncBtnContainer}>
              <Button
                title={syncInProgress ? "Transmitiendo datos..." : "Sincronizar ahora"}
                icon={RotateCw}
                variant="primary"
                loading={syncInProgress}
                disabled={!isOnline || sesionExpirada}
                onPress={handleSincronizar}
              />
            </View>
          )}
        </Card>

        {/* Detalle de Elementos en Cola */}
        <Card
          title={`Detalle de Operaciones (${itemsCola.length})`}
          icon={FileText}
          style={styles.cardSection}
        >
          {itemsCola.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              titulo="Bandeja al Día"
              mensaje="No hay operaciones pendientes de envío."
              style={styles.inlineEmpty}
            />
          ) : (
            itemsCola.map((item, idx) => {
              const esError4xx = Boolean(item.esErrorPermanente);
              const hora = formatearHora(item.fechaCreacion || item.timestamp || item.fechaHora);
              const intentos = item.intentos || item.reintentos || 0;

              return (
                <View
                  key={item.id || `op-${idx}`}
                  style={[styles.queueItemRow, { borderBottomColor: colors.border }]}
                >
                  <View style={styles.queueItemLeft}>
                    <Text style={[styles.queueItemTitle, { color: colors.text }]}>
                      {formatearTipoOperacion(item.tipo)}
                    </Text>
                    <Text style={[styles.queueItemTime, { color: colors.textMuted }]}>
                      Hora: {hora} • Intentos: {intentos} •{" "}
                      {item.estado || "Guardado en el teléfono, pendiente de enviar"}
                    </Text>
                    {item.ultimoError ? (
                      <View style={styles.errorContainer}>
                        <AlertTriangle
                          size={13}
                          color={esError4xx ? colors.danger : colors.warning}
                        />
                        <Text
                          style={[
                            styles.queueItemError,
                            { color: esError4xx ? colors.danger : colors.warning },
                          ]}
                        >
                          {item.ultimoError}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.queueItemRight}>
                    <Badge
                      text={
                        esError4xx
                          ? "Error de Validación"
                          : intentos > 0
                          ? "Reintentando"
                          : "Pendiente"
                      }
                      variant={esError4xx ? "danger" : intentos > 0 ? "warning" : "neutral"}
                    />
                    {esError4xx && (
                      <TouchableOpacity
                        style={[
                          styles.btnReintentarItem,
                          {
                            backgroundColor: colors.primaryLight,
                            borderColor: colors.primaryBorder,
                          },
                        ]}
                        onPress={() => handleReintentarItem(item.id)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        accessibilityRole="button"
                        accessibilityLabel="Reintentar operación"
                      >
                        <Text
                          style={[styles.btnReintentarItemTexto, { color: colors.primaryText }]}
                        >
                          Reintentar
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </Card>

        {/* Cuenta y Preferencias (tema + cierre de sesión en un solo lugar limpio) */}
        <Card title="Cuenta y Preferencias" icon={User} style={styles.cardSection}>
          <View style={styles.sessionInfoRow}>
            <Text style={[styles.sessionInfoText, { color: colors.textSecondary, marginLeft: 0 }]}>
              Chofer:{" "}
              <Text style={[styles.bold, { color: colors.text }]}>
                {usuario?.NombreCompleto || usuario?.nombre || "Repartidor"}
              </Text>
            </Text>
            <TouchableOpacity
              onPress={toggleTema}
              activeOpacity={0.75}
              style={[
                styles.themeChip,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
            >
              {isDark ? (
                <Sun size={15} color={colors.warning} />
              ) : (
                <Moon size={15} color={colors.textSecondary} />
              )}
              <Text style={[styles.themeChipText, { color: colors.text }]}>
                {isDark ? "Claro" : "Oscuro"}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.logoutBtnBox, { borderTopColor: colors.border }]}>
            <Button
              title="Cerrar sesión"
              icon={LogOut}
              variant="danger"
              size="md"
              onPress={handleCerrarSesion}
            />
          </View>
        </Card>
      </ScrollView>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: 14,
    paddingBottom: 40,
  },
  cardSection: {
    marginBottom: 14,
  },
  bannerSesionExpirada: {
    backgroundColor: "#B45309",
    borderRadius: 4,
    padding: 12,
    marginBottom: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  bannerSesionTexto: {
    flex: 1,
  },
  bannerSesionTitulo: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
  },
  bannerSesionSub: {
    color: "#FFFFFF",
    fontSize: 11.5,
    marginTop: 2,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  statusIconBox: {
    width: 42,
    height: 42,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  statusInfo: {
    flex: 1,
  },
  statusTitle: {
    fontSize: 14,
    fontWeight: "700",
  },
  statusSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginVertical: 10,
  },
  sessionInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sessionInfoText: {
    fontSize: 12,
    flex: 1,
    marginLeft: 6,
  },
  bold: {
    fontWeight: "700",
  },
  lastSyncRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  lastSyncText: {
    fontSize: 11.5,
  },
  syncBtnContainer: {
    marginTop: 14,
  },
  inlineEmpty: {
    borderWidth: 0,
    marginVertical: 0,
    padding: 14,
  },
  queueItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  queueItemLeft: {
    flex: 1,
    paddingRight: 8,
  },
  queueItemRight: {
    alignItems: "flex-end",
    gap: 6,
  },
  queueItemTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  queueItemTime: {
    fontSize: 11,
    marginTop: 2,
  },
  errorContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  queueItemError: {
    fontSize: 11,
    fontWeight: "600",
    flex: 1,
  },
  btnReintentarItem: {
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 10,
    minHeight: 36,
    justifyContent: "center",
    alignItems: "center",
  },
  btnReintentarItemTexto: {
    fontSize: 11,
    fontWeight: "700",
  },
  logoutBtnBox: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  themeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 36,
    borderRadius: 4,
    borderWidth: 1,
  },
  themeChipText: {
    fontSize: 12,
    fontWeight: "700",
  },
});

export default SincronizacionScreen;
