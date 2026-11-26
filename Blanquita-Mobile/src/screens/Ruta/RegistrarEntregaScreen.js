import { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  Alert,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Modal,
  TextInput,
} from 'react-native';
import { Colors } from '../../constants/Colors';
import { useRuta } from '../../context/RutaContext';
import { useLocation } from '../../context/LocationContext';
import { Header } from '../../components/common/Header';
import { Card } from '../../components/common/Card';
import { Input } from '../../components/common/Input';
import { Button } from '../../components/common/Button';
import { SignaturePad } from '../../components/common/SignaturePad';
import { PhotoCapture } from '../../components/common/PhotoCapture';
import { ComprobanteModal } from '../../components/ruta/ComprobanteModal';
import { LogisticaApi } from '../../api/logisticaApi';
import { ClientesApi } from '../../api/clientesApi';
import { LocalDB } from '../../database/localDb';
import { SyncQueue } from '../../database/syncQueue';
import SyncService from '../../services/syncService';
import { obtenerODesarrollarIdDispositivo } from '../../services/secureStorage';
import {
  calcularTotalEntrega,
  redondearDosDecimales,
  validarCoherenciaCobro,
} from '../../utils/calculoEntrega';
import { resolverCantidadEsperada } from '../../utils/calculoCantidadEsperada';
export { resolverCantidadEsperada };
import {
  PackageCheck,
  UserCheck,
  MapPin,
  RotateCw,
  Gift,
  Truck,
  FileCheck2,
  DollarSign,
  CreditCard,
  AlertTriangle,
  Building,
  Plus,
  Minus,
  PlusCircle,
  X,
  CheckCircle2,
  Clock,
  Layers,
} from 'lucide-react-native';

export function normalizarProductoCamion(item) {
  if (!item) return null;
  const presentacion_id = Number(
    item.presentacion_id ??
    item.id_presentacion ??
    item.IdPresentacion ??
    item.id_producto ??
    item.id ??
    0
  );
  const producto_nombre = String(
    item.nombre_producto ??
    item.producto_nombre ??
    item.NombreProducto ??
    item.nombre_presentacion ??
    item.nombre ??
    item.NombrePresentacion ??
    item.producto ??
    item.Producto ??
    item.presentacion?.nombre_producto ??
    item.presentacion?.nombre ??
    item.descripcion ??
    (presentacion_id > 0 ? `Producto #${presentacion_id}` : 'Producto')
  );
  const saldo_camion = Number(
    item.cantidad_remanente ??
    item.saldo_camion ??
    item.saldoCamion ??
    item.stock_actual ??
    item.saldo ??
    item.cantidad ??
    item.cantidad_disponible ??
    0
  );
  const precio_unitario = Number(
    item.precio_vigente_actual ??
    item.precio_vigente_carga ??
    item.precio_vigente ??
    item.precio_salida ??
    item.precio_unitario ??
    item.precio ??
    0
  );

  return {
    ...item,
    presentacion_id,
    IdPresentacion: presentacion_id,
    id: presentacion_id,
    producto_nombre,
    nombre_producto: producto_nombre,
    nombre: producto_nombre,
    saldo_camion,
    cantidad_remanente: saldo_camion,
    stock_actual: saldo_camion,
    cantidad_disponible: saldo_camion,
    precio_unitario,
    precio_vigente: precio_unitario,
  };
}

export const RegistrarEntregaScreen = ({ route, navigation }) => {
  const { parada, pedido } = route.params || {};
  const {
    registrarEntrega,
    comprobanteActual,
    cerrarComprobante,
    inventarioCamion: inventarioContext,
    cargarInventarioCamion,
    asignacionActiva,
  } = useRuta();
  const { location, getCurrentCoords } = useLocation();

  // Detección de Modo Corrección de Entrega Rechazada por 422/4xx (Fase 3 y 4)
  const modoCorreccion = Boolean(
    route.params?.modoCorreccion ||
    String(parada?.estado || parada?.Estado || '').toUpperCase() === 'REQUIERE_CORRECCION' ||
    parada?.operacionId
  );
  const operacionIdRechazada = route.params?.operacionId || parada?.operacionId || null;
  const errorPrevioServidor = route.params?.errorPrevio || parada?.errorSincronizacion || null;
  const payloadRechazado = route.params?.payloadOriginal || parada?.payloadRechazado || null;

  // Stock en camión cargado por el chofer (con fallback a local)
  const [inventarioCamion, setInventarioCamion] = useState([]);

  // Estado/Incidencia flexible de la visita (Paso 2)
  // 'NORMAL' | 'PIDIO_MAS' | 'PIDIO_MENOS' | 'ATRASO' | 'REPROGRAMAR'
  const [situacionVisita, setSituacionVisita] = useState(() => {
    return payloadRechazado?.incidencia || 'NORMAL';
  });
  const [situacionForzadaManual, setSituacionForzadaManual] = useState(false);

  // Modal para agregar productos desde el inventario del camión
  const [modalAgregarCamionVisible, setModalAgregarCamionVisible] = useState(false);
  const [busquedaModalCamion, setBusquedaModalCamion] = useState('');
  const [cantidadesModalCamion, setCantidadesModalCamion] = useState({});

  // 1. Productos a entregar: cantidades 100% editables
  const [items, setItems] = useState(() => {
    // Si viene de modo corrección con payload previo rechazado
    if (payloadRechazado && Array.isArray(payloadRechazado.items_entregados) && payloadRechazado.items_entregados.length > 0) {
      return payloadRechazado.items_entregados.map((it, idx) => ({
        id: it.id || idx,
        presentacion_id: it.presentacion_id || it.id_presentacion || idx + 1,
        producto_nombre: it.producto_nombre || `Producto #${it.presentacion_id}`,
        cantidadPedida: Number(it.cantidad || 1),
        cantidadYaEntregada: 0,
        cantidadPendiente: Number(it.cantidad || 1),
        cantidadAEntregar: Number(it.cantidad || 1),
        precio_unitario: Number(it.precio_unitario || 0),
        es_bandeo: Boolean(it.es_cortesia_bandeo || it.es_bandeo),
        valor_bandeo: 0,
        es_agregado_camion: false,
      }));
    }

    const baseItems = pedido?.items || parada?.PedidosPendientes || [];
    const invFuente = inventarioContext || [];
    return baseItems.map((i, idx) => {
      const presId = i.id_presentacion || i.presentacion_id || i.IdPresentacion || i.id || idx + 1;
      const itemCat = invFuente.find(
        (c) => Number(c.presentacion_id || c.IdPresentacion || c.id) === Number(presId)
      );
      const resEsperada = resolverCantidadEsperada(i, parada, pedido);
      const pedida = resEsperada.cantidadEsperada > 0 ? resEsperada.cantidadEsperada : Number(i.cantidad_esperada ?? i.cantidad ?? i.Cantidad ?? 0);
      const yaEntregada = Number(i.cantidad_entregada_previa ?? i.ya_entregada ?? 0);
      const pendiente = Math.max(0, pedida - yaEntregada);
      const precio = Number(
        i.precio_unitario || i.PrecioUnitarioAplicado || i.precio || itemCat?.precio_unitario || itemCat?.precio_vigente_carga || 0
      );
      const nombreItem =
        i.nombre_producto ||
        i.producto_nombre ||
        i.NombreProducto ||
        itemCat?.nombre_producto ||
        itemCat?.producto_nombre ||
        itemCat?.nombre ||
        `Producto #${presId}`;
      const unidadItem =
        i.unidad || i.tipo_contenedor || i.TipoContenedor || itemCat?.tipo_contenedor || 'unidad';
      const codigoItem =
        i.codigo_presentacion || i.CodigoPresentacion || itemCat?.codigo_presentacion || '';
      return {
        id: i.id || idx,
        presentacion_id: presId,
        id_presentacion: presId,
        producto_nombre: nombreItem,
        nombre_producto: nombreItem,
        codigo_presentacion: codigoItem,
        unidad: unidadItem,
        stock_camion: i.stock_camion ?? itemCat?.cantidad_remanente ?? itemCat?.saldo_camion ?? null,
        cantidadPedida: pedida,
        cantidadEsperada: pedida,
        fuenteEsperada: resEsperada.fuente,
        etiquetaEsperada: pedida > 0 ? `${pedida} ${unidadItem}` : resEsperada.etiqueta,
        cantidadYaEntregada: yaEntregada,
        cantidadPendiente: pendiente,
        cantidadAEntregar: pendiente, // Precargado con la cantidad esperada pendiente
        precio_unitario: precio,
        es_bandeo: Boolean(i.es_bandeo || i.EsBandeo || i.es_cortesia_bandeo),
        valor_bandeo: Number(i.valor_bandeo || i.ValorBandeo || 0),
        es_agregado_camion: false,
      };
    });
  });

  // 2. Sección "Pago de esta entrega"
  // 'COMPLETO' (todo hoy) | 'PARCIAL' (pago hoy + crédito) | 'CREDITO' (sin pago hoy)
  const [condicionPago, setCondicionPago] = useState('COMPLETO');
  const [metodoPago, setMetodoPago] = useState('EFECTIVO'); // 'EFECTIVO' | 'QR' | 'TRANSFERENCIA' | 'MIXTO'

  // Pagos en tramos (inicializados con payload rechazado si existe)
  const [montoEfectivo, setMontoEfectivo] = useState(() => {
    if (payloadRechazado?.cobro?.pagos) {
      const p = payloadRechazado.cobro.pagos.find((x) => String(x.metodo).toUpperCase() === 'EFECTIVO');
      return p ? String(p.monto) : '';
    }
    return '';
  });
  const [montoQr, setMontoQr] = useState(() => {
    if (payloadRechazado?.cobro?.pagos) {
      const p = payloadRechazado.cobro.pagos.find((x) => String(x.metodo).toUpperCase() === 'QR');
      return p ? String(p.monto) : '';
    }
    return '';
  });
  const [refQr, setRefQr] = useState('');
  const [fotoQrUri, setFotoQrUri] = useState(null);

  const [montoTransf, setMontoTransf] = useState(() => {
    if (payloadRechazado?.cobro?.pagos) {
      const p = payloadRechazado.cobro.pagos.find((x) => String(x.metodo).toUpperCase() === 'TRANSFERENCIA');
      return p ? String(p.monto) : '';
    }
    return '';
  });
  const [refTransf, setRefTransf] = useState('');
  const [fotoTransfUri, setFotoTransfUri] = useState(null);

  // Crédito
  const [plazoDias, setPlazoDias] = useState('15');
  const [cuotasCredito, setCuotasCredito] = useState('1');

  // Excedente y saldo a favor justificado
  const [saldoAFavorHabilitado, setSaldoAFavorHabilitado] = useState(() => {
    return Boolean(payloadRechazado?.excedente || payloadRechazado?.cobro?.excedente);
  });
  const [motivoExcedente, setMotivoExcedente] = useState(() => {
    return payloadRechazado?.motivo_excedente || payloadRechazado?.cobro?.motivo_excedente || '';
  });

  // Datos de entrega y firmas
  const [receptorNombre, setReceptorNombre] = useState(() => {
    return (
      payloadRechazado?.recibido_por ||
      parada?.cliente?.razon_social ||
      parada?.NombreCliente ||
      parada?.NombrePuntoVenta ||
      ''
    );
  });
  const [receptorCi, setReceptorCi] = useState(() => {
    return payloadRechazado?.ci_receptor || parada?.cliente?.nit_ci || parada?.cliente?.ci || '';
  });
  const [observaciones, setObservaciones] = useState(() => {
    return payloadRechazado?.observacion || payloadRechazado?.observaciones || '';
  });
  const [firmaChofer, setFirmaChofer] = useState(() => {
    return payloadRechazado?.firma_chofer || null;
  });
  const [pinChofer, setPinChofer] = useState('');
  const [firmaCliente, setFirmaCliente] = useState(() => {
    return payloadRechazado?.firma_cliente || null;
  });
  const [clienteRechazaFirma, setClienteRechazaFirma] = useState(false);
  const [motivoNegativaCliente, setMotivoNegativaCliente] = useState('');
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [gettingGps, setGettingGps] = useState(false);

  const esNuevoClienteEnRuta = Boolean(
    route.params?.esNuevoClienteEnRuta ||
    route.params?.nuevoClientePayload ||
    parada?.EsNuevoEnCampo
  );
  const [comprobanteLocal, setComprobanteLocal] = useState(null);

  // Cargar inventario del camión mapeando defensivamente todas las variantes de nombres de campos
  const refrescarStockCamion = async () => {
    let itemsCamion = [];
    // 1. Usar inventario de contexto si está disponible
    if (inventarioContext && Array.isArray(inventarioContext) && inventarioContext.length > 0) {
      itemsCamion = inventarioContext.map(normalizarProductoCamion).filter(Boolean);
    }

    const faltanNombres =
      itemsCamion.length === 0 ||
      itemsCamion.some((it) => !it.producto_nombre || String(it.producto_nombre).startsWith('Producto #'));

    // 2. Si está vacío o faltan nombres reales, consultar a la API de Mi Inventario (que sí incluye nombre_producto)
    if (faltanNombres) {
      let itemsEnriquecidos = [];
      try {
        const datos = await LogisticaApi.obtenerMiInventarioCamion();
        const raw = Array.isArray(datos) ? datos : (datos?.items || []);
        if (raw && raw.length > 0) {
          itemsEnriquecidos = raw.map(normalizarProductoCamion).filter(Boolean);
          LocalDB.guardarInventarioCamion({
            items: itemsEnriquecidos,
            total_saldo_camion: itemsEnriquecidos.reduce((s, it) => s + (it.saldo_camion || 0), 0),
          });
        }
      } catch (_e) {}

      // 3. Fallback a caché local si falló la API
      if (itemsEnriquecidos.length === 0) {
        try {
          const localInv = await LocalDB.obtenerInventarioCamion();
          const raw = Array.isArray(localInv) ? localInv : (localInv?.items || []);
          if (raw && raw.length > 0) {
            itemsEnriquecidos = raw.map(normalizarProductoCamion).filter(Boolean);
          }
        } catch (_e) {}
      }

      if (itemsEnriquecidos.length > 0) {
        if (itemsCamion.length === 0) {
          itemsCamion = itemsEnriquecidos;
        } else {
          itemsCamion = itemsCamion.map((it) => {
            const match = itemsEnriquecidos.find(
              (enr) => Number(enr.presentacion_id) === Number(it.presentacion_id)
            );
            if (!match) return it;
            const nombreValido =
              it.producto_nombre && !String(it.producto_nombre).startsWith('Producto #')
                ? it.producto_nombre
                : match.producto_nombre;
            return {
              ...match,
              ...it,
              producto_nombre: nombreValido,
              nombre_producto: nombreValido,
              nombre: nombreValido,
              codigo_presentacion: it.codigo_presentacion || match.codigo_presentacion || '',
              tipo_contenedor: it.tipo_contenedor || match.tipo_contenedor || '',
            };
          });
        }
      }
    }

    if (itemsCamion.length > 0) {
      setInventarioCamion(itemsCamion);
      return itemsCamion;
    }
    return [];
  };

  const handleAbrirModalAgregarCamion = async () => {
    setBusquedaModalCamion('');
    setCantidadesModalCamion({});
    await refrescarStockCamion();
    setModalAgregarCamionVisible(true);
  };

  useEffect(() => {
    let activo = true;
    async function cargarStockInicial() {
      const itemsCargados = await refrescarStockCamion();
      if (!activo) return;

      if (itemsCargados && itemsCargados.length > 0) {
        // Solo enriquecer nombres/precios/stock de productos ya pedidos por el cliente;
        // si el cliente no tiene productos registrados/pedidos, la lista debe quedar vacía.
        setItems((prevItems) => {
          if (prevItems.length === 0) return prevItems;
          return prevItems.map((it) => {
            const presId = Number(it.presentacion_id || it.id_presentacion || it.id);
            const match = itemsCargados.find(
              (c) => Number(c.presentacion_id || c.IdPresentacion || c.id) === presId
            );
            if (!match) return it;
            const nombreActual = String(it.producto_nombre || '');
            const nombreResuelto = (!nombreActual || nombreActual.startsWith('Producto #'))
              ? (match.producto_nombre || match.nombre_producto || nombreActual)
              : nombreActual;
            return {
              ...it,
              producto_nombre: nombreResuelto,
              nombre_producto: nombreResuelto,
              precio_unitario: it.precio_unitario > 0 ? it.precio_unitario : Number(match.precio_unitario || 0),
              stock_camion: match.saldo_camion ?? it.stock_camion,
            };
          });
        });
      }
    }
    cargarStockInicial();
    return () => {
      activo = false;
    };
  }, [esNuevoClienteEnRuta]);

  const handleRefrescarGps = async () => {
    setGettingGps(true);
    await getCurrentCoords();
    setGettingGps(false);
  };

  // Helper para auto-sugerir situación si no fue forzada a mano
  const autoSugerirSituacion = (listaItems) => {
    if (situacionForzadaManual) return;
    const hayPidioMas = listaItems.some(
      (it) => it.es_agregado_camion || ((it.cantidadEsperada ?? it.cantidadPedida ?? 0) > 0 && it.cantidadAEntregar > (it.cantidadEsperada ?? it.cantidadPedida))
    );
    const hayPidioMenos = listaItems.some(
      (it) => !it.es_agregado_camion && (it.cantidadEsperada ?? it.cantidadPedida ?? 0) > 0 && it.cantidadAEntregar < (it.cantidadEsperada ?? it.cantidadPedida)
    );

    if (hayPidioMas) {
      setSituacionVisita('PIDIO_MAS');
    } else if (hayPidioMenos) {
      setSituacionVisita('PIDIO_MENOS');
    } else {
      setSituacionVisita('NORMAL');
    }
  };

  // Manejo de edición directa de cantidad (Control 100% editable)
  const handleCambiarCantidadAEntregar = (index, valorTexto) => {
    const rawNum = parseFloat(valorTexto);
    const num = isNaN(rawNum) ? 0 : Math.max(0, rawNum);

    const itemActual = items[index];
    if (!itemActual) return;

    const itemCamion = inventarioCamion.find(
      (s) => (s.presentacion_id || s.IdPresentacion || s.id) === itemActual.presentacion_id
    );
    const saldoCamion = Number(
      itemCamion?.saldo_camion ?? itemCamion?.cantidad_remanente ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 9999
    );

    const cantidadFinal = Math.min(num, saldoCamion);

    if (num > saldoCamion) {
      Alert.alert(
        'Límite de Stock en Camión',
        `Solo dispones de ${saldoCamion} bultos en tu camión para "${itemActual.producto_nombre}". Se fijó al stock máximo disponible.`
      );
    }

    setItems((prev) => {
      const actualizados = prev.map((item, i) =>
        i === index ? { ...item, cantidadAEntregar: cantidadFinal } : item
      );
      autoSugerirSituacion(actualizados);
      return actualizados;
    });
  };

  // Incrementar en 1 (botón grande [+])
  const handleIncrementarCantidad = (index) => {
    const itemActual = items[index];
    if (!itemActual) return;

    const itemCamion = inventarioCamion.find(
      (s) => (s.presentacion_id || s.IdPresentacion || s.id) === itemActual.presentacion_id
    );
    const saldoCamion = Number(
      itemCamion?.saldo_camion ?? itemCamion?.cantidad_remanente ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 9999
    );

    const actual = itemActual.cantidadAEntregar || 0;
    if (actual >= saldoCamion) {
      Alert.alert(
        'Stock Máximo Alcanzado',
        `Solo dispones de ${saldoCamion} bultos en tu camión para "${itemActual.producto_nombre}".`
      );
      return;
    }

    setItems((prev) => {
      const actualizados = prev.map((item, i) =>
        i === index ? { ...item, cantidadAEntregar: actual + 1 } : item
      );
      autoSugerirSituacion(actualizados);
      return actualizados;
    });
  };

  // Decrementar en 1 (botón grande [-])
  const handleDecrementarCantidad = (index) => {
    const itemActual = items[index];
    if (!itemActual) return;

    const actual = itemActual.cantidadAEntregar || 0;
    if (actual <= 0) return;

    setItems((prev) => {
      const actualizados = prev.map((item, i) =>
        i === index ? { ...item, cantidadAEntregar: Math.max(0, actual - 1) } : item
      );
      autoSugerirSituacion(actualizados);
      return actualizados;
    });
  };

  // Agregar producto desde el inventario del camión con cantidad explícita
  const handleAgregarProductoDelCamion = (prodCamion, cantidadSolicitada = 1) => {
    const presId = prodCamion.presentacion_id || prodCamion.IdPresentacion || prodCamion.id;
    const nombreProd = prodCamion.producto_nombre || prodCamion.nombre_producto || prodCamion.nombre || `Producto #${presId}`;
    const precioProd = Number(prodCamion.precio_vigente_actual ?? prodCamion.precio_vigente_carga ?? prodCamion.precio_unitario ?? prodCamion.precio ?? 0);
    const saldo = Number(
      prodCamion.saldo_camion ?? prodCamion.cantidad_remanente ?? prodCamion.cantidad_disponible ?? prodCamion.cantidad ?? 0
    );
    const qty = Math.max(1, Math.floor(Number(cantidadSolicitada) || 1));

    if (saldo <= 0) {
      Alert.alert('Sin Stock', `No queda stock disponible en el camión para "${nombreProd}".`);
      return;
    }

    setItems((prev) => {
      const indexExistente = prev.findIndex(
        (it) => (it.presentacion_id || it.IdPresentacion || it.id) === presId
      );

      if (indexExistente >= 0) {
        const itemExistente = prev[indexExistente];
        const disponibleRestante = Math.max(0, saldo - Number(itemExistente.cantidadAEntregar || 0));
        if (disponibleRestante <= 0) {
          Alert.alert(
            'Límite de Stock',
            `Ya tienes todos los ${saldo} bultos disponibles de "${nombreProd}" agregados a la entrega.`
          );
          return prev;
        }
        const incremento = Math.min(qty, disponibleRestante);
        const actualizados = prev.map((it, idx) =>
          idx === indexExistente ? { ...it, cantidadAEntregar: Number(it.cantidadAEntregar || 0) + incremento } : it
        );
        autoSugerirSituacion(actualizados);
        return actualizados;
      }

      const cantidadFinal = Math.min(qty, saldo);
      const nuevoItem = {
        id: `camion-${presId}-${Date.now()}`,
        presentacion_id: presId,
        id_presentacion: presId,
        producto_nombre: nombreProd,
        nombre_producto: nombreProd,
        codigo_presentacion: prodCamion.codigo_presentacion || '',
        cantidadPedida: 0,
        cantidadYaEntregada: 0,
        cantidadPendiente: 0,
        cantidadAEntregar: cantidadFinal,
        precio_unitario: precioProd,
        stock_camion: saldo,
        es_bandeo: Boolean(prodCamion.es_bandeo),
        valor_bandeo: Number(prodCamion.valor_bandeo || 0),
        es_agregado_camion: true,
      };

      const actualizados = [...prev, nuevoItem];
      autoSugerirSituacion(actualizados);
      return actualizados;
    });

    setModalAgregarCamionVisible(false);
  };

  // Selección manual de situación de visita
  const handleSeleccionarSituacion = (clave) => {
    if (clave === 'REPROGRAMAR') {
      Alert.alert(
        'Reprogramar o Reportar Incidencia',
        '¿Desea registrar esta visita como no concretada / no entregada?',
        [
          { text: 'Seguir editando entrega', style: 'cancel' },
          {
            text: 'Ir a Reportar Incidencia',
            style: 'destructive',
            onPress: () => navigation.goBack(),
          },
        ]
      );
      return;
    }
    setSituacionForzadaManual(true);
    setSituacionVisita(clave);
  };

  // Botones de acción rápida por ítem: fijar cantidad exacta
  const handleFijarCantidad = (index, cantidadDeseada) => {
    const itemActual = items[index];
    if (!itemActual) return;
    const itemCamion = inventarioCamion.find(
      (s) => (s.presentacion_id || s.IdPresentacion || s.id) === itemActual.presentacion_id
    );
    const saldoCamion = Number(
      itemCamion?.saldo_camion ?? itemCamion?.cantidad_remanente ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 9999
    );
    const cantidadFinal = Math.max(0, Math.min(cantidadDeseada, saldoCamion));

    setItems((prev) => {
      const actualizados = prev.map((item, i) =>
        i === index ? { ...item, cantidadAEntregar: cantidadFinal } : item
      );
      autoSugerirSituacion(actualizados);
      return actualizados;
    });
  };

  // Ajustar cobro automáticamente al total entregado
  const handleAjustarCobroAlTotal = (total) => {
    const totalRedondeado = redondearDosDecimales(total);
    if (metodoPago === 'EFECTIVO' || condicionPago === 'COMPLETO') {
      setMontoEfectivo(totalRedondeado > 0 ? totalRedondeado.toFixed(2) : '');
      setMontoQr('');
      setMontoTransf('');
    } else if (metodoPago === 'QR') {
      setMontoQr(totalRedondeado > 0 ? totalRedondeado.toFixed(2) : '');
      setMontoEfectivo('');
      setMontoTransf('');
    } else if (metodoPago === 'TRANSFERENCIA') {
      setMontoTransf(totalRedondeado > 0 ? totalRedondeado.toFixed(2) : '');
      setMontoEfectivo('');
      setMontoQr('');
    }
    setSaldoAFavorHabilitado(false);
    setMotivoExcedente('');
  };

  // Cálculo canónico de totales usando función compartida
  const totalBultosAEntregar = useMemo(() => {
    return items.reduce((acc, item) => acc + (item.cantidadAEntregar || 0), 0);
  }, [items]);

  const totalMontoEntrega = useMemo(() => {
    const calc = calcularTotalEntrega(
      items.map((it) => ({
        cantidad: it.cantidadAEntregar || 0,
        precio_unitario: it.precio_unitario || 0,
        es_bandeo: it.es_bandeo,
        es_cortesia_bandeo: it.es_bandeo,
      }))
    );
    return calc.total;
  }, [items]);

  // Si cambia el total y es pago completo con un solo método, ajustar monto sugerido de forma reactiva
  useEffect(() => {
    if (condicionPago === 'COMPLETO') {
      if (metodoPago === 'EFECTIVO') {
        setMontoEfectivo(totalMontoEntrega > 0 ? totalMontoEntrega.toFixed(2) : '');
        setMontoQr('');
        setMontoTransf('');
      } else if (metodoPago === 'QR') {
        setMontoQr(totalMontoEntrega > 0 ? totalMontoEntrega.toFixed(2) : '');
        setMontoEfectivo('');
        setMontoTransf('');
      } else if (metodoPago === 'TRANSFERENCIA') {
        setMontoTransf(totalMontoEntrega > 0 ? totalMontoEntrega.toFixed(2) : '');
        setMontoEfectivo('');
        setMontoQr('');
      }
    } else if (condicionPago === 'CREDITO') {
      setMontoEfectivo('');
      setMontoQr('');
      setMontoTransf('');
    }
  }, [condicionPago, metodoPago, totalMontoEntrega]);

  // Cálculos de importes de pago
  const efNum = parseFloat(montoEfectivo) || 0;
  const qrNum = parseFloat(montoQr) || 0;
  const trNum = parseFloat(montoTransf) || 0;
  const totalPagadoAhora = redondearDosDecimales(efNum + qrNum + trNum);

  const cobroExcedeEntrega = totalPagadoAhora > (totalMontoEntrega + 0.05);
  const excedenteMonto = cobroExcedeEntrega ? redondearDosDecimales(totalPagadoAhora - totalMontoEntrega) : 0;
  const excedenteJustificado = saldoAFavorHabilitado && motivoExcedente.trim().length > 0;

  const saldoCreditoCalculado = useMemo(() => {
    if (condicionPago === 'COMPLETO') return 0;
    if (condicionPago === 'CREDITO') return totalMontoEntrega;
    return Math.max(0, redondearDosDecimales(totalMontoEntrega - totalPagadoAhora));
  }, [condicionPago, totalMontoEntrega, totalPagadoAhora]);

  // Validación de fotos obligatorias para QR y Transferencia
  const faltaFotoQr = qrNum > 0 && !fotoQrUri;
  const faltaFotoTransf = trNum > 0 && !fotoTransfUri;
  const faltaFotoObligatoria = faltaFotoQr || faltaFotoTransf;

  // Validación de balance con soporte de saldo a favor / excedente justificado
  const balanceCorrecto = useMemo(() => {
    if (totalMontoEntrega === 0) return true;
    if (cobroExcedeEntrega) {
      return excedenteJustificado;
    }
    if (condicionPago === 'COMPLETO') {
      return Math.abs(totalPagadoAhora - totalMontoEntrega) < 0.05;
    }
    if (condicionPago === 'PARCIAL') {
      return totalPagadoAhora > 0 && totalPagadoAhora < totalMontoEntrega;
    }
    if (condicionPago === 'CREDITO') {
      return totalPagadoAhora === 0;
    }
    return false;
  }, [condicionPago, totalMontoEntrega, totalPagadoAhora, cobroExcedeEntrega, excedenteJustificado]);

  // Confirmar entrega y cobro
  const handleConfirmarEntregaYCobro = async () => {
    if (!receptorNombre.trim()) {
      Alert.alert('Faltan Datos', 'Ingrese el nombre de la persona que recibe la mercadería.');
      return;
    }

    if (totalBultosAEntregar <= 0) {
      Alert.alert('Cantidad Inválida', 'La cantidad a entregar debe ser mayor a 0 bultos.');
      return;
    }

    // Validar stock disponible en camión (sin bloquear registro por catálogo desincronizado)
    let faltaCatalogo = false;
    for (const item of items) {
      if (item.cantidadAEntregar <= 0) continue;
      const nom = String(item.producto_nombre || '').trim();
      const precioNum = Number(item.precio_unitario || 0);
      if (!nom || nom.startsWith('Producto #') || (precioNum <= 0 && !item.es_bandeo)) {
        faltaCatalogo = true;
      }
      const itemCamion = inventarioCamion.find(
        (c) => (c.presentacion_id || c.IdPresentacion || c.id) === item.presentacion_id
      );
      const stockDisponible = Number(
        item.stock_camion ?? itemCamion?.saldo_camion ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 9999
      );
      if (item.cantidadAEntregar > stockDisponible) {
        Alert.alert(
          'Stock Insuficiente en Camión',
          `Solo dispones de ${stockDisponible} en tu camión para "${item.producto_nombre}". Ingresaste ${item.cantidadAEntregar}.`
        );
        return;
      }
    }
    if (faltaCatalogo) {
      Alert.alert(
        'Sincroniza el catálogo',
        'Algunos productos no tienen catálogo local completo; puedes continuar el registro y luego presionar Re-sincronizar.',
        [
          { text: 'Re-sincronizar', onPress: () => cargarInventarioCamion && cargarInventarioCamion() },
          { text: 'Continuar', style: 'default' },
        ]
      );
    }

    if (!condicionPago) {
      Alert.alert('Condición de Pago', 'Debe seleccionar la condición de pago de esta entrega.');
      return;
    }

    if (cobroExcedeEntrega && !excedenteJustificado) {
      Alert.alert(
        'Cobro Excede Entrega',
        `El importe cobrado (Bs. ${totalPagadoAhora.toFixed(2)}) excede el total de la entrega (Bs. ${totalMontoEntrega.toFixed(2)}) en Bs. ${excedenteMonto.toFixed(2)}.\n\nPresione "Ajustar al total entregado" o habilite "Registrar excedente como saldo a favor" e ingrese el motivo.`
      );
      return;
    }

    if (!balanceCorrecto) {
      if (condicionPago === 'COMPLETO') {
        Alert.alert(
          'Monto Incompleto',
          `El total de la entrega es Bs. ${totalMontoEntrega.toFixed(2)} pero la suma de pagos es Bs. ${totalPagadoAhora.toFixed(2)}.`
        );
      } else if (condicionPago === 'PARCIAL') {
        Alert.alert(
          'Pago Parcial Inválido',
          `En pago parcial el importe pagado ahora (Bs. ${totalPagadoAhora.toFixed(2)}) debe ser mayor a 0 y menor al total (Bs. ${totalMontoEntrega.toFixed(2)}).`
        );
      } else {
        Alert.alert('Cobro Inválido', 'Verifique los importes ingresados.');
      }
      return;
    }

    if (faltaFotoObligatoria) {
      Alert.alert(
        'Comprobante Obligatorio',
        'Debe tomar o adjuntar la fotografía del comprobante de depósito para pagos mediante QR o Transferencia bancaria.'
      );
      return;
    }

    if (!firmaChofer) {
      Alert.alert('Firma del Chofer Requerida', 'El chofer debe estampar su firma digital táctil obligatoria.');
      return;
    }

    if (!pinChofer || pinChofer.trim().length < 4) {
      Alert.alert('PIN de Chofer Requerido', 'Debe ingresar su PIN de autorización de 4 a 6 dígitos en memoria.');
      return;
    }

    if (!clienteRechazaFirma && !firmaCliente) {
      Alert.alert('Firma del Cliente Requerida', 'El cliente o receptor debe estampar su firma digital táctil, o active la opción de cliente no firma.');
      return;
    }

    if (clienteRechazaFirma && (!motivoNegativaCliente || motivoNegativaCliente.trim().length < 10)) {
      Alert.alert('Motivo de Negativa Requerido', 'Debe especificar el motivo por el cual el cliente no firma (mínimo 10 caracteres).');
      return;
    }

    setLoading(true);

    const idDispositivo = await obtenerODesarrollarIdDispositivo().catch(() => null);

    // Determinar si tipo_entrega es TOTAL o PARCIAL
    const cantidadesModificadas = items.some(
      (it) => it.es_agregado_camion || it.cantidadAEntregar !== it.cantidadPedida
    );
    const tipoEntregaFinal =
      situacionVisita === 'NORMAL' && !cantidadesModificadas ? 'TOTAL' : 'PARCIAL';

    // Construcción del bloque cobro unificado
    const listaPagos = [];
    if (efNum > 0) {
      listaPagos.push({
        metodo: 'EFECTIVO',
        monto: efNum,
        numero_referencia: null,
        id_comprobante_archivo: null,
      });
    }
    if (qrNum > 0) {
      listaPagos.push({
        metodo: 'QR',
        monto: qrNum,
        numero_referencia: refQr.trim() || `QR-${Date.now().toString().slice(-6)}`,
        id_comprobante_archivo: null,
        foto_uri: fotoQrUri,
      });
    }
    if (trNum > 0) {
      listaPagos.push({
        metodo: 'TRANSFERENCIA',
        monto: trNum,
        numero_referencia: refTransf.trim() || `TR-${Date.now().toString().slice(-6)}`,
        id_comprobante_archivo: null,
        foto_uri: fotoTransfUri,
      });
    }

    const dias = parseInt(plazoDias, 10) || 15;
    const fechaVenc = new Date();
    fechaVenc.setDate(fechaVenc.getDate() + dias);
    const fechaVencStr = fechaVenc.toISOString().split('T')[0];

    const bloqueCobro = {
      monto_total: totalMontoEntrega,
      pagos: listaPagos,
      credito:
        saldoCreditoCalculado > 0
          ? {
              saldo: saldoCreditoCalculado,
              plazo_dias: dias,
              cuotas: parseInt(cuotasCredito, 10) || 1,
              fecha_vencimiento: fechaVencStr,
            }
          : null,
    };

    let obsCompuesta = observaciones.trim();
    if (situacionVisita && !obsCompuesta.includes(`[${situacionVisita}]`)) {
      obsCompuesta = `[${situacionVisita}] ${obsCompuesta}`.trim();
    }

    const idPvFinal = Number(parada?.idPuntoVenta || parada?.id_punto_venta || parada?.IdPuntoVenta || parada?.id || 0);
    const idCliFinal = Number(
      parada?.idCliente ||
      parada?.id_cliente ||
      parada?.IdCliente ||
      parada?.cliente?.id ||
      parada?.cliente_id ||
      0
    ) || null;
    const idAsigFinal = Number(
      parada?.idAsignacion ||
      parada?.id_asignacion ||
      parada?.IdAsignacion ||
      asignacionActiva?.IdAsignacion ||
      asignacionActiva?.IdAsignacionRuta ||
      asignacionActiva?.id ||
      0
    ) || null;

    // id_pedido: PROHIBIDO poner || 1. Si no hay pedido real, null.
    // Si idPuntoVenta >= 50 e id_pedido === 1 (Potosí sin pedido previo), sanear a null.
    const rawIdPed = pedido?.id || pedido?.IdPedido || parada?.id_pedido || parada?.IdPedido || parada?.pedido?.id || null;
    let idPedFinal = (rawIdPed !== null && rawIdPed !== undefined && rawIdPed !== "") ? Number(rawIdPed) : null;
    if (isNaN(idPedFinal) || idPedFinal <= 0) {
      idPedFinal = null;
    }
    if (idPvFinal >= 50 && idPedFinal === 1) {
      idPedFinal = null;
    }

    const payloadEntregaCompuesta = {
      id_pedido: idPedFinal,
      id_punto_venta: idPvFinal > 0 ? idPvFinal : undefined,
      idPuntoVenta: idPvFinal > 0 ? idPvFinal : undefined,
      id_cliente: idCliFinal,
      idCliente: idCliFinal,
      id_asignacion: idAsigFinal,
      idAsignacion: idAsigFinal,
      latitud: location?.latitude || -19.0435,
      longitud: location?.longitude || -65.2580,
      tipo_entrega: tipoEntregaFinal,
      incidencia: situacionVisita,
      recibido_por: receptorNombre.trim(),
      ci_receptor: receptorCi.trim(),
      observaciones: obsCompuesta,
      observacion: obsCompuesta,
      firma_chofer: firmaChofer,
      firma_cliente: clienteRechazaFirma ? null : firmaCliente,
      pin_chofer: pinChofer.trim(),
      id_dispositivo: idDispositivo,
      cliente_negativa: clienteRechazaFirma,
      motivo_negativa: clienteRechazaFirma ? motivoNegativaCliente.trim() : null,
      items_entregados: items
        .filter((i) => i.cantidadAEntregar > 0)
        .map((i) => ({
          presentacion_id: i.presentacion_id,
          producto_nombre: i.producto_nombre,
          cantidad: i.cantidadAEntregar,
          precio_unitario: i.precio_unitario,
          es_cortesia_bandeo: i.es_bandeo,
          subtotal: i.es_bandeo ? 0 : i.cantidadAEntregar * i.precio_unitario,
        })),
      monto_total: totalMontoEntrega,
      cobro: bloqueCobro,
    };

    if (saldoAFavorHabilitado && excedenteMonto > 0) {
      payloadEntregaCompuesta.excedente = excedenteMonto;
      payloadEntregaCompuesta.motivo_excedente = motivoExcedente.trim();
      if (payloadEntregaCompuesta.cobro) {
        payloadEntregaCompuesta.cobro.excedente = excedenteMonto;
        payloadEntregaCompuesta.cobro.motivo_excedente = motivoExcedente.trim();
      }
    }

    if (esNuevoClienteEnRuta) {
      const payloadClienteRuta = {
        ...(route.params?.nuevoClientePayload || {
          datos_cliente: {
            razon_social: receptorNombre.trim(),
            nombre_comercial: parada?.cliente?.nombre_comercial || receptorNombre.trim(),
            direccion: parada?.cliente?.direccion || parada?.Direccion || 'En ruta',
            latitud: location?.latitude || -19.0435,
            longitud: location?.longitude || -65.2580,
          },
          modalidad: 'ENTREGA_INMEDIATA',
          dia_semana_programado: null,
          items_programados: null,
          parada_actual_orden: parada?.orden ? parada.orden - 1 : 0,
        }),
        entrega_con_cobro: {
          latitud: location?.latitude || -19.0435,
          longitud: location?.longitude || -65.2580,
          tipo_entrega: tipoEntregaFinal,
          incidencia: situacionVisita,
          recibido_por: receptorNombre.trim(),
          ci_receptor: receptorCi.trim(),
          observacion: obsCompuesta,
          firma_chofer: firmaChofer,
          firma_cliente: clienteRechazaFirma ? null : firmaCliente,
          pin_chofer: pinChofer.trim(),
          id_dispositivo: idDispositivo,
          cliente_negativa: clienteRechazaFirma,
          motivo_negativa: clienteRechazaFirma ? motivoNegativaCliente.trim() : null,
          items_entregados: payloadEntregaCompuesta.items_entregados,
          cobro: bloqueCobro,
        },
      };

      const idempotencyKey = SyncQueue.generarUuidV4();
      const numeroNota = `NE-${Date.now().toString().slice(-6)}`;
      const numeroRecibo = `REC-${Date.now().toString().slice(-6)}`;

      try {
        const res = await ClientesApi.registrarClienteEnRuta(payloadClienteRuta, idempotencyKey);
        if (!res.success) {
          await SyncQueue.encolarOperacion(
            'CLIENTE_EN_RUTA',
            payloadClienteRuta,
            { latitud: location?.latitude || -19.0435, longitud: location?.longitude || -65.2580 },
            idempotencyKey
          );
        }

        await LocalDB.actualizarEstadoParada(parada.id || parada.IdPuntoVenta, 'ENTREGADO', {
          numeroNota,
          numeroRecibo,
          items: payloadClienteRuta.entrega_con_cobro.items_entregados,
          cobro: bloqueCobro,
        });

        await LocalDB.descontarInventarioCamion(payloadClienteRuta.entrega_con_cobro.items_entregados);

        setLoading(false);

        const compEmitido = {
          numeroNota,
          numeroRecibo,
          fechaHora: new Date().toISOString(),
          cliente: receptorNombre.trim(),
          direccion: parada?.cliente?.direccion || parada?.Direccion || 'En ruta',
          items: payloadClienteRuta.entrega_con_cobro.items_entregados.map((i) => ({
            nombre: i.producto_nombre,
            cantidad: i.cantidad,
            subtotal: i.subtotal,
          })),
          totalCobrado: totalPagadoAhora,
          saldoPendiente: saldoCreditoCalculado,
          metodoPago,
        };
        setComprobanteLocal(compEmitido);
      } catch (err) {
        setLoading(false);
        Alert.alert('Error', err.message || 'No se pudo guardar la entrega del nuevo cliente.');
      }
      return;
    }

    if (modoCorreccion && operacionIdRechazada) {
      try {
        await SyncQueue.actualizarOperacion(
          operacionIdRechazada,
          payloadEntregaCompuesta,
          "pendiente de sincronizar"
        );
        const pId = idPvFinal || parada?.id || parada?.IdPuntoVenta;
        await LocalDB.actualizarEstadoParada(pId, "ENTREGADO", {
          ...payloadEntregaCompuesta,
          operacionId: operacionIdRechazada,
        });
        if (Array.isArray(payloadEntregaCompuesta.items_entregados)) {
          await LocalDB.descontarInventarioCamion(payloadEntregaCompuesta.items_entregados);
        }
        setLoading(false);
        // Reintentar sincronización inmediatamente en background
        SyncService.procesarCola(true).catch(() => {});
        Alert.alert(
          "Entrega Corregida",
          "Los datos de la entrega fueron corregidos y puestos en cola para sincronizar con el servidor.",
          [{ text: "OK", onPress: () => navigation.goBack() }]
        );
        return;
      } catch (errCorr) {
        setLoading(false);
        Alert.alert("Error al guardar corrección", errCorr?.message || "No se pudo actualizar la entrega.");
        return;
      }
    }

    const resultado = await registrarEntrega(idPvFinal || parada?.id || parada?.IdPuntoVenta, payloadEntregaCompuesta);
    setLoading(false);

    if (resultado.success || resultado.exito) {
      if (resultado.alertaRevalorizacion) {
        Alert.alert('Aviso de Tarifa', resultado.alertaRevalorizacion);
      }
    } else {
      Alert.alert('Error', resultado.error || resultado.message || 'No se pudo guardar la operación.');
    }
  };

  const handleCerrarComprobanteYVolver = () => {
    setComprobanteLocal(null);
    cerrarComprobante();
    navigation.popToTop();
  };

  // Opciones de Situación de Visita para el Paso 2
  const OPCIONES_SITUACION = [
    { clave: 'NORMAL', etiqueta: 'Entrega normal', icono: CheckCircle2 },
    { clave: 'PIDIO_MAS', etiqueta: 'Pidió más producto', icono: PlusCircle },
    { clave: 'PIDIO_MENOS', etiqueta: 'Pidió menos producto', icono: Minus },
    { clave: 'ATRASO', etiqueta: 'Entrega con atraso', icono: Clock },
    { clave: 'REPROGRAMAR', etiqueta: 'No estaba / Local cerrado / Reprogramar', icono: AlertTriangle },
  ];

  // Productos disponibles en el camión con stock > 0
  const productosDisponiblesCamion = useMemo(() => {
    return inventarioCamion.filter((c) => {
      const saldo = Number(
        c.cantidad_remanente ??
        c.saldo_camion ??
        c.saldoCamion ??
        c.stock_actual ??
        c.saldo ??
        c.cantidad ??
        c.cantidad_disponible ??
        0
      );
      return saldo > 0;
    });
  }, [inventarioCamion]);

  return (
    <SafeAreaView style={styles.container}>
      <Header
        title="Entrega y Cobro"
        subtitle={parada?.cliente?.razon_social || parada?.NombreCliente || 'Punto de Venta'}
        showBackButton
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          scrollEnabled={scrollEnabled}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* Banner de Modo Corrección de Error 422 del Servidor */}
          {modoCorreccion && (
            <View style={styles.bannerModoCorreccion}>
              <AlertTriangle size={24} color="#B91C1C" style={{ marginRight: 10 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerModoCorreccionTitulo}>
                  Corrección requerida por el servidor
                </Text>
                <Text style={styles.bannerModoCorreccionTexto}>
                  {errorPrevioServidor ||
                    'El monto cobrado excede el total efectivamente entregado. Corrija las cantidades o el cobro y vuelva a guardar.'}
                </Text>
              </View>
            </View>
          )}

          {/* 1. Encabezado del Cliente y Ubicación */}
          <Card title="Datos de la Parada" icon={Building} style={styles.cardSection}>
            <Text style={styles.clienteNombre}>
              {parada?.cliente?.razon_social || parada?.NombreCliente || 'Cliente Blanquita'}
            </Text>
            <Text style={styles.clientePunto}>
              {parada?.cliente?.nombre_comercial || parada?.NombrePuntoVenta || 'Tienda / Almacén'}
            </Text>
            <Text style={styles.clienteDireccion}>
              {parada?.cliente?.direccion || parada?.Direccion || 'Sucre, Bolivia'}
            </Text>
            <View style={styles.saldoPrevioRow}>
              <Text style={styles.saldoPrevioLabel}>Deuda anterior:</Text>
              <Text style={styles.saldoPrevioNum}>
                Bs. {Number(parada?.cliente?.saldo_pendiente || parada?.SaldoDeudor || 0).toFixed(2)}
              </Text>
            </View>
          </Card>

          {/* Ubicación GPS */}
          <Card title="Ubicación GPS" icon={MapPin} style={styles.gpsCard}>
            <View style={styles.gpsRow}>
              <View style={styles.gpsInfo}>
                <Text style={styles.gpsCoords}>
                  {location
                    ? `Lat: ${location.latitude.toFixed(5)}, Lng: ${location.longitude.toFixed(5)}`
                    : 'Obteniendo señal satelital...'}
                </Text>
                <Text style={styles.gpsSub}>
                  {location
                    ? `Precisión: ±${Math.round(location.accuracy || 10)}m`
                    : 'Asegúrese de tener encendida la ubicación del teléfono'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.refreshGpsBtn}
                onPress={handleRefrescarGps}
                disabled={gettingGps}
              >
                <RotateCw size={18} color={Colors.primaryDark} />
              </TouchableOpacity>
            </View>
          </Card>

          {/* PASO 1 — Productos y Cantidades 100% Editables */}
          <Card title="Productos a Entregar" icon={PackageCheck} style={styles.cardSection}>
            <Text style={styles.seccionSubtitulo}>
              Ajuste las cantidades entregadas en el acto. Puede escribir el número directamente o usar los botones.
            </Text>

            {items.length === 0 ? (
              <View style={styles.modalSinStockCaja}>
                <Text style={styles.modalSinStockTexto}>
                  Este cliente no tiene productos registrados/pedidos. Agrega los productos desde el stock del camión.
                </Text>
              </View>
            ) : items.map((item, index) => {
              const itemCamion = inventarioCamion.find(
                (s) => (s.presentacion_id || s.IdPresentacion || s.id) === item.presentacion_id
              );
              const saldoCamion = Number(
                itemCamion?.saldo_camion ?? itemCamion?.cantidad_disponible ?? itemCamion?.cantidad ?? 0
              );
              const subtotalItem = item.es_bandeo ? 0 : item.cantidadAEntregar * item.precio_unitario;

              // Etiquetas automáticas por producto respetando cantidad esperada
              const cantEsperada = item.cantidadEsperada ?? item.cantidadPedida ?? 0;
              const esCompleta =
                !item.es_agregado_camion &&
                cantEsperada > 0 &&
                item.cantidadAEntregar === cantEsperada;
              const esPidioMas =
                !item.es_agregado_camion &&
                cantEsperada > 0 &&
                item.cantidadAEntregar > cantEsperada;
              const esPidioMenos =
                !item.es_agregado_camion &&
                cantEsperada > 0 &&
                item.cantidadAEntregar < cantEsperada;

              return (
                <View key={item.id} style={styles.itemBox}>
                  {/* Encabezado del producto */}
                  <View style={styles.itemHeader}>
                    <Text style={styles.itemTitle}>{item.producto_nombre}</Text>
                    <Text style={styles.itemPrice}>
                      Bs. {item.precio_unitario.toFixed(2)} c/u
                    </Text>
                  </View>

                  {/* Badges de Estado Automático del Producto */}
                  <View style={styles.badgesProductoRow}>
                    {item.es_agregado_camion && (
                      <View style={styles.badgeAgregadoCamion}>
                        <Layers size={12} color="#7E22CE" style={{ marginRight: 4 }} />
                        <Text style={styles.badgeAgregadoCamionText}>Agregado del camión</Text>
                      </View>
                    )}
                    {esCompleta && (
                      <View style={styles.badgeEntregaCompleta}>
                        <CheckCircle2 size={12} color="#15803D" style={{ marginRight: 4 }} />
                        <Text style={styles.badgeEntregaCompletaText}>Entrega completa</Text>
                      </View>
                    )}
                    {esPidioMas && (
                      <View style={styles.badgePidioMas}>
                        <PlusCircle size={12} color="#0369A1" style={{ marginRight: 4 }} />
                        <Text style={styles.badgePidioMasText}>Pidió más</Text>
                      </View>
                    )}
                    {esPidioMenos && (
                      <View style={styles.badgePidioMenos}>
                        <AlertTriangle size={12} color="#B45309" style={{ marginRight: 4 }} />
                        <Text style={styles.badgePidioMenosText}>Entrega parcial / Pidió menos</Text>
                      </View>
                    )}
                  </View>

                  {/* Detalle de cantidades: Pedida y Stock en camión */}
                  <View style={styles.cantidadesInfoRow}>
                    {!item.es_agregado_camion && (
                      <View style={styles.infoPill}>
                        <Text style={styles.infoPillLabel}>Pedido:</Text>
                        <Text style={styles.infoPillValor}>
                          {cantEsperada > 0 ? `${cantEsperada} paq.` : (item.etiquetaEsperada || 'Sin pedido previo')}
                        </Text>
                      </View>
                    )}
                    <View style={styles.infoPillStock}>
                      <Truck size={13} color="#0F172A" style={{ marginRight: 4 }} />
                      <Text style={styles.infoPillLabelStock}>Stock camión (tope):</Text>
                      <Text style={styles.infoPillValorStock}>{saldoCamion} disp.</Text>
                    </View>
                  </View>

                  {/* Bandeo de cortesía si aplica */}
                  {(item.es_bandeo || item.valor_bandeo > 0) && (
                    <View style={styles.bandeoBadge}>
                      <Gift size={13} color={Colors.accent} />
                      <Text style={styles.bandeoText}>
                        Promo Bandeo: Cortesía a costo Bs. 0.00
                      </Text>
                    </View>
                  )}

                  {/* CONTROL DE CANTIDAD 100% EDITABLE: Botones grandes [-] y [+] + TextInput directo */}
                  <View style={styles.controlCantidadContenedor}>
                    <Text style={styles.controlCantidadLabel}>A entregar ahora:</Text>

                    <View style={styles.stepperDirectoRow}>
                      {/* Botón Grande Decrementar [-] >= 48px */}
                      <TouchableOpacity
                        style={styles.stepperBotonMenos}
                        onPress={() => handleDecrementarCantidad(index)}
                        disabled={item.cantidadAEntregar <= 0}
                        activeOpacity={0.7}
                        accessibilityLabel="Disminuir cantidad"
                      >
                        <Minus size={22} color={item.cantidadAEntregar <= 0 ? '#94A3B8' : '#0F172A'} />
                      </TouchableOpacity>

                      {/* TextInput Directo Editable para tipear cualquier número */}
                      <TextInput
                        style={styles.stepperInputNumerico}
                        value={String(item.cantidadAEntregar)}
                        onChangeText={(val) => handleCambiarCantidadAEntregar(index, val)}
                        keyboardType="numeric"
                        selectTextOnFocus
                        accessibilityLabel={`Cantidad a entregar de ${item.producto_nombre}`}
                      />

                      {/* Botón Grande Incrementar [+] >= 48px */}
                      <TouchableOpacity
                        style={styles.stepperBotonMas}
                        onPress={() => handleIncrementarCantidad(index)}
                        disabled={item.cantidadAEntregar >= saldoCamion}
                        activeOpacity={0.7}
                        accessibilityLabel="Aumentar cantidad"
                      >
                        <Plus size={22} color={item.cantidadAEntregar >= saldoCamion ? '#94A3B8' : '#0F172A'} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Botones de acción rápida por producto */}
                  <View style={styles.botonesAccionRapidaRow}>
                    <TouchableOpacity
                      style={styles.btnAccionRapida}
                      onPress={() =>
                        handleFijarCantidad(
                          index,
                          Math.min(item.cantidadPedida > 0 ? item.cantidadPedida : saldoCamion, saldoCamion)
                        )
                      }
                      activeOpacity={0.7}
                    >
                      <CheckCircle2 size={13} color="#15803D" style={{ marginRight: 4 }} />
                      <Text style={styles.btnAccionRapidaTexto}>
                        Entregar todo ({Math.min(item.cantidadPedida > 0 ? item.cantidadPedida : saldoCamion, saldoCamion)})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.btnAccionRapida, styles.btnAccionRapidaCero]}
                      onPress={() => handleFijarCantidad(index, 0)}
                      activeOpacity={0.7}
                    >
                      <X size={13} color="#64748B" style={{ marginRight: 4 }} />
                      <Text style={[styles.btnAccionRapidaTexto, styles.btnAccionRapidaCeroTexto]}>
                        No entregué (0)
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Subtotal del item */}
                  <View style={styles.subtotalRow}>
                    <Text style={styles.subtotalLabel}>Subtotal producto:</Text>
                    <Text style={styles.subtotalNum}>Bs. {subtotalItem.toFixed(2)}</Text>
                  </View>
                </View>
              );
            })}

            {/* BOTÓN DESTACADO: "+ Agregar otro producto del camión" */}
            <TouchableOpacity
              style={styles.btnAgregarProductoCamion}
              onPress={handleAbrirModalAgregarCamion}
              activeOpacity={0.8}
            >
              <PlusCircle size={20} color="#0F172A" style={{ marginRight: 8 }} />
              <Text style={styles.btnAgregarProductoCamionTexto}>
                + Agregar otro producto del camión
              </Text>
            </TouchableOpacity>

            {/* Totales del lote de entrega */}
            <View style={styles.totalBox}>
              <View>
                <Text style={styles.totalBoxLabel}>Bultos a entregar:</Text>
                <Text style={styles.totalBoxBultos}>{totalBultosAEntregar} paquetes</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.totalBoxLabel}>Subtotal de salida:</Text>
                <Text style={styles.totalBoxAmount}>Bs. {totalMontoEntrega.toFixed(2)}</Text>
              </View>
            </View>
          </Card>

          {/* PASO 2 — Estado / Incidencia Flexible de la Visita */}
          <Card title="Situación de la Visita" icon={AlertTriangle} style={styles.cardSection}>
            <Text style={styles.seccionSubtitulo}>
              Indique cómo se desarrolló la parada o reporte una contingencia:
            </Text>

            <View style={styles.chipsSituacionGrid}>
              {OPCIONES_SITUACION.map((opc) => {
                const IconoOpc = opc.icono;
                const activo = situacionVisita === opc.clave;
                const esAlertaReprogramar = opc.clave === 'REPROGRAMAR';

                return (
                  <TouchableOpacity
                    key={opc.clave}
                    style={[
                      styles.chipSituacion,
                      activo && styles.chipSituacionActivo,
                      esAlertaReprogramar && styles.chipSituacionReprogramar,
                    ]}
                    onPress={() => handleSeleccionarSituacion(opc.clave)}
                    activeOpacity={0.75}
                  >
                    <IconoOpc
                      size={18}
                      color={
                        activo
                          ? '#FFFFFF'
                          : esAlertaReprogramar
                          ? '#DC2626'
                          : '#334155'
                      }
                      style={{ marginRight: 6 }}
                    />
                    <Text
                      style={[
                        styles.chipSituacionTexto,
                        activo && styles.chipSituacionTextoActivo,
                        !activo && esAlertaReprogramar && { color: '#DC2626', fontWeight: '800' },
                      ]}
                    >
                      {opc.etiqueta}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Card>

          {/* PASO 3 — Condición de Pago Clara y Totales Monoespaciados */}
          <Card title="Condición y Método de Pago" icon={DollarSign} style={styles.cardSection}>
            <View style={styles.condicionGrid}>
              <TouchableOpacity
                style={[
                  styles.condicionBtn,
                  condicionPago === 'COMPLETO' && styles.condicionBtnActivo,
                ]}
                onPress={() => setCondicionPago('COMPLETO')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.condicionBtnTexto,
                    condicionPago === 'COMPLETO' && styles.condicionBtnTextoActivo,
                  ]}
                >
                  Pago Completo
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.condicionBtn,
                  condicionPago === 'PARCIAL' && styles.condicionBtnActivo,
                ]}
                onPress={() => setCondicionPago('PARCIAL')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.condicionBtnTexto,
                    condicionPago === 'PARCIAL' && styles.condicionBtnTextoActivo,
                  ]}
                >
                  Pago Parcial
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.condicionBtn,
                  condicionPago === 'CREDITO' && styles.condicionBtnActivo,
                ]}
                onPress={() => setCondicionPago('CREDITO')}
                activeOpacity={0.8}
              >
                <Text
                  style={[
                    styles.condicionBtnTexto,
                    condicionPago === 'CREDITO' && styles.condicionBtnTextoActivo,
                  ]}
                >
                  A Crédito
                </Text>
              </TouchableOpacity>
            </View>

            {/* Métodos de Pago si hay pago hoy */}
            {condicionPago !== 'CREDITO' && (
              <View style={styles.metodosContainer}>
                <Text style={styles.subseccionTitulo}>Método de cobro:</Text>
                <View style={styles.metodosGrid}>
                  {[
                    { id: 'EFECTIVO', label: 'Efectivo' },
                    { id: 'QR', label: 'QR' },
                    { id: 'TRANSFERENCIA', label: 'Transferencia' },
                    { id: 'MIXTO', label: 'Mixto' },
                  ].map((m) => (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        styles.metodoBtn,
                        metodoPago === m.id && styles.metodoBtnActivo,
                      ]}
                      onPress={() => setMetodoPago(m.id)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.metodoBtnTexto,
                          metodoPago === m.id && styles.metodoBtnTextoActivo,
                        ]}
                      >
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Desglose de importes según método */}
                {(metodoPago === 'EFECTIVO' || metodoPago === 'MIXTO') && (
                  <Input
                    label="Monto en Efectivo (Bs.)"
                    keyboardType="numeric"
                    value={montoEfectivo}
                    onChangeText={setMontoEfectivo}
                    placeholder="0.00"
                  />
                )}

                {(metodoPago === 'QR' || metodoPago === 'MIXTO') && (
                  <View style={styles.bloquePagoElectronico}>
                    <Input
                      label="Monto mediante QR (Bs.) *"
                      keyboardType="numeric"
                      value={montoQr}
                      onChangeText={setMontoQr}
                      placeholder="0.00"
                    />
                    <Input
                      label="N° de Referencia QR (Opcional)"
                      value={refQr}
                      onChangeText={setRefQr}
                      placeholder="Ej: QR-BNB-892341"
                    />
                    <PhotoCapture
                      titulo="Foto del Comprobante QR *"
                      obligatorio={qrNum > 0}
                      fotoUri={fotoQrUri}
                      onFotoCapturada={setFotoQrUri}
                      onPhotoRemoved={() => setFotoQrUri(null)}
                    />
                    {faltaFotoQr && (
                      <View style={styles.alertaFotoRequerida}>
                        <AlertTriangle size={14} color={Colors.danger} />
                        <Text style={styles.alertaFotoTexto}>
                          Foto de comprobante requerida para confirmar cobro con QR.
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {(metodoPago === 'TRANSFERENCIA' || metodoPago === 'MIXTO') && (
                  <View style={styles.bloquePagoElectronico}>
                    <Input
                      label="Monto Transferencia (Bs.) *"
                      keyboardType="numeric"
                      value={montoTransf}
                      onChangeText={setMontoTransf}
                      placeholder="0.00"
                    />
                    <Input
                      label="N° de Referencia Transferencia"
                      value={refTransf}
                      onChangeText={setRefTransf}
                      placeholder="Ej: BAN-TRANSF-10294"
                    />
                    <PhotoCapture
                      titulo="Foto del Comprobante de Transferencia *"
                      obligatorio={trNum > 0}
                      fotoUri={fotoTransfUri}
                      onFotoCapturada={setFotoTransfUri}
                      onPhotoRemoved={() => setFotoTransfUri(null)}
                    />
                    {faltaFotoTransf && (
                      <View style={styles.alertaFotoRequerida}>
                        <AlertTriangle size={14} color={Colors.danger} />
                        <Text style={styles.alertaFotoTexto}>
                          Foto de comprobante requerida para transferencia bancaria.
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}

            {/* Configuración de Crédito si aplica */}
            {(condicionPago === 'PARCIAL' || condicionPago === 'CREDITO') && (
              <View style={styles.bloqueCredito}>
                <View style={styles.creditoHeader}>
                  <CreditCard size={18} color={Colors.primaryDark} />
                  <Text style={styles.creditoTitulo}>
                    Saldo a Crédito: Bs. {saldoCreditoCalculado.toFixed(2)}
                  </Text>
                </View>

                <View style={styles.creditoInputsRow}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Input
                      label="Plazo (Días)"
                      keyboardType="numeric"
                      value={plazoDias}
                      onChangeText={setPlazoDias}
                      placeholder="15"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input
                      label="Cuotas"
                      keyboardType="numeric"
                      value={cuotasCredito}
                      onChangeText={setCuotasCredito}
                      placeholder="1"
                    />
                  </View>
                </View>
              </View>
            )}

            {/* RESUMEN FINANCIERO EN FUENTE MONOESPACIADA / TABULAR (DESIGN.md) */}
            <View style={styles.resumenFinancieroCaja}>
              <View style={styles.resumenFinancieroFila}>
                <Text style={styles.resumenFinancieroEtiqueta}>Subtotal Entrega:</Text>
                <Text style={styles.resumenFinancieroMonto}>
                  Bs. {totalMontoEntrega.toFixed(2)}
                </Text>
              </View>

              <View style={styles.resumenFinancieroFila}>
                <Text style={styles.resumenFinancieroEtiqueta}>Monto Pagado Ahora:</Text>
                <Text style={[styles.resumenFinancieroMonto, { color: '#15803D' }]}>
                  Bs. {totalPagadoAhora.toFixed(2)}
                </Text>
              </View>

              <View style={[styles.resumenFinancieroFila, styles.resumenFinancieroFilaFinal]}>
                <Text style={styles.resumenFinancieroEtiquetaTotal}>Saldo Pendiente / Crédito:</Text>
                <Text
                  style={[
                    styles.resumenFinancieroMontoTotal,
                    saldoCreditoCalculado > 0 && { color: '#B45309' },
                  ]}
                >
                  Bs. {saldoCreditoCalculado.toFixed(2)}
                </Text>
              </View>
            </View>

            {/* ALERTA PREVENTIVA SI EL COBRO EXCEDE EL TOTAL ENTREGADO (Fase 2 y 4) */}
            {cobroExcedeEntrega && (
              <View style={styles.alertaExcedenteCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
                  <AlertTriangle size={20} color="#DC2626" style={{ marginRight: 8 }} />
                  <Text style={styles.alertaExcedenteTitulo}>
                    Cobro (Bs. {totalPagadoAhora.toFixed(2)}) supera lo entregado (Bs. {totalMontoEntrega.toFixed(2)})
                  </Text>
                </View>
                <Text style={styles.alertaExcedenteSub}>
                  Diferencia detectada: Bs. {excedenteMonto.toFixed(2)}
                </Text>

                <View style={styles.alertaExcedenteBotonesRow}>
                  <TouchableOpacity
                    style={styles.btnAjustarCobro}
                    onPress={() => handleAjustarCobroAlTotal(totalMontoEntrega)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.btnAjustarCobroTexto}>
                      Ajustar cobro a Bs. {totalMontoEntrega.toFixed(2)}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.btnSaldoFavor,
                      saldoAFavorHabilitado && styles.btnSaldoFavorActivo,
                    ]}
                    onPress={() => setSaldoAFavorHabilitado(!saldoAFavorHabilitado)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.btnSaldoFavorTexto,
                        saldoAFavorHabilitado && styles.btnSaldoFavorTextoActivo,
                      ]}
                    >
                      {saldoAFavorHabilitado ? '✓ Saldo a favor activado' : '+ Saldo a favor del cliente'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {saldoAFavorHabilitado && (
                  <View style={styles.motivoExcedenteBox}>
                    <Text style={styles.motivoExcedenteLabel}>
                      Motivo o justificación del saldo a favor (*):
                    </Text>
                    <TextInput
                      style={styles.inputMotivoExcedente}
                      placeholder="Ej: Anticipo para siguiente pedido / Deuda previa"
                      placeholderTextColor="#94A3B8"
                      value={motivoExcedente}
                      onChangeText={setMotivoExcedente}
                    />
                  </View>
                )}
              </View>
            )}
          </Card>

          {/* Receptor de Mercadería */}
          <Card title="Receptor de Mercadería" icon={UserCheck} style={styles.cardSection}>
            <Input
              label="Nombre de quien recibe *"
              placeholder="Ej: Doña Carmen / Encargado"
              value={receptorNombre}
              onChangeText={setReceptorNombre}
            />
            <Input
              label="Cédula de Identidad (Opcional)"
              placeholder="Ej: 5849301 PT"
              value={receptorCi}
              onChangeText={setReceptorCi}
            />
            <Input
              label="Observaciones"
              placeholder="Ej: Entregado conforme en tienda central"
              value={observaciones}
              onChangeText={setObservaciones}
              multiline
              numberOfLines={2}
            />
          </Card>

          {/* PASO 4 — Lienzos de Firma Digital con bloqueo de scroll */}
          <Card title="1. Firma Digital Táctil del Chofer *" icon={FileCheck2} style={styles.cardSection}>
            <Text style={styles.firmaDesc}>
              Certificación obligatoria de entrega de bultos por parte del chofer.
            </Text>
            <SignaturePad
              onSign={(firmaSvg) => setFirmaChofer(firmaSvg)}
              onDrawingChange={(drawing) => setScrollEnabled(!drawing)}
              title="Firmar Entrega (Chofer)"
              height={140}
            />
            {firmaChofer && (
              <View style={styles.firmaOkRow}>
                <CheckCircle2 size={16} color={Colors.success} style={{ marginRight: 6 }} />
                <Text style={styles.firmaOkText}>Firma del chofer registrada</Text>
              </View>
            )}
            <View style={{ marginTop: 12 }}>
              <Text style={styles.inputLabelPin}>PIN de Autorización del Chofer *</Text>
              <TextInput
                style={styles.inputPin}
                placeholder="PIN numérico (4-6 dígitos)"
                placeholderTextColor={Colors.textMuted}
                value={pinChofer}
                onChangeText={setPinChofer}
                keyboardType="numeric"
                secureTextEntry
                maxLength={6}
              />
              <Text style={styles.hintPin}>Step-up de seguridad procesado estrictamente en memoria volátil.</Text>
            </View>
          </Card>

          <Card title="2. Conformidad del Cliente Receptor *" icon={FileCheck2} style={styles.cardSection}>
            <View style={styles.toggleNegativaRow}>
              <TouchableOpacity
                style={[styles.checkboxNegativa, clienteRechazaFirma && styles.checkboxNegativaChecked]}
                onPress={() => setClienteRechazaFirma(!clienteRechazaFirma)}
              >
                {clienteRechazaFirma && <Text style={styles.checkMark}>✓</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setClienteRechazaFirma(!clienteRechazaFirma)} style={{ flex: 1 }}>
                <Text style={styles.toggleNegativaText}>El cliente no puede / rechaza firmar</Text>
              </TouchableOpacity>
            </View>

            {clienteRechazaFirma ? (
              <View style={{ marginTop: 8 }}>
                <Text style={styles.inputLabelMotivo}>Motivo de Negativa (mínimo 10 caracteres) *</Text>
                <TextInput
                  style={styles.inputMotivoNegativa}
                  placeholder="Ej: Cliente sin tiempo / delegó recepción sin CI"
                  placeholderTextColor={Colors.textMuted}
                  value={motivoNegativaCliente}
                  onChangeText={setMotivoNegativaCliente}
                  multiline
                  numberOfLines={3}
                />
              </View>
            ) : (
              <>
                <Text style={styles.firmaDesc}>
                  Conformidad física de los bultos y condición de cobro por parte del cliente.
                </Text>
                <SignaturePad
                  onSign={(firmaSvg) => setFirmaCliente(firmaSvg)}
                  onDrawingChange={(drawing) => setScrollEnabled(!drawing)}
                  title="Firmar Recepción (Cliente)"
                  height={140}
                />
                {firmaCliente && (
                  <View style={styles.firmaOkRow}>
                    <CheckCircle2 size={16} color={Colors.success} style={{ marginRight: 6 }} />
                    <Text style={styles.firmaOkText}>Firma del cliente receptor registrada</Text>
                  </View>
                )}
              </>
            )}
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* BOTÓN FIJO INFERIOR SEGURO (DESIGN.md - Touch target >= 48px, Radio 4px) */}
      <View style={styles.bottomFixedBar}>
        <Button
          title={loading ? "Procesando Entrega..." : "Confirmar Entrega y Cobro"}
          icon={PackageCheck}
          variant="primary"
          size="large"
          loading={loading}
          disabled={loading || faltaFotoObligatoria || !balanceCorrecto}
          onPress={handleConfirmarEntregaYCobro}
          style={styles.btnConfirmarFijo}
        />
        <Text style={styles.offlineFirstAviso}>
          Guardado en el teléfono, pendiente de enviar
        </Text>
      </View>

      {/* MODAL: Selector para "+ Agregar otro producto del camión" */}
      <Modal
        visible={modalAgregarCamionVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalAgregarCamionVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderLeft}>
                <Truck size={20} color={Colors.primaryDark} style={{ marginRight: 8 }} />
                <Text style={styles.modalTitulo} numberOfLines={1}>
                  Productos Disponibles en Camión
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalAgregarCamionVisible(false)}
                style={styles.modalBotonCerrarX}
                accessibilityLabel="Cerrar selector de productos"
                accessibilityRole="button"
                activeOpacity={0.7}
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalScrollContent}>
              <Text style={styles.modalSubtitulo}>
                Busque un producto en stock del camión, elija la cantidad y agréguelo a la entrega:
              </Text>

              <TextInput
                style={styles.modalBuscadorInput}
                placeholder="Buscar producto por nombre o código..."
                placeholderTextColor="#94A3B8"
                value={busquedaModalCamion}
                onChangeText={setBusquedaModalCamion}
                autoCorrect={false}
              />

              {(() => {
                const termino = busquedaModalCamion.trim().toLowerCase();
                const listaFiltrada = termino
                  ? productosDisponiblesCamion.filter((p) => {
                      const n = String(p.producto_nombre || p.nombre_producto || p.nombre || '').toLowerCase();
                      const c = String(p.codigo_presentacion || '').toLowerCase();
                      return n.includes(termino) || c.includes(termino);
                    })
                  : productosDisponiblesCamion;

                if (listaFiltrada.length === 0) {
                  return (
                    <View style={styles.modalSinStockCaja}>
                      <Text style={styles.modalSinStockTexto}>
                        {termino
                          ? `No se encontraron productos para "${busquedaModalCamion}".`
                          : 'No hay otros productos con stock disponible en el camión.'}
                      </Text>
                    </View>
                  );
                }

                return listaFiltrada.map((prod) => {
                  const presId = prod.presentacion_id || prod.IdPresentacion || prod.id;
                  const nombre =
                    prod.producto_nombre ||
                    prod.nombre_producto ||
                    prod.NombreProducto ||
                    prod.nombre ||
                    `Presentación #${presId}`;
                  const stockTotal = Number(
                    prod.saldo_camion ??
                    prod.cantidad_remanente ??
                    prod.stock_actual ??
                    prod.cantidad_disponible ??
                    prod.cantidad ??
                    0
                  );
                  const precio = Number(
                    prod.precio_vigente_actual ??
                    prod.precio_vigente_carga ??
                    prod.precio_unitario ??
                    prod.precio ??
                    0
                  );
                  const itemEnLista = items.find(
                    (it) => (it.presentacion_id || it.IdPresentacion || it.id) === presId
                  );
                  const cantidadYaEnEntrega = Number(itemEnLista?.cantidadAEntregar || 0);
                  const saldoRestanteReal = Math.max(0, stockTotal - cantidadYaEnEntrega);
                  const yaEnLista = Boolean(itemEnLista);
                  const sinSaldoRestante = saldoRestanteReal <= 0;
                  const qtySel = Math.min(
                    Math.max(1, Number(cantidadesModalCamion[presId] ?? 1)),
                    Math.max(1, saldoRestanteReal)
                  );

                  return (
                    <View key={presId} style={styles.modalProductoFila}>
                      <View style={styles.modalProductoInfo}>
                        <Text style={styles.modalProductoNombre}>{nombre}</Text>
                        <Text style={styles.modalProductoMeta}>
                          Disponible: <Text style={styles.modalProductoMetaBold}>{saldoRestanteReal} bultos</Text> (de {stockTotal} en camión) | Bs. {precio.toFixed(2)} c/u
                        </Text>

                        {!sinSaldoRestante && (
                          <View style={styles.modalCantidadRow}>
                            <TouchableOpacity
                              style={styles.modalQtyBtn}
                              onPress={() =>
                                setCantidadesModalCamion((prev) => ({
                                  ...prev,
                                  [presId]: Math.max(1, qtySel - 1),
                                }))
                              }
                            >
                              <Minus size={14} color="#0F172A" />
                            </TouchableOpacity>
                            <TextInput
                              style={styles.modalQtyInput}
                              keyboardType="numeric"
                              value={String(cantidadesModalCamion[presId] ?? 1)}
                              onChangeText={(txt) => {
                                const limpio = txt.replace(/[^0-9]/g, '');
                                const num = limpio === '' ? '' : Math.min(saldoRestanteReal, Math.max(1, Number(limpio)));
                                setCantidadesModalCamion((prev) => ({ ...prev, [presId]: num }));
                              }}
                            />
                            <TouchableOpacity
                              style={styles.modalQtyBtn}
                              onPress={() =>
                                setCantidadesModalCamion((prev) => ({
                                  ...prev,
                                  [presId]: Math.min(saldoRestanteReal, qtySel + 1),
                                }))
                              }
                            >
                              <Plus size={14} color="#0F172A" />
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>

                      <TouchableOpacity
                        style={[
                          styles.modalBtnSumar,
                          yaEnLista && styles.modalBtnSumarExistente,
                          sinSaldoRestante && styles.modalBtnDeshabilitado,
                        ]}
                        disabled={sinSaldoRestante}
                        onPress={() => handleAgregarProductoDelCamion(prod, qtySel)}
                        activeOpacity={0.8}
                      >
                        <Plus size={16} color="#FFFFFF" style={{ marginRight: 4 }} />
                        <Text style={styles.modalBtnSumarTexto}>
                          {sinSaldoRestante ? 'Agotado' : (yaEnLista ? `+${qtySel} Sumar` : `+ Agregar`)}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                });
              })()}

              <TouchableOpacity
                style={styles.modalBtnCerrar}
                onPress={() => setModalAgregarCamionVisible(false)}
                activeOpacity={0.7}
              >
                <Text style={styles.modalBtnCerrarTexto}>Cerrar</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Modal de Comprobante Digital */}
      <ComprobanteModal
        visible={Boolean(comprobanteActual || comprobanteLocal)}
        comprobante={comprobanteActual || comprobanteLocal}
        onClose={handleCerrarComprobanteYVolver}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  content: {
    padding: 16,
    paddingBottom: 110, // Espacio suficiente para no solapar la barra fija inferior
  },
  cardSection: {
    marginBottom: 16,
    borderRadius: 4,
  },
  seccionSubtitulo: {
    fontSize: 12.5,
    color: '#475569',
    marginBottom: 12,
    lineHeight: 18,
  },
  clienteNombre: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  clientePunto: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  clienteDireccion: {
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 2,
  },
  saldoPrevioRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  saldoPrevioLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  saldoPrevioNum: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.danger,
    fontVariant: ['tabular-nums'],
  },
  gpsCard: {
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: Colors.primaryDark,
    borderRadius: 4,
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gpsInfo: {
    flex: 1,
  },
  gpsCoords: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  gpsSub: {
    fontSize: 11,
    color: '#475569',
    marginTop: 2,
  },
  refreshGpsBtn: {
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#64748B',
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBox: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 14,
  },
  itemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
    paddingRight: 8,
  },
  itemPrice: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  badgesProductoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  badgeAgregadoCamion: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F3E8FF',
    borderWidth: 1,
    borderColor: '#E9D5FF',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  badgeAgregadoCamionText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#7E22CE',
  },
  badgeEntregaCompleta: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  badgeEntregaCompletaText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D',
  },
  badgePidioMas: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  badgePidioMasText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0369A1',
  },
  badgePidioMenos: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  badgePidioMenosText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  cantidadesInfoRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  infoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  infoPillLabel: {
    fontSize: 11.5,
    color: '#475569',
    marginRight: 4,
  },
  infoPillValor: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  infoPillStock: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  infoPillLabelStock: {
    fontSize: 11.5,
    color: '#475569',
    marginRight: 4,
  },
  infoPillValorStock: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  bandeoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF3C7',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    marginTop: 6,
    gap: 6,
  },
  bandeoText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.accent,
  },
  controlCantidadContenedor: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  controlCantidadLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
  },
  stepperDirectoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepperBotonMenos: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperInputNumerico: {
    minWidth: 72,
    minHeight: 48,
    borderWidth: 1.5,
    borderColor: '#94A3B8',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
    paddingHorizontal: 6,
  },
  stepperBotonMas: {
    minWidth: 48,
    minHeight: 48,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtotalRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  subtotalLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  subtotalNum: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  btnAgregarProductoCamion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    marginTop: 14,
    paddingHorizontal: 16,
  },
  btnAgregarProductoCamionTexto: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  totalBox: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 2,
    borderTopColor: '#0F172A',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalBoxLabel: {
    fontSize: 12,
    color: '#475569',
  },
  totalBoxBultos: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  totalBoxAmount: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.primaryDark,
    fontVariant: ['tabular-nums'],
  },
  chipsSituacionGrid: {
    gap: 8,
  },
  chipSituacion: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 4,
    backgroundColor: '#F8FAFC',
  },
  chipSituacionActivo: {
    backgroundColor: Colors.primaryDark,
    borderColor: Colors.primaryDark,
  },
  chipSituacionReprogramar: {
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  chipSituacionTexto: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  chipSituacionTextoActivo: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  condicionGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  condicionBtn: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#64748B',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  condicionBtnActivo: {
    backgroundColor: Colors.primaryDark,
    borderColor: Colors.primaryDark,
  },
  condicionBtnTexto: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
    textAlign: 'center',
  },
  condicionBtnTextoActivo: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  subseccionTitulo: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  metodosGrid: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 12,
  },
  metodoBtn: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    paddingHorizontal: 2,
  },
  metodoBtnActivo: {
    borderColor: Colors.primaryDark,
    backgroundColor: '#F0F9FF',
  },
  metodoBtnTexto: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.text,
    textAlign: 'center',
  },
  metodoBtnTextoActivo: {
    color: Colors.primaryDark,
    fontWeight: '700',
  },
  bloquePagoElectronico: {
    marginTop: 8,
    padding: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  alertaFotoRequerida: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    padding: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  alertaFotoTexto: {
    fontSize: 11,
    color: Colors.danger,
    flex: 1,
  },
  bloqueCredito: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#F0F9FF',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  creditoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  creditoTitulo: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primaryDark,
  },
  creditoInputsRow: {
    flexDirection: 'row',
  },
  resumenFinancieroCaja: {
    marginTop: 14,
    padding: 12,
    backgroundColor: '#F8FAFC',
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
  },
  resumenFinancieroFila: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  resumenFinancieroFilaFinal: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
  },
  resumenFinancieroEtiqueta: {
    fontSize: 12.5,
    color: '#475569',
    fontWeight: '600',
  },
  resumenFinancieroEtiquetaTotal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  resumenFinancieroMonto: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  resumenFinancieroMontoTotal: {
    fontSize: 15,
    fontWeight: '900',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  firmaDesc: {
    fontSize: 12,
    color: '#475569',
    marginBottom: 8,
  },
  firmaOkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  firmaOkText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.success,
  },
  bottomFixedBar: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#CBD5E1',
    padding: 14,
    paddingBottom: Platform.OS === 'ios' ? 24 : 14,
  },
  btnConfirmarFijo: {
    minHeight: 48,
    borderRadius: 4,
  },
  offlineFirstAviso: {
    textAlign: 'center',
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 6,
  },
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
    maxWidth: 440,
    maxHeight: '80%',
    borderRadius: 4,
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
    paddingRight: 8,
  },
  modalTitulo: {
    fontSize: 14.5,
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
  },
  modalScroll: {
    maxHeight: '100%',
  },
  modalScrollContent: {
    padding: 16,
  },
  modalSubtitulo: {
    fontSize: 12.5,
    color: '#475569',
    marginBottom: 12,
    lineHeight: 18,
  },
  modalSinStockCaja: {
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSinStockTexto: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
  },
  modalProductoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 8,
  },
  modalProductoInfo: {
    flex: 1,
  },
  modalProductoNombre: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  modalProductoMeta: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  modalProductoMetaBold: {
    fontWeight: '700',
    color: Colors.primaryDark,
  },
  modalBtnSumar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 90,
    backgroundColor: Colors.primaryDark,
    borderRadius: 4,
    paddingHorizontal: 10,
  },
  modalBtnSumarExistente: {
    backgroundColor: '#0F172A',
  },
  modalBtnDeshabilitado: {
    backgroundColor: '#94A3B8',
    opacity: 0.65,
  },
  modalBtnSumarTexto: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalBuscadorInput: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 10,
  },
  modalCantidadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 6,
  },
  modalQtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalQtyInput: {
    width: 46,
    height: 28,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    paddingVertical: 0,
  },
  modalBtnCerrar: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#94A3B8',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    marginTop: 16,
  },
  modalBtnCerrarTexto: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  // Estilos Banner Modo Corrección
  bannerModoCorreccion: {
    flexDirection: 'row',
    backgroundColor: '#FEF2F2',
    borderColor: '#F87171',
    borderWidth: 1.5,
    borderRadius: 8,
    padding: 14,
    marginBottom: 14,
    alignItems: 'flex-start',
  },
  bannerModoCorreccionTitulo: {
    fontSize: 14,
    fontWeight: '800',
    color: '#991B1B',
    marginBottom: 4,
  },
  bannerModoCorreccionTexto: {
    fontSize: 12.5,
    color: '#7F1D1D',
    lineHeight: 18,
  },
  // Botones de acción rápida por producto
  botonesAccionRapidaRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
  },
  btnAccionRapida: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 4,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  btnAccionRapidaTexto: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#15803D',
  },
  btnAccionRapidaCero: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
  },
  btnAccionRapidaCeroTexto: {
    color: '#64748B',
  },
  // Alerta preventiva de cobro excedente
  alertaExcedenteCard: {
    marginTop: 14,
    backgroundColor: '#FEF2F2',
    borderWidth: 1.5,
    borderColor: '#EF4444',
    borderRadius: 8,
    padding: 12,
  },
  alertaExcedenteTitulo: {
    fontSize: 13,
    fontWeight: '800',
    color: '#B91C1C',
    flex: 1,
  },
  alertaExcedenteSub: {
    fontSize: 12,
    color: '#7F1D1D',
    marginBottom: 10,
    fontVariant: ['tabular-nums'],
  },
  alertaExcedenteBotonesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  btnAjustarCobro: {
    backgroundColor: '#B91C1C',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnAjustarCobroTexto: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  btnSaldoFavor: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DC2626',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSaldoFavorActivo: {
    backgroundColor: '#15803D',
    borderColor: '#15803D',
  },
  btnSaldoFavorTexto: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '700',
  },
  btnSaldoFavorTextoActivo: {
    color: '#FFFFFF',
  },
  motivoExcedenteBox: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#FECACA',
  },
  motivoExcedenteLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 6,
  },
  inputMotivoExcedente: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    color: '#0F172A',
  },
  inputLabelPin: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 6,
  },
  inputPin: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 16,
    letterSpacing: 4,
    color: Colors.text,
  },
  hintPin: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 4,
  },
  toggleNegativaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    padding: 10,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 4,
  },
  checkboxNegativa: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: '#DC2626',
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    backgroundColor: '#FFFFFF',
  },
  checkboxNegativaChecked: {
    backgroundColor: '#DC2626',
  },
  checkMark: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: 'bold',
  },
  toggleNegativaText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#991B1B',
  },
  inputLabelMotivo: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 6,
  },
  inputMotivoNegativa: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FCA5A5',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: Colors.text,
    minHeight: 65,
    textAlignVertical: 'top',
  },
});

export default RegistrarEntregaScreen;
