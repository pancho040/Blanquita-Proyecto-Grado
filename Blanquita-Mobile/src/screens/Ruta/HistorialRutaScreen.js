import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  ScrollView,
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
import {
  PackageCheck,
  DollarSign,
  Clock,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  WifiOff,
  FileText,
  XCircle,
  Calendar,
  ChevronRight,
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

        const metodo =
          item.payload?.cobro?.pagos?.[0]?.metodo ||
          item.payload?.entrega_con_cobro?.cobro?.pagos?.[0]?.metodo ||
          item.payload?.metodoPago ||
          "EFECTIVO";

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
          fecha: item.fechaCreacion || item.fecha || new Date().toISOString(),
          esOffline: true,
          metodoPago: metodo,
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
                    fecha:
                      opServidor.fecha_hora ||
                      opServidor.fecha ||
                      opServidor.fecha_creacion ||
                      new Date().toISOString(),
                    esOffline: false,
                    metodoPago: opServidor.metodo_pago || "EFECTIVO",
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
                listaUnificada.push({
                  id: `local_${idParada}`,
                  id_operacion: idParada,
                  tipo: p.cobro ? "COBRO" : "ENTREGA",
                  cliente: p.cliente?.razon_social || p.NombreCliente || "Cliente Ruta",
                  monto: isNaN(monto) ? 0 : monto,
                  estado_revision_web: "PENDIENTE_REVISION_WEB",
                  observacion_revision: null,
                  fecha: p.datosOperacion?.fechaHora || p.fechaAtencion || new Date().toISOString(),
                  esOffline: false,
                  metodoPago: p.cobro?.metodoPago || "EFECTIVO",
                  numeroNota: p.datosOperacion?.numeroNota || p.cobro?.numeroRecibo || null,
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
        return <Badge text="PENDIENTE DE ENVIAR" variant="warning" icon={WifiOff} />;
      case "PENDIENTE":
      case "PENDIENTE_REVISION_WEB":
        return <Badge text="PENDIENTE REVISIÓN WEB" variant="info" icon={Clock} />;
      case "APROBADO":
        return <Badge text="APROBADO" variant="APROBADO" icon={CheckCircle2} />;
      case "OBSERVADO":
        return <Badge text="OBSERVADO" variant="OBSERVADO" icon={AlertTriangle} />;
      case "RECHAZADO":
        return <Badge text="RECHAZADO" variant="RECHAZADO" icon={XCircle} />;
      default:
        return <Badge text="EN REVISIÓN" variant="info" icon={Clock} />;
    }
  };

  const renderItem = ({ item }) => {
    const esObservadoORechazado =
      item.estado_revision_web === "OBSERVADO" || item.estado_revision_web === "RECHAZADO";

    const horaFormateada = item.fecha
      ? new Date(item.fecha).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";

    return (
      <Card
        style={[
          styles.cardItem,
          esObservadoORechazado && {
            borderColor: colors.danger,
            borderLeftWidth: 3,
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
                {horaFormateada}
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
              Método: {item.metodoPago || "EFECTIVO"}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.montoNumero, { color: colors.primaryText }]}>
              Bs. {Number(item.monto || 0).toFixed(2)}
            </Text>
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
              <View>
                <Text style={[styles.metricaTotalLabel, { color: colors.textMuted }]}>
                  Total Registrado Hoy
                </Text>
                <Text style={[styles.metricaTotalMonto, { color: colors.primaryText }]}>
                  Bs. {metricas.totalRecaudado.toFixed(2)}
                </Text>
              </View>
              <TouchableOpacity
                style={[
                  styles.refreshBtn,
                  {
                    backgroundColor: colors.primaryLight,
                    borderColor: colors.primaryBorder,
                  },
                ]}
                onPress={cargarHistorial}
                disabled={cargando}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Actualizar historial"
              >
                <RotateCw size={15} color={colors.primaryText} />
                <Text style={[styles.refreshBtnText, { color: colors.primaryText }]}>
                  Actualizar
                </Text>
              </TouchableOpacity>
            </View>

            <KpiStrip
              items={[
                { key: "apr", label: "Aprobadas", value: String(metricas.aprobadas), tone: "success" },
                { key: "rev", label: "En Revisión", value: String(metricas.pendientesWeb), tone: "info" },
                { key: "col", label: "En Cola", value: String(metricas.pendientesEnviar), tone: "warning" },
                { key: "obs", label: "Observadas", value: String(metricas.observadas), tone: "danger" },
              ]}
              style={{ marginBottom: 10 }}
            />

            <View style={styles.filtrosRow}>
              {[
                { id: "TODOS", label: "Todas" },
                { id: "APROBADO", label: "Aprobadas" },
                { id: "PENDIENTE", label: "Pendientes" },
                { id: "OBSERVADO", label: "Observadas" },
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
            </View>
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
        footer={
          <Button
            title="Cerrar"
            variant="outline"
            onPress={() => setModalDetalleVisible(false)}
          />
        }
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
                  <View
                    key={p.id || idx}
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
                        {Number(p.pedido.monto_total || 0).toFixed(2)}
                      </Text>
                    )}
                  </View>
                );
              })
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
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  metricaTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  metricaTotalLabel: {
    fontSize: 11,
    fontWeight: "600",
  },
  metricaTotalMonto: {
    fontSize: 20,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 4,
    borderWidth: 1,
  },
  refreshBtnText: {
    fontSize: 12,
    fontWeight: "700",
  },
  filtrosRow: {
    flexDirection: "row",
    gap: 6,
  },
  filtroBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  filtroBtnText: {
    fontSize: 11.5,
    fontWeight: "700",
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
});

export default HistorialRutaScreen;
