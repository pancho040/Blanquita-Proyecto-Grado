import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { DollarSign, Wallet } from "lucide-react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { Card } from "../common/Card";
import { KpiStrip } from "../common/KpiStrip";

export const MetricasResumen = ({ metricas, asignacion, recaudacion }) => {
  const colors = useThemeColors();

  const total = metricas?.total_paradas ?? asignacion?.paradas?.length ?? 0;
  const visitadas =
    metricas?.entregados ??
    asignacion?.paradas?.filter((p) => (p.Estado || p.estado) === "ENTREGADO").length ??
    0;
  const porcentaje = total > 0 ? Math.round((visitadas / total) * 100) : 0;

  const efectivo = Number(metricas?.total_efectivo ?? recaudacion?.efectivo ?? 0);
  const transferencias = Number(metricas?.total_qr ?? recaudacion?.transferencias ?? 0);

  return (
    <Card style={styles.container}>
      <View style={styles.progresoSection}>
        <View style={styles.progresoLabels}>
          <Text style={[styles.progresoTitulo, { color: colors.textSecondary }]}>
            Progreso de Entregas en Ruta
          </Text>
          <Text style={[styles.progresoValor, { color: colors.text }]}>
            {visitadas} de {total} ({porcentaje}%)
          </Text>
        </View>
        <View
          style={[
            styles.progressBarTrack,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <View
            style={[
              styles.progressBarFill,
              {
                backgroundColor: colors.primary,
                width: `${Math.min(100, Math.max(0, porcentaje))}%`,
              },
            ]}
          />
        </View>
      </View>

      <View style={[styles.kpiWrapper, { borderTopColor: colors.border }]}>
        <KpiStrip
          items={[
            {
              key: "efectivo",
              label: "Efectivo en Mano",
              value: `Bs. ${efectivo.toFixed(2)}`,
              tone: "success",
              icon: DollarSign,
            },
            {
              key: "qr",
              label: "QR / Transferencias",
              value: `Bs. ${transferencias.toFixed(2)}`,
              tone: "primary",
              icon: Wallet,
            },
          ]}
        />
      </View>
    </Card>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 14,
    marginBottom: 12,
  },
  progresoSection: {
    marginBottom: 12,
  },
  progresoLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  progresoTitulo: {
    fontSize: 12,
    fontWeight: "700",
  },
  progresoValor: {
    fontSize: 12,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  progressBarTrack: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
    borderWidth: 1,
  },
  progressBarFill: {
    height: "100%",
    borderRadius: 4,
  },
  kpiWrapper: {
    borderTopWidth: 1,
    paddingTop: 10,
  },
});

export default MetricasResumen;
