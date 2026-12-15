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
  esMetodoDigital,
  validarPagoComprobante,
  calcularPlanPagosPreview,
} from '../../utils/paymentValidator';
import {
  DollarSign,
  Receipt,
  Clock,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  XCircle,
  Package,
} from 'lucide-react-native';

export const RegistrarCobroScreen = ({ route, navigation }) => {
  const colors = useThemeColors();
  const { parada, cliente, pedido } = route.params || {};
  const { registrarCobro, hojaRuta, inventarioCamion } = useRuta() || {};
  const { location } = useLocation();

  const totalPedido = Number(pedido?.monto_total || pedido?.MontoTotal || 0);
  const saldoPendiente = Number(
    cliente?.saldo_pendiente_cxc ??
      cliente?.saldo_pendiente ??
      parada?.saldo_pendiente_cxc ??
      parada?.SaldoDeudor ??
      0
  );
  const bloqueadoMora = Boolean(
    cliente?.bloqueado_mora ||
      parada?.bloqueado_mora ||
      Number(cliente?.dias_mora ?? parada?.dias_mora ?? 0) > 30
  );

  const esSoloCobro = totalPedido <= 0 && saldoPendiente > 0;

  // Evaluar si existe stock sobrante en el camión después de cubrir TODAS las demás paradas pendientes
  const analisisStockSobrante = useMemo(() => {
    const stockCamion = Array.isArray(inventarioCamion) ? inventarioCamion : [];
    const totalCamion = stockCamion.reduce(
      (sum, it) =>
        sum +
        Number(
          it?.cantidad_remanente ??
            it?.saldo_camion ??
            it?.stock_actual ??
            it?.cantidad_disponible ??
            it?.cantidad ??
            0
        ),
      0
    );

    const paradaActualId = String(parada?.id ?? parada?.IdPuntoVenta ?? '');
    const otrasPendientes = (hojaRuta?.paradas || []).filter((p) => {
      const pid = String(p?.id ?? p?.IdPuntoVenta ?? '');
      if (pid && pid === paradaActualId) return false;
      const st = String(p?.Estado || p?.estado || '').toUpperCase();
      return st !== 'ENTREGADO' && st !== 'ENTREGADA' && st !== 'CANCELADO' && st !== 'NO_ENTREGADO';
    });

    const totalComprometido = otrasPendientes.reduce((acc, p) => {
      const itemsP = p?.pedido?.items || p?.PedidosPendientes || p?.productos_programados || [];
      const cantP = itemsP.reduce(
        (s, it) => s + Number(it?.cantidad ?? it?.Cantidad ?? 0),
        0
      );
      return acc + cantP;
    }, 0);

    const sobrante = Math.max(0, totalCamion - totalComprometido);
    return {
      totalCamion,
      totalComprometido,
      sobrante,
      paradasPendientesCount: otrasPendientes.length,
      haySobrante: sobrante > 0,
    };
  }, [inventarioCamion, hojaRuta, parada]);

  const handleAgregarPedidoAdicional = () => {
    const irAEntrega = () => {
      navigation.navigate('RegistrarEntrega', {
        parada,
        pedido: null,
        esPedidoAdicional: true,
      });
    };

    if (!analisisStockSobrante.haySobrante) {
      Alert.alert(
        'Advertencia: Sin stock sobrante',
        `Tienes ${analisisStockSobrante.totalCamion} u. a bordo y ${analisisStockSobrante.totalComprometido} u. comprometidas para ${analisisStockSobrante.paradasPendientesCount} parada(s) pendiente(s).\n\nVender mercadería aquí puede dejar sin stock a otros clientes programados de hoy. ¿Deseas continuar de todas formas?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Continuar bajo mi criterio', style: 'destructive', onPress: irAEntrega },
        ]
      );
      return;
    }

    irAEntrega();
  };

  const [esMixto, setEsMixto] = useState(false);
  const [metodoSimple, setMetodoSimple] = useState('EFECTIVO');
  const [montoSimple, setMontoSimple] = useState(
    totalPedido > 0 ? totalPedido.toFixed(2) : saldoPendiente > 0 ? saldoPendiente.toFixed(2) : ''
  );
  const [referenciaSimple, setReferenciaSimple] = useState('');
  const [fotoSimpleUri, setFotoSimpleUri] = useState(null);

  const [montoEfectivo, setMontoEfectivo] = useState('');
  const [montoQrTransf, setMontoQrTransf] = useState('');
  const [referenciaQrTransf, setReferenciaQrTransf] = useState('');
  const [fotoQrTransfUri, setFotoQrTransfUri] = useState(null);

  const [montoCredito, setMontoCredito] = useState('');
  const [diasCredito, setDiasCredito] = useState('15');
  const [cuotasCredito, setCuotasCredito] = useState('1');
  const [creditoAceptado, setCreditoAceptado] = useState(!bloqueadoMora);

  const [observaciones, setObservaciones] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSeleccionarMontoSugerido = (val) => {
    const str = Number(val || 0) > 0 ? Number(val).toFixed(2) : '';
    if (!esMixto) {
      setMontoSimple(str);
    } else {
      setMontoEfectivo(str);
    }
  };

  const calcularTotalMixto = () => {
    const ef = parseFloat(montoEfectivo) || 0;
    const qrTr = parseFloat(montoQrTransf) || 0;
    const cr = parseFloat(montoCredito) || 0;
    return ef + qrTr + cr;
  };

  const montoCreditoActivo = useMemo(() => {
    if (!esMixto) {
      return metodoSimple === 'CREDITO' ? parseFloat(montoSimple) || 0 : 0;
    }
    return parseFloat(montoCredito) || 0;
  }, [esMixto, metodoSimple, montoSimple, montoCredito]);

  const planPagosPreview = useMemo(() => {
    if (montoCreditoActivo <= 0) return [];
    return calcularPlanPagosPreview({
      saldo: montoCreditoActivo,
      cuotas: parseInt(cuotasCredito, 10) || 1,
      plazoDias: parseInt(diasCredito, 10) || 15,
    });
  }, [montoCreditoActivo, cuotasCredito, diasCredito]);

  const validacionComprobante = useMemo(() => {
    if (!esMixto) {
      return validarPagoComprobante(metodoSimple, fotoSimpleUri);
    }
    return validarPagoComprobante('MIXTO', fotoQrTransfUri, {
      montoQrTransferencia: parseFloat(montoQrTransf) || 0,
    });
  }, [esMixto, metodoSimple, fotoSimpleUri, montoQrTransf, fotoQrTransfUri]);

  const fotoRequeridaFalta = !validacionComprobante.valido;

  const handleSeleccionarMetodoSimple = (m) => {
    if (m === 'MIXTO') {
      setEsMixto(true);
      return;
    }
    if (m === 'CREDITO' && bloqueadoMora) {
      Alert.alert(
        'Crédito Bloqueado por Mora',
        'Este cliente supera los 30 días de mora y no puede recibir nuevo crédito.'
      );
      return;
    }
    setMetodoSimple(m);
  };

  const handleConfirmarCobro = async () => {
    let payload = {};

    if (montoCreditoActivo > 0) {
      if (bloqueadoMora) {
        Alert.alert(
          'Crédito Bloqueado',
          'El cliente tiene mora mayor a 30 días. No está permitido otorgar crédito.'
        );
        return;
      }
      if (!creditoAceptado) {
        Alert.alert(
          'Crédito No Aceptado',
          'Rechazaste otorgar crédito. Cobra en Efectivo o QR / Transferencia.'
        );
        return;
      }
    }

    if (!validacionComprobante.valido) {
      Alert.alert(
        'Comprobante Obligatorio',
        validacionComprobante.error ||
          'Debes adjuntar la foto del comprobante para pagos por QR / Transferencia.'
      );
      return;
    }

    const dias = Math.max(1, parseInt(diasCredito, 10) || 15);
    const numCuotas = Math.max(1, parseInt(cuotasCredito, 10) || 1);

    if (!esMixto) {
      const numMonto = parseFloat(montoSimple);
      if (isNaN(numMonto) || numMonto <= 0) {
        Alert.alert('Monto Inválido', 'Ingrese un importe válido mayor a Bs. 0.');
        return;
      }

      const metodoFinal = esMetodoDigital(metodoSimple) ? 'QR_TRANSFERENCIA' : metodoSimple;

      if (esSoloCobro && metodoFinal === 'CREDITO') {
        Alert.alert(
          'Método no permitido',
          'En una visita de Solo Cobro debes registrar el pago en Efectivo o QR / Transferencia.'
        );
        return;
      }

      payload = {
        id_pedido: pedido?.id || pedido?.IdPedido || parada?.IdPedido || null,
        id_cliente: cliente?.id || cliente?.IdCliente || parada?.IdCliente || parada?.id_cliente || null,
        id_punto_venta: parada?.IdPuntoVenta || parada?.id || null,
        id_asignacion: hojaRuta?.id || parada?.IdAsignacion || null,
        saldoAnterior: esSoloCobro ? saldoPendiente : (totalPedido > 0 ? totalPedido : saldoPendiente),
        monto_total: numMonto,
        monto: numMonto,
        metodoPago: metodoFinal,
        latitud: location?.latitude || -19.0483,
        longitud: location?.longitude || -65.2598,
        pagos:
          metodoFinal === 'CREDITO'
            ? []
            : [
                {
                  metodo: metodoFinal,
                  monto: numMonto,
                  numero_referencia: referenciaSimple.trim() || null,
                  foto_uri: fotoSimpleUri || null,
                },
              ],
        credito:
          metodoFinal === 'CREDITO'
            ? {
                saldo: numMonto,
                cuota_inicial: 0,
                cuotas: numCuotas,
                plazo_dias: dias,
                aceptar_credito: true,
                plan_pagos: planPagosPreview,
              }
            : null,
        observacion: observaciones.trim() || null,
        observaciones: observaciones.trim() || null,
      };
    } else {
      const ef = parseFloat(montoEfectivo) || 0;
      const qrTr = parseFloat(montoQrTransf) || 0;
      const cr = parseFloat(montoCredito) || 0;
      const total = ef + qrTr + cr;

      if (total <= 0) {
        Alert.alert('Monto Inválido', 'La suma de los tramos debe ser mayor a Bs. 0.');
        return;
      }

      const pagos = [];
      if (ef > 0) pagos.push({ metodo: 'EFECTIVO', monto: ef });
      if (qrTr > 0) {
        pagos.push({
          metodo: 'QR_TRANSFERENCIA',
          monto: qrTr,
          numero_referencia: referenciaQrTransf.trim() || null,
          foto_uri: fotoQrTransfUri || null,
        });
      }

      payload = {
        id_pedido: pedido?.id || pedido?.IdPedido || parada?.IdPedido || null,
        id_cliente: cliente?.id || cliente?.IdCliente || parada?.IdCliente || parada?.id_cliente || null,
        id_punto_venta: parada?.IdPuntoVenta || parada?.id || null,
        id_asignacion: hojaRuta?.id || parada?.IdAsignacion || null,
        saldoAnterior: esSoloCobro ? saldoPendiente : (totalPedido > 0 ? totalPedido : saldoPendiente),
        monto_total: total,
        monto: ef + qrTr,
        metodoPago: 'MIXTO',
        latitud: location?.latitude || -19.0483,
        longitud: location?.longitude || -65.2598,
        pagos,
        credito:
          cr > 0
            ? {
                saldo: cr,
                cuota_inicial: ef + qrTr,
                cuotas: numCuotas,
                plazo_dias: dias,
                aceptar_credito: true,
                plan_pagos: planPagosPreview,
              }
            : null,
        observacion: observaciones.trim() || null,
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
          metodo_pago: !esMixto
            ? esMetodoDigital(metodoSimple)
              ? 'QR_TRANSFERENCIA'
              : metodoSimple
            : 'MIXTO',
          cliente: cliente?.razon_social || parada?.NombreCliente || 'Cliente',
          observacion: observaciones.trim() || null,
        });
      } catch (_docErr) {}

      const tieneDigital = !esMixto
        ? esMetodoDigital(metodoSimple)
        : (parseFloat(montoQrTransf) || 0) > 0;

      const mensajeAviso = tieneDigital
        ? 'Cobro registrado. El tramo QR / Transferencia quedó pendiente de aprobación contable.'
        : montoCreditoActivo > 0
        ? 'Cobro y plan de pagos a crédito registrados correctamente.'
        : 'Cobro en efectivo confirmado correctamente.';

      Alert.alert('Cobro Procesado', mensajeAviso, [
        { text: 'Aceptar', onPress: () => navigation.goBack() },
      ]);
    } else {
      Alert.alert(
        'Error',
        resultado.error || resultado.message || 'No se pudo guardar el cobro. Intenta nuevamente.'
      );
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
        {bloqueadoMora && (
          <View
            style={[
              styles.alertaMoraBox,
              { backgroundColor: colors.dangerLight, borderColor: colors.dangerBorder },
            ]}
          >
            <AlertTriangle size={18} color={colors.danger} />
            <Text style={[styles.alertaMoraText, { color: colors.danger }]}>
              Cliente con mora mayor a 30 días. Puedes cobrar su deuda pendiente, pero no se permite otorgar nuevo crédito.
            </Text>
          </View>
        )}

        {/* Cobro y Modalidad */}
        <Card title="Cobro y Modalidad" icon={DollarSign} style={styles.cardSection}>
          {esSoloCobro ? (
            <TouchableOpacity
              style={[
                styles.montoChip,
                {
                  backgroundColor: colors.isDark ? '#451A03' : '#FEF3C7',
                  borderColor: '#F59E0B',
                  marginBottom: 10,
                },
              ]}
              onPress={() => handleSeleccionarMontoSugerido(saldoPendiente)}
              accessibilityRole="button"
              accessibilityLabel={`Aplicar saldo pendiente Bs. ${saldoPendiente.toFixed(2)}`}
            >
              <Text style={[styles.chipLabel, { color: colors.isDark ? '#FCD34D' : '#92400E', fontWeight: '700' }]}>
                Visita de Solo Cobro · Deuda CxC pendiente
              </Text>
              <Text style={[styles.chipVal, { color: colors.isDark ? '#FBBF24' : '#B45309', fontSize: 18 }]}>
                Bs. {saldoPendiente.toFixed(2)}
              </Text>
            </TouchableOpacity>
          ) : (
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
                  Pedido actual
                </Text>
                <Text style={[styles.chipVal, { color: colors.text }]}>
                  Bs. {totalPedido.toFixed(2)}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.montoChip,
                  {
                    backgroundColor: colors.isDark ? '#451A03' : '#FEF3C7',
                    borderColor: '#F59E0B',
                  },
                ]}
                onPress={() => handleSeleccionarMontoSugerido(saldoPendiente)}
                accessibilityRole="button"
                accessibilityLabel={`Aplicar saldo CxC Bs. ${saldoPendiente.toFixed(2)}`}
              >
                <Text style={[styles.chipLabel, { color: colors.isDark ? '#FCD34D' : '#92400E' }]}>
                  Saldo CxC pendiente
                </Text>
                <Text style={[styles.chipVal, { color: colors.isDark ? '#FBBF24' : '#B45309' }]}>
                  Bs. {saldoPendiente.toFixed(2)}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Opción de pedido adicional fuera de lo programado con control de stock sobrante */}
          {esSoloCobro && (
            <View
              style={{
                marginBottom: 10,
                padding: 10,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: analisisStockSobrante.haySobrante ? '#0284C7' : '#F59E0B',
                backgroundColor: analisisStockSobrante.haySobrante
                  ? colors.isDark
                    ? '#082F49'
                    : '#F0F9FF'
                  : colors.isDark
                  ? '#451A03'
                  : '#FFFBEB',
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {analisisStockSobrante.haySobrante ? (
                  <Package size={15} color="#0284C7" />
                ) : (
                  <AlertTriangle size={15} color="#D97706" />
                )}
                <Text
                  style={{
                    flex: 1,
                    fontSize: 11.5,
                    fontWeight: '700',
                    color: analisisStockSobrante.haySobrante
                      ? colors.isDark
                        ? '#7DD3FC'
                        : '#0369A1'
                      : colors.isDark
                      ? '#FCD34D'
                      : '#92400E',
                  }}
                >
                  {analisisStockSobrante.haySobrante
                    ? `Stock sobrante disponible: ${analisisStockSobrante.sobrante} u. (tras cubrir ${analisisStockSobrante.totalComprometido} u. de otras paradas)`
                    : `Sin stock sobrante (${analisisStockSobrante.totalCamion} u. en camión vs ${analisisStockSobrante.totalComprometido} u. comprometidas en ruta)`}
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleAgregarPedidoAdicional}
                activeOpacity={0.8}
                style={{
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                  borderRadius: 6,
                  backgroundColor: analisisStockSobrante.haySobrante ? '#0284C7' : '#D97706',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Package size={14} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  {analisisStockSobrante.haySobrante
                    ? 'Agregar pedido adicional'
                    : 'Agregar pedido adicional (advertencia)'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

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
                Cobro Simple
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
                Cobro Mixto
              </Text>
            </TouchableOpacity>
          </View>
        </Card>

        {/* Datos del Pago + Observaciones */}
        <Card
          title={!esMixto ? 'Datos del Pago' : 'Desglose de Pago Mixto'}
          icon={Receipt}
          style={styles.cardSection}
        >
          {!esMixto ? (
            <>
              <PaymentSelector
                selectedMethod={metodoSimple}
                onSelectMethod={handleSeleccionarMetodoSimple}
                ocultarCredito={bloqueadoMora}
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

              {esMetodoDigital(metodoSimple) && (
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
                      Pendiente de aprobación contable al registrar por QR / Transferencia. Comprobante obligatorio.
                    </Text>
                  </View>

                  <Input
                    label="Referencia Bancaria / QR (Opcional)"
                    placeholder="Ej: BNB-QR-992812"
                    value={referenciaSimple}
                    onChangeText={setReferenciaSimple}
                  />

                  <PhotoCapture
                    photoUri={fotoSimpleUri}
                    onPhotoTaken={(uri) => setFotoSimpleUri(uri)}
                    onPhotoRemoved={() => setFotoSimpleUri(null)}
                    label="Foto Comprobante QR / Transferencia *"
                    required={true}
                  />
                </View>
              )}
            </>
          ) : (
            <>
              <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
                <Text style={[styles.tramoTitulo, { color: colors.text }]}>Efectivo</Text>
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
                  QR / Transferencia
                </Text>
                <Input
                  label="Monto QR / Transferencia (Bs.)"
                  placeholder="0.00"
                  value={montoQrTransf}
                  onChangeText={setMontoQrTransf}
                  keyboardType="numeric"
                  isNumeric
                />
                {parseFloat(montoQrTransf) > 0 && (
                  <View style={{ marginTop: 8 }}>
                    <Input
                      label="Referencia Bancaria / QR (Opcional)"
                      placeholder="Ej: QR-48291"
                      value={referenciaQrTransf}
                      onChangeText={setReferenciaQrTransf}
                    />
                    <PhotoCapture
                      photoUri={fotoQrTransfUri}
                      onPhotoTaken={(uri) => setFotoQrTransfUri(uri)}
                      onPhotoRemoved={() => setFotoQrTransfUri(null)}
                      label="Foto Comprobante QR / Transferencia *"
                      required={true}
                    />
                  </View>
                )}
              </View>

              {!bloqueadoMora && (
                <View style={[styles.tramoBox, { borderBottomColor: colors.border }]}>
                  <Text style={[styles.tramoTitulo, { color: colors.text }]}>Crédito</Text>
                  <Input
                    label="Monto a Crédito (Bs.)"
                    placeholder="0.00"
                    value={montoCredito}
                    onChangeText={setMontoCredito}
                    keyboardType="numeric"
                    isNumeric
                  />
                </View>
              )}

              <View style={[styles.totalMixtoBox, { borderTopColor: colors.borderStrong }]}>
                <Text style={[styles.totalMixtoLabel, { color: colors.text }]}>
                  Total Cobro Mixto:
                </Text>
                <Text style={[styles.totalMixtoMonto, { color: colors.primaryText }]}>
                  Bs. {calcularTotalMixto().toFixed(2)}
                </Text>
              </View>
            </>
          )}

          {/* Plan de Pagos cuando hay tramo a Crédito */}
          {montoCreditoActivo > 0 && !bloqueadoMora && (
            <View
              style={[
                styles.planPagosCard,
                { backgroundColor: colors.infoLight, borderColor: colors.infoBorder },
              ]}
            >
              <View style={styles.planPagosDecisionRow}>
                <TouchableOpacity
                  style={[
                    styles.decisionBtn,
                    {
                      borderColor: creditoAceptado ? colors.success : colors.borderStrong,
                      backgroundColor: creditoAceptado ? colors.successLight : colors.surface,
                    },
                  ]}
                  onPress={() => setCreditoAceptado(true)}
                >
                  <CheckCircle2 size={14} color={creditoAceptado ? colors.success : colors.textMuted} />
                  <Text
                    style={[
                      styles.decisionBtnText,
                      { color: creditoAceptado ? colors.success : colors.textSecondary },
                    ]}
                  >
                    Aceptar crédito
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.decisionBtn,
                    {
                      borderColor: !creditoAceptado ? colors.danger : colors.borderStrong,
                      backgroundColor: !creditoAceptado ? colors.dangerLight : colors.surface,
                    },
                  ]}
                  onPress={() => setCreditoAceptado(false)}
                >
                  <XCircle size={14} color={!creditoAceptado ? colors.danger : colors.textMuted} />
                  <Text
                    style={[
                      styles.decisionBtnText,
                      { color: !creditoAceptado ? colors.danger : colors.textSecondary },
                    ]}
                  >
                    Rechazar
                  </Text>
                </TouchableOpacity>
              </View>

              {creditoAceptado && (
                <>
                  <View style={styles.planInputsRow}>
                    <View style={{ flex: 1 }}>
                      <Input
                        label="Plazo (Días)"
                        placeholder="15"
                        value={diasCredito}
                        onChangeText={setDiasCredito}
                        keyboardType="numeric"
                        isNumeric
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Input
                        label="N° Cuotas"
                        placeholder="1"
                        value={cuotasCredito}
                        onChangeText={setCuotasCredito}
                        keyboardType="numeric"
                        isNumeric
                      />
                    </View>
                  </View>

                  {planPagosPreview.length > 0 && (
                    <View style={[styles.previewBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                      <View style={styles.previewHeader}>
                        <Calendar size={14} color={colors.primaryText} />
                        <Text style={[styles.previewTitle, { color: colors.text }]}>
                          Plan de Pagos ({planPagosPreview.length} cuota{planPagosPreview.length === 1 ? '' : 's'})
                        </Text>
                      </View>
                      {planPagosPreview.map((c) => (
                        <View
                          key={c.numero_cuota}
                          style={[styles.previewRow, { borderTopColor: colors.border }]}
                        >
                          <Text style={[styles.previewCuota, { color: colors.textSecondary }]}>
                            Cuota #{c.numero_cuota} · {c.fecha_programada}
                          </Text>
                          <Text style={[styles.previewMonto, { color: colors.primaryText }]}>
                            Bs. {c.monto.toFixed(2)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              )}
            </View>
          )}

          <View style={[styles.observacionesSection, { borderTopColor: colors.border }]}>
            <Input
              label="Observaciones (Opcional)"
              placeholder="Ej: Pago parcial, saldo el viernes"
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              numberOfLines={2}
            />
          </View>
        </Card>

        <View style={styles.submitContainer}>
          <Button
            title="Confirmar y Guardar Cobro"
            icon={DollarSign}
            variant="primary"
            size="large"
            loading={loading}
            disabled={loading || fotoRequeridaFalta || (montoCreditoActivo > 0 && (!creditoAceptado || bloqueadoMora))}
            onPress={handleConfirmarCobro}
          />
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
  alertaMoraBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderRadius: 4,
    marginBottom: 12,
  },
  alertaMoraText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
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
    marginTop: 10,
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
  observacionesSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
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
  planPagosCard: {
    marginTop: 12,
    padding: 10,
    borderWidth: 1,
    borderRadius: 4,
    gap: 8,
  },
  planPagosDecisionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  decisionBtn: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1.5,
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  decisionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  planInputsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 8,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  previewTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderTopWidth: 1,
  },
  previewCuota: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  previewMonto: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  submitContainer: {
    marginTop: 4,
    marginBottom: 32,
  },
});

export default RegistrarCobroScreen;
