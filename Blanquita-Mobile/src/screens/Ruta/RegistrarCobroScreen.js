import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta } from '../../context/RutaContext';
import { useLocation } from '../../context/LocationContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { PaymentSelector } from '../../components/common/PaymentSelector';
import { PhotoCapture } from '../../components/common/PhotoCapture';
import { LogisticaApi } from '../../api/logisticaApi';
import {
  DollarSign,
  Receipt,
  Clock,
  Layers,
  AlertTriangle,
} from 'lucide-react-native';

export const RegistrarCobroScreen = ({ route, navigation }) => {
  const colors = useThemeColors();
  const { parada, cliente, pedido } = route.params || {};
  const { registrarCobro } = useRuta();
  const { location } = useLocation();

  const totalPedido = Number(pedido?.monto_total || pedido?.MontoTotal || 0);
  const saldoPendiente = Number(cliente?.saldo_pendiente || 0);

  const [esMixto, setEsMixto] = useState(false);

  const [metodoSimple, setMetodoSimple] = useState('EFECTIVO');
  const [montoSimple, setMontoSimple] = useState(totalPedido > 0 ? totalPedido.toFixed(2) : '');
  const [referenciaSimple, setReferenciaSimple] = useState('');
  const [fotoSimpleUri, setFotoSimpleUri] = useState(null);

  const [montoEfectivo, setMontoEfectivo] = useState('');
  const [montoQr, setMontoQr] = useState('');
  const [referenciaQr, setReferenciaQr] = useState('');
  const [fotoQrUri, setFotoQrUri] = useState(null);

  const [montoTransferencia, setMontoTransferencia] = useState('');
  const [referenciaTransf, setReferenciaTransf] = useState('');
  const [fotoTransfUri, setFotoTransfUri] = useState(null);

  const [montoCredito, setMontoCredito] = useState('');
  const [diasCredito, setDiasCredito] = useState('15');

  const [observaciones, setObservaciones] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSeleccionarMontoSugerido = (val) => {
    if (!esMixto) {
      setMontoSimple(val.toFixed(2));
    } else {
      setMontoEfectivo(val.toFixed(2));
    }
  };

  const calcularTotalMixto = () => {
    const ef = parseFloat(montoEfectivo) || 0;
    const qr = parseFloat(montoQr) || 0;
    const tr = parseFloat(montoTransferencia) || 0;
    const cr = parseFloat(montoCredito) || 0;
    return ef + qr + tr + cr;
  };

  const fotoRequeridaFalta = useMemo(() => {
    if (!esMixto) {
      if ((metodoSimple === 'QR' || metodoSimple === 'TRANSFERENCIA') && !fotoSimpleUri) {
        return true;
      }
    } else {
      const qr = parseFloat(montoQr) || 0;
      const tr = parseFloat(montoTransferencia) || 0;
      if (qr > 0 && !fotoQrUri) return true;
      if (tr > 0 && !fotoTransfUri) return true;
    }
    return false;
  }, [esMixto, metodoSimple, fotoSimpleUri, montoQr, fotoQrUri, montoTransferencia, fotoTransfUri]);

  const handleConfirmarCobro = async () => {
    let payload = {};

    if (!esMixto) {
      const numMonto = parseFloat(montoSimple);
      if (isNaN(numMonto) || numMonto <= 0) {
        Alert.alert('Monto Inválido', 'Ingrese un importe válido mayor a Bs. 0.');
        return;
      }

      if ((metodoSimple === 'QR' || metodoSimple === 'TRANSFERENCIA') && !fotoSimpleUri) {
        Alert.alert(
          'Comprobante Obligatorio',
          `El cobro mediante ${metodoSimple} exige obligatoriamente fotografía del comprobante de transferencia bancaria.`
        );
        return;
      }

      payload = {
        id_pedido: pedido?.id || pedido?.IdPedido || parada?.IdPedido,
        monto_total: numMonto,
        latitud: location?.latitude || -19.0483,
        longitud: location?.longitude || -65.2598,
        pagos: [
          {
            metodo: metodoSimple,
            monto: numMonto,
            numero_referencia: referenciaSimple.trim() || null,
            foto_uri: fotoSimpleUri || null,
          },
        ],
        observaciones: observaciones.trim() || null,
      };
    } else {
      const ef = parseFloat(montoEfectivo) || 0;
      const qr = parseFloat(montoQr) || 0;
      const tr = parseFloat(montoTransferencia) || 0;
      const cr = parseFloat(montoCredito) || 0;
      const total = ef + qr + tr + cr;

      if (total <= 0) {
        Alert.alert('Monto Inválido', 'La suma de los tramos debe ser mayor a Bs. 0.');
        return;
      }

      if (qr > 0 && !fotoQrUri) {
        Alert.alert('Comprobante QR Requerido', 'Debe tomar o adjuntar la foto del comprobante QR.');
        return;
      }

      if (tr > 0 && !fotoTransfUri) {
        Alert.alert(
          'Comprobante Transferencia Requerido',
          'Debe tomar la foto del comprobante de transferencia.'
        );
        return;
      }

      const pagos = [];
      if (ef > 0) pagos.push({ metodo: 'EFECTIVO', monto: ef });
      if (qr > 0) {
        pagos.push({
          metodo: 'QR',
          monto: qr,
          numero_referencia: referenciaQr.trim() || null,
          foto_uri: fotoQrUri || null,
        });
      }
      if (tr > 0) {
        pagos.push({
          metodo: 'TRANSFERENCIA',
          monto: tr,
          numero_referencia: referenciaTransf.trim() || null,
          foto_uri: fotoTransfUri || null,
        });
      }
      if (cr > 0) {
        pagos.push({
          metodo: 'CREDITO',
          monto: cr,
          plazo_dias: parseInt(diasCredito, 10) || 15,
        });
      }

      payload = {
        id_pedido: pedido?.id || pedido?.IdPedido || parada?.IdPedido,
        monto_total: total,
        latitud: location?.latitude || -19.0483,
        longitud: location?.longitude || -65.2598,
        pagos,
        observaciones: observaciones.trim() || null,
      };
    }

    setLoading(true);
    const resultado = await registrarCobro(parada?.id || parada?.IdPuntoVenta, payload);
    setLoading(false);

    if (resultado.success || resultado.exito) {
      try {
        await LogisticaApi.emitirDocumentoCobro({
          id_pedido: pedido?.id || pedido?.IdPedido || parada?.IdPedido,
          monto: payload.monto_total,
          metodo_pago: !esMixto ? metodoSimple : 'MIXTO',
          cliente: cliente?.razon_social || parada?.NombreCliente || 'Cliente',
          observacion: observaciones.trim() || null,
        });
      } catch (_docErr) {}

      const tieneDigital = !esMixto
        ? metodoSimple === 'QR' || metodoSimple === 'TRANSFERENCIA'
        : (parseFloat(montoQr) || 0) > 0 || (parseFloat(montoTransferencia) || 0) > 0;

      const mensajeAviso = tieneDigital
        ? 'Cobro registrado. El tramo QR/Transferencia quedó como PENDIENTE_APROBACION para validación de tesorería.'
        : 'Cobro en efectivo confirmado correctamente.';

      Alert.alert('Cobro Procesado', mensajeAviso, [
        { text: 'Aceptar', onPress: () => navigation.goBack() },
      ]);
    } else {
      Alert.alert('Error', resultado.error || resultado.message || 'No se pudo guardar el cobro.');
    }
  };

  const activeBtnBg = colors.isDark ? colors.primary : colors.primaryDark;

  return (
    <ScreenShell
      title="Registrar Cobro"
      subtitle={cliente?.razon_social || parada?.NombreCliente || 'Cliente'}
      headerProps={{ showBackButton: true }}
      keyboardAvoiding
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Resumen de Montos */}
        <Card title="Montos del Pedido" icon={DollarSign} style={styles.cardSection}>
          <View style={styles.montosRow}>
            <TouchableOpacity
              style={[
                styles.montoChip,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.borderStrong,
                },
              ]}
              onPress={() => handleSeleccionarMontoSugerido(totalPedido)}
              accessibilityRole="button"
              accessibilityLabel={`Aplicar monto del pedido Bs. ${totalPedido.toFixed(2)}`}
            >
              <Text style={[styles.chipLabel, { color: colors.textMuted }]}>
                Monto de este Pedido
              </Text>
              <Text style={[styles.chipVal, { color: colors.text }]}>
                Bs. {totalPedido.toFixed(2)}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.montoChip,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.borderStrong,
                },
              ]}
              onPress={() => handleSeleccionarMontoSugerido(saldoPendiente)}
              accessibilityRole="button"
              accessibilityLabel={`Aplicar saldo anterior Bs. ${saldoPendiente.toFixed(2)}`}
            >
              <Text style={[styles.chipLabel, { color: colors.textMuted }]}>Saldo Anterior</Text>
              <Text
                style={[
                  styles.chipVal,
                  { color: saldoPendiente > 0 ? colors.danger : colors.text },
                ]}
              >
                Bs. {saldoPendiente.toFixed(2)}
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* Modalidad */}
        <Card title="Modalidad de Cobro" icon={Layers} style={styles.cardSection}>
          <View style={styles.modalidadRow}>
            <TouchableOpacity
              style={[
                styles.modalidadBtn,
                {
                  borderColor: !esMixto ? activeBtnBg : colors.borderStrong,
                  backgroundColor: !esMixto ? activeBtnBg : colors.surface,
                },
              ]}
              onPress={() => setEsMixto(false)}
              accessibilityRole="button"
              accessibilityState={{ selected: !esMixto }}
            >
              <Text
                style={[
                  styles.modalidadText,
                  { color: !esMixto ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                Cobro Simple (1 Método)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modalidadBtn,
                {
                  borderColor: esMixto ? activeBtnBg : colors.borderStrong,
                  backgroundColor: esMixto ? activeBtnBg : colors.surface,
                },
              ]}
              onPress={() => setEsMixto(true)}
              accessibilityRole="button"
              accessibilityState={{ selected: esMixto }}
            >
              <Text
                style={[
                  styles.modalidadText,
                  { color: esMixto ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                Cobro Mixto (Varios Métodos)
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {!esMixto ? (
          <Card title="Datos del Pago" icon={Receipt} style={styles.cardSection}>
            <PaymentSelector
              selectedMethod={metodoSimple}
              onSelectMethod={(m) => setMetodoSimple(m)}
            />

            <View style={{ marginTop: 12 }}>
              <Input
                label="Importe Cobrado (Bs.) *"
                placeholder="0.00"
                value={montoSimple}
                onChangeText={setMontoSimple}
                keyboardType="numeric"
                isNumeric
              />
            </View>

            {(metodoSimple === 'QR' || metodoSimple === 'TRANSFERENCIA') && (
              <View style={[styles.qrSection, { borderTopColor: colors.border }]}>
                <View
                  style={[
                    styles.avisoPendienteBox,
                    {
                      backgroundColor: colors.warningLight,
                      borderColor: colors.warningBorder,
                    },
                  ]}
                >
                  <Clock size={16} color={colors.warning} />
                  <Text style={[styles.avisoPendienteText, { color: colors.warning }]}>
                    El pago por {metodoSimple} nacerá en estado PENDIENTE_APROBACION y será conciliado por tesorería.
                  </Text>
                </View>

                <Input
                  label="Número de Referencia Bancaria (Opcional)"
                  placeholder="Ej: BNB-QR-992812"
                  value={referenciaSimple}
                  onChangeText={setReferenciaSimple}
                />

                <PhotoCapture
                  photoUri={fotoSimpleUri}
                  onPhotoTaken={(uri) => setFotoSimpleUri(uri)}
                  onPhotoRemoved={() => setFotoSimpleUri(null)}
                  label="Foto del Comprobante Digital *"
                  required={true}
                />
              </View>
            )}
          </Card>
        ) : (
          <Card title="Desglose de Pago Mixto" icon={Receipt} style={styles.cardSection}>
            <Text style={[styles.subtext, { color: colors.textSecondary }]}>
              Ingrese los importes correspondientes a cada método aplicado:
            </Text>

            <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
              <Text style={[styles.tramoTitulo, { color: colors.text }]}>
                1. Tramo en Efectivo
              </Text>
              <Input
                label="Monto Efectivo (Bs.)"
                placeholder="0.00"
                value={montoEfectivo}
                onChangeText={setMontoEfectivo}
                keyboardType="numeric"
                isNumeric
              />
            </View>

            <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
              <Text style={[styles.tramoTitulo, { color: colors.text }]}>
                2. Tramo QR (Banca Móvil)
              </Text>
              <Input
                label="Monto QR (Bs.)"
                placeholder="0.00"
                value={montoQr}
                onChangeText={setMontoQr}
                keyboardType="numeric"
                isNumeric
              />
              {parseFloat(montoQr) > 0 && (
                <View style={{ marginTop: 8 }}>
                  <Input
                    label="Referencia QR"
                    placeholder="Ej: QR-48291"
                    value={referenciaQr}
                    onChangeText={setReferenciaQr}
                  />
                  <PhotoCapture
                    photoUri={fotoQrUri}
                    onPhotoTaken={(uri) => setFotoQrUri(uri)}
                    onPhotoRemoved={() => setFotoQrUri(null)}
                    label="Foto Comprobante QR *"
                    required={true}
                  />
                </View>
              )}
            </View>

            <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
              <Text style={[styles.tramoTitulo, { color: colors.text }]}>
                3. Tramo Transferencia Bancaria
              </Text>
              <Input
                label="Monto Transferencia (Bs.)"
                placeholder="0.00"
                value={montoTransferencia}
                onChangeText={setMontoTransferencia}
                keyboardType="numeric"
                isNumeric
              />
              {parseFloat(montoTransferencia) > 0 && (
                <View style={{ marginTop: 8 }}>
                  <Input
                    label="Referencia Transferencia"
                    placeholder="Ej: TRANSF-8812"
                    value={referenciaTransf}
                    onChangeText={setReferenciaTransf}
                  />
                  <PhotoCapture
                    photoUri={fotoTransfUri}
                    onPhotoTaken={(uri) => setFotoTransfUri(uri)}
                    onPhotoRemoved={() => setFotoTransfUri(null)}
                    label="Foto Comprobante Transferencia *"
                    required={true}
                  />
                </View>
              )}
            </View>

            <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
              <Text style={[styles.tramoTitulo, { color: colors.text }]}>
                4. Tramo a Crédito / Saldo Deudor
              </Text>
              <Input
                label="Monto a Crédito (Bs.)"
                placeholder="0.00"
                value={montoCredito}
                onChangeText={setMontoCredito}
                keyboardType="numeric"
                isNumeric
              />
              {parseFloat(montoCredito) > 0 && (
                <Input
                  label="Plazo en días"
                  placeholder="15"
                  value={diasCredito}
                  onChangeText={setDiasCredito}
                  keyboardType="numeric"
                  isNumeric
                />
              )}
            </View>

            <View style={[styles.totalMixtoBox, { borderTopColor: colors.borderStrong }]}>
              <Text style={[styles.totalMixtoLabel, { color: colors.text }]}>
                Total Cobro Mixto:
              </Text>
              <Text style={[styles.totalMixtoMonto, { color: colors.primaryText }]}>
                Bs. {calcularTotalMixto().toFixed(2)}
              </Text>
            </View>
          </Card>
        )}

        <Card title="Observaciones" style={styles.cardSection}>
          <Input
            placeholder="Ej: Pago parcial, saldo el viernes"
            value={observaciones}
            onChangeText={setObservaciones}
            multiline
            numberOfLines={2}
          />
        </Card>

        <View style={styles.submitContainer}>
          <Button
            title="Confirmar y Guardar Cobro"
            icon={DollarSign}
            variant="primary"
            size="large"
            loading={loading}
            disabled={loading || fotoRequeridaFalta}
            onPress={handleConfirmarCobro}
          />
          {fotoRequeridaFalta && (
            <View
              style={[
                styles.avisoFotoBox,
                {
                  backgroundColor: colors.warningLight,
                  borderColor: colors.warningBorder,
                },
              ]}
            >
              <AlertTriangle size={14} color={colors.warning} />
              <Text style={[styles.avisoFotoFaltante, { color: colors.warning }]}>
                Debe capturar o adjuntar el comprobante fotográfico del pago QR/Transferencia para habilitar la confirmación.
              </Text>
            </View>
          )}
        </View>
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
  montosRow: {
    flexDirection: 'row',
    gap: 8,
  },
  montoChip: {
    flex: 1,
    padding: 12,
    borderWidth: 1,
    borderRadius: 4,
    minHeight: 52,
    justifyContent: 'center',
  },
  chipLabel: {
    fontSize: 11,
    marginBottom: 2,
  },
  chipVal: {
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  modalidadRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modalidadBtn: {
    flex: 1,
    paddingVertical: 12,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  modalidadText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  qrSection: {
    marginTop: 12,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  avisoPendienteBox: {
    flexDirection: 'row',
    borderWidth: 1,
    padding: 10,
    borderRadius: 4,
    gap: 8,
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  avisoPendienteText: {
    fontSize: 11.5,
    flex: 1,
    lineHeight: 16,
    fontWeight: '600',
  },
  subtext: {
    fontSize: 12,
    marginBottom: 12,
  },
  tramoBox: {
    borderBottomWidth: 1,
    paddingBottom: 12,
    marginBottom: 12,
  },
  tramoTitulo: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
  },
  totalMixtoBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1.5,
    marginTop: 4,
  },
  totalMixtoLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  totalMixtoMonto: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  submitContainer: {
    marginTop: 4,
    marginBottom: 32,
  },
  avisoFotoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
    marginTop: 8,
  },
  avisoFotoFaltante: {
    fontSize: 11.5,
    fontWeight: '600',
    flex: 1,
    lineHeight: 16,
  },
});

export default RegistrarCobroScreen;
