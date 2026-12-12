import React from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
} from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { useNotificaciones } from "../../context/NotificacionesContext";
import { ScreenShell } from "../../components/common/ScreenShell";
import { EmptyState } from "../../components/common/EmptyState";
import { Badge } from "../../components/common/Badge";
import {
  BellOff,
  Truck,
  PackageCheck,
  AlertCircle,
  XCircle,
  RotateCw,
  CheckSquare,
  Flag,
  CheckCheck,
  Clock,
} from "lucide-react-native";

const OFFSET_BOLIVIA_MS = -4 * 60 * 60 * 1000; // America/La_Paz (UTC-4 fijo, sin DST)

const aFechaBolivia = (dateUtc) => new Date(dateUtc.getTime() + OFFSET_BOLIVIA_MS);

const formatearFechaHoraReal = (valor) => {
  if (!valor) return "";
  try {
    const raw = String(valor).trim();
    const tieneZona = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw);
    const isoNormalizado =
      !tieneZona && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw)
        ? `${raw.replace(" ", "T")}Z`
        : raw;
    const d = new Date(isoNormalizado);
    if (isNaN(d.getTime())) return raw;

    const bo = aFechaBolivia(d);
    const ahoraBo = aFechaBolivia(new Date());

    const pad = (n) => String(n).padStart(2, "0");
    const hora = `${pad(bo.getUTCHours())}:${pad(bo.getUTCMinutes())}`;

    const inicioDiaBo = Date.UTC(bo.getUTCFullYear(), bo.getUTCMonth(), bo.getUTCDate());
    const inicioHoyBo = Date.UTC(
      ahoraBo.getUTCFullYear(),
      ahoraBo.getUTCMonth(),
      ahoraBo.getUTCDate()
    );
    const diffDias = Math.round((inicioHoyBo - inicioDiaBo) / (24 * 60 * 60 * 1000));

    if (diffDias === 0) return `Hoy · ${hora}`;
    if (diffDias === 1) return `Ayer · ${hora}`;

    const dia = pad(bo.getUTCDate());
    const mes = pad(bo.getUTCMonth() + 1);
    const anio = bo.getUTCFullYear();
    return `${dia}/${mes}/${anio} · ${hora}`;
  } catch {
    return "";
  }
};

export const BandejaAvisosScreen = ({ navigation }) => {
  const colors = useThemeColors();
  const {
    notificaciones,
    conteoNoLeidas,
    cargando,
    refrescarNotificaciones,
    manejarPresionarAviso,
    marcarTodasComoLeidas,
  } = useNotificaciones();

  const obtenerMetaPorTipo = (tipo) => {
    const tipoNorm = String(tipo || "").toUpperCase();
    switch (tipoNorm) {
      case "RUTA_ASIGNADA":
        return { icono: Truck, variant: "info", etiqueta: "Ruta Asignada" };
      case "CARGA_CAMION_APROBADA":
        return { icono: PackageCheck, variant: "success", etiqueta: "Carga Aprobada" };
      case "CARGA_CAMION_OBSERVADA":
        return { icono: AlertCircle, variant: "warning", etiqueta: "Carga Observada" };
      case "CARGA_CAMION_RECHAZADA":
        return { icono: XCircle, variant: "danger", etiqueta: "Carga Rechazada" };
      case "RUTA_REORDENADA":
        return { icono: RotateCw, variant: "info", etiqueta: "Ruta Reordenada" };
      case "OPERACION_REVISADA":
        return { icono: CheckSquare, variant: "info", etiqueta: "Operación Revisada" };
      case "RUTA_FINALIZADA_ADMIN":
        return { icono: Flag, variant: "primary", etiqueta: "Ruta Finalizada" };
      case "ABONO_QR_APROBADO":
      case "ABONO_APROBADO":
        return { icono: CheckSquare, variant: "success", etiqueta: "Abono QR Aprobado" };
      case "ABONO_QR_RECHAZADO":
      case "ABONO_RECHAZADO":
        return { icono: XCircle, variant: "danger", etiqueta: "Abono QR Observado" };
      case "TELEMETRIA_PING":
        return { icono: Truck, variant: "primary", etiqueta: "Ubicación Solicitada" };
      case "AVISO_RUTA":
        return { icono: Truck, variant: "info", etiqueta: "Aviso de Ruta" };
      default:
        return { icono: AlertCircle, variant: "neutral", etiqueta: "Aviso Operativo" };
    }
  };

  const renderItem = ({ item }) => {
    const meta = obtenerMetaPorTipo(item.tipo);

    return (
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: item.leido ? colors.surface : colors.primaryLight,
            borderColor: item.leido ? colors.border : colors.primaryBorder,
          },
        ]}
        onPress={() => manejarPresionarAviso(item, navigation)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={`${meta.etiqueta}: ${item.titulo}`}
      >
        <View style={styles.cardHeader}>
          <Badge text={meta.etiqueta} variant={meta.variant} icon={meta.icono} />
          <View style={styles.metaRight}>
            {!item.leido && (
              <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />
            )}
            <Clock size={11} color={colors.textMuted} />
            <Text style={[styles.fecha, { color: colors.textMuted }]}>
              {formatearFechaHoraReal(
                item.fecha_creacion || item.FechaCreacion || item.timestamp
              )}
            </Text>
          </View>
        </View>

        <Text style={[styles.titulo, { color: colors.text }]}>{item.titulo}</Text>
        <Text style={[styles.mensaje, { color: colors.textSecondary }]}>{item.mensaje}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <ScreenShell
      title="Bandeja de Avisos"
      subtitle={
        conteoNoLeidas > 0
          ? `${conteoNoLeidas} avisos pendientes de lectura`
          : "Todos los avisos al día"
      }
      showOfflineBanner={false}
    >
      {conteoNoLeidas > 0 && (
        <View
          style={[
            styles.barraAcciones,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.contadorTexto, { color: colors.textMuted }]}>
            {conteoNoLeidas} sin leer
          </Text>
          <TouchableOpacity
            style={[
              styles.botonMarcarTodas,
              {
                backgroundColor: colors.primaryLight,
                borderColor: colors.primaryBorder,
              },
            ]}
            onPress={marcarTodasComoLeidas}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Marcar todas como leídas"
          >
            <CheckCheck size={15} color={colors.primaryText} />
            <Text style={[styles.botonMarcarTodasTexto, { color: colors.primaryText }]}>
              Marcar leídas
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={notificaciones}
        keyExtractor={(item, index) =>
          String(item.id || item.id_notificacion || `aviso-${index}`)
        }
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={cargando}
            onRefresh={refrescarNotificaciones}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon={BellOff}
            titulo="Sin avisos pendientes"
            mensaje="Aquí se mostrarán las asignaciones de ruta, aprobaciones de carga y confirmaciones operativas asignadas a ti."
          />
        }
      />
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  barraAcciones: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  contadorTexto: {
    fontSize: 12,
    fontWeight: "600",
  },
  botonMarcarTodas: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 38,
    borderRadius: 4,
    borderWidth: 1,
  },
  botonMarcarTodasTexto: {
    fontSize: 12,
    fontWeight: "700",
  },
  listContent: {
    padding: 14,
    gap: 10,
  },
  card: {
    borderRadius: 4,
    padding: 14,
    borderWidth: 1,
    minHeight: 48,
  },
  metaRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  fecha: {
    fontSize: 11,
    fontVariant: ["tabular-nums"],
    flexShrink: 0,
  },
  titulo: {
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 4,
  },
  mensaje: {
    fontSize: 13,
    lineHeight: 18,
  },
});

export default BandejaAvisosScreen;
