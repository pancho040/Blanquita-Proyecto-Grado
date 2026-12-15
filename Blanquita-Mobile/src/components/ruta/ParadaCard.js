import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, Linking } from "react-native";
import { MapPin, Phone, ChevronRight, AlertTriangle, Wallet } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { Card } from "../common/Card";
import { Badge } from "../common/Badge";
import { resolverInfoVisitaParada, obtenerColoresTipoVisita } from "./MapaRutaSvg";

export const ParadaCard = ({ parada, onPress, onDetalle, onLlamar, _onEntregar, _onCobrar }) => {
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
  const direccion =
    parada.Direccion || parada.cliente?.direccion || "Sucre, Bolivia";
  const telefono = parada.Telefono || parada.cliente?.telefono;
  const infoVisita = resolverInfoVisitaParada(parada);
  const monto = Number(
    infoVisita.montoPedido || parada.MontoPedido || parada.pedido?.monto_total || parada.monto_total || 0
  );
  const totalPaquetes = infoVisita.totalPaquetes || 0;
  const paleta = obtenerColoresTipoVisita(infoVisita, esEntregado);
  const esSoloCobro = infoVisita.tipoVisitaCodigo === "SOLO_COBRO";

  const llamarCliente = () => {
    if (onLlamar) {
      onLlamar(parada, telefono);
      return;
    }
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
        !esRequiereCorreccion && {
          borderColor: paleta.cardBorder,
          borderWidth: 1.25,
        },
      ]}
      onPress={handlePress}
    >
      {/* Fila 1: #orden + Cliente + Estado */}
      <View style={styles.headerRow}>
        <View
          style={[
            styles.ordenBadge,
            {
              backgroundColor: esRequiereCorreccion ? colors.dangerLight : paleta.pillBg,
              borderColor: esRequiereCorreccion ? colors.dangerBorder : paleta.pillBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.ordenText,
              { color: esRequiereCorreccion ? colors.danger : paleta.pillText },
            ]}
          >
            #{orden}
          </Text>
        </View>

        <Text style={[styles.nombrePunto, { color: colors.text }]} numberOfLines={1}>
          {nombrePunto}
        </Text>

        {esRequiereCorreccion ? (
          <Badge text="Corregir" variant="danger" />
        ) : esEntregado ? (
          <Badge
            text={pendienteSincronizar ? "En cola" : "Entregado"}
            variant={pendienteSincronizar ? "warning" : "success"}
          />
        ) : esNoEntregado ? (
          <Badge text="No entregado" variant="danger" />
        ) : (
          <Badge text="Pendiente" variant="warning" />
        )}
      </View>

      {/* Fila 2: Dirección + Paquetes/Monto + Llamar */}
      <View style={styles.bottomRow}>
        <View style={styles.metaCol}>
          <View style={styles.detailRow}>
            <MapPin size={13} color={colors.textMuted} style={styles.detailIcon} />
            <Text style={[styles.detailText, { color: colors.textSecondary }]} numberOfLines={1}>
              {direccion}
            </Text>
          </View>
          <Text
            style={[
              styles.montoText,
              { color: colors.isDark && esSoloCobro ? "#FBBF24" : paleta.montoColor },
            ]}
          >
            {esSoloCobro
              ? `Por cobrar: Bs. ${infoVisita.saldoCxc.toFixed(2)}`
              : `${totalPaquetes > 0 ? `${totalPaquetes} paq. · ` : ""}Bs. ${monto.toFixed(2)}`}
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
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Llamar a ${nombrePunto}`}
            >
              <Phone size={16} color={colors.primaryText} />
            </TouchableOpacity>
          )}
          <ChevronRight size={18} color={colors.textMuted} />
        </View>
      </View>

      {/* Fila 3: Badges de tipo de visita, cuota/saldo CxC y alerta mora > 30 días */}
      <View style={styles.visitBadgesRow}>
        <View
          style={[
            styles.visitPill,
            { backgroundColor: paleta.pillBg, borderColor: paleta.pillBorder },
          ]}
        >
          <Text style={[styles.visitPillText, { color: paleta.pillText }]}>
            {infoVisita.tipoVisitaLabel}
          </Text>
        </View>

        {(infoVisita.saldoCxc > 0 || infoVisita.cuotasPendientes > 0) && (
          <View
            style={[
              styles.visitPill,
              {
                backgroundColor: colors.isDark ? "#451A03" : "#FEF3C7",
                borderColor: "#F59E0B",
              },
            ]}
          >
            <Wallet size={11} color={colors.isDark ? "#FCD34D" : "#92400E"} />
            <Text style={[styles.visitPillText, { color: colors.isDark ? "#FCD34D" : "#92400E" }]}>
              {infoVisita.cuotasPendientes > 0
                ? `${infoVisita.cuotasPendientes} cuota(s) · `
                : "Deuda CxC: "}
              Bs. {infoVisita.saldoCxc.toFixed(2)}
            </Text>
          </View>
        )}

        {infoVisita.bloqueadoMora && (
          <View
            style={[
              styles.visitPill,
              { backgroundColor: "#DC2626", borderColor: "#B91C1C" },
            ]}
          >
            <AlertTriangle size={11} color="#FFFFFF" />
            <Text style={[styles.visitPillText, { color: "#FFFFFF" }]}>
              Bloqueado mora &gt; 30d
            </Text>
          </View>
        )}
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  card: {
    marginBottom: 10,
    padding: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
    gap: 8,
  },
  ordenBadge: {
    minWidth: 32,
    height: 30,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  ordenText: {
    fontSize: 12.5,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  nombrePunto: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: "800",
  },
  bottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  metaCol: {
    flex: 1,
    gap: 3,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  detailIcon: {
    marginRight: 5,
  },
  detailText: {
    fontSize: 12,
    flex: 1,
  },
  montoText: {
    fontSize: 13.5,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  callBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  visitBadgesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  visitPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
  },
  visitPillText: {
    fontSize: 10.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
});

export default ParadaCard;
