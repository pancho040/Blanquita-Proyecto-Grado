import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { ModalShell } from '../../components/common/ModalShell';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { Button } from '../../components/common/Button';
import { Input } from '../../components/common/Input';
import { LogisticaApi } from '../../api/logisticaApi';
import { LocalDB } from '../../database/localDb';
import { useRuta } from '../../context/RutaContext';
import {
  Truck,
  Package,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Boxes,
} from 'lucide-react-native';

export const SolicitarCargaModal = ({
  visible,
  onClose,
  idAsignacion,
  inventarioRemanente: propRemanente = [],
  motivoObservacion: propMotivoObs = null,
  motivoRechazo: propMotivoRechazo = null,
  onSolicitudExitosa,
}) => {
  const colors = useThemeColors();
  const rutaCtx = useRuta?.() || {};
  const {
    solicitarCargaCamion,
    estadoRuta,
    estadoOperativo: estadoOpCtx,
    selloCarga,
    motivoObservacionCarga,
    motivoRechazoCarga,
  } = rutaCtx;
  const estadoOperativo = estadoOpCtx || estadoRuta;

  const motivoObservacionEfectivo = propMotivoObs || motivoObservacionCarga;
  const motivoRechazoEfectivo = propMotivoRechazo || motivoRechazoCarga;
  const esObservada = estadoOperativo === 'CARGA_OBSERVADA' || Boolean(motivoObservacionEfectivo);
  const esRechazada = estadoOperativo === 'CARGA_RECHAZADA' || Boolean(motivoRechazoEfectivo);

  const [usarRemanente, setUsarRemanente] = useState(false);
  const [cantidades, setCantidades] = useState({});
  const [observacion, setObservacion] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [remanenteCargado, setRemanenteCargado] = useState(propRemanente || []);

  useEffect(() => {
    let activo = true;
    async function cargarRemanente() {
      if (propRemanente && propRemanente.length > 0) {
        setRemanenteCargado(propRemanente);
        return;
      }
      try {
        const invApi = await LogisticaApi.obtenerMiInventarioCamion();
        if (activo && invApi && invApi.items && invApi.items.length > 0) {
          setRemanenteCargado(invApi.items);
          return;
        }
      } catch (_e) {}

      try {
        const invLocal = await LocalDB.obtenerInventarioCamion();
        if (activo && invLocal && invLocal.items && invLocal.items.length > 0) {
          setRemanenteCargado(invLocal.items);
        }
      } catch (_e) {}
    }

    if (visible) {
      cargarRemanente();
    }
    return () => {
      activo = false;
    };
  }, [visible, propRemanente]);

  useEffect(() => {
    if (visible && selloCarga) {
      if (selloCarga.usar_remanente) {
        setUsarRemanente(true);
      }
      if (selloCarga.items_solicitados && selloCarga.items_solicitados.length > 0) {
        const inicial = {};
        selloCarga.items_solicitados.forEach((it) => {
          const id = it.presentacion_id || it.IdPresentacion || it.id;
          inicial[id] = Number(it.cantidad_solicitada || it.cantidad || 0);
        });
        setCantidades(inicial);
      }
      if (selloCarga.observacion && !observacion) {
        setObservacion(selloCarga.observacion);
      }
    }
  }, [visible, selloCarga]);

  const itemsDisponibles = useMemo(() => {
    if (remanenteCargado && remanenteCargado.length > 0) {
      return remanenteCargado.map((it) => ({
        presentacion_id: it.presentacion_id || it.IdPresentacion || it.id,
        nombre: it.nombre_producto || it.nombre_presentacion || 'Producto',
        remanente: Number(it.cantidad_remanente || it.saldo_camion || it.stock_camion || 0),
        codigo: it.codigo_presentacion || '',
      }));
    }
    return [
      { presentacion_id: 1, nombre: 'Higiénico Blanquita Clásico 40m (Paq. x 40)', remanente: 0, codigo: 'HIG-CLA-40' },
      { presentacion_id: 2, nombre: 'Higiénico Blanquita Plus Doble Hoja (Paq. x 24)', remanente: 0, codigo: 'HIG-DHO-24' },
      { presentacion_id: 3, nombre: 'Servilleta Blanquita Mesa 100u (Caja x 20)', remanente: 0, codigo: 'SRV-MES-100' },
    ];
  }, [remanenteCargado]);

  const actualizarCantidad = (id, nuevaCantidad) => {
    setCantidades((prev) => ({
      ...prev,
      [id]: Math.max(0, Number(nuevaCantidad) || 0),
    }));
  };

  const totalBultosSolicitados = useMemo(() => {
    return Object.values(cantidades).reduce((sum, c) => sum + Number(c || 0), 0);
  }, [cantidades]);

  const handleEnviar = async () => {
    setErrorMsg(null);

    if (estadoOperativo === 'CARGA_SOLICITADA' && !esObservada && !esRechazada) {
      setErrorMsg('Ya existe una solicitud de carga enviada a Administración pendiente de aprobación.');
      return;
    }

    if (!usarRemanente && totalBultosSolicitados <= 0) {
      setErrorMsg('Selecciona al menos una cantidad a cargar o activa "Confirmar salida con stock remanente".');
      return;
    }

    setEnviando(true);
    try {
      const itemsPayload = Object.entries(cantidades)
        .filter(([, cant]) => Number(cant) > 0)
        .map(([id, cant]) => {
          const itemRef = itemsDisponibles.find(
            (it) => String(it.presentacion_id) === String(id)
          );
          return {
            presentacion_id: Number(id),
            cantidad_solicitada: Number(cant),
            nombre_producto: itemRef?.nombre || `Producto #${id}`,
          };
        });

      const remanenteArray = itemsDisponibles.map((it) => ({
        presentacion_id: Number(it.presentacion_id),
        nombre: it.nombre,
        cantidad_remanente: Number(it.remanente || 0),
      }));

      const payload = {
        id_asignacion: idAsignacion || 1,
        usar_remanente: usarRemanente,
        usarRemanente,
        observacion: observacion.trim(),
        items: itemsPayload,
        stock_remanente: remanenteArray,
        remanente_actual: remanenteArray,
      };

      let res;
      if (solicitarCargaCamion) {
        res = await solicitarCargaCamion(payload);
      } else {
        await LocalDB.guardarSelloSolicitudCarga(payload.id_asignacion, {
          estado_operativo: 'CARGA_SOLICITADA',
          fecha_solicitud: new Date().toISOString(),
          items_solicitados: itemsPayload,
          usar_remanente: usarRemanente,
          observacion: payload.observacion,
          stock_remanente: remanenteArray,
        });
        res = await LogisticaApi.solicitarCargaCamion(payload);
      }

      if (res.success || res.codigo === 'EXITO') {
        try {
          await LogisticaApi.emitirDocumentoSalidaCarga({
            id_asignacion: payload.id_asignacion,
            observacion: payload.observacion,
          });
        } catch (_docErr) {}

        onClose();
        if (onSolicitudExitosa) onSolicitudExitosa(res.data || payload);
        Alert.alert(
          'Solicitud de carga enviada a Administración',
          'Tu solicitud ha sido remitida con éxito. Espera la confirmación del encargado para iniciar tu ruta de reparto.',
          [{ text: 'Entendido' }]
        );
      } else {
        setErrorMsg(res.error || 'No se pudo enviar la solicitud de carga.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Error inesperado al conectar con el servidor.');
    } finally {
      setEnviando(false);
    }
  };

  const tituloModal = esObservada
    ? 'Corregir Solicitud de Carga'
    : esRechazada
    ? 'Nueva Solicitud de Carga'
    : 'Solicitar Carga a Almacén';

  return (
    <ModalShell
      visible={visible}
      onClose={onClose}
      title={tituloModal}
      subtitle="Habilitación de inventario para ruta"
      icon={Truck}
      keyboardAvoiding
      maxWidth={480}
      footer={
        <View style={styles.footerRow}>
          <Button
            title="Cancelar"
            variant="outline"
            size="md"
            onPress={onClose}
            style={{ flex: 1 }}
            disabled={enviando}
          />
          <Button
            title={
              enviando
                ? 'Enviando...'
                : esObservada
                ? 'Corregir y Reenviar'
                : esRechazada
                ? 'Enviar Nueva Solicitud'
                : estadoOperativo === 'CARGA_SOLICITADA'
                ? 'Solicitud ya enviada'
                : 'Enviar Solicitud'
            }
            icon={CheckCircle2}
            variant="primary"
            size="md"
            onPress={handleEnviar}
            loading={enviando}
            disabled={
              enviando ||
              (estadoOperativo === 'CARGA_SOLICITADA' && !esObservada && !esRechazada) ||
              (!usarRemanente && totalBultosSolicitados <= 0)
            }
            style={{ flex: 1.5 }}
          />
        </View>
      }
    >
      <ScrollView
        style={styles.scrollBody}
        contentContainerStyle={styles.scrollInner}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {errorMsg && (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <AlertCircle size={16} color={colors.danger} />
            <Text style={[styles.alertText, { color: colors.danger }]}>{errorMsg}</Text>
          </View>
        )}

        {esObservada && motivoObservacionEfectivo && (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.warningLight,
                borderColor: colors.warningBorder,
                alignItems: 'flex-start',
              },
            ]}
          >
            <AlertTriangle size={18} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.alertTitle, { color: colors.warning }]}>
                Solicitud Observada por Almacén:
              </Text>
              <Text style={[styles.alertQuote, { color: colors.text }]}>
                &quot;{motivoObservacionEfectivo}&quot;
              </Text>
              <Text style={[styles.alertSub, { color: colors.textSecondary }]}>
                Ajusta las cantidades solicitadas o aclara en las observaciones y reenvía.
              </Text>
            </View>
          </View>
        )}

        {esRechazada && motivoRechazoEfectivo && (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
                alignItems: 'flex-start',
              },
            ]}
          >
            <AlertCircle size={18} color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.alertTitle, { color: colors.danger }]}>
                Solicitud Previa Rechazada:
              </Text>
              <Text style={[styles.alertQuote, { color: colors.text }]}>
                &quot;{motivoRechazoEfectivo}&quot;
              </Text>
              <Text style={[styles.alertSub, { color: colors.textSecondary }]}>
                Genera una nueva solicitud con las cantidades correctas.
              </Text>
            </View>
          </View>
        )}

        {estadoOperativo === 'CARGA_SOLICITADA' && !esObservada && !esRechazada && (
          <View
            style={[
              styles.alertBox,
              {
                backgroundColor: colors.successLight,
                borderColor: colors.successBorder,
              },
            ]}
          >
            <CheckCircle2 size={16} color={colors.success} />
            <Text style={[styles.alertText, { color: colors.success }]}>
              Ya tienes una solicitud de carga enviada a Administración pendiente de aprobación.
            </Text>
          </View>
        )}

        {/* Opción 1: Usar Remanente */}
        <TouchableOpacity
          style={[
            styles.remanenteCard,
            {
              backgroundColor: usarRemanente ? colors.primaryLight : colors.surfaceSubtle,
              borderColor: usarRemanente ? colors.primaryDark : colors.border,
            },
          ]}
          onPress={() => setUsarRemanente(!usarRemanente)}
          activeOpacity={0.8}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: usarRemanente }}
          accessibilityLabel="Confirmar salida con stock remanente"
        >
          <View style={styles.remanenteHeader}>
            <Boxes size={20} color={usarRemanente ? colors.primaryText : colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.remanenteTitulo, { color: colors.text }]}>
                Confirmar salida con stock remanente
              </Text>
              <Text style={[styles.remanenteDesc, { color: colors.textMuted }]}>
                Opera con los bultos que ya tienes a bordo sin solicitar carga adicional a almacén.
              </Text>
            </View>
            <View
              style={[
                styles.checkBox,
                {
                  borderColor: usarRemanente ? colors.primaryDark : colors.borderStrong,
                  backgroundColor: usarRemanente
                    ? colors.isDark
                      ? colors.primary
                      : colors.primaryDark
                    : 'transparent',
                },
              ]}
            >
              {usarRemanente && <CheckCircle2 size={16} color="#FFFFFF" />}
            </View>
          </View>
        </TouchableOpacity>

        {/* Cabecera de productos */}
        <View style={styles.seccionHeader}>
          <Package size={16} color={colors.primaryText} />
          <Text style={[styles.seccionTitulo, { color: colors.textSecondary }]}>
            {usarRemanente
              ? 'Cantidades adicionales opcionales:'
              : 'Selecciona las cantidades a cargar:'}
          </Text>
        </View>

        {/* Lista con QuantityStepper accesible */}
        {itemsDisponibles.map((it) => {
          const cantActual = cantidades[it.presentacion_id] || 0;
          return (
            <View
              key={it.presentacion_id}
              style={[
                styles.itemRow,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: cantActual > 0 ? colors.primaryBorder : colors.border,
                },
              ]}
            >
              <View style={styles.itemInfo}>
                <Text style={[styles.itemNombre, { color: colors.text }]}>{it.nombre}</Text>
                {it.remanente > 0 && (
                  <Text style={[styles.itemRemanente, { color: colors.primaryText }]}>
                    Remanente a bordo: {it.remanente} bultos
                  </Text>
                )}
              </View>

              <QuantityStepper
                value={cantActual}
                min={0}
                step={1}
                fastStep={5}
                onChange={(val) => actualizarCantidad(it.presentacion_id, val)}
                accessibilityPrefix={it.nombre}
                style={styles.stepper}
              />
            </View>
          );
        })}

        <View style={{ marginTop: 10 }}>
          <Input
            label="Observación para el encargado de almacén (opcional)"
            value={observacion}
            onChangeText={setObservacion}
            placeholder="Ej: Carga habitual de la mañana, verificar precintos"
            multiline
            numberOfLines={2}
          />
        </View>

        <View
          style={[
            styles.resumenBox,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.resumenTexto, { color: colors.textSecondary }]}>
            Total adicional solicitado:{' '}
            <Text style={[styles.resumenNegrita, { color: colors.text }]}>
              {totalBultosSolicitados} bultos
            </Text>
          </Text>
          {usarRemanente && (
            <Text style={[styles.resumenSub, { color: colors.primaryText }]}>
              + Stock remanente en camión confirmado
            </Text>
          )}
        </View>
      </ScrollView>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  scrollBody: {
    maxHeight: 440,
  },
  scrollInner: {
    padding: 14,
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
    marginBottom: 10,
    gap: 8,
  },
  alertText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  alertTitle: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  alertQuote: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
    fontStyle: 'italic',
  },
  alertSub: {
    fontSize: 11,
    marginTop: 4,
  },
  remanenteCard: {
    borderRadius: 4,
    borderWidth: 1,
    padding: 12,
    marginBottom: 12,
  },
  remanenteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  remanenteTitulo: {
    fontSize: 13,
    fontWeight: '700',
  },
  remanenteDesc: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  checkBox: {
    width: 24,
    height: 24,
    borderRadius: 4,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seccionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 8,
  },
  seccionTitulo: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  itemRow: {
    borderRadius: 4,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    gap: 8,
  },
  itemInfo: {
    flex: 1,
  },
  itemNombre: {
    fontSize: 13,
    fontWeight: '700',
  },
  itemRemanente: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  stepper: {
    justifyContent: 'flex-end',
  },
  resumenBox: {
    borderRadius: 4,
    borderWidth: 1,
    padding: 10,
    marginTop: 4,
    alignItems: 'center',
  },
  resumenTexto: {
    fontSize: 12.5,
  },
  resumenNegrita: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  resumenSub: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 2,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
  },
});

export default SolicitarCargaModal;
