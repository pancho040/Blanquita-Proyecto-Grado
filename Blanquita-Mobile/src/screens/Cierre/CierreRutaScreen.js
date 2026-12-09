import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta } from '../../context/RutaContext';
import { useNetwork } from '../../context/NetworkContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { SyncQueue } from '../../database/syncQueue';
import { LogisticaApi } from '../../api/logisticaApi';
import {
  Banknote,
  CheckCircle2,
  AlertTriangle,
  Package,
  ShieldCheck,
  Calculator,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';

export const CierreRutaScreen = () => {
  const colors = useThemeColors();
  const { metricas } = useRuta() || {};
  const { isOnline = true } = useNetwork() || {};

  const [pendientesCola, setPendientesCola] = useState(0);
  const [inventarioCamion, setInventarioCamion] = useState([]);
  const [valorSobranteReval, setValorSobranteReval] = useState(0);

  const [mostrarCalculadora, setMostrarCalculadora] = useState(false);
  const [efectivoContado, setEfectivoContado] = useState('');

  const totalEfectivo = Number(metricas?.total_efectivo || 0);
  const totalQr = Number(metricas?.total_qr || 0);
  const totalTransferencia = Number(metricas?.total_transferencia || 0);
  const totalRecaudado = Number(
    metricas?.total_recaudado ?? totalEfectivo + totalQr + totalTransferencia
  );

  const efectivoContadoNum = parseFloat(efectivoContado);
  const tieneConteo = !isNaN(efectivoContadoNum) && efectivoContado.trim() !== '';
  const diferenciaEfectivo = useMemo(() => {
    if (!tieneConteo) return 0;
    return efectivoContadoNum - totalEfectivo;
  }, [tieneConteo, efectivoContadoNum, totalEfectivo]);

  const totalUnidadesRemanentes = useMemo(() => {
    return inventarioCamion.reduce((sum, it) => sum + Number(it.cantidad_remanente || 0), 0);
  }, [inventarioCamion]);

  useEffect(() => {
    let activo = true;
    async function verificarColaYStock() {
      try {
        const cant = await SyncQueue.contarPendientes();
        if (activo) setPendientesCola(cant);
      } catch (_err) {
        // Degradación silenciosa
      }

      try {
        const inv = await LogisticaApi.obtenerMiInventarioCamion();
        if (activo && inv?.items) {
          setInventarioCamion(inv.items);
          setValorSobranteReval(
            Number(inv?.valor_total_revalorizado_bs || inv?.valor_total_camion_bs || 0)
          );
        }
      } catch (_err) {
        // Degradación silenciosa sin bloquear pantalla
      }
    }
    verificarColaYStock();
    return () => {
      activo = false;
    };
  }, []);

  return (
    <ScreenShell
      title="Resumen de Jornada"
      subtitle="Pre-arqueo de caja y camión"
      keyboardAvoiding
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Aviso único de gobernanza */}
        <View
          style={[
            styles.infoBanner,
            {
              backgroundColor: colors.infoLight,
              borderColor: colors.infoBorder,
            },
          ]}
        >
          <ShieldCheck size={18} color={colors.primaryText} style={styles.infoIcon} />
          <Text style={[styles.infoText, { color: colors.text }]}>
            El cierre oficial de ruta lo realiza Administración. Usa este resumen para verificar tu efectivo y stock sobrante antes de entregar en ventanilla.
          </Text>
        </View>

        {(!isOnline || pendientesCola > 0) && (
          <View
            style={[
              styles.alertaSyncBox,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <AlertTriangle size={18} color={colors.danger} />
            <Text style={[styles.alertaSyncText, { color: colors.danger }]}>
              {!isOnline
                ? 'Sin conexión a internet. Sincroniza tus operaciones antes de entregar caja.'
                : `Tienes ${pendientesCola} operación(es) pendiente(s) de sincronizar antes del cierre.`}
            </Text>
          </View>
        )}

        {/* 1. Resumen Financiero (Solo Lectura + mini-calculadora opcional) */}
        <Card title="Resumen Financiero" icon={Banknote} style={styles.cardSection}>
          <View style={styles.filasContainer}>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>Efectivo</Text>
              <Text style={[styles.filaValor, { color: colors.text }]}>
                Bs. {totalEfectivo.toFixed(2)}
              </Text>
            </View>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>QR</Text>
              <Text style={[styles.filaValor, { color: colors.text }]}>
                Bs. {totalQr.toFixed(2)}
              </Text>
            </View>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>
                Transferencia
              </Text>
              <Text style={[styles.filaValor, { color: colors.text }]}>
                Bs. {totalTransferencia.toFixed(2)}
              </Text>
            </View>
            <View style={styles.filaTotal}>
              <Text style={[styles.totalLabel, { color: colors.text }]}>Total recaudado</Text>
              <Text style={[styles.totalValor, { color: colors.primaryText }]}>
                Bs. {totalRecaudado.toFixed(2)}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[
              styles.calcToggle,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setMostrarCalculadora((prev) => !prev)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ expanded: mostrarCalculadora }}
          >
            <Calculator size={16} color={colors.primaryText} />
            <Text style={[styles.calcToggleText, { color: colors.primaryText }]}>
              Comparar con mi efectivo contado
            </Text>
            {mostrarCalculadora ? (
              <ChevronUp size={16} color={colors.textMuted} />
            ) : (
              <ChevronDown size={16} color={colors.textMuted} />
            )}
          </TouchableOpacity>

          {mostrarCalculadora && (
            <View style={[styles.calcBody, { borderTopColor: colors.border }]}>
              <Input
                label="Efectivo físico contado (Bs.)"
                placeholder={totalEfectivo.toFixed(2)}
                value={efectivoContado}
                onChangeText={setEfectivoContado}
                keyboardType="numeric"
                isNumeric
              />

              {tieneConteo && (
                Math.abs(diferenciaEfectivo) < 0.05 ? (
                  <View
                    style={[
                      styles.badgeCuadre,
                      {
                        backgroundColor: colors.successLight,
                        borderColor: colors.successBorder,
                      },
                    ]}
                  >
                    <CheckCircle2 size={16} color={colors.success} />
                    <Text style={[styles.badgeCuadreText, { color: colors.success }]}>
                      Efectivo cuadrado con el sistema
                    </Text>
                  </View>
                ) : diferenciaEfectivo < -0.05 ? (
                  <View
                    style={[
                      styles.badgeCuadre,
                      {
                        backgroundColor: colors.dangerLight,
                        borderColor: colors.dangerBorder,
                      },
                    ]}
                  >
                    <AlertTriangle size={16} color={colors.danger} />
                    <Text style={[styles.badgeCuadreText, { color: colors.danger }]}>
                      Faltan Bs. {Math.abs(diferenciaEfectivo).toFixed(2)} respecto a Bs.{' '}
                      {totalEfectivo.toFixed(2)}
                    </Text>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.badgeCuadre,
                      {
                        backgroundColor: colors.infoLight,
                        borderColor: colors.infoBorder,
                      },
                    ]}
                  >
                    <CheckCircle2 size={16} color={colors.info} />
                    <Text style={[styles.badgeCuadreText, { color: colors.info }]}>
                      Sobran Bs. {diferenciaEfectivo.toFixed(2)} respecto a Bs.{' '}
                      {totalEfectivo.toFixed(2)}
                    </Text>
                  </View>
                )
              )}
            </View>
          )}
        </Card>

        {/* 2. Stock Remanente en Camión */}
        <Card title="Stock Remanente en Camión" icon={Package} style={styles.cardSection}>
          {inventarioCamion.length === 0 ? (
            <Text style={[styles.emptyStockText, { color: colors.textMuted }]}>
              No hay stock remanente registrado en el camión.
            </Text>
          ) : (
            <>
              {inventarioCamion.map((it, idx) => (
                <View
                  key={it.presentacion_id || idx}
                  style={[
                    styles.stockRow,
                    idx < inventarioCamion.length - 1 && {
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.stockNombre, { color: colors.text }]} numberOfLines={2}>
                    {it.nombre_producto}
                  </Text>
                  <Text style={[styles.stockCantidad, { color: colors.primaryText }]}>
                    {Number(it.cantidad_remanente || 0)} u.
                  </Text>
                </View>
              ))}

              <View style={[styles.stockResumenFooter, { borderTopColor: colors.borderStrong }]}>
                <Text style={[styles.stockResumenLabel, { color: colors.textSecondary }]}>
                  Total en camión: {totalUnidadesRemanentes} u.
                </Text>
                {valorSobranteReval > 0 && (
                  <Text style={[styles.stockResumenValor, { color: colors.text }]}>
                    Bs. {valorSobranteReval.toFixed(2)}
                  </Text>
                )}
              </View>
            </>
          )}
        </Card>
      </ScrollView>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: 14,
    paddingBottom: 32,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  infoIcon: {
    marginTop: 1,
  },
  infoText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
  },
  alertaSyncBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  alertaSyncText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
  cardSection: {
    marginBottom: 14,
  },
  filasContainer: {
    marginBottom: 12,
  },
  filaResumen: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  filaLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  filaValor: {
    fontSize: 13.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  filaTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
  },
  totalLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  totalValor: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  calcToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    minHeight: 44,
    gap: 8,
  },
  calcToggleText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
  },
  calcBody: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  badgeCuadre: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 4,
    gap: 6,
    marginTop: 4,
  },
  badgeCuadreText: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
  emptyStockText: {
    fontSize: 12.5,
    textAlign: 'center',
    paddingVertical: 12,
  },
  stockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    gap: 12,
  },
  stockNombre: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  stockCantidad: {
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  stockResumenFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  stockResumenLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stockResumenValor: {
    fontSize: 13.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});

export default CierreRutaScreen;
