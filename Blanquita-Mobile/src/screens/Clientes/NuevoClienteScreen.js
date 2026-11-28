import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  TouchableOpacity,
  TextInput,
} from "react-native";
import { useThemeColors } from "../../context/ThemeContext";
import { useRuta } from "../../context/RutaContext";
import { useLocation } from "../../context/LocationContext";
import { ScreenShell } from "../../components/common/ScreenShell";
import { Card } from "../../components/common/Card";
import { Input } from "../../components/common/Input";
import { Button } from "../../components/common/Button";
import { Badge } from "../../components/common/Badge";
import { QuantityStepper } from "../../components/common/QuantityStepper";
import { LocalDB } from "../../database/localDb";
import { SyncQueue } from "../../database/syncQueue";
import { ClientesApi } from "../../api/clientesApi";
import { insertarNuevoClienteEnSecuencia } from "../../services/syncService";
import {
  UserPlus,
  Store,
  MapPin,
  Phone,
  RotateCw,
  Navigation,
  AlertCircle,
  Calendar,
  Zap,
  UserCheck,
  Check,
  ArrowRight,
  Clock,
  Package,
} from "lucide-react-native";

const TIPOS_NEGOCIO = [
  "TIENDA_BARRIO",
  "DISTRIBUIDORA_MAYORISTA",
  "SUPERMERCADO",
  "FARMACIA",
  "INSTITUCION_EDUCATIVA",
  "OTRO",
];

const FRECUENCIAS_VISITA = [
  { id: "DIARIO", label: "Diario", desc: "Todos los días laborales (Lun-Sáb)" },
  { id: "CADA_2_DIAS", label: "Cada 2 Días", desc: "Visita en días alternos" },
  { id: "SEMANAL", label: "Semanal", desc: "Días específicos de la semana" },
  { id: "FECHA_ESPECIFICA", label: "Fecha Puntual", desc: "Visita en fecha específica" },
];

const DIAS_SEMANA = [
  { id: "LUNES", label: "Lunes", num: 1 },
  { id: "MARTES", label: "Martes", num: 2 },
  { id: "MIERCOLES", label: "Miércoles", num: 3 },
  { id: "JUEVES", label: "Jueves", num: 4 },
  { id: "VIERNES", label: "Viernes", num: 5 },
  { id: "SABADO", label: "Sábado", num: 6 },
];

const MAPA_DIAS_NUMERO = {
  LUNES: 1,
  MARTES: 2,
  MIERCOLES: 3,
  JUEVES: 4,
  VIERNES: 5,
  SABADO: 6,
  DOMINGO: 7,
};

function calcularFechaOffset(diasOffset = 1) {
  const d = new Date();
  d.setDate(d.getDate() + diasOffset);
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

const CATALOGO_DEFAULT = [
  { id: 1, presentacion_id: 1, nombre: "Papel Higiénico Clásico (Paq. x 40)", precio: 24.5 },
  { id: 2, presentacion_id: 2, nombre: "Papel Higiénico Familiar 12r (Paq. x 24)", precio: 45.0 },
  { id: 3, presentacion_id: 3, nombre: "Servilletas Blanquita Mesa 200u", precio: 12.0 },
  { id: 4, presentacion_id: 4, nombre: "Toalla Interdoblada 150u", precio: 18.5 },
  { id: 5, presentacion_id: 5, nombre: "Bobina Industrial 500m", precio: 120.0 },
];

export const NuevoClienteScreen = ({ navigation }) => {
  const colors = useThemeColors();
  const { asignacionActiva } = useRuta();
  const { location, getCurrentCoords } = useLocation();

  const [razonSocial, setRazonSocial] = useState("");
  const [nombreComercial, setNombreComercial] = useState("");
  const [nombrePropietario, setNombrePropietario] = useState("");
  const [nitCi, setNitCi] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [zona, setZona] = useState("Sucre");
  const [tipoNegocio, setTipoNegocio] = useState("TIENDA_BARRIO");
  const [observaciones, setObservaciones] = useState("");

  const [modalidad, setModalidad] = useState("ENTREGA_INMEDIATA");

  const [frecuenciaVisita, setFrecuenciaVisita] = useState("SEMANAL");
  const [diasSemanaSeleccionados, setDiasSemanaSeleccionados] = useState(["LUNES"]);
  const [fechaEspecifica, setFechaEspecifica] = useState(() => calcularFechaOffset(1));

  const [catalogoProductos, setCatalogoProductos] = useState(CATALOGO_DEFAULT);
  const [cantidadesProgramadas, setCantidadesProgramadas] = useState({});
  const [stockPorProducto, setStockPorProducto] = useState({});

  const [paradaActualOrden, setParadaActualOrden] = useState(0);
  const [stockCamionTotal, setStockCamionTotal] = useState(0);

  const [loading, setLoading] = useState(false);
  const [refreshingGps, setRefreshingGps] = useState(false);
  const [gpsManualActivado, setGpsManualActivado] = useState(false);
  const [mostrarFallbackGps, setMostrarFallbackGps] = useState(false);

  const fallbackTimerRef = useRef(null);

  useEffect(() => {
    let activo = true;

    async function cargarDatosIniciales() {
      try {
        const invCamion = await LocalDB.obtenerInventarioCamion();
        if (activo && invCamion?.items?.length > 0) {
          const mapaStock = {};
          let totalDisp = 0;
          invCamion.items.forEach((it) => {
            const pId = it.presentacion_id || it.id;
            const cant = Number(
              it.saldo_actual ??
                it.cantidad_disponible ??
                it.saldo_camion ??
                it.cantidad ??
                0
            );
            mapaStock[pId] = cant;
            totalDisp += cant;
          });
          setStockPorProducto(mapaStock);
          setStockCamionTotal(totalDisp);
        }

        const productosDb = await LocalDB.obtenerProductos();
        if (activo && Array.isArray(productosDb) && productosDb.length > 0) {
          setCatalogoProductos(productosDb);
        } else if (activo && invCamion?.items?.length > 0) {
          setCatalogoProductos(
            invCamion.items.map((i) => ({
              id: i.presentacion_id || i.id,
              presentacion_id: i.presentacion_id || i.id,
              nombre: i.nombre_producto || i.nombre || `Producto #${i.presentacion_id}`,
              precio: Number(i.precio_unitario || i.precio || 25),
            }))
          );
        }
      } catch (_e) {}

      try {
        const ruta = (await LocalDB.obtenerRutaActiva()) || asignacionActiva;
        if (ruta && Array.isArray(ruta.paradas)) {
          let maxOrdenAtendida = 0;
          ruta.paradas.forEach((p) => {
            const estado = String(p.estado || p.Estado || "").toUpperCase();
            const atendida =
              estado === "ENTREGADO" || estado === "NO_ENTREGADO" || Boolean(p.cobro);
            const ord = Number(p.orden ?? p.secuencia ?? p.OrdenVisita ?? 0);
            if (atendida && ord > maxOrdenAtendida) {
              maxOrdenAtendida = ord;
            }
          });
          if (activo) {
            setParadaActualOrden(maxOrdenAtendida);
          }
        }
      } catch (_e) {}
    }

    cargarDatosIniciales();
    return () => {
      activo = false;
    };
  }, [asignacionActiva]);

  useEffect(() => {
    fallbackTimerRef.current = setTimeout(() => {
      if (!location) {
        setMostrarFallbackGps(true);
      }
    }, 4000);

    return () => {
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    };
  }, [location]);

  const handleRefrescarGps = async () => {
    setRefreshingGps(true);
    setGpsManualActivado(false);
    await getCurrentCoords();
    setRefreshingGps(false);
  };

  const handleActivarFallbackGps = () => {
    setGpsManualActivado(true);
    setMostrarFallbackGps(false);
  };

  const coordenadasEfectivas =
    location ||
    (gpsManualActivado ? { latitude: -19.0431, longitude: -65.2592, accuracy: 50 } : null);

  const handleToggleDiaSemana = (diaId) => {
    setDiasSemanaSeleccionados((prev) => {
      if (prev.includes(diaId)) {
        if (prev.length <= 1) {
          Alert.alert("Día Requerido", "Debe mantener al menos un día seleccionado.");
          return prev;
        }
        return prev.filter((d) => d !== diaId);
      }
      return [...prev, diaId];
    });
  };

  const handleSetCantidad = (presentacionId, nuevaCantidad) => {
    const val = Math.max(0, Number(nuevaCantidad) || 0);
    setCantidadesProgramadas((prev) => {
      if (val === 0) {
        const copia = { ...prev };
        delete copia[presentacionId];
        return copia;
      }
      return { ...prev, [presentacionId]: val };
    });
  };

  const itemsSeleccionados = useMemo(() => {
    return Object.entries(cantidadesProgramadas)
      .filter(([, cant]) => Number(cant) > 0)
      .map(([presId, cant]) => {
        const prod = catalogoProductos.find(
          (p) => String(p.presentacion_id || p.id) === String(presId)
        );
        const cantidad = Number(cant);
        const precioUnitario = Number(prod?.precio || prod?.precio_unitario || 0);
        return {
          id: parseInt(presId, 10),
          presentacion_id: parseInt(presId, 10),
          nombre: prod?.nombre || prod?.nombre_producto || `Producto #${presId}`,
          nombre_producto: prod?.nombre || prod?.nombre_producto || `Producto #${presId}`,
          cantidad,
          precio_unitario: precioUnitario,
          precio: precioUnitario,
          precio_estimado: precioUnitario,
          subtotal: Number((cantidad * precioUnitario).toFixed(2)),
        };
      });
  }, [cantidadesProgramadas, catalogoProductos]);

  const totalBultosProgramados = useMemo(() => {
    return itemsSeleccionados.reduce((sum, it) => sum + it.cantidad, 0);
  }, [itemsSeleccionados]);

  const totalMontoEstimado = useMemo(() => {
    return itemsSeleccionados.reduce((sum, it) => sum + it.subtotal, 0);
  }, [itemsSeleccionados]);

  const handleGuardarOContinuar = async () => {
    if (!razonSocial.trim()) {
      Alert.alert("Falta Información", "Ingrese el nombre o razón social del cliente.");
      return;
    }
    if (!direccion.trim()) {
      Alert.alert("Falta Dirección", "Ingrese la dirección o calle del negocio.");
      return;
    }

    const lat = coordenadasEfectivas?.latitude || -19.0431;
    const lng = coordenadasEfectivas?.longitude || -65.2592;

    const datosClienteBase = {
      razon_social: razonSocial.trim(),
      nombre_comercial: nombreComercial.trim() || razonSocial.trim(),
      nombre_propietario: nombrePropietario.trim() || null,
      ci_nit: nitCi.trim() || null,
      telefono: telefono.trim() || null,
      direccion: direccion.trim(),
      zona: zona.trim(),
      tipo_negocio: tipoNegocio,
      observaciones: observaciones.trim() || null,
      latitud: lat,
      longitud: lng,
    };

    if (modalidad === "ENTREGA_INMEDIATA") {
      if (stockCamionTotal <= 0) {
        Alert.alert(
          "Sin Stock en Camión",
          "No dispone de mercadería disponible en el camión para realizar entregas inmediatas en este momento. Puede registrar al cliente en el padrón o dejarle programada una visita futura."
        );
        return;
      }

      if (itemsSeleccionados.length === 0) {
        Alert.alert(
          "Seleccione Productos",
          "Indique qué productos y cuántas unidades entregará hoy al cliente en la sección de productos."
        );
        return;
      }

      setLoading(true);
      const nuevoOrdenCalculado = Number(paradaActualOrden || 0) + 1;
      const tempId = `temp_cli_${Date.now()}`;

      const nuevaParadaEnRuta = {
        id: tempId,
        IdPuntoVenta: tempId,
        orden: nuevoOrdenCalculado,
        secuencia: nuevoOrdenCalculado,
        OrdenVisita: nuevoOrdenCalculado,
        estado: "PENDIENTE",
        Estado: "PENDIENTE",
        EsNuevoEnCampo: true,
        cliente: {
          id: tempId,
          razon_social: datosClienteBase.razon_social,
          nombre_comercial: datosClienteBase.nombre_comercial,
          nombre_propietario: datosClienteBase.nombre_propietario,
          ci_nit: datosClienteBase.ci_nit,
          telefono: datosClienteBase.telefono,
          direccion: datosClienteBase.direccion,
          latitud: lat,
          longitud: lng,
          saldo_pendiente: 0,
        },
        pedido: {
          id: `ped_${tempId}`,
          monto_total: totalMontoEstimado,
          items: itemsSeleccionados,
        },
      };

      try {
        await insertarNuevoClienteEnSecuencia(nuevaParadaEnRuta, paradaActualOrden);
        setLoading(false);

        navigation.navigate("RegistrarEntrega", {
          parada: nuevaParadaEnRuta,
          pedido: nuevaParadaEnRuta.pedido,
          esNuevoClienteEnRuta: true,
          nuevoClientePayload: {
            datos_cliente: {
              ...datosClienteBase,
              frecuencia_visita: frecuenciaVisita,
              dias_semana: diasSemanaSeleccionados,
              pedido_habitual: itemsSeleccionados,
              fecha_primera_entrega:
                frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
            },
            modalidad: "ENTREGA_INMEDIATA",
            frecuencia_visita: frecuenciaVisita,
            dias_semana: diasSemanaSeleccionados,
            pedido_habitual: itemsSeleccionados,
            fecha_primera_entrega:
              frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
            dia_semana_programado:
              MAPA_DIAS_NUMERO[diasSemanaSeleccionados[0] || "LUNES"] || 1,
            items_programados: itemsSeleccionados.map((i) => ({
              presentacion_id: i.presentacion_id,
              cantidad: i.cantidad,
            })),
            parada_actual_orden: paradaActualOrden,
          },
        });
      } catch (err) {
        setLoading(false);
        Alert.alert("Error", err.message || "No se pudo insertar el cliente en la ruta.");
      }
      return;
    }

    if (modalidad === "PROGRAMAR_ENTREGA") {
      if (itemsSeleccionados.length === 0) {
        Alert.alert(
          "Pedido Habitual Requerido",
          "Indique las cantidades habituales de los productos que recibirá el cliente para programar sus visitas."
        );
        return;
      }

      if (frecuenciaVisita === "SEMANAL" && diasSemanaSeleccionados.length === 0) {
        Alert.alert(
          "Seleccione Días de Visita",
          "Seleccione al menos un día de la semana para la visita comercial."
        );
        return;
      }

      if (frecuenciaVisita === "FECHA_ESPECIFICA" && !fechaEspecifica.trim()) {
        Alert.alert("Fecha Requerida", "Indique la fecha puntual para la primera entrega.");
        return;
      }

      setLoading(true);
      const primerDia = diasSemanaSeleccionados[0] || "LUNES";
      const diaSemanaNum = MAPA_DIAS_NUMERO[primerDia] || 1;

      const payloadProgramado = {
        datos_cliente: {
          ...datosClienteBase,
          frecuencia_visita: frecuenciaVisita,
          dias_semana: diasSemanaSeleccionados,
          pedido_habitual: itemsSeleccionados,
          fecha_primera_entrega:
            frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
        },
        modalidad: "PROGRAMAR_ENTREGA",
        frecuencia_visita: frecuenciaVisita,
        dias_semana: diasSemanaSeleccionados,
        pedido_habitual: itemsSeleccionados,
        fecha_primera_entrega:
          frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
        dia_semana_programado: diaSemanaNum,
        items_programados: itemsSeleccionados.map((i) => ({
          presentacion_id: i.presentacion_id,
          cantidad: i.cantidad,
        })),
        parada_actual_orden: null,
        entrega_con_cobro: null,
      };

      try {
        const idempotencyKey = SyncQueue.generarUuidV4();
        let res = null;
        try {
          res = await ClientesApi.registrarClienteEnRuta(payloadProgramado, idempotencyKey);
        } catch (_netErr) {
          res = { success: false, error: _netErr.message };
        }

        if (!res || !res.success) {
          await SyncQueue.encolarOperacion(
            "CLIENTE_EN_RUTA",
            payloadProgramado,
            { latitud: lat, longitud: lng },
            null
          );
        }

        await LocalDB.agregarClienteLocal({
          IdPuntoVenta: `cli_${Date.now()}`,
          NombreCliente: datosClienteBase.razon_social,
          NombrePuntoVenta: datosClienteBase.nombre_comercial,
          Telefono: datosClienteBase.telefono,
          Direccion: datosClienteBase.direccion,
          Latitud: lat,
          Longitud: lng,
          EsNuevoEnCampo: true,
          frecuencia_visita: frecuenciaVisita,
          dias_semana: diasSemanaSeleccionados,
          pedidoProgramado: {
            frecuencia: frecuenciaVisita,
            dias: diasSemanaSeleccionados,
            fecha: frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
            items: itemsSeleccionados,
            totalBultos: totalBultosProgramados,
            montoEstimado: totalMontoEstimado,
          },
          fechaRegistro: new Date().toISOString(),
        });

        setLoading(false);
        const descFreq =
          frecuenciaVisita === "DIARIO"
            ? "visitas diarias"
            : frecuenciaVisita === "CADA_2_DIAS"
            ? "visitas cada 2 días"
            : frecuenciaVisita === "SEMANAL"
            ? `visitas los ${diasSemanaSeleccionados.join(", ")}`
            : `entrega el ${fechaEspecifica}`;

        Alert.alert(
          res?.success ? "Visita Programada" : "Programación Guardada (Modo Local)",
          res?.success
            ? `Cliente registrado con ${descFreq}. El cálculo nocturno de la empresa lo incorporará a las rutas correspondientes.`
            : `Programación registrada en el teléfono con ${descFreq}. Se sincronizará automáticamente al conectar a internet.`,
          [{ text: "Aceptar", onPress: () => navigation.goBack() }]
        );
      } catch (err) {
        setLoading(false);
        Alert.alert("Error", err.message || "Fallo inesperado al programar visita.");
      }
      return;
    }

    if (modalidad === "SOLO_REGISTRO") {
      setLoading(true);
      const payloadSoloRegistro = {
        datos_cliente: {
          ...datosClienteBase,
          frecuencia_visita: frecuenciaVisita,
          dias_semana: diasSemanaSeleccionados,
          pedido_habitual: itemsSeleccionados,
          fecha_primera_entrega:
            frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
        },
        modalidad: "SOLO_REGISTRO",
        frecuencia_visita: frecuenciaVisita,
        dias_semana: diasSemanaSeleccionados,
        pedido_habitual: itemsSeleccionados,
        fecha_primera_entrega:
          frecuenciaVisita === "FECHA_ESPECIFICA" ? fechaEspecifica : null,
        dia_semana_programado: null,
        items_programados: null,
        parada_actual_orden: null,
        entrega_con_cobro: null,
      };

      try {
        const idempotencyKey = SyncQueue.generarUuidV4();
        let res = null;
        try {
          res = await ClientesApi.registrarClienteEnRuta(payloadSoloRegistro, idempotencyKey);
        } catch (_netErr) {
          res = { success: false, error: _netErr.message };
        }

        if (!res || !res.success) {
          await SyncQueue.encolarOperacion(
            "CLIENTE_EN_RUTA",
            payloadSoloRegistro,
            { latitud: lat, longitud: lng },
            null
          );
        }

        await LocalDB.agregarClienteLocal({
          IdPuntoVenta: `cli_${Date.now()}`,
          NombreCliente: datosClienteBase.razon_social,
          NombrePuntoVenta: datosClienteBase.nombre_comercial,
          Telefono: datosClienteBase.telefono,
          Direccion: datosClienteBase.direccion,
          Latitud: lat,
          Longitud: lng,
          EsNuevoEnCampo: true,
          frecuencia_visita: frecuenciaVisita,
          dias_semana: diasSemanaSeleccionados,
          pedidoProgramado: {
            frecuencia: frecuenciaVisita,
            items: itemsSeleccionados,
          },
          fechaRegistro: new Date().toISOString(),
        });

        setLoading(false);
        Alert.alert(
          res?.success ? "Cliente Registrado" : "Cliente Guardado (Modo Local)",
          res?.success
            ? "El cliente ha sido incorporado al padrón comercial de la empresa."
            : "El cliente ha sido guardado en el teléfono y se sincronizará automáticamente con el servidor.",
          [{ text: "Aceptar", onPress: () => navigation.goBack() }]
        );
      } catch (err) {
        setLoading(false);
        Alert.alert("Error", err.message || "Fallo inesperado al registrar cliente.");
      }
    }
  };

  return (
    <ScreenShell
      title="Nuevo Cliente"
      subtitle="Registro y atención de clientes en ruta"
      headerProps={{ showBackButton: true }}
      keyboardAvoiding
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Selector de Modalidades */}
        <Card title="Modalidad de Atención" icon={Store} style={styles.cardSection}>
          <Text style={[styles.modalidadSub, { color: colors.textSecondary }]}>
            Seleccione la acción operativa a realizar con este cliente:
          </Text>

          <View style={styles.modalidadesContainer}>
            {/* Opción A */}
            <TouchableOpacity
              style={[
                styles.modalidadCard,
                {
                  backgroundColor:
                    modalidad === "ENTREGA_INMEDIATA" ? colors.successLight : colors.surface,
                  borderColor:
                    modalidad === "ENTREGA_INMEDIATA" ? colors.success : colors.border,
                },
              ]}
              onPress={() => setModalidad("ENTREGA_INMEDIATA")}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected: modalidad === "ENTREGA_INMEDIATA" }}
            >
              <View
                style={[styles.modalidadIconWrap, { backgroundColor: colors.surfaceSubtle }]}
              >
                <Zap
                  size={20}
                  color={modalidad === "ENTREGA_INMEDIATA" ? colors.success : colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.modalidadHeaderRow}>
                  <Text
                    style={[
                      styles.modalidadTitulo,
                      {
                        color:
                          modalidad === "ENTREGA_INMEDIATA" ? colors.success : colors.text,
                      },
                    ]}
                  >
                    Opción A - Entregar Hoy Mismo
                  </Text>
                  <Badge
                    text={
                      stockCamionTotal > 0 ? `${stockCamionTotal} bultos en camión` : "Sin stock"
                    }
                    variant={stockCamionTotal > 0 ? "success" : "danger"}
                  />
                </View>
                <Text style={[styles.modalidadDesc, { color: colors.textSecondary }]}>
                  Venta en el acto: se inserta en ruta tras parada actual y se entrega de inmediato con cobro.
                </Text>
              </View>
              {modalidad === "ENTREGA_INMEDIATA" && <Check size={18} color={colors.success} />}
            </TouchableOpacity>

            {/* Opción B */}
            <TouchableOpacity
              style={[
                styles.modalidadCard,
                {
                  backgroundColor:
                    modalidad === "PROGRAMAR_ENTREGA" ? colors.warningLight : colors.surface,
                  borderColor:
                    modalidad === "PROGRAMAR_ENTREGA" ? colors.warning : colors.border,
                },
              ]}
              onPress={() => setModalidad("PROGRAMAR_ENTREGA")}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected: modalidad === "PROGRAMAR_ENTREGA" }}
            >
              <View
                style={[styles.modalidadIconWrap, { backgroundColor: colors.surfaceSubtle }]}
              >
                <Calendar
                  size={20}
                  color={modalidad === "PROGRAMAR_ENTREGA" ? colors.warning : colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.modalidadTitulo,
                    {
                      color:
                        modalidad === "PROGRAMAR_ENTREGA" ? colors.warning : colors.text,
                    },
                  ]}
                >
                  Opción B - Programar Próxima Visita / Ruta Futura
                </Text>
                <Text style={[styles.modalidadDesc, { color: colors.textSecondary }]}>
                  Configura frecuencia y pedido habitual para que el cálculo nocturno lo incorpore a la ruta correspondiente.
                </Text>
              </View>
              {modalidad === "PROGRAMAR_ENTREGA" && <Check size={18} color={colors.warning} />}
            </TouchableOpacity>

            {/* Opción C */}
            <TouchableOpacity
              style={[
                styles.modalidadCard,
                {
                  backgroundColor:
                    modalidad === "SOLO_REGISTRO" ? colors.primaryLight : colors.surface,
                  borderColor:
                    modalidad === "SOLO_REGISTRO" ? colors.primaryDark : colors.border,
                },
              ]}
              onPress={() => setModalidad("SOLO_REGISTRO")}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected: modalidad === "SOLO_REGISTRO" }}
            >
              <View
                style={[styles.modalidadIconWrap, { backgroundColor: colors.surfaceSubtle }]}
              >
                <UserCheck
                  size={20}
                  color={modalidad === "SOLO_REGISTRO" ? colors.primaryText : colors.textSecondary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.modalidadTitulo,
                    {
                      color:
                        modalidad === "SOLO_REGISTRO" ? colors.primaryText : colors.text,
                    },
                  ]}
                >
                  Opción C - Solo Registrar en Padrón
                </Text>
                <Text style={[styles.modalidadDesc, { color: colors.textSecondary }]}>
                  Alta comercial en sistema para visitas o pedidos posteriores sin entrega hoy.
                </Text>
              </View>
              {modalidad === "SOLO_REGISTRO" && <Check size={18} color={colors.primaryText} />}
            </TouchableOpacity>
          </View>
        </Card>

        {modalidad === "ENTREGA_INMEDIATA" && (
          <Card title="Secuencia en Hoja de Ruta" icon={Navigation} style={styles.cardSection}>
            <View
              style={[
                styles.posicionInfoBox,
                {
                  backgroundColor: colors.successLight,
                  borderColor: colors.successBorder,
                },
              ]}
            >
              <View
                style={[
                  styles.posicionBadge,
                  { backgroundColor: colors.isDark ? "#15803D" : colors.success },
                ]}
              >
                <Text style={styles.posicionBadgeText}>Parada #{paradaActualOrden + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.posicionTitulo, { color: colors.success }]}>
                  Se insertará inmediatamente después de la Parada #{paradaActualOrden}
                </Text>
                <Text style={[styles.posicionDesc, { color: colors.textSecondary }]}>
                  {paradaActualOrden > 0
                    ? `Última parada atendida: #${paradaActualOrden}. Las paradas pendientes posteriores se desplazarán en +1 automáticamente.`
                    : "No hay paradas atendidas aún en la jornada. El cliente se ubicará como primera parada de entrega."}
                </Text>
              </View>
            </View>
          </Card>
        )}

        {/* Frecuencia de Visita */}
        <Card title="Frecuencia de Visita Comercial" icon={Clock} style={styles.cardSection}>
          <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
            Frecuencia de Atención *
          </Text>
          <View style={styles.frecuenciasContainer}>
            {FRECUENCIAS_VISITA.map((freq) => {
              const activa = frecuenciaVisita === freq.id;
              return (
                <TouchableOpacity
                  key={freq.id}
                  style={[
                    styles.freqChip,
                    {
                      backgroundColor: activa ? colors.primaryLight : colors.surface,
                      borderColor: activa ? colors.primaryDark : colors.border,
                    },
                  ]}
                  onPress={() => setFrecuenciaVisita(freq.id)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.freqChipLabel,
                      { color: activa ? colors.primaryText : colors.text },
                    ]}
                  >
                    {freq.label}
                  </Text>
                  <Text style={[styles.freqChipDesc, { color: colors.textSecondary }]}>
                    {freq.desc}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {frecuenciaVisita === "SEMANAL" && (
            <View style={[styles.subSeccionProgramacion, { borderTopColor: colors.border }]}>
              <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
                Días de Visita Semanal ({diasSemanaSeleccionados.length} seleccionados) *
              </Text>
              <View style={styles.diasGrid}>
                {DIAS_SEMANA.map((dia) => {
                  const sel = diasSemanaSeleccionados.includes(dia.id);
                  return (
                    <TouchableOpacity
                      key={dia.id}
                      style={[
                        styles.diaChip,
                        {
                          backgroundColor: sel ? colors.primaryLight : colors.surface,
                          borderColor: sel ? colors.primaryDark : colors.border,
                        },
                      ]}
                      onPress={() => handleToggleDiaSemana(dia.id)}
                      activeOpacity={0.8}
                    >
                      <View style={styles.diaChipContent}>
                        {sel && (
                          <Check size={14} color={colors.primaryText} style={{ marginRight: 4 }} />
                        )}
                        <Text
                          style={[
                            styles.diaChipText,
                            {
                              color: sel ? colors.primaryText : colors.textSecondary,
                              fontWeight: sel ? "800" : "600",
                            },
                          ]}
                        >
                          {dia.label}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.ayudaTexto, { color: colors.textMuted }]}>
                Toque los días en que el camión visitará habitualmente a este cliente.
              </Text>
            </View>
          )}

          {frecuenciaVisita === "FECHA_ESPECIFICA" && (
            <View style={[styles.subSeccionProgramacion, { borderTopColor: colors.border }]}>
              <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
                Fecha Puntual de Entrega (AAAA-MM-DD) *
              </Text>
              <View style={styles.fechaRapidaRow}>
                {[
                  { offset: 1, label: "Mañana" },
                  { offset: 2, label: "En 2 días" },
                  { offset: 7, label: "En 1 semana" },
                ].map((opt) => {
                  const target = calcularFechaOffset(opt.offset);
                  const active = fechaEspecifica === target;
                  return (
                    <TouchableOpacity
                      key={opt.label}
                      style={[
                        styles.btnFechaRapida,
                        {
                          backgroundColor: active ? colors.primaryLight : colors.surface,
                          borderColor: active ? colors.primaryDark : colors.border,
                        },
                      ]}
                      onPress={() => setFechaEspecifica(target)}
                    >
                      <Text
                        style={[
                          styles.btnFechaRapidaText,
                          {
                            color: active ? colors.primaryText : colors.textSecondary,
                            fontWeight: active ? "800" : "600",
                          },
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TextInput
                style={[
                  styles.inputFecha,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.borderStrong,
                    color: colors.text,
                  },
                ]}
                value={fechaEspecifica}
                onChangeText={setFechaEspecifica}
                placeholder="AAAA-MM-DD"
                placeholderTextColor={colors.textMuted}
                maxLength={10}
              />
            </View>
          )}
        </Card>

        {/* Catálogo de Productos con QuantityStepper */}
        <Card
          title={
            modalidad === "ENTREGA_INMEDIATA"
              ? "Productos a Entregar Hoy Mismo"
              : modalidad === "PROGRAMAR_ENTREGA"
              ? "Pedido Habitual / Programado"
              : "Pedido Habitual Estimado (Opcional)"
          }
          icon={Package}
          style={styles.cardSection}
        >
          <Text style={[styles.modalidadSub, { color: colors.textSecondary }]}>
            {modalidad === "ENTREGA_INMEDIATA"
              ? "Indique las unidades que descargará y cobrará hoy mismo de su camión:"
              : "Defina qué presentaciones y cuántas unidades recibe habitualmente el cliente:"}
          </Text>

          {catalogoProductos.map((item) => {
            const presId = item.presentacion_id || item.id;
            const cantidad = Number(cantidadesProgramadas[presId] || 0);
            const stockDisponible = stockPorProducto[presId] || 0;
            const precioRef = Number(item.precio || item.precio_unitario || 0);

            return (
              <View
                key={presId}
                style={[styles.productoRow, { borderBottomColor: colors.border }]}
              >
                <View style={styles.productoInfoCol}>
                  <Text style={[styles.productoNombre, { color: colors.text }]}>{item.nombre}</Text>
                  <View style={styles.productoMetaRow}>
                    <Text style={[styles.productoPrecio, { color: colors.textSecondary }]}>
                      Ref: Bs. {precioRef.toFixed(2)}
                    </Text>
                    <Badge
                      text={stockDisponible > 0 ? `Camión: ${stockDisponible} u` : "0 en camión"}
                      variant={stockDisponible > 0 ? "success" : "neutral"}
                    />
                  </View>
                </View>

                <QuantityStepper
                  value={cantidad}
                  min={0}
                  step={1}
                  onChange={(val) => handleSetCantidad(presId, val)}
                  accessibilityPrefix={item.nombre}
                />
              </View>
            );
          })}

          <View
            style={[
              styles.resumenPedidoBox,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.resumenCol}>
              <Text style={[styles.resumenLabel, { color: colors.textSecondary }]}>
                Total Bultos:
              </Text>
              <Text style={[styles.resumenValorBultos, { color: colors.primaryText }]}>
                {totalBultosProgramados} bultos
              </Text>
            </View>
            <View style={styles.resumenCol}>
              <Text style={[styles.resumenLabel, { color: colors.textSecondary }]}>
                Monto Estimado:
              </Text>
              <Text style={[styles.resumenValorBs, { color: colors.success }]}>
                Bs. {totalMontoEstimado.toFixed(2)}
              </Text>
            </View>
          </View>
        </Card>

        {/* Punto GPS */}
        <Card title="Punto GPS del Negocio" icon={MapPin} style={styles.cardSection}>
          <View style={styles.gpsRow}>
            <View style={styles.gpsInfo}>
              <Text style={[styles.gpsCoords, { color: colors.text }]}>
                {coordenadasEfectivas
                  ? `Lat: ${coordenadasEfectivas.latitude.toFixed(6)}, Lng: ${coordenadasEfectivas.longitude.toFixed(6)}`
                  : "Buscando señal satelital..."}
              </Text>
              <Text style={[styles.gpsSub, { color: colors.textSecondary }]}>
                {coordenadasEfectivas
                  ? gpsManualActivado
                    ? "Coordenada de referencia local (modo interiores/sótano)"
                    : `Precisión satelital: ±${Math.round(coordenadasEfectivas.accuracy || 10)}m`
                  : "Acérquese a la puerta del negocio para fijar el punto"}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.refreshGpsBtn,
                {
                  backgroundColor: colors.primaryLight,
                  borderColor: colors.primaryBorder,
                },
              ]}
              onPress={handleRefrescarGps}
              disabled={refreshingGps}
              accessibilityRole="button"
              accessibilityLabel="Refrescar señal GPS"
            >
              <RotateCw size={18} color={colors.primaryText} />
            </TouchableOpacity>
          </View>

          {(!coordenadasEfectivas || mostrarFallbackGps) && !gpsManualActivado && (
            <View
              style={[
                styles.fallbackContainer,
                {
                  backgroundColor: colors.warningLight,
                  borderColor: colors.warningBorder,
                },
              ]}
            >
              <View style={styles.fallbackHeader}>
                <AlertCircle size={16} color={colors.warning} />
                <Text style={[styles.fallbackTitle, { color: colors.warning }]}>
                  Baja señal de satélite en interiores
                </Text>
              </View>
              <Text style={[styles.fallbackText, { color: colors.textSecondary }]}>
                Si está dentro de una galería, sótano o mercado cubierto sin visibilidad al cielo, puede continuar con la coordenada aproximada de la zona.
              </Text>
              <TouchableOpacity
                style={[styles.fallbackButton, { backgroundColor: "#B45309" }]}
                onPress={handleActivarFallbackGps}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Continuar sin señal GPS precisa"
              >
                <Text style={styles.fallbackButtonText}>Continuar sin señal GPS precisa</Text>
              </TouchableOpacity>
            </View>
          )}
        </Card>

        {/* Datos Comerciales */}
        <Card title="Datos Comerciales" icon={Store} style={styles.cardSection}>
          <Input
            label="Razón Social *"
            placeholder="Ej: Comercial Los Andes S.R.L. o Flores Rosa"
            value={razonSocial}
            onChangeText={setRazonSocial}
          />

          <Input
            label="Nombre Comercial del Negocio"
            placeholder="Ej: Abarrotes La Esquina"
            value={nombreComercial}
            onChangeText={setNombreComercial}
          />

          <Input
            label="Nombre del Propietario / Encargado"
            placeholder="Ej: Doña Rosa Flores"
            value={nombrePropietario}
            onChangeText={setNombrePropietario}
          />

          <View style={styles.formRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Input
                label="NIT o CI"
                placeholder="Ej: 4930120"
                value={nitCi}
                onChangeText={setNitCi}
                keyboardType="numeric"
                isNumeric
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="Teléfono / Celular"
                placeholder="Ej: 71234567"
                value={telefono}
                onChangeText={setTelefono}
                keyboardType="phone-pad"
                icon={Phone}
              />
            </View>
          </View>

          <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
            Tipo de Establecimiento
          </Text>
          <View style={styles.tipoGrid}>
            {TIPOS_NEGOCIO.map((t) => {
              const active = tipoNegocio === t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[
                    styles.tipoChip,
                    {
                      backgroundColor: active ? colors.primaryLight : colors.surfaceSubtle,
                      borderColor: active ? colors.primaryDark : colors.border,
                    },
                  ]}
                  onPress={() => setTipoNegocio(t)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.tipoChipText,
                      {
                        color: active ? colors.primaryText : colors.textSecondary,
                        fontWeight: active ? "800" : "600",
                      },
                    ]}
                  >
                    {t.replace("_", " ")}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>

        {/* Ubicación y Referencias */}
        <Card title="Ubicación y Referencia" icon={Navigation} style={styles.cardSection}>
          <Input
            label="Dirección / Calle *"
            placeholder="Ej: Calle Junín #340 casi esq. Estudiantes"
            value={direccion}
            onChangeText={setDireccion}
          />

          <Input
            label="Zona / Barrio (Sucre)"
            placeholder="Ej: Mercado Campesino / San Roque"
            value={zona}
            onChangeText={setZona}
          />

          <Input
            label="Observaciones adicionales"
            placeholder="Ej: Frente al kiosco azul, atiende por las tardes"
            value={observaciones}
            onChangeText={setObservaciones}
            multiline
            numberOfLines={2}
          />
        </Card>

        {/* Botón de Acción Principal */}
        <View style={styles.submitContainer}>
          <Button
            title={
              modalidad === "ENTREGA_INMEDIATA"
                ? "Continuar con Entrega y Cobro"
                : modalidad === "PROGRAMAR_ENTREGA"
                ? "Guardar y Programar Visita"
                : "Guardar Cliente en Padrón"
            }
            icon={
              modalidad === "ENTREGA_INMEDIATA"
                ? ArrowRight
                : modalidad === "PROGRAMAR_ENTREGA"
                ? Calendar
                : UserPlus
            }
            variant={modalidad === "ENTREGA_INMEDIATA" ? "success" : "primary"}
            size="large"
            loading={loading}
            onPress={handleGuardarOContinuar}
            accessibilityLabel={
              modalidad === "ENTREGA_INMEDIATA"
                ? "Guardar Cliente y continuar con entrega y cobro"
                : modalidad === "PROGRAMAR_ENTREGA"
                ? "Guardar Cliente y programar visita"
                : "Guardar Cliente en Padrón"
            }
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
  modalidadSub: {
    fontSize: 12,
    marginBottom: 10,
    lineHeight: 16,
  },
  modalidadesContainer: {
    gap: 8,
  },
  modalidadCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 4,
    borderWidth: 1,
    gap: 10,
    minHeight: 64,
  },
  modalidadIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  modalidadHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
  },
  modalidadTitulo: {
    fontSize: 13,
    fontWeight: "700",
  },
  modalidadDesc: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 15,
  },
  posicionInfoBox: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 4,
    borderWidth: 1,
    gap: 10,
  },
  posicionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 4,
  },
  posicionBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
  posicionTitulo: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  posicionDesc: {
    fontSize: 11.5,
    marginTop: 2,
  },
  frecuenciasContainer: {
    gap: 6,
    marginBottom: 10,
  },
  freqChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: "center",
  },
  freqChipLabel: {
    fontSize: 13,
    fontWeight: "700",
  },
  freqChipDesc: {
    fontSize: 11.5,
    marginTop: 2,
  },
  subSeccionProgramacion: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  diasGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 6,
  },
  diaChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
    minHeight: 48,
    minWidth: 90,
    justifyContent: "center",
    alignItems: "center",
  },
  diaChipContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  diaChipText: {
    fontSize: 12,
  },
  ayudaTexto: {
    fontSize: 11,
    marginTop: 6,
  },
  fechaRapidaRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 8,
  },
  btnFechaRapida: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  btnFechaRapidaText: {
    fontSize: 12,
  },
  inputFecha: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 12,
    fontSize: 14,
    fontVariant: ["tabular-nums"],
  },
  productoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  productoInfoCol: {
    flex: 1,
    paddingRight: 6,
  },
  productoNombre: {
    fontSize: 13,
    fontWeight: "700",
  },
  productoMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  productoPrecio: {
    fontSize: 11.5,
    fontVariant: ["tabular-nums"],
  },
  resumenPedidoBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  resumenCol: {
    flex: 1,
  },
  resumenLabel: {
    fontSize: 11,
    fontWeight: "600",
  },
  resumenValorBultos: {
    fontSize: 15,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  resumenValorBs: {
    fontSize: 15,
    fontWeight: "800",
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  gpsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  gpsInfo: {
    flex: 1,
  },
  gpsCoords: {
    fontSize: 13,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  gpsSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  refreshGpsBtn: {
    width: 48,
    height: 48,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
    borderWidth: 1,
  },
  fallbackContainer: {
    marginTop: 12,
    padding: 10,
    borderRadius: 4,
    borderWidth: 1,
  },
  fallbackHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  fallbackTitle: {
    fontSize: 12,
    fontWeight: "700",
  },
  fallbackText: {
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 8,
  },
  fallbackButton: {
    minHeight: 48,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  fallbackButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  formRow: {
    flexDirection: "row",
  },
  selectorLabel: {
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 8,
    marginTop: 4,
  },
  tipoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 8,
  },
  tipoChip: {
    paddingHorizontal: 10,
    minHeight: 40,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  tipoChipText: {
    fontSize: 11.5,
  },
  submitContainer: {
    marginTop: 4,
    marginBottom: 32,
  },
});

export default NuevoClienteScreen;
