import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta, ESTADOS_RUTA } from '../../context/RutaContext';
import { useAuth } from '../../context/AuthContext';
import { useLocation } from '../../context/LocationContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { KpiStrip } from '../../components/common/KpiStrip';
import { EmptyState } from '../../components/common/EmptyState';
import { FrescuraIndicador } from '../../components/common/FrescuraIndicador';
import { ParadaCard } from '../../components/ruta/ParadaCard';
import { MapaRutaSvg } from '../../components/ruta/MapaRutaSvg';
import { Button } from '../../components/common/Button';
import { LogisticaApi } from '../../api/logisticaApi';
import { SolicitarCargaModal } from '../Inventario/SolicitarCargaModal';
import {
  RotateCw,
  AlertCircle,
  AlertTriangle,
  List,
  Map as MapIcon,
  CheckCircle2,
  UserPlus,
  Clock,
  Truck,
  Package,
  Boxes,
} from 'lucide-react-native';

export const HojaRutaScreen = ({ navigation }) => {
  const colors = useThemeColors();
  const { user } = useAuth();
  const { permisoConcedido, gpsActivo, enviandoGps, solicitarPermisos } = useLocation();
  const {
    hojaRuta,
    metricas,
    cargarRutaDelDia,
    ultimaSincronizacion,
    estadoRuta,
    asignacionActiva,
    selloCarga,
    motivoObservacionCarga,
    motivoRechazoCarga,
  } = useRuta();

  const [vista, setVista] = useState('mapa');
  const [refreshing, setRefreshing] = useState(false);
  const [modalCargaVisible, setModalCargaVisible] = useState(false);
  const [inventarioRemanente, setInventarioRemanente] = useState([]);
  const [totalRemanenteBultos, setTotalRemanenteBultos] = useState(0);

  const estadoActual = useMemo(() => {
    if (estadoRuta) return estadoRuta;
    if (asignacionActiva?.estado_flujo) return asignacionActiva.estado_flujo;
    if (hojaRuta?.paradas && hojaRuta.paradas.length > 0) {
      return ESTADOS_RUTA?.APROBADA_EN_RUTA || 'APROBADA_EN_RUTA';
    }
    return ESTADOS_RUTA?.SIN_RUTA || 'SIN_RUTA';
  }, [estadoRuta, asignacionActiva, hojaRuta]);

  const onRefresh = async () => {
    setRefreshing(true);
    await cargarRutaDelDia(true);
    try {
      const inv = await LogisticaApi.obtenerMiInventarioCamion();
      if (inv) {
        setInventarioRemanente(inv.items || []);
        setTotalRemanenteBultos(Number(inv.total_saldo_camion || 0));
      }
    } catch (_e) {}
    setRefreshing(false);
  };

  useEffect(() => {
    let activo = true;
    async function consultarStockCamion() {
      try {
        const inv = await LogisticaApi.obtenerMiInventarioCamion();
        if (activo && inv) {
          setInventarioRemanente(inv.items || []);
          setTotalRemanenteBultos(Number(inv.total_saldo_camion || 0));
        }
      } catch (_e) {}
    }
    consultarStockCamion();
    return () => {
      activo = false;
    };
  }, [estadoActual]);

  const paradasList = useMemo(() => {
    if (hojaRuta?.paradas && hojaRuta.paradas.length > 0) {
      return hojaRuta.paradas;
    }
    return asignacionActiva?.paradas || asignacionActiva?.Paradas || [];
  }, [hojaRuta, asignacionActiva]);

  const totalFacturadoRuta = useMemo(() => {
    return paradasList.reduce((sum, p) => sum + Number(p.pedido?.monto_total || 0), 0);
  }, [paradasList]);

  const totalRecaudado = Number(metricas?.total_recaudado || 0);
  const saldoPorCobrarRuta = Math.max(0, totalFacturadoRuta - totalRecaudado);

  const paradasRequierenCorreccion = useMemo(() => {
    return paradasList.filter((p) => {
      const est = String(p.estado || p.Estado || '').toUpperCase();
      return est === 'REQUIERE_CORRECCION' || Boolean(p.errorSincronizacion);
    });
  }, [paradasList]);

  const irADetalle = (parada) => {
    const est = String(parada.estado || parada.Estado || '').toUpperCase();
    if (est === 'REQUIERE_CORRECCION' || parada.errorSincronizacion) {
      navigation.navigate('RegistrarEntrega', {
        parada,
        modoCorreccion: true,
        operacionId: parada.operacionId,
        errorPrevio: parada.errorSincronizacion,
        payloadOriginal: parada.payloadRechazado,
      });
      return;
    }
    navigation.navigate('DetalleParada', {
      paradaId: parada.id || parada.IdPuntoVenta,
      parada,
    });
  };

  const activeBg = colors.isDark ? colors.primary : colors.primaryDark;

  return (
    <ScreenShell
      title="Reparto Blanquita"
      subtitle={user?.NombreCompleto || user?.nombre || 'Chofer'}
      headerProps={{ showSyncButton: true, onActualizarPress: onRefresh }}
    >
      <FrescuraIndicador
        ultimaSincronizacion={ultimaSincronizacion}
        onActualizar={onRefresh}
        cargando={refreshing}
      />

      {/* Banner de Entregas que Requieren Corrección */}
      {paradasRequierenCorreccion.length > 0 && (
        <TouchableOpacity
          style={[
            styles.bannerCorreccionRuta,
            {
              backgroundColor: colors.dangerLight,
              borderBottomColor: colors.dangerBorder,
            },
          ]}
          onPress={() => {
            const primera = paradasRequierenCorreccion[0];
            navigation.navigate('RegistrarEntrega', {
              parada: primera,
              modoCorreccion: true,
              operacionId: primera.operacionId,
              errorPrevio: primera.errorSincronizacion,
              payloadOriginal: primera.payloadRechazado,
            });
          }}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <AlertCircle size={20} color={colors.danger} style={{ marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.bannerCorreccionTitulo, { color: colors.danger }]}>
              {paradasRequierenCorreccion.length === 1
                ? '1 entrega requiere corrección'
                : `${paradasRequierenCorreccion.length} entregas requieren corrección`}
            </Text>
            <Text style={[styles.bannerCorreccionSub, { color: colors.textSecondary }]}>
              Toca aquí para revisar cantidades y montos rechazados por el servidor.
            </Text>
          </View>
        </TouchableOpacity>
      )}

      {/* Indicador de Transmisión Satelital GPS */}
      {estadoActual === (ESTADOS_RUTA?.APROBADA_EN_RUTA || 'APROBADA_EN_RUTA') && (
        <View
          style={[
            styles.gpsStatusBar,
            {
              backgroundColor: colors.surface,
              borderBottomColor: colors.border,
            },
          ]}
        >
          {permisoConcedido && gpsActivo ? (
            <View style={styles.gpsRow}>
              <View style={[styles.gpsDotActive, { backgroundColor: colors.success }]} />
              <Text style={[styles.gpsLabel, { color: colors.success }]}>
                GPS en vivo {enviandoGps ? '· transmitiendo señal' : '· activo'}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[
                styles.gpsRowWarning,
                {
                  backgroundColor: colors.warningLight,
                  borderColor: colors.warningBorder,
                },
              ]}
              onPress={solicitarPermisos}
              accessibilityRole="button"
              accessibilityLabel="Activar permisos de GPS"
            >
              <AlertTriangle size={14} color={colors.warning} />
              <Text style={[styles.gpsLabelWarning, { color: colors.warning }]}>
                GPS sin señal o permisos. Toque aquí para activar.
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* CASO 1: SIN_RUTA */}
      {estadoActual === (ESTADOS_RUTA?.SIN_RUTA || 'SIN_RUTA') && (
        <View style={styles.stateContainerPadding}>
          <EmptyState
            icon={Truck}
            titulo="Esperando asignación de ruta para hoy"
            mensaje="No tienes una ruta activa asignada por el centro de distribución en este momento. Presiona actualizar para verificar nuevamente."
            textoBoton="Actualizar"
            onPressBoton={onRefresh}
          />
        </View>
      )}

      {/* CASO 2: PENDIENTE_CARGA */}
      {estadoActual === (ESTADOS_RUTA?.PENDIENTE_CARGA || 'PENDIENTE_CARGA') && (
        <View style={styles.stateContainerPadding}>
          <Card style={styles.gatekeeperCard}>
            <View style={styles.bannerPendienteHeader}>
              <View
                style={[
                  styles.badgeCamionIcon,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <Truck size={22} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.bannerPendienteTitulo, { color: colors.text }]}>
                  Ruta Asignada: Carga Pendiente
                </Text>
                <Text style={[styles.bannerPendienteSub, { color: colors.textMuted }]}>
                  {asignacionActiva?.NombreRuta || hojaRuta?.nombre_ruta || 'Ruta del Día'} • Placa{' '}
                  {asignacionActiva?.Vehiculo?.Placa || '2458-BLQ'}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.remanenteResumenBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.remanenteHeaderRow}>
                <Boxes size={18} color={colors.primaryText} />
                <Text style={[styles.remanenteResumenLabel, { color: colors.textSecondary }]}>
                  Stock remanente actual a bordo:
                </Text>
              </View>
              <Text style={[styles.remanenteResumenValor, { color: colors.primaryText }]}>
                {totalRemanenteBultos} bultos
              </Text>
              <Text style={[styles.remanenteResumenNota, { color: colors.textMuted }]}>
                Antes de acceder a las paradas y registrar entregas, solicita la carga adicional a Almacén o confirma tu salida con el stock remanente.
              </Text>
            </View>

            <Button
              title="Solicitar Carga a Almacén/Web"
              icon={Package}
              variant="primary"
              size="lg"
              onPress={() => setModalCargaVisible(true)}
              style={{ marginTop: 14 }}
            />

            <Button
              title="Actualizar Estado"
              icon={RotateCw}
              variant="outline"
              size="sm"
              onPress={onRefresh}
              loading={refreshing}
              style={{ marginTop: 10 }}
            />
          </Card>
        </View>
      )}

      {/* CASO 3: CARGA_SOLICITADA */}
      {estadoActual === (ESTADOS_RUTA?.CARGA_SOLICITADA || 'CARGA_SOLICITADA') && (
        <View style={styles.stateContainerPadding}>
          <Card style={[styles.gatekeeperCard, { borderColor: colors.successBorder }]}>
            <View
              style={[
                styles.statusStrip,
                {
                  backgroundColor: colors.successLight,
                  borderColor: colors.successBorder,
                },
              ]}
            >
              <CheckCircle2 size={18} color={colors.success} />
              <Text style={[styles.statusStripText, { color: colors.success }]}>
                Solicitud enviada - Esperando aprobación en Web
              </Text>
            </View>

            <View style={styles.bannerPendienteHeader}>
              <View
                style={[
                  styles.badgeCamionIcon,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <Clock size={22} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.bannerPendienteTitulo, { color: colors.text }]}>
                  {asignacionActiva?.NombreRuta || hojaRuta?.nombre_ruta || 'Ruta del Día'}
                </Text>
                <Text style={[styles.bannerPendienteSub, { color: colors.textMuted }]}>
                  Placa {asignacionActiva?.Vehiculo?.Placa || '2458-BLQ'} • Enviado a las{' '}
                  {selloCarga?.fecha_solicitud
                    ? new Date(selloCarga.fecha_solicitud).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Reciente'}
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.remanenteResumenBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}
            >
              <View style={styles.remanenteHeaderRow}>
                <Package size={15} color={colors.primaryText} />
                <Text style={[styles.remanenteResumenLabel, { color: colors.textSecondary }]}>
                  Resumen de stock solicitado:
                </Text>
              </View>

              {selloCarga?.usar_remanente && (
                <Text style={[styles.resumenItemTexto, { color: colors.textSecondary }]}>
                  • Salida con stock remanente en camión confirmada
                </Text>
              )}

              {selloCarga?.items_solicitados && selloCarga.items_solicitados.length > 0 ? (
                selloCarga.items_solicitados.map((it, idx) => (
                  <Text
                    key={it.presentacion_id || idx}
                    style={[styles.resumenItemTexto, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    • {it.nombre_producto || `Presentación #${it.presentacion_id}`}:{' '}
                    <Text style={{ fontWeight: '800', color: colors.text }}>
                      {it.cantidad_solicitada || it.cantidad || 0} bultos
                    </Text>
                  </Text>
                ))
              ) : !selloCarga?.usar_remanente ? (
                <Text style={[styles.resumenItemTexto, { color: colors.textSecondary }]}>
                  • Carga estándar programada para el camión
                </Text>
              ) : null}

              {selloCarga?.observacion ? (
                <Text style={[styles.resumenItemObs, { color: colors.textMuted }]}>
                  Nota chofer: &quot;{selloCarga.observacion}&quot;
                </Text>
              ) : null}
            </View>

            <Text style={[styles.solicitudEnviadaNota, { color: colors.textMuted }]}>
              Pendiente de autorización en almacén. Las paradas se activarán al autorizar la salida.
            </Text>

            <Button
              title="Actualizar"
              icon={RotateCw}
              variant="outline"
              size="sm"
              onPress={onRefresh}
              loading={refreshing}
              style={{ marginTop: 12 }}
            />
          </Card>
        </View>
      )}

      {/* CASO: CARGA_OBSERVADA */}
      {estadoActual === (ESTADOS_RUTA?.CARGA_OBSERVADA || 'CARGA_OBSERVADA') && (
        <View style={styles.stateContainerPadding}>
          <Card style={[styles.gatekeeperCard, { borderColor: colors.warningBorder }]}>
            <View
              style={[
                styles.statusStrip,
                {
                  backgroundColor: colors.warningLight,
                  borderColor: colors.warningBorder,
                },
              ]}
            >
              <AlertTriangle size={18} color={colors.warning} />
              <Text style={[styles.statusStripText, { color: colors.warning }]}>
                Carga Observada
              </Text>
            </View>

            <View
              style={[
                styles.remanenteResumenBox,
                {
                  backgroundColor: colors.warningLight,
                  borderColor: colors.warningBorder,
                },
              ]}
            >
              <Text style={[styles.motivoTitulo, { color: colors.warning }]}>
                Observación del Supervisor:
              </Text>
              <Text style={[styles.motivoTexto, { color: colors.text }]}>
                &quot;
                {motivoObservacionCarga ||
                  asignacionActiva?.motivo_observacion ||
                  'La solicitud presenta observaciones en las cantidades.'}
                &quot;
              </Text>
            </View>

            <Text style={[styles.solicitudEnviadaNota, { color: colors.textSecondary }]}>
              Ajusta las cantidades solicitadas y reenvía para aprobación.
            </Text>

            <Button
              title="Corregir Solicitud"
              icon={Package}
              variant="primary"
              size="lg"
              onPress={() => setModalCargaVisible(true)}
              style={{ marginTop: 14 }}
            />

            <Button
              title="Actualizar"
              icon={RotateCw}
              variant="outline"
              size="sm"
              onPress={onRefresh}
              loading={refreshing}
              style={{ marginTop: 10 }}
            />
          </Card>
        </View>
      )}

      {/* CASO: CARGA_RECHAZADA */}
      {estadoActual === (ESTADOS_RUTA?.CARGA_RECHAZADA || 'CARGA_RECHAZADA') && (
        <View style={styles.stateContainerPadding}>
          <Card style={[styles.gatekeeperCard, { borderColor: colors.dangerBorder }]}>
            <View
              style={[
                styles.statusStrip,
                {
                  backgroundColor: colors.dangerLight,
                  borderColor: colors.dangerBorder,
                },
              ]}
            >
              <AlertCircle size={18} color={colors.danger} />
              <Text style={[styles.statusStripText, { color: colors.danger }]}>
                Carga Rechazada
              </Text>
            </View>

            <View
              style={[
                styles.remanenteResumenBox,
                {
                  backgroundColor: colors.dangerLight,
                  borderColor: colors.dangerBorder,
                },
              ]}
            >
              <Text style={[styles.motivoTitulo, { color: colors.danger }]}>
                Motivo del Rechazo:
              </Text>
              <Text style={[styles.motivoTexto, { color: colors.text }]}>
                &quot;
                {motivoRechazoCarga ||
                  asignacionActiva?.motivo_rechazo ||
                  'La solicitud fue rechazada por el supervisor de almacén.'}
                &quot;
              </Text>
            </View>

            <Text style={[styles.solicitudEnviadaNota, { color: colors.textSecondary }]}>
              Genera una nueva solicitud de carga para iniciar la ruta.
            </Text>

            <Button
              title="Nueva Solicitud"
              icon={Package}
              variant="primary"
              size="lg"
              onPress={() => setModalCargaVisible(true)}
              style={{ marginTop: 14 }}
            />

            <Button
              title="Actualizar"
              icon={RotateCw}
              variant="outline"
              size="sm"
              onPress={onRefresh}
              loading={refreshing}
              style={{ marginTop: 10 }}
            />
          </Card>
        </View>
      )}

      {/* CASO 4: APROBADA_EN_RUTA */}
      {estadoActual === (ESTADOS_RUTA?.APROBADA_EN_RUTA || 'APROBADA_EN_RUTA') && (
        <>
          <View
            style={[
              styles.topControlPanel,
              {
                backgroundColor: colors.surface,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <KpiStrip
              items={[
                {
                  key: 'entregas',
                  label: 'Entregas',
                  value: `${metricas?.entregados || 0}/${metricas?.total_paradas || paradasList.length}`,
                },
                {
                  key: 'recaudado',
                  label: 'Recaudado',
                  value: `Bs. ${totalRecaudado.toFixed(2)}`,
                  tone: 'success',
                },
                {
                  key: 'porCobrar',
                  label: 'Por Cobrar',
                  value: `Bs. ${saldoPorCobrarRuta.toFixed(2)}`,
                  tone: 'warning',
                },
              ]}
            />

            <View style={styles.accionesRow}>
              <View
                style={[
                  styles.tabToggle,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}
              >
                <TouchableOpacity
                  style={[styles.tabBtn, vista === 'mapa' && { backgroundColor: activeBg }]}
                  onPress={() => setVista('mapa')}
                  activeOpacity={0.8}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: vista === 'mapa' }}
                >
                  <MapIcon
                    size={14}
                    color={vista === 'mapa' ? '#FFFFFF' : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.tabText,
                      { color: vista === 'mapa' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    Mapa
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.tabBtn, vista === 'lista' && { backgroundColor: activeBg }]}
                  onPress={() => setVista('lista')}
                  activeOpacity={0.8}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: vista === 'lista' }}
                >
                  <List
                    size={14}
                    color={vista === 'lista' ? '#FFFFFF' : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.tabText,
                      { color: vista === 'lista' ? '#FFFFFF' : colors.textSecondary },
                    ]}
                  >
                    Lista ({paradasList.length})
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[
                  styles.btnNuevoCliente,
                  { backgroundColor: colors.isDark ? colors.primary : '#0F172A' },
                ]}
                onPress={() => navigation.navigate('NuevoCliente')}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Agregar nuevo cliente"
              >
                <UserPlus size={14} color="#FFFFFF" />
                <Text style={styles.btnNuevoClienteText}>+ Cliente</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnHistorial,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
                onPress={() => navigation.navigate('HistorialRuta')}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Ver historial de ruta"
              >
                <Clock size={14} color={colors.primaryText} />
                <Text style={[styles.btnHistorialText, { color: colors.primaryText }]}>
                  Historial
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {vista === 'mapa' ? (
            <View style={[styles.mapContainer, { backgroundColor: colors.background }]}>
              <MapaRutaSvg
                paradas={paradasList}
                onSeleccionarParada={() => {}}
                onIrADetalle={irADetalle}
              />
            </View>
          ) : (
            <FlatList
              data={paradasList}
              keyExtractor={(item, idx) =>
                String(item.id || item.IdPuntoVenta || `parada-${idx}`)
              }
              renderItem={({ item }) => (
                <ParadaCard parada={item} onPress={() => irADetalle(item)} />
              )}
              ListEmptyComponent={
                <EmptyState
                  icon={AlertCircle}
                  titulo="Sin paradas asignadas para hoy"
                  mensaje="Actualiza tu hoja de ruta para verificar nuevas asignaciones."
                  textoBoton="Actualizar"
                  onPressBoton={onRefresh}
                />
              }
              contentContainerStyle={styles.listContent}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                  colors={[colors.primary]}
                />
              }
            />
          )}
        </>
      )}

      <SolicitarCargaModal
        visible={modalCargaVisible}
        onClose={() => setModalCargaVisible(false)}
        idAsignacion={asignacionActiva?.IdAsignacion || asignacionActiva?.IdAsignacionRuta || 1}
        inventarioRemanente={inventarioRemanente}
        motivoObservacion={motivoObservacionCarga || asignacionActiva?.motivo_observacion}
        motivoRechazo={motivoRechazoCarga || asignacionActiva?.motivo_rechazo}
        onSolicitudExitosa={() => {
          onRefresh();
        }}
      />
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  bannerCorreccionRuta: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  bannerCorreccionTitulo: {
    fontSize: 13,
    fontWeight: '800',
  },
  bannerCorreccionSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  gpsStatusBar: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  gpsDotActive: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  gpsLabel: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  gpsRowWarning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 4,
    borderWidth: 1,
  },
  gpsLabelWarning: {
    fontSize: 11.5,
    fontWeight: '700',
    flex: 1,
  },
  stateContainerPadding: {
    padding: 14,
  },
  gatekeeperCard: {
    padding: 16,
  },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 4,
    borderWidth: 1,
    marginBottom: 12,
  },
  statusStripText: {
    fontSize: 12.5,
    fontWeight: '800',
    flex: 1,
  },
  bannerPendienteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  badgeCamionIcon: {
    width: 42,
    height: 42,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerPendienteTitulo: {
    fontSize: 15,
    fontWeight: '800',
  },
  bannerPendienteSub: {
    fontSize: 12,
    marginTop: 2,
  },
  remanenteResumenBox: {
    borderRadius: 4,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  remanenteHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  remanenteResumenLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  remanenteResumenValor: {
    fontSize: 20,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    marginVertical: 2,
  },
  remanenteResumenNota: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  resumenItemTexto: {
    fontSize: 12,
    lineHeight: 17,
  },
  resumenItemObs: {
    fontSize: 11.5,
    fontStyle: 'italic',
    marginTop: 4,
  },
  solicitudEnviadaNota: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 10,
  },
  motivoTitulo: {
    fontSize: 12,
    fontWeight: '800',
  },
  motivoTexto: {
    fontSize: 12.5,
    fontStyle: 'italic',
    marginTop: 2,
    lineHeight: 18,
  },
  topControlPanel: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    gap: 8,
  },
  accionesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tabToggle: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 4,
    borderWidth: 1,
    padding: 2,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 38,
    borderRadius: 4,
    gap: 5,
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  btnNuevoCliente: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    minHeight: 42,
    borderRadius: 4,
    gap: 4,
  },
  btnNuevoClienteText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  btnHistorial: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 42,
    borderRadius: 4,
    gap: 4,
  },
  btnHistorialText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
  },
  listContent: {
    padding: 12,
    paddingBottom: 24,
  },
});

export default HojaRutaScreen;
