import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import {
  Package,
  Boxes,
  TrendingUp,
  TrendingDown,
  ShieldCheck,
  RotateCw,
  AlertCircle,
  AlertTriangle,
  Gift,
  CheckCircle2,
} from 'lucide-react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { EmptyState } from '../../components/common/EmptyState';
import { LoadingState } from '../../components/common/LoadingState';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/common/Button';
import { logisticaApi } from '../../api/logisticaApi';
import { LocalDB } from '../../database/localDb';
import { useAuth } from '../../context/AuthContext';
import { useRuta } from '../../context/RutaContext';
import { SolicitarCargaModal } from './SolicitarCargaModal';

export const MiInventarioScreen = () => {
  const colors = useThemeColors();
  const styles = useMemo(() => crearEstilos(colors), [colors]);
  const { user } = useAuth();
  const rutaCtx = useRuta?.() || {};
  const {
    asignacionActiva,
    estadoRuta,
    estadoOperativo: estadoOpCtx,
    selloCarga,
    motivoObservacionCarga,
    motivoRechazoCarga,
    cargarRutaDelDia,
  } = rutaCtx;
  const estadoOperativo = estadoOpCtx || estadoRuta;
  const esCargaSolicitada = estadoOperativo === 'CARGA_SOLICITADA';
  const esCargaObservada = estadoOperativo === 'CARGA_OBSERVADA';
  const esCargaRechazada = estadoOperativo === 'CARGA_RECHAZADA';

  const [inventario, setInventario] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [error, setError] = useState(null);
  const [esCache, setEsCache] = useState(false);
  const [modalCargaVisible, setModalCargaVisible] = useState(false);

  const cargarDatos = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefrescando(true);
    } else {
      setCargando(true);
    }
    setError(null);

    try {
      const data = await logisticaApi.obtenerMiInventarioCamion();
      if (data && data.items) {
        setInventario(data);
        setEsCache(false);
        await LocalDB.guardarInventarioCamion(data);
      } else {
        const cache = await LocalDB.obtenerInventarioCamion();
        if (cache && cache.items) {
          setInventario(cache);
          setEsCache(true);
          setError('Servidor no disponible. Mostrando datos de la última sincronización.');
        } else {
          setInventario({
            chofer_id: user?.IdUsuario,
            sucursal_id: user?.IdSucursal || 1,
            total_bultos_cargados: 0,
            total_bultos_entregados: 0,
            total_saldo_camion: 0,
            valor_total_camion_bs: 0,
            valor_total_revalorizado_bs: 0,
            ajuste_revalorizacion_total_bs: 0,
            items: [],
          });
          setEsCache(false);
          setError('No se pudo obtener el inventario del camión.');
        }
      }
    } catch (_err) {
      const cache = await LocalDB.obtenerInventarioCamion();
      if (cache && cache.items) {
        setInventario(cache);
        setEsCache(true);
        setError('Sin respuesta del servidor. Mostrando datos de la última sincronización.');
      } else {
        setError('No se pudo sincronizar el inventario del camión.');
      }
    } finally {
      setCargando(false);
      setRefrescando(false);
    }
  }, [user]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const items = useMemo(() => inventario?.items || [], [inventario?.items]);
  const ajusteReval = Number(inventario?.ajuste_revalorizacion_total_bs || 0);
  const valorReval = Number(inventario?.valor_total_revalorizado_bs || 0);

  const totalVentasSalida = useMemo(() => {
    return items.reduce((sum, it) => {
      const vendida = Number(it.cantidad_vendida || 0);
      const precioSalida = Number(it.precio_vigente_carga || 0);
      return sum + vendida * precioSalida;
    }, 0);
  }, [items]);

  const totalUnicoRendir = totalVentasSalida + valorReval;

  const renderItem = ({ item }) => {
    const cargado = Number(item.cantidad_cargada || 0);
    const entregado = Number(item.cantidad_vendida || 0);
    const remanente = Number(item.cantidad_remanente || 0);
    const precioCarga = Number(item.precio_vigente_carga || 0);
    const precioActual = Number(item.precio_vigente_actual || precioCarga);
    const valorRem = Number(item.valor_remanente || 0);
    const valorRemReval = Number(item.valor_remanente_revalorizado || valorRem);
    const difUnit = precioActual - precioCarga;

    return (
      <Card style={styles.cardItem}>
        {/* Fila principal: Producto + En camión & P. Vigente */}
        <View style={styles.cardHeader}>
          <View style={styles.productoInfoCol}>
            <Text style={styles.nombreProducto} numberOfLines={2}>
              {item.nombre_producto}
            </Text>
            <Text style={styles.subProducto} numberOfLines={1}>
              {item.codigo_presentacion} • {item.tipo_contenedor || 'Paquete'}
            </Text>
          </View>
          <View style={styles.saldoPrecioCol}>
            <Text style={styles.saldoPrincipal}>
              {remanente} <Text style={styles.saldoPrincipalUnidad}>en camión</Text>
            </Text>
            <Text
              style={[
                styles.precioVigente,
                difUnit !== 0 && { color: difUnit > 0 ? colors.success : colors.danger },
              ]}
            >
              Bs. {precioActual.toFixed(2)} c/u
            </Text>
          </View>
        </View>

        {/* Línea secundaria compacta */}
        <Text style={styles.metaSecundaria} numberOfLines={2}>
          Cargados: {cargado} · Entregados: {entregado} · P. Salida: Bs. {precioCarga.toFixed(2)} · Remanente: Bs. {valorRemReval.toFixed(2)}
          {difUnit !== 0
            ? ` (${difUnit > 0 ? '+' : ''}${(difUnit * remanente).toFixed(2)} reval.)`
            : ''}
        </Text>

        {/* Banner de Bandeo (solo si aplica) */}
        {item.es_bandeo && item.valor_bandeo > 0 && (
          <View style={styles.bandeoBanner}>
            <Gift size={13} color={colors.success} />
            <Text style={styles.bandeoTexto}>
              Bandeo: {item.valor_bandeo} cortesía (Bs. 0.00)
            </Text>
          </View>
        )}
      </Card>
    );
  };

  const renderEmpty = () => {
    if (cargando) return null;
    if (error && !inventario) {
      return (
        <ErrorState
          titulo="Error de inventario"
          mensaje={error}
          onReintentar={() => cargarDatos(true)}
        />
      );
    }
    return (
      <EmptyState
        icon={Boxes}
        titulo="Sin inventario en el camión"
        mensaje="No tienes productos asignados para esta jornada o ya fueron liquidados."
        textoBoton="Actualizar"
        onPressBoton={() => cargarDatos(true)}
      />
    );
  };

  return (
    <ScreenShell
      title="Mi Inventario"
      subtitle={`Camión • ${user?.NombreCompleto || user?.nombre || 'Chofer'}`}
      headerProps={{ showSyncButton: true }}
    >
      {error && inventario && (
        <View style={styles.errorAvisoBanner}>
          <AlertCircle size={16} color={colors.warning} />
          <Text style={styles.errorAvisoTexto}>
            {error} {esCache ? '(Datos respaldados en local)' : ''}
          </Text>
        </View>
      )}

      {cargando && !refrescando ? (
        <LoadingState mensaje="Consultando stock en camión..." style={styles.loaderContainer} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(it, idx) => `${it.presentacion_id || idx}`}
          renderItem={renderItem}
          ListEmptyComponent={renderEmpty}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refrescando}
              onRefresh={() => cargarDatos(true)}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListHeaderComponent={
            inventario ? (
              <View style={styles.headerKpis}>
                {/* Tarjeta única de Resumen */}
                <Card style={styles.resumenTopCard}>
                  <View style={styles.resumenTopHeader}>
                    <View>
                      <Text style={styles.kpiTotalRendirTitulo}>TOTAL A RENDIR</Text>
                      <Text style={styles.kpiTotalRendirMonto}>
                        Bs. {totalUnicoRendir.toFixed(2)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.desgloseInline}>
                    Ventas: Bs. {totalVentasSalida.toFixed(2)} · Sobrante: Bs. {valorReval.toFixed(2)}
                  </Text>

                  <View style={styles.inlineMetricsRow}>
                    <View style={styles.inlineMetricItem}>
                      <Text style={styles.inlineMetricLabel}>Productos</Text>
                      <Text style={styles.inlineMetricValue}>{items.length}</Text>
                    </View>
                    <View style={styles.inlineMetricDivider} />
                    <View style={styles.inlineMetricItem}>
                      <Text style={styles.inlineMetricLabel}>En camión</Text>
                      <Text style={[styles.inlineMetricValue, { color: colors.primaryText }]}>
                        {Number(inventario.total_saldo_camion || 0).toFixed(0)}
                      </Text>
                    </View>
                    <View style={styles.inlineMetricDivider} />
                    <View style={styles.inlineMetricItem}>
                      <Text style={styles.inlineMetricLabel}>Entregados</Text>
                      <Text style={[styles.inlineMetricValue, { color: colors.success }]}>
                        {Number(inventario.total_bultos_entregados || 0).toFixed(0)}
                      </Text>
                    </View>
                  </View>
                </Card>

                {/* Revalorización (solo si existe ajuste) */}
                {ajusteReval !== 0 && (
                  <View
                    style={[
                      styles.revalCard,
                      ajusteReval > 0 ? styles.revalCardUp : styles.revalCardDown,
                    ]}
                  >
                    {ajusteReval > 0 ? (
                      <TrendingUp size={16} color={colors.success} />
                    ) : (
                      <TrendingDown size={16} color={colors.danger} />
                    )}
                    <Text style={styles.revalDesc}>
                      {ajusteReval > 0 ? 'Sobrante revalorizado' : 'Ajuste de precios'}:{' '}
                      <Text style={{ fontWeight: '800' }}>
                        {ajusteReval > 0 ? '+' : ''}Bs. {ajusteReval.toFixed(2)}
                      </Text>
                    </Text>
                  </View>
                )}

                {/* Estado Operativo de Carga */}
                {esCargaSolicitada ? (
                  <Card style={styles.bannerSolicitudEnviadaInv}>
                    <View style={styles.badgeSolicitudEnviadaInv}>
                      <CheckCircle2 size={16} color={colors.success} />
                      <Text style={styles.badgeSolicitudTextoInv}>
                        Carga solicitada · Esperando aprobación
                      </Text>
                    </View>

                    {selloCarga?.usar_remanente && (
                      <Text style={styles.resumenItemTextoInv}>
                        • Salida con remanente en camión
                      </Text>
                    )}
                    {selloCarga?.items_solicitados && selloCarga.items_solicitados.length > 0 && (
                      <View style={styles.resumenItemsInv}>
                        {selloCarga.items_solicitados.map((it, idx) => (
                          <Text key={it.presentacion_id || idx} style={styles.resumenItemTextoInv}>
                            • {it.nombre_producto || `Item #${it.presentacion_id}`}:{' '}
                            <Text style={{ fontWeight: '700', color: colors.text }}>
                              {it.cantidad_solicitada || it.cantidad || 0} u.
                            </Text>
                          </Text>
                        ))}
                      </View>
                    )}

                    <TouchableOpacity
                      style={styles.btnActualizarEstadoPequeno}
                      onPress={() => {
                        cargarDatos(true);
                        if (cargarRutaDelDia) cargarRutaDelDia(true);
                      }}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel="Actualizar estado de solicitud"
                    >
                      <RotateCw size={14} color={colors.primaryText} />
                      <Text style={styles.btnActualizarEstadoTexto}>Actualizar estado</Text>
                    </TouchableOpacity>
                  </Card>
                ) : esCargaObservada ? (
                  <View style={styles.bannerObservadaInv}>
                    <View style={styles.badgeObservadaInv}>
                      <AlertTriangle size={16} color={colors.warning} />
                      <Text style={styles.badgeObservadaTextoInv}>Carga observada</Text>
                    </View>
                    <Text style={styles.motivoObservadaTextoInv}>
                      {motivoObservacionCarga ||
                        asignacionActiva?.motivo_observacion ||
                        'Revise las cantidades solicitadas.'}
                    </Text>
                    <Button
                      title="Corregir carga"
                      icon={Package}
                      variant="primary"
                      size="md"
                      onPress={() => setModalCargaVisible(true)}
                      style={{ marginTop: 8 }}
                    />
                  </View>
                ) : esCargaRechazada ? (
                  <View style={styles.bannerRechazadaInv}>
                    <View style={styles.badgeRechazadaInv}>
                      <AlertCircle size={16} color={colors.danger} />
                      <Text style={styles.badgeRechazadaTextoInv}>Carga rechazada</Text>
                    </View>
                    <Text style={styles.motivoRechazadaTextoInv}>
                      {motivoRechazoCarga ||
                        asignacionActiva?.motivo_rechazo ||
                        'La solicitud fue rechazada por almacén.'}
                    </Text>
                    <Button
                      title="Nueva solicitud de carga"
                      icon={Package}
                      variant="primary"
                      size="md"
                      onPress={() => setModalCargaVisible(true)}
                      style={{ marginTop: 8 }}
                    />
                  </View>
                ) : estadoOperativo === 'APROBADA_EN_RUTA' ? (
                  <View style={styles.bannerRutaAprobadaInv}>
                    <ShieldCheck size={16} color={colors.success} />
                    <Text style={styles.bannerRutaAprobadaTexto}>
                      Carga aprobada para ruta
                    </Text>
                  </View>
                ) : (
                  <Button
                    title="Solicitar carga"
                    icon={Package}
                    variant="outline"
                    size="md"
                    onPress={() => setModalCargaVisible(true)}
                  />
                )}
              </View>
            ) : null
          }
        />
      )}

      <SolicitarCargaModal
        visible={modalCargaVisible}
        onClose={() => setModalCargaVisible(false)}
        idAsignacion={asignacionActiva?.IdAsignacion || asignacionActiva?.IdAsignacionRuta || 1}
        inventarioRemanente={items}
        motivoObservacion={motivoObservacionCarga || asignacionActiva?.motivo_observacion}
        motivoRechazo={motivoRechazoCarga || asignacionActiva?.motivo_rechazo}
        onSolicitudExitosa={() => {
          cargarDatos(true);
        }}
      />
    </ScreenShell>
  );
};

const crearEstilos = (theme) =>
  StyleSheet.create({
    loaderContainer: {
      flex: 1,
    },
    listContent: {
      padding: 14,
      paddingBottom: 32,
    },
    errorAvisoBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.warningLight,
      borderBottomWidth: 1,
      borderBottomColor: theme.warningBorder,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    errorAvisoTexto: {
      color: theme.warning,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    headerKpis: {
      marginBottom: 14,
      gap: 10,
    },
    resumenTopCard: {
      padding: 14,
      marginBottom: 0,
    },
    resumenTopHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    kpiTotalRendirTitulo: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.5,
    },
    kpiTotalRendirMonto: {
      color: theme.text,
      fontSize: 24,
      fontWeight: '900',
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    desgloseInline: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    inlineMetricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    inlineMetricItem: {
      flex: 1,
      alignItems: 'center',
    },
    inlineMetricDivider: {
      width: 1,
      height: 24,
      backgroundColor: theme.border,
    },
    inlineMetricLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    inlineMetricValue: {
      color: theme.text,
      fontSize: 16,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    revalCard: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 4,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
      gap: 8,
    },
    revalCardUp: {
      backgroundColor: theme.successLight,
      borderColor: theme.successBorder,
    },
    revalCardDown: {
      backgroundColor: theme.dangerLight,
      borderColor: theme.dangerBorder,
    },
    revalDesc: {
      color: theme.text,
      fontSize: 12,
      flex: 1,
      fontVariant: ['tabular-nums'],
    },
    cardItem: {
      padding: 12,
      marginBottom: 10,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 10,
    },
    productoInfoCol: {
      flex: 1,
    },
    nombreProducto: {
      color: theme.text,
      fontSize: 14,
      fontWeight: '700',
    },
    subProducto: {
      color: theme.textMuted,
      fontSize: 11.5,
      marginTop: 2,
    },
    saldoPrecioCol: {
      alignItems: 'flex-end',
    },
    saldoPrincipal: {
      color: theme.primaryText,
      fontSize: 16,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    saldoPrincipalUnidad: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    precioVigente: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    metaSecundaria: {
      color: theme.textMuted,
      fontSize: 11.5,
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      fontVariant: ['tabular-nums'],
      lineHeight: 16,
    },
    bandeoBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.successLight,
      paddingHorizontal: 8,
      paddingVertical: 5,
      borderRadius: 4,
      marginTop: 8,
      gap: 6,
      borderWidth: 1,
      borderColor: theme.successBorder,
    },
    bandeoTexto: {
      color: theme.success,
      fontSize: 11.5,
      fontWeight: '600',
      flex: 1,
    },
    bannerSolicitudEnviadaInv: {
      padding: 12,
      borderColor: theme.successBorder,
      backgroundColor: theme.surface,
      marginBottom: 0,
    },
    badgeSolicitudEnviadaInv: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 8,
    },
    badgeSolicitudTextoInv: {
      color: theme.success,
      fontSize: 12.5,
      fontWeight: '800',
      flex: 1,
    },
    resumenItemsInv: {
      gap: 3,
      marginBottom: 10,
    },
    resumenItemTextoInv: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    btnActualizarEstadoPequeno: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.primaryBorder,
      backgroundColor: theme.primaryLight,
      paddingHorizontal: 12,
    },
    btnActualizarEstadoTexto: {
      color: theme.primaryText,
      fontSize: 12.5,
      fontWeight: '700',
    },
    bannerObservadaInv: {
      backgroundColor: theme.warningLight,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.warningBorder,
      padding: 12,
    },
    badgeObservadaInv: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 4,
    },
    badgeObservadaTextoInv: {
      color: theme.warning,
      fontSize: 13,
      fontWeight: '800',
    },
    motivoObservadaTextoInv: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      fontStyle: 'italic',
    },
    bannerRechazadaInv: {
      backgroundColor: theme.dangerLight,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.dangerBorder,
      padding: 12,
    },
    badgeRechazadaInv: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 4,
    },
    badgeRechazadaTextoInv: {
      color: theme.danger,
      fontSize: 13,
      fontWeight: '800',
    },
    motivoRechazadaTextoInv: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      fontStyle: 'italic',
    },
    bannerRutaAprobadaInv: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.successLight,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.successBorder,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    bannerRutaAprobadaTexto: {
      color: theme.success,
      fontSize: 12,
      fontWeight: '700',
      flex: 1,
    },
  });

export default MiInventarioScreen;
