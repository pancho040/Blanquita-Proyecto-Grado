import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
  Image,
} from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { ScreenShell } from "../../components/common/ScreenShell";
import { ModalShell } from "../../components/common/ModalShell";
import { Card } from "../../components/common/Card";
import { Badge } from "../../components/common/Badge";
import { Button } from "../../components/common/Button";
import { KpiStrip } from "../../components/common/KpiStrip";
import { EmptyState } from "../../components/common/EmptyState";
import { LoadingState } from "../../components/common/LoadingState";
import { ClientesApi } from "../../api/clientesApi";
import { SyncQueue } from "../../database/syncQueue";
import { LocalDB } from "../../database/localDb";
import { syncService } from "../../services/syncService";
import { useNetwork } from "../../context/NetworkContext";
import { formatearEtiquetaMetodoPago } from "../../utils/paymentValidator";
import { formatearHoraBolivia, formatearFechaHoraBolivia } from "../../utils/fechas";
import {
  PackageCheck,
  DollarSign,
  Clock,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  FileText,
  XCircle,
  Calendar,
  ChevronRight,
  CreditCard,
  Receipt,
} from "lucide-react-native";

export const HistorialRutaScreen = () => {
  const colors = useThemeColors();
  const { isOnline } = useNetwork();
  const [cargando, setCargando] = useState(false);
  const [operaciones, setOperaciones] = useState([]);
  const [filtroSeleccionado, setFiltroSeleccionado] = useState("TODOS");
  const [seccionActiva, setSeccionActiva] = useState("HOY");
  const [jornadas, setJornadas] = useState([]);
  const [cargandoJornadas, setCargandoJornadas] = useState(false);
  const [jornadaSeleccionada, setJornadaSeleccionada] = useState(null);
  const [detalleJornada, setDetalleJornada] = useState(null);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [modalDetalleVisible, setModalDetalleVisible] = useState(false);
  const [operacionSeleccionada, setOperacionSeleccionada] = useState(null);

  const cargarJornadas = useCallback(async () => {
    setCargandoJornadas(true);
    try {
      const res = await ClientesApi.obtenerHistorialJornadas();
      if (res.success && Array.isArray(res.jornadas)) {
        setJornadas(res.jornadas);
      }
    } catch (_err) {
      console.log("[HistorialRutaScreen] Error cargando jornadas:", _err.message);
    } finally {
      setCargandoJornadas(false);
    }
  }, []);

  const verDetalleJornada = async (jornada) => {
    setJornadaSeleccionada(jornada);
    setModalDetalleVisible(true);
    setCargandoDetalle(true);
    try {
      const res = await ClientesApi.obtenerDetalleJornadaHistorial(jornada.fecha);
      if (res.success && res.detalle) {
        setDetalleJornada(res.detalle);
      } else {
        setDetalleJornada(null);
      }
    } catch (_e) {
      setDetalleJornada(null);
    } finally {
      setCargandoDetalle(false);
    }
  };

  const cargarHistorial = useCallback(async () => {
    setCargando(true);
    try {
      const listaUnificada = [];
      const clavesVistas = new Set();

      const colaOffline = await SyncQueue.obtenerCola();
      colaOffline.forEach((item, idx) => {
        if (item.tipo === "ALTA_CLIENTE" || item.tipo === "NUEVO_CLIENTE") {
          return;
        }
        if (item.tipo === "CLIENTE_EN_RUTA") {
          if (item.payload?.modalidad !== "ENTREGA_INMEDIATA" || !item.payload?.entrega_con_cobro) {
            return;
          }
        }
        if (item.tipo === "PING_GPS" || item.tipo === "CIERRE_RUTA") {
          return;
        }

        const monto = Number(
          item.payload?.cobro?.monto_total ||
            item.payload?.entrega_con_cobro?.cobro?.monto_total ||
            item.payload?.monto_total ||
            item.payload?.monto ||
            0
        );

        const clienteNombre =
          item.payload?.datos_cliente?.razon_social ||
          item.payload?.recibido_por ||
          item.payload?.cliente ||
          item.payload?.nombreCliente ||
          "Cliente en Ruta";

        const tipoOp = item.tipo === "COBRO" ? "COBRO" : "ENTREGA";

        const pagosPayload =
          item.payload?.cobro?.pagos ||
          item.payload?.entrega_con_cobro?.cobro?.pagos ||
          item.payload?.pagos ||
          [];
        const metodo =
          pagosPayload.length > 1
            ? "MIXTO"
            : pagosPayload[0]?.metodo || item.payload?.metodoPago || "EFECTIVO";
        const creditoPayload =
          item.payload?.cobro?.credito ||
          item.payload?.entrega_con_cobro?.cobro?.credito ||
          item.payload?.credito ||
          null;
        const itemsEntregados =
          item.payload?.items_entregados ||
          item.payload?.entrega_con_cobro?.items_entregados ||
          item.payload?.productos ||
          [];
        const comprobanteUri =
          pagosPayload.find((p) => p.foto_uri || p.comprobante_url)?.foto_uri ||
          pagosPayload.find((p) => p.foto_uri || p.comprobante_url)?.comprobante_url ||
          item.payload?.foto_uri ||
          null;

        const idOp = `offline_${item.id || item.idempotencyKey || idx}`;
        clavesVistas.add(String(item.idempotencyKey || item.id || idx));

        listaUnificada.push({
          id: idOp,
          id_operacion: item.id,
          tipo: tipoOp,
          cliente: clienteNombre,
          monto: isNaN(monto) ? 0 : monto,
          estado_revision_web: "PENDIENTE_ENVIAR",
          observacion_revision: item.esErrorPermanente ? item.ultimoError : null,
          observacion: item.payload?.observaciones || item.payload?.observacion || null,
          fecha: item.fechaCreacion || item.fecha || new Date().toISOString(),
          esOffline: true,
          metodoPago: metodo,
          pagos: pagosPayload,
          credito: creditoPayload,
          items: itemsEntregados,
          comprobanteUri,
          numeroNota: item.payload?.numeroNota || item.payload?.numeroRecibo || null,
        });
      });

      if (isOnline) {
        try {
          const res = await ClientesApi.obtenerResumenSincronizacion();
          if (res.success && res.data) {
            try {
              await syncService.procesarResumenSincronizacion(res.data);
            } catch (_eSync) {}

            const listaServidor =
              res.data.historial_operaciones_hoy || res.data.historial || [];

            if (Array.isArray(listaServidor)) {
              listaServidor.forEach((opServidor, idx) => {
                const idServidor = String(
                  opServidor.id || opServidor.id_operacion || `srv-${idx}`
                );
                if (!clavesVistas.has(idServidor)) {
                  clavesVistas.add(idServidor);

                  const estRaw = String(
                    opServidor.estado_revision_web ||
                      opServidor.estado_revision ||
                      "PENDIENTE"
                  ).toUpperCase();

                  let estadoFinal = "PENDIENTE_REVISION_WEB";
                  if (estRaw === "APROBADO") estadoFinal = "APROBADO";
                  else if (estRaw === "OBSERVADO") estadoFinal = "OBSERVADO";
                  else if (estRaw === "RECHAZADO") estadoFinal = "RECHAZADO";

                  listaUnificada.push({
                    id: `server_${idServidor}`,
                    id_operacion: opServidor.id || opServidor.id_operacion,
                    tipo: String(opServidor.tipo || "ENTREGA").toUpperCase(),
                    cliente:
                      opServidor.cliente ||
                      opServidor.nombre_cliente ||
                      "Cliente en Ruta",
                    monto: Number(opServidor.monto || opServidor.monto_total || 0),
                    estado_revision_web: estadoFinal,
                    observacion_revision:
                      opServidor.observacion_revision ||
                      opServidor.observacion ||
                      null,
                    observacion:
                      opServidor.observaciones ||
                      opServidor.observacion ||
                      null,
                    fecha:
                      opServidor.fecha_hora ||
                      opServidor.fecha ||
                      opServidor.fecha_creacion ||
                      new Date().toISOString(),
                    esOffline: false,
                    metodoPago: opServidor.metodo_pago || "EFECTIVO",
                    pagos: opServidor.pagos || [],
                    credito: opServidor.credito || opServidor.plan_pago || null,
                    items: opServidor.items || opServidor.items_entregados || [],
                    comprobanteUri:
                      opServidor.comprobante_url ||
                      opServidor.url_comprobante ||
                      opServidor.foto_comprobante ||
                      null,
                    numeroNota:
                      opServidor.referencia ||
                      opServidor.numero_nota ||
                      opServidor.numero_recibo ||
                      (opServidor.id ? `#${opServidor.id}` : null),
                  });
                }
              });
            }
          }
        } catch (_errServidor) {
          console.log(
            "[HistorialRutaScreen] Fallo consultando historial en backend:",
            _errServidor.message
          );
        }
      }

      try {
        const ruta = await LocalDB.obtenerRutaActiva();
        if (ruta && Array.isArray(ruta.paradas)) {
          ruta.paradas.forEach((p) => {
            const estado = String(p.estado || p.Estado || "").toUpperCase();
            if (estado === "ENTREGADO" || Boolean(p.cobro)) {
              const idParada = String(p.id || p.IdPuntoVenta || "");
              if (idParada && !clavesVistas.has(idParada)) {
                clavesVistas.add(idParada);
                const monto = Number(
                  p.datosOperacion?.monto_total ||
                    p.datosOperacion?.cobro?.monto_total ||
                    p.cobro?.monto ||
                    p.pedido?.monto_total ||
                    0
                );
                const pagosLocal =
                  p.entrega?.cobro?.pagos ||
                  p.datosOperacion?.cobro?.pagos ||
                  p.cobro?.pagos ||
                  [];
                const metodoLocal =
                  pagosLocal.length > 1
                    ? "MIXTO"
                    : pagosLocal[0]?.metodo || p.cobro?.metodoPago || "EFECTIVO";
                listaUnificada.push({
                  id: `local_${idParada}`,
                  id_operacion: idParada,
                  tipo: p.cobro && !p.entrega ? "COBRO" : "ENTREGA",
                  cliente: p.cliente?.razon_social || p.NombreCliente || "Cliente Ruta",
                  monto: isNaN(monto) ? 0 : monto,
                  estado_revision_web: "PENDIENTE_REVISION_WEB",
                  observacion_revision: null,
                  observacion:
                    p.entrega?.observaciones ||
                    p.datosOperacion?.observaciones ||
                    p.cobro?.observacion ||
                    null,
                  fecha:
                    p.entrega?.fechaHoraEntrega ||
                    p.datosOperacion?.fechaHora ||
                    p.fechaAtencion ||
                    new Date().toISOString(),
                  esOffline: false,
                  metodoPago: metodoLocal,
                  pagos: pagosLocal,
                  credito: p.entrega?.cobro?.credito || p.datosOperacion?.cobro?.credito || null,
                  items:
                    p.entrega?.items_entregados ||
                    p.datosOperacion?.items_entregados ||
                    p.pedido?.items ||
                    [],
                  comprobanteUri:
                    pagosLocal.find((pg) => pg.foto_uri)?.foto_uri || null,
                  numeroNota:
                    p.entrega?.numeroNota ||
                    p.datosOperacion?.numeroNota ||
                    p.cobro?.numeroRecibo ||
                    null,
                });
              }
            }
          });
        }
      } catch (_errLocal) {}

      listaUnificada.sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());
      setOperaciones(listaUnificada);
    } finally {
      setCargando(false);
    }
  }, [isOnline]);

  useEffect(() => {
    if (seccionActiva === "HOY") {
      cargarHistorial();
    } else {
      cargarJornadas();
    }
  }, [seccionActiva, cargarHistorial, cargarJornadas]);

  const metricas = useMemo(() => {
    let recaudado = 0;
    let aprobadas = 0;
    let pendientesWeb = 0;
    let pendientesEnviar = 0;
    let observadas = 0;

    operaciones.forEach((op) => {
      recaudado += Number(op.monto || 0);
      const est = op.estado_revision_web;
      if (est === "APROBADO") aprobadas++;
      else if (est === "OBSERVADO" || est === "RECHAZADO") observadas++;
      else if (est === "PENDIENTE_ENVIAR") pendientesEnviar++;
      else pendientesWeb++;
    });

    return {
      totalOperaciones: operaciones.length,
      totalRecaudado: recaudado,
      aprobadas,
      pendientesWeb,
      pendientesEnviar,
      observadas,
    };
  }, [operaciones]);

  const operacionesFiltradas = useMemo(() => {
    if (filtroSeleccionado === "TODOS") return operaciones;
    if (filtroSeleccionado === "APROBADO") {
      return operaciones.filter((o) => o.estado_revision_web === "APROBADO");
    }
    if (filtroSeleccionado === "EN_REVISION") {
      return operaciones.filter(
        (o) =>
          o.estado_revision_web === "PENDIENTE" ||
          o.estado_revision_web === "PENDIENTE_REVISION_WEB"
      );
    }
    if (filtroSeleccionado === "EN_COLA") {
      return operaciones.filter((o) => o.estado_revision_web === "PENDIENTE_ENVIAR");
    }
    if (filtroSeleccionado === "PENDIENTE") {
      return operaciones.filter(
        (o) =>
          o.estado_revision_web === "PENDIENTE" ||
          o.estado_revision_web === "PENDIENTE_REVISION_WEB" ||
          o.estado_revision_web === "PENDIENTE_ENVIAR"
      );
    }
    if (filtroSeleccionado === "OBSERVADO") {
      return operaciones.filter(
        (o) => o.estado_revision_web === "OBSERVADO" || o.estado_revision_web === "RECHAZADO"
      );
    }
    return operaciones;
  }, [operaciones, filtroSeleccionado]);

  const renderBadgeEstado = (estado) => {
    switch (estado) {
      case "PENDIENTE_ENVIAR":
        return <Badge text="En cola" variant="warning" icon={WifiOff} />;
      case "PENDIENTE":
      case "PENDIENTE_REVISION_WEB":
        return <Badge text="En revisión" variant="info" icon={Clock} />;
      case "APROBADO":
        return <Badge text="Aprobado" variant="APROBADO" icon={CheckCircle2} />;
      case "OBSERVADO":
        return <Badge text="Observado" variant="OBSERVADO" icon={AlertTriangle} />;
      case "RECHAZADO":
        return <Badge text="Rechazado" variant="RECHAZADO" icon={XCircle} />;
      default:
        return <Badge text="En revisión" variant="info" icon={Clock} />;
    }
  };

  const renderItem = ({ item }) => {
    const esObservadoORechazado =
      item.estado_revision_web === "OBSERVADO" || item.estado_revision_web === "RECHAZADO";

    const horaFormateada = formatearHoraBolivia(item.fecha);
    const metodoEtiqueta = formatearEtiquetaMetodoPago(item.metodoPago);

    return (
      <Card
        onPress={() => setOperacionSeleccionada(item)}
        style={[
          styles.cardItem,
          esObservadoORechazado && {
            borderColor: colors.danger,
          },
        ]}
      >
        <View style={styles.cardHeaderRow}>
          <View style={styles.tipoIconRow}>
            <View
              style={[
                styles.iconWrap,
                {
                  backgroundColor:
                    item.tipo === "COBRO" ? colors.successLight : colors.primaryLight,
                  borderColor:
                    item.tipo === "COBRO" ? colors.successBorder : colors.primaryBorder,
                },
              ]}
            >
              {item.tipo === "COBRO" ? (
                <DollarSign size={16} color={colors.success} />
              ) : (
                <PackageCheck size={16} color={colors.primaryText} />
              )}
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={[styles.tipoTexto, { color: colors.text }]}>
                {item.tipo === "COBRO" ? "Cobro Recibido" : "Entrega de Producto"}
              </Text>
              <Text style={[styles.horaTexto, { color: colors.textMuted }]}>
                {horaFormateada} (BOT)
                {item.numeroNota ? ` • ${item.numeroNota}` : ""}
              </Text>
            </View>
          </View>

          {renderBadgeEstado(item.estado_revision_web)}
        </View>

        <View style={[styles.clienteMontoRow, { borderTopColor: colors.border }]}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={[styles.clienteNombre, { color: colors.text }]} numberOfLines={1}>
              {item.cliente}
            </Text>
            <Text style={[styles.metodoTexto, { color: colors.textMuted }]}>
              Método: {metodoEtiqueta}
              {item.credito && Number(item.credito.saldo || 0) > 0
                ? ` · Créd. Bs. ${Number(item.credito.saldo).toFixed(2)}`
                : ""}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Text style={[styles.montoNumero, { color: colors.primaryText }]}>
              Bs. {Number(item.monto || 0).toFixed(2)}
            </Text>
            <ChevronRight size={16} color={colors.textMuted} />
          </View>
        </View>

        {esObservadoORechazado && (
          <View
            style={[
              styles.observacionBox,
              {
                backgroundColor: colors.dangerLight,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <View style={styles.observacionHeader}>
              <AlertTriangle size={13} color={colors.danger} />
              <Text style={[styles.observacionTitulo, { color: colors.danger }]}>
                Observación del Encargado en Web:
              </Text>
            </View>
            <Text style={[styles.observacionTexto, { color: colors.textSecondary }]}>
              &quot;
              {item.observacion_revision ||
                "Operación observada por supervisor. Contactar a administración."}
              &quot;
            </Text>
          </View>
        )}

        {item.estado_revision_web === "PENDIENTE_ENVIAR" && (
          <Text style={[styles.colaAviso, { color: colors.warning }]}>
            Guardado seguro en memoria local. Se enviará en cuanto haya conexión a internet.
          </Text>
        )}
      </Card>
    );
  };

  const renderJornadaItem = ({ item }) => (
    <Card style={styles.jornadaCard} onPress={() => verDetalleJornada(item)}>
      <View style={styles.jornadaHeader}>
        <View
          style={[
            styles.jornadaIconBox,
            {
              backgroundColor: colors.primaryLight,
              borderColor: colors.primaryBorder,
            },
          ]}
        >
          <Calendar size={18} color={colors.primaryText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.jornadaFecha, { color: colors.text }]}>{item.fecha}</Text>
          <Text style={[styles.jornadaRuta, { color: colors.textSecondary }]} numberOfLines={1}>
            {item.nombre_ruta || item.ruta || "Ruta del Día"}
          </Text>
        </View>
        <ChevronRight size={18} color={colors.textMuted} />
      </View>

      <View style={[styles.jornadaDetallesRow, { borderTopColor: colors.border }]}>
        <View style={styles.jornadaStatCol}>
          <Text style={[styles.jornadaStatLabel, { color: colors.textMuted }]}>
            Paradas Atendidas
          </Text>
          <Text style={[styles.jornadaStatVal, { color: colors.text }]}>
            {item.paradas_atendidas ?? item.entregadas ?? 0}/
            {item.total_paradas ?? item.paradas ?? 0}
          </Text>
        </View>

        <View style={[styles.jornadaStatDivider, { backgroundColor: colors.border }]} />

        <View style={styles.jornadaStatCol}>
          <Text style={[styles.jornadaStatLabel, { color: colors.textMuted }]}>
            Total Cobrado
          </Text>
          <Text style={[styles.jornadaStatVal, { color: colors.success }]}>
            Bs. {Number(item.total_cobrado || item.cobrado || 0).toFixed(2)}
          </Text>
        </View>
      </View>
    </Card>
  );

  const activeBg = colors.isDark ? colors.primary : colors.primaryDark;

  return (
    <ScreenShell
      title="Historial de Ruta"
      subtitle={
        seccionActiva === "HOY"
          ? "Entregas y cobros con estado de revisión web"
          : "Jornadas anteriores por fecha (Solo Lectura)"
      }
      headerProps={{ showBackButton: true }}
    >
      {/* Selector Superior */}
      <View
        style={[
          styles.tabSelectorContainer,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <TouchableOpacity
          style={[
            styles.tabSelectorBtn,
            {
              backgroundColor: seccionActiva === "HOY" ? activeBg : colors.surfaceSubtle,
              borderColor: seccionActiva === "HOY" ? activeBg : colors.border,
            },
          ]}
          onPress={() => setSeccionActiva("HOY")}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityState={{ selected: seccionActiva === "HOY" }}
        >
          <Clock size={14} color={seccionActiva === "HOY" ? "#FFFFFF" : colors.textSecondary} />
          <Text
            style={[
              styles.tabSelectorText,
              { color: seccionActiva === "HOY" ? "#FFFFFF" : colors.textSecondary },
            ]}
          >
            Operaciones de Hoy
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabSelectorBtn,
            {
              backgroundColor: seccionActiva === "JORNADAS" ? activeBg : colors.surfaceSubtle,
              borderColor: seccionActiva === "JORNADAS" ? activeBg : colors.border,
            },
          ]}
          onPress={() => setSeccionActiva("JORNADAS")}
          activeOpacity={0.8}
          accessibilityRole="tab"
          accessibilityState={{ selected: seccionActiva === "JORNADAS" }}
        >
          <Calendar
            size={14}
            color={seccionActiva === "JORNADAS" ? "#FFFFFF" : colors.textSecondary}
          />
          <Text
            style={[
              styles.tabSelectorText,
              { color: seccionActiva === "JORNADAS" ? "#FFFFFF" : colors.textSecondary },
            ]}
          >
            Jornadas Anteriores
          </Text>
        </TouchableOpacity>
      </View>

      {seccionActiva === "HOY" ? (
        <>
          <View
            style={[
              styles.metricasPanel,
              {
                backgroundColor: colors.surface,
                borderBottomColor: colors.border,
              },
            ]}
          >
            <View style={styles.metricaTotalRow}>
              <Text style={[styles.metricaTotalLabel, { color: colors.textMuted }]}>
                Total registrado hoy
              </Text>
              <Text style={[styles.metricaTotalMonto, { color: colors.primaryText }]}>
                Bs. {metricas.totalRecaudado.toFixed(2)}
              </Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filtrosRow}
            >
              {[
                { id: "TODOS", label: `Todas (${metricas.totalOperaciones})` },
                { id: "APROBADO", label: `Aprobadas (${metricas.aprobadas})` },
                { id: "EN_REVISION", label: `En revisión (${metricas.pendientesWeb})` },
                { id: "EN_COLA", label: `En cola (${metricas.pendientesEnviar})` },
                { id: "OBSERVADO", label: `Observadas (${metricas.observadas})` },
              ].map((f) => {
                const activo = filtroSeleccionado === f.id;
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={[
                      styles.filtroBtn,
                      {
                        backgroundColor: activo ? activeBg : colors.surfaceSubtle,
                        borderColor: activo ? activeBg : colors.border,
                      },
                    ]}
                    onPress={() => setFiltroSeleccionado(f.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: activo }}
                  >
                    <Text
                      style={[
                        styles.filtroBtnText,
                        { color: activo ? "#FFFFFF" : colors.textSecondary },
                      ]}
                    >
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <FlatList
            data={operacionesFiltradas}
            keyExtractor={(item, idx) => String(item.id || `op-${idx}`)}
            renderItem={renderItem}
            ListEmptyComponent={
              <EmptyState
                icon={FileText}
                titulo="Sin operaciones registradas hoy"
                mensaje="Las entregas y cobros confirmados aparecerán aquí con su estado de validación web."
                textoBoton="Actualizar"
                onPressBoton={cargarHistorial}
              />
            }
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl
                refreshing={cargando}
                onRefresh={cargarHistorial}
                tintColor={colors.primary}
                colors={[colors.primary]}
              />
            }
          />
        </>
      ) : (
        <FlatList
          data={jornadas}
          keyExtractor={(item, idx) => String(item.fecha || item.id || `jornada-${idx}`)}
          renderItem={renderJornadaItem}
          ListEmptyComponent={
            <EmptyState
              icon={Calendar}
              titulo="Sin jornadas anteriores registradas"
              mensaje="Los cierres y hojas de ruta de días previos aparecerán aquí organizados por fecha."
              textoBoton="Actualizar"
              onPressBoton={cargarJornadas}
            />
          }
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={cargandoJornadas}
              onRefresh={cargarJornadas}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      )}

      {/* Modal Detalle de Jornada Histórica */}
      <ModalShell
        visible={modalDetalleVisible}
        onClose={() => setModalDetalleVisible(false)}
        title={`Jornada: ${jornadaSeleccionada?.fecha || ""}`}
        subtitle={detalleJornada?.nombre_ruta || jornadaSeleccionada?.nombre_ruta || "Ruta"}
        icon={Calendar}
        keyboardAvoiding={false}
      >
        {cargandoDetalle ? (
          <LoadingState mensaje="Cargando detalle de la jornada..." />
        ) : (
          <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyInner}>
            <KpiStrip
              items={[
                {
                  key: "paradas",
                  label: "Paradas Totales",
                  value: String(
                    detalleJornada?.paradas?.length || jornadaSeleccionada?.total_paradas || 0
                  ),
                },
                {
                  key: "cobrado",
                  label: "Total Cobrado",
                  value: `Bs. ${Number(
                    detalleJornada?.total_cobrado || jornadaSeleccionada?.total_cobrado || 0
                  ).toFixed(2)}`,
                  tone: "success",
                },
              ]}
              style={{ marginBottom: 14 }}
            />

            <Text style={[styles.modalSeccionTitulo, { color: colors.textSecondary }]}>
              Detalle de Paradas:
            </Text>
            {!detalleJornada?.paradas || detalleJornada.paradas.length === 0 ? (
              <Text style={[styles.modalEmptyParadas, { color: colors.textMuted }]}>
                No hay detalle de paradas registrado para esta fecha.
              </Text>
            ) : (
              detalleJornada.paradas.map((p, idx) => {
                const st = p.estado || p.Estado || "PENDIENTE";
                return (
                  <TouchableOpacity
                    key={p.id || idx}
                    activeOpacity={0.75}
                    onPress={() => {
                      setOperacionSeleccionada({
                        id: `hist-${p.id || idx}`,
                        tipo: p.tipo || "ENTREGA",
                        cliente: p.cliente?.razon_social || p.NombreCliente || p.cliente || "Cliente",
                        monto: Number(p.monto_cobrado ?? p.pedido?.monto_total ?? 0),
                        estado_revision_web: String(p.estado_revision_web || st).toUpperCase(),
                        observacion_revision: p.observacion_revision || null,
                        observacion: p.observacion || p.observaciones || null,
                        fecha: p.fecha_hora || p.fecha || jornadaSeleccionada?.fecha || null,
                        metodoPago: p.metodo_pago || "EFECTIVO",
                        pagos: p.pagos || [],
                        credito: p.credito || p.plan_pago || null,
                        items: p.items || p.pedido?.items || [],
                        comprobanteUri: p.comprobante_url || p.url_comprobante || null,
                        numeroNota: p.referencia || (p.pedido?.id ? `#${p.pedido.id}` : null),
                      });
                    }}
                    style={[
                      styles.modalParadaItem,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={styles.modalParadaHeader}>
                      <Text style={[styles.modalParadaOrden, { color: colors.primaryText }]}>
                        #{p.orden || idx + 1}
                      </Text>
                      <Text
                        style={[styles.modalParadaCliente, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {p.cliente?.razon_social || p.NombreCliente || p.cliente || "Cliente"}
                      </Text>
                      <Badge text={st} variant={st} />
                    </View>
                    {p.pedido && (
                      <Text style={[styles.modalParadaSub, { color: colors.textMuted }]}>
                        Pedido: #{p.pedido.id || p.pedido.IdPedido} • Monto: Bs.{" "}
                        {Number(p.pedido.monto_total || 0).toFixed(2)} · Toca para ver detalle
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        )}
      </ModalShell>

      {/* Modal de Detalle Trazable por Operación */}
      <ModalShell
        visible={Boolean(operacionSeleccionada)}
        onClose={() => setOperacionSeleccionada(null)}
        title={
          operacionSeleccionada?.tipo === "COBRO"
            ? "Detalle de Cobro"
            : "Detalle de Entrega"
        }
        subtitle={operacionSeleccionada?.cliente || "Operación"}
        icon={Receipt}
        keyboardAvoiding={false}
      >
        {operacionSeleccionada && (
          <ScrollView style={styles.modalBody} contentContainerStyle={styles.modalBodyInner}>
            <View style={[styles.detalleBloque, { borderColor: colors.border, backgroundColor: colors.surfaceSubtle }]}>
              <View style={styles.detalleRow}>
                <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Cliente</Text>
                <Text style={[styles.detalleVal, { color: colors.text }]}>
                  {operacionSeleccionada.cliente}
                </Text>
              </View>
              <View style={styles.detalleRow}>
                <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Hora (Bolivia)</Text>
                <Text style={[styles.detalleVal, { color: colors.text }]}>
                  {formatearFechaHoraBolivia(operacionSeleccionada.fecha) || "—"}
                </Text>
              </View>
              {operacionSeleccionada.numeroNota && (
                <View style={styles.detalleRow}>
                  <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Referencia</Text>
                  <Text style={[styles.detalleVal, { color: colors.text }]}>
                    {operacionSeleccionada.numeroNota}
                  </Text>
                </View>
              )}
              <View style={styles.detalleRow}>
                <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Método de pago</Text>
                <Text style={[styles.detalleVal, { color: colors.primaryText }]}>
                  {formatearEtiquetaMetodoPago(operacionSeleccionada.metodoPago)}
                </Text>
              </View>
              <View style={styles.detalleRow}>
                <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Monto total</Text>
                <Text style={[styles.detalleValMonto, { color: colors.success }]}>
                  Bs. {Number(operacionSeleccionada.monto || 0).toFixed(2)}
                </Text>
              </View>
              <View style={styles.detalleRow}>
                <Text style={[styles.detalleLabel, { color: colors.textMuted }]}>Estado Web</Text>
                {renderBadgeEstado(operacionSeleccionada.estado_revision_web)}
              </View>
            </View>

            {/* Desglose de pagos */}
            {Array.isArray(operacionSeleccionada.pagos) && operacionSeleccionada.pagos.length > 0 && (
              <View style={[styles.detalleSeccion, { borderColor: colors.border }]}>
                <Text style={[styles.modalSeccionTitulo, { color: colors.textSecondary }]}>
                  Pagos registrados
                </Text>
                {operacionSeleccionada.pagos.map((pg, idx) => (
                  <View key={idx} style={styles.detalleRow}>
                    <Text style={[styles.detalleLabel, { color: colors.text }]}>
                      {formatearEtiquetaMetodoPago(pg.metodo)}
                      {pg.numero_referencia ? ` (${pg.numero_referencia})` : ""}
                    </Text>
                    <Text style={[styles.detalleVal, { color: colors.primaryText }]}>
                      Bs. {Number(pg.monto || 0).toFixed(2)}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Ítems entregados */}
            {Array.isArray(operacionSeleccionada.items) && operacionSeleccionada.items.length > 0 && (
              <View style={[styles.detalleSeccion, { borderColor: colors.border }]}>
                <Text style={[styles.modalSeccionTitulo, { color: colors.textSecondary }]}>
                  Ítems entregados
                </Text>
                {operacionSeleccionada.items.map((it, idx) => (
                  <View key={idx} style={styles.detalleRow}>
                    <Text style={[styles.detalleLabel, { color: colors.text, flex: 1 }]} numberOfLines={2}>
                      {Number(it.cantidad || it.Cantidad || 0)}x{" "}
                      {it.producto_nombre || it.nombre_producto || it.nombre || `Producto #${it.presentacion_id || idx + 1}`}
                    </Text>
                    <Text style={[styles.detalleVal, { color: colors.text }]}>
                      Bs.{" "}
                      {Number(
                        it.subtotal ??
                          Number(it.cantidad || it.Cantidad || 0) *
                            Number(it.precio_unitario || it.PrecioUnitario || 0)
                      ).toFixed(2)}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Crédito / Plan de pagos */}
            {operacionSeleccionada.credito && Number(operacionSeleccionada.credito.saldo || 0) > 0 && (
              <View
                style={[
                  styles.detalleSeccion,
                  { borderColor: colors.warningBorder, backgroundColor: colors.warningLight },
                ]}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
                  <CreditCard size={14} color={colors.warning} />
                  <Text style={[styles.modalSeccionTitulo, { color: colors.warning, marginBottom: 0 }]}>
                    Crédito / Plan de Pagos
                  </Text>
                </View>
                <View style={styles.detalleRow}>
                  <Text style={[styles.detalleLabel, { color: colors.textSecondary }]}>Saldo a crédito</Text>
                  <Text style={[styles.detalleVal, { color: colors.warning }]}>
                    Bs. {Number(operacionSeleccionada.credito.saldo || 0).toFixed(2)}
                  </Text>
                </View>
                {operacionSeleccionada.credito.cuotas && (
                  <View style={styles.detalleRow}>
                    <Text style={[styles.detalleLabel, { color: colors.textSecondary }]}>Cuotas / Plazo</Text>
                    <Text style={[styles.detalleVal, { color: colors.text }]}>
                      {operacionSeleccionada.credito.cuotas} cuota(s) · {operacionSeleccionada.credito.plazo_dias || 15} días
                    </Text>
                  </View>
                )}
              </View>
            )}

            {/* Comprobante adjunto */}
            {operacionSeleccionada.comprobanteUri && (
              <View style={[styles.detalleSeccion, { borderColor: colors.border }]}>
                <Text style={[styles.modalSeccionTitulo, { color: colors.textSecondary }]}>
                  Comprobante adjunto
                </Text>
                <Image
                  source={{ uri: operacionSeleccionada.comprobanteUri }}
                  style={styles.comprobantePreviewImg}
                  resizeMode="cover"
                />
              </View>
            )}

            {/* Observación */}
            {(operacionSeleccionada.observacion_revision || operacionSeleccionada.observacion) && (
              <View style={[styles.detalleSeccion, { borderColor: colors.border }]}>
                <Text style={[styles.modalSeccionTitulo, { color: colors.textSecondary }]}>
                  Observaciones
                </Text>
                {operacionSeleccionada.observacion_revision && (
                  <Text style={[styles.detalleObsTexto, { color: colors.danger }]}>
                    Web: {operacionSeleccionada.observacion_revision}
                  </Text>
                )}
                {operacionSeleccionada.observacion && (
                  <Text style={[styles.detalleObsTexto, { color: colors.textSecondary }]}>
                    Nota: {operacionSeleccionada.observacion}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>
        )}
      </ModalShell>
    </ScreenShell>
  );
};

const styles = StyleSheet.create({
  tabSelectorContainer: {
    flexDirection: "row",
    padding: 10,
    gap: 8,
    borderBottomWidth: 1,
  },
  tabSelectorBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  tabSelectorText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  metricasPanel: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  metricaTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  metricaTotalLabel: {
    fontSize: 12,
    fontWeight: "600",
  },
  metricaTotalMonto: {
    fontSize: 18,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  filtrosRow: {
    flexDirection: "row",
    gap: 8,
    paddingRight: 4,
  },
  filtroBtn: {
    minHeight: 36,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  filtroBtnText: {
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  listContent: {
    padding: 14,
    paddingBottom: 32,
  },
  cardItem: {
    padding: 12,
    marginBottom: 10,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 10,
  },
  tipoIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tipoTexto: {
    fontSize: 13,
    fontWeight: "700",
  },
  horaTexto: {
    fontSize: 11,
    marginTop: 1,
    fontVariant: ["tabular-nums"],
  },
  clienteMontoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    paddingTop: 8,
  },
  clienteNombre: {
    fontSize: 14,
    fontWeight: "700",
  },
  metodoTexto: {
    fontSize: 11.5,
    marginTop: 2,
  },
  montoNumero: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  observacionBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
  },
  observacionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 3,
  },
  observacionTitulo: {
    fontSize: 11.5,
    fontWeight: "800",
  },
  observacionTexto: {
    fontSize: 12,
    fontStyle: "italic",
    lineHeight: 17,
  },
  colaAviso: {
    fontSize: 11,
    fontWeight: "600",
    marginTop: 8,
  },
  jornadaCard: {
    padding: 14,
    marginBottom: 10,
  },
  jornadaHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  jornadaIconBox: {
    width: 38,
    height: 38,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  jornadaFecha: {
    fontSize: 14,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  jornadaRuta: {
    fontSize: 12,
    marginTop: 2,
  },
  jornadaDetallesRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingTop: 10,
    alignItems: "center",
  },
  jornadaStatCol: {
    flex: 1,
    alignItems: "center",
  },
  jornadaStatDivider: {
    width: 1,
    height: 28,
  },
  jornadaStatLabel: {
    fontSize: 11,
    fontWeight: "600",
  },
  jornadaStatVal: {
    fontSize: 14,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  modalBody: {
    maxHeight: 420,
  },
  modalBodyInner: {
    padding: 16,
  },
  modalSeccionTitulo: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    marginBottom: 8,
  },
  modalEmptyParadas: {
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 16,
  },
  modalParadaItem: {
    borderRadius: 4,
    borderWidth: 1,
    padding: 10,
    marginBottom: 8,
  },
  modalParadaHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modalParadaOrden: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  modalParadaCliente: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
  },
  modalParadaSub: {
    fontSize: 11.5,
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  detalleBloque: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 12,
    gap: 8,
    marginBottom: 12,
  },
  detalleSeccion: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 10,
    marginBottom: 10,
    gap: 4,
  },
  detalleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },
  detalleLabel: {
    fontSize: 12.5,
    fontWeight: "600",
  },
  detalleVal: {
    fontSize: 12.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  detalleValMonto: {
    fontSize: 15,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  detalleObsTexto: {
    fontSize: 12,
    lineHeight: 17,
  },
  comprobantePreviewImg: {
    width: "100%",
    height: 180,
    borderRadius: 4,
    marginTop: 4,
  },
});

export default HistorialRutaScreen;
