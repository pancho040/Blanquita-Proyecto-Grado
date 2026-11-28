import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Linking } from "react-native";
import { MapPin, Phone, DollarSign, ChevronRight } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { Card } from "../common/Card";
import { Badge } from "../common/Badge";

export const ParadaCard = ({ parada, onPress, onDetalle, _onEntregar, _onCobrar }) => {
  const colors = useThemeColors();
  const handlePress = onPress || onDetalle;

  const estadoRaw = String(
    parada.Estado || parada.estado || parada.EstadoEntrega || parada.estado_entrega || ""
  ).toUpperCase();
  const esRequiereCorreccion =
    estadoRaw === "REQUIERE_CORRECCION" || Boolean(parada.errorSincronizacion);
  const esEntregado =
    !esRequiereCorreccion &&
    (estadoRaw === "ENTREGADO" || estadoRaw === "ENTREGADA" || parada.IdEstadoPedido === 3);
  const esNoEntregado =
    !esRequiereCorreccion &&
    (estadoRaw === "NO_ENTREGADO" || estadoRaw === "CANCELADO" || parada.IdEstadoPedido === 4);
  const pendienteSincronizar = Boolean(parada.pendienteSincronizar);

  const orden = parada.OrdenVisita || parada.secuencia || parada.orden || "1";
  const nombrePunto =
    parada.NombrePuntoVenta ||
    parada.cliente?.nombre_comercial ||
    parada.cliente?.razon_social ||
    "Punto de Entrega";
  const nombreCliente =
    parada.NombreCliente ||
    parada.cliente?.razon_social ||
    parada.cliente?.nombre_comercial ||
    "Cliente";
  const direccion =
    parada.Direccion || parada.cliente?.direccion || "Sucre, Bolivia";
  const telefono = parada.Telefono || parada.cliente?.telefono;
  const monto = Number(
    parada.MontoPedido || parada.pedido?.monto_total || parada.monto_total || 0
  );

  const llamarCliente = () => {
    if (telefono) {
      Linking.openURL(`tel:${telefono}`).catch(() => {});
    }
  };

  return (
    <Card
      style={[
        styles.card,
        esRequiereCorreccion && {
          borderColor: colors.danger,
          borderWidth: 1.5,
          backgroundColor: colors.dangerLight,
        },
      ]}
      onPress={handlePress}
    >
      {/* Encabezado: Número de Parada + Nombre Cliente + Badge Estado */}
      <View style={styles.headerRow}>
        <View
          style={[
            styles.ordenBadge,
            {
              backgroundColor: esRequiereCorreccion ? colors.dangerLight : colors.primaryLight,
              borderColor: esRequiereCorreccion ? colors.dangerBorder : colors.primaryBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.ordenText,
              { color: esRequiereCorreccion ? colors.danger : colors.primaryText },
            ]}
          >
            #{orden}
          </Text>
        </View>

        <View style={styles.clienteInfo}>
          <Text style={[styles.nombrePunto, { color: colors.text }]} numberOfLines={1}>
            {nombrePunto}
          </Text>
          {nombreCliente && nombreCliente !== nombrePunto && (
            <Text style={[styles.nombreCliente, { color: colors.textSecondary }]} numberOfLines={1}>
              {nombreCliente}
            </Text>
          )}
        </View>

        <View style={{ alignItems: "flex-end", gap: 3 }}>
          {esRequiereCorreccion ? (
            <Badge text="Requiere corrección" variant="danger" />
          ) : esEntregado ? (
            <Badge
              text={pendienteSincronizar ? "Por sincronizar" : "Sincronizada"}
              variant={pendienteSincronizar ? "warning" : "success"}
            />
          ) : esNoEntregado ? (
            <Badge text="No Entregado" variant="danger" />
          ) : (
            <Badge text="Pendiente" variant="warning" />
          )}
        </View>
      </View>

      {/* Dirección */}
      <View style={styles.detailRow}>
        <MapPin size={15} color={colors.primaryText} style={styles.detailIcon} />
        <Text style={[styles.detailText, { color: colors.textSecondary }]} numberOfLines={1}>
          {direccion}
        </Text>
      </View>

      {/* Monto y Teléfono */}
      <View style={[styles.footerRow, { borderTopColor: colors.border }]}>
        <View style={styles.montoBox}>
          <DollarSign size={15} color={colors.success} />
          <Text style={[styles.montoText, { color: colors.success }]}>
            Bs. {monto.toFixed(2)}
          </Text>
        </View>

        <View style={styles.rightActions}>
          {telefono && (
            <TouchableOpacity
              onPress={llamarCliente}
              style={[
                styles.callBtn,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.borderStrong,
                },
              ]}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={`Llamar a ${nombrePunto}`}
            >
              <Phone size={14} color={colors.primaryText} />
              <Text style={[styles.callText, { color: colors.primaryText }]}>Llamar</Text>
            </TouchableOpacity>
          )}
          <ChevronRight size={18} color={colors.textMuted} />
        </View>
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  ordenBadge: {
    minWidth: 34,
    height: 34,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  ordenText: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  clienteInfo: {
    flex: 1,
    marginRight: 8,
  },
  nombrePunto: {
    fontSize: 15,
    fontWeight: "800",
  },
  nombreCliente: {
    fontSize: 12,
    marginTop: 1,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  detailIcon: {
    marginRight: 6,
  },
  detailText: {
    fontSize: 12,
    flex: 1,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 10,
    borderTopWidth: 1,
  },
  montoBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  montoText: {
    fontSize: 14,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  callBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    minHeight: 34,
    borderRadius: 4,
    borderWidth: 1,
    gap: 4,
  },
  callText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
});

export default ParadaCard;
