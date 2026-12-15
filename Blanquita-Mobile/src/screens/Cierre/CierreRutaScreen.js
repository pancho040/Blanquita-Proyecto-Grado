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
import { Badge } from '../../components/common/Badge';
import { SyncQueue } from '../../database/syncQueue';
import { LogisticaApi } from '../../api/logisticaApi';
import { esMetodoDigital } from '../../utils/paymentValidator';
import {
  Banknote,
  CheckCircle2,
  AlertTriangle,
  Package,
  ShieldCheck,
  Calculator,
  ChevronDown,
  ChevronUp,
  Users,
  Search,
} from 'lucide-react-native';

function extraerDesgloseParada(parada) {
  const cliente =
    parada?.cliente?.nombre_comercial ||
    parada?.NombrePuntoVenta ||
    parada?.cliente?.razon_social ||
    parada?.NombreCliente ||
    'Cliente';

  const estado = String(parada?.estado || parada?.Estado || 'PENDIENTE').toUpperCase();
  const entrega = parada?.entrega || parada?.datosOperacion || null;
  const cobroCompuesto = entrega?.cobro || parada?.cobro || null;

  const itemsEntregados =
    entrega?.items_entregados ||
    entrega?.productos ||
    (estado === 'ENTREGADO' ? parada?.pedido?.items || parada?.PedidosPendientes || [] : []);

  const totalPaquetes = itemsEntregados.reduce(
    (sum, it) => sum + Number(it.cantidad || it.Cantidad || 0),
    0
  );
  const totalEntregadoBs = Number(
    entrega?.monto_total ||
      entrega?.montoTotal ||
      cobroCompuesto?.monto_total ||
      (estado === 'ENTREGADO' ? parada?.pedido?.monto_total || parada?.MontoPedido || 0 : 0)
  );

  let efectivo = 0;
  let qrTransf = 0;
  let credito = 0;

  if (cobroCompuesto) {
    if (Array.isArray(cobroCompuesto.pagos)) {
      cobroCompuesto.pagos.forEach((pg) => {
        const met = String(pg.metodo || '').toUpperCase();
        const mto = Number(pg.monto || 0);
        if (met === 'EFECTIVO') efectivo += mto;
        else if (met === 'CREDITO') credito += mto;
        else if (esMetodoDigital(met)) qrTransf += mto;
      });
    } else if (Number(cobroCompuesto.monto || 0) > 0) {
      const met = String(cobroCompuesto.metodoPago || cobroCompuesto.metodo_pago || '').toUpperCase();
      const mto = Number(cobroCompuesto.monto || 0);
      if (met === 'EFECTIVO') efectivo += mto;
      else if (met === 'CREDITO') credito += mto;
      else qrTransf += mto;
    }

    if (cobroCompuesto.credito && Number(cobroCompuesto.credito.saldo || 0) > 0) {
      credito += Number(cobroCompuesto.credito.saldo || 0);
    }
  }

  const diferenciaCliente =
    totalEntregadoBs > 0 ? Number((totalEntregadoBs - (efectivo + qrTransf + credito)).toFixed(2)) : 0;

  return {
    id: parada?.id || parada?.IdPuntoVenta || cliente,
    orden: parada?.secuencia || parada?.OrdenVisita || parada?.orden || '-',
    cliente,
    estado,
    totalPaquetes,
    totalEntregadoBs,
    efectivo: Number(efectivo.toFixed(2)),
    qrTransf: Number(qrTransf.toFixed(2)),
    credito: Number(credito.toFixed(2)),
    diferenciaCliente,
    tieneActividad:
      estado === 'ENTREGADO' ||
      estado === 'NO_ENTREGADO' ||
      efectivo > 0 ||
      qrTransf > 0 ||
      credito > 0,
  };
}

export const CierreRutaScreen = () => {
  const colors = useThemeColors();
  const { metricas, hojaRuta, asignacionActiva } = useRuta() || {};
  const { isOnline = true } = useNetwork() || {};

  const [pendientesCola, setPendientesCola] = useState(0);
  const [inventarioCamion, setInventarioCamion] = useState([]);
  const [valorSobranteReval, setValorSobranteReval] = useState(0);

  const [mostrarCalculadora, setMostrarCalculadora] = useState(false);
  const [efectivoContado, setEfectivoContado] = useState('');

  const paradasFuente = useMemo(() => {
    if (hojaRuta?.paradas && hojaRuta.paradas.length > 0) return hojaRuta.paradas;
    return asignacionActiva?.paradas || asignacionActiva?.Paradas || [];
  }, [hojaRuta, asignacionActiva]);

  const resumenPorCliente = useMemo(() => {
    return paradasFuente.map(extraerDesgloseParada);
  }, [paradasFuente]);

  const clientesAtendidos = useMemo(() => {
    return resumenPorCliente.filter((c) => c.tieneActividad);
  }, [resumenPorCliente]);

  const totalesCalculadosClientes = useMemo(() => {
    return clientesAtendidos.reduce(
      (acc, c) => ({
        efectivo: acc.efectivo + c.efectivo,
        qrTransf: acc.qrTransf + c.qrTransf,
        credito: acc.credito + c.credito,
      }),
      { efectivo: 0, qrTransf: 0, credito: 0 }
    );
  }, [clientesAtendidos]);

  const totalEfectivo = Number(
    metricas?.total_efectivo ?? totalesCalculadosClientes.efectivo
  );
  const totalQrTransferencia = Number(
    metricas?.total_qr_transferencia ??
      (Number(metricas?.total_qr || 0) + Number(metricas?.total_transferencia || 0) ||
        totalesCalculadosClientes.qrTransf)
  );
  const totalCredito = Number(
    metricas?.total_credito ?? totalesCalculadosClientes.credito
  );
  const totalRecaudado = Number(
    metricas?.total_recaudado ?? totalEfectivo + totalQrTransferencia
  );

  const efectivoContadoNum = parseFloat(efectivoContado);
  const tieneConteo = !isNaN(efectivoContadoNum) && efectivoContado.trim() !== '';
  const diferenciaEfectivo = useMemo(() => {
    if (!tieneConteo) return 0;
    return Number((efectivoContadoNum - totalEfectivo).toFixed(2));
  }, [tieneConteo, efectivoContadoNum, totalEfectivo]);

  const hayDiferenciaArqueo = tieneConteo && Math.abs(diferenciaEfectivo) >= 0.05;

  // Clientes candidatos para revisar cuando hay diferencia en efectivo contado
  const clientesRevisarDiferencia = useMemo(() => {
    if (!hayDiferenciaArqueo) return [];
    const difAbs = Math.abs(diferenciaEfectivo);
    return clientesAtendidos
      .filter((c) => c.efectivo > 0 || Math.abs(c.diferenciaCliente) >= 0.05)
      .map((c) => ({
        ...c,
        coincideExacto:
          Math.abs(c.efectivo - difAbs) < 0.05 ||
          Math.abs(Math.abs(c.diferenciaCliente) - difAbs) < 0.05,
      }))
      .sort((a, b) => Number(b.coincideExacto) - Number(a.coincideExacto));
  }, [hayDiferenciaArqueo, diferenciaEfectivo, clientesAtendidos]);

  const totalUnidadesRemanentes = useMemo(() => {
    return inventarioCamion.reduce((sum, it) => sum + Number(it.cantidad_remanente || 0), 0);
  }, [inventarioCamion]);

  useEffect(() => {
    let activo = true;
    async function verificarColaYStock() {
      try {
        const cant = await SyncQueue.contarPendientes();
        if (activo) setPendientesCola(cant);
      } catch (_err) {}

      try {
        const inv = await LogisticaApi.obtenerMiInventarioCamion();
        if (activo && inv?.items) {
          setInventarioCamion(inv.items);
          setValorSobranteReval(
            Number(inv?.valor_total_revalorizado_bs || inv?.valor_total_camion_bs || 0)
          );
        }
      } catch (_err) {}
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
            El cierre oficial de ruta lo realiza Administración. Usa este resumen para verificar tu efectivo, QR / Transferencia, créditos y stock sobrante antes de entregar en ventanilla.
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

        {/* 1. Resumen Financiero unificado */}
        <Card title="Resumen Financiero" icon={Banknote} style={styles.cardSection}>
          <View style={styles.filasContainer}>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>Efectivo</Text>
              <Text style={[styles.filaValor, { color: colors.text }]}>
                Bs. {totalEfectivo.toFixed(2)}
              </Text>
            </View>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>
                QR / Transferencia
              </Text>
              <Text style={[styles.filaValor, { color: colors.text }]}>
                Bs. {totalQrTransferencia.toFixed(2)}
              </Text>
            </View>
            <View style={[styles.filaResumen, { borderBottomColor: colors.border }]}>
              <Text style={[styles.filaLabel, { color: colors.textSecondary }]}>
                Crédito otorgado
              </Text>
              <Text style={[styles.filaValor, { color: colors.warning }]}>
                Bs. {totalCredito.toFixed(2)}
              </Text>
            </View>
            <View style={styles.filaTotal}>
              <Text style={[styles.totalLabel, { color: colors.text }]}>Total recaudado hoy</Text>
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
                        backgroundColor: colors.warningLight,
                        borderColor: colors.warningBorder,
                      },
                    ]}
                  >
                    <AlertTriangle size={16} color={colors.warning} />
                    <Text style={[styles.badgeCuadreText, { color: colors.warning }]}>
                      Sobran Bs. {diferenciaEfectivo.toFixed(2)} respecto a Bs.{' '}
                      {totalEfectivo.toFixed(2)}
                    </Text>
                  </View>
                )
              )}

              {/* Detector de diferencias por cliente */}
              {hayDiferenciaArqueo && (
                <View
                  style={[
                    styles.detectorBox,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.dangerBorder,
                    },
                  ]}
                >
                  <View style={styles.detectorHeader}>
                    <Search size={15} color={colors.danger} />
                    <Text style={[styles.detectorTitle, { color: colors.danger }]}>
                      Clientes con cobro en efectivo para verificar cuentas
                    </Text>
                  </View>
                  {clientesRevisarDiferencia.length === 0 ? (
                    <Text style={[styles.detectorEmpty, { color: colors.textMuted }]}>
                      No se registraron cobros en efectivo en paradas locales hoy. Verifica operaciones en cola o sin sincronizar.
                    </Text>
                  ) : (
                    clientesRevisarDiferencia.map((cli) => (
                      <View
                        key={`dif-${cli.id}`}
                        style={[
                          styles.detectorRow,
                          {
                            borderTopColor: colors.border,
                            backgroundColor: cli.coincideExacto
                              ? colors.warningLight
                              : 'transparent',
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.detectorCliente, { color: colors.text }]}>
                            #{cli.orden} {cli.cliente}
                          </Text>
                          <Text style={[styles.detectorMeta, { color: colors.textMuted }]}>
                            Entregado: Bs. {cli.totalEntregadoBs.toFixed(2)}
                            {cli.coincideExacto ? ' · Coincide con la diferencia' : ''}
                          </Text>
                        </View>
                        <Text style={[styles.detectorMonto, { color: colors.danger }]}>
                          Ef. Bs. {cli.efectivo.toFixed(2)}
                        </Text>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          )}
        </Card>

        {/* 2. Resumen punto por punto por cliente */}
        <Card title="Resumen Punto por Punto" icon={Users} style={styles.cardSection}>
          {clientesAtendidos.length === 0 ? (
            <Text style={[styles.emptyStockText, { color: colors.textMuted }]}>
              Aún no hay entregas ni cobros registrados en las paradas de hoy.
            </Text>
          ) : (
            clientesAtendidos.map((cli, idx) => (
              <View
                key={`cli-${cli.id}-${idx}`}
                style={[
                  styles.clienteRow,
                  idx < clientesAtendidos.length - 1 && {
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  },
                ]}
              >
                <View style={styles.clienteHeaderRow}>
                  <Text style={[styles.clienteNombre, { color: colors.text }]} numberOfLines={1}>
                    #{cli.orden} {cli.cliente}
                  </Text>
                  <Badge
                    text={cli.estado === 'ENTREGADO' ? 'Entregado' : cli.estado}
                    variant={cli.estado === 'ENTREGADO' ? 'success' : 'warning'}
                  />
                </View>
                <Text style={[styles.clienteMeta, { color: colors.textSecondary }]}>
                  Entregado: {cli.totalPaquetes} paq. · Bs. {cli.totalEntregadoBs.toFixed(2)}
                </Text>
                <View style={styles.clienteDesgloseRow}>
                  <Text style={[styles.desgloseTag, { color: colors.textMuted }]}>
                    Ef: Bs. {cli.efectivo.toFixed(2)}
                  </Text>
                  <Text style={[styles.desgloseTag, { color: colors.primaryText }]}>
                    QR/Tr: Bs. {cli.qrTransf.toFixed(2)}
                  </Text>
                  <Text style={[styles.desgloseTag, { color: colors.warning }]}>
                    Créd: Bs. {cli.credito.toFixed(2)}
                  </Text>
                </View>
              </View>
            ))
          )}
        </Card>

        {/* 3. Stock Remanente en Camión */}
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
  detectorBox: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
  },
  detectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  detectorTitle: {
    fontSize: 12,
    fontWeight: '800',
    flex: 1,
  },
  detectorEmpty: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  detectorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderTopWidth: 1,
    gap: 8,
  },
  detectorCliente: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  detectorMeta: {
    fontSize: 11,
    marginTop: 1,
  },
  detectorMonto: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  clienteRow: {
    paddingVertical: 10,
    gap: 4,
  },
  clienteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  clienteNombre: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
  },
  clienteMeta: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  clienteDesgloseRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 2,
  },
  desgloseTag: {
    fontSize: 11.5,
    fontWeight: '700',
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
