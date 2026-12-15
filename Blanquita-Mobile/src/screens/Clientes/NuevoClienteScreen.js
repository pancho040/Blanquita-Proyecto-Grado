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
  AlertCircle,
  AlertTriangle,
  Calendar,
  Zap,
  UserCheck,
  Check,
  CheckCircle2,
  ArrowRight,
  Clock,
  Package,
  Compass,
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
  { id: "DIARIO", label: "Diario" },
  { id: "CADA_2_DIAS", label: "Cada 2 días" },
  { id: "SEMANAL", label: "Semanal" },
  { id: "FECHA_ESPECIFICA", label: "Fecha puntual" },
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
  const { asignacionActiva } = useRuta() || {};
  const { location, getCurrentCoords } = useLocation() || {};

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
  const [zonaDetectadaGps, setZonaDetectadaGps] = useState(null);
  const [rutasSugeridasGps, setRutasSugeridasGps] = useState([]);
  const [zonaEditadaManual, setZonaEditadaManual] = useState(false);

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

  // Detección automática de zona y rutas sugeridas según ubicación GPS
  useEffect(() => {
    const lat = coordenadasEfectivas?.latitude;
    const lng = coordenadasEfectivas?.longitude;
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return;
    let activo = true;
    ClientesApi.detectarZonaPorCoordenadas?.(lat, lng)
      ?.then((info) => {
        if (!activo || !info) return;
        const nombreZona =
          info.zona_detectada?.nombre ||
          info.zona_detectada ||
          info.zona?.nombre ||
          info.nombre_zona ||
          null;
        const rutas = Array.isArray(info.rutas_sugeridas) ? info.rutas_sugeridas : [];
        if (nombreZona) {
          setZonaDetectadaGps(String(nombreZona));
          if (!zonaEditadaManual) {
            setZona(String(nombreZona));
          }
        }
        if (rutas.length > 0) {
          setRutasSugeridasGps(rutas);
        }
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [coordenadasEfectivas?.latitude, coordenadasEfectivas?.longitude, zonaEditadaManual]);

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
    let val = Math.max(0, Number(nuevaCantidad) || 0);
    if (modalidad === "ENTREGA_INMEDIATA") {
      const stockDisp = Number(stockPorProducto[presentacionId] || 0);
      val = Math.min(val, stockDisp);
    }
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

  const evaluacionStockHoy = useMemo(() => {
    const faltantes = itemsSeleccionados
      .map((it) => {
        const disponible = Number(stockPorProducto[it.presentacion_id] || 0);
        return {
          nombre: it.nombre,
          solicitado: it.cantidad,
          disponible,
          faltante: Math.max(0, it.cantidad - disponible),
        };
      })
      .filter((f) => f.faltante > 0);

    const stockRestanteTrasEntrega = Math.max(0, stockCamionTotal - totalBultosProgramados);
    return {
      tieneStock: stockCamionTotal > 0,
      faltantes,
      stockCamionTotal,
      totalSolicitado: totalBultosProgramados,
      stockRestanteTrasEntrega,
    };
  }, [itemsSeleccionados, stockPorProducto, stockCamionTotal, totalBultosProgramados]);

  const formatearMensajeZonaYRutas = (serverData) => {
    const zDet =
      serverData?.zona_detectada?.nombre ||
      serverData?.zona_detectada ||
      zonaDetectadaGps ||
      null;
    const rSug = Array.isArray(serverData?.rutas_sugeridas) && serverData.rutas_sugeridas.length > 0
      ? serverData.rutas_sugeridas
      : rutasSugeridasGps;

    const extras = [];
    if (zDet) {
      extras.push(`Zona detectada: ${zDet}`);
    }
    if (Array.isArray(rSug) && rSug.length > 0) {
      const nombresRutas = rSug
        .map((r) => (typeof r === "string" ? r : r.nombre || r.NombreRuta || r.ruta || `Ruta #${r.id || ""}`))
        .filter(Boolean)
        .join(", ");
      if (nombresRutas) {
        extras.push(`Rutas sugeridas para aprobación en Web: ${nombresRutas}`);
      }
    }
    return extras.length > 0 ? `\n\n${extras.join("\n")}` : "";
  };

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

      if (evaluacionStockHoy.faltantes.length > 0) {
        const detalleFalt = evaluacionStockHoy.faltantes
          .map((f) => `- ${f.nombre}: pidió ${f.solicitado}, disponible ${f.disponible}`)
          .join("\n");
        Alert.alert(
          "Stock Insuficiente en Camión",
          `Algunos productos superan tu stock sobrante a bordo:\n\n${detalleFalt}\n\nAjusta las cantidades o elige "Programar próxima visita".`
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

        const infoZonaRutas = formatearMensajeZonaYRutas(res?.data);
        if (res?.data?.zona_detectada && !zonaEditadaManual) {
          const zNombre =
            res.data.zona_detectada?.nombre || res.data.zona_detectada;
          if (zNombre) setZona(String(zNombre));
        }

        Alert.alert(
          res?.success ? "Visita Programada" : "Programación Guardada (Modo Local)",
          res?.success
            ? `Cliente registrado con ${descFreq}. Quedó enviado para aprobación rápida en Web.${infoZonaRutas}`
            : `Programación registrada en el teléfono con ${descFreq}. Se sincronizará automáticamente al conectar a internet.${infoZonaRutas}`,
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

        const infoZonaRutas = formatearMensajeZonaYRutas(res?.data);
        if (res?.data?.zona_detectada && !zonaEditadaManual) {
          const zNombre =
            res.data.zona_detectada?.nombre || res.data.zona_detectada;
          if (zNombre) setZona(String(zNombre));
        }

        setLoading(false);
        Alert.alert(
          res?.success ? "Cliente Registrado" : "Cliente Guardado (Modo Local)",
          res?.success
            ? `El cliente ha sido incorporado al padrón comercial de la empresa.${infoZonaRutas}`
            : `El cliente ha sido guardado en el teléfono y se sincronizará automáticamente con el servidor.${infoZonaRutas}`,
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
      subtitle="Registro en ruta"
      headerProps={{ showBackButton: true }}
      keyboardAvoiding
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* 1. Datos del Cliente (Comercial + Ubicación + GPS inline) */}
        <Card title="Datos del Cliente" icon={Store} style={styles.cardSection}>
          <Input
            label="Razón Social *"
            placeholder="Ej: Comercial Los Andes o Flores Rosa"
            value={razonSocial}
            onChangeText={setRazonSocial}
          />

          <Input
            label="Nombre Comercial"
            placeholder="Ej: Abarrotes La Esquina"
            value={nombreComercial}
            onChangeText={setNombreComercial}
          />

          <Input
            label="Propietario / Encargado"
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
                label="Teléfono"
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

          <View style={[styles.sectionDivider, { borderTopColor: colors.border }]}>
            <Input
              label="Dirección / Calle *"
              placeholder="Ej: Calle Junín #340 casi esq. Estudiantes"
              value={direccion}
              onChangeText={setDireccion}
            />

            <Input
              label="Zona / Barrio"
              placeholder="Ej: Mercado Campesino / San Roque"
              value={zona}
              onChangeText={(txt) => {
                setZonaEditadaManual(true);
                setZona(txt);
              }}
            />

            {(zonaDetectadaGps || rutasSugeridasGps.length > 0) && (
              <View
                style={[
                  styles.zonaSugerenciaBox,
                  {
                    backgroundColor: colors.infoLight,
                    borderColor: colors.infoBorder,
                  },
                ]}
              >
                <Compass size={15} color={colors.info} />
                <View style={{ flex: 1 }}>
                  {zonaDetectadaGps ? (
                    <Text style={[styles.zonaSugerenciaTitulo, { color: colors.info }]}>
                      Zona detectada por GPS: {zonaDetectadaGps}
                    </Text>
                  ) : null}
                  {rutasSugeridasGps.length > 0 && (
                    <Text style={[styles.zonaSugerenciaSub, { color: colors.textSecondary }]}>
                      Rutas sugeridas (Web):{" "}
                      {rutasSugeridasGps
                        .map((r) =>
                          typeof r === "string"
                            ? r
                            : r.nombre || r.NombreRuta || r.ruta || `Ruta #${r.id || ""}`
                        )
                        .filter(Boolean)
                        .join(", ")}
                    </Text>
                  )}
                </View>
              </View>
            )}

            <Input
              label="Referencia / Observaciones"
              placeholder="Ej: Frente al kiosco azul"
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              numberOfLines={2}
            />
          </View>

          {/* Punto GPS del Negocio inline */}
          <View style={[styles.gpsInlineBox, { borderTopColor: colors.border }]}>
            <View style={styles.gpsRow}>
              <MapPin
                size={16}
                color={coordenadasEfectivas ? colors.success : colors.warning}
                style={{ marginRight: 8 }}
              />
              <View style={styles.gpsInfo}>
                <Text style={[styles.gpsTitle, { color: colors.text }]}>
                  Punto GPS del Negocio
                </Text>
                <Text style={[styles.gpsSub, { color: colors.textSecondary }]}>
                  {coordenadasEfectivas
                    ? gpsManualActivado
                      ? "Ubicación aproximada de zona"
                      : `Señal lista (±${Math.round(coordenadasEfectivas.accuracy || 10)}m)`
                    : "Buscando señal GPS..."}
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
                <RotateCw size={16} color={colors.primaryText} />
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
                  <AlertCircle size={15} color={colors.warning} />
                  <Text style={[styles.fallbackTitle, { color: colors.warning }]}>
                    Sin señal GPS precisa
                  </Text>
                </View>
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
          </View>
        </Card>

        {/* 2. Modalidad de Atención */}
        <Card title="Modalidad de Atención" icon={Zap} style={styles.cardSection}>
          <View style={styles.modalidadesContainer}>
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
              <Zap
                size={18}
                color={modalidad === "ENTREGA_INMEDIATA" ? colors.success : colors.textSecondary}
              />
              <View style={styles.modalidadBody}>
                <Text
                  style={[
                    styles.modalidadTitulo,
                    {
                      color: modalidad === "ENTREGA_INMEDIATA" ? colors.success : colors.text,
                    },
                  ]}
                >
                  Entregar hoy mismo
                </Text>
                <Badge
                  text={stockCamionTotal > 0 ? `${stockCamionTotal} en camión` : "Sin stock"}
                  variant={stockCamionTotal > 0 ? "success" : "danger"}
                />
              </View>
              {modalidad === "ENTREGA_INMEDIATA" && <Check size={16} color={colors.success} />}
            </TouchableOpacity>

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
              <Calendar
                size={18}
                color={modalidad === "PROGRAMAR_ENTREGA" ? colors.warning : colors.textSecondary}
              />
              <View style={styles.modalidadBody}>
                <Text
                  style={[
                    styles.modalidadTitulo,
                    {
                      color: modalidad === "PROGRAMAR_ENTREGA" ? colors.warning : colors.text,
                    },
                  ]}
                >
                  Programar próxima visita
                </Text>
              </View>
              {modalidad === "PROGRAMAR_ENTREGA" && <Check size={16} color={colors.warning} />}
            </TouchableOpacity>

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
              <UserCheck
                size={18}
                color={modalidad === "SOLO_REGISTRO" ? colors.primaryText : colors.textSecondary}
              />
              <View style={styles.modalidadBody}>
                <Text
                  style={[
                    styles.modalidadTitulo,
                    {
                      color: modalidad === "SOLO_REGISTRO" ? colors.primaryText : colors.text,
                    },
                  ]}
                >
                  Solo registrar cliente
                </Text>
              </View>
              {modalidad === "SOLO_REGISTRO" && <Check size={16} color={colors.primaryText} />}
            </TouchableOpacity>
          </View>

          {modalidad === "ENTREGA_INMEDIATA" && (
            <>
              <View
                style={[
                  styles.paradaInlinePill,
                  {
                    backgroundColor: colors.successLight,
                    borderColor: colors.successBorder,
                  },
                ]}
              >
                <Text style={[styles.paradaInlineText, { color: colors.success }]}>
                  Parada #{paradaActualOrden + 1} en ruta
                </Text>
              </View>

              {/* Tarjeta de evaluación automática de stock sobrante en camión */}
              <View
                style={[
                  styles.stockSugerenciaCard,
                  !evaluacionStockHoy.tieneStock || evaluacionStockHoy.faltantes.length > 0
                    ? {
                        backgroundColor: colors.dangerLight,
                        borderColor: colors.dangerBorder,
                      }
                    : {
                        backgroundColor: colors.successLight,
                        borderColor: colors.successBorder,
                      },
                ]}
              >
                {!evaluacionStockHoy.tieneStock || evaluacionStockHoy.faltantes.length > 0 ? (
                  <AlertTriangle size={18} color={colors.danger} />
                ) : (
                  <CheckCircle2 size={18} color={colors.success} />
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.stockSugerenciaTitulo,
                      {
                        color:
                          !evaluacionStockHoy.tieneStock || evaluacionStockHoy.faltantes.length > 0
                            ? colors.danger
                            : colors.success,
                      },
                    ]}
                  >
                    {!evaluacionStockHoy.tieneStock
                      ? "Sin stock sobrante disponible a bordo"
                      : evaluacionStockHoy.faltantes.length > 0
                      ? "Stock insuficiente para algunos productos elegidos"
                      : `Stock a bordo suficiente (${evaluacionStockHoy.stockCamionTotal} bultos)`}
                  </Text>
                  <Text style={[styles.stockSugerenciaSub, { color: colors.textSecondary }]}>
                    {!evaluacionStockHoy.tieneStock
                      ? "Puedes registrar al cliente y programar su primera visita para la siguiente ruta."
                      : evaluacionStockHoy.faltantes.length > 0
                      ? evaluacionStockHoy.faltantes
                          .map((f) => `${f.nombre}: faltan ${f.faltante} u. (disp. ${f.disponible})`)
                          .join(" · ")
                      : evaluacionStockHoy.totalSolicitado > 0
                      ? `Pedido hoy: ${evaluacionStockHoy.totalSolicitado} bultos · Te quedarán ${evaluacionStockHoy.stockRestanteTrasEntrega} bultos sobrantes en camión.`
                      : "Selecciona los productos abajo; el tope máximo respeta tu stock real disponible en camión."}
                  </Text>
                </View>
              </View>
            </>
          )}
        </Card>

        {/* 3. Frecuencia de Visita y Catálogo (solo cuando modalidad !== SOLO_REGISTRO) */}
        {modalidad !== "SOLO_REGISTRO" && (
          <>
            <Card title="Frecuencia de Visita" icon={Clock} style={styles.cardSection}>
              <View style={styles.frecuenciasGrid}>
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
                    </TouchableOpacity>
                  );
                })}
              </View>

              {frecuenciaVisita === "SEMANAL" && (
                <View style={[styles.subSeccionProgramacion, { borderTopColor: colors.border }]}>
                  <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
                    Días de visita ({diasSemanaSeleccionados.length}) *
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
                              <Check
                                size={14}
                                color={colors.primaryText}
                                style={{ marginRight: 4 }}
                              />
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
                </View>
              )}

              {frecuenciaVisita === "FECHA_ESPECIFICA" && (
                <View style={[styles.subSeccionProgramacion, { borderTopColor: colors.border }]}>
                  <Text style={[styles.selectorLabel, { color: colors.textSecondary }]}>
                    Fecha de entrega (AAAA-MM-DD) *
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

            <Card
              title={
                modalidad === "ENTREGA_INMEDIATA"
                  ? "Productos a Entregar Hoy"
                  : "Pedido Habitual"
              }
              icon={Package}
              style={styles.cardSection}
            >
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
                      <Text style={[styles.productoNombre, { color: colors.text }]}>
                        {item.nombre}
                      </Text>
                      <Text style={[styles.productoPrecio, { color: colors.textSecondary }]}>
                        Bs. {precioRef.toFixed(2)} · Camión: {stockDisponible} u.
                      </Text>
                    </View>

                    <QuantityStepper
                      value={cantidad}
                      min={0}
                      max={modalidad === "ENTREGA_INMEDIATA" ? stockDisponible : 9999}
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
                    Total bultos
                  </Text>
                  <Text style={[styles.resumenValorBultos, { color: colors.primaryText }]}>
                    {totalBultosProgramados}
                  </Text>
                </View>
                <View style={styles.resumenCol}>
                  <Text style={[styles.resumenLabel, { color: colors.textSecondary }]}>
                    Monto estimado
                  </Text>
                  <Text style={[styles.resumenValorBs, { color: colors.success }]}>
                    Bs. {totalMontoEstimado.toFixed(2)}
                  </Text>
                </View>
              </View>
            </Card>
          </>
        )}

        {/* Botón de Acción Principal */}
        <View style={styles.submitContainer}>
          <Button
            title={
              modalidad === "ENTREGA_INMEDIATA"
                ? "Guardar Cliente y Entregar"
                : modalidad === "PROGRAMAR_ENTREGA"
                ? "Guardar Cliente y Programar"
                : "Guardar Cliente"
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
                : "Guardar Cliente"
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
  sectionDivider: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  gpsInlineBox: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  modalidadesContainer: {
    gap: 8,
  },
  modalidadCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
    gap: 10,
    minHeight: 48,
  },
  modalidadBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  modalidadTitulo: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  paradaInlinePill: {
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: "center",
  },
  paradaInlineText: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  stockSugerenciaCard: {
    marginTop: 10,
    padding: 10,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  stockSugerenciaTitulo: {
    fontSize: 12.5,
    fontWeight: "800",
    marginBottom: 2,
  },
  stockSugerenciaSub: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  zonaSugerenciaBox: {
    marginTop: 4,
    marginBottom: 10,
    padding: 10,
    borderRadius: 4,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  zonaSugerenciaTitulo: {
    fontSize: 12,
    fontWeight: "800",
  },
  zonaSugerenciaSub: {
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  frecuenciasGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 8,
  },
  freqChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
    minHeight: 44,
    minWidth: "47%",
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  freqChipLabel: {
    fontSize: 13,
    fontWeight: "700",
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
    minHeight: 44,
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
  fechaRapidaRow: {
    flexDirection: "row",
    gap: 6,
    marginBottom: 8,
  },
  btnFechaRapida: {
    flex: 1,
    minHeight: 44,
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
  productoPrecio: {
    fontSize: 11.5,
    marginTop: 3,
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
  gpsTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  gpsSub: {
    fontSize: 11.5,
    marginTop: 2,
  },
  refreshGpsBtn: {
    width: 44,
    height: 44,
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 10,
    borderWidth: 1,
  },
  fallbackContainer: {
    marginTop: 10,
    padding: 10,
    borderRadius: 4,
    borderWidth: 1,
  },
  fallbackHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  fallbackTitle: {
    fontSize: 12,
    fontWeight: "700",
  },
  fallbackButton: {
    minHeight: 44,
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
