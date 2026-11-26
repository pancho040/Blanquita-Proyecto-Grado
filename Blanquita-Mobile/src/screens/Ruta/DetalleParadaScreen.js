import { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Linking,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { Colors } from '../../constants/Colors';
import { useRuta } from '../../context/RutaContext';
import { ClientesApi } from '../../api/clientesApi';
import { SyncQueue } from '../../database/syncQueue';
import { Header } from '../../components/common/Header';
import { Button } from '../../components/common/Button';
import {
  MapPin,
  Phone,
  PackageCheck,
  CreditCard,
  Navigation,
  FileCheck,
  Package,
  XCircle,
  X,
  AlertTriangle,
  Clock,
  Store,
  UserX,
  Ban,
  CheckCircle2,
} from 'lucide-react-native';

// Catálogo de motivos de incidencia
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
  const { paradaId, parada: initialParada } = route.params;
  const { hojaRuta, registrarNoEntrega } = useRuta();
  const [modalNoEntregaVisible, setModalNoEntregaVisible] = useState(false);
  const [motivoSeleccionado, setMotivoSeleccionado] = useState(null);
  const [observacionesNoEntrega, setObservacionesNoEntrega] = useState('');
  const [guardandoNoEntrega, setGuardandoNoEntrega] = useState(false);
  const [ventasRealizadasParada, setVentasRealizadasParada] = useState([]);

  const totalParadas = hojaRuta?.paradas?.length || 0;

  // Búsqueda robusta por id o IdPuntoVenta en la hoja de ruta reordenada
  const parada =
    hojaRuta?.paradas?.find(
      (p) =>
        String(p.id ?? p.IdPuntoVenta ?? '') ===
        String(paradaId ?? initialParada?.id ?? initialParada?.IdPuntoVenta ?? '')
    ) || initialParada;

  if (!parada) {
    return (
      <SafeAreaView style={styles.container}>
        <Header title="Detalle de Entrega" showBackButton />
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>No se encontró la parada.</Text>
          <Button title="Volver" onPress={() => navigation.goBack()} />
        </View>
      </SafeAreaView>
    );
  }

  // Número de orden actualizado post-reordenamiento o inserción de clientes
  const numeroOrden =
    parada.secuencia ??
    parada.orden ??
    parada.OrdenVisita ??
    1;

  const pedido = parada.pedido || {};
  const items =
    pedido.items ||
    parada.PedidosPendientes ||
    [];
  const estadoParadaRaw = String(
    parada.Estado || parada.estado || parada.EstadoEntrega || parada.estado_entrega || 'PENDIENTE'
  ).toUpperCase();
  const yaEntregado =
    estadoParadaRaw === 'ENTREGADO' || estadoParadaRaw === 'ENTREGADA' || parada.IdEstadoPedido === 3;
  const esNoEntregado =
    estadoParadaRaw === 'NO_ENTREGADO' || estadoParadaRaw === 'CANCELADO' || parada.IdEstadoPedido === 4;
  const estadoParada = yaEntregado ? 'ENTREGADO' : (esNoEntregado ? 'NO_ENTREGADO' : 'PENDIENTE');

  useEffect(() => {
    if (!yaEntregado) return;
    let activo = true;
    const idClienteP = Number(parada?.cliente?.id ?? parada?.IdCliente ?? 0);
    const idPvP = Number(parada?.IdPuntoVenta ?? parada?.id ?? 0);
    const idPedP = Number(pedido?.id ?? pedido?.IdPedido ?? 0);
    const nombreClienteP = String(parada?.cliente?.nombre || parada?.RazonSocial || '').toLowerCase().trim();

    (async () => {
      const ops = [];
      try {
        const cola = await SyncQueue.obtenerCola();
        (cola || []).forEach((it) => {
          if (it.tipo === 'PING_GPS' || it.tipo === 'CIERRE_RUTA' || it.tipo === 'ALTA_CLIENTE') return;
          const p = it.payload || {};
          const matchCliente = idClienteP > 0 && Number(p.id_cliente || p.IdCliente) === idClienteP;
          const matchPv = idPvP > 0 && Number(p.id_punto_venta || p.IdPuntoVenta) === idPvP;
          const matchPed = idPedP > 0 && Number(p.id_pedido || p.IdPedido) === idPedP;
          if (matchCliente || matchPv || matchPed) {
            ops.push({
              id: `local-${it.id}`,
              tipo: it.tipo === 'COBRO' ? 'COBRO' : 'ENTREGA',
              monto: Number(p.cobro?.monto_total ?? p.entrega_con_cobro?.cobro?.monto_total ?? p.monto_total ?? 0),
              metodo: p.cobro?.pagos?.[0]?.metodo || p.entrega_con_cobro?.cobro?.pagos?.[0]?.metodo || 'EFECTIVO',
              items: p.items_entregados || p.entrega_con_cobro?.items_entregados || [],
              estado: 'Pendiente envío',
            });
          }
        });
      } catch {}

      try {
        const res = await ClientesApi.obtenerResumenSincronizacion();
        const hist = res?.data?.historial_operaciones_hoy || res?.data?.historial || [];
        (hist || []).forEach((op) => {
          const matchPed = idPedP > 0 && Number(op.id_pedido || op.IdPedido) === idPedP;
          const matchCli = idClienteP > 0 && Number(op.id_cliente || op.IdCliente) === idClienteP;
          const matchNom = nombreClienteP && String(op.cliente || '').toLowerCase().includes(nombreClienteP);
          if (matchPed || matchCli || matchNom) {
            ops.push({
              id: `srv-${op.id || op.id_operacion || Math.random()}`,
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
  const totalFardos = totalPaquetes;

  const handleAbrirModalIncidencia = () => {
    setMotivoSeleccionado(null);
    setObservacionesNoEntrega('');
    setModalNoEntregaVisible(true);
  };

  const handleConfirmarIncidenciaNoEntrega = async () => {
    if (!motivoSeleccionado) {
      Alert.alert('Seleccione un Motivo', 'Por favor seleccione uno de los motivos del catálogo de incidencias.');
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

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title={`Parada #${numeroOrden}${totalParadas > 0 ? ` de ${totalParadas}` : ''}`}
        subtitle={
          parada.cliente?.nombre_comercial ||
          parada.NombrePuntoVenta ||
          parada.cliente?.razon_social ||
          parada.NombreCliente
        }
        showBackButton
      />

      <ScrollView contentContainerStyle={styles.content}>
        {/* Tarjeta del Cliente y Botones Rápidos de Chofer */}
        <View style={styles.clienteCard}>
          <View style={styles.cardTopRow}>
            <View style={styles.badgeOrdenVisual}>
              <Text style={styles.badgeOrdenVisualText}>#{numeroOrden}</Text>
            </View>

            <View style={styles.badgesEstadoRow}>
              {Boolean(parada.EsNuevoEnCampo) && (
                <View style={styles.badgeNuevoCampo}>
                  <Text style={styles.badgeNuevoCampoText}>NUEVO EN RUTA</Text>
                </View>
              )}
              <View
                style={[
                  styles.badgeEstadoBase,
                  yaEntregado && styles.badgeEstadoEntregado,
                  esNoEntregado && styles.badgeEstadoNoEntregado,
                  !yaEntregado && !esNoEntregado && styles.badgeEstadoPendiente,
                ]}
              >
                <Text
                  style={[
                    styles.badgeEstadoTexto,
                    yaEntregado && { color: '#15803D' },
                    esNoEntregado && { color: '#B91C1C' },
                    !yaEntregado && !esNoEntregado && { color: '#0369A1' },
                  ]}
                >
                  {estadoParada}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.clienteNombre}>
            {parada.cliente?.nombre_comercial ||
              parada.NombrePuntoVenta ||
              parada.cliente?.razon_social ||
              parada.NombreCliente}
          </Text>

          <View style={styles.direccionFila}>
            <MapPin size={16} color={Colors.primary} style={{ marginRight: 6 }} />
            <Text style={styles.direccionTexto}>
              {parada.cliente?.direccion || parada.Direccion || 'Sucre, Bolivia'}
            </Text>
          </View>

          {/* Botones de Acción de Ruta */}
          <View style={styles.accionesFila}>
            <TouchableOpacity
              style={styles.btnGps}
              onPress={handleAbrirNavegadorGPS}
              activeOpacity={0.85}
            >
              <Navigation size={16} color="#FFFFFF" />
              <Text style={styles.btnGpsTexto}>GPS</Text>
            </TouchableOpacity>

            {(parada.cliente?.telefono || parada.Telefono) && (
              <TouchableOpacity
                style={styles.btnLlamar}
                onPress={handleLlamar}
                activeOpacity={0.85}
              >
                <Phone size={16} color="#FFFFFF" />
                <Text style={styles.btnLlamarTexto}>LLAMAR</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Detalle de Productos a Entregar */}
        <View style={styles.productosCard}>
          <View style={styles.productosHeader}>
            <Package size={18} color={Colors.primary} style={{ marginRight: 8 }} />
            <Text style={styles.productosTitulo}>
              Productos ({totalPaquetes} paquetes)
            </Text>
          </View>

          {items.map((item, index) => {
            const cant = item.cantidad || item.Cantidad || 1;
            const precio = Number(item.precio_unitario || item.PrecioUnitario || 0);
            const nom =
              item.producto_nombre ||
              item.Nombre ||
              item.producto?.nombre ||
              'Producto de Papel';

            return (
              <View key={index} style={styles.productoItem}>
                <View style={styles.itemBullet}>
                  <Text style={styles.itemBulletText}>{index + 1}</Text>
                </View>
                <View style={styles.itemDetalle}>
                  <Text style={styles.itemNombre}>{nom}</Text>
                  <Text style={styles.itemCant}>
                    {cant} paq. × Bs. {precio.toFixed(2)}
                  </Text>
                </View>
                <Text style={styles.itemTotal}>
                  Bs. {(cant * precio).toFixed(2)}
                </Text>
              </View>
            );
          })}

          <View style={styles.totalCaja}>
            <Text style={styles.totalEtiqueta}>TOTAL:</Text>
            <Text style={styles.totalImporte}>
              Bs. {totalMonto.toFixed(2)}
            </Text>
          </View>
        </View>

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
              style={{ marginBottom: 10, minHeight: 46 }}
            />
          ) : (
            <View style={{ gap: 10, marginBottom: 10 }}>
              <View style={styles.bannerEntregado}>
                <FileCheck size={20} color={Colors.success} />
                <Text style={styles.bannerEntregadoTexto}>
                  Entrega registrada y confirmada.
                </Text>
              </View>

              <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, padding: 12, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', textTransform: 'uppercase' }}>
                  Qué se realizó en esta parada
                </Text>
                {(parada.NumeroPedido || pedido.numero_pedido) && (
                  <Text style={{ fontSize: 12, color: '#334155' }}>
                    Pedido: <Text style={{ fontWeight: '700' }}>{parada.NumeroPedido || pedido.numero_pedido}</Text>
                  </Text>
                )}
                {(parada.FechaEntrega || pedido.fecha_entrega) && (
                  <Text style={{ fontSize: 12, color: '#334155' }}>
                    Fecha/Hora:{' '}
                    <Text style={{ fontWeight: '700' }}>
                      {new Date(parada.FechaEntrega || pedido.fecha_entrega).toLocaleString('es-BO', { timeZone: 'America/La_Paz' })}
                    </Text>
                  </Text>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
                  <Text style={{ fontSize: 12, color: '#334155' }}>Total pedido:</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                    Bs. {totalMonto.toFixed(2)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, color: '#334155' }}>Monto cobrado:</Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#15803D' }}>
                    Bs. {Number(parada.MontoCobrado || parada.monto_cobrado || 0).toFixed(2)}
                  </Text>
                </View>
                {totalMonto - Number(parada.MontoCobrado || parada.monto_cobrado || 0) > 0.01 && (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, color: '#B45309' }}>Saldo / Crédito:</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#B45309' }}>
                      Bs. {Math.max(0, totalMonto - Number(parada.MontoCobrado || parada.monto_cobrado || 0)).toFixed(2)}
                    </Text>
                  </View>
                )}
                {(parada.tipo_incidencia || parada.estado_visita) ? (
                  <Text style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                    Observación: {parada.tipo_incidencia || parada.estado_visita}
                  </Text>
                ) : null}
              </View>

              {ventasRealizadasParada.length > 0 && (
                <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#CBD5E1', borderRadius: 12, padding: 12, gap: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', textTransform: 'uppercase' }}>
                    Operaciones y Cobros Registrados
                  </Text>
                  {ventasRealizadasParada.map((v) => (
                    <View key={v.id} style={{ borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 6, gap: 4 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#0369A1' }}>
                          {v.tipo} · {v.metodo}
                        </Text>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#15803D' }}>
                          Bs. {Number(v.monto || 0).toFixed(2)}
                        </Text>
                      </View>
                      {Array.isArray(v.items) && v.items.length > 0 && v.items.map((it, iIdx) => (
                        <Text key={iIdx} style={{ fontSize: 11, color: '#334155' }}>
                          • {it.producto_nombre || it.nombre_producto || `Item #${it.presentacion_id}`}: {it.cantidad || it.cantidadAEntregar || 0} u.
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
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
              style={{ marginBottom: 10, minHeight: 46, borderColor: '#DC2626' }}
              textStyle={{ color: '#DC2626', fontWeight: '800' }}
            />
          )}

          <Button
            title={yaEntregado ? "REGISTRAR OTRO COBRO" : "REGISTRAR SOLO COBRO"}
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
            style={{ marginBottom: 10, minHeight: 48 }}
          />
        </View>
      </ScrollView>

      {/* Modal de Catálogo Cerrado para Incidencias y No Entrega (DESIGN.md - Touch Targets >= 48px, Radio 4px) */}
      <Modal
        visible={modalNoEntregaVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !guardandoNoEntrega && setModalNoEntregaVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Header sin solapamiento (touch target >= 48px) */}
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <AlertTriangle size={20} color="#DC2626" style={{ marginRight: 8 }} />
                <Text style={styles.modalTitulo} numberOfLines={1}>
                  Reportar Incidencia / No Entrega
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => !guardandoNoEntrega && setModalNoEntregaVisible(false)}
                style={styles.modalBotonCerrarX}
                accessibilityLabel="Cerrar modal"
                accessibilityRole="button"
                activeOpacity={0.7}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={true}
            >
              <Text style={styles.modalSubtitulo}>
                Seleccione el motivo de la visita no concretada del catálogo oficial:
              </Text>

              {/* Lista de Motivos con Touch Target >= 48px y estado seleccionado */}
              <View style={styles.modalListaMotivos}>
                {MOTIVOS_INCIDENCIA.map((m) => {
                  const IconoMotivo = m.icono;
                  const seleccionado = motivoSeleccionado === m.clave;
                  return (
                    <TouchableOpacity
                      key={m.clave}
                      style={[
                        styles.modalOpcionMotivo,
                        seleccionado && styles.modalOpcionMotivoActiva,
                      ]}
                      onPress={() => setMotivoSeleccionado(m.clave)}
                      disabled={guardandoNoEntrega}
                      activeOpacity={0.75}
                    >
                      <View style={styles.modalOpcionIconCol}>
                        <IconoMotivo
                          size={20}
                          color={seleccionado ? Colors.primaryDark : '#64748B'}
                        />
                      </View>
                      <View style={styles.modalOpcionTextoCol}>
                        <Text
                          style={[
                            styles.modalOpcionTitulo,
                            seleccionado && styles.modalOpcionTituloActivo,
                          ]}
                        >
                          {m.etiqueta}
                        </Text>
                        <Text style={styles.modalOpcionSub}>{m.detalle}</Text>
                      </View>
                      {seleccionado && (
                        <View style={styles.modalOpcionCheckCol}>
                          <CheckCircle2 size={18} color={Colors.primaryDark} />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Campo Opcional de Observaciones */}
              <View style={styles.modalCampoObservaciones}>
                <Text style={styles.modalLabelObservaciones}>
                  Observaciones adicionales (opcional):
                </Text>
                <TextInput
                  style={styles.modalInputObservaciones}
                  placeholder="Detalle alguna instrucción o situación de la visita..."
                  placeholderTextColor="#94A3B8"
                  value={observacionesNoEntrega}
                  onChangeText={setObservacionesNoEntrega}
                  multiline
                  numberOfLines={3}
                  editable={!guardandoNoEntrega}
                />
              </View>

              {/* Acciones del Modal */}
              <View style={styles.modalAccionesFila}>
                <Button
                  title={guardandoNoEntrega ? "Guardando..." : "Confirmar Incidencia / No Entrega"}
                  icon={XCircle}
                  variant="primary"
                  size="large"
                  disabled={guardandoNoEntrega || !motivoSeleccionado}
                  loading={guardandoNoEntrega}
                  onPress={handleConfirmarIncidenciaNoEntrega}
                  style={styles.modalBotonConfirmar}
                />

                <TouchableOpacity
                  style={styles.modalBotonCancelar}
                  onPress={() => setModalNoEntregaVisible(false)}
                  disabled={guardandoNoEntrega}
                  activeOpacity={0.7}
                >
                  <Text style={styles.modalBotonCancelarTexto}>Cancelar y Volver</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.backgroundDark,
  },
  content: {
    padding: 14,
    paddingBottom: 30,
  },
  clienteCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  badgeOrdenVisual: {
    backgroundColor: Colors.primaryMuted,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  badgeOrdenVisualText: {
    fontSize: 13,
    fontWeight: '900',
    color: Colors.primary,
  },
  badgesEstadoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeNuevoCampo: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#F59E0B',
  },
  badgeNuevoCampoText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#B45309',
  },
  badgeEstadoBase: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
  },
  badgeEstadoEntregado: {
    backgroundColor: '#DCFCE7',
    borderColor: '#BBF7D0',
  },
  badgeEstadoNoEntregado: {
    backgroundColor: '#FEE2E2',
    borderColor: '#F87171',
  },
  badgeEstadoPendiente: {
    backgroundColor: '#E0F2FE',
    borderColor: '#BAE6FD',
  },
  badgeEstadoTexto: {
    fontSize: 10,
    fontWeight: '800',
  },
  clienteNombre: {
    fontSize: 18,
    fontWeight: '900',
    color: Colors.text,
    marginBottom: 4,
  },
  direccionFila: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  direccionTexto: {
    fontSize: 13,
    color: Colors.textSecondary,
    flex: 1,
  },
  accionesFila: {
    flexDirection: 'row',
    gap: 10,
  },
  btnGps: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 12,
    borderRadius: 10,
    gap: 6,
  },
  btnGpsTexto: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  btnLlamar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryDark,
    paddingVertical: 12,
    borderRadius: 10,
    gap: 6,
  },
  btnLlamarTexto: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '900',
  },
  productosCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  productosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingBottom: 8,
  },
  productosTitulo: {
    fontSize: 14,
    fontWeight: '800',
    color: Colors.text,
  },
  productoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  itemBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  itemBulletText: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.primaryDark,
  },
  itemDetalle: {
    flex: 1,
  },
  itemNombre: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.text,
  },
  itemCant: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  itemTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: Colors.text,
  },
  totalCaja: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1.5,
    borderTopColor: Colors.border,
  },
  totalEtiqueta: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.textSecondary,
  },
  totalImporte: {
    fontSize: 20,
    fontWeight: '900',
    color: Colors.success,
  },
  footerBotones: {
    marginTop: 4,
  },
  bannerEntregado: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.successLight,
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.success,
    marginBottom: 10,
    gap: 10,
  },
  bannerEntregadoTexto: {
    flex: 1,
    fontSize: 13,
    color: Colors.success,
    fontWeight: '700',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  errorText: {
    color: Colors.danger,
    fontSize: 15,
    marginBottom: 16,
  },
  // Estilos del Modal de No Entrega (DESIGN.md - Touch Targets >= 48px, Bordes Rectos)
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    flexShrink: 1,
    paddingRight: 8,
  },
  modalTitulo: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    flexShrink: 1,
  },
  modalBotonCerrarX: {
    width: 48,
    height: 48,
    borderRadius: 4,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modalScroll: {
    maxHeight: '100%',
  },
  modalScrollContent: {
    padding: 16,
  },
  modalSubtitulo: {
    fontSize: 13,
    color: '#334155',
    marginBottom: 14,
    lineHeight: 18,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  modalListaMotivos: {
    gap: 8,
    marginBottom: 16,
  },
  modalOpcionMotivo: {
    minHeight: 52,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalOpcionMotivoActiva: {
    backgroundColor: '#F0F9FF',
    borderColor: Colors.primaryDark,
  },
  modalOpcionIconCol: {
    marginRight: 10,
  },
  modalOpcionTextoCol: {
    flex: 1,
    flexDirection: 'column',
  },
  modalOpcionCheckCol: {
    marginLeft: 8,
  },
  modalOpcionTitulo: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    flexShrink: 1,
  },
  modalOpcionTituloActivo: {
    color: Colors.primaryDark,
  },
  modalOpcionSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  modalCampoObservaciones: {
    marginBottom: 16,
  },
  modalLabelObservaciones: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginBottom: 6,
  },
  modalInputObservaciones: {
    minHeight: 70,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    padding: 10,
    fontSize: 13,
    color: '#0F172A',
    textAlignVertical: 'top',
  },
  modalAccionesFila: {
    gap: 10,
  },
  modalBotonConfirmar: {
    minHeight: 48,
    backgroundColor: '#DC2626',
    borderRadius: 4,
  },
  modalBotonCancelar: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#94A3B8',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  modalBotonCancelarTexto: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
});

export default DetalleParadaScreen;
