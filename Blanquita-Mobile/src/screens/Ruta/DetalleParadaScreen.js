import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Alert,
  TextInput,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta } from '../../context/RutaContext';
import { ClientesApi } from '../../api/clientesApi';
import { SyncQueue } from '../../database/syncQueue';
import { ScreenShell } from '../../components/common/ScreenShell';
import { ModalShell } from '../../components/common/ModalShell';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { ErrorState } from '../../components/common/ErrorState';
import {
  MapPin,
  Phone,
  PackageCheck,
  CreditCard,
  Navigation,
  FileCheck,
  Package,
  XCircle,
  AlertTriangle,
  Clock,
  Store,
  UserX,
  Ban,
  CheckCircle2,
} from 'lucide-react-native';

const MOTIVOS_INCIDENCIA = [
  {
    clave: 'CLIENTE_AUSENTE',
    etiqueta: 'Cliente ausente',
    detalle: 'Cliente no se encuentra en el local y no responde.',
    icono: UserX,
  },
  {
    clave: 'LOCAL_CERRADO',
    etiqueta: 'Local cerrado',
    detalle: 'Local cerrado fuera de horario comercial.',
    icono: Store,
  },
  {
    clave: 'ATRASADO_PASAR_MAS_TARDE',
    etiqueta: 'Atrasado',
    detalle: 'Cliente solicita pasar más tarde.',
    icono: Clock,
  },
  {
    clave: 'RECHAZO_SIN_EFECTIVO',
    etiqueta: 'Rechazado',
    detalle: 'Cliente desistió o no cuenta con liquidez.',
    icono: Ban,
  },
];

export const DetalleParadaScreen = ({ route, navigation }) => {
  const colors = useThemeColors();
  const { paradaId, parada: initialParada } = route.params || {};
  const { hojaRuta, registrarNoEntrega } = useRuta();
  const [modalNoEntregaVisible, setModalNoEntregaVisible] = useState(false);
  const [motivoSeleccionado, setMotivoSeleccionado] = useState(null);
  const [observacionesNoEntrega, setObservacionesNoEntrega] = useState('');
  const [guardandoNoEntrega, setGuardandoNoEntrega] = useState(false);
  const [ventasRealizadasParada, setVentasRealizadasParada] = useState([]);

  const totalParadas = hojaRuta?.paradas?.length || 0;

  const parada =
    hojaRuta?.paradas?.find(
      (p) =>
        String(p.id ?? p.IdPuntoVenta ?? '') ===
        String(paradaId ?? initialParada?.id ?? initialParada?.IdPuntoVenta ?? '')
    ) || initialParada;

  const estadoParadaRaw = String(
    parada?.Estado || parada?.estado || parada?.EstadoEntrega || parada?.estado_entrega || 'PENDIENTE'
  ).toUpperCase();
  const yaEntregado =
    estadoParadaRaw === 'ENTREGADO' ||
    estadoParadaRaw === 'ENTREGADA' ||
    parada?.IdEstadoPedido === 3;
  const esNoEntregado =
    estadoParadaRaw === 'NO_ENTREGADO' ||
    estadoParadaRaw === 'CANCELADO' ||
    parada?.IdEstadoPedido === 4;
  const estadoParada = yaEntregado
    ? 'ENTREGADO'
    : esNoEntregado
    ? 'NO_ENTREGADO'
    : 'PENDIENTE';

  const pedido = parada?.pedido || {};

  useEffect(() => {
    if (!parada || !yaEntregado) return;
    let activo = true;
    const idClienteP = Number(parada?.cliente?.id ?? parada?.IdCliente ?? 0);
    const idPvP = Number(parada?.IdPuntoVenta ?? parada?.id ?? 0);
    const idPedP = Number(pedido?.id ?? pedido?.IdPedido ?? 0);
    const nombreClienteP = String(parada?.cliente?.nombre || parada?.RazonSocial || '')
      .toLowerCase()
      .trim();

    (async () => {
      const ops = [];
      try {
        const cola = await SyncQueue.obtenerCola();
        (cola || []).forEach((it, idx) => {
          if (
            it.tipo === 'PING_GPS' ||
            it.tipo === 'CIERRE_RUTA' ||
            it.tipo === 'ALTA_CLIENTE'
          ) {
            return;
          }
          const p = it.payload || {};
          const matchCliente =
            idClienteP > 0 && Number(p.id_cliente || p.IdCliente) === idClienteP;
          const matchPv = idPvP > 0 && Number(p.id_punto_venta || p.IdPuntoVenta) === idPvP;
          const matchPed = idPedP > 0 && Number(p.id_pedido || p.IdPedido) === idPedP;
          if (matchCliente || matchPv || matchPed) {
            ops.push({
              id: `local-${it.id || idx}`,
              tipo: it.tipo === 'COBRO' ? 'COBRO' : 'ENTREGA',
              monto: Number(
                p.cobro?.monto_total ??
                  p.entrega_con_cobro?.cobro?.monto_total ??
                  p.monto_total ??
                  0
              ),
              metodo:
                p.cobro?.pagos?.[0]?.metodo ||
                p.entrega_con_cobro?.cobro?.pagos?.[0]?.metodo ||
                'EFECTIVO',
              items: p.items_entregados || p.entrega_con_cobro?.items_entregados || [],
              estado: 'Pendiente envío',
            });
          }
        });
      } catch {}

      try {
        const res = await ClientesApi.obtenerResumenSincronizacion();
        const hist = res?.data?.historial_operaciones_hoy || res?.data?.historial || [];
        (hist || []).forEach((op, idx) => {
          const matchPed = idPedP > 0 && Number(op.id_pedido || op.IdPedido) === idPedP;
          const matchCli = idClienteP > 0 && Number(op.id_cliente || op.IdCliente) === idClienteP;
          const matchNom =
            nombreClienteP && String(op.cliente || '').toLowerCase().includes(nombreClienteP);
          if (matchPed || matchCli || matchNom) {
            ops.push({
              id: `srv-${op.id || op.id_operacion || idx}`,
              tipo: op.tipo_operacion || op.tipo || 'VENTA',
              monto: Number(op.monto || op.monto_total || 0),
              metodo: op.metodo_pago || 'Efectivo',
              items: op.items || op.detalles || [],
              estado: op.estado_revision_web || 'REGISTRADO',
            });
          }
        });
      } catch {}

      if (activo && ops.length > 0) {
        setVentasRealizadasParada(ops);
      }
    })();

    return () => {
      activo = false;
    };
  }, [yaEntregado]);

  if (!parada) {
    return (
      <ScreenShell title="Detalle de Entrega" headerProps={{ showBackButton: true }}>
        <View style={styles.errorWrap}>
          <ErrorState
            titulo="Parada no encontrada"
            mensaje="No se encontró la parada seleccionada."
            textoBoton="VOLVER"
            onReintentar={() => navigation.goBack()}
          />
        </View>
      </ScreenShell>
    );
  }

  const numeroOrden = parada.secuencia ?? parada.orden ?? parada.OrdenVisita ?? 1;
  const items = pedido.items || parada.PedidosPendientes || [];

  const handleLlamar = () => {
    const tel = parada.cliente?.telefono || parada.Telefono;
    if (tel) {
      Linking.openURL(`tel:${tel}`);
    } else {
      Alert.alert('Sin Teléfono', 'Este cliente no tiene teléfono registrado.');
    }
  };

  const handleAbrirNavegadorGPS = () => {
    const lat = parada.cliente?.latitud || parada.Latitud;
    const lng = parada.cliente?.longitud || parada.Longitud;
    if (lat && lng) {
      const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
      Linking.openURL(url);
    } else {
      Alert.alert('Sin Coordenadas', 'No hay coordenadas GPS para esta parada.');
    }
  };

  const totalMonto =
    Number(pedido.monto_total || parada.MontoPedido || 0) ||
    items.reduce(
      (sum, it) =>
        sum +
        Number(it.cantidad || it.Cantidad || 0) *
          Number(it.precio_unitario || it.PrecioUnitario || 0),
      0
    );

  const totalPaquetes = items.reduce(
    (sum, it) => sum + Number(it.cantidad || it.Cantidad || 0),
    0
  );

  const handleAbrirModalIncidencia = () => {
    setMotivoSeleccionado(null);
    setObservacionesNoEntrega('');
    setModalNoEntregaVisible(true);
  };

  const handleConfirmarIncidenciaNoEntrega = async () => {
    if (!motivoSeleccionado) {
      Alert.alert(
        'Seleccione un Motivo',
        'Por favor seleccione uno de los motivos del catálogo de incidencias.'
      );
      return;
    }

    setGuardandoNoEntrega(true);
    try {
      const res = await registrarNoEntrega(
        parada.id || parada.IdPuntoVenta,
        motivoSeleccionado,
        observacionesNoEntrega.trim()
      );
      setModalNoEntregaVisible(false);
      if (res?.exito || res?.success) {
        const itemMotivo = MOTIVOS_INCIDENCIA.find((m) => m.clave === motivoSeleccionado);
        Alert.alert(
          'Incidencia Registrada',
          `Motivo: ${itemMotivo?.etiqueta || motivoSeleccionado}. La parada fue registrada como no entregada y sincronizada.`,
          [{ text: 'Aceptar', onPress: () => navigation.goBack() }]
        );
      }
    } catch (e) {
      Alert.alert('Error', e.message || 'No se pudo registrar la no entrega');
    } finally {
      setGuardandoNoEntrega(false);
    }
  };

  const primaryBtnBg = colors.isDark ? colors.primary : colors.primaryDark;

  return (
    <ScreenShell
      title={`Parada #${numeroOrden}${totalParadas > 0 ? ` de ${totalParadas}` : ''}`}
      subtitle={
        parada.cliente?.nombre_comercial ||
        parada.NombrePuntoVenta ||
        parada.cliente?.razon_social ||
        parada.NombreCliente
      }
      headerProps={{ showBackButton: true }}
    >
      <ScrollView contentContainerStyle={styles.content}>
        {/* Tarjeta del Cliente */}
        <Card style={styles.sectionCard}>
          <View style={styles.cardTopRow}>
            <View
              style={[
                styles.badgeOrdenVisual,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Text style={[styles.badgeOrdenVisualText, { color: colors.primaryText }]}>
                #{numeroOrden}
              </Text>
            </View>

            <View style={styles.badgesEstadoRow}>
              {Boolean(parada.EsNuevoEnCampo) && (
                <Badge text="NUEVO EN RUTA" variant="warning" />
              )}
              <Badge text={estadoParada} variant={estadoParada} />
            </View>
          </View>

          <Text style={[styles.clienteNombre, { color: colors.text }]}>
            {parada.cliente?.nombre_comercial ||
              parada.NombrePuntoVenta ||
              parada.cliente?.razon_social ||
              parada.NombreCliente}
          </Text>

          <View style={styles.direccionFila}>
            <MapPin size={16} color={colors.primaryText} style={{ marginRight: 6 }} />
            <Text style={[styles.direccionTexto, { color: colors.textSecondary }]}>
              {parada.cliente?.direccion || parada.Direccion || 'Sucre, Bolivia'}
            </Text>
          </View>

          <View style={styles.accionesFila}>
            <TouchableOpacity
              style={[styles.btnAccion, { backgroundColor: primaryBtnBg }]}
              onPress={handleAbrirNavegadorGPS}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Abrir navegación GPS"
            >
              <Navigation size={16} color="#FFFFFF" />
              <Text style={styles.btnAccionTexto}>GPS</Text>
            </TouchableOpacity>

            {(parada.cliente?.telefono || parada.Telefono) && (
              <TouchableOpacity
                style={[
                  styles.btnAccion,
                  { backgroundColor: colors.isDark ? '#0E6E92' : '#0F172A' },
                ]}
                onPress={handleLlamar}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Llamar al cliente"
              >
                <Phone size={16} color="#FFFFFF" />
                <Text style={styles.btnAccionTexto}>LLAMAR</Text>
              </TouchableOpacity>
            )}
          </View>
        </Card>

        {/* Detalle de Productos */}
        <Card
          title={`Productos (${totalPaquetes} paquetes)`}
          icon={Package}
          style={styles.sectionCard}
        >
          {items.map((item, index) => {
            const cant = item.cantidad || item.Cantidad || 1;
            const precio = Number(item.precio_unitario || item.PrecioUnitario || 0);
            const nom =
              item.producto_nombre ||
              item.Nombre ||
              item.producto?.nombre ||
              'Producto de Papel';

            return (
              <View
                key={index}
                style={[styles.productoItem, { borderBottomColor: colors.border }]}
              >
                <View
                  style={[
                    styles.itemBullet,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.itemBulletText, { color: colors.textSecondary }]}>
                    {index + 1}
                  </Text>
                </View>
                <View style={styles.itemDetalle}>
                  <Text style={[styles.itemNombre, { color: colors.text }]}>{nom}</Text>
                  <Text style={[styles.itemCant, { color: colors.textMuted }]}>
                    {cant} paq. x Bs. {precio.toFixed(2)}
                  </Text>
                </View>
                <Text style={[styles.itemTotal, { color: colors.text }]}>
                  Bs. {(cant * precio).toFixed(2)}
                </Text>
              </View>
            );
          })}

          <View style={[styles.totalCaja, { borderTopColor: colors.border }]}>
            <Text style={[styles.totalEtiqueta, { color: colors.textSecondary }]}>TOTAL:</Text>
            <Text style={[styles.totalImporte, { color: colors.primaryText }]}>
              Bs. {totalMonto.toFixed(2)}
            </Text>
          </View>
        </Card>

        {/* Botones de Operación */}
        <View style={styles.footerBotones}>
          {!yaEntregado ? (
            <Button
              title="REGISTRAR ENTREGA"
              icon={PackageCheck}
              variant="primary"
              size="large"
              onPress={() =>
                navigation.navigate('RegistrarEntrega', {
                  parada: {
                    ...parada,
                    orden: numeroOrden,
                    secuencia: numeroOrden,
                    OrdenVisita: numeroOrden,
                  },
                  pedido,
                  esNuevoClienteEnRuta: Boolean(parada?.EsNuevoEnCampo),
                })
              }
              style={{ marginBottom: 10 }}
            />
          ) : (
            <View style={{ gap: 10, marginBottom: 10 }}>
              <View
                style={[
                  styles.bannerEntregado,
                  {
                    backgroundColor: colors.successLight,
                    borderColor: colors.successBorder,
                  },
                ]}
              >
                <FileCheck size={20} color={colors.success} />
                <Text style={[styles.bannerEntregadoTexto, { color: colors.success }]}>
                  Entrega registrada y confirmada.
                </Text>
              </View>

              <Card style={styles.resumenCard}>
                <Text style={[styles.resumenTitulo, { color: colors.text }]}>
                  Qué se realizó en esta parada
                </Text>
                {(parada.NumeroPedido || pedido.numero_pedido) && (
                  <Text style={[styles.resumenLine, { color: colors.textSecondary }]}>
                    Pedido:{' '}
                    <Text style={{ fontWeight: '700', color: colors.text }}>
                      {parada.NumeroPedido || pedido.numero_pedido}
                    </Text>
                  </Text>
                )}
                {(parada.FechaEntrega || pedido.fecha_entrega) && (
                  <Text style={[styles.resumenLine, { color: colors.textSecondary }]}>
                    Fecha/Hora:{' '}
                    <Text style={{ fontWeight: '700', color: colors.text }}>
                      {new Date(parada.FechaEntrega || pedido.fecha_entrega).toLocaleString(
                        'es-BO',
                        { timeZone: 'America/La_Paz' }
                      )}
                    </Text>
                  </Text>
                )}
                <View style={styles.resumenSplit}>
                  <Text style={[styles.resumenLine, { color: colors.textSecondary }]}>
                    Total pedido:
                  </Text>
                  <Text style={[styles.resumenVal, { color: colors.text }]}>
                    Bs. {totalMonto.toFixed(2)}
                  </Text>
                </View>
                <View style={styles.resumenSplit}>
                  <Text style={[styles.resumenLine, { color: colors.textSecondary }]}>
                    Monto cobrado:
                  </Text>
                  <Text style={[styles.resumenVal, { color: colors.success }]}>
                    Bs. {Number(parada.MontoCobrado || parada.monto_cobrado || 0).toFixed(2)}
                  </Text>
                </View>
                {totalMonto - Number(parada.MontoCobrado || parada.monto_cobrado || 0) > 0.01 && (
                  <View style={styles.resumenSplit}>
                    <Text style={[styles.resumenLine, { color: colors.warning }]}>
                      Saldo / Crédito:
                    </Text>
                    <Text style={[styles.resumenVal, { color: colors.warning }]}>
                      Bs.{' '}
                      {Math.max(
                        0,
                        totalMonto - Number(parada.MontoCobrado || parada.monto_cobrado || 0)
                      ).toFixed(2)}
                    </Text>
                  </View>
                )}
                {parada.tipo_incidencia || parada.estado_visita ? (
                  <Text style={[styles.resumenLine, { color: colors.textMuted, marginTop: 2 }]}>
                    Observación: {parada.tipo_incidencia || parada.estado_visita}
                  </Text>
                ) : null}
              </Card>

              {ventasRealizadasParada.length > 0 && (
                <Card style={styles.resumenCard}>
                  <Text style={[styles.resumenTitulo, { color: colors.text }]}>
                    Operaciones y Cobros Registrados
                  </Text>
                  {ventasRealizadasParada.map((v) => (
                    <View
                      key={v.id}
                      style={[styles.opRow, { borderTopColor: colors.border }]}
                    >
                      <View style={styles.resumenSplit}>
                        <Text style={[styles.opTipo, { color: colors.primaryText }]}>
                          {v.tipo} · {v.metodo}
                        </Text>
                        <Text style={[styles.opMonto, { color: colors.success }]}>
                          Bs. {Number(v.monto || 0).toFixed(2)}
                        </Text>
                      </View>
                      {Array.isArray(v.items) &&
                        v.items.length > 0 &&
                        v.items.map((it, iIdx) => (
                          <Text
                            key={iIdx}
                            style={[styles.opItemSub, { color: colors.textSecondary }]}
                          >
                            • {it.producto_nombre || it.nombre_producto || `Item #${it.presentacion_id}`}
                            : {it.cantidad || it.cantidadAEntregar || 0} u.
                          </Text>
                        ))}
                    </View>
                  ))}
                </Card>
              )}
            </View>
          )}

          {!yaEntregado && !esNoEntregado && (
            <Button
              title="REPORTAR INCIDENCIA"
              icon={AlertTriangle}
              variant="outline"
              size="large"
              onPress={handleAbrirModalIncidencia}
              style={{ marginBottom: 10, borderColor: colors.danger }}
              textStyle={{ color: colors.danger, fontWeight: '800' }}
            />
          )}

          <Button
            title={yaEntregado ? 'REGISTRAR OTRO COBRO' : 'REGISTRAR SOLO COBRO'}
            icon={CreditCard}
            variant="outline"
            size="large"
            onPress={() =>
              navigation.navigate('RegistrarCobro', {
                parada: {
                  ...parada,
                  orden: numeroOrden,
                  secuencia: numeroOrden,
                  OrdenVisita: numeroOrden,
                },
                cliente: parada.cliente,
                pedido,
              })
            }
            style={{ marginBottom: 10 }}
          />
        </View>
      </ScrollView>

      {/* Modal de Incidencia con ModalShell + KeyboardAvoidingView */}
      <ModalShell
        visible={modalNoEntregaVisible}
        onClose={() => !guardandoNoEntrega && setModalNoEntregaVisible(false)}
        title="Reportar Incidencia / No Entrega"
        icon={AlertTriangle}
        iconColor={colors.danger}
        dismissible={!guardandoNoEntrega}
        keyboardAvoiding
        footer={
          <View style={styles.modalAccionesCol}>
            <Button
              title={guardandoNoEntrega ? 'Guardando...' : 'Confirmar Incidencia / No Entrega'}
              icon={XCircle}
              variant="danger"
              size="large"
              disabled={guardandoNoEntrega || !motivoSeleccionado}
              loading={guardandoNoEntrega}
              onPress={handleConfirmarIncidenciaNoEntrega}
            />
            <Button
              title="Cancelar y Volver"
              variant="outline"
              size="md"
              disabled={guardandoNoEntrega}
              onPress={() => setModalNoEntregaVisible(false)}
            />
          </View>
        }
      >
        <ScrollView
          style={styles.modalScroll}
          contentContainerStyle={styles.modalScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[styles.modalSubtitulo, { color: colors.textSecondary }]}>
            Seleccione el motivo de la visita no concretada del catálogo oficial:
          </Text>

          <View style={styles.modalListaMotivos}>
            {MOTIVOS_INCIDENCIA.map((m) => {
              const IconoMotivo = m.icono;
              const seleccionado = motivoSeleccionado === m.clave;
              return (
                <TouchableOpacity
                  key={m.clave}
                  style={[
                    styles.modalOpcionMotivo,
                    {
                      backgroundColor: seleccionado ? colors.primaryLight : colors.surfaceSubtle,
                      borderColor: seleccionado ? colors.primaryDark : colors.border,
                    },
                  ]}
                  onPress={() => setMotivoSeleccionado(m.clave)}
                  disabled={guardandoNoEntrega}
                  activeOpacity={0.75}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: seleccionado }}
                >
                  <View style={styles.modalOpcionIconCol}>
                    <IconoMotivo
                      size={20}
                      color={seleccionado ? colors.primaryText : colors.textMuted}
                    />
                  </View>
                  <View style={styles.modalOpcionTextoCol}>
                    <Text
                      style={[
                        styles.modalOpcionTitulo,
                        { color: seleccionado ? colors.primaryText : colors.text },
                      ]}
                    >
                      {m.etiqueta}
                    </Text>
                    <Text style={[styles.modalOpcionSub, { color: colors.textSecondary }]}>
                      {m.detalle}
                    </Text>
                  </View>
                  {seleccionado && (
                    <View style={styles.modalOpcionCheckCol}>
                      <CheckCircle2 size={18} color={colors.primaryText} />
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.modalCampoObservaciones}>
            <Text style={[styles.modalLabelObservaciones, { color: colors.textSecondary }]}>
              Observaciones adicionales (opcional):
            </Text>
            <TextInput
              style={[
                styles.modalInputObservaciones,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.borderStrong,
                  color: colors.text,
                },
              ]}
              placeholder="Detalle alguna instrucción o situación de la visita..."
              placeholderTextColor={colors.textMuted}
              value={observacionesNoEntrega}
              onChangeText={setObservacionesNoEntrega}
              multiline
              numberOfLines={3}
              editable={!guardandoNoEntrega}
            />
          </View>
        </ScrollView>
      </ModalShell>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  errorWrap: {
    flex: 1,
    padding: 16,
    justifyContent: 'center',
  },
  content: {
    padding: 14,
    paddingBottom: 32,
  },
  sectionCard: {
    marginBottom: 12,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  badgeOrdenVisual: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
  },
  badgeOrdenVisualText: {
    fontSize: 13,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  badgesEstadoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  clienteNombre: {
    fontSize: 18,
    fontWeight: '900',
    marginBottom: 4,
  },
  direccionFila: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  direccionTexto: {
    fontSize: 13,
    flex: 1,
  },
  accionesFila: {
    flexDirection: 'row',
    gap: 10,
  },
  btnAccion: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    borderRadius: 4,
    gap: 6,
  },
  btnAccionTexto: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  productoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  itemBullet: {
    width: 26,
    height: 26,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  itemBulletText: {
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  itemDetalle: {
    flex: 1,
    paddingRight: 8,
  },
  itemNombre: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemCant: {
    fontSize: 11.5,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  itemTotal: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  totalCaja: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  totalEtiqueta: {
    fontSize: 13,
    fontWeight: '800',
  },
  totalImporte: {
    fontSize: 17,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  footerBotones: {
    marginTop: 4,
  },
  bannerEntregado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 4,
    borderWidth: 1,
  },
  bannerEntregadoTexto: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  resumenCard: {
    padding: 12,
    gap: 6,
    marginBottom: 0,
  },
  resumenTitulo: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  resumenLine: {
    fontSize: 12,
  },
  resumenSplit: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resumenVal: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  opRow: {
    borderTopWidth: 1,
    paddingTop: 6,
    gap: 4,
  },
  opTipo: {
    fontSize: 12,
    fontWeight: '700',
  },
  opMonto: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  opItemSub: {
    fontSize: 11.5,
  },
  modalScroll: {
    maxHeight: 380,
  },
  modalScrollContent: {
    padding: 14,
  },
  modalSubtitulo: {
    fontSize: 12.5,
    marginBottom: 10,
    lineHeight: 18,
  },
  modalListaMotivos: {
    gap: 8,
  },
  modalOpcionMotivo: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 4,
    borderWidth: 1,
    minHeight: 56,
    gap: 10,
  },
  modalOpcionIconCol: {
    width: 28,
    alignItems: 'center',
  },
  modalOpcionTextoCol: {
    flex: 1,
  },
  modalOpcionTitulo: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  modalOpcionSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  modalOpcionCheckCol: {
    marginLeft: 6,
  },
  modalCampoObservaciones: {
    marginTop: 14,
  },
  modalLabelObservaciones: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  modalInputObservaciones: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
    minHeight: 80,
    textAlignVertical: 'top',
    fontSize: 13,
  },
  modalAccionesCol: {
    gap: 8,
  },
});

export default DetalleParadaScreen;
