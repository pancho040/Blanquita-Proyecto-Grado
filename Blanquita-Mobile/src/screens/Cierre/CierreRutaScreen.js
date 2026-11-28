import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
} from 'react-native';
import { useThemeColors } from '../../context/ThemeContext';
import { useRuta } from '../../context/RutaContext';
import { useNetwork } from '../../context/NetworkContext';
import { ScreenShell } from '../../components/common/ScreenShell';
import { Card } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { SignaturePad } from '../../components/common/SignaturePad';
import { SyncQueue } from '../../database/syncQueue';
import { LogisticaApi } from '../../api/logisticaApi';
import {
  Banknote,
  CheckCircle2,
  AlertTriangle,
  FileCheck2,
  Package,
  Truck,
  ShieldCheck,
  Lock,
} from 'lucide-react-native';

export const CierreRutaScreen = () => {
  const colors = useThemeColors();
  const { metricas } = useRuta();
  const { isOnline } = useNetwork();

  const [pendientesCola, setPendientesCola] = useState(0);

  const [efectivoEntregado, setEfectivoEntregado] = useState(
    Number(metricas?.total_efectivo || 0).toFixed(2)
  );
  const [qrReportado, setQrReportado] = useState(
    Number(metricas?.total_qr || 0).toFixed(2)
  );
  const [transfReportada, setTransfReportada] = useState('0.00');
  const [creditoReportado, setCreditoReportado] = useState('0.00');

  const [sobranteEnCamion, setSobranteEnCamion] = useState(true);
  const [valorSobranteReval, setValorSobranteReval] = useState(0);
  const [scrollEnabled, setScrollEnabled] = useState(true);

  const totalIngresado = useMemo(() => {
    const ef = parseFloat(efectivoEntregado) || 0;
    const qr = parseFloat(qrReportado) || 0;
    const tr = parseFloat(transfReportada) || 0;
    const cr = parseFloat(creditoReportado) || 0;
    return ef + qr + tr + cr;
  }, [efectivoEntregado, qrReportado, transfReportada, creditoReportado]);

  const totalEsperado = useMemo(() => {
    return Number(metricas?.total_recaudado || 0) + (parseFloat(creditoReportado) || 0);
  }, [metricas, creditoReportado]);

  const descuadre = totalIngresado - totalEsperado;

  const [inventarioCamion, setInventarioCamion] = useState([]);
  const [devoluciones, setDevoluciones] = useState({});
  const [mermas, setMermas] = useState({});
  const [motivosMerma, setMotivosMerma] = useState({});

  const [firmaChofer, setFirmaChofer] = useState(null);
  const [observaciones, setObservaciones] = useState('');

  useEffect(() => {
    let activo = true;
    async function verificarColaYStock() {
      const cant = await SyncQueue.contarPendientes();
      if (activo) setPendientesCola(cant);

      try {
        const inv = await LogisticaApi.obtenerMiInventarioCamion();
        if (activo && inv?.items) {
          setInventarioCamion(inv.items);
          setValorSobranteReval(
            Number(inv?.valor_total_revalorizado_bs || inv?.valor_total_camion_bs || 0)
          );
          const devMap = {};
          const merMap = {};
          const motMap = {};
          inv.items.forEach((it) => {
            devMap[it.presentacion_id] = '0';
            merMap[it.presentacion_id] = '0';
            motMap[it.presentacion_id] = 'Empaque roto en traslado';
          });
          setDevoluciones(devMap);
          setMermas(merMap);
          setMotivosMerma(motMap);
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

  const handleCerrarTurno = () => {
    Alert.alert(
      'Cierre a cargo de Administración',
      'El cierre de ruta lo realiza Administración una vez revisadas tus entregas y cobros.'
    );
  };

  return (
    <ScreenShell
      title="Cierre de Turno"
      subtitle="Arqueo y Cuadre de Camión"
      keyboardAvoiding
    >
      <ScrollView
        scrollEnabled={scrollEnabled}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Aviso de gobernanza */}
        <View
          style={[
            styles.avisoAdminBox,
            {
              backgroundColor: colors.infoLight,
              borderColor: colors.infoBorder,
            },
          ]}
        >
          <View
            style={[
              styles.avisoAdminIconCircle,
              {
                backgroundColor: colors.surface,
                borderColor: colors.infoBorder,
              },
            ]}
          >
            <ShieldCheck size={24} color={colors.primaryText} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.avisoAdminTitulo, { color: colors.info }]}>
              Cierre y Liquidación Centralizada
            </Text>
            <Text style={[styles.avisoAdminTexto, { color: colors.text }]}>
              El cierre de ruta lo realiza Administración una vez revisadas tus entregas y cobros.
            </Text>
            <Text style={[styles.avisoAdminSubtexto, { color: colors.textSecondary }]}>
              Esta pantalla es tu arqueo de control para conciliar valores en ventanilla y verificar que no existan discrepancias antes de entregar caja.
            </Text>
          </View>
        </View>

        {(!isOnline || pendientesCola > 0) && (
          <View
            style={[
              styles.bloqueoAlertaBox,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <AlertTriangle size={20} color={colors.danger} />
            <View style={styles.bloqueoInfo}>
              <Text style={[styles.bloqueoTitulo, { color: colors.danger }]}>
                Cierre Bloqueado
              </Text>
              <Text style={[styles.bloqueoMensaje, { color: colors.textSecondary }]}>
                {!isOnline
                  ? '• Se requiere conexión activa a internet.'
                  : `• Hay ${pendientesCola} operación(es) pendiente(s) de sincronizar en cola.`}
              </Text>
            </View>
          </View>
        )}

        {/* 1. Arqueo Financiero */}
        <Card title="Arqueo Financiero" icon={Banknote} style={styles.cardSection}>
          <Input
            label="Efectivo en caja (Bs.) *"
            value={efectivoEntregado}
            onChangeText={setEfectivoEntregado}
            keyboardType="numeric"
            isNumeric
          />
          <Input
            label="Cobros QR (Bs.) *"
            value={qrReportado}
            onChangeText={setQrReportado}
            keyboardType="numeric"
            isNumeric
          />
          <Input
            label="Transferencias (Bs.)"
            value={transfReportada}
            onChangeText={setTransfReportada}
            keyboardType="numeric"
            isNumeric
          />
          <Input
            label="Créditos (Bs.)"
            value={creditoReportado}
            onChangeText={setCreditoReportado}
            keyboardType="numeric"
            isNumeric
          />

          <View
            style={[
              styles.arqueoResumenBox,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.arqueoTotalesRow}>
              <Text style={[styles.arqueoTotalesLabel, { color: colors.textSecondary }]}>
                Total Declarado:
              </Text>
              <Text style={[styles.arqueoTotalesValor, { color: colors.text }]}>
                Bs. {totalIngresado.toFixed(2)}
              </Text>
            </View>

            {Math.abs(descuadre) < 0.05 ? (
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
                  Cuadrado (Esperado: Bs. {totalEsperado.toFixed(2)})
                </Text>
              </View>
            ) : descuadre < -0.05 ? (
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
                  Faltan Bs. {Math.abs(descuadre).toFixed(2)} (Esperado: Bs. {totalEsperado.toFixed(2)})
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
                  Sobran Bs. {descuadre.toFixed(2)} (Esperado: Bs. {totalEsperado.toFixed(2)})
                </Text>
              </View>
            )}
          </View>
        </Card>

        {/* 2. Cuadre Físico de Camión */}
        <Card title="Cuadre de Camión" icon={Package} style={styles.cardSection}>
          <TouchableOpacity
            style={[
              styles.toggleSobranteBox,
              {
                backgroundColor: sobranteEnCamion ? colors.primaryLight : colors.surfaceSubtle,
                borderColor: sobranteEnCamion ? colors.primaryDark : colors.border,
              },
            ]}
            onPress={() => setSobranteEnCamion(!sobranteEnCamion)}
            activeOpacity={0.8}
            accessibilityRole="switch"
            accessibilityState={{ checked: sobranteEnCamion }}
            accessibilityLabel="Sobrante permanece en camión"
          >
            <View style={styles.toggleRow}>
              <Truck size={18} color={sobranteEnCamion ? colors.primaryText : colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.toggleTitulo, { color: colors.text }]}>
                  Sobrante permanece en camión
                </Text>
                <Text style={[styles.toggleSub, { color: colors.textSecondary }]}>
                  {sobranteEnCamion
                    ? `Pasa a la jornada siguiente (Bs. ${valorSobranteReval.toFixed(2)})`
                    : 'Se descarga físicamente al almacén'}
                </Text>
              </View>
              <View
                style={[
                  styles.switchTrack,
                  {
                    backgroundColor: sobranteEnCamion
                      ? colors.isDark
                        ? colors.primary
                        : colors.primaryDark
                      : colors.borderStrong,
                  },
                ]}
              >
                <View style={[styles.switchThumb, sobranteEnCamion && styles.switchThumbOn]} />
              </View>
            </View>
          </TouchableOpacity>

          {inventarioCamion.map((it) => (
            <View
              key={it.presentacion_id}
              style={[styles.itemCuadreBox, { borderBottomColor: colors.border }]}
            >
              <View style={styles.itemCuadreHeader}>
                <Text style={[styles.itemCuadreNombre, { color: colors.text }]}>
                  {it.nombre_producto}
                </Text>
                <Text style={[styles.itemCuadreRem, { color: colors.primaryText }]}>
                  Remanente: {it.cantidad_remanente}
                </Text>
              </View>

              <View style={styles.inputsRow}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Devueltos"
                    value={devoluciones[it.presentacion_id] || '0'}
                    onChangeText={(val) =>
                      setDevoluciones((prev) => ({ ...prev, [it.presentacion_id]: val }))
                    }
                    keyboardType="numeric"
                    isNumeric
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="Mermas"
                    value={mermas[it.presentacion_id] || '0'}
                    onChangeText={(val) =>
                      setMermas((prev) => ({ ...prev, [it.presentacion_id]: val }))
                    }
                    keyboardType="numeric"
                    isNumeric
                  />
                </View>
              </View>

              {parseFloat(mermas[it.presentacion_id]) > 0 && (
                <Input
                  label="Motivo de merma *"
                  value={motivosMerma[it.presentacion_id] || ''}
                  onChangeText={(val) =>
                    setMotivosMerma((prev) => ({ ...prev, [it.presentacion_id]: val }))
                  }
                  placeholder="Ej: Empaque roto en transporte"
                />
              )}
            </View>
          ))}
        </Card>

        {/* 3. Firma de Conformidad */}
        <Card title="Firma de Conformidad *" icon={FileCheck2} style={styles.cardSection}>
          <Text style={[styles.desc, { color: colors.textSecondary }]}>
            Certifico que el arqueo y conteo de bultos son conformes.
          </Text>
          <SignaturePad
            onSign={(firmaSvg) => setFirmaChofer(firmaSvg)}
            onDrawingChange={(drawing) => setScrollEnabled(!drawing)}
            title="Firmar Liquidación de Turno"
            height={160}
          />
          {firmaChofer && (
            <Text style={[styles.firmaOk, { color: colors.success }]}>
              Firma digital de conformidad registrada
            </Text>
          )}
        </Card>

        <Card title="Observaciones Generales" style={styles.cardSection}>
          <Input
            value={observaciones}
            onChangeText={setObservaciones}
            placeholder="Ej: Cierre de jornada normal, camión guardado en garage"
            multiline
            numberOfLines={2}
          />
        </Card>

        {/* Tarjeta de Control: Cierre Reservado a Administración */}
        <Card style={styles.cierreAdminCard}>
          <View style={styles.cierreAdminHeader}>
            <Lock size={18} color={colors.primaryText} />
            <Text style={[styles.cierreAdminTitulo, { color: colors.text }]}>
              Cierre Exclusivo por Administración
            </Text>
          </View>
          <Text style={[styles.cierreAdminDesc, { color: colors.textSecondary }]}>
            El cierre de ruta lo realiza Administración una vez revisadas tus entregas y cobros. Entrega tus valores y comprobantes en ventanilla de tesorería para que el encargado finalice formalmente tu turno en Web.
          </Text>
          <Button
            title="Cierre a cargo de Administración"
            icon={Lock}
            variant="outline"
            size="large"
            disabled
            onPress={handleCerrarTurno}
            style={styles.btnCierreDeshabilitado}
          />
        </Card>
      </ScrollView>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: 14,
    paddingBottom: 40,
  },
  bloqueoAlertaBox: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    marginBottom: 14,
    gap: 10,
    alignItems: 'flex-start',
  },
  bloqueoInfo: {
    flex: 1,
  },
  bloqueoTitulo: {
    fontSize: 13,
    fontWeight: '700',
  },
  bloqueoMensaje: {
    fontSize: 12,
    marginTop: 2,
  },
  cardSection: {
    marginBottom: 14,
  },
  desc: {
    fontSize: 12,
    marginBottom: 10,
  },
  itemCuadreBox: {
    borderBottomWidth: 1,
    paddingVertical: 10,
  },
  itemCuadreHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  itemCuadreNombre: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  itemCuadreRem: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  inputsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  firmaOk: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
  },
  arqueoResumenBox: {
    borderRadius: 4,
    borderWidth: 1,
    padding: 10,
    marginTop: 8,
    gap: 8,
  },
  arqueoTotalesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  arqueoTotalesLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  arqueoTotalesValor: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  badgeCuadre: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 4,
    gap: 6,
  },
  badgeCuadreText: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
    fontVariant: ['tabular-nums'],
  },
  toggleSobranteBox: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    marginBottom: 8,
    minHeight: 56,
    justifyContent: 'center',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toggleTitulo: {
    fontSize: 13,
    fontWeight: '700',
  },
  toggleSub: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  switchTrack: {
    width: 40,
    height: 24,
    borderRadius: 12,
    padding: 2,
    justifyContent: 'center',
  },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  avisoAdminBox: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    marginBottom: 14,
    gap: 12,
    alignItems: 'flex-start',
  },
  avisoAdminIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avisoAdminTitulo: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  avisoAdminTexto: {
    fontSize: 12.5,
    fontWeight: '700',
    marginTop: 3,
    lineHeight: 17,
  },
  avisoAdminSubtexto: {
    fontSize: 11.5,
    marginTop: 4,
    lineHeight: 16,
  },
  cierreAdminCard: {
    marginTop: 4,
    marginBottom: 24,
    gap: 10,
  },
  cierreAdminHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cierreAdminTitulo: {
    fontSize: 14,
    fontWeight: '800',
  },
  cierreAdminDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  btnCierreDeshabilitado: {
    marginTop: 4,
    opacity: 0.7,
  },
});

export default CierreRutaScreen;
