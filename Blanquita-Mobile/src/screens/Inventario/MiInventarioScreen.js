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
  DollarSign,
  CheckCircle2,
  Clock,
} from 'lucide-react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { Badge } from '../../components/common/Badge';
import { KpiStrip } from '../../components/common/KpiStrip';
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
        {/* Cabecera del Producto */}
        <View style={styles.cardHeader}>
          <View style={styles.iconProducto}>
            <Package size={18} color={colors.primaryText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.nombreProducto} numberOfLines={2}>
              {item.nombre_producto}
            </Text>
            <Text style={styles.subProducto}>
              {item.codigo_presentacion} • {item.tipo_contenedor || 'Paquete'}
            </Text>
          </View>
          <View style={styles.badgeSaldo}>
            <Text style={styles.badgeSaldoNumero}>{remanente}</Text>
            <Text style={styles.badgeSaldoLabel}>En camión</Text>
          </View>
        </View>

        {/* Desglose de Cantidades */}
        <View style={styles.metricasRow}>
          <View style={styles.metricaMini}>
            <Text style={styles.metricaMiniLabel}>Cargados</Text>
            <Text style={styles.metricaMiniValor}>{cargado}</Text>
          </View>
          <View style={styles.metricaMini}>
            <Text style={styles.metricaMiniLabel}>Entregados</Text>
            <Text style={styles.metricaMiniValor}>{entregado}</Text>
          </View>
          <View style={styles.metricaMini}>
            <Text style={styles.metricaMiniLabel}>P. Salida</Text>
            <Text style={styles.metricaMiniValor}>Bs. {precioCarga.toFixed(2)}</Text>
          </View>
          <View style={styles.metricaMini}>
            <Text style={styles.metricaMiniLabel}>P. Vigente</Text>
            <Text
              style={[
                styles.metricaMiniValor,
                difUnit !== 0 && { color: difUnit > 0 ? colors.success : colors.danger },
              ]}
            >
              Bs. {precioActual.toFixed(2)}
            </Text>
          </View>
        </View>

        {/* Banner de Bandeo */}
        {item.es_bandeo && item.valor_bandeo > 0 && (
          <View style={styles.bandeoBanner}>
            <Gift size={13} color={colors.success} />
            <Text style={styles.bandeoTexto}>
              Bandeo: {item.valor_bandeo} cortesía (Bs. 0.00)
            </Text>
          </View>
        )}

        {/* Valorización del Remanente */}
        <View style={styles.cardFooter}>
          <Text style={styles.footerLabel}>Rendición remanente:</Text>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.footerMonto}>Bs. {valorRemReval.toFixed(2)}</Text>
            {difUnit !== 0 && (
              <Text
                style={[
                  styles.footerDif,
                  { color: difUnit > 0 ? colors.success : colors.danger },
                ]}
              >
                {difUnit > 0 ? '+' : ''}
                {(difUnit * remanente).toFixed(2)} Bs. reval.
              </Text>
            )}
          </View>
        </View>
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
                {/* Tarjeta Total a Rendir */}
                <Card style={styles.kpiTotalRendirCard}>
                  <View style={styles.kpiTotalRendirHeader}>
                    <DollarSign size={16} color={colors.primaryText} />
                    <Text style={styles.kpiTotalRendirTitulo}>TOTAL A RENDIR</Text>
                  </View>
                  <Text style={styles.kpiTotalRendirMonto}>
                    Bs. {totalUnicoRendir.toFixed(2)}
                  </Text>
                  <View style={styles.desgloseRendirBox}>
                    <View style={styles.desgloseRendirRow}>
                      <Text style={styles.desgloseRendirLabel}>Ventas en ruta:</Text>
                      <Text style={styles.desgloseRendirValor}>
                        Bs. {totalVentasSalida.toFixed(2)}
                      </Text>
                    </View>
                    <View style={styles.desgloseRendirRow}>
                      <Text style={styles.desgloseRendirLabel}>Sobrante (vigente):</Text>
                      <Text style={styles.desgloseRendirValor}>Bs. {valorReval.toFixed(2)}</Text>
                    </View>
                  </View>
                </Card>

                {/* Franja KPI de Cantidades */}
                <KpiStrip
                  items={[
                    {
                      key: 'cargados',
                      label: 'Cargados',
                      value: Number(inventario.total_bultos_cargados || 0).toFixed(0),
                    },
                    {
                      key: 'entregados',
                      label: 'Entregados',
                      value: Number(inventario.total_bultos_entregados || 0).toFixed(0),
                      tone: 'success',
                    },
                    {
                      key: 'saldo',
                      label: 'Saldo Físico',
                      value: Number(inventario.total_saldo_camion || 0).toFixed(0),
                      tone: 'primary',
                    },
                  ]}
                />

                {/* Revalorización */}
                {ajusteReval !== 0 && (
                  <View
                    style={[
                      styles.revalCard,
                      ajusteReval > 0 ? styles.revalCardUp : styles.revalCardDown,
                    ]}
                  >
                    <View style={styles.revalIconWrapper}>
                      {ajusteReval > 0 ? (
                        <TrendingUp size={18} color={colors.success} />
                      ) : (
                        <TrendingDown size={18} color={colors.danger} />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.revalTitle}>
                        {ajusteReval > 0 ? 'Sobrante Revalorizado' : 'Ajuste de Precios'}
                      </Text>
                      <Text style={styles.revalDesc}>
                        Ajuste de {ajusteReval > 0 ? '+' : ''}Bs. {ajusteReval.toFixed(2)} sobre el sobrante
                      </Text>
                    </View>
                  </View>
                )}

                {/* Estado Operativo de Carga */}
                {esCargaSolicitada ? (
                  <Card style={styles.bannerSolicitudEnviadaInv}>
                    <View style={styles.badgeSolicitudEnviadaInv}>
                      <CheckCircle2 size={16} color={colors.success} />
                      <Text style={styles.badgeSolicitudTextoInv}>
                        Solicitud enviada - Esperando aprobación en Web
                      </Text>
                    </View>

                    <View style={styles.solicitudInfoFilaInv}>
                      <Clock size={13} color={colors.textMuted} />
                      <Text style={styles.solicitudSubInv}>
                        Hora de envío:{' '}
                        {selloCarga?.fecha_solicitud
                          ? new Date(selloCarga.fecha_solicitud).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Reciente'}
                      </Text>
                    </View>

                    <View style={styles.resumenItemsInv}>
                      <Text style={styles.resumenItemsTituloInv}>Stock solicitado:</Text>
                      {selloCarga?.usar_remanente && (
                        <Text style={styles.resumenItemTextoInv}>
                          • Salida con stock remanente en camión confirmada
                        </Text>
                      )}
                      {selloCarga?.items_solicitados && selloCarga.items_solicitados.length > 0 ? (
                        selloCarga.items_solicitados.map((it, idx) => (
                          <Text key={it.presentacion_id || idx} style={styles.resumenItemTextoInv}>
                            • {it.nombre_producto || `Item #${it.presentacion_id}`}:{' '}
                            <Text style={{ fontWeight: '800', color: colors.text }}>
                              {it.cantidad_solicitada || it.cantidad || 0} bultos
                            </Text>
                          </Text>
                        ))
                      ) : !selloCarga?.usar_remanente ? (
                        <Text style={styles.resumenItemTextoInv}>
                          • Carga estándar programada para el camión
                        </Text>
                      ) : null}
                      {selloCarga?.observacion ? (
                        <Text
                          style={[
                            styles.resumenItemTextoInv,
                            { fontStyle: 'italic', color: colors.textMuted, marginTop: 2 },
                          ]}
                        >
                          Nota: &quot;{selloCarga.observacion}&quot;
                        </Text>
                      ) : null}
                    </View>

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
                      <Text style={styles.badgeObservadaTextoInv}>
                        Solicitud Observada por Almacén
                      </Text>
                    </View>

                    <Text style={styles.motivoObservadaTextoInv}>
                      &quot;
                      {motivoObservacionCarga ||
                        asignacionActiva?.motivo_observacion ||
                        'La solicitud presenta observaciones en las cantidades.'}
                      &quot;
                    </Text>

                    <Button
                      title="Corregir y Reenviar Solicitud de Carga"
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
                      <Text style={styles.badgeRechazadaTextoInv}>
                        Solicitud de Carga Rechazada
                      </Text>
                    </View>

                    <Text style={styles.motivoRechazadaTextoInv}>
                      &quot;
                      {motivoRechazoCarga ||
                        asignacionActiva?.motivo_rechazo ||
                        'La solicitud fue rechazada por el supervisor de almacén.'}
                      &quot;
                    </Text>

                    <Button
                      title="Nueva Solicitud de Carga"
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
                      Inventario habilitado para repartos y cobranzas
                    </Text>
                    <Badge text="APROBADO" variant="APROBADO" />
                  </View>
                ) : (
                  <Button
                    title="Solicitar Carga / Stock a Almacén"
                    icon={Package}
                    variant="outline"
                    size="md"
                    onPress={() => setModalCargaVisible(true)}
                    style={{ marginTop: 4 }}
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
    kpiTotalRendirCard: {
      padding: 14,
      borderWidth: 1.5,
      borderColor: theme.primary,
      marginBottom: 0,
    },
    kpiTotalRendirHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 4,
    },
    kpiTotalRendirTitulo: {
      color: theme.primaryText,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.5,
    },
    kpiTotalRendirMonto: {
      color: theme.text,
      fontSize: 24,
      fontWeight: '900',
      fontVariant: ['tabular-nums'],
      marginVertical: 4,
    },
    desgloseRendirBox: {
      marginTop: 8,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: theme.border,
      gap: 4,
    },
    desgloseRendirRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    desgloseRendirLabel: {
      color: theme.textMuted,
      fontSize: 11.5,
      fontWeight: '500',
    },
    desgloseRendirValor: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    revalCard: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 4,
      padding: 12,
      borderWidth: 1,
      gap: 10,
    },
    revalCardUp: {
      backgroundColor: theme.successLight,
      borderColor: theme.successBorder,
    },
    revalCardDown: {
      backgroundColor: theme.dangerLight,
      borderColor: theme.dangerBorder,
    },
    revalIconWrapper: {
      padding: 6,
      borderRadius: 4,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
    },
    revalTitle: {
      color: theme.text,
      fontSize: 13,
      fontWeight: '700',
    },
    revalDesc: {
      color: theme.textSecondary,
      fontSize: 11.5,
      marginTop: 2,
      lineHeight: 16,
    },
    cardItem: {
      padding: 14,
      marginBottom: 10,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    iconProducto: {
      backgroundColor: theme.primaryLight,
      borderWidth: 1,
      borderColor: theme.primaryBorder,
      padding: 8,
      borderRadius: 4,
    },
    nombreProducto: {
      color: theme.text,
      fontSize: 14,
      fontWeight: '700',
    },
    subProducto: {
      color: theme.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    badgeSaldo: {
      backgroundColor: theme.infoLight,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 4,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: theme.infoBorder,
    },
    badgeSaldoNumero: {
      color: theme.primaryText,
      fontSize: 16,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    badgeSaldoLabel: {
      color: theme.info,
      fontSize: 9.5,
      fontWeight: '700',
    },
    metricasRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 4,
      padding: 8,
      marginTop: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    metricaMini: {
      alignItems: 'center',
      flex: 1,
    },
    metricaMiniLabel: {
      color: theme.textMuted,
      fontSize: 10,
      fontWeight: '600',
    },
    metricaMiniValor: {
      color: theme.text,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    bandeoBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.successLight,
      paddingHorizontal: 10,
      paddingVertical: 6,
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
    cardFooter: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 10,
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: theme.border,
    },
    footerLabel: {
      color: theme.textMuted,
      fontSize: 12,
    },
    footerMonto: {
      color: theme.primaryText,
      fontSize: 14,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    footerDif: {
      fontSize: 10.5,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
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
      marginBottom: 6,
    },
    badgeSolicitudTextoInv: {
      color: theme.success,
      fontSize: 12.5,
      fontWeight: '800',
      flex: 1,
    },
    solicitudInfoFilaInv: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 8,
    },
    solicitudSubInv: {
      color: theme.textMuted,
      fontSize: 11.5,
      fontWeight: '500',
    },
    resumenItemsInv: {
      backgroundColor: theme.surfaceSubtle,
      borderRadius: 4,
      borderWidth: 1,
      borderColor: theme.border,
      padding: 10,
      gap: 4,
      marginBottom: 10,
    },
    resumenItemsTituloInv: {
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '800',
      textTransform: 'uppercase',
      marginBottom: 2,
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
